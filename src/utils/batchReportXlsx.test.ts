import { describe, expect, it } from 'vitest';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { INITIAL_SEED } from '../data/seedProducts';
import { computeBatchStats, shamsiDayNumber } from '../domain/reportStats';
import { batchReportWorkbook } from './batchReportXlsx';

const HEADERS = [
  'ردیف',
  'نام محصول',
  'نام انگلیسی',
  'حروف اختصاری',
  'شماره بچ',
  'سایز بچ',
  'واحد',
  'نسخهٔ MBR',
  'تاریخ صدور',
  'تاریخ برگشت از تولید',
  'تاریخ بایگانی',
  'انحراف',
  'شمارهٔ فرم انحراف',
  'راندمان (%)',
  'وضعیت راندمان',
  'وضعیت فعلی',
  'شکایات مرتبط',
];

describe('batchReportWorkbook', () => {
  const batches = INITIAL_SEED.batches;
  const todayDay = shamsiDayNumber('۱۴۰۵/۰۸/۰۶')!;
  const withDeviation = batches.find((b) => b.hasDeviation)!;
  const complaints = [{ batchId: withDeviation.id }, { batchId: withDeviation.id }, { batchId: undefined }];
  const book = batchReportWorkbook({ batches, stats: computeBatchStats(batches, todayDay), year: '1405', todayDay, todayFa: '۱۴۰۵/۰۸/۰۶', complaints });
  const lineSheets = book.sheets.slice(1);
  const col = (name: string) => HEADERS.indexOf(name);

  it('has the summary, then one sheet per production line that issued batches, in the order of the lines', () => {
    const linesWithBatches = PRODUCTION_UNITS.filter((u) => batches.some((b) => b.unitId === u.id)).map((u) => u.nameFa);
    expect(book.sheets.map((s) => s.name)).toEqual(['خلاصه', ...linesWithBatches]);
    const [kpis, lines] = book.sheets[0].tables;
    expect(kpis.rows[0]).toEqual(['بچ‌های صادرشده', batches.length, expect.any(String)]);
    expect(lines.rows.reduce((n, r) => n + (r[3] as number), 0)).toBe(batches.length);
    expect(lines.columns.map((c) => c.header)).toContain('میانگین راندمان (%)');
    expect(lineSheets.reduce((n, s) => n + s.tables[0].rows.length, 0)).toBe(batches.length);
    // A line without batches in the year has no sheet
    const one = batchReportWorkbook({ batches: [withDeviation], stats: computeBatchStats([withDeviation], todayDay), year: '1405', todayDay, todayFa: '' });
    expect(one.sheets).toHaveLength(2);
  });

  it('lists each line’s batches with the asked columns, by issue date', () => {
    for (const sheet of lineSheets) {
      const table = sheet.tables[0];
      expect(table.columns.map((c) => c.header)).toEqual(HEADERS);
      const days = table.rows.map((r) => shamsiDayNumber(r[col('تاریخ صدور')] as string) ?? 0);
      expect(days).toEqual([...days].sort((a, b) => a - b));
      expect(table.rows.map((r) => r[0])).toEqual(table.rows.map((_, i) => i + 1));
    }
    const row = lineSheets.flatMap((s) => s.tables[0].rows).find((r) => r[col('شماره بچ')] === withDeviation.batchNo)!;
    expect(row[col('نام محصول')]).toBe(withDeviation.nameFa);
    expect(row[col('نام انگلیسی')]).toBe(withDeviation.nameEn);
    expect(row[col('حروف اختصاری')]).toBe(/^[A-Z]+/.exec(withDeviation.batchNo)![0]);
    expect(row[col('نسخهٔ MBR')]).toBe(`v${withDeviation.mbrVersion}`);
    expect(row[col('انحراف')]).toEqual({ v: '☑', s: 'warn' });
    expect(row[col('شکایات مرتبط')]).toBe(2);
    const noDeviation = batches.find((b) => !b.hasDeviation)!;
    const plain = lineSheets.flatMap((s) => s.tables[0].rows).find((r) => r[col('شماره بچ')] === noDeviation.batchNo)!;
    expect(plain[col('انحراف')]).toBe('☐');
    expect(plain[col('شکایات مرتبط')]).toBe(0);
  });

  it('writes sizes and yields as numbers and colours the status', () => {
    const rows = lineSheets.flatMap((s) => s.tables[0].rows);
    for (const r of rows) {
      expect(r[col('سایز بچ')] === null || typeof r[col('سایز بچ')] === 'number').toBe(true);
      expect(r[col('راندمان (%)')] === null || typeof r[col('راندمان (%)')] === 'number').toBe(true);
    }
    const statuses = rows.map((r) => r[col('وضعیت فعلی')] as { v: string; s: string });
    expect(statuses.every((s) => typeof s === 'object' && ['ok', 'muted', 'warn', 'text'].includes(s.s))).toBe(true);
  });

  it('tells an issued batch from one in production', () => {
    const issued = batches.find((b) => b.status === 'IN_PROGRESS')!;
    const printedOn = new Date((todayDay - 3) * 86_400_000).toISOString();
    const statusOf = (prints: Map<string, string>) => {
      const b = batchReportWorkbook({ batches: [issued], stats: computeBatchStats([issued], todayDay, 14, prints), year: '1405', todayDay, todayFa: '۱۴۰۵/۰۸/۰۶', prints });
      return {
        status: (b.sheets[1].tables[0].rows[0][col('وضعیت فعلی')] as { v: string }).v,
        summary: b.sheets[0].tables[0].rows.find((r) => r[0] === 'صادرشده — منتظر چاپ')?.[1],
      };
    };
    expect(statusOf(new Map())).toEqual({ status: 'صادرشده — منتظر چاپ', summary: 1 });
    expect(statusOf(new Map([[issued.id, printedOn]]))).toEqual({ status: 'جاری در تولید', summary: 0 });
  });
});
