import { describe, expect, it } from 'vitest';
import { compareValues, latinDigits, nextSortParam, parseSort, sortKey, sortRows } from './tableSort';

describe('sortKey', () => {
  it('reads Shamsi dates in either digit set as dates', () => {
    expect(sortKey('۱۴۰۵/۰۸/۰۶')).toEqual(sortKey('1405/08/06'));
    expect(compareValues('۱۴۰۵/۰۸/۰۶', '۱۴۰۴/۱۲/۲۹')).toBeGreaterThan(0);
    expect(compareValues('1405/8/6', '1405/08/10')).toBeLessThan(0);
    expect(compareValues('۱۴۰۵/۰۸/۰۶ ۰۹:۳۰', '۱۴۰۵/۰۸/۰۶ ۱۴:۰۵')).toBeLessThan(0);
  });

  it('reads numbers with Persian digits, separators, percent and short units by value', () => {
    expect(compareValues('۹', '۱۲')).toBeLessThan(0);
    expect(compareValues('۱۲٫۷', '۱۲٫۱۰')).toBeGreaterThan(0);
    expect(compareValues('96%', '۱۰۰٪')).toBeLessThan(0);
    expect(compareValues('1,250', '980')).toBeGreaterThan(0);
    expect(compareValues('۳۴۰ kg', '۹۰ kg')).toBeGreaterThan(0);
    expect(compareValues('۵۴ روز', '۷ روز')).toBeGreaterThan(0);
  });

  it('orders text alphabetically with numbers inside it taken as numbers', () => {
    expect(compareValues('COT5030906', 'COT5030910')).toBeLessThan(0);
    expect(compareValues('COT5030906.2', 'COT5030906.10')).toBeLessThan(0);
    expect(compareValues('آسیکلوویر', 'ریسپریدون')).toBeLessThan(0);
    expect(compareValues('پاراستامول', 'تبائین')).toBeLessThan(0);
  });

  it('treats a dash or nothing as empty', () => {
    for (const v of ['—', '-', '', '  ', null, undefined]) expect(sortKey(v).kind).toBe('empty');
    expect(latinDigits('۱۴۰۵')).toBe('1405');
  });
});

describe('sortRows', () => {
  const rows = [{ d: '۱۴۰۵/۰۲/۱۰' }, { d: '—' }, { d: '۱۴۰۴/۱۱/۰۱' }, { d: '۱۴۰۵/۰۸/۰۶' }];
  it('sorts both ways and keeps empty cells last', () => {
    expect(sortRows(rows, (r) => r.d, 'asc').map((r) => r.d)).toEqual(['۱۴۰۴/۱۱/۰۱', '۱۴۰۵/۰۲/۱۰', '۱۴۰۵/۰۸/۰۶', '—']);
    expect(sortRows(rows, (r) => r.d, 'desc').map((r) => r.d)).toEqual(['۱۴۰۵/۰۸/۰۶', '۱۴۰۵/۰۲/۱۰', '۱۴۰۴/۱۱/۰۱', '—']);
  });
  it('keeps the original order of equal values', () => {
    const same = [{ k: 'a', v: 1 }, { k: 'b', v: 1 }, { k: 'c', v: 0 }];
    expect(sortRows(same, (r) => r.v, 'asc').map((r) => r.k)).toEqual(['c', 'a', 'b']);
    expect(sortRows(same, (r) => r.v, 'desc').map((r) => r.k)).toEqual(['a', 'b', 'c']);
  });
});

describe('sort in the address', () => {
  it('reads key and -key, and ignores unknown keys', () => {
    expect(parseSort('date')).toEqual({ key: 'date', dir: 'asc' });
    expect(parseSort('-date')).toEqual({ key: 'date', dir: 'desc' });
    expect(parseSort('-x', ['date'])).toBeNull();
    expect(parseSort(undefined)).toBeNull();
  });
  it('cycles ascending, descending, default', () => {
    expect(nextSortParam(null, 'date')).toBe('date');
    expect(nextSortParam({ key: 'date', dir: 'asc' }, 'date')).toBe('-date');
    expect(nextSortParam({ key: 'date', dir: 'desc' }, 'date')).toBeNull();
    expect(nextSortParam({ key: 'date', dir: 'desc' }, 'no')).toBe('no');
  });
});
