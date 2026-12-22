import { describe, expect, it } from 'vitest';
import type { MasterBatchRecord } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import { changeYears, computeChangeStats, productChangeHistory } from './changeStats';

const req = (no: string, overrides: Partial<ChangeRequest> = {}): ChangeRequest => ({
  id: `id-${no}`,
  requestNo: no,
  formDate: '1405/02/01',
  requestType: 'CHANGE',
  requestingUnit: 'تولید ۱',
  productId: 'p1',
  documentName: 'بچ رکورد کدئین',
  documentCode: 'COT-01',
  reason: 'تغییر',
  requesterManager: '',
  qaDecision: 'APPROVED',
  meetingResults: '',
  affectedDocuments: '',
  actionsTaken: '',
  status: 'OPEN',
  registeredBy: 'QA',
  registeredAtIso: '2026-05-01T08:00:00Z',
  ...overrides,
});

const mbr = (productId: string, version: number, overrides: Partial<MasterBatchRecord> = {}) =>
  ({
    id: `${productId}-v${version}`,
    productId,
    version,
    status: 'SUPERSEDED',
    code: productId.toUpperCase(),
    nameFa: `محصول ${productId}`,
    history: [{ atIso: '2026-04-01T08:00:00Z', action: 'CREATED', by: 'QA' }],
    ...overrides,
  }) as MasterBatchRecord;

// 2026-05-01 is 1405/02/11; 2025-05-01 is 1404/02/11
const NOW = Date.parse('2026-07-01T08:00:00Z');

const requests = [
  req('CR-1405-001', { status: 'COMPLETED', mbrId: 'p1-v2', registeredAtIso: '2026-05-01T08:00:00Z', closedAtIso: '2026-05-11T08:00:00Z' }),
  req('CR-1405-002', { status: 'IN_PROGRESS', registeredAtIso: '2026-05-01T08:00:00Z' }),
  req('CR-1405-003', { requestType: 'CREATE', productId: undefined, requestingUnit: 'LVHV2', registeredAtIso: '2026-06-21T08:00:00Z' }),
  req('CR-1405-004', { status: 'REJECTED', qaDecision: 'REJECTED' }),
  req('CR-1404-009', { status: 'COMPLETED', mbrId: 'p2-v2', registeredAtIso: '2025-05-01T08:00:00Z', closedAtIso: '2025-05-31T08:00:00Z' }),
];
const mbrs = [
  mbr('p1', 1),
  mbr('p1', 2, { status: 'EFFECTIVE', approvedAtIso: '2026-05-11T08:00:00Z', changeRequestId: 'id-CR-1405-001', changeRequestNo: 'CR-1405-001' }),
  mbr('p1', 3, { status: 'DRAFT' }),
  mbr('p2', 1),
  mbr('p2', 2, { status: 'EFFECTIVE', approvedAtIso: '2025-05-31T08:00:00Z' }),
];

describe('change statistics', () => {
  it('counts the requests of a year by type, status and unit', () => {
    const s = computeChangeStats(requests, mbrs, 1405, NOW);
    expect(s.total).toBe(4);
    expect(s.byType).toEqual({ CREATE: 1, CHANGE: 3, RENEW: 0, DELETE: 0 });
    expect(s.byStatus).toMatchObject({ OPEN: 1, IN_PROGRESS: 1, COMPLETED: 1, REJECTED: 1 });
    expect(s.byUnit).toEqual([
      { unit: 'تولید ۱', count: 3 },
      { unit: 'LVHV2', count: 1 },
    ]);
  });

  it('lists open requests oldest first and flags those waiting too long', () => {
    const s = computeChangeStats(requests, mbrs, 1405, NOW);
    expect(s.open.map((o) => [o.request.requestNo, o.ageDays])).toEqual([
      ['CR-1405-002', 61],
      ['CR-1405-003', 10],
    ]);
    expect(s.overdue).toBe(1);
    // The limit is the administrator's setting
    expect(computeChangeStats(requests, mbrs, 1405, NOW, 10_000).overdue).toBe(0);
  });

  it('measures time to completion and lists the revisions approved in the year', () => {
    const s = computeChangeStats(requests, mbrs, 1405, NOW);
    expect(s.avgDaysToComplete).toBe(10);
    expect(s.approvedChanges.map((c) => [c.mbr.id, c.request?.requestNo])).toEqual([['p1-v2', 'CR-1405-001']]);
    expect(s.topProducts[0]).toMatchObject({ productId: 'p1', revisions: 1, requests: 3 });

    const all = computeChangeStats(requests, mbrs, 'ALL', NOW);
    expect(all.total).toBe(5);
    expect(all.avgDaysToComplete).toBe(20);
    expect(all.approvedChanges.map((c) => c.mbr.id)).toEqual(['p1-v2', 'p2-v2']);
  });

  it('gives the version history of a product with the request of each version', () => {
    const history = productChangeHistory(mbrs, requests, 'p1');
    expect(history.map((h) => [h.mbr.version, h.request?.requestNo])).toEqual([
      [3, undefined],
      [2, 'CR-1405-001'],
      [1, undefined],
    ]);
    expect(history[0].createdAtIso).toBe('2026-04-01T08:00:00Z');
    expect(changeYears(requests, mbrs)).toEqual([1405, 1404]);
  });
});
