/**
 * Hand-over of the paper batch record from production (TEM-QA-SOP-022 §7-2-8, §7-2-10): the
 * regulatory unit checks the returned record by eye and records its date, any deviation with its
 * report form number (TEM-QA-SOP-013/F.01) and the final yield read from form F.11.
 */
import type { BprProduct, YieldStatus } from '../types/bpr';
import { parseShamsiString } from '../utils/shamsiDate';
import { applyTrackingPatch } from './batch';
import { MbrWorkflowError } from './mbr';
import { withOpenedQaReview } from './qaReview';

export interface ReturnCheckInput {
  returnDateFa: string;
  /** The user confirms the record was checked by eye (pages and entries) */
  visuallyChecked: boolean;
  deviation: { formNo: string; reason: string } | null;
  yieldPercent: number;
  yieldStatus: YieldStatus;
  /** Product expiry date, when known at the hand-over (retention runs to one year after it) */
  expiryDateFa?: string;
}

const YIELD_STATUSES: YieldStatus[] = ['IN_RANGE', 'BELOW', 'ABOVE'];

/** The batch after its return is recorded; throws on missing or invalid input */
export function applyReturnCheck(
  batch: BprProduct,
  input: ReturnCheckInput,
  by: { name: string; userId?: string; atIso: string }
): BprProduct {
  if (batch.status !== 'IN_PROGRESS') throw new MbrWorkflowError('برگشت این بچ قبلاً ثبت شده است.');
  if (!input.visuallyChecked) throw new MbrWorkflowError('تطبیق چشمی بچ‌رکورد برگشتی را تأیید کنید.');
  const returnDateFa = input.returnDateFa.trim();
  if (!parseShamsiString(returnDateFa)) throw new MbrWorkflowError('تاریخ تحویل از تولید معتبر نیست.');
  if (!Number.isFinite(input.yieldPercent) || input.yieldPercent < 0 || input.yieldPercent > 1000) {
    throw new MbrWorkflowError('راندمان نهایی باید عددی بین ۰ و ۱۰۰۰ درصد باشد.');
  }
  if (!YIELD_STATUSES.includes(input.yieldStatus)) throw new MbrWorkflowError('وضعیت راندمان را انتخاب کنید.');
  const deviation = input.deviation && { formNo: input.deviation.formNo.trim(), reason: input.deviation.reason.trim() };
  if (deviation && !deviation.formNo) throw new MbrWorkflowError('شمارهٔ فرم گزارش انحراف را وارد کنید.');
  if (deviation && !deviation.reason) throw new MbrWorkflowError('دلیل انحراف را وارد کنید.');

  const expiryDateFa = input.expiryDateFa?.trim();
  const returned = applyTrackingPatch(
    batch,
    {
      returnDateFa,
      hasDeviation: !!deviation,
      deviationDescription: deviation?.reason ?? '',
      ...(expiryDateFa ? { expiryDateFa } : {}),
    },
    by.atIso
  );
  // A deviation or an out-of-range yield waits for the QA review (SOP note 7)
  return withOpenedQaReview(
    {
      ...returned,
      deviationFormNo: deviation?.formNo ?? '',
      yieldPercent: Math.round(input.yieldPercent * 100) / 100,
      yieldStatus: input.yieldStatus,
      returnCheck: { returnDateFa, byName: by.name, ...(by.userId ? { byUserId: by.userId } : {}), atIso: by.atIso },
    },
    by.atIso
  );
}
