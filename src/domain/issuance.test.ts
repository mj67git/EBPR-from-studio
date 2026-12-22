import { describe, expect, it } from 'vitest';
import { encodePageCode, Issuance, parsePageCode, parsePageList, reconcilePages, serialFor } from './issuance';

function copy(overrides: Partial<Issuance>): Issuance {
  return {
    id: 'i1',
    batchId: 'b1',
    batchNo: 'COT5030107',
    copyNo: 1,
    serial: 'COT5030107-C01',
    kind: 'ORIGINAL',
    status: 'ISSUED',
    pages: null,
    totalPages: 4,
    reason: null,
    requestedBy: 'qa',
    requestedAt: '',
    approvedBy: null,
    approvedAt: null,
    rejectionReason: null,
    printedBy: 'qa',
    printedAt: '',
    voidReason: null,
    ...overrides,
  };
}

const code = (serial: string, page: number, total = 4) => encodePageCode(serial, page, total, 'ab12cd34');

describe('page codes', () => {
  it('round-trips and rejects foreign or malformed codes', () => {
    expect(serialFor('cot5030107', 1)).toBe('COT5030107-C01');
    const text = code('COT5030107-C01', 3);
    expect(text).toBe('BPR1:COT5030107-C01:3:4:AB12CD34');
    expect(parsePageCode(text)).toEqual({ serial: 'COT5030107-C01', page: 3, total: 4, signature: 'AB12CD34' });
    expect(parsePageCode('https://example.com')).toBeNull();
    expect(parsePageCode('BPR1:X:5:4:AA')).toBeNull();
  });

  it('parses page lists', () => {
    expect(parsePageList('2, 5-7', 18)).toEqual([2, 5, 6, 7]);
    expect(parsePageList('۳،۴', 18)).toEqual([3, 4]);
    expect(parsePageList('0', 18)).toBeNull();
    expect(parsePageList('17-19', 18)).toBeNull();
  });
});

describe('reconcilePages', () => {
  it('is complete when every page of the issued copy is scanned', () => {
    const report = reconcilePages({
      issuances: [copy({})],
      codes: [1, 2, 3, 4].map((p) => code('COT5030107-C01', p)),
    });
    expect(report.complete).toBe(true);
    expect(report.missingPages).toEqual([]);
  });

  it('reports missing pages and ignores duplicates', () => {
    const report = reconcilePages({
      issuances: [copy({})],
      codes: [code('COT5030107-C01', 1), code('COT5030107-C01', 1), code('COT5030107-C01', 3)],
    });
    expect(report.missingPages).toEqual([2, 4]);
    expect(report.results.map((r) => r.status)).toEqual(['OK', 'DUPLICATE', 'OK']);
    expect(report.complete).toBe(false);
  });

  it('accepts replacement pages from an issued partial reprint', () => {
    const report = reconcilePages({
      issuances: [copy({}), copy({ id: 'i2', copyNo: 2, serial: 'COT5030107-C02', kind: 'REPRINT', pages: [2] })],
      codes: [code('COT5030107-C01', 1), code('COT5030107-C02', 2), code('COT5030107-C01', 3), code('COT5030107-C01', 4)],
    });
    expect(report.complete).toBe(true);
  });

  it('flags pages from voided copies, other batches, pages outside a partial reprint and bad signatures', () => {
    const report = reconcilePages({
      issuances: [
        copy({ status: 'VOIDED' }),
        copy({ id: 'i2', copyNo: 2, serial: 'COT5030107-C02', kind: 'REPRINT' }),
        copy({ id: 'i3', copyNo: 3, serial: 'COT5030107-C03', kind: 'REPRINT', pages: [4] }),
      ],
      codes: [
        code('COT5030107-C01', 1),
        code('MOR5020088-C01', 1),
        code('COT5030107-C03', 2),
        code('COT5030107-C02', 2),
      ],
      isSignatureValid: (c) => c.page !== 2 || c.serial !== 'COT5030107-C02',
    });
    expect(report.results.map((r) => r.status)).toEqual([
      'VOIDED_COPY',
      'UNKNOWN_COPY',
      'NOT_IN_COPY',
      'INVALID_SIGNATURE',
    ]);
    expect(report.complete).toBe(false);
  });
});
