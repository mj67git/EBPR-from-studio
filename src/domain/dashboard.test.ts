import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import type { Complaint } from './complaint';
import type { InboxSection } from './inbox';
import { comparisonRange, monthBuckets, periodRange, previousPeriod } from './reportSeries';
import { mergeParams, periodFromParams, periodParams } from './reportParams';
import { shamsiDayNumber } from './reportStats';
import {
  attentionItems,
  auditByMonth,
  batchesInScope,
  changeFigures,
  complaintFigures,
  countByMonth,
  inboxFigures,
  lifecycleSteps,
  rangeIso,
  requestsOfLine,
  retentionFigures,
  scopeProducts,
} from './dashboard';

const day = (fa: string) => shamsiDayNumber(fa)!;
const base = INITIAL_SEED.batches[0];
const batch = (patch: Partial<BprProduct>): BprProduct => ({
  ...base,
  id: `b-${Math.random()}`,
  qaReview: undefined,
  reprocessApproval: undefined,
  destruction: undefined,
  returnDateFa: undefined,
  archiveDateFa: undefined,
  expiryDateFa: undefined,
  hasDeviation: false,
  ...patch,
});

// Today 1405/08/14; the period is the twelve months to Aban 1405
const TODAY = day('1405/08/14');
const LAST12 = { kind: 'LAST12', jy: 1405, jm: 8 } as const;
const range = periodRange(LAST12);
const months = monthBuckets(range.from, range.to);

describe('the last twelve months', () => {
  it('runs from the month a year back to the end of this month, and compares with the year before', () => {
    expect(range).toMatchObject({ from: day('1404/09/01'), to: day('1405/08/30'), label: '۱۲ ماه منتهی به آبان ۱۴۰۵' });
    expect(months).toHaveLength(12);
    expect(months[0].key).toBe('1404/09');
    expect(previousPeriod(LAST12)).toEqual({ kind: 'LAST12', jy: 1404, jm: 8 });
    // Still running: the year before is cut to the same number of days
    const prev = comparisonRange(LAST12, TODAY);
    expect(prev).toMatchObject({ from: day('1403/09/01'), partial: true });
    expect(prev.to - prev.from).toBe(TODAY - range.from);
    // Over the turn of the year: Farvardin back to Ordibehesht of the year before
    expect(periodRange({ kind: 'LAST12', jy: 1405, jm: 1 }).from).toBe(day('1404/02/01'));
  });

  it('is the default of the dashboard and keeps its address short; the other kinds still round-trip', () => {
    const today = { jy: 1405, jm: 8, jd: 14 };
    expect(periodFromParams({}, today, 'LAST12')).toEqual(LAST12);
    expect(periodFromParams({ p: 'nonsense' }, today, 'LAST12')).toEqual(LAST12);
    expect(periodParams(LAST12, 'LAST12')).toEqual({ p: null, y: null, q: null, m: null, from: null, to: null });
    // On a report page (default: this year) the last twelve months are written out
    expect(mergeParams({}, periodParams(LAST12))).toEqual({ p: 'last12' });
    expect(periodFromParams({ p: 'last12', y: '1390' }, today)).toEqual(LAST12);
    // A year on the dashboard must name its kind, or it would read back as the default
    const year = { kind: 'YEAR', jy: 1404 } as const;
    expect(mergeParams({}, periodParams(year, 'LAST12'))).toEqual({ p: 'year', y: '1404' });
    expect(periodFromParams(mergeParams({}, periodParams(year, 'LAST12')), today, 'LAST12')).toEqual(year);
    expect(mergeParams({}, periodParams(year))).toEqual({ y: '1404' });
  });
});

