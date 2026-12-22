import { describe, expect, it } from 'vitest';
import { foldParts } from './chartParts';

const parts = (...values: number[]) => values.map((value, i) => ({ key: `k${i}`, label: `خط ${i}`, value }));

describe('foldParts', () => {
  it('keeps the `max` largest parts, largest first, and adds the rest up as «سایر»', () => {
    expect(foldParts(parts(3, 10, 1, 7, 2, 5), 4)).toEqual([
      { key: 'k1', label: 'خط 1', value: 10 },
      { key: 'k3', label: 'خط 3', value: 7 },
      { key: 'k5', label: 'خط 5', value: 5 },
      { key: 'k0', label: 'خط 0', value: 3 },
      { key: 'OTHER', label: 'سایر', value: 3, otherKeys: ['k4', 'k2'] },
    ]);
  });

  it('folds nothing when the parts fit, and leaves out empty parts', () => {
    expect(foldParts(parts(2, 0, 9), 4).map((p) => p.key)).toEqual(['k2', 'k0']);
    // One part over the limit is shown itself rather than as «سایر» of one
    expect(foldParts(parts(5, 4, 3, 2, 1), 4).map((p) => p.key)).toEqual(['k0', 'k1', 'k2', 'k3', 'k4']);
  });
});
