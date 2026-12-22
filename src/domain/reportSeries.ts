/**
 * Figures behind the management report charts: Shamsi report periods (year, quarter, month or a
 * range) with their monthly buckets, and the series each chart draws. Days are whole UTC day
 * numbers, as `shamsiDayNumber` gives them.
 */
import type { Issuance } from './issuance';
import type { BprProduct, ProductionUnitId } from '../types/bpr';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { formatShamsiDate, gregorianToJalali, isJalaliLeapYear, SHAMSI_MONTHS } from '../utils/shamsiDate';
import { shamsiDayNumber } from './reportStats';
import { qaReviewDays } from './qaReview';
import { retentionOf, RetentionState } from './retention';
import { BatchFigures, batchFigures } from './scopeFigures';

export type ReportPeriod =
  | { kind: 'YEAR'; jy: number }
  | { kind: 'QUARTER'; jy: number; quarter: 1 | 2 | 3 | 4 }
  | { kind: 'MONTH'; jy: number; jm: number }
  | { kind: 'RANGE'; fromFa: string; toFa: string }
  /** The twelve calendar months ending with the month jy/jm (the current month, read from today) */
  | { kind: 'LAST12'; jy: number; jm: number };

const fa = (n: number) => n.toLocaleString('fa-IR', { useGrouping: false });
const monthName = (jm: number) => SHAMSI_MONTHS[jm - 1]?.name ?? String(jm);
const monthLength = (jy: number, jm: number) => (jm <= 6 ? 31 : jm <= 11 ? 30 : isJalaliLeapYear(jy) ? 30 : 29);
const dayOf = (jy: number, jm: number, jd: number) => shamsiDayNumber(formatShamsiDate(jy, jm, jd))!;

/** The Shamsi month `delta` months away from jy/jm */
function addMonths(jy: number, jm: number, delta: number): { jy: number; jm: number } {
  const index = jy * 12 + (jm - 1) + delta;
  return { jy: Math.floor(index / 12), jm: (index % 12) + 1 };
}

