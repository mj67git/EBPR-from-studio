import { describe, expect, it } from 'vitest';
import { matchesSearch, normalizeSearch, searchTerms } from './search';

describe('normalizeSearch', () => {
  it('folds digits, Arabic letters, case and the zero-width non-joiner', () => {
    expect(normalizeSearch('ABC-۱۴۰۵')).toBe('abc-1405');
    expect(normalizeSearch('٣٤')).toBe('34');
    expect(normalizeSearch('كپسول علي')).toBe('کپسول علی');
    expect(normalizeSearch('شکایت‌ها')).toBe('شکایت ها');
    expect(normalizeSearch('  دو   فاصله ')).toBe('دو فاصله');
  });

  it('treats missing values as empty', () => {
    expect(normalizeSearch(undefined)).toBe('');
    expect(normalizeSearch(null)).toBe('');
    expect(normalizeSearch(12)).toBe('12');
  });
});

describe('matchesSearch', () => {
  const record = ['TB1405-02', 'قرص نمونه', 'خط ۲'];

  it('matches every record for an empty query', () => {
    expect(matchesSearch('', record)).toBe(true);
    expect(matchesSearch('   ', record)).toBe(true);
  });

  it('finds a record whatever digits or letter forms the query uses', () => {
    expect(matchesSearch('tb۱۴۰۵', record)).toBe(true);
    expect(matchesSearch('خط 2', record)).toBe(true);
    expect(matchesSearch('نمونه', ['نمونه'])).toBe(true);
    expect(matchesSearch('ي', ['ی'])).toBe(true);
  });

  it('requires every word, in any order, across the values', () => {
    expect(matchesSearch('نمونه 1405', record)).toBe(true);
    expect(matchesSearch('نمونه 1399', record)).toBe(false);
  });

  it('accepts terms already split', () => {
    expect(matchesSearch(searchTerms('قرص'), record)).toBe(true);
    expect(matchesSearch([], record)).toBe(true);
  });
});
