import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Loader2, Lock } from 'lucide-react';
import { ApiError } from '../api/client';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import {
  CHANGE_REQUEST_DECISIONS,
  CHANGE_REQUEST_STATUS_FA,
  CHANGE_REQUEST_TYPES,
  ChangeRequest,
  ChangeRequestField,
  changeRequestFieldErrors,
  ChangeRequestFields,
  changeRequestNextStep,
  ChangeRequestType,
} from '../domain/changeRequest';
import { MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { formatShamsiDate, getTodayJalaliParts } from '../utils/shamsiDate';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { confirmDiscardThen, Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { RecordHistory } from './ui/Timeline';
import { changeRequestTimeline } from '../domain/recordTimeline';
import { useFieldErrors } from './ui/FieldErrors';
import { SearchField } from './ui/SearchField';
import { matchesSearch, searchTerms } from '../utils/search';
import { isoFa } from '../domain/auditLabels';
import { useVisibleUnits } from '../hooks/useVisibleUnits';
import { FieldLabel, FormContextStrip, FormFooter, FormSection } from './ui/FormLayout';

const today = () => {
  const t = getTodayJalaliParts();
  return formatShamsiDate(t.jy, t.jm, t.jd);
};

const documentNameOf = (product: MasterBatchRecord) => `بچ‌رکورد ${product.nameFa}`;
const unitNameOf = (product: MasterBatchRecord) => PRODUCTION_UNITS.find((u) => u.id === product.unitId)?.nameFa ?? '';

/**
 * Registers or edits a change request, laid out like the paper form TEM-QA-SOP-001/F.07.00.
 * Once a version is open on the request, its type, product and decision are locked; a closed
 * request keeps only the follow-up fields editable.
 */
export function ChangeRequestDialog({
  request,
  products,
  initial,
  readOnly = false,
  onSave,
  onClose,
  footer,
  footerError,
  auditHref,
}: {
  /** The audit trail of this request (shown to those who may read it) */
  auditHref?: string;
  /** Request to edit; omitted to register a new one */
  request?: ChangeRequest;
  /** Latest version of each product */
  products: MasterBatchRecord[];
  /** Prefilled fields of a new request */
  initial?: Partial<ChangeRequestFields>;
  readOnly?: boolean;
  onSave: (fields: ChangeRequestFields) => Promise<ChangeRequest>;
  onClose: () => void;
  /** Workflow actions shown under the form (open a version, cancel, ...) */
  footer?: React.ReactNode;
  /** Why a workflow action failed: shown in the form, where the action was taken */
  footerError?: string | null;
}) {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const [fields, setFields] = useState<ChangeRequestFields>(() => {
    if (request) {
      const { formDate, requestType, requestingUnit, productId, documentName, documentCode, reason, requesterManager, qaDecision, meetingResults, affectedDocuments, actionsTaken } = request;
      return { formDate, requestType, requestingUnit, productId, documentName, documentCode, reason, requesterManager, qaDecision, meetingResults, affectedDocuments, actionsTaken };
    }
    const product = products.find((p) => p.productId === initial?.productId);
    return {
      formDate: today(),
      requestType: initial?.requestType ?? 'CHANGE',
      requestingUnit: product ? unitNameOf(product) : '',
      productId: initial?.productId,
      documentName: product ? documentNameOf(product) : '',
      documentCode: product?.code ?? '',
      reason: '',
      requesterManager: '',
      qaDecision: 'PENDING',
      meetingResults: '',
      affectedDocuments: '',
      actionsTaken: '',
      ...initial,
    };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the form opened with: closing it with other values asks first
  const [initialFields] = useState(() => JSON.stringify(fields));

  const status = request?.status ?? 'OPEN';
  const nextStep = request ? changeRequestNextStep(request) : null;
  const closed = readOnly || status === 'COMPLETED' || status === 'CANCELLED';
  // A closed request still takes its follow-up fields, so their edits count too
  const dirty = !readOnly && JSON.stringify(fields) !== initialFields;
  const versionOpen = status === 'IN_PROGRESS';
  const lockCore = closed;
  const lockScope = closed || versionOpen;
  const set = (patch: Partial<ChangeRequestFields>) => setFields((f) => ({ ...f, ...patch }));

  const sortedProducts = useMemo(() => [...products].sort((a, b) => a.code.localeCompare(b.code)), [products]);
  // Search of the product list by code or name; the chosen product always stays in the list
  const [productQuery, setProductQuery] = useState('');
  const matchedProducts = useMemo(() => {
    const terms = searchTerms(productQuery);
    return sortedProducts.filter((p) => matchesSearch(terms, [p.code, p.nameFa, p.nameEn]));
  }, [sortedProducts, productQuery]);
  const shownProducts = sortedProducts.filter((p) => p.productId === fields.productId || matchedProducts.includes(p));

  const pickProduct = (productId: string) => {
    const product = products.find((p) => p.productId === productId);
    if (!product) return set({ productId: undefined });
    set({
      productId,
      documentName: documentNameOf(product),
      documentCode: product.code,
      requestingUnit: fields.requestingUnit || unitNameOf(product),
    });
  };

  const setType = (requestType: ChangeRequestType) =>
    set(requestType === 'CREATE' ? { requestType, productId: undefined } : { requestType });

  const fe = useFieldErrors<ChangeRequestField>('change-request');
  const { refresh } = fe;
  // Once errors are shown, each one goes away as soon as its field is fixed
  useEffect(() => refresh(changeRequestFieldErrors(fields)), [fields, refresh]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fe.show(changeRequestFieldErrors(fields))) return;
    setBusy(true);
    try {
      await onSave(fields);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : request ? 'خطا در ذخیرهٔ تغییرات.' : 'خطا در ثبت درخواست.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={request ? `درخواست ${request.requestNo}` : 'ثبت فرم درخواست ایجاد / تغییر بچ‌رکورد'}
      icon={ClipboardList}
      onClose={onClose}
      width="max-w-3xl"
      dirty={dirty && !busy}
      bodyClassName="min-h-0 flex-1 flex flex-col"
    >
      <form onSubmit={submit} className="min-h-0 flex-1 flex flex-col text-sm">
        <FormContextStrip
          items={[
            { label: 'کد فرم', value: 'TEM-QA-SOP-001/F.07.00', mono: true, dir: 'ltr' },
            request
              ? {
                  label: 'وضعیت',
                  value: <span className="chip chip-neutral">{CHANGE_REQUEST_STATUS_FA[request.status]}</span>,
                }
              : { value: 'شمارهٔ درخواست پس از ثبت تعیین می‌شود و باید روی فرم کاغذی نوشته شود.' },
            request && nextStep ? { label: 'گام بعدی', value: nextStep.titleFa } : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
          {versionOpen && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-5">
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                روی این درخواست نسخه {toPersianDigits(request?.mbrVersion ?? '')} باز است؛ نوع درخواست، محصول و تصمیم QA قابل تغییر نیست.
              </span>
            </div>
          )}

          <FormSection first title="۱. مشخصات درخواست" description="اطلاعات را از فرم کاغذی وارد کنید" disabled={lockCore}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('formDate').id} required>
                  تاریخ فرم
                </FieldLabel>
                <ShamsiDatePicker
                  value={toPersianDigits(fields.formDate)}
                  onChange={(v) => set({ formDate: v })}
                  compact
                  id={fe.control('formDate').id}
                  invalid={!!fe.errors.formDate}
                  describedBy={fe.control('formDate')['aria-describedby']}
                />
                {fe.message('formDate')}
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <FieldLabel htmlFor={fe.control('requestingUnit').id} required>
                  واحد درخواست‌کننده
                </FieldLabel>
                <input
                  {...fe.control('requestingUnit')}
                  list="cr-units"
                  value={fields.requestingUnit}
                  onChange={(e) => set({ requestingUnit: e.target.value })}
                  className="field"
                />
                {fe.message('requestingUnit')}
                <datalist id="cr-units">
                  {visibleUnits.map((u) => (
                    <option key={u.id} value={u.nameFa} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="space-y-1.5">
              <FieldLabel required>نوع درخواست</FieldLabel>
              <div {...fe.control('requestType')} className="flex flex-wrap gap-x-6 gap-y-2 pt-0.5" role="radiogroup" aria-label="نوع درخواست">
                {CHANGE_REQUEST_TYPES.map((t) => (
                  <label key={t.id} className="flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="cr-type"
                      checked={fields.requestType === t.id}
                      disabled={lockScope}
                      onChange={() => setType(t.id)}
                    />
                    {t.titleFa}
                  </label>
                ))}
              </div>
              {fe.message('requestType')}
            </div>
          </FormSection>

          <FormSection title="۲. مدرک و محصول" disabled={lockCore}>
            {fields.requestType !== 'CREATE' && (
              <div className="space-y-1.5">
                <FieldLabel htmlFor={fe.control('productId').id} required>
                  محصول (بچ‌رکورد موجود)
                </FieldLabel>
                {!lockScope && (
                  <SearchField
                    value={productQuery}
                    onChange={setProductQuery}
                    placeholder="جستجوی محصول: کد یا نام"
                  />
                )}
                <select
                  {...fe.control('productId')}
                  value={fields.productId ?? ''}
                  disabled={lockScope}
                  onChange={(e) => pickProduct(e.target.value)}
                  className="field"
                >
                  <option value="">انتخاب کنید…</option>
                  {shownProducts.map((p) => (
                    <option key={p.productId} value={p.productId}>
                      {p.code} — {p.nameFa}
                    </option>
                  ))}
                </select>
                {productQuery && !lockScope && (
                  <p className="text-xs text-slate-500" aria-live="polite">
                    {matchedProducts.length
                      ? `${toPersianDigits(matchedProducts.length)} محصول پیدا شد`
                      : 'محصولی با این جستجو پیدا نشد'}
                  </p>
                )}
                {fe.message('productId')}
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 space-y-1.5">
                <FieldLabel htmlFor={fe.control('documentName').id} required>
                  نام مدرک
                </FieldLabel>
                <input
                  {...fe.control('documentName')}
                  value={fields.documentName}
                  onChange={(e) => set({ documentName: e.target.value })}
                  placeholder={fields.requestType === 'CREATE' ? 'مثلاً بچ‌رکورد آسیکلوویر' : ''}
                  className="field"
                />
                {fe.message('documentName')}
              </div>
              <div className="space-y-1.5">
                <FieldLabel htmlFor="cr-doc-code" optional>
                  کد مدرک
                </FieldLabel>
                <input
                  id="cr-doc-code"
                  dir="ltr"
                  value={fields.documentCode}
                  onChange={(e) => set({ documentCode: e.target.value })}
                  className="field font-mono-num"
                />
              </div>
            </div>
          </FormSection>

          <FormSection title="۳. شرح و دلیل درخواست" disabled={lockCore}>
            <div className="space-y-1.5">
              <FieldLabel htmlFor={fe.control('reason').id} required>
                دلیل تغییر / ایجاد / حذف
              </FieldLabel>
              <textarea
                {...fe.control('reason')}
                rows={3}
                value={fields.reason}
                onChange={(e) => set({ reason: e.target.value })}
                className="field"
              />
              {fe.message('reason')}
            </div>
            <div className="md:w-1/2 space-y-1.5">
              <FieldLabel htmlFor="cr-requester-manager" optional>
                نام مدیر واحد درخواست‌کننده
              </FieldLabel>
              <input
                id="cr-requester-manager"
                value={fields.requesterManager}
                onChange={(e) => set({ requesterManager: e.target.value })}
                className="field"
              />
            </div>
          </FormSection>

          <FormSection title="۴. تکمیل توسط مدیر تضمین کیفیت" disabled={lockCore}>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-0.5" role="radiogroup" aria-label="تصمیم مدیر تضمین کیفیت">
              {CHANGE_REQUEST_DECISIONS.map((d) => (
                <label key={d.id} className="flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="radio"
                    name="cr-decision"
                    checked={fields.qaDecision === d.id}
                    disabled={lockScope}
                    onChange={() => set({ qaDecision: d.id })}
                  />
                  {d.titleFa}
                </label>
              ))}
            </div>
            {(fields.qaDecision === 'MEETING' || fields.meetingResults) && (
              <div className="space-y-1.5">
                <FieldLabel htmlFor="cr-meeting-results">نتایج جلسهٔ هماهنگی</FieldLabel>
                <textarea
                  id="cr-meeting-results"
                  rows={2}
                  value={fields.meetingResults}
                  onChange={(e) => set({ meetingResults: e.target.value })}
                  className="field"
                />
              </div>
            )}
          </FormSection>

          <FormSection title="۵. پیگیری و مدارک تأثیرگرفته" disabled={readOnly}>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="cr-affected-docs" optional>
                مدارک تأثیرگرفته از ایجاد / تغییر / حذف مدرک
              </FieldLabel>
              <input
                id="cr-affected-docs"
                value={fields.affectedDocuments}
                onChange={(e) => set({ affectedDocuments: e.target.value })}
                className="field"
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="cr-actions-taken" optional>
                اقدامات انجام‌شده
              </FieldLabel>
              <textarea
                id="cr-actions-taken"
                rows={2}
                value={fields.actionsTaken}
                onChange={(e) => set({ actionsTaken: e.target.value })}
                className="field"
              />
            </div>
          </FormSection>

          {request && <RecordHistory events={changeRequestTimeline(request)} />}
          {request && (
            <div className="text-xs text-slate-600 leading-6 pt-2 border-t border-slate-100">
              ثبت توسط {request.registeredBy} در {isoFa(request.registeredAtIso)}
              {request.closeNote && <> — {request.closeNote}</>}
              {auditHref && (
                <a href={auditHref} className="touch-hit ms-2 font-semibold text-brand-800 underline underline-offset-2">
                  سابقهٔ ممیزی این رکورد
                </a>
              )}
            </div>
          )}
        </div>

        {fe.summary}
        {error && !fe.count && <ErrorNotice className="mx-5 my-2">{error}</ErrorNotice>}
        {footerError && <ErrorNotice className="mx-5 my-2">{footerError}</ErrorNotice>}

        <FormFooter
          leading={
            footer ? (
              <>
                {/* The workflow actions work on the saved request: unsaved changes are saved first */}
                <fieldset disabled={dirty} className="contents">
                  {footer}
                </fieldset>
                {dirty && <span className="text-amber-800 font-semibold">ابتدا تغییرات را ذخیره کنید.</span>}
              </>
            ) : undefined
          }
        >
          <button type="button" onClick={() => confirmDiscardThen(dirty, onClose)} className="btn btn-ghost">
            {readOnly ? 'بستن' : 'انصراف'}
          </button>
          {!readOnly && (
            <button type="submit" disabled={busy} className="btn btn-primary">
              {busy && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {request ? 'ذخیره تغییرات' : 'ثبت درخواست'}
            </button>
          )}
        </FormFooter>
      </form>
    </Dialog>
  );
}
