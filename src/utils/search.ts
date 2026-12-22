import { toEnglishDigits } from './shamsiDate';

/**
 * Folds text for searching: lower case, Persian and Arabic digits to Latin, Arabic «ي ك ة» to
 * their Persian forms, diacritics and tatweel dropped, and the zero-width non-joiner treated as
 * a space, so «۱۴۰۵», «1405», «كپسول» and «کپسول» each find the other.
 */
export function normalizeSearch(text: unknown): string {
  if (text === undefined || text === null) return '';
  return toEnglishDigits(String(text))
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[ً-ْـ]/g, '')
    .replace(/[‌‏‎]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words of a query, folded; an empty query has none */
export const searchTerms = (query: string): string[] => normalizeSearch(query).split(' ').filter(Boolean);

/**
 * Whether a record matches a query: every word of the query appears in one of the record's
 * values, in any order («کپسول ۱۴۰۵» finds a capsule batch of 1405). An empty query matches all.
 */
export function matchesSearch(query: string | string[], values: unknown[]): boolean {
  const terms = typeof query === 'string' ? searchTerms(query) : query;
  if (terms.length === 0) return true;
  const haystack = values.map(normalizeSearch).filter(Boolean);
  return terms.every((t) => haystack.some((v) => v.includes(t)));
}