/** Shamsi date of a day number */
export function jalaliOfDay(day: number): { jy: number; jm: number; jd: number } {
  const d = new Date(day * 86_400_000);
  return gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Day number of an ISO time, in Tehran time (UTC+3:30), or null */
export function isoDay(iso: string | null | undefined): number | null {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? null : Math.floor((t + 3.5 * 3_600_000) / 86_400_000);
}

/** First and last day of the period (inclusive) and its label */
export function periodRange(p: ReportPeriod): { from: number; to: number; label: string } {
  switch (p.kind) {
    case 'YEAR':
      return { from: dayOf(p.jy, 1, 1), to: dayOf(p.jy, 12, monthLength(p.jy, 12)), label: `سال ${fa(p.jy)}` };
    case 'QUARTER': {
      const first = (p.quarter - 1) * 3 + 1;
      return {
        from: dayOf(p.jy, first, 1),
        to: dayOf(p.jy, first + 2, monthLength(p.jy, first + 2)),
        label: `فصل ${['اول', 'دوم', 'سوم', 'چهارم'][p.quarter - 1]} ${fa(p.jy)}`,
      };
    }
    case 'MONTH':
      return { from: dayOf(p.jy, p.jm, 1), to: dayOf(p.jy, p.jm, monthLength(p.jy, p.jm)), label: `${monthName(p.jm)} ${fa(p.jy)}` };
    case 'LAST12': {
      const start = addMonths(p.jy, p.jm, -11);
      return {
        from: dayOf(start.jy, start.jm, 1),
        to: dayOf(p.jy, p.jm, monthLength(p.jy, p.jm)),
        label: `۱۲ ماه منتهی به ${monthName(p.jm)} ${fa(p.jy)}`,
      };
    }
    case 'RANGE': {
      const from = shamsiDayNumber(p.fromFa) ?? 0;
      const to = shamsiDayNumber(p.toFa) ?? from;
      return { from: Math.min(from, to), to: Math.max(from, to), label: `${p.fromFa} تا ${p.toFa}` };
    }
  }
}

/** The period of the same length just before (for the change shown on the tiles) */
export function previousPeriod(p: ReportPeriod): ReportPeriod {
  switch (p.kind) {
    case 'YEAR':
      return { kind: 'YEAR', jy: p.jy - 1 };
    case 'QUARTER':
      return p.quarter === 1 ? { kind: 'QUARTER', jy: p.jy - 1, quarter: 4 } : { kind: 'QUARTER', jy: p.jy, quarter: (p.quarter - 1) as 1 | 2 | 3 };
    case 'MONTH':
      return p.jm === 1 ? { kind: 'MONTH', jy: p.jy - 1, jm: 12 } : { kind: 'MONTH', jy: p.jy, jm: p.jm - 1 };
    case 'LAST12':
      return { kind: 'LAST12', jy: p.jy - 1, jm: p.jm };
    case 'RANGE': {
      const { from, to } = periodRange(p);
      const length = to - from + 1;
      const toFa = (d: number) => {
        const j = jalaliOfDay(d);
        return formatShamsiDate(j.jy, j.jm, j.jd);
      };
      return { kind: 'RANGE', fromFa: toFa(from - length), toFa: toFa(from - 1) };
    }
  }
}

/**
 * The period to compare with. While the period is still running, the one before is cut to the
 * same number of days, so a year to date is not set against a whole year.
 */
export function comparisonRange(p: ReportPeriod, today: number): { from: number; to: number; label: string; partial: boolean } {
  const current = periodRange(p);
  const before = periodRange(previousPeriod(p));
  if (today < current.from || today >= current.to) return { ...before, partial: false };
  const to = Math.min(before.to, before.from + (today - current.from));
  const j = jalaliOfDay(to);
  return { from: before.from, to, label: `${before.label} تا ${formatShamsiDate(j.jy, j.jm, j.jd).replace(/\d/g, (d) => fa(Number(d)))}`, partial: true };
}

/** The months of the period that have begun: a running period stops at the current month */
export const elapsedMonths = (from: number, to: number, today: number): MonthBucket[] => (today < from ? [] : monthBuckets(from, Math.min(to, today)));

export interface MonthBucket {
  key: string;
  label: string;
  from: number;
  to: number;
}

/** The calendar months the range touches, oldest first */
export function monthBuckets(from: number, to: number): MonthBucket[] {
  const buckets: MonthBucket[] = [];
  let { jy, jm } = jalaliOfDay(from);
  for (let guard = 0; guard < 240; guard++) {
    const start = dayOf(jy, jm, 1);
    if (start > to) break;
    buckets.push({ key: `${jy}/${String(jm).padStart(2, '0')}`, label: `${monthName(jm)} ${fa(jy % 100).padStart(2, '۰')}`, from: start, to: dayOf(jy, jm, monthLength(jy, jm)) });
    jm++;
    if (jm > 12) {
      jm = 1;
      jy++;
    }
  }
  return buckets;
}

const bucketOf = (buckets: MonthBucket[], day: number | null) => (day === null ? -1 : buckets.findIndex((b) => day >= b.from && day <= b.to));
const issueDay = (b: BprProduct) => shamsiDayNumber(b.issueDateFa);
const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** Batches issued in the range */
export const batchesIn = (batches: BprProduct[], from: number, to: number) =>
  batches.filter((b) => {
    const d = issueDay(b);
    return d !== null && d >= from && d <= to;
  });

/** Batches issued per month and production line (one series per line) */
export function issuedByLine(batches: BprProduct[], buckets: MonthBucket[], lines: ProductionUnitId[]): Record<string, number[]> {
  const out: Record<string, number[]> = Object.fromEntries(lines.map((l) => [l, buckets.map(() => 0)]));
  for (const b of batches) {
    const i = bucketOf(buckets, issueDay(b));
    if (i >= 0 && out[b.unitId]) out[b.unitId][i]++;
  }
  return out;
}

/** Lines of a report: the chosen one, or every line with batches, in PRODUCTION_UNITS order */
export function linesWithBatches(batches: BprProduct[], line: ProductionUnitId | 'ALL'): ProductionUnitId[] {
  return PRODUCTION_UNITS.map((u) => u.id).filter((id) => (line === 'ALL' ? batches.some((b) => b.unitId === id) : id === line));
}

/** Sum of the lines' counts in each month */
export const monthTotals = (byLine: Record<string, number[]>, lines: ProductionUnitId[], monthCount: number): number[] =>
  Array.from({ length: monthCount }, (_, i) => lines.reduce((n, l) => n + byLine[l][i], 0));

/** Each line's total over the period, most first; lines with none left out */
export function lineIssueTotals(byLine: Record<string, number[]>, lines: ProductionUnitId[]): Array<{ line: ProductionUnitId; value: number }> {
  return lines
    .map((l) => ({ line: l, value: byLine[l].reduce((n, v) => n + v, 0) }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
}

/** Years in which batches were issued, for the year filter (which adds the current year and sorts) */
export function batchIssueYears(batches: BprProduct[]): number[] {
  const ys = new Set<number>();
  for (const b of batches) {
    const d = issueDay(b);
    if (d !== null) ys.add(jalaliOfDay(d).jy);
  }
  return [...ys];
}

/** Controlled copies printed per month: originals and reprints */
export function printsByMonth(issuances: Issuance[], buckets: MonthBucket[]): { originals: number[]; reprints: number[] } {
  const originals = buckets.map(() => 0);
  const reprints = buckets.map(() => 0);
  for (const i of issuances) {
    if (!i.printedAt) continue;
    const at = bucketOf(buckets, isoDay(i.printedAt));
    if (at < 0) continue;
    if (i.kind === 'ORIGINAL') originals[at]++;
    else reprints[at]++;
  }
  return { originals, reprints };
}

/**
 * Of the records returned each month: how many had a deviation or a yield outside the range, and
 * the same as a % of that month's returns
 */
export function returnQualityByMonth(
  batches: BprProduct[],
  buckets: MonthBucket[]
): { returned: number[]; deviations: number[]; yieldOuts: number[]; deviation: (number | null)[]; yieldOut: (number | null)[] } {
  const returned = buckets.map(() => 0);
  const dev = buckets.map(() => 0);
  const out = buckets.map(() => 0);
  for (const b of batches) {
    const i = bucketOf(buckets, shamsiDayNumber(b.returnDateFa));
    if (i < 0) continue;
    returned[i]++;
    if (b.hasDeviation) dev[i]++;
    if (b.yieldStatus === 'BELOW' || b.yieldStatus === 'ABOVE') out[i]++;
  }
  const pct = (n: number, i: number) => (returned[i] ? Math.round((n / returned[i]) * 1000) / 10 : null);
  return { returned, deviations: dev, yieldOuts: out, deviation: dev.map(pct), yieldOut: out.map(pct) };
}

export interface YieldPoint {
  batchId: string;
  batchNo: string;
  day: number;
  yieldPercent: number;
  outOfRange: boolean;
}

/** Final yields of a product's batches over time, with its allowed range when the MBR gives one */
export function yieldTrend(batches: BprProduct[], productId: string): { points: YieldPoint[]; min: number | null; max: number | null } {
  const of = batches.filter((b) => b.productId === productId && typeof b.yieldPercent === 'number');
  const points = of
    .map((b) => ({
      batchId: b.id,
      batchNo: b.batchNo,
      day: shamsiDayNumber(b.returnDateFa) ?? issueDay(b) ?? 0,
      yieldPercent: b.yieldPercent!,
      outOfRange: b.yieldStatus === 'BELOW' || b.yieldStatus === 'ABOVE',
    }))
    .sort((a, b) => a.day - b.day);
  const ref = [...of].reverse().find((b) => b.yieldReference)?.yieldReference;
  return { points, min: ref?.minPercent ?? null, max: ref?.maxPercent ?? null };
}

/** Mean days per production line: issue → return, return → archive, and the QA review */
export function stageDaysByLine(batches: BprProduct[], lines: ProductionUnitId[]) {
  return lines.map((line) => {
    const of = batches.filter((b) => b.unitId === line);
    const toReturn: number[] = [];
    const toArchive: number[] = [];
    const review: number[] = [];
    for (const b of of) {
      const i = issueDay(b);
      const r = shamsiDayNumber(b.returnDateFa);
      const a = shamsiDayNumber(b.archiveDateFa);
      if (i !== null && r !== null && r >= i) toReturn.push(r - i);
      if (r !== null && a !== null && a >= r) toArchive.push(a - r);
      const q = qaReviewDays(b.qaReview);
      if (q !== null) review.push(q);
    }
    return { line, toReturn: round1(average(toReturn)), toArchive: round1(average(toArchive)), qaReview: round1(average(review)) };
  });
}

/** Products with the most batches, and their deviations */
export function topProducts(batches: BprProduct[], n = 10): Array<{ productId: string; name: string; batches: number; deviations: number }> {
  const by = new Map<string, { productId: string; name: string; batches: number; deviations: number }>();
  for (const b of batches) {
    const row = by.get(b.productId) ?? { productId: b.productId, name: b.nameFa, batches: 0, deviations: 0 };
    row.batches++;
    if (b.hasDeviation) row.deviations++;
    by.set(b.productId, row);
  }
  return [...by.values()].sort((a, b) => b.batches - a.batches || b.deviations - a.deviations).slice(0, n);
}

/** Archived records by retention state */
export function retentionCounts(batches: BprProduct[], today: number): Record<Exclude<RetentionState, 'NOT_ARCHIVED'>, BprProduct[]> {
  const out: Record<Exclude<RetentionState, 'NOT_ARCHIVED'>, BprProduct[]> = { RETAINED: [], NO_EXPIRY: [], DUE: [], DESTROYED: [] };
  for (const b of batches) {
    const { state } = retentionOf(b, today);
    if (state !== 'NOT_ARCHIVED') out[state].push(b);
  }
  return out;
}

/** The batch figures of the period (scopeFigures.ts) and the copies printed in it */
export interface PeriodKpis extends BatchFigures {
  reprints: number;
  originals: number;
}

/** Headline figures of a period: batches issued in it, records returned in it, copies printed in it */
export function periodKpis(batches: BprProduct[], issuances: Issuance[], from: number, to: number): PeriodKpis {
  const printed = issuances.filter((i) => i.printedAt && (isoDay(i.printedAt) ?? -1) >= from && (isoDay(i.printedAt) ?? -1) <= to);
  return {
    ...batchFigures(batches, { from, to }),
    reprints: printed.filter((i) => i.kind === 'REPRINT').length,
    originals: printed.filter((i) => i.kind === 'ORIGINAL').length,
  };
}
