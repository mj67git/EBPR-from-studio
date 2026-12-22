import React, { useState } from 'react';
import { Edit3, Save } from 'lucide-react';
import { ApiError } from '../api/client';
import { BatchHeaderPatch } from '../domain/batch';
import { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { Dialog } from './ui/Dialog';
import { ErrorNotice } from './ui/ErrorNotice';
import { FieldLabel, FormContextStrip, FormFooter, FormSection } from './ui/FormLayout';

interface BatchHeaderDialogProps {
  batch: BprProduct;
  onSave: (patch: BatchHeaderPatch, reason: string) => Promise<unknown>;
  onClose: () => void;
}

/** Correction of an issued batch's header; every change is audited with its reason. */
export const BatchHeaderDialog: React.FC<BatchHeaderDialogProps> = ({ batch, onSave, onClose }) => {
  const [patch, setPatch] = useState<BatchHeaderPatch>({
    batchNo: batch.batchNo,
    batchSize: batch.batchSize,
    issueDateFa: batch.issueDateFa,
    issueDateEn: batch.issueDateEn,
    permissionDateFa: batch.permissionDateFa,
    shamsiYear: batch.shamsiYear,
    previousProductNameAndBatch: batch.previousProductNameAndBatch,
  });
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty =
    !!reason.trim() ||
    (Object.keys(patch) as (keyof BatchHeaderPatch)[]).some((k) => (patch[k] ?? '') !== ((batch as unknown as Record<string, unknown>)[k] ?? ''));

  const set = <K extends keyof BatchHeaderPatch>(key: K, value: BatchHeaderPatch[K]) =>
    setPatch((prev) => ({ ...prev, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const size = parseFloat(String(patch.batchSize ?? '').replace(/[^\d.]/g, ''));
      await onSave({ ...patch, ...(Number.isFinite(size) ? { batchSizeNumeric: size } : {}) }, reason);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'خطا در ذخیره.');
    } finally {
      setBusy(false);
    }
  };

  const missing = reason.trim() ? [] : ['دلیل اصلاح'];

  return (
    <Dialog
      title={`اصلاح مشخصات بچ ${batch.batchNo}`}
      icon={Edit3}
      subtitle="فرمول ساخت بچ قابل تغییر نیست؛ تغییرات همراه با دلیل در سابقهٔ ممیزی ثبت می‌شود."
      onClose={onClose}
      width="max-w-xl"
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={dirty && !busy}
    >
      <form onSubmit={submit} className="min-h-0 flex-1 flex flex-col text-sm">
        <FormContextStrip
          items={[
            batch.nameFa ? { label: 'محصول', value: batch.nameFa } : null,
            batch.mbrVersion ? { label: 'نسخهٔ MBR', value: `v${toPersianDigits(batch.mbrVersion)}`, mono: true } : null,
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <FormSection first title="۱. مشخصات سربرگ بچ">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <label className="block space-y-1.5">
                <FieldLabel>شماره بچ</FieldLabel>
                <input dir="ltr" value={patch.batchNo ?? ''} onChange={(e) => set('batchNo', e.target.value)} className="field font-mono-num font-bold" />
              </label>
              <label className="block space-y-1.5">
                <FieldLabel>سایز بچ</FieldLabel>
                <input dir="ltr" value={patch.batchSize ?? ''} onChange={(e) => set('batchSize', e.target.value)} className="field font-mono-num" />
              </label>
              <div className="space-y-1.5">
                <FieldLabel>تاریخ صدور</FieldLabel>
                <ShamsiDatePicker
                  value={patch.issueDateFa}
                  compact
                  showGregorianSubtext
                  onChange={(shamsi, gregorian, year) =>
                    setPatch((prev) => ({
                      ...prev,
                      issueDateFa: shamsi,
                      permissionDateFa: shamsi,
                      issueDateEn: gregorian || prev.issueDateEn,
                      shamsiYear: year || prev.shamsiYear,
                    }))
                  }
                />
              </div>
              <label className="block space-y-1.5">
                <FieldLabel>محصول و بچ قبلی</FieldLabel>
                <input
                  value={patch.previousProductNameAndBatch ?? ''}
                  onChange={(e) => set('previousProductNameAndBatch', e.target.value)}
                  placeholder="برای پاکسازی خط"
                  className="field"
                />
              </label>
            </div>
          </FormSection>

          <FormSection title="۲. مستندسازی تغییر">
            <label className="block space-y-1.5">
              <FieldLabel required>دلیل اصلاح</FieldLabel>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="field"
                placeholder="مثلاً: اصلاح شماره بچ طبق درخواست برنامه‌ریزی"
              />
            </label>
          </FormSection>

          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>

        <FormFooter missing={missing} hint="تغییرات در سابقهٔ ممیزی ثبت می‌شود.">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={busy || !reason.trim()} className="btn btn-primary">
            <Save className="w-4 h-4" />
            ذخیره اصلاحات
          </button>
        </FormFooter>
      </form>
    </Dialog>
  );
};
