import { describe, expect, it } from 'vitest';
import { niceCountScale } from './Charts';

describe('niceCountScale', () => {
  it('gives whole-number ticks for counts', () => {
    expect(niceCountScale(1)).toEqual({ max: 1, step: 1 });
    expect(niceCountScale(3)).toEqual({ max: 3, step: 1 });
    expect(niceCountScale(4)).toEqual({ max: 4, step: 1 });
    expect(niceCountScale(0)).toEqual({ max: 1, step: 1 });
  });

  it('keeps at most four ticks above zero, on 1, 2, 5 or 10 times a power of ten', () => {
    expect(niceCountScale(10)).toEqual({ max: 10, step: 5 });
    expect(niceCountScale(17)).toEqual({ max: 20, step: 5 });
    expect(niceCountScale(90)).toEqual({ max: 100, step: 50 });
    for (const peak of [1, 2, 5, 7, 11, 19, 38, 120, 777]) {
      const { max, step } = niceCountScale(peak);
      expect(Number.isInteger(step)).toBe(true);
      expect(max).toBeGreaterThanOrEqual(peak);
      expect(max / step).toBeLessThanOrEqual(4);
    }
  });
});
