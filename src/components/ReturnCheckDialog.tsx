import React, { useMemo, useState } from 'react';
import { AlertTriangle, ClipboardCheck, PenLine } from 'lucide-react';
import { ReturnCheckInput } from '../domain/batchReturn';
import { describeYieldRange, hasYieldReference, suggestYieldStatus, YIELD_STATUS_FA } from '../domain/yield';
import { BprProduct, YieldReference, YieldStatus } from '../types/bpr';
import { formatShamsiDate, getTodayJalaliParts } from '../utils/shamsiDate';
import { toPersianDigits } from '../utils/pagination';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { Dialog } from './ui/Dialog';
import {
  FieldHint,
  FieldLabel,
  FormContextStrip,
  FormFooter,
  FormSection,
  SegmentedControl,
  type SegmentedOption,
} from './ui/FormLayout';

const YIELD_OPTIONS: readonly SegmentedOption<YieldStatus>[] = [
  { value: 'IN_RANGE', label: YIELD_STATUS_FA.IN_RANGE, tone: 'success' },
  { value: 'BELOW', label: YIELD_STATUS_FA.BELOW, tone: 'warning' },
  { value: 'ABOVE', label: YIELD_STATUS_FA.ABOVE, tone: 'warning' },
];

/**
 * Hand-over of the paper batch record from production (TEM-QA-SOP-022 §7-2-8): the regulatory
 * unit checks it by eye and records the date, any deviation with its report form number
 * (TEM-QA-SOP-013/F.01) and the final yield from form F.11. Signed in the next step.
 */
