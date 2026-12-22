import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct } from '../types/bpr';
import { awaitsPrint, firstPrints } from './issuance';
import { isMonitorAlert, monitorRow, MonitorRow, monitorRowOrder } from './monitoring';
import { shamsiDayNumber } from './reportStats';

const day = (fa: string) => shamsiDayNumber(fa)!;
const isoOf = (d: number) => new Date(d * 86_400_000).toISOString();
const issued = { ...INITIAL_SEED.batches[0], id: 'b1', status: 'IN_PROGRESS', issueDateFa: '1405/02/01', qaReview: undefined, reprocessApproval: undefined } as BprProduct;

describe('issued, printed, in production', () => {
  it('takes the first print of each batch, whatever became of that copy later', () => {
    const prints = firstPrints([
      { batchId: 'b1', printedAt: '2026-05-10T08:00:00.000Z' },
      { batchId: 'b1', printedAt: '2026-05-02T08:00:00.000Z' },
      { batchId: 'b1', printedAt: null },
      { batchId: 'b2', printedAt: null },
    ]);
    expect([...prints]).toEqual([['b1', '2026-05-02T08:00:00.000Z']]);
  });

  it('keeps an issued batch with no printed copy out of production', () => {
    expect(awaitsPrint(issued, new Map())).toBe(true);
    expect(awaitsPrint(issued, new Map([['b1', isoOf(day('1405/02/03'))]]))).toBe(false);
    expect(awaitsPrint({ ...issued, status: 'COMPLETED_RETURNED' } as BprProduct, new Map())).toBe(false);
    // Copies not known yet: no claim either way
    expect(awaitsPrint(issued, null)).toBe(false);
  });

  it('times waiting for print from issue, and production from the first print', () => {
    const today = day('1405/03/01');
    expect(monitorRow(issued, today, 14, new Map())).toMatchObject({ stage: 'AWAITING_PRINT', days: 31, overdue: true });
    const printed = new Map([['b1', isoOf(day('1405/02/25'))]]);
    expect(monitorRow(issued, today, 14, printed)).toMatchObject({ stage: 'IN_PRODUCTION', days: 7, overdue: false });
    // Copies not known yet: in production, from issue, as before they are read
    expect(monitorRow(issued, today, 14, null)).toMatchObject({ stage: 'IN_PRODUCTION', days: 31 });
  });

  it('leaves a reprocess batch waiting for approval in that stage, printed or not', () => {
    const pending = { ...issued, reprocessApproval: { status: 'PENDING', requestedAtIso: isoOf(day('1405/02/20')) } } as BprProduct;
    expect(monitorRow(pending, day('1405/03/01'), 14, new Map()).stage).toBe('REPROCESS_APPROVAL');
  });
});

describe('monitor alerts and order', () => {
  const row = (id: string, over: Partial<MonitorRow>): MonitorRow => ({ batch: { ...issued, id }, stage: 'IN_PRODUCTION', days: 1, overdue: false, destructionDueFa: null, ...over });

  it('flags a row that is overdue, due for destruction, or has no expiry date', () => {
    expect(isMonitorAlert(row('a', { overdue: true }))).toBe(true);
    expect(isMonitorAlert(row('b', { stage: 'DESTRUCTION_DUE' }))).toBe(true);
    expect(isMonitorAlert(row('c', { stage: 'NO_EXPIRY' }))).toBe(true);
    expect(isMonitorAlert(row('d', {}))).toBe(false);
  });

  it('puts overdue rows first, then the longest in their stage; an unknown time last', () => {
    const rows = [row('a', { days: 3 }), row('b', { days: null }), row('c', { days: 2, overdue: true }), row('d', { days: 9 })];
    expect([...rows].sort(monitorRowOrder).map((r) => r.batch.id)).toEqual(['c', 'd', 'a', 'b']);
  });
});
