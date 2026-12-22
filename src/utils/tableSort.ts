/**
 * Sorting a table by one of its columns the way people read the values: a Shamsi date by date, a
 * number by value (Persian or Latin digits, a thousands separator, a percent or a short unit), and
 * text in Persian alphabetical order with numbers inside it taken as numbers (COT5030906 before
 * COT5030910). An empty cell («—») goes last in either direction. The sort of a screen lives in
 * its address as `sort=key` (ascending) or `sort=-key` (descending).
 */

export type SortDir = 'asc' | 'desc';
export interface SortState {
  key: string;
  dir: SortDir;
}

/** Persian and Arabic-Indic digits as Latin ones */
export const latinDigits = (s: string) =>
  s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

const EMPTY = /^[\s—–\-–]*$/;
/** 1405/08/06, optionally followed by a time */
const DATE = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:[\s،,]+(\d{1,2}):(\d{2}))?$/;
/** 96, 12.7, -3, 1,250, with an optional % or a short unit word after it (340 kg, 54 روز) */
const NUMBER = /^([-+]?\d+(?:\.\d+)?)\s*(?:%|[^\d\s]{1,5})?$/;

type Key = { kind: 'empty' } | { kind: 'number'; n: number } | { kind: 'text'; s: string };

const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });

/** How a cell value compares: as a number (dates become yyyymmddhhmm), as text, or empty */
export function sortKey(value: unknown): Key {
  if (value === null || value === undefined) return { kind: 'empty' };
  if (typeof value === 'number') return Number.isFinite(value) ? { kind: 'number', n: value } : { kind: 'empty' };
  const text = latinDigits(String(value)).trim();
  if (EMPTY.test(text)) return { kind: 'empty' };
  const d = DATE.exec(text);
  if (d) {
    const [, y, m, day, h = '0', min = '0'] = d;
    return { kind: 'number', n: ((Number(y) * 100 + Number(m)) * 100 + Number(day)) * 10000 + Number(h) * 100 + Number(min) };
  }
  const plain = text.replace(/[٬,](?=\d{3}\b)/g, '').replace(/٫/g, '.').replace(/٪/g, '%');
  const n = NUMBER.exec(plain);
  if (n) return { kind: 'number', n: Number(n[1]) };
  return { kind: 'text', s: text };
}

/** Ascending order of two cell values; an empty value comes after any other */
export function compareValues(a: unknown, b: unknown): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  if (ka.kind === 'empty' || kb.kind === 'empty') return ka.kind === kb.kind ? 0 : ka.kind === 'empty' ? 1 : -1;
  if (ka.kind === 'number' && kb.kind === 'number') return ka.n - kb.n;
  return collator.compare(latinDigits(String(a)).trim(), latinDigits(String(b)).trim());
}

/**
 * The rows in the order of one column. Stable: equal values keep their original order; empty
 * values stay at the end also when descending.
 */
export function sortRows<T>(rows: readonly T[], value: (row: T) => unknown, dir: SortDir): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row), empty: sortKey(value(row)).kind === 'empty' }))
    .sort((a, b) => {
      if (a.empty !== b.empty) return a.empty ? 1 : -1;
      return sign * compareValues(a.v, b.v) || a.i - b.i;
    })
    .map((x) => x.row);
}

/** The sort an address names (`key` or `-key`); null for none */
export function parseSort(param: string | undefined, keys?: readonly string[]): SortState | null {
  if (!param) return null;
  const desc = param.startsWith('-');
  const key = desc ? param.slice(1) : param;
  if (!key || (keys && !keys.includes(key))) return null;
  return { key, dir: desc ? 'desc' : 'asc' };
}

/** A click on a column title: ascending, then descending, then back to the default order */
export function nextSortParam(current: SortState | null, key: string): string | null {
  if (!current || current.key !== key) return key;
  return current.dir === 'asc' ? `-${key}` : null;
}
