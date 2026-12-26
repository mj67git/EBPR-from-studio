import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Link2, Loader2, MessageSquareWarning, PencilLine, Plus, Printer, Search, Trash2, FileText } from 'lucide-react';
import { ApiError } from '../api/client';
import {
  closeBlockers,
  COMMITTEE_MAX,
  Complaint,
  COMPLAINT_AREAS,
  COMPLAINT_STATUS_FA,
  ComplaintArea,
  ComplaintField,
  complaintFieldErrors,
  ComplaintFields,
  complaintNextStep,
  hasLegacyFields,
  LEGACY_COMPLAINT_TYPE_FA,
  LEGACY_DECISION_FA,
  LEGACY_SEVERITY_FA,
  MEETING_VERDICTS,
  verdictOf,
} from '../domain/complaint';
import { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { formatShamsiDate, getTodayJalaliParts, toEnglishDigits } from '../utils/shamsiDate';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { confirmDiscardThen, Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { RecordHistory } from './ui/Timeline';
import { isoDay } from '../domain/reportSeries';
import { complaintTimeline } from '../domain/recordTimeline';
import { FormSectionNav } from './ui/FormSectionNav';
import { useFieldErrors } from './ui/FieldErrors';
import { isoFa } from '../domain/auditLabels';
import { shamsiDayNumber } from '../domain/reportStats';
import { matchesSearch, searchTerms } from '../utils/search';
import { FieldLabel, FormContextStrip, FormFooter, SegmentedControl } from './ui/FormLayout';

/** How the batch of a complaint is given: picked from the batches of the system, or typed */
type BatchMode = 'SYSTEM' | 'MANUAL';
const productOf = (b: BprProduct) => `${b.nameFa} (${b.code})`;
const issuedDay = (b: BprProduct) => shamsiDayNumber(toEnglishDigits(b.issueDateFa ?? '')) ?? 0;

const today = () => {
  const t = getTodayJalaliParts();
  return formatShamsiDate(t.jy, t.jm, t.jd);
};

/** The fields the form edits; fields of the earlier form are shown, not edited */
export const complaintFieldsOf = (c: Complaint): ComplaintFields => ({
  complainant: c.complainant,
  customerPhone: c.customerPhone ?? '',
  customerFax: c.customerFax ?? '',
  customerAddress: c.customerAddress ?? '',
  receivedDateFa: c.receivedDateFa,
  customerLetterNo: c.customerLetterNo ?? '',
  customerLetterDateFa: c.customerLetterDateFa ?? '',
  batchId: c.batchId,
  batchNo: c.batchNo,
  productName: c.productName,
  shipmentDateFa: c.shipmentDateFa ?? '',
  complaintAreas: c.complaintAreas ?? [],
  otherArea: c.otherArea ?? '',
  description: c.description,
  meetingDateFa: c.meetingDateFa ?? '',
  committee: c.committee ?? [],
  investigation: c.investigation,
  meetingVerdict: verdictOf(c),
  internalFormNo: c.internalFormNo ?? '',
  internalFormDateFa: c.internalFormDateFa ?? '',
  replyLetterNo: c.replyLetterNo ?? '',
  replyLetterDateFa: c.replyLetterDateFa ?? '',
  satisfactionFormDateFa: c.satisfactionFormDateFa ?? '',
});

const BATCH_MODE_OPTIONS = [
  { value: 'SYSTEM' as const, label: 'انتخاب از بچ‌رکوردهای سامانه' },
  { value: 'MANUAL' as const, label: 'ورود دستی (بچ در فهرست نیست)' },
];

/**
 * Registers or edits a customer complaint in the order of the company's complaint form: the
 * customer and their letter, the product, what the complaint is about, the committee's review
 * and finding (valid or not) with the form's number, the corrective and preventive action form of
 * a valid complaint, the reply letter and the follow-up. A closed complaint is shown read-only.
 */
export function ComplaintDialog({
  complaint,
  batches,
  initialBatchId,
  readOnly = false,
  onSave,
  onClose,
  onPrint,
  printNotice,
  footer,
  onOpenBatch,
  auditHref,
}: {
  /** The audit trail of this complaint (shown to those who may read it) */
  auditHref?: string;
  /** Complaint to edit; omitted to register a new one */
  complaint?: Complaint;
  /** Issued batches, to pick the batch the complaint is about */
  batches: BprProduct[];
  /** Batch of a complaint registered from the batch page */
  initialBatchId?: string;
  readOnly?: boolean;
  onSave: (fields: ComplaintFields) => Promise<Complaint>;
  onClose: () => void;
  /** Prints the complaint form of the saved complaint */
  onPrint?: () => void;
  /** Why the print could not be recorded, when it could not */
  printNotice?: React.ReactNode;
  /** Workflow actions shown under the form (close) */
  footer?: React.ReactNode;
  /** Opens the batch record the complaint is linked to */
  onOpenBatch?: (batchId: string) => void;
}) {
  const initialBatch = batches.find((b) => b.id === initialBatchId);
  const [fields, setFields] = useState<ComplaintFields>(() =>
    complaint
      ? complaintFieldsOf(complaint)
      : {
          complainant: '',
          customerPhone: '',
          customerFax: '',
          customerAddress: '',
          receivedDateFa: today(),
          customerLetterNo: '',
          customerLetterDateFa: '',
          ...(initialBatch ? { batchId: initialBatch.id } : {}),
          batchNo: initialBatch?.batchNo ?? '',
          productName: initialBatch ? `${initialBatch.nameFa} (${initialBatch.code})` : '',
          shipmentDateFa: '',
          complaintAreas: [],
          otherArea: '',
          description: '',
          meetingDateFa: '',
          committee: [],
          investigation: '',
          meetingVerdict: 'PENDING',
          internalFormNo: '',
          internalFormDateFa: '',
          replyLetterNo: '',
          replyLetterDateFa: '',
          satisfactionFormDateFa: '',
        }
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the form opened with: closing it with other values asks first
  const [initial] = useState(() => JSON.stringify(fields));

  const locked = readOnly || complaint?.status === 'CLOSED';
  const dirty = !locked && JSON.stringify(fields) !== initial;
  // Where the saved complaint stands: its next step, and what closing still waits for
  const nextStep = complaint ? complaintNextStep(complaint) : null;
  // The form opens on the section of the next step (closing is done from the footer)
  const stepSelector = nextStep && nextStep.id !== 'CLOSE' ? `[data-step="${nextStep.id}"]` : null;
  const [stepTarget, setStepTarget] = useState(() => (stepSelector ? { selector: stepSelector, at: 0 } : null));
  const blockers = complaint && complaint.status !== 'CLOSED' ? closeBlockers(complaint) : [];
  const set = (patch: Partial<ComplaintFields>) => setFields((f) => ({ ...f, ...patch }));
  const byNo = useMemo(() => new Map(batches.map((b) => [b.batchNo.trim().toUpperCase(), b])), [batches]);
  const linked = fields.batchId ? batches.find((b) => b.id === fields.batchId) : undefined;

  // The batch: chosen from the batch records of the system, or typed when it is not among them
  const [batchMode, setBatchMode] = useState<BatchMode>(() =>
    fields.batchId ? 'SYSTEM' : complaint && (complaint.batchNo || complaint.productName) ? 'MANUAL' : batches.length ? 'SYSTEM' : 'MANUAL'
  );
  const [batchQuery, setBatchQuery] = useState('');
  /** Switching clears the batch and product, so no batch stays linked by mistake */
  const changeBatchMode = (mode: BatchMode) => {
    if (mode === batchMode) return;
    setBatchMode(mode);
    setBatchQuery('');
    set({ batchId: undefined, batchNo: '', productName: '' });
  };
  const pickBatch = (b: BprProduct) => {
    setBatchMode('SYSTEM');
    setBatchQuery('');
    set({ batchId: b.id, batchNo: b.batchNo, productName: productOf(b) });
  };
  /** Batches matching the search, newest first */
  const batchResults = useMemo(() => {
    const terms = searchTerms(batchQuery);
    return batches
      .filter((b) => matchesSearch(terms, [b.batchNo, b.nameFa, b.nameEn, b.code]))
      .sort((a, b) => issuedDay(b) - issuedDay(a))
      .slice(0, 8);
  }, [batches, batchQuery]);
  /** A typed batch number that is a batch of the system */
  const knownBatch = batchMode === 'MANUAL' ? byNo.get(fields.batchNo.trim().toUpperCase()) : undefined;

  const verdict = verdictOf(fields);
  const areas = fields.complaintAreas ?? [];
  const toggleArea = (id: ComplaintArea) =>
    set({ complaintAreas: areas.includes(id) ? areas.filter((a) => a !== id) : [...areas, id] });
  const committee = fields.committee ?? [];
  const setMember = (i: number, patch: { name?: string; role?: string }) =>
    set({ committee: committee.map((m, j) => (j === i ? { ...m, ...patch } : m)) });

  const fe = useFieldErrors<ComplaintField>('complaint');
  const { refresh } = fe;
  // A complaint cannot have been received after it was registered (today, for a new one)
  const registeredDay = isoDay(complaint?.registeredAtIso ?? new Date().toISOString()) ?? undefined;
  // Once errors are shown, each one goes away as soon as its field is fixed
  useEffect(() => {
    refresh(complaintFieldErrors(fields, registeredDay));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, refresh]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fe.show(complaintFieldErrors(fields, registeredDay))) return;
    setBusy(true);
    try {
      await onSave(fields);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : complaint ? 'خطا در ذخیرهٔ تغییرات.' : 'خطا در ثبت شکایت.');
    } finally {
      setBusy(false);
    }
  };
  /** A date picker of the form, marked when its field has an error */
  const date = (field: ComplaintField, value: string, onChange: (v: string) => void) => {
    const c = fe.control(field);
    return (
      <>
        <ShamsiDatePicker value={toPersianDigits(value)} onChange={onChange} compact id={c.id} invalid={!!c['aria-invalid']} describedBy={c['aria-describedby']} />
        {fe.message(field)}
      </>
    );
  };

  // Direct <fieldset> children with <legend> inside bodyRef keep FormSectionNav working natively
  const section = 'min-w-0 space-y-3 border-t border-slate-100 pt-4 first-of-type:border-t-0 first-of-type:pt-0 rounded-md';
  const legendCls = 'text-xs font-bold text-slate-900 mb-2';
  const bodyRef = useRef<HTMLDivElement>(null);

  return (
    <Dialog
      title={complaint ? `شکایت ${complaint.complaintNo}` : 'ثبت شکایت مشتری'}
      icon={MessageSquareWarning}
      onClose={onClose}
      width="max-w-3xl"
      dirty={dirty && !busy}
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form onSubmit={submit} className="min-h-0 flex-1 flex flex-col text-sm">
        <FormContextStrip
          items={[
            { label: 'کد فرم', value: 'TEM-QA-SOP-028/F.01', mono: true, dir: 'ltr' },
            { value: 'GMP فصل ۸' },
            complaint
              ? {
                  label: 'وضعیت',
                  value: (
                    <span className={`chip ${complaint.status === 'CLOSED' ? 'chip-success' : complaint.status === 'OPEN' ? 'chip-info' : 'chip-warning'}`}>
                      {COMPLAINT_STATUS_FA[complaint.status]}
                    </span>
                  ),
                }
              : { value: 'شمارهٔ شکایت پس از ثبت تعیین می‌شود.' },
            complaint && nextStep
              ? {
                  label: 'گام بعدی',
                  value: stepSelector ? (
                    <button
                      type="button"
                      onClick={() => setStepTarget({ selector: stepSelector, at: Date.now() })}
                      className="font-semibold text-brand-800 underline underline-offset-2 cursor-pointer"
                    >
                      {nextStep.titleFa}
                    </button>
                  ) : (
                    nextStep.titleFa
                  ),
                }
              : null,
          ]}
        >
          {blockers.length > 0 && (
            <p className="mt-1.5 text-xs text-amber-800 font-medium">پیش از بستن ثبت شود: {blockers.join('، ')}.</p>
          )}
        </FormContextStrip>

        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
          <FormSectionNav scrollRef={bodyRef} target={stepTarget} />

          <fieldset disabled={locked} className={section}>
            <legend className={legendCls}>۱. مشخصات مشتری</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 space-y-1.5">
                <FieldLabel htmlFor={fe.control('complainant').id} required>
                  نام شرکت
                </FieldLabel>
                <input {...fe.control('complainant')} value={fields.complainant} onChange={(e) => set({ complainant: e.target.value })} className="field" />
                {fe.message('complainant')}
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('receivedDateFa').id} required>
                  تاریخ دریافت شکایت
                </FieldLabel>
                {date('receivedDateFa', fields.receivedDateFa, (v) => set({ receivedDateFa: v }))}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="cmp-phone" optional>
                  تلفن تماس
                </FieldLabel>
                <input id="cmp-phone" dir="ltr" value={fields.customerPhone ?? ''} onChange={(e) => set({ customerPhone: e.target.value })} className="field font-mono-num" />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor="cmp-fax" optional>
                  فاکس
                </FieldLabel>
                <input id="cmp-fax" dir="ltr" value={fields.customerFax ?? ''} onChange={(e) => set({ customerFax: e.target.value })} className="field font-mono-num" />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('customerLetterNo').id} required>
                  شمارهٔ نامهٔ شکایت مشتری
                </FieldLabel>
                <input {...fe.control('customerLetterNo')} value={fields.customerLetterNo ?? ''} onChange={(e) => set({ customerLetterNo: e.target.value })} className="field" />
                {fe.message('customerLetterNo')}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 space-y-1.5">
                <FieldLabel htmlFor="cmp-address" optional>
                  آدرس شرکت
                </FieldLabel>
                <input id="cmp-address" value={fields.customerAddress ?? ''} onChange={(e) => set({ customerAddress: e.target.value })} className="field" />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('customerLetterDateFa').id} required>
                  تاریخ نامهٔ مشتری
                </FieldLabel>
                {date('customerLetterDateFa', fields.customerLetterDateFa ?? '', (v) => set({ customerLetterDateFa: v }))}
              </div>
            </div>
          </fieldset>

          <fieldset disabled={locked} className={section}>
            <legend className={legendCls}>۲. شکایت از محصول</legend>
            <div className="max-w-md">
              <SegmentedControl
                name="complaint-batch-mode"
                ariaLabel="ورود بچ‌رکورد"
                options={BATCH_MODE_OPTIONS}
                value={batchMode}
                disabled={locked}
                onChange={changeBatchMode}
              />
            </div>

            {batchMode === 'SYSTEM' ? (
              linked ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="font-mono-num font-bold text-slate-900" dir="ltr">
                      {linked.batchNo}
                    </div>
                    <div className="text-slate-700 text-xs mt-0.5">{productOf(linked)}</div>
                    <div className="flex items-center gap-1 text-xs text-emerald-800 mt-0.5">
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      متصل به بچ‌رکورد سامانه{linked.issueDateFa ? ` — صدور ${toPersianDigits(linked.issueDateFa)}` : ''}
                    </div>
                  </div>
                  <span className="flex flex-wrap items-center gap-2">
                    {onOpenBatch && complaint && (
                      <button
                        type="button"
                        onClick={() => confirmDiscardThen(dirty, () => onOpenBatch(linked.id))}
                        className="btn btn-sm btn-secondary"
                      >
                        <FileText className="w-4 h-4" />
                        رفتن به بچ {linked.batchNo}
                      </button>
                    )}
                    <button type="button" onClick={() => set({ batchId: undefined, batchNo: '', productName: '' })} className="btn btn-sm btn-secondary">
                      تغییر
                    </button>
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="space-y-1.5">
                    <FieldLabel htmlFor={fe.control('product').id} required>
                      جست‌وجوی بچ‌رکورد
                    </FieldLabel>
                    <span className="relative block">
                      <Search className="w-4 h-4 text-slate-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        {...fe.control('product')}
                        value={batchQuery}
                        onChange={(e) => setBatchQuery(e.target.value)}
                        placeholder="شمارهٔ بچ، نام یا کد محصول"
                        className="field ps-9"
                        autoComplete="off"
                      />
                    </span>
                  </div>
                  {batchResults.length > 0 ? (
                    <ul className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100" aria-label="بچ‌رکوردهای یافت‌شده">
                      {batchResults.map((b) => (
                        <li key={b.id}>
                          <button type="button" onClick={() => pickBatch(b)} className="w-full text-start px-3 py-2 hover:bg-brand-50 focus-visible:bg-brand-50 cursor-pointer">
                            <span className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono-num font-bold" dir="ltr">
                                {b.batchNo}
                              </span>
                              {b.issueDateFa && <span className="text-xs text-slate-500 font-mono-num">صدور {toPersianDigits(b.issueDateFa)}</span>}
                            </span>
                            <span className="block text-xs text-slate-600">{productOf(b)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      {batches.length ? 'بچی با این مشخصات در سامانه پیدا نشد.' : 'هنوز بچی در سامانه صادر نشده است.'}
                      <button
                        type="button"
                        onClick={() => {
                          const typed = batchQuery.trim();
                          changeBatchMode('MANUAL');
                          set({ batchNo: typed });
                        }}
                        className="btn btn-sm btn-ghost"
                      >
                        <PencilLine className="w-4 h-4" />
                        ورود دستی
                      </button>
                    </p>
                  )}
                </div>
              )
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2 space-y-1.5">
                    <FieldLabel htmlFor={fe.control('product').id} required>
                      نام محصول
                    </FieldLabel>
                    <input {...fe.control('product')} value={fields.productName} onChange={(e) => set({ productName: e.target.value })} className="field" />
                  </div>
                  <div className="space-y-1.5">
                    <FieldLabel htmlFor="cmp-manual-batch" optional>
                      شمارهٔ بچ
                    </FieldLabel>
                    <input id="cmp-manual-batch" dir="ltr" value={fields.batchNo} onChange={(e) => set({ batchNo: e.target.value })} className="field font-mono-num" />
                  </div>
                </div>
                {knownBatch ? (
                  <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
                    بچ <span className="font-mono-num font-bold" dir="ltr">{knownBatch.batchNo}</span> در سامانه ثبت شده است.
                    <button type="button" onClick={() => pickBatch(knownBatch)} className="btn btn-sm btn-secondary">
                      <Link2 className="w-4 h-4" />
                      انتخاب از سامانه
                    </button>
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">بچی که پیش از سامانه صادر شده یا در فهرست نیست: نام محصول و در صورت وجود شمارهٔ بچ را وارد کنید.</p>
                )}
              </>
            )}
            {fe.errors.product && (
              <p id="complaint-product-error" className="field-error">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                {batchMode === 'SYSTEM' ? 'بچ مربوط را از فهرست انتخاب کنید، یا «ورود دستی» را انتخاب کنید.' : 'نام محصول را وارد کنید.'}
              </p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('shipmentDateFa').id} optional>
                  تاریخ ارسال محموله به مشتری
                </FieldLabel>
                {date('shipmentDateFa', fields.shipmentDateFa ?? '', (v) => set({ shipmentDateFa: v }))}
              </div>
            </div>
          </fieldset>

          <fieldset disabled={locked} className={section}>
            <legend className={legendCls}>۳. زمینه و شرح شکایت</legend>
            <div className="space-y-1.5">
              <FieldLabel required>زمینهٔ شکایت (یک یا چند مورد)</FieldLabel>
              <div {...fe.control('complaintAreas')} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-2 pt-1" role="group" aria-label="زمینهٔ شکایت">
                {COMPLAINT_AREAS.map((a) => (
                  <label key={a.id} className="flex items-start gap-2 font-medium text-slate-800 cursor-pointer">
                    <input type="checkbox" className="mt-1" checked={areas.includes(a.id)} onChange={() => toggleArea(a.id)} />
                    <span>{a.titleFa}</span>
                  </label>
                ))}
              </div>
              {fe.message('complaintAreas')}
              {areas.includes('OTHER') && (
                <input
                  value={fields.otherArea ?? ''}
                  onChange={(e) => set({ otherArea: e.target.value })}
                  placeholder="سایر موارد: چه زمینه‌ای؟"
                  aria-label="توضیح سایر موارد"
                  className="field mt-2"
                />
              )}
            </div>
            <div className="space-y-1.5">
              <FieldLabel htmlFor={fe.control('description').id} required>
                شرح شکایت
              </FieldLabel>
              <textarea
                {...fe.control('description')}
                rows={3}
                value={fields.description}
                onChange={(e) => set({ description: e.target.value })}
                placeholder="طبق نامهٔ شمارهٔ … مورخ …"
                className="field"
              />
              {fe.message('description')}
            </div>
          </fieldset>

          <fieldset data-step="MEETING" disabled={locked} className={section}>
            <legend className={legendCls}>۴. جلسهٔ کمیتهٔ بررسی شکایت و نتیجه‌گیری</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('meetingDateFa').id}>تاریخ جلسه</FieldLabel>
                {date('meetingDateFa', fields.meetingDateFa ?? '', (v) => set({ meetingDateFa: v }))}
              </div>
            </div>
            <div className="space-y-1.5">
              <FieldLabel>
                اعضای کمیتهٔ بررسی شکایت مشتری{' '}
                <span className="font-normal text-xs text-slate-500">(حداکثر {toPersianDigits(COMMITTEE_MAX)} نفر؛ امضا روی فرم چاپی)</span>
              </FieldLabel>
              <div {...fe.control('committee')} className="space-y-2">
                {committee.map((m, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <span className="w-6 text-center font-mono-num text-slate-500 text-xs">{toPersianDigits(i + 1)}</span>
                    <input
                      value={m.name}
                      onChange={(e) => setMember(i, { name: e.target.value })}
                      placeholder="نام و نام خانوادگی"
                      aria-label={`نام عضو ${i + 1} کمیته`}
                      className="field flex-1 min-w-40"
                    />
                    <input
                      value={m.role ?? ''}
                      onChange={(e) => setMember(i, { role: e.target.value })}
                      placeholder="سمت (اختیاری)"
                      aria-label={`سمت عضو ${i + 1} کمیته`}
                      className="field flex-1 min-w-32"
                    />
                    <button
                      type="button"
                      onClick={() => set({ committee: committee.filter((_, j) => j !== i) })}
                      className="btn btn-ghost btn-icon h-9 w-9 text-red-700"
                      aria-label={`حذف عضو ${i + 1} کمیته`}
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {committee.length < COMMITTEE_MAX && (
                  <button type="button" onClick={() => set({ committee: [...committee, { name: '' }] })} className="btn btn-sm btn-secondary">
                    <Plus className="w-4 h-4" />
                    افزودن عضو کمیته
                  </button>
                )}
              </div>
              {fe.message('committee')}
            </div>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="cmp-investigation">نتایج حاصل از بررسی شکایت</FieldLabel>
              <textarea
                id="cmp-investigation"
                rows={4}
                value={fields.investigation}
                onChange={(e) => set({ investigation: e.target.value })}
                className="field"
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel>نتیجه</FieldLabel>
              <div className="flex flex-wrap gap-x-6 gap-y-2 pt-0.5" role="radiogroup" aria-label="نتیجهٔ بررسی شکایت">
                {MEETING_VERDICTS.map((v) => (
                  <label
                    key={v.id}
                    className={`flex items-center gap-1.5 font-semibold cursor-pointer ${v.id === 'ACCEPTED' ? 'text-amber-800' : v.id === 'REJECTED' ? 'text-slate-800' : 'text-slate-600'}`}
                  >
                    <input type="radio" name="complaint-verdict" checked={verdict === v.id} onChange={() => set({ meetingVerdict: v.id })} />
                    {v.titleFa}
                  </label>
                ))}
              </div>
              {verdict === 'REJECTED' && <p className="text-xs text-slate-600">شکایت وارد نیست: با نامهٔ پاسخ به مشتری بسته می‌شود.</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="cmp-internal-no">شمارهٔ فرم شکایت</FieldLabel>
                <input id="cmp-internal-no" value={fields.internalFormNo ?? ''} onChange={(e) => set({ internalFormNo: e.target.value })} className="field font-mono-num" />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('internalFormDateFa').id}>تاریخ فرم شکایت</FieldLabel>
                {date('internalFormDateFa', fields.internalFormDateFa ?? '', (v) => set({ internalFormDateFa: v }))}
              </div>
            </div>
          </fieldset>

          <fieldset data-step="REPLY" disabled={locked} className={section}>
            <legend className={legendCls}>۵. پاسخ به مشتری و پیگیری</legend>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor="cmp-reply-no">شمارهٔ نامهٔ پاسخ به مشتری</FieldLabel>
                <input id="cmp-reply-no" value={fields.replyLetterNo ?? ''} onChange={(e) => set({ replyLetterNo: e.target.value })} className="field" />
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('replyLetterDateFa').id}>تاریخ نامهٔ پاسخ</FieldLabel>
                {date('replyLetterDateFa', fields.replyLetterDateFa ?? '', (v) => set({ replyLetterDateFa: v }))}
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('satisfactionFormDateFa').id}>تاریخ دریافت فرم ارزیابی رضایت</FieldLabel>
                {date('satisfactionFormDateFa', fields.satisfactionFormDateFa ?? '', (v) => set({ satisfactionFormDateFa: v }))}
              </div>
            </div>
          </fieldset>

          {complaint && hasLegacyFields(complaint) && (
            <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
              <summary className="cursor-pointer font-semibold flex items-center gap-1">
                <ChevronDown className="w-4 h-4" />
                اطلاعات نسخهٔ قبلی فرم (فقط خواندنی)
              </summary>
              <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 leading-6">
                {complaint.complaintType && <div><dt className="inline font-semibold">نوع: </dt><dd className="inline">{LEGACY_COMPLAINT_TYPE_FA[complaint.complaintType]}</dd></div>}
                {complaint.severity && <div><dt className="inline font-semibold">اهمیت: </dt><dd className="inline">{LEGACY_SEVERITY_FA[complaint.severity]}</dd></div>}
                {complaint.decision && <div><dt className="inline font-semibold">تصمیم: </dt><dd className="inline">{LEGACY_DECISION_FA[complaint.decision]}</dd></div>}
                {complaint.deviationFormNo && <div><dt className="inline font-semibold">فرم انحراف: </dt><dd className="inline">{complaint.deviationFormNo}</dd></div>}
                {complaint.recall && (
                  <div className="sm:col-span-2">
                    <dt className="inline font-semibold">فراخوان: </dt>
                    <dd className="inline">
                      کلاس {complaint.recall.recallClass}، اعلام به سازمان {toPersianDigits(complaint.recall.regulatorNotifiedFa || '—')}، فراخوان{' '}
                      {toPersianDigits(complaint.recall.recallDateFa || '—')}، {complaint.recall.quantity || '—'}
                    </dd>
                  </div>
                )}
                {complaint.rootCause && <div className="sm:col-span-2"><dt className="inline font-semibold">علت ریشه‌ای: </dt><dd className="inline">{complaint.rootCause}</dd></div>}
                {complaint.meetingNotes && <div className="sm:col-span-2"><dt className="inline font-semibold">جمع‌بندی جلسه: </dt><dd className="inline">{complaint.meetingNotes}</dd></div>}
              </dl>
            </details>
          )}

          {complaint && <RecordHistory events={complaintTimeline(complaint)} />}
          {complaint && (
            <div className="text-xs text-slate-600 leading-6 pt-2 border-t border-slate-100">
              ثبت توسط {complaint.registeredBy} در {isoFa(complaint.registeredAtIso)}
              {complaint.closedAtIso && (
                <>
                  {' '}— بسته‌شده توسط {complaint.closedBy} در {isoFa(complaint.closedAtIso)}: {complaint.closeNote}
                </>
              )}
              {auditHref && (
                <a href={auditHref} className="touch-hit ms-2 font-semibold text-brand-800 underline underline-offset-2">
                  سابقهٔ ممیزی این رکورد
                </a>
              )}
            </div>
          )}
        </div>

        {fe.summary}
        {printNotice && <div className="mx-5 my-2">{printNotice}</div>}
        {error && !fe.count && <ErrorNotice className="mx-5 my-2">{error}</ErrorNotice>}

        <FormFooter
          leading={
            footer ? (
              <>
                {/* Closing works on the saved complaint: unsaved changes are saved first */}
                <fieldset disabled={dirty} className="contents">
                  {footer}
                </fieldset>
                {dirty && <span className="text-amber-800 font-semibold">ابتدا تغییرات را ذخیره کنید.</span>}
              </>
            ) : undefined
          }
        >
          {complaint && onPrint && (
            <button
              type="button"
              onClick={onPrint}
              disabled={dirty}
              title={dirty ? 'ابتدا تغییرات را ذخیره کنید.' : 'چاپ فرم شکایت مشتری با امضای کمیته روی کاغذ'}
              className="btn btn-secondary"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              چاپ فرم شکایت
            </button>
          )}
          <button type="button" onClick={() => confirmDiscardThen(dirty, onClose)} className="btn btn-ghost">
            {locked ? 'بستن' : 'انصراف'}
          </button>
          {!locked && (
            <button type="submit" disabled={busy} className="btn btn-primary">
              {busy && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {complaint ? 'ذخیره تغییرات' : 'ثبت شکایت'}
            </button>
          )}
        </FormFooter>
      </form>
    </Dialog>
  );
}
