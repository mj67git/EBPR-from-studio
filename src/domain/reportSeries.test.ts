import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct } from '../types/bpr';
import type { Issuance } from './issuance';
import { shamsiDayNumber } from './reportStats';
import {
  batchIssueYears,
  comparisonRange,
  elapsedMonths,
  isoDay,
  issuedByLine,
  jalaliOfDay,
  lineIssueTotals,
  linesWithBatches,
  monthBuckets,
  monthTotals,
  periodKpis,
  periodRange,
  previousPeriod,
  printsByMonth,
  returnQualityByMonth,
  stageDaysByLine,
  topProducts,
  yieldTrend,
} from './reportSeries';

const base = INITIAL_SEED.batches[0];
const batch = (patch: Partial<BprProduct>): BprProduct => ({ ...base, id: `b-${Math.random()}`, qaReview: undefined, ...patch });
const day = (fa: string) => shamsiDayNumber(fa)!;

describe('report periods', () => {
  it('spans years, quarters, months and ranges, with the period before', () => {
    expect(periodRange({ kind: 'YEAR', jy: 1405 })).toMatchObject({ from: day('1405/01/01'), to: day('1405/12/29'), label: 'سال ۱۴۰۵' });
    expect(periodRange({ kind: 'YEAR', jy: 1403 }).to).toBe(day('1403/12/30'));
    expect(periodRange({ kind: 'QUARTER', jy: 1405, quarter: 3 })).toMatchObject({ from: day('1405/07/01'), to: day('1405/09/30') });
    expect(periodRange({ kind: 'MONTH', jy: 1405, jm: 6 })).toMatchObject({ from: day('1405/06/01'), to: day('1405/06/31') });
    expect(previousPeriod({ kind: 'QUARTER', jy: 1405, quarter: 1 })).toEqual({ kind: 'QUARTER', jy: 1404, quarter: 4 });
    expect(previousPeriod({ kind: 'MONTH', jy: 1405, jm: 1 })).toEqual({ kind: 'MONTH', jy: 1404, jm: 12 });
    const prev = periodRange(previousPeriod({ kind: 'RANGE', fromFa: '1405/02/01', toFa: '1405/02/10' }));
    expect(prev.to).toBe(day('1405/01/31'));
    expect(prev.to - prev.from).toBe(9);
    expect(jalaliOfDay(day('1405/08/06'))).toEqual({ jy: 1405, jm: 8, jd: 6 });
  });

  it('cuts a range into calendar months', () => {
    const months = monthBuckets(day('1404/11/15'), day('1405/02/03'));
    expect(months.map((m) => m.key)).toEqual(['1404/11', '1404/12', '1405/01', '1405/02']);
    expect(months[0].label).toBe('بهمن ۰۴');
    expect(isoDay('2026-10-28T21:00:00.000Z')).toBe(day('1405/08/07'));
  });
});

