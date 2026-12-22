import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { monitorBatches } from '../domain/monitoring';
import { shamsiDayNumber } from '../domain/reportStats';
import { monitorWorkbook } from './monitorXlsx';
import { buildXlsx } from './xlsx';

describe('monitoring workbook', () => {
  const rows = monitorBatches(INITIAL_SEED.batches, shamsiDayNumber('1405/08/08')!, 14, new Map());
  const book = monitorWorkbook({ all: rows, shown: rows.slice(0, 3), scope: 'همهٔ خطوط', todayFa: '1405/08/08' });

  it('counts every stage and lists the batches shown', () => {
    const summary = book.sheets[0].tables[0].rows;
    expect(summary.reduce((n, r) => n + (r[1] as number), 0)).toBe(rows.length);
    expect(book.sheets[1].tables[0].rows).toHaveLength(Math.min(3, rows.length));
    expect(book.sheets[1].tables[0].rows[0]?.[0]).toBe(rows[0]?.batch.batchNo);
  });

  it('writes a file', () => {
    expect(buildXlsx(book).byteLength).toBeGreaterThan(1000);
  });
});