export function ReturnCheckDialog({
  batch,
  reference,
  onNext,
  onClose,
}: {
  batch: BprProduct;
  /** Yield reference at this batch's size */
  reference?: YieldReference;
  onNext: (input: ReturnCheckInput) => void;
  onClose: () => void;
}) {
  const [defaultReturnDateFa] = useState(() => {
    const today = getTodayJalaliParts();
    return formatShamsiDate(today.jy, today.jm, today.jd);
  });
  const initialExpiryFa = batch.expiryDateFa ?? '';

  const [returnDateFa, setReturnDateFa] = useState(defaultReturnDateFa);
  const [checked, setChecked] = useState(false);
  const [hasDeviation, setHasDeviation] = useState(false);
  const [formNo, setFormNo] = useState('');
  const [reason, setReason] = useState('');
  const [yieldText, setYieldText] = useState('');
  const [chosenStatus, setChosenStatus] = useState<YieldStatus | null>(null);
  const [expiryDateFa, setExpiryDateFa] = useState(initialExpiryFa);

  const yieldPercent = yieldText.trim() === '' ? null : Number(yieldText);
  const suggested = useMemo(() => suggestYieldStatus(yieldPercent, reference), [yieldPercent, reference]);
  // The program suggests; the user's choice wins
  const status = chosenStatus ?? suggested;
  const range = describeYieldRange(reference);

  const missing: string[] = [];
  if (!returnDateFa.trim()) missing.push('تاریخ تحویل');
  if (!checked) missing.push('تأیید بررسی چشمی');
  if (hasDeviation && !formNo.trim()) missing.push('شمارهٔ فرم انحراف');
  if (hasDeviation && !reason.trim()) missing.push('شرح انحراف');
  if (yieldPercent === null || !Number.isFinite(yieldPercent)) missing.push('درصد راندمان');
  if (!status) missing.push('وضعیت راندمان');

  const ready = missing.length === 0;
  const dirty =
    checked ||
    hasDeviation ||
    formNo.trim() !== '' ||
    reason.trim() !== '' ||
    yieldText.trim() !== '' ||
    chosenStatus !== null ||
    returnDateFa !== defaultReturnDateFa ||
    expiryDateFa !== initialExpiryFa;

  return (
    <Dialog
      title={`تحویل و تطبیق بچ‌رکورد ${batch.batchNo}`}
      icon={ClipboardCheck}
      subtitle="روش اجرایی TEM-QA-SOP-022 — ثبت تاریخ تحویل، بررسی چشمی، انحراف و راندمان نهایی"
      onClose={onClose}
      width="max-w-2xl"
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={dirty}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready || yieldPercent === null || !status) return;
          onNext({
            returnDateFa,
            visuallyChecked: true,
            deviation: hasDeviation ? { formNo: formNo.trim(), reason: reason.trim() } : null,
            yieldPercent,
            yieldStatus: status,
            ...(expiryDateFa.trim() ? { expiryDateFa: expiryDateFa.trim() } : {}),
          });
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            batch.nameFa ? { label: 'محصول', value: batch.nameFa } : null,
            batch.batchSize ? { label: 'سایز بچ', value: toPersianDigits(batch.batchSize), mono: true } : null,
            hasYieldReference(reference) && reference.standardQuantity !== null
              ? { label: 'مقدار استاندارد MBR', value: `${reference.standardQuantity} ${reference.unit}`, mono: true, dir: 'ltr' }
              : null,
            range ? { label: 'محدودهٔ مجاز راندمان', value: range, mono: true, dir: 'ltr' } : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <FormSection first title="۱. تاریخ‌ها و بررسی چشمی">
            <div className="grid gap-3 sm:grid-cols-2 items-start">
              <div className="space-y-1.5">
                <FieldLabel required>تاریخ تحویل از تولید</FieldLabel>
                <ShamsiDatePicker value={returnDateFa} onChange={(fa) => setReturnDateFa(fa)} compact />
              </div>
              <div className="space-y-1.5">
                <FieldLabel optional>تاریخ انقضای محصول</FieldLabel>
                <ShamsiDatePicker
                  value={expiryDateFa}
                  onChange={(fa) => setExpiryDateFa(fa)}
                  compact
                  allowClear
                  placeholder="از برگهٔ آزادسازی / برچسب"
                />
                <FieldHint>برای محاسبهٔ خودکار سررسید امحا (یک سال پس از انقضا)</FieldHint>
              </div>
            </div>

            <label
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 transition-colors cursor-pointer ${
                checked ? 'border-brand-300 bg-brand-50/50' : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
              }`}
            >
              <input
                id="return-checked"
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-1 shrink-0"
              />
              <span className="space-y-0.5">
                <span className="block font-semibold text-slate-800 leading-5">
                  بچ‌رکورد برگشتی به‌صورت چشمی بررسی و تطبیق شد (صفحات و مندرجات).
                  <span className="text-red-600 ms-1" aria-hidden="true">
                    *
                  </span>
                </span>
                <span className="block text-xs text-slate-600 leading-5">
                  تطبیق کد QR صفحات هر نسخهٔ چاپی جداگانه در بخش «تطبیق صفحات برگشتی» انجام می‌شود.
                </span>
              </span>
            </label>
          </FormSection>

          <FormSection title="۲. گزارش انحراف" description="فرم TEM-QA-SOP-013/F.01">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                id="return-deviation"
                type="checkbox"
                checked={hasDeviation}
                onChange={(e) => setHasDeviation(e.target.checked)}
              />
              <span className="font-medium text-slate-800">این بچ در تولید انحراف داشته است</span>
            </label>
            {hasDeviation && (
              <div className="grid gap-3 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] items-start pt-1">
                <label className="block space-y-1.5">
                  <FieldLabel required>شمارهٔ فرم انحراف</FieldLabel>
                  <input
                    id="return-deviation-form"
                    required
                    value={formNo}
                    onChange={(e) => setFormNo(e.target.value)}
                    placeholder="مثلاً DEV-1405-012"
                    className="field font-mono-num"
                    dir="ltr"
                  />
                </label>
                <label className="block space-y-1.5">
                  <FieldLabel required>دلیل و شرح انحراف</FieldLabel>
                  <textarea
                    id="return-deviation-reason"
                    required
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="شرح کوتاه انحراف و شمارهٔ گزارش مرتبط…"
                    className="field"
                  />
                </label>
              </div>
            )}
          </FormSection>

          <FormSection title="۳. راندمان نهایی" description="از فرم راندمان F.11 بچ‌رکورد">
            {!hasYieldReference(reference) && (
              <FieldHint>مرجع راندمان در MBR این محصول تعریف نشده است؛ وضعیت راندمان را مطابق فرم کاغذی انتخاب کنید.</FieldHint>
            )}
            <div className="grid gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-start">
              <label className="block space-y-1.5">
                <FieldLabel required>راندمان نهایی (٪)</FieldLabel>
                <input
                  id="return-yield"
                  required
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={0}
                  max={1000}
                  value={yieldText}
                  onChange={(e) => {
                    setYieldText(e.target.value);
                    setChosenStatus(null);
                  }}
                  placeholder="مثلاً 96.5"
                  className="field font-mono-num"
                  dir="ltr"
                />
              </label>
              <div className="space-y-1.5">
                <FieldLabel required>وضعیت راندمان</FieldLabel>
                <SegmentedControl
                  name="yield-status"
                  ariaLabel="وضعیت راندمان"
                  options={YIELD_OPTIONS}
                  value={status}
                  onChange={setChosenStatus}
                />
                {suggested && chosenStatus === null && (
                  <FieldHint>پیشنهاد خودکار برنامه بر اساس محدودهٔ مجاز MBR</FieldHint>
                )}
              </div>
            </div>
            {status && status !== 'IN_RANGE' && !hasDeviation && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 leading-5">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
                <span>
                  راندمان «{YIELD_STATUS_FA[status]}» است؛ طبق نکتهٔ ۷ روش اجرایی، انحراف آن باید با فرم گزارش انحراف پیگیری شود.
                </span>
              </div>
            )}
          </FormSection>
        </div>

        <FormFooter
          missing={missing}
          hint="ثبت با امضای الکترونیکی انجام می‌شود و وضعیت بچ به «برگشت‌داده‌شده» تغییر می‌کند."
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!ready} className="btn btn-sign">
            <PenLine className="w-4 h-4 btn-sign-icon" aria-hidden="true" />
            ادامه و امضا
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
