/**
 * The figures of a scope of batch records, defined once and read by every screen that shows them
 * (the dashboard, the batch list):
 * - returned: a record is returned from its return date; one marked returned or archived without
 *   that date is counted nowhere and reported apart (returnedUndated)
 * - deviations and yields: of the returned records; a deviation recorded while the batch is still
 *   in production waits for its return (deviationsInProduction)
 * - products: by product identity, not by name
 * - complaints of a line or product: through their batch; one without a batch belongs to no line
 * Two bases: with a range, what happened in it (issued in it, returned in it); without one, the
 * given records are one group (e.g. the batches issued in a year) followed to today.
 */
import type { BprProduct } from '../types/bpr';
import type { Complaint } from './complaint';
import { shamsiDayNumber } from './reportStats';

export interface DayRange {
  from: number;
  to: number;
}

export const issueDay = (b: BprProduct) => shamsiDayNumber(b.issueDateFa);
export const returnDay = (b: BprProduct) => shamsiDayNumber(b.returnDateFa);
export const isYieldOut = (b: BprProduct) => b.yieldStatus === 'BELOW' || b.yieldStatus === 'ABOVE';

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

export interface BatchFigures {
  issued: number;
  /** Products of the issued records */
  products: number;
  returned: number;
  /** Marked returned or archived but without a return date: in no figure above */
  returnedUndated: number;
  /** Returned records with a deviation, and their share of the returned (%, one decimal; null when none returned) */
  deviations: number;
  deviationRate: number | null;
  /** Deviations recorded on records not yet returned: not in the rate until they return */
  deviationsInProduction: number;
  /** Returned records with a final yield, their mean (%) and those outside the product's range */
  yieldRecorded: number;
  avgYield: number | null;
  yieldOut: number;
  /** Mean days from issue to return, of the returned records */
  avgDaysToReturn: number | null;
}

export function batchFigures(batches: BprProduct[], range?: DayRange): BatchFigures {
  const inRange = (d: number | null) => d !== null && (!range || (d >= range.from && d <= range.to));
  const issued = range ? batches.filter((b) => inRange(issueDay(b))) : batches;
  const returned = batches.filter((b) => inRange(returnDay(b)));
  const withYield = returned.filter((b) => typeof b.yieldPercent === 'number' && Number.isFinite(b.yieldPercent));
  const deviations = returned.filter((b) => b.hasDeviation).length;
  const days = returned.flatMap((b) => {
    const i = issueDay(b);
    const r = returnDay(b)!;
    return i !== null && r >= i ? [r - i] : [];
  });
  return {
    issued: issued.length,
    products: new Set(issued.map((b) => b.productId)).size,
    returned: returned.length,
    returnedUndated: batches.filter((b) => returnDay(b) === null && (b.status === 'COMPLETED_RETURNED' || b.status === 'ARCHIVED')).length,
    deviations,
    deviationRate: returned.length ? Math.round((deviations / returned.length) * 1000) / 10 : null,
    deviationsInProduction: batches.filter((b) => b.hasDeviation && returnDay(b) === null).length,
    yieldRecorded: withYield.length,
    avgYield: round1(average(withYield.map((b) => b.yieldPercent!))),
    yieldOut: returned.filter(isYieldOut).length,
    avgDaysToReturn: round1(average(days)),
  };
}

/**
 * Complaints of a scope: with no line or product chosen (batchIds null) all of them; otherwise
 * those about one of the scope's batches. Those without a batch belong to no line: they are left
 * out of a chosen line and counted apart, so nothing is hidden.
 */
export function complaintsInScope(complaints: Complaint[], batchIds: ReadonlySet<string> | null): { complaints: Complaint[]; withoutBatch: Complaint[] } {
  if (!batchIds) return { complaints, withoutBatch: [] };
  return {
    complaints: complaints.filter((c) => !!c.batchId && batchIds.has(c.batchId)),
    withoutBatch: complaints.filter((c) => !c.batchId),
  };
}

/** Products with recorded final yields, most yields first (for choosing the yield trend) */
export function yieldProducts(batches: BprProduct[]): Array<[productId: string, info: { name: string; n: number }]> {
  const counts = new Map<string, { name: string; n: number }>();
  for (const b of batches) if (typeof b.yieldPercent === 'number') counts.set(b.productId, { name: b.nameFa, n: (counts.get(b.productId)?.n ?? 0) + 1 });
  return [...counts.entries()].sort((a, b) => b[1].n - a[1].n);
}
