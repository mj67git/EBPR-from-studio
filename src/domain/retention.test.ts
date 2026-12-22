import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct } from '../types/bpr';
import { applyTrackingPatch } from './batch';
import { DEFAULT_STAGE_ALERT_DAYS, monitorRow, normalizeAlertDays } from './monitoring';
import { shamsiDayNumber } from './reportStats';
import { destructionDueDateFa, recordDestruction, retentionOf } from './retention';

const base = { ...INITIAL_SEED.batches[0], qaReview: undefined, reprocessApproval: undefined } as BprProduct;
const archived = (patch: Partial<BprProduct> = {}): BprProduct => ({
  ...base,
  status: 'ARCHIVED',
  issueDateFa: '۱۴۰۳/۰۱/۱۰',
  returnDateFa: '۱۴۰۳/۰۲/۱۰',
  archiveDateFa: '۱۴۰۳/۰۲/۲۰',
  expiryDateFa: '۱۴۰۴/۰۱/۳۱',
  ...patch,
});
const day = (fa: string) => shamsiDayNumber(fa)!;
const qa = { name: 'کارشناس QA', userId: 'u-qa' };

describe('retention of archived records', () => {
  it('is due one year after expiry; 30 Esfand of a leap year falls on 29 Esfand', () => {
    expect(destructionDueDateFa('۱۴۰۴/۰۱/۳۱')).toBe('۱۴۰۵/۰۱/۳۱');
    expect(destructionDueDateFa('1403/12/30')).toBe('۱۴۰۴/۱۲/۲۹');
    expect(destructionDueDateFa('')).toBeNull();
  });

  it('tells retained, due, no expiry, not archived and destroyed apart', () => {
    expect(retentionOf(archived(), day('1405/01/30'))).toMatchObject({ state: 'RETAINED', daysLeft: 1 });
    expect(retentionOf(archived(), day('1405/01/31'))).toMatchObject({ state: 'DUE', dueDateFa: '۱۴۰۵/۰۱/۳۱' });
    expect(retentionOf(archived({ expiryDateFa: undefined }), day('1405/01/31')).state).toBe('NO_EXPIRY');
    expect(retentionOf(archived({ status: 'COMPLETED_RETURNED', archiveDateFa: undefined }), day('1406/01/01')).state).toBe('NOT_ARCHIVED');
  });

  it('records the destruction only when due, with its minutes number; the record is then locked', () => {
    const due = day('1405/02/01');
    expect(() => recordDestruction(archived(), { dateFa: '1405/01/01', reference: 'D-1' }, qa, day('1405/01/01'))).toThrow('سررسید امحا');
    expect(() => recordDestruction(archived({ expiryDateFa: undefined }), { dateFa: '1405/02/01', reference: 'D-1' }, qa, due)).toThrow('انقضا');
    expect(() => recordDestruction(archived(), { dateFa: '1405/02/01', reference: ' ' }, qa, due)).toThrow('صورتجلسه');
    const destroyed = recordDestruction(archived(), { dateFa: '1405/02/01', reference: ' MD-1405-07 ', note: '' }, qa, due, '2026-04-21T08:00:00.000Z');
    expect(destroyed.destruction).toEqual({ dateFa: '1405/02/01', reference: 'MD-1405-07', byName: 'کارشناس QA', byUserId: 'u-qa', atIso: '2026-04-21T08:00:00.000Z' });
    expect(retentionOf(destroyed, due).state).toBe('DESTROYED');
    expect(() => recordDestruction(destroyed, { dateFa: '1405/02/01', reference: 'x' }, qa, due)).toThrow('قبلاً');
    expect(() => applyTrackingPatch(destroyed, { expiryDateFa: '1406/01/01' })).toThrow('امحا شده');
  });

  it('accepts a valid expiry date in the tracking fields only', () => {
    expect(applyTrackingPatch(archived({ expiryDateFa: undefined }), { expiryDateFa: '1406/05/01' }).expiryDateFa).toBe('1406/05/01');
    expect(() => applyTrackingPatch(archived(), { expiryDateFa: 'فردا' })).toThrow('انقضا');
  });
});

describe('stage monitoring', () => {
  it('places each batch in its stage and flags those longer than the alert limit', () => {
    const today = day('1405/03/01');
    const inProduction = { ...base, status: 'IN_PROGRESS', issueDateFa: '1405/02/01' } as BprProduct;
    expect(monitorRow(inProduction, today, 14, null)).toMatchObject({ stage: 'IN_PRODUCTION', days: 31, overdue: true });
    expect(monitorRow(inProduction, today, 40, null).overdue).toBe(false);
    const returned = { ...base, status: 'COMPLETED_RETURNED', returnDateFa: '1405/02/25', archiveDateFa: undefined } as BprProduct;
    expect(monitorRow(returned, today, 14, null)).toMatchObject({ stage: 'AWAITING_ARCHIVE', days: 7, overdue: false });
    const review = { ...returned, qaReview: { status: 'PENDING', reasons: ['DEVIATION'], requestedAtIso: new Date((today - 20) * 86_400_000).toISOString() } } as BprProduct;
    expect(monitorRow(review, today, 14, null)).toMatchObject({ stage: 'QA_REVIEW', days: 20, overdue: true });
    expect(monitorRow(archived(), day('1405/02/01'), 14, null)).toMatchObject({ stage: 'DESTRUCTION_DUE', overdue: false, destructionDueFa: '۱۴۰۵/۰۱/۳۱' });
    expect(monitorRow(archived({ expiryDateFa: undefined }), today, 14, null).stage).toBe('NO_EXPIRY');
    expect(monitorRow(archived(), day('1404/06/01'), 14, null).stage).toBe('RETAINED');
  });

  it('accepts alert limits of 1 to 365 whole days', () => {
    expect(DEFAULT_STAGE_ALERT_DAYS).toBe(14);
    expect(normalizeAlertDays(21)).toBe(21);
    expect(normalizeAlertDays('30')).toBe(30);
    for (const bad of [0, 366, 2.5, 'x', null, undefined]) expect(normalizeAlertDays(bad)).toBeNull();
  });
});
