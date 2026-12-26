import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CopyPlus, X } from 'lucide-react';
import { ApiError } from '../api/client';
import { isBlendBatchNo } from '../domain/blend';
import { isReprocessPending, nextReprocessBatchNo, reprocessRootOf } from '../domain/reprocess';
import { batchNumbersInRange, canIssueBatchRange, suggestBatchNo } from '../domain/batchNumber';
import { DEFAULT_LOT_COUNT, lotNumbers, MAX_LOT_COUNT } from '../domain/pellet';
import { MAX_MIXED_LOTS } from '../domain/mbr';
import { formatAmount } from '../domain/recipe';
import { BatchIssueHeader, BatchRangeIssue, BprProduct, MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import {
  formatGregorianDate,
  formatShamsiDate,
  getTodayJalaliParts,
  jalaliToGregorian,
  parseShamsiString,
} from '../utils/shamsiDate';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { confirmDiscardThen, Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { useFieldErrors } from './ui/FieldErrors';
import {
  FieldHint,
  FieldLabel,
  FormContextStrip,
  FormFooter,
  FormSection,
  SegmentedControl,
} from './ui/FormLayout';
import type { FieldErrors } from '../domain/fieldErrors';

interface IssueBatchDialogProps {
  mbr: MasterBatchRecord;
  existingBatches: BprProduct[];
  /**
   * Reprocess mode: the batch comes from one of the product's reprocess methods. Without a
   * `parent` (started from the method) the parent is picked from `candidates` or typed, for a
   * batch issued before the software.
   */
  reprocess?: {
    parent?: BprProduct;
    candidates?: BprProduct[];
    productCode?: string;
    methods: MasterBatchRecord[];
    /** Reason filled in from the QA review that decided on the reprocess */
    initialReason?: string;
  };
  /** Blend mode: number and size typed from the production form, from a blending method */
  blend?: { parent?: BprProduct; methods: MasterBatchRecord[] };
  /** Issues the batch on the server; rejects with the reason when it is refused */
  onIssue: (
    header: BatchIssueHeader,
    choice?: { methodMbrId: string; reason: string; sourceBatchNos: string[]; parentBatchNo: string; lotCount?: number }
  ) => Promise<unknown>;
  onIssueRange?: (header: BatchIssueHeader, range: BatchRangeIssue) => Promise<BprProduct[]>;
  onOpenIssuedBatch?: (batchId: string) => void;
  onClose: () => void;
}

/** Fields of the issue form a check can point at */
type IssueField = 'parent' | 'reason' | 'batchNo' | 'rangeEnd' | 'mixed' | 'batchSize';

const formatSize = (n: number, decimals = 3) => String(Number(n.toFixed(decimals)));

export const IssueBatchDialog: React.FC<IssueBatchDialogProps> = ({
  mbr: mbrProp,
  existingBatches,
  reprocess,
  blend,
  onIssue,
  onIssueRange,
  onOpenIssuedBatch,
  onClose,
}) => {
  const derived = reprocess ?? blend;
  const [methodId, setMethodId] = useState(derived?.methods[0]?.id ?? '');
  const [reason, setReason] = useState(reprocess?.initialReason ?? '');
  const [sources, setSources] = useState<string[]>(() => (blend?.parent ? [blend.parent.batchNo] : []));
  const mbr = (derived && derived.methods.find((m) => m.id === methodId)) || mbrProp;
  // Parent of a reprocess: fixed, picked from the product's batches, or (exception) typed for a
  // batch issued before the software
  const candidates = useMemo(() => (reprocess?.candidates ?? []).filter((b) => !isReprocessPending(b)), [reprocess]);
  const [parentText, setParentText] = useState('');
  const [outside, setOutside] = useState(false);
  const findCandidate = (text: string) => candidates.find((b) => b.batchNo.toUpperCase() === text.trim().toUpperCase());
  const parent = reprocess?.parent ?? (outside ? undefined : findCandidate(parentText));
  const parentBatchNo = parent ? parent.batchNo : outside ? parentText.trim().toUpperCase() : '';
  const reprocessNo = reprocess
    ? parent
      ? nextReprocessBatchNo(reprocessRootOf(parent), existingBatches)
      : parentBatchNo
        ? nextReprocessBatchNo(parentBatchNo, existingBatches)
        : ''
    : '';
  /** A reprocess starts from the parent batch size when the units match */
  const reprocessSize = (method: MasterBatchRecord, from = parent) =>
    from && from.batchSizeNumeric > 0 && from.batchSizeUnit.trim().toLowerCase() === method.batchSizeUnit.trim().toLowerCase()
      ? from.batchSizeNumeric
      : method.defaultBatchSizeNumeric;
  const productBatches = useMemo(
    () => existingBatches.filter((b) => b.productId === mbr.productId),
    [existingBatches, mbr.productId]
  );
  const lastBatch = productBatches.find((b) => !b.isReprocessBatch);
  /** Batches that can be ticked as blended: main batches of the parent's product */
  const blendCandidates = useMemo(
    () => (blend ? existingBatches.filter((b) => b.productId === mbr.blendOfProductId && !b.isReprocessBatch && !b.isBlendBatch) : []),
    [blend, existingBatches, mbr.blendOfProductId]
  );

  // Pellet records (not reprocess / blend): production is issued as lots, packaging blends lots
  const pellet = derived ? undefined : mbr.pelletRole;
  const [lotCount, setLotCount] = useState(DEFAULT_LOT_COUNT);
  const [mixed, setMixed] = useState<Array<{ batchNo: string; weight: string }>>([{ batchNo: '', weight: '' }]);
  const mixedTotal = Number(mixed.reduce((sum, l) => sum + (Number(l.weight) || 0), 0).toFixed(3));
  /** Production lots to pick from: lots of the same product letters (OPP…) */
  const lotCandidates = useMemo(() => {
    if (pellet !== 'PACKAGING') return [];
    const prefix = (mbr.code.split('-')[0] || '').toUpperCase();
    const taken = new Set(mixed.map((l) => l.batchNo.trim().toUpperCase()));
    return existingBatches.filter((b) => b.lotIndex && (!prefix || b.batchNo.toUpperCase().startsWith(prefix)) && !taken.has(b.batchNo.toUpperCase()));
  }, [pellet, mbr.code, existingBatches, mixed]);

  /** Suggested number for an issue date: letters, year digit, month, the product's next number of the year */
  const suggestFor = (jy: number, jm: number) =>
    reprocess
      ? ''
      : suggestBatchNo({
          letters: (mbr.code.split('-')[0] || '').trim(),
          jy,
          jm,
          // A blended batch belongs to the product blended, and follows its 9xx numbers
          productBatches: blend ? existingBatches.filter((b) => b.productId === mbr.blendOfProductId) : productBatches,
          taken: new Set(existingBatches.map((b) => b.batchNo.toUpperCase())),
          lotGroup: pellet === 'PRODUCTION',
          blend: !!blend,
        });
  const [header, setHeader] = useState<BatchIssueHeader>(() => {
    const today = getTodayJalaliParts();
    const { gy, gm, gd } = jalaliToGregorian(today.jy, today.jm, today.jd);
    return {
      batchNo: suggestFor(today.jy, today.jm),
      batchSize: mbr.defaultBatchSize,
      batchSizeNumeric: reprocess ? reprocessSize(mbr) : blend ? 0 : mbr.defaultBatchSizeNumeric,
      issueDateFa: formatShamsiDate(today.jy, today.jm, today.jd),
      issueDateEn: formatGregorianDate(gy, gm, gd),
      shamsiYear: String(today.jy),
      previousProductNameAndBatch: lastBatch ? `${lastBatch.nameFa} - ${lastBatch.batchNo}` : '',
      requesterName: lastBatch?.requesterName ?? '',
      requesterRole: lastBatch?.requesterRole ?? '',
      approverName: lastBatch?.approverName ?? '',
      approverRole: lastBatch?.approverRole ?? '',
      requestRemarks: '',
    };
  });
  const [error, setError] = useState<string | null>(null);

  const allowRange = !!onIssueRange && !derived && canIssueBatchRange(mbr);
  const [rangeMode, setRangeMode] = useState(false);
  const [lastBatchNo, setLastBatchNo] = useState('');
  const [suggestPrevious, setSuggestPrevious] = useState(false);
  const [previousBatches, setPreviousBatches] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<BprProduct[] | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (issued) resultHeading.current?.focus();
  }, [issued]);
  const group = allowRange && rangeMode;
  const range = group ? batchNumbersInRange(header.batchNo, lastBatchNo, mbr.code, header.issueDateFa) : undefined;
  const liveRangeError = header.batchNo.trim() && lastBatchNo.trim() ? range?.error : undefined;
  const numbers = range?.numbers ?? [];
  const previousFor = (number: string, index: number) =>
    previousBatches[number] ?? (suggestPrevious && index > 0 ? `${mbr.nameFa} - ${numbers[index - 1]}` : '');
  const rangeInput = { firstBatchNo: header.batchNo, lastBatchNo, previousBatches: numbers.map(previousFor) };
  const rangeFingerprint = group ? JSON.stringify([mbr.id, header, rangeInput]) : '';
  const [rangeAttempt, setRangeAttempt] = useState<{ fingerprint: string; requestId: string } | null>(null);
  const retrying = group && rangeAttempt?.fingerprint === rangeFingerprint;
  const taken = useMemo(() => new Set(existingBatches.map((batch) => batch.batchNo.trim().toUpperCase())), [existingBatches]);
  const duplicated = numbers.filter((number) => taken.has(number));

  const set = <K extends keyof BatchIssueHeader>(key: K, value: BatchIssueHeader[K]) =>
    setHeader((prev) => ({ ...prev, [key]: value }));

  const [busy, setBusy] = useState(false);
  const values = JSON.stringify({
    header, methodId, reason, sources: [...sources].sort(), parentText, outside, lotCount, mixed,
    rangeMode, lastBatchNo, suggestPrevious,
    previousBatches: Object.entries(previousBatches).filter(([, value]) => value !== '').sort(),
    effectivePrevious: group ? numbers.map(previousFor) : [],
  });
  const initialValues = useRef(values);
  const requestClose = () => {
    if (busy) return;
    confirmDiscardThen(!issued && values !== initialValues.current, onClose);
  };
  const scaledCount =
    mbr.bomItems.filter((b) => b.quantity?.scaling === 'PROPORTIONAL').length +
    mbr.manufacturingSteps.reduce(
      (n, s) => n + s.measurements.filter((m) => m.parameter?.scaling === 'PROPORTIONAL').length,
      0
    );

  /** Every problem of the form, in the order of its fields */
  const problems = (): FieldErrors<IssueField> => {
    const e: FieldErrors<IssueField> = {};
    if (reprocess && !reprocess.parent && !parentBatchNo) {
      e.parent = outside ? 'شماره بچ مادر (صادرشده پیش از نرم‌افزار) را وارد کنید.' : 'بچ مادر را از فهرست بچ‌های صادرشده انتخاب کنید.';
    }
    if (reprocess && !reason.trim()) e.reason = 'علت ری‌پروسس را وارد کنید.';
    if (!reprocess && !header.batchNo.trim()) e.batchNo = pellet === 'PRODUCTION' ? 'شماره گروه لات را وارد کنید.' : 'شماره بچ را وارد کنید.';
    else if (blend && !isBlendBatchNo(header.batchNo)) e.batchNo = 'شماره بچ مخلوطی باید به سه رقمی ختم شود که با ۹ شروع می‌شود (مثلاً STP5070904).';
    else if (!blend && !reprocess && pellet !== 'PRODUCTION' && isBlendBatchNo(header.batchNo)) {
      e.batchNo = 'شماره‌های ۹۰۰ تا ۹۹۹ مال بچ مخلوطی است؛ برای بچ عادی شمارهٔ دنبالهٔ ۱۰۰ تا ۸۹۹ را وارد کنید.';
    }
    if (group && !lastBatchNo.trim()) e.rangeEnd = 'شمارهٔ آخر بازه را وارد کنید.';
    else if (group && range?.error && !e.batchNo) e.rangeEnd = range.error;
    else if (!retrying && duplicated.length) e.rangeEnd = `شماره‌های زیر قبلاً صادر شده‌اند: ${duplicated.join('، ')}`;
    if (pellet === 'PACKAGING' && !(mixedTotal > 0)) e.mixed = 'لات‌های مخلوط‌شده و وزن هر کدام را وارد کنید.';
    if (pellet !== 'PACKAGING' && !(header.batchSizeNumeric > 0)) e.batchSize = 'سایز بچ را وارد کنید.';
    return e;
  };
  const fe = useFieldErrors<IssueField>('issue-batch');
  const rangeEndControl = fe.control('rangeEnd');
  const { refresh } = fe;
  // Once errors are shown, each one goes away as soon as its field is fixed
  useEffect(() => {
    refresh(problems());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [header, reason, parentText, outside, mixed, group, lastBatchNo, taken, refresh]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || issued) return;
    setError(null);
    if (fe.show(problems())) return;
    setBusy(true);
    try {
      if (group && onIssueRange) {
        const attempt = retrying ? rangeAttempt : { fingerprint: rangeFingerprint, requestId: crypto.randomUUID() };
        setRangeAttempt(attempt);
        setIssued(await onIssueRange(header, { ...rangeInput, requestId: attempt.requestId }));
        return;
      }
      await onIssue(
        {
          ...header,
          ...(pellet === 'PACKAGING'
            ? {
                batchSizeNumeric: mixedTotal,
                mixedLots: mixed
                  .filter((l) => l.batchNo.trim() || l.weight)
                  .map((l) => ({ batchNo: l.batchNo.trim().toUpperCase(), weight: Number(l.weight) || 0 })),
              }
            : {}),
          batchSize: `${formatSize(pellet === 'PACKAGING' ? mixedTotal : header.batchSizeNumeric)} ${mbr.batchSizeUnit}`.trim(),
        },
        derived
          ? { methodMbrId: mbr.id, reason, sourceBatchNos: sources, parentBatchNo }
          : pellet === 'PRODUCTION'
            ? { methodMbrId: mbr.id, reason: '', sourceBatchNos: [], parentBatchNo: '', lotCount }
            : undefined
      );
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) setRangeAttempt(null);
      setError(group && err instanceof ApiError && (err.status === 0 || err.status >= 500)
        ? 'پاسخ صدور دریافت نشد. برای بررسی نتیجه، همین درخواست را دوباره ارسال کنید.'
        : err instanceof ApiError ? err.message : 'خطا در صدور بچ.');
    } finally {
      setBusy(false);
    }
  };

  const inputClass = 'field';

  const title = reprocess
    ? reprocess.parent
      ? `صدور بچ ری‌پروسس از بچ ${reprocess.parent.batchNo}`
      : `صدور بچ ری‌پروسس: ${mbr.nameFa}`
    : blend
      ? `صدور بچ مخلوطی: ${mbr.nameFa}`
      : `صدور بچ جدید: ${mbr.nameFa}`;

  const rangeBlockedMissing: string[] = [];
  if (group && !numbers.length) rangeBlockedMissing.push('بازهٔ معتبر شماره بچ');
  else if (group && !retrying && duplicated.length > 0) rangeBlockedMissing.push('حذف شماره‌های تکراری');

  return (
    <Dialog
      title={title}
      icon={CopyPlus}
      subtitle="فرمول ساخت و مراحل تولید از نسخهٔ لازم‌الاجرای MBR کپی و در بچ قفل می‌شود."
      onClose={requestClose}
      width="max-w-2xl"
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      {issued ? (
        <div className="min-h-0 flex-1 flex flex-col text-sm">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
            <h2 ref={resultHeading} tabIndex={-1} className="font-bold text-emerald-800 outline-none">
              {toPersianDigits(issued.length)} بچ‌رکورد صادر شد.
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {issued.map((batch) => (
                <li key={batch.id}>
                  <button type="button" className="btn btn-secondary w-full" onClick={() => onOpenIssuedBatch?.(batch.id)}>
                    <bdi className="font-mono-num">{batch.batchNo}</bdi>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <FormFooter>
            <button type="button" onClick={onClose} className="btn btn-primary">
              بستن
            </button>
          </FormFooter>
        </div>
      ) : (
      <form noValidate onSubmit={handleSubmit} className="min-h-0 flex-1 flex flex-col text-sm">
        <FormContextStrip
          items={[
            { label: 'کد محصول', value: mbr.code, mono: true, dir: 'ltr' },
            { label: 'نسخهٔ MBR', value: `v${toPersianDigits(mbr.version)}`, mono: true },
            mbr.defaultBatchSizeNumeric > 0
              ? { label: 'سایز مرجع', value: `${formatAmount(mbr.defaultBatchSizeNumeric, 3)} ${mbr.batchSizeUnit}`, mono: true, dir: 'ltr' }
              : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
        <fieldset disabled={busy} className="min-w-0 space-y-4" aria-label="مشخصات صدور">
          <FormSection first title="۱. مشخصات صدور و شماره بچ">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              {allowRange && (
                <div className="sm:col-span-2 space-y-1.5">
                  <FieldLabel>شیوهٔ صدور</FieldLabel>
                  <SegmentedControl
                    name="issueMode"
                    ariaLabel="شیوهٔ صدور"
                    value={group ? 'RANGE' : 'SINGLE'}
                    onChange={(next) => {
                      setRangeMode(next === 'RANGE');
                      setError(null);
                    }}
                    options={[
                      { value: 'SINGLE', label: 'صدور تکی' },
                      { value: 'RANGE', label: 'صدور گروهی از بازه' },
                    ]}
                    className="sm:max-w-xs"
                  />
                </div>
              )}
              {reprocess && (
                <>
                  <label className="block sm:col-span-2 space-y-1.5">
                    <FieldLabel required>روش ری‌پروسس (MBR لازم‌الاجرا)</FieldLabel>
                    <select
                      required
                      value={methodId}
                      onChange={(e) => {
                        const next = reprocess.methods.find((m) => m.id === e.target.value);
                        setMethodId(e.target.value);
                        if (next) setHeader((prev) => ({ ...prev, batchSizeNumeric: reprocessSize(next) }));
                      }}
                      className={inputClass}
                    >
                      {reprocess.methods.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} — {m.nameFa} (نسخه {toPersianDigits(m.version)})
                        </option>
                      ))}
                    </select>
                  </label>
                  {!reprocess.parent && (
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block space-y-1.5">
                        <FieldLabel required>
                          {outside ? 'شماره بچ مادر (پیش از نرم‌افزار)' : 'بچ مادر (از بچ‌های صادرشده)'}
                        </FieldLabel>
                        <input
                          {...fe.control('parent')}
                          dir="ltr"
                          list={outside ? undefined : 'reprocess-parents'}
                          value={parentText}
                          placeholder={outside ? 'شماره بچ مادر را وارد کنید' : 'انتخاب بچ مادر از بچ‌های صادرشده…'}
                          onChange={(e) => {
                            setParentText(e.target.value);
                            const next = outside ? undefined : findCandidate(e.target.value);
                            if (next) setHeader((prev) => ({ ...prev, batchSizeNumeric: reprocessSize(mbr, next) }));
                          }}
                          className={`${inputClass} font-mono-num font-bold placeholder:font-[Vazirmatn,system-ui,sans-serif] placeholder:font-normal`}
                        />
                        <datalist id="reprocess-parents">
                          {candidates.map((b) => (
                            <option key={b.id} value={b.batchNo}>
                              {`${toPersianDigits(b.issueDateFa)}، MBR v${b.mbrVersion}`}
                            </option>
                          ))}
                        </datalist>
                      </label>
                      {fe.message('parent')}
                      {!outside && parentText.trim() && !parent && !fe.errors.parent && (
                        <p className="text-xs text-red-700">این شماره در بچ‌های صادرشدهٔ این محصول نیست؛ از فهرست انتخاب کنید.</p>
                      )}
                      {candidates.length === 0 && !outside && (
                        <p className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          برای {reprocess.productCode ?? 'این محصول'} هنوز بچی در نرم‌افزار صادر نشده است؛ اگر بچ مادر پیش از نرم‌افزار
                          صادر شده، گزینهٔ زیر را بزنید.
                        </p>
                      )}
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={outside}
                          onChange={(e) => {
                            setOutside(e.target.checked);
                            setParentText('');
                          }}
                        />
                        <span>بچ مادر پیش از راه‌اندازی نرم‌افزار صادر شده است</span>
                      </label>
                    </div>
                  )}
                  <label className="block sm:col-span-2 space-y-1.5">
                    <FieldLabel required>علت ری‌پروسس</FieldLabel>
                    <textarea
                      {...fe.control('reason')}
                      rows={2}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="مثلاً نتیجهٔ OOS یا شمارهٔ فرم گزارش انحراف…"
                      className={inputClass}
                    />
                    {fe.message('reason')}
                  </label>
                </>
              )}
              {blend && (
                <>
                  <label className="block sm:col-span-2 space-y-1.5">
                    <FieldLabel required>روش مخلوطی (MBR لازم‌الاجرا)</FieldLabel>
                    <select required value={methodId} onChange={(e) => setMethodId(e.target.value)} className={inputClass}>
                      {blend.methods.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} — {m.nameFa} (نسخه {toPersianDigits(m.version)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <fieldset className="block sm:col-span-2 space-y-1.5">
                    <FieldLabel optional>بچ‌های مخلوط‌شده (برای ردیابی)</FieldLabel>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-lg bg-slate-50/40">
                      {blendCandidates.map((b) => (
                        <label key={b.id} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs cursor-pointer transition-colors hover:border-brand-300">
                          <input
                            type="checkbox"
                            checked={sources.includes(b.batchNo)}
                            onChange={(e) =>
                              setSources((prev) => (e.target.checked ? [...prev, b.batchNo] : prev.filter((n) => n !== b.batchNo)))
                            }
                          />
                          <span dir="ltr" className="font-mono-num">{b.batchNo}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}
              <label className="block space-y-1.5">
                <FieldLabel required={!reprocess}>
                  {group ? 'شمارهٔ اول بازه' : pellet === 'PRODUCTION' ? 'شماره گروه لات' : 'شماره بچ (Batch No.)'}
                </FieldLabel>
                <input
                  {...fe.control('batchNo')}
                  dir="ltr"
                  value={reprocess ? reprocessNo : header.batchNo}
                  readOnly={!!reprocess}
                  placeholder={reprocess ? 'پس از انتخاب بچ مادر خودکار پر می‌شود' : pellet === 'PRODUCTION' ? 'مثلاً OPP508134' : undefined}
                  onChange={(e) => set('batchNo', e.target.value)}
                  className={`${inputClass} font-mono-num font-bold placeholder:font-[Vazirmatn,system-ui,sans-serif] placeholder:font-normal ${reprocess ? 'bg-slate-100' : ''}`}
                />
                {fe.message('batchNo')}
                {reprocess && <FieldHint>شماره ری‌پروسس روی بچ اصلی به‌صورت خودکار ساخته می‌شود.</FieldHint>}
                {blend && <FieldHint>طبق فرم تولید؛ سه رقم آخر با ۹ شروع می‌شود (مثلاً …۹۰۴).</FieldHint>}
                {pellet === 'PRODUCTION' && header.batchNo.trim() && (
                  <FieldHint>
                    <span dir="ltr" className="font-mono-num">
                      {lotNumbers(header.batchNo, lotCount).join(' · ')}
                    </span>
                  </FieldHint>
                )}
              </label>
              {group && (
                <label className="block space-y-1.5">
                  <FieldLabel required>شمارهٔ آخر بازه</FieldLabel>
                  <input
                    {...rangeEndControl}
                    dir="ltr"
                    value={lastBatchNo}
                    onChange={(e) => { setLastBatchNo(e.target.value); setError(null); }}
                    className={`${inputClass} font-mono-num font-bold`}
                    aria-invalid={rangeEndControl['aria-invalid'] || (liveRangeError ? true : undefined)}
                    aria-describedby={rangeEndControl['aria-describedby'] ?? (liveRangeError ? 'issue-range-format-error' : undefined)}
                  />
                  {fe.message('rangeEnd')}
                  {!fe.errors.rangeEnd && liveRangeError && (
                    <p id="issue-range-format-error" className="field-error mt-1">{liveRangeError}</p>
                  )}
                </label>
              )}
              {pellet === 'PRODUCTION' && (
                <label className="block space-y-1.5">
                  <FieldLabel required>تعداد لات</FieldLabel>
                  <select value={lotCount} onChange={(e) => setLotCount(Number(e.target.value))} className={inputClass}>
                    {Array.from({ length: MAX_LOT_COUNT }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {toPersianDigits(n)} لات
                      </option>
                    ))}
                  </select>
                  <FieldHint>برای هر لات یک بچ‌رکورد جداگانه صادر می‌شود.</FieldHint>
                </label>
              )}
              {pellet === 'PACKAGING' && (
                <fieldset className="block sm:col-span-2 space-y-2" {...fe.control('mixed')}>
                  <FieldLabel required>لات‌های مخلوط‌شده (محصول میانی)</FieldLabel>
                  <datalist id="pellet-lots">
                    {lotCandidates.map((b) => (
                      <option key={b.id} value={b.batchNo}>
                        {b.batchSize}
                      </option>
                    ))}
                  </datalist>
                  <div className="space-y-1.5">
                    {mixed.map((lot, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <span className="w-6 text-center text-xs font-mono-num text-slate-500">{toPersianDigits(i + 1)}</span>
                        <input
                          dir="ltr"
                          list="pellet-lots"
                          value={lot.batchNo}
                          placeholder="شماره لات"
                          onChange={(e) => setMixed((prev) => prev.map((l, j) => (j === i ? { ...l, batchNo: e.target.value } : l)))}
                          className={`${inputClass} font-mono-num placeholder:font-[Vazirmatn,system-ui,sans-serif]`}
                        />
                        <input
                          dir="ltr"
                          type="number"
                          min={0}
                          step="any"
                          value={lot.weight}
                          placeholder="kg"
                          onChange={(e) => setMixed((prev) => prev.map((l, j) => (j === i ? { ...l, weight: e.target.value } : l)))}
                          className={`${inputClass} font-mono-num w-32`}
                        />
                        <button
                          type="button"
                          onClick={() => setMixed((prev) => (prev.length > 1 ? prev.filter((_, j) => j !== i) : [{ batchNo: '', weight: '' }]))}
                          className="btn btn-ghost btn-icon h-8 w-8 shrink-0"
                          aria-label="حذف لات"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      disabled={mixed.length >= MAX_MIXED_LOTS}
                      onClick={() => setMixed((prev) => [...prev, { batchNo: '', weight: '' }])}
                      className="btn btn-sm btn-ghost px-2 text-xs text-brand-800"
                    >
                      + افزودن لات
                    </button>
                    <span className="text-xs font-semibold text-slate-700">
                      جمع وزن (سایز بچ): <span className="font-mono-num font-bold text-slate-900">{formatAmount(mixedTotal, 3)}</span> {mbr.batchSizeUnit}
                    </span>
                  </div>
                  {fe.message('mixed')}
                </fieldset>
              )}
              <div className="space-y-1.5">
                <FieldLabel required={pellet !== 'PACKAGING'}>
                  {pellet === 'PRODUCTION' ? 'سایز هر لات' : 'سایز بچ (Batch Size)'}
                </FieldLabel>
                <div className="flex gap-1.5" dir="ltr">
                  <input
                    {...fe.control('batchSize')}
                    type="number"
                    min={0}
                    step="any"
                    value={(pellet === 'PACKAGING' ? mixedTotal : header.batchSizeNumeric) || ''}
                    readOnly={pellet === 'PACKAGING'}
                    onChange={(e) => set('batchSizeNumeric', Number(e.target.value) || 0)}
                    className={`${inputClass} font-mono-num ${pellet === 'PACKAGING' ? 'bg-slate-100' : ''}`}
                  />
                  <span className="inline-flex items-center px-2.5 h-9 bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold font-mono-num text-slate-700">
                    {mbr.batchSizeUnit}
                  </span>
                </div>
                {fe.message('batchSize')}
                {blend && <FieldHint>وزن کل بچ‌های مخلوط‌شده طبق فرم تولید</FieldHint>}
                {pellet === 'PACKAGING' && <FieldHint>جمع وزن لات‌ها به‌صورت خودکار محاسبه می‌شود.</FieldHint>}
                {!blend && !pellet && header.batchSizeNumeric > 0 && mbr.defaultBatchSizeNumeric > 0 && header.batchSizeNumeric !== mbr.defaultBatchSizeNumeric && (
                  <p className="text-xs text-brand-800 font-medium leading-5">
                    ضریب {formatAmount(header.batchSizeNumeric / mbr.defaultBatchSizeNumeric, 4)} نسبت به
                    سایز مرجع ({formatAmount(mbr.defaultBatchSizeNumeric, 3)} {mbr.batchSizeUnit})؛{' '}
                    {toPersianDigits(scaledCount)} مقدار متناسب محاسبه می‌شود.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <FieldLabel required>تاریخ صدور</FieldLabel>
                <ShamsiDatePicker
                  value={header.issueDateFa}
                  compact
                  showGregorianSubtext
                  onChange={(shamsi, gregorian, year) =>
                    setHeader((prev) => {
                      // A suggested number not typed over follows the date: its year and month are in it
                      const before = parseShamsiString(prev.issueDateFa);
                      const after = parseShamsiString(shamsi);
                      const suggested = before && after && prev.batchNo === suggestFor(before.jy, before.jm);
                      return {
                        ...prev,
                        issueDateFa: shamsi,
                        issueDateEn: gregorian || prev.issueDateEn,
                        shamsiYear: year || prev.shamsiYear,
                        ...(suggested ? { batchNo: suggestFor(after.jy, after.jm) } : {}),
                      };
                    })
                  }
                />
              </div>
              {!group && (
                <label className="block sm:col-span-2 space-y-1.5">
                  <FieldLabel optional>محصول و بچ قبلی (پاکسازی خط)</FieldLabel>
                  <input
                    value={header.previousProductNameAndBatch}
                    onChange={(e) => set('previousProductNameAndBatch', e.target.value)}
                    className={inputClass}
                  />
                </label>
              )}
            </div>
          </FormSection>

          <FormSection title="۲. مشخصات فرم درخواست بچ‌رکورد" description="اطلاعات درج‌شده در فرم درخواست">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <label className="block space-y-1.5">
                <FieldLabel>درخواست‌کننده</FieldLabel>
                <input
                  value={header.requesterName}
                  onChange={(e) => set('requesterName', e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1.5">
                <FieldLabel>سمت درخواست‌کننده</FieldLabel>
                <input
                  value={header.requesterRole}
                  onChange={(e) => set('requesterRole', e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1.5">
                <FieldLabel>تأییدکننده</FieldLabel>
                <input
                  value={header.approverName}
                  onChange={(e) => set('approverName', e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1.5">
                <FieldLabel>سمت تأییدکننده</FieldLabel>
                <input
                  value={header.approverRole}
                  onChange={(e) => set('approverRole', e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block sm:col-span-2 space-y-1.5">
                <FieldLabel optional>توضیحات درخواست</FieldLabel>
                <input
                  value={header.requestRemarks}
                  onChange={(e) => set('requestRemarks', e.target.value)}
                  className={inputClass}
                />
              </label>
            </div>
          </FormSection>

          {group && numbers.length > 0 && (
            <FormSection
              title={`۳. پیش‌نمایش ${toPersianDigits(numbers.length)} بچ‌رکورد`}
              description="محصول و بچ قبلی هر ردیف را بررسی کنید"
            >
              {numbers.length > 1 && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={suggestPrevious} onChange={(e) => setSuggestPrevious(e.target.checked)} />
                  پیشنهاد خودکار بر اساس ترتیب شماره‌ها
                </label>
              )}
              <ol className="space-y-2">
                {numbers.map((number, index) => (
                  <li key={number}>
                    <label className="grid grid-cols-1 sm:grid-cols-[minmax(8rem,auto)_1fr] items-center gap-1 sm:gap-3">
                      <span>
                        <bdi className="font-mono-num font-bold text-slate-800">{number}</bdi>
                        {taken.has(number) && <span className="block text-xs font-semibold text-red-700">قبلاً صادر شده</span>}
                      </span>
                      <input
                        aria-label={`محصول و بچ قبلی برای ${number}`}
                        className={inputClass}
                        value={previousFor(number, index)}
                        onChange={(e) => setPreviousBatches((values) => ({ ...values, [number]: e.target.value }))}
                      />
                    </label>
                  </li>
                ))}
              </ol>
            </FormSection>
          )}
        </fieldset>

        {fe.summary}
        {error && !fe.count && <ErrorNotice>{error}</ErrorNotice>}
        </div>

        <FormFooter missing={rangeBlockedMissing}>
          <button type="button" onClick={requestClose} disabled={busy} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={busy || (group && (!numbers.length || (!retrying && duplicated.length > 0)))} className="btn btn-primary">
            <CopyPlus className="w-4 h-4" />
            {group ? (numbers.length ? `صدور ${toPersianDigits(numbers.length)} بچ‌رکورد` : 'صدور گروهی') : reprocess
              ? 'ثبت و ارسال برای تأیید مدیر QA'
              : blend
                ? 'صدور بچ مخلوطی'
                : pellet === 'PRODUCTION'
                  ? `صدور ${toPersianDigits(lotCount)} لات`
                  : 'صدور بچ'}
          </button>
        </FormFooter>
      </form>
      )}
    </Dialog>
  );
};
