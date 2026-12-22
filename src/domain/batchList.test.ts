import { describe, expect, it } from 'vitest';
import type { BprProduct } from '../types/bpr';
import { batchesOfYear, batchListYears, lineSummaries, substanceRows } from './batchList';

const batch = (id: string, over: Partial<BprProduct> = {}): BprProduct =>
  ({ id, batchNo: id, nameFa: 'کدئین', nameEn: 'Codeine', unitId: 'PROD_1', status: 'IN_PROGRESS', issueDateFa: '1405/02/01', shamsiYear: '', ...over }) as BprProduct;

describe('batch list figures', () => {
  it('lists the current year and the year of every batch, newest first', () => {
    const list = [batch('a', { shamsiYear: '1403' }), batch('b', { issueDateFa: '۱۴۰۴/۰۱/۱۰' }), batch('c', { issueDateFa: '' }), batch('d', { issueDateFa: '14' })];
    expect(batchListYears(list, 1406)).toEqual(['1406', '1404', '1403']);
  });

  it('filters by the same year the list shows: the recorded year first, an undated batch in the current year', () => {
    const a = batch('a', { shamsiYear: '1403', issueDateFa: '1405/01/01' });
    const b = batch('b', { issueDateFa: '1404/01/10' });
    const c = batch('c', { issueDateFa: '' });
    expect(batchesOfYear([a, b, c], 'ALL', 1406)).toEqual([a, b, c]);
    expect(batchesOfYear([a, b, c], '1403', 1406)).toEqual([a]);
    expect(batchesOfYear([a, b, c], '1406', 1406)).toEqual([c]);
    expect(batchesOfYear([a, b, c], '1405', 1406)).toEqual([]);
    // Every batch is in exactly one listed year
    const years = batchListYears([a, b, c], 1406);
    expect(years.flatMap((y) => batchesOfYear([a, b, c], y, 1406)).length).toBe(3);
  });

  it('sums each line and lists its products in order of first batch', () => {
    const list = [
      batch('a', { nameFa: 'متادون', status: 'ARCHIVED', hasDeviation: true }),
      batch('b', { status: 'COMPLETED_RETURNED', isReprocessBatch: true }),
      batch('c', { returnDateFa: '1405/03/01', archiveDateFa: '1405/04/01', isReprocessed: true }),
      batch('d', { unitId: 'PELLET' }),
    ];
    const lines = lineSummaries(list);
    const synthesis = lines.find((l) => l.unit.id === 'PROD_1')!;
    expect(synthesis).toMatchObject({
      substances: ['متادون', 'کدئین'],
      substanceCount: 2,
      totalBatches: 3,
      archivedCount: 2,
      deviationCount: 1,
      reprocessedCount: 2,
    });
    expect(lines.find((l) => l.unit.id === 'PELLET')!.totalBatches).toBe(1);
    expect(lines.reduce((n, l) => n + l.totalBatches, 0)).toBe(4);
  });

  it('gives one row per product of a line, with the first batch as the latest', () => {
    const list = [batch('a', { nameFa: 'متادون', archiveDateFa: '1405/04/01' }), batch('b', { hasDeviation: true }), batch('c', { isReprocessed: true })];
    const rows = substanceRows(lineSummaries(list).find((l) => l.unit.id === 'PROD_1')!);
    expect(rows.map((r) => [r.name, r.batches.length, r.archived, r.deviations, r.reprocessed, r.latest?.id])).toEqual([
      ['متادون', 1, 1, 0, 0, 'a'],
      ['کدئین', 2, 0, 1, 1, 'b'],
    ]);
  });
});
