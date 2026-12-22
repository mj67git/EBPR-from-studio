import { describe, expect, it } from 'vitest';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import type { Complaint } from './complaint';
import { searchEverything } from './globalSearch';

const batch = (id: string, batchNo: string, extra: Partial<BprProduct> = {}) =>
  ({ id, batchNo, nameFa: 'قرص نمونه', nameEn: 'Sample Tablet', code: 'TAB-01', unitId: 'PROD_1', status: 'IN_PROGRESS', ...extra }) as BprProduct;

const sources = {
  batches: [
    batch('b1', 'TB14051'),
    batch('b2', 'TB1405'),
    batch('b3', 'XTB1405'),
    batch('s1', 'TB1405S', { isSpecimen: true }),
  ],
  products: [{ id: 'm2', code: 'TAB-01', version: 2, nameFa: 'قرص نمونه', nameEn: 'Sample Tablet', unitId: 'PROD_1', status: 'EFFECTIVE' } as MasterBatchRecord],
  complaints: [{ id: 'k1', complaintNo: 'CMP-1405-001', complainant: 'داروخانهٔ نمونه', productName: 'قرص نمونه', batchNo: 'TB1405', status: 'OPEN', customerLetterNo: 'L-77' } as Complaint],
  changeRequests: [{ id: 'c1', requestNo: 'CR-1405-002', documentName: 'شربت آزمایشی', requestingUnit: 'تولید', reason: 'تغییر', status: 'OPEN' } as ChangeRequest],
};

describe('searchEverything', () => {
  it('finds nothing for an empty query', () => {
    expect(searchEverything('  ', sources)).toEqual([]);
  });

  it('puts the batch whose number was typed in full first, then numbers that start with it', () => {
    const [batches] = searchEverything('tb۱۴۰۵', sources);
    expect(batches.kind).toBe('BATCH');
    expect(batches.hits.map((h) => h.id)).toEqual(['b2', 'b1', 'b3']);
  });

  it('says whether an issued batch is in production or still waiting for its print', () => {
    const subtitle = (prints: Map<string, string> | null) => searchEverything('TB14051', { ...sources, prints })[0].hits[0].subtitle;
    expect(subtitle(new Map([['b1', '2026-05-01T08:00:00.000Z']]))).toContain('در تولید');
    expect(subtitle(new Map())).toContain('منتظر چاپ');
    expect(subtitle(null)).toContain('در تولید');
  });

  it('leaves specimen batches out', () => {
    const all = searchEverything('TB1405S', sources);
    expect(all.find((g) => g.kind === 'BATCH')).toBeUndefined();
  });

  it('finds a product, the complaints and batches about it by name', () => {
    const groups = searchEverything('قرص نمونه', sources);
    expect(groups.map((g) => g.kind)).toEqual(['BATCH', 'PRODUCT', 'COMPLAINT']);
    expect(groups[1].hits[0]).toMatchObject({ id: 'm2', subtitle: expect.stringContaining('TAB-01 v2') });
  });

  it('finds a complaint by the customer letter and a request by its number', () => {
    expect(searchEverything('l-77', sources).map((g) => g.kind)).toEqual(['COMPLAINT']);
    expect(searchEverything('CR-1405-002', sources)[0].hits[0].id).toBe('c1');
  });

  it('cuts each group and reports how many matched', () => {
    const [batches] = searchEverything('TB', sources, 2);
    expect(batches.hits).toHaveLength(2);
    expect(batches.total).toBe(3);
  });

  it('searches only the sources given', () => {
    expect(searchEverything('CMP', { batches: [], products: [] })).toEqual([]);
  });
});
