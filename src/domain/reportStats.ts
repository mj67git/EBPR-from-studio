/**
 * Batch record metrics for the reports page. Every figure is computed from the batches'
 * own dates and flags; nothing is estimated.
 */
import type { BprProduct } from '../types/bpr';
import { jalaliToGregorian, parseShamsiString } from '../utils/shamsiDate';
import { awaitsPrint, type FirstPrints } from './issuance';
import { qaReviewDays } from './qaReview';
import { batchFigures } from './scopeFigures';

/** Days a batch may stay in production before it counts as overdue for return */
export const OVERDUE_IN_PRODUCTION_DAYS = 14;

/** Day number of a Shamsi date string (e.g. "۱۴۰۵/۰۳/۰۹"), or null when it cannot be read */
export function shamsiDayNumber(value?: string): number | null {
  const parts = parseShamsiString(value);
  if (!parts) return null;
  const g = jalaliToGregorian(parts.jy, parts.jm, parts.jd);
  return Math.floor(Date.UTC(g.gy, g.gm - 1, g.gd) / 86_400_000);
}

const isArchived = (b: BprProduct) => b.status === 'ARCHIVED' || !!b.archiveDateFa;

const average = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;

const percent = (part: number, whole: number): number => (whole === 0 ? 0 : Math.round((part / whole) * 100));

export interface BatchStats {
  total: number;
  products: number;
  /** Controlled copy printed, not returned yet */
  inProduction: number;
  /** In production longer than the alert limit (default OVERDUE_IN_PRODUCTION_DAYS) since the first print */
  overdue: number;
  /** Issued but its controlled copy not printed yet */
  awaitingPrint: number;
  returned: number;
  returnedPercent: number;
  /** Marked returned or archived without a return date: in no figure (scopeFigures.ts) */
  returnedUndated: number;
  archived: number;
  archivedPercent: number;
  deviations: number;
  /** Of the returned records, as everywhere else (deviations are recorded at the return) */
  deviationPercent: number;
  /** Deviations recorded on batches not yet returned: not in the rate until they return */
  deviationsInProduction: number;
  reprocessed: number;
  /** Blended batches (بچ مخلوطی) */
  blended: number;
  /** Mean days from issue to return, over batches with both dates; null when none */
  avgDaysToReturn: number | null;
  /** Mean days from return to archive, over batches with both dates; null when none */
  avgDaysToArchive: number | null;
  /** Batches whose final yield was recorded at the hand-over, and their mean yield (%) */
  yieldRecorded: number;
  avgYieldPercent: number | null;
  /** Recorded yields below or above the product's allowed range */
  yieldOutOfRange: number;
  /** QA reviews of deviations / out-of-range yields still waiting, rejected batches, and mean days to a decision */
  qaReviewPending: number;
  qaRejected: number;
  avgQaReviewDays: number | null;
}

/** `prints`: first print of each batch (null while the copies are not known: every issued batch then counts as in production, from issue) */
export function computeBatchStats(
  batches: BprProduct[],
  todayDay: number,
  overdueDays = OVERDUE_IN_PRODUCTION_DAYS,
  prints: FirstPrints | null = null
): BatchStats {
  const total = batches.length;
  // Returned, deviations and yields as on every other screen (scopeFigures.ts): this group of batches followed to today
  const figures = batchFigures(batches);
  const returned = figures.returned;
  const archived = batches.filter(isArchived).length;
  const deviations = figures.deviations;
  const awaitingPrint = batches.filter((b) => awaitsPrint(b, prints)).length;
  const inProduction = batches.filter((b) => b.status === 'IN_PROGRESS' && !awaitsPrint(b, prints));
  const overdue = inProduction.filter((b) => {
    const printed = prints?.get(b.id);
    const since = printed ? Math.floor(Date.parse(printed) / 86_400_000) : shamsiDayNumber(b.issueDateFa);
    return since !== null && todayDay - since > overdueDays;
  }).length;

  const toArchive: number[] = [];
  for (const b of batches) {
    const ret = shamsiDayNumber(b.returnDateFa);
    const arc = shamsiDayNumber(b.archiveDateFa);
    if (ret !== null && arc !== null && arc >= ret) toArchive.push(arc - ret);
  }

  return {
    total,
    products: figures.products,
    inProduction: inProduction.length,
    overdue,
    awaitingPrint,
    returned,
    returnedPercent: percent(returned, total),
    returnedUndated: figures.returnedUndated,
    archived,
    archivedPercent: percent(archived, total),
    deviations,
    deviationPercent: percent(deviations, returned),
    deviationsInProduction: figures.deviationsInProduction,
    reprocessed: batches.filter((b) => b.isReprocessed || b.isReprocessBatch).length,
    blended: batches.filter((b) => b.isBlendBatch).length,
    avgDaysToReturn: figures.avgDaysToReturn,
    avgDaysToArchive: average(toArchive),
    yieldRecorded: figures.yieldRecorded,
    avgYieldPercent: figures.avgYield,
    yieldOutOfRange: figures.yieldOut,
    qaReviewPending: batches.filter((b) => b.qaReview?.status === 'PENDING').length,
    qaRejected: batches.filter((b) => b.qaReview?.status === 'REJECTED').length,
    avgQaReviewDays: (() => {
      const days = batches.map((b) => qaReviewDays(b.qaReview)).filter((d): d is number => d !== null);
      return days.length ? Math.round(average(days)! * 10) / 10 : null;
    })(),
  };
}
