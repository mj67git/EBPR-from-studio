/**
 * Filters of a report page kept in its address (#/reports/batches?line=PELL&year=1405), so a link
 * opens the same view, the back button undoes the last filter or step down, and a refresh keeps
 * them. Only small, chosen values go there; free text such as a search does not.
 */
import type { ReportPeriod } from './reportSeries';

export type ReportParams = Record<string, string>;
/** A change to the filters: a value sets a key, null or '' removes it */
export type ReportParamsPatch = Record<string, string | null | undefined>;

export function mergeParams(prev: ReportParams, patch: ReportParamsPatch): ReportParams {
  const next: ReportParams = { ...prev };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === '') delete next[k];
    else next[k] = v;
  }
  return next;
}

const int = (s: string | undefined, lo: number, hi: number) => {
  const n = Number(s);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};
const SHAMSI = /^\d{4}\/\d{1,2}\/\d{1,2}$/;
const KINDS = { year: 'YEAR', quarter: 'QUARTER', month: 'MONTH', range: 'RANGE', last12: 'LAST12' } as const;
const KEYS: Record<ReportPeriod['kind'], string> = { YEAR: 'year', QUARTER: 'quarter', MONTH: 'month', RANGE: 'range', LAST12: 'last12' };

/**
 * The report period the address names. What is missing falls back to `fallback` (this year on the
 * report pages, the last twelve months on the dashboard); a broken value to its kind's default.
 */
export function periodFromParams(
  p: ReportParams,
  today: { jy: number; jm: number; jd: number },
  fallback: ReportPeriod['kind'] = 'YEAR'
): ReportPeriod {
  const kind = KINDS[p.p as keyof typeof KINDS] ?? fallback;
  const jy = int(p.y, 1300, 1500) ?? today.jy;
  switch (kind) {
    case 'LAST12':
      // Always ends with the current month: a link opened later shows that later year
      return { kind, jy: today.jy, jm: today.jm };
    case 'YEAR':
      return { kind, jy };
    case 'QUARTER':
      return { kind, jy, quarter: (int(p.q, 1, 4) ?? Math.max(1, Math.ceil(today.jm / 3))) as 1 | 2 | 3 | 4 };
    case 'MONTH':
      return { kind, jy, jm: int(p.m, 1, 12) ?? today.jm };
    case 'RANGE':
      return {
        kind,
        fromFa: SHAMSI.test(p.from ?? '') ? p.from : `${today.jy}/01/01`,
        toFa: SHAMSI.test(p.to ?? '') ? p.to : `${today.jy}/${today.jm}/${today.jd}`,
      };
  }
}

/**
 * The address keys of a period; keys of the other kinds are cleared. The page's default kind
 * (`fallback`) is not written, so the default view keeps a short address.
 */
export function periodParams(period: ReportPeriod, fallback: ReportPeriod['kind'] = 'YEAR'): ReportParamsPatch {
  const none = { p: null, y: null, q: null, m: null, from: null, to: null };
  const p = period.kind === fallback ? null : KEYS[period.kind];
  switch (period.kind) {
    case 'LAST12':
      return { ...none, p };
    case 'YEAR':
      return { ...none, p, y: String(period.jy) };
    case 'QUARTER':
      return { ...none, p: 'quarter', y: String(period.jy), q: String(period.quarter) };
    case 'MONTH':
      return { ...none, p: 'month', y: String(period.jy), m: String(period.jm) };
    case 'RANGE':
      return { ...none, p: 'range', from: period.fromFa, to: period.toFa };
  }
}
