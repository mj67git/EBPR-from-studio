import React, { useState } from 'react';
import { PenLine, ShieldCheck } from 'lucide-react';
import { QA_DECISION_FA, QA_DECISIONS, QA_REASON_FA } from '../domain/qaReview';
import { describeYieldRange, YIELD_STATUS_FA } from '../domain/yield';
import { BprProduct, QaReviewDecision, YieldReference } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';
import { FieldLabel, FormContextStrip, FormFooter, FormSection } from './ui/FormLayout';

const DECISION_HINT: Record<QaReviewDecision, string> = {
  ACCEPTED: 'انحراف یا راندمان بررسی شد و بچ قابل ادامه (آزادسازی و بایگانی) است.',
  REPROCESS: 'بچ ری‌پروسس می‌شود؛ درخواست بچ ری‌پروسس از روش ری‌پروسس محصول ثبت می‌شود.',
  REJECTED: 'بچ رد می‌شود؛ سوابق آن بایگانی و نگهداری می‌شود.',
};

/**
 * QA decision on a batch returned with a deviation or an out-of-range yield (TEM-QA-SOP-022
 * §7-2-10, note 7): what the regulatory unit recorded at the hand-over, then one of three
 * decisions with an explanation. Signed in the next step.
 */
export function QaReviewDialog({
  batch,
  reference,
  onNext,
  onClose,
}: {
  batch: BprProduct;
  /** Yield reference at this batch's size */
  reference?: YieldReference;
  onNext: (input: { decision: QaReviewDecision; note: string }) => void;
  onClose: () => void;
}) {
  const [decision, setDecision] = useState<QaReviewDecision | null>(null);
  const [note, setNote] = useState('');
  const review = batch.qaReview;
  const range = describeYieldRange(reference);

  const missing: string[] = [];
  if (!decision) missing.push('انتخاب تصمیم QA');
  if (!note.trim()) missing.push('توضیح تصمیم');
  const ready = missing.length === 0;
  const dirty = !!decision || note.trim() !== '';

  return (
    <Dialog
      title={`بررسی و تصمیم QA — بچ ${batch.batchNo}`}
      icon={ShieldCheck}
      subtitle="روش اجرایی TEM-QA-SOP-022 — تعیین تکلیف بچ دارای انحراف یا راندمان خارج از محدوده"
      onClose={onClose}
      width="max-w-xl"
      bodyClassName="min-h-0 flex-1 flex flex-col"
      dirty={dirty}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && decision) onNext({ decision, note: note.trim() });
        }}
        className="min-h-0 flex-1 flex flex-col text-sm"
      >
        <FormContextStrip
          items={[
            { label: 'ثبت تحویل', value: `${batch.returnCheck?.returnDateFa ?? batch.returnDateFa ?? '—'} (${batch.returnCheck?.byName ?? '—'})` },
            review ? { label: 'علت ارجاع', value: review.reasons.map((r) => QA_REASON_FA[r]).join(' و ') } : null,
            batch.yieldPercent !== undefined
              ? {
                  label: 'راندمان نهایی',
                  value: `${toPersianDigits(batch.yieldPercent)}٪${batch.yieldStatus ? ` (${YIELD_STATUS_FA[batch.yieldStatus]})` : ''}${range ? ` — محدودهٔ MBR: ${range}` : ''}`,
                  mono: true,
                }
              : null,
          ]}
        >
          {batch.hasDeviation && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-200/70 text-slate-700">
              <span className="text-slate-500">انحراف</span>
              {batch.deviationFormNo && (
                <>
                  {' '}
                  (فرم{' '}
                  <span className="font-mono-num font-semibold text-slate-800" dir="ltr">
                    {batch.deviationFormNo}
                  </span>
                  )
                </>
              )}
              <span className="text-slate-500">: </span>
              <span className="font-medium text-slate-800">{batch.deviationDescription || '—'}</span>
            </div>
          )}
        </FormContextStrip>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <FormSection
            first
            title={
              <>
                ۱. تصمیم تضمین کیفیت{' '}
                <span className="text-red-600" aria-hidden="true">
                  *
                </span>
              </>
            }
          >
            <div className="space-y-2" role="radiogroup" aria-label="تصمیم تضمین کیفیت">
              {QA_DECISIONS.map((d) => {
                const selected = decision === d;
                return (
                  <label
                    key={d}
                    className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? d === 'REJECTED'
                          ? 'border-red-400 bg-red-50/70 ring-1 ring-red-200'
                          : 'border-brand-600 bg-brand-50/60 ring-1 ring-brand-200'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="qa-decision"
                      className="mt-1 shrink-0"
                      checked={selected}
                      onChange={() => setDecision(d)}
                    />
                    <span className="space-y-0.5">
                      <span className="block font-semibold text-slate-900 leading-5">{QA_DECISION_FA[d]}</span>
                      <span className="block text-xs text-slate-600 leading-5">{DECISION_HINT[d]}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </FormSection>

          <FormSection title="۲. مستندات و شرح تصمیم">
            <label className="block space-y-1.5">
              <FieldLabel required>توضیح تصمیم</FieldLabel>
              <textarea
                id="qa-review-note"
                required
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="دلایل فنی یا شمارهٔ گزارش بررسی کیفیت را وارد کنید…"
                className="field"
              />
            </label>
          </FormSection>
        </div>

        <FormFooter
          missing={missing}
          hint="ثبت با امضای الکترونیکی انجام می‌شود؛ تا ثبت این تصمیم، بچ بایگانی نمی‌شود."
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
