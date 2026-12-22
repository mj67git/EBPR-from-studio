import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { BprProduct } from '../types/bpr';
import { computeBatchStats, shamsiDayNumber } from './reportStats';

const base = (): BprProduct => JSON.parse(JSON.stringify(INITIAL_SEED.batches[0]));
const batch = (patch: Partial<BprProduct>): BprProduct => ({ ...base(), ...patch });

describe('report statistics', () => {
  it('reads Persian and Latin Shamsi dates as day numbers', () => {
    expect(shamsiDayNumber('۱۴۰۵/۰۱/۱۱')! - shamsiDayNumber('1405/01/01')!).toBe(10);
    // Esfand of a non-leap year to Farvardin of the next
    expect(shamsiDayNumber('1405/01/01')! - shamsiDayNumber('1404/12/29')!).toBe(1);
    expect(shamsiDayNumber('')).toBeNull();
    expect(shamsiDayNumber('not a date')).toBeNull();
  });

  it('counts statuses, rates, overdue batches and turnaround times', () => {
    const today = shamsiDayNumber('1405/03/31')!;
    const stats = computeBatchStats(
      [
        batch({ productId: 'a', status: 'IN_PROGRESS', issueDateFa: '1405/03/01' }), // 30 days: overdue
        batch({ productId: 'a', status: 'IN_PROGRESS', issueDateFa: '1405/03/25' }), // 6 days
        batch({ productId: 'b', status: 'COMPLETED_RETURNED', issueDateFa: '1405/02/01', returnDateFa: '1405/02/11', hasDeviation: true }),
        batch({
          productId: 'b',
          status: 'ARCHIVED',
          issueDateFa: '1405/02/01',
          returnDateFa: '1405/02/21',
          archiveDateFa: '1405/02/26',
          isReprocessed: true,
        }),
      ],
      today
    );
    expect(stats).toMatchObject({
      total: 4,
      products: 2,
      inProduction: 2,
      overdue: 1,
      returned: 2,
      returnedPercent: 50,
      archived: 1,
      archivedPercent: 25,
      deviations: 1,
      // Of the records returned (2), as on the dashboard
      deviationPercent: 50,
      reprocessed: 1,
      blended: 0,
      avgDaysToReturn: 15,
      avgDaysToArchive: 5,
    });
  });

  it('counts a batch as in production from its first print, and the unprinted ones apart', () => {
    const today = shamsiDayNumber('1405/03/31')!;
    const printedOn = (fa: string) => new Date(shamsiDayNumber(fa)! * 86_400_000).toISOString();
    const stats = computeBatchStats(
      [
        batch({ id: 'p1', status: 'IN_PROGRESS', issueDateFa: '1405/03/01' }), // printed 1405/03/20: 11 days
        batch({ id: 'p2', status: 'IN_PROGRESS', issueDateFa: '1405/03/01' }), // printed 1405/03/02: overdue
        batch({ id: 'w1', status: 'IN_PROGRESS', issueDateFa: '1405/03/01' }), // not printed
      ],
      today,
      14,
      new Map([
        ['p1', printedOn('1405/03/20')],
        ['p2', printedOn('1405/03/02')],
      ])
    );
    expect(stats).toMatchObject({ inProduction: 2, overdue: 1, awaitingPrint: 1 });
    // Copies not known: every issued batch counts as in production, from issue
    expect(computeBatchStats([batch({ status: 'IN_PROGRESS', issueDateFa: '1405/03/01' })], today)).toMatchObject({ inProduction: 1, overdue: 1, awaitingPrint: 0 });
  });

  it('averages the recorded final yields and counts those out of range', () => {
    const stats = computeBatchStats(
      [
        // A final yield is recorded at the return: the yields of the returned records are averaged
        batch({ yieldPercent: 98, yieldStatus: 'IN_RANGE', returnDateFa: '1405/02/01' }),
        batch({ yieldPercent: 91, yieldStatus: 'BELOW', returnDateFa: '1405/02/01' }),
        batch({ yieldPercent: 104.5, yieldStatus: 'ABOVE', returnDateFa: '1405/02/01' }),
        batch({ yieldPercent: undefined, yieldStatus: undefined }),
      ],
      0
    );
    expect(stats).toMatchObject({ yieldRecorded: 3, avgYieldPercent: 97.8, yieldOutOfRange: 2 });
    expect(computeBatchStats([batch({ yieldPercent: undefined })], 0).avgYieldPercent).toBeNull();
  });

  it('counts QA reviews waiting and rejected, and the mean days to a decision', () => {
    const review = (patch: Partial<NonNullable<BprProduct['qaReview']>>) =>
      batch({ qaReview: { status: 'PENDING', reasons: ['DEVIATION'], requestedAtIso: '2026-10-01T00:00:00.000Z', ...patch } });
    const stats = computeBatchStats(
      [
        review({}),
        review({ status: 'REJECTED', decidedAtIso: '2026-10-02T00:00:00.000Z' }),
        review({ status: 'ACCEPTED', decidedAtIso: '2026-10-04T00:00:00.000Z' }),
        batch({}),
      ],
      0
    );
    expect(stats).toMatchObject({ qaReviewPending: 1, qaRejected: 1, avgQaReviewDays: 2 });
    expect(computeBatchStats([batch({})], 0).avgQaReviewDays).toBeNull();
  });

    it('leaves turnaround empty when no batch has both dates', () => {
    const stats = computeBatchStats([batch({ status: 'IN_PROGRESS', returnDateFa: undefined })], 0);
    expect(stats.avgDaysToReturn).toBeNull();
    expect(stats.avgDaysToArchive).toBeNull();
    expect(computeBatchStats([], 0).returnedPercent).toBe(0);
  });
});
