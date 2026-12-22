import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct } from '../types/bpr';
import { periodKpis } from './reportSeries';
import { computeBatchStats, shamsiDayNumber } from './reportStats';
import type { Complaint } from './complaint';
import { batchFigures, complaintsInScope, yieldProducts } from './scopeFigures';

const base = (): BprProduct => JSON.parse(JSON.stringify(INITIAL_SEED.batches[0]));
const batch = (patch: Partial<BprProduct>): BprProduct => ({
  ...base(),
  id: `b-${Math.random()}`,
  qaReview: undefined,
  returnDateFa: undefined,
  archiveDateFa: undefined,
  yieldPercent: undefined,
  yieldStatus: undefined,
  hasDeviation: false,
  ...patch,
});
const day = (fa: string) => shamsiDayNumber(fa)!;

/**
 * One scope of records (all issued and returned in 1405) as each screen reads it: the dashboard
 * (periodKpis, events of the period) and the batch list (computeBatchStats, the year's issued batches followed to today). With every
 * batch issued and returned inside the period, the two bases must give the same figures.
 */
const records = [
  batch({ productId: 'a', status: 'COMPLETED_RETURNED', issueDateFa: '1405/02/01', returnDateFa: '1405/02/11', hasDeviation: true, yieldPercent: 90, yieldStatus: 'IN_RANGE' }),
  batch({ productId: 'a', status: 'ARCHIVED', issueDateFa: '1405/03/01', returnDateFa: '1405/03/21', archiveDateFa: '1405/03/25', yieldPercent: 70, yieldStatus: 'BELOW' }),
  batch({ productId: 'b', status: 'COMPLETED_RETURNED', issueDateFa: '1405/04/01', returnDateFa: '1405/04/06' }),
  // Archived without a return date: not returned in any month (reported apart)
  batch({ productId: 'b', status: 'ARCHIVED', issueDateFa: '1405/04/02', archiveDateFa: '1405/05/01' }),
  // A deviation recorded while still in production: not in the rate until it returns
  batch({ productId: 'c', status: 'IN_PROGRESS', issueDateFa: '1405/05/01', hasDeviation: true }),
];
const from = day('1405/01/01');
const to = day('1405/12/29');

describe('figures of one scope, on every screen', () => {
  it('count the same returned records, deviations, yields and products on the dashboard and the batch list', () => {
    const dashboard = periodKpis(records, [], from, to);
    const list = computeBatchStats(records, day('1405/08/14'));

    expect(dashboard.returned).toBe(3);
    expect(list.returned).toBe(3);

    expect(list.deviations).toBe(1);
    expect(dashboard.deviationRate).toBe(33.3);
    expect(list.deviationPercent).toBe(33);

    expect(list.yieldOutOfRange).toBe(1);
    expect(dashboard.avgYield).toBe(80);
    expect(list.avgYieldPercent).toBe(80);

    expect(list.products).toBe(3);
  });
});

describe('scope figures', () => {
  it('report apart what no figure counts: records without a return date, deviations still in production', () => {
    const f = batchFigures(records, { from, to });
    expect(f).toMatchObject({ issued: 5, products: 3, returned: 3, returnedUndated: 1, deviations: 1, deviationsInProduction: 1, yieldRecorded: 2, yieldOut: 1 });
    // Issue → return: 10, 20 and 5 days
    expect(f.avgDaysToReturn).toBe(11.7);
  });

  it('follow a group to today without a range, and count the events of a range with one', () => {
    const lateReturn = batch({ productId: 'd', status: 'COMPLETED_RETURNED', issueDateFa: '1404/12/20', returnDateFa: '1405/01/10' });
    // The 1404 group: issued in 1404, returned since
    expect(batchFigures([lateReturn])).toMatchObject({ issued: 1, returned: 1 });
    // The 1404 events: issued in it, returned in 1405
    expect(batchFigures([lateReturn], { from: day('1404/01/01'), to: day('1404/12/29') })).toMatchObject({ issued: 1, returned: 0 });
    expect(batchFigures([], { from, to })).toMatchObject({ returned: 0, deviationRate: null, avgYield: null });
  });

  it('keep the complaints of a line to its batches and give the ones without a batch apart', () => {
    const complaint = (id: string, batchId?: string) => ({ id, batchId }) as Complaint;
    const all = [complaint('c1', 'b1'), complaint('c2', 'b2'), complaint('c3')];
    expect(complaintsInScope(all, null)).toEqual({ complaints: all, withoutBatch: [] });
    const line = complaintsInScope(all, new Set(['b1']));
    expect(line.complaints.map((c) => c.id)).toEqual(['c1']);
    expect(line.withoutBatch.map((c) => c.id)).toEqual(['c3']);
  });

  it('list the products with recorded yields, most first', () => {
    expect(yieldProducts(records).map(([id, { n }]) => [id, n])).toEqual([['a', 2]]);
  });
});
