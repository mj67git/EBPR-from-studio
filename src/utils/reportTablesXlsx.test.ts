import { describe, expect, it } from 'vitest';
import { reportTablesWorkbook } from './reportTablesXlsx';
import { buildXlsx } from './xlsx';

describe('chart report workbook', () => {
  const book = reportTablesWorkbook({
    title: 'گزارش',
    subtitle: 'سال ۱۴۰۵',
    figures: [{ label: 'بچ صادرشده', value: '۳۶', note: 'نسبت به دورهٔ قبل' }],
    tables: [{ name: 'صدور بچ', title: 'صدور بچ به تفکیک ماه', headers: ['ماه', 'خط ۱', 'جمع'], rows: [['فروردین ۰۵', 2, 2], ['اردیبهشت ۰۵', null, 0]] }],
  });

  it('puts the figures first and each chart table on its own sheet', () => {
    expect(book.sheets.map((s) => s.name)).toEqual(['شاخص‌ها', 'صدور بچ']);
    expect(book.sheets[0].tables[0].rows).toEqual([['بچ صادرشده', '۳۶', 'نسبت به دورهٔ قبل']]);
    expect(book.sheets[1].tables[0].columns.map((c) => c.style)).toEqual([undefined, 'number', 'number']);
    expect(book.sheets[1].tables[0].rows[1]).toEqual(['اردیبهشت ۰۵', '—', 0]);
  });

  it('writes a file', () => {
    expect(buildXlsx(book).byteLength).toBeGreaterThan(1000);
  });
});
