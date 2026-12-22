import React, { useState } from 'react';
import { Archive, CalendarClock, PenLine, Trash2 } from 'lucide-react';
import { destructionDueDateFa, DESTRUCTION_SOP } from '../domain/retention';
import { shamsiDayNumber } from '../domain/reportStats';
import { BprProduct } from '../types/bpr';
import { formatShamsiDate, getTodayJalaliParts } from '../utils/shamsiDate';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { FieldHint, FieldLabel, FormContextStrip, FormFooter, FormSection } from './ui/FormLayout';

/**
 * Archive of a record returned from production (QA's decision, if one was asked, done): the
 * archive date, and the product's expiry date when it is not recorded yet, since the record is
 * kept until a year after it (without it no destruction date can be set)
 */
export function ArchiveDialog({
  batch,
  onSave,
  onClose,
}: {
  batch: BprProduct;
  onSave: (input: { archiveDateFa: string; expiryDateFa?: string }) => void;
  onClose: () => void;
}) {
  const [todayFa] = useState(() => {
    const today = getTodayJalaliParts();
    return formatShamsiDate(today.jy, today.jm, today.jd);
  });
  const initialExpiryFa = batch.expiryDateFa ?? '';
  const [archiveDateFa, setArchiveDateFa] = useState(todayFa);
  const [expiryDateFa, setExpiryDateFa] = useState(initialExpiryFa);
  const archiveDay = shamsiDayNumber(archiveDateFa);
  const returnDay = shamsiDayNumber(batch.returnDateFa);
  const error =
    archiveDay === null
      ? 'تاریخ بایگانی را وارد کنید.'
      : returnDay !== null && archiveDay < returnDay
        ? `تاریخ بایگانی پیش از تاریخ برگشت (${batch.returnDateFa}) است.`
        : archiveDay > (shamsiDayNumber(todayFa) ?? archiveDay)
          ? 'تاریخ بایگانی در آینده است.'
          : null;
  const due = destructionDueDateFa(expiryDateFa);
  const dirty = archiveDateFa !== todayFa || expiryDateFa !== initialExpiryFa;

  return (
    <Dialog
      title={`ثبت بایگانی بچ‌رکورد ${batch.batchNo}`}
      icon={Archive}
      subtitle="ثبت تاریخ بایگانی فیزیکی و محاسبهٔ خودکار دورهٔ نگهداری بچ‌رکورد"
      onClose={onClose}
      width="max-w-lg"
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={dirty}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (error) return;
          const expiry = expiryDateFa.trim();
          onSave({ archiveDateFa, ...(expiry && expiry !== (batch.expiryDateFa ?? '') ? { expiryDateFa: expiry } : {}) });
          onClose();
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            batch.nameFa ? { label: 'محصول', value: batch.nameFa } : null,
            { label: 'برگشت از تولید', value: batch.returnDateFa || '—', mono: true },
            batch.qaReview?.decidedBy ? { label: 'تصمیم QA', value: batch.qaReview.decidedBy } : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <FormSection first>
            <div className="grid gap-3 sm:grid-cols-2 items-start">
              <div className="space-y-1.5">
                <FieldLabel required>تاریخ بایگانی</FieldLabel>
                <ShamsiDatePicker value={archiveDateFa} onChange={(fa) => setArchiveDateFa(fa)} compact />
              </div>
              <div className="space-y-1.5">
                <FieldLabel optional>تاریخ انقضای محصول</FieldLabel>
                <ShamsiDatePicker value={expiryDateFa} onChange={(fa) => setExpiryDateFa(fa)} compact allowClear />
                <FieldHint>برای تعیین سررسید امحا (یک سال پس از انقضا)</FieldHint>
              </div>
            </div>
            {error && <ErrorNotice>{error}</ErrorNotice>}
          </FormSection>
        </div>

        <FormFooter
          missing={error ? ['تاریخ بایگانی معتبر'] : []}
          hint={
            due ? (
              <>
                نگهداری تا <span className="font-mono-num font-semibold text-slate-800">{due}</span> (یک سال پس از انقضا)
              </>
            ) : (
              'بدون تاریخ انقضا، سررسید امحا محاسبه نمی‌شود.'
            )
          }
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!!error} className="btn btn-primary">
            ثبت بایگانی
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}