describe('dashboard figures', () => {
  it('counts items by month and leaves out those without a date or outside the period', () => {
    const items = ['1404/09/02', '1404/09/30', '1405/08/01', '1404/08/30', ''];
    const counts = countByMonth(items, (fa) => shamsiDayNumber(fa), months);
    expect(counts[0]).toBe(2);
    expect(counts[11]).toBe(1);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(3);
  });

  it('places each record in a step of its lifecycle, with what passed each step in the period and what needs attention', () => {
    const batches = [
      batch({ id: 'p1', status: 'IN_PROGRESS', issueDateFa: '1405/08/10' }),
      batch({ id: 'p2', status: 'IN_PROGRESS', issueDateFa: '1405/06/01' }), // printed the next day: over the 14-day alert
      batch({ status: 'IN_PROGRESS', issueDateFa: '1405/07/01' }), // never printed: waiting for print, over the alert
      batch({ status: 'COMPLETED_RETURNED', issueDateFa: '1405/05/01', returnDateFa: '1405/07/01' }),
      batch({
        status: 'COMPLETED_RETURNED',
        issueDateFa: '1405/05/01',
        returnDateFa: '1405/07/20',
        qaReview: { status: 'PENDING', reasons: ['DEVIATION'], requestedAtIso: '2026-10-12T08:00:00Z' },
      }),
      batch({
        status: 'ARCHIVED',
        issueDateFa: '1404/10/01',
        returnDateFa: '1404/11/01',
        archiveDateFa: '1404/11/05',
        expiryDateFa: '1407/01/01',
        qaReview: { status: 'ACCEPTED', reasons: ['YIELD'], requestedAtIso: '2026-01-20T08:00:00Z', decidedAtIso: '2026-01-25T08:00:00Z' },
      }),
      batch({ status: 'ARCHIVED', issueDateFa: '1404/10/01', archiveDateFa: '1404/11/05' }), // no expiry date
      batch({ status: 'ARCHIVED', issueDateFa: '1400/01/01', archiveDateFa: '1400/03/01', expiryDateFa: '1403/01/01' }), // due
      batch({
        status: 'ARCHIVED',
        issueDateFa: '1400/01/01',
        archiveDateFa: '1400/03/01',
        expiryDateFa: '1403/01/01',
        destruction: { dateFa: '1405/02/01', reference: 'M-1', byName: 'QA', atIso: '2026-04-21T08:00:00Z' },
      }),
      batch({ status: 'IN_PROGRESS', issueDateFa: '1405/08/01', isSpecimen: true }),
    ];
    const printedOn = (fa: string) => new Date(shamsiDayNumber(fa)! * 86_400_000).toISOString();
    const prints = new Map([
      ['p1', printedOn('1405/08/10')],
      ['p2', printedOn('1405/06/02')],
    ]);
    const steps = Object.fromEntries(lifecycleSteps(batches, range, TODAY, 14, prints).map((s) => [s.id, s]));
    expect(Object.keys(steps)).toEqual(['ISSUE', 'PRODUCTION', 'RETURN', 'QA', 'ARCHIVE', 'DESTRUCTION']);
    expect(steps.ISSUE).toMatchObject({ now: 1, inPeriod: 7, alert: 1 });
    expect(steps.PRODUCTION).toMatchObject({ now: 2, inPeriod: null, alert: 1 });
    expect(steps.RETURN).toMatchObject({ now: 1, inPeriod: 3, alert: 1 }); // returned 1405/07/01, waiting 44 days
    expect(steps.QA).toMatchObject({ now: 1, inPeriod: 1, alert: 1 }); // waiting since 1405/07/20
    expect(steps.ARCHIVE).toMatchObject({ now: 2, inPeriod: 2, alert: 1, alertFa: 'تاریخ انقضا ثبت نشده' });
    expect(steps.DESTRUCTION).toMatchObject({ now: 2, inPeriod: 1, alert: 1, alertFa: 'سررسید امحا' });
  });

  const complaint = (patch: Partial<Complaint>): Complaint => ({
    id: `c-${Math.random()}`,
    complaintNo: 'CMP-1405-001',
    status: 'OPEN',
    receivedDateFa: '1405/07/01',
    complainant: 'Customer',
    batchNo: 'X1',
    productName: 'Product',
    complaintAreas: ['QUALITY'],
    description: 'd',
    investigation: '',
    registeredBy: 'QA',
    registeredAtIso: '2026-09-23T08:00:00Z',
    ...patch,
  });

  it('counts the period’s complaints by month and area, the share closed, and those open today', () => {
    const complaints = [
      complaint({ receivedDateFa: '1405/08/10' }),
      complaint({ receivedDateFa: '1405/06/01', complaintAreas: ['PACKAGING', 'QUALITY'], status: 'CLOSED', meetingVerdict: 'ACCEPTED', closedAtIso: '2026-09-01T08:00:00Z' }),
      complaint({ receivedDateFa: '1405/06/05', status: 'CLOSED', meetingVerdict: 'REJECTED', closedAtIso: '2026-09-01T08:00:00Z' }),
      complaint({ receivedDateFa: '1404/01/10' }), // before the period, still open and overdue
    ];
    const f = complaintFigures(complaints, months, range, TODAY);
    expect(f.total).toBe(3);
    expect(f.received[11]).toBe(1);
    expect(f.received[9]).toBe(2);
    expect(f).toMatchObject({ closed: 2, valid: 1, closedShare: 66.7, openNow: 2, overdueNow: 1 });
    expect(f.areas).toEqual([
      { id: 'QUALITY', titleFa: expect.any(String), count: 3 },
      { id: 'PACKAGING', titleFa: expect.any(String), count: 1 },
    ]);
    expect(complaintFigures([], months, range, TODAY).closedShare).toBeNull();
  });

  const req = (no: string, patch: Partial<ChangeRequest> = {}): ChangeRequest => ({
    id: `id-${no}`,
    requestNo: no,
    formDate: '1405/07/01',
    requestType: 'CHANGE',
    requestingUnit: 'U',
    productId: 'p1',
    documentName: 'd',
    documentCode: 'c',
    reason: 'r',
    requesterManager: '',
    qaDecision: 'APPROVED',
    meetingResults: '',
    affectedDocuments: '',
    actionsTaken: '',
    status: 'OPEN',
    registeredBy: 'QA',
    registeredAtIso: '2026-09-23T08:00:00Z',
    ...patch,
  });
  const mbrs = [
    { id: 'p1-v1', productId: 'p1', version: 1, unitId: 'PROD_1', status: 'EFFECTIVE', code: 'P1', nameFa: 'P1' },
    { id: 'p2-v1', productId: 'p2', version: 1, unitId: 'PELLET', status: 'EFFECTIVE', code: 'P2', nameFa: 'P2' },
  ] as MasterBatchRecord[];

  it('counts the period’s change requests by month, status group and type, and those open today', () => {
    const now = Date.parse('2026-11-05T08:00:00Z');
    const requests = [
      req('CR-1405-001'),
      req('CR-1405-002', { status: 'COMPLETED', mbrId: 'p1-v1', closedAtIso: '2026-10-03T08:00:00Z' }),
      req('CR-1405-003', { status: 'CANCELLED', requestType: 'CREATE', productId: undefined, createdProductId: 'p2' }),
      req('CR-1403-001', { status: 'IN_PROGRESS', registeredAtIso: '2024-05-01T08:00:00Z' }),
    ];
    const f = changeFigures(requests, mbrs, months, range, now);
    expect(f).toMatchObject({ total: 3, byStatus: [1, 0, 1, 1], avgDaysToComplete: 10, openNow: 2, overdueNow: 2 });
    expect(f.registered[10]).toBe(3);
    expect(f.byType.map((t) => [t.id, t.count])).toEqual([
      ['CREATE', 1],
      ['CHANGE', 2],
    ]);
    expect(requestsOfLine(requests, mbrs, 'PELLET').map((r) => r.requestNo)).toEqual(['CR-1405-003']);
    expect(requestsOfLine(requests, mbrs, 'ALL')).toHaveLength(4);
  });

  it('counts archived records by retention state, those falling due soon, and destructions by month', () => {
    const batches = [
      batch({ status: 'ARCHIVED', archiveDateFa: '1404/01/01', expiryDateFa: '1404/09/01' }), // due 1405/09/01: 17 days left
      batch({ status: 'ARCHIVED', archiveDateFa: '1404/01/01', expiryDateFa: '1406/01/01' }),
      batch({ status: 'ARCHIVED', archiveDateFa: '1404/01/01' }),
      batch({ status: 'ARCHIVED', archiveDateFa: '1400/01/01', expiryDateFa: '1402/01/01', destruction: { dateFa: '1405/08/02', reference: 'M', byName: 'QA', atIso: '' } }),
    ];
    const f = retentionFigures(batches, months, TODAY);
    expect(f.counts).toEqual({ RETAINED: 2, NO_EXPIRY: 1, DUE: 0, DESTROYED: 1 });
    expect(f.upcoming.map((u) => u.daysLeft)).toEqual([17]);
    expect(f.destroyed[11]).toBe(1);
  });

  it('sums audit entries per month and bounds a range in Tehran time', () => {
    expect(auditByMonth([{ day: day('1404/09/05'), count: 4 }, { day: day('1404/09/20'), count: 1 }, { day: day('1404/08/30'), count: 9 }], months)[0]).toBe(5);
    const iso = rangeIso({ from: day('1405/01/01'), to: day('1405/01/01') });
    expect(iso).toEqual({ from: '2026-03-20T20:30:00.000Z', to: '2026-03-21T20:30:00.000Z' });
  });

  it('counts what waits for the user by the month it arrived, not what waits on others', () => {
    const item = (sinceIso?: string) => ({ key: Math.random().toString(), target: { kind: 'BATCH' as const, id: 'b' }, title: '', reference: '', unitId: '', detail: '', sinceIso });
    const sections = [
      { id: 'PRINT', title: '', action: '', items: [item('2026-11-01T08:00:00Z'), item(undefined)] },
      { id: 'WAITING_ON_OTHERS', title: '', action: '', items: [item('2026-11-01T08:00:00Z')] },
    ] as InboxSection[];
    const f = inboxFigures(sections, months);
    expect(f.count).toBe(2);
    expect(f.arrivals[11]).toBe(1);
  });
});