describe('report series', () => {
  const months = monthBuckets(day('1405/01/01'), day('1405/03/31'));
  const batches = [
    batch({ unitId: 'PROD_1', issueDateFa: '1405/01/05', returnDateFa: '1405/01/20', hasDeviation: true, yieldPercent: 91, yieldStatus: 'BELOW', archiveDateFa: '1405/01/25' }),
    batch({ unitId: 'PROD_1', issueDateFa: '1405/02/05', returnDateFa: '1405/02/15', hasDeviation: false, yieldPercent: 98, yieldStatus: 'IN_RANGE' }),
    batch({ unitId: 'PROD_2', issueDateFa: '1405/02/10', returnDateFa: undefined, status: 'IN_PROGRESS' }),
  ];

  it('counts batches per month and line, and return quality per month', () => {
    expect(issuedByLine(batches, months, ['PROD_1', 'PROD_2'])).toEqual({ PROD_1: [1, 1, 0], PROD_2: [0, 1, 0] });
    expect(returnQualityByMonth(batches, months)).toEqual({
      returned: [1, 1, 0],
      deviations: [1, 0, 0],
      yieldOuts: [1, 0, 0],
      deviation: [100, 0, null],
      yieldOut: [100, 0, null],
    });
  });

  it('counts originals and reprints by the month they were printed', () => {
    const copy = (kind: 'ORIGINAL' | 'REPRINT', printedAt: string | null) => ({ kind, printedAt }) as Issuance;
    expect(printsByMonth([copy('ORIGINAL', '2026-03-25T08:00:00Z'), copy('REPRINT', '2026-04-25T08:00:00Z'), copy('REPRINT', null)], months)).toEqual({
      originals: [1, 0, 0],
      reprints: [0, 1, 0],
    });
  });

  it('gives yields over time, stage days per line, top products and period figures', () => {
    const product = batches[0].productId;
    const trend = yieldTrend(batches, product);
    expect(trend.points.map((p) => [p.yieldPercent, p.outOfRange])).toEqual([[91, true], [98, false]]);
    expect(stageDaysByLine(batches, ['PROD_1'])[0]).toMatchObject({ toReturn: 12.5, toArchive: 5 });
    expect(topProducts(batches)[0]).toMatchObject({ productId: product, batches: 3, deviations: 1 });
    expect(periodKpis(batches, [], day('1405/01/01'), day('1405/03/31'))).toMatchObject({ issued: 3, returned: 2, avgDaysToReturn: 12.5, deviationRate: 50, avgYield: 94.5 });
  });
});

describe('a period that is still running', () => {
  const today = day('1405/08/08');

  it('compares with the same number of days of the period before', () => {
    const year = comparisonRange({ kind: 'YEAR', jy: 1405 }, today);
    expect(year).toMatchObject({ from: day('1404/01/01'), partial: true });
    expect(year.to - year.from).toBe(today - day('1405/01/01'));
    expect(year.label).toBe('سال ۱۴۰۴ تا ۱۴۰۴/۰۸/۰۸');
    expect(comparisonRange({ kind: 'YEAR', jy: 1404 }, today)).toMatchObject({ from: day('1403/01/01'), to: day('1403/12/30'), partial: false });
  });

  it('draws only the months that have begun', () => {
    expect(elapsedMonths(day('1405/01/01'), day('1405/12/29'), today).map((m) => m.key)).toEqual(['1405/01', '1405/02', '1405/03', '1405/04', '1405/05', '1405/06', '1405/07', '1405/08']);
    expect(elapsedMonths(day('1404/01/01'), day('1404/12/29'), today)).toHaveLength(12);
    expect(elapsedMonths(day('1405/10/01'), day('1405/10/30'), today)).toEqual([]);
  });
});

describe('line totals and years', () => {
  const list = [
    batch({ unitId: 'PELLET', issueDateFa: '1404/12/20' }),
    batch({ unitId: 'PROD_2', issueDateFa: '1405/02/01' }),
    batch({ unitId: 'PROD_2', issueDateFa: '' }),
  ];

  it('lists the years with issued batches', () => {
    expect(batchIssueYears(list).sort()).toEqual([1404, 1405]);
  });

  it('takes the chosen line, or every line with batches in line order', () => {
    expect(linesWithBatches(list, 'ALL')).toEqual(['PROD_2', 'PELLET']);
    expect(linesWithBatches(list, 'PILOT')).toEqual(['PILOT']);
  });

  it('sums the lines per month and totals each line, most first, without empty lines', () => {
    const byLine = { PROD_1: [0, 0], PROD_2: [1, 2], PELLET: [4, 0] };
    expect(monthTotals(byLine, ['PROD_1', 'PROD_2', 'PELLET'], 2)).toEqual([5, 2]);
    expect(lineIssueTotals(byLine, ['PROD_1', 'PROD_2', 'PELLET'])).toEqual([
      { line: 'PELLET', value: 4 },
      { line: 'PROD_2', value: 3 },
    ]);
  });
});