/** Product expiry date of a batch; the destruction due date follows from it */
export function ExpiryDialog({
  batch,
  onSave,
  onClose,
}: {
  batch: BprProduct;
  onSave: (expiryDateFa: string) => void;
  onClose: () => void;
}) {
  const initialExpiryFa = batch.expiryDateFa ?? '';
  const [expiryDateFa, setExpiryDateFa] = useState(initialExpiryFa);
  const due = destructionDueDateFa(expiryDateFa);
  const dirty = expiryDateFa !== initialExpiryFa;

  return (
    <Dialog
      title={`تاریخ انقضای محصول — بچ ${batch.batchNo}`}
      icon={CalendarClock}
      subtitle="تعیین یا به‌روزرسانی تاریخ انقضا برای محاسبهٔ سررسید امحا"
      onClose={onClose}
      width="max-w-md"
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={dirty}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(expiryDateFa.trim());
          onClose();
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            batch.nameFa ? { label: 'محصول', value: batch.nameFa } : null,
            batch.archiveDateFa ? { label: 'تاریخ بایگانی', value: batch.archiveDateFa, mono: true } : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
          <div className="space-y-1.5">
            <FieldLabel optional>تاریخ انقضا</FieldLabel>
            <ShamsiDatePicker value={expiryDateFa} onChange={(fa) => setExpiryDateFa(fa)} compact allowClear />
            <FieldHint>بچ‌رکورد بایگانی‌شده تا یک سال پس از تاریخ انقضای محصول نگهداری می‌شود.</FieldHint>
          </div>
        </div>

        <FormFooter
          hint={
            due ? (
              <>
                سررسید امحا: <span className="font-mono-num font-semibold text-slate-800">{due}</span>
              </>
            ) : (
              'پس از انتخاب انقضا، سررسید امحا نمایش داده می‌شود.'
            )
          }
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" className="btn btn-primary">
            ثبت
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}

/**
 * Destruction of the archived paper record after its retention (TEM-QA-SOP-022 note 10): date,
 * destruction minutes number and a note, then an e-signature. The electronic record is kept.
 */
export function DestructionDialog({
  batch,
  onNext,
  onClose,
}: {
  batch: BprProduct;
  onNext: (input: { dateFa: string; reference: string; note: string }) => void;
  onClose: () => void;
}) {
  const [defaultDateFa] = useState(() => {
    const today = getTodayJalaliParts();
    return formatShamsiDate(today.jy, today.jm, today.jd);
  });
  const [dateFa, setDateFa] = useState(defaultDateFa);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  const missing: string[] = [];
  if (!dateFa.trim()) missing.push('تاریخ امحا');
  if (!reference.trim()) missing.push('شمارهٔ صورتجلسهٔ امحا');
  const ready = missing.length === 0;
  const dirty = dateFa !== defaultDateFa || reference.trim() !== '' || note.trim() !== '';

  return (
    <Dialog
      title={`ثبت امحای بچ‌رکورد ${batch.batchNo}`}
      icon={Trash2}
      subtitle={`ثبت امحای نسخهٔ کاغذی طبق ${DESTRUCTION_SOP} (رکورد الکترونیکی حفظ می‌شود)`}
      onClose={onClose}
      width="max-w-lg"
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={dirty}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onNext({ dateFa: dateFa.trim(), reference: reference.trim(), note: note.trim() });
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            { label: 'بایگانی', value: batch.archiveDateFa || '—', mono: true },
            { label: 'انقضای محصول', value: batch.expiryDateFa || '—', mono: true },
            { label: 'سررسید امحا', value: destructionDueDateFa(batch.expiryDateFa) ?? '—', mono: true },
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <FormSection first>
            <div className="grid gap-3 sm:grid-cols-2 items-start">
              <div className="space-y-1.5">
                <FieldLabel required>تاریخ امحا</FieldLabel>
                <ShamsiDatePicker value={dateFa} onChange={(fa) => setDateFa(fa)} compact />
              </div>
              <label className="block space-y-1.5">
                <FieldLabel required>شمارهٔ صورتجلسهٔ امحا</FieldLabel>
                <input
                  id="destruction-reference"
                  required
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className="field font-mono-num"
                  dir="ltr"
                />
              </label>
            </div>
            <label className="block space-y-1.5">
              <FieldLabel optional>توضیحات</FieldLabel>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="توضیحات تکمیلی دربارهٔ امحای نسخهٔ کاغذی…"
                className="field"
              />
            </label>
          </FormSection>
        </div>

        <FormFooter
          missing={missing}
          hint="با امضای الکترونیکی ثبت می‌شود؛ رکورد الکترونیکی و سوابق حذف نمی‌شوند."
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!ready} className="btn btn-danger">
            <PenLine className="w-4 h-4" aria-hidden="true" />
            ادامه و امضا
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
}