describe('attentionItems', () => {
  const step = (id: string, alert: number) => ({ id, alert }) as Parameters<typeof attentionItems>[0][number];
  it('lists what is late, the overdue complaints first, and leaves out what is not', () => {
    const items = attentionItems(
      [step('ISSUE', 7), step('PRODUCTION', 0), step('RETURN', 5), step('QA', 0), step('ARCHIVE', 23), step('DESTRUCTION', 2)],
      { complaints: 22, changes: 0 },
      { steps: 14, complaint: 30, change: 60 }
    );
    expect(items.map((i) => [i.key, i.count, i.tone])).toEqual([
      ['COMPLAINTS', 22, 'danger'],
      ['ISSUE', 7, 'warning'],
      ['RETURN', 5, 'warning'],
      ['ARCHIVE', 23, 'warning'],
      ['DESTRUCTION', 2, 'warning'],
    ]);
    expect(items[0].labelFa).toBe('شکایت بیش از ۳۰ روز باز');
    expect(items[1].labelFa).toBe('صادرشده و چاپ‌نشده بیش از ۱۴ روز');
  });
  it('is empty when nothing is late', () => {
    expect(attentionItems([step('ISSUE', 0)], { complaints: 0, changes: 0 }, { steps: 14, complaint: 30, change: 60 })).toEqual([]);
  });
});

describe('report scope', () => {
  const list = [
    batch({ id: 'a', unitId: 'PROD_1', productId: 'p-b', nameFa: 'متادون' }),
    batch({ id: 'b', unitId: 'PROD_1', productId: 'p-a', nameFa: 'آتورواستاتین' }),
    batch({ id: 'c', unitId: 'PELLET', productId: 'p-c', nameFa: 'امپرازول' }),
    batch({ id: 'd', unitId: 'PROD_1', productId: 'p-d', nameFa: 'نمونه', isSpecimen: true }),
  ];

  it('keeps the batches of the line and product, never a specimen', () => {
    expect(batchesInScope(list, 'ALL').map((b) => b.id)).toEqual(['a', 'b', 'c']);
    expect(batchesInScope(list, 'PROD_1').map((b) => b.id)).toEqual(['a', 'b']);
    expect(batchesInScope(list, 'PROD_1', 'p-a').map((b) => b.id)).toEqual(['b']);
  });

  it('offers the products of the line by name', () => {
    expect(scopeProducts(list, 'PROD_1')).toEqual([
      ['p-a', 'آتورواستاتین'],
      ['p-b', 'متادون'],
    ]);
  });
});
