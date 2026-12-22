import { describe, expect, it } from 'vitest';
import { mergeParams, periodFromParams, periodParams } from './reportParams';
import type { ReportPeriod } from './reportSeries';

const today = { jy: 1405, jm: 8, jd: 8 };

describe('report filters in the address', () => {
  it('sets and clears keys', () => {
    expect(mergeParams({ line: 'PELL', year: '1405' }, { line: null, product: 'X', year: '' })).toEqual({ product: 'X' });
  });

  it('writes and reads back every kind of period', () => {
    const periods: ReportPeriod[] = [
      { kind: 'YEAR', jy: 1404 },
      { kind: 'QUARTER', jy: 1405, quarter: 2 },
      { kind: 'MONTH', jy: 1405, jm: 11 },
      { kind: 'RANGE', fromFa: '1405/02/01', toFa: '1405/05/31' },
    ];
    for (const p of periods) expect(periodFromParams(mergeParams({ line: 'PELL' }, periodParams(p)), today)).toEqual(p);
  });

  it('falls back to this year for a missing or broken address', () => {
    expect(periodFromParams({}, today)).toEqual({ kind: 'YEAR', jy: 1405 });
    expect(periodFromParams({ p: 'decade', y: 'abc' }, today)).toEqual({ kind: 'YEAR', jy: 1405 });
    expect(periodFromParams({ p: 'quarter', q: '9' }, today)).toEqual({ kind: 'QUARTER', jy: 1405, quarter: 3 });
    expect(periodFromParams({ p: 'range', from: 'x' }, today)).toEqual({ kind: 'RANGE', fromFa: '1405/01/01', toFa: '1405/8/8' });
  });
});
