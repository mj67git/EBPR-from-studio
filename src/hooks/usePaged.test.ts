import { describe, expect, it } from 'vitest';
import { pageNumbers } from '../components/ui/Pager';
import { pageSlice } from './usePaged';

describe('pageSlice', () => {
  const items = Array.from({ length: 53 }, (_, i) => i + 1);

  it('cuts a list into pages and clamps the page number', () => {
    expect(pageSlice(items, 1, 25)).toMatchObject({ page: 1, pageCount: 3, start: 0, total: 53 });
    expect(pageSlice(items, 3, 25).items).toEqual([51, 52, 53]);
    expect(pageSlice(items, 9, 25).page).toBe(3);
    expect(pageSlice(items, 0, 25).page).toBe(1);
    expect(pageSlice([], 2, 25)).toMatchObject({ page: 1, pageCount: 1, items: [] });
  });
});

describe('pageNumbers', () => {
  it('offers the first, last and neighbouring pages with gaps between', () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(6, 12)).toEqual([1, 'gap', 5, 6, 7, 'gap', 12]);
    expect(pageNumbers(12, 12)).toEqual([1, 'gap', 11, 12]);
  });
});
