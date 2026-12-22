import { describe, expect, it } from 'vitest';
import type { BprProduct } from '../types/bpr';
import { durationStages, stageDurationReport } from './stageDuration';

const sample = (fields: Partial<BprProduct>) => ({ status: 'IN_PROGRESS', ...fields } as BprProduct);
describe('stage durations', () => {
  it('includes same-day and cross-month intervals and excludes missing or invalid dates from the median', () => {
    const report = stageDurationReport([
      sample({ issueDateFa: '۱۴۰۵/۰۷/۳۰', returnDateFa: '۱۴۰۵/۰۸/۰۳' }),
      sample({ issueDateFa: '1405/08/01', returnDateFa: '1405/08/01' }),
      sample({ issueDateFa: '1405/08/01' }),
      sample({ returnDateFa: '1405/08/01' }),
      sample({ issueDateFa: '1405/08/31', returnDateFa: '1405/09/01' }),
      sample({ issueDateFa: '1405/08/14', returnDateFa: '1405/08/13' }),
    ], durationStages[0]);
    expect(report.median).toBe(1.5);
    expect(report.counts).toEqual({ measured: 2, invalid: 2, missing: 1, open: 1, unstarted: 0 });
  });
  it('distinguishes awaiting return, awaiting archive and archived records with a missing date', () => {
    const report = stageDurationReport([sample({}), sample({ status: 'COMPLETED_RETURNED', returnDateFa: '۱۴۰۵/۰۸/۰۱' }),
      sample({ status: 'ARCHIVED', returnDateFa: '۱۴۰۵/۰۸/۰۱' })], durationStages[1]);
    expect(report.median).toBeNull();
    expect(report.rows.map(r => r.outcome)).toEqual(['unstarted', 'open', 'missing']);
  });
});
