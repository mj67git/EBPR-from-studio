import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct, YieldReference } from '../types/bpr';
import { applyReturnCheck } from './batchReturn';
import { issueBatchFromMbr } from './mbr';
import { validateRecipe } from './recipe';
import { describeYieldRange, referenceForBatch, suggestYieldStatus, yieldReferenceProblems } from './yield';

const ref = (patch: Partial<YieldReference> = {}): YieldReference => ({ standardQuantity: 100, unit: 'kg', minPercent: 95, maxPercent: 102, ...patch });

describe('yield reference', () => {
  it('suggests in range, below or above, and nothing without a range or a yield', () => {
    expect(suggestYieldStatus(98, ref())).toBe('IN_RANGE');
    expect(suggestYieldStatus(95, ref())).toBe('IN_RANGE');
    expect(suggestYieldStatus(94.9, ref())).toBe('BELOW');
    expect(suggestYieldStatus(102.1, ref())).toBe('ABOVE');
    expect(suggestYieldStatus(80, ref({ minPercent: null }))).toBe('IN_RANGE');
    expect(suggestYieldStatus(98, ref({ minPercent: null, maxPercent: null }))).toBeNull();
    expect(suggestYieldStatus(null, ref())).toBeNull();
    expect(suggestYieldStatus(98, undefined)).toBeNull();
  });

  it('describes the range and checks the values entered in the MBR', () => {
    expect(describeYieldRange(ref())).toBe('95–102%');
    expect(describeYieldRange(ref({ maxPercent: null }))).toBe('حداقل 95%');
    expect(describeYieldRange(undefined)).toBeNull();
    expect(yieldReferenceProblems(ref())).toEqual([]);
    expect(yieldReferenceProblems(ref({ minPercent: 103 }))).toEqual(['حداقل راندمان از حداکثر آن بیشتر است.']);
    expect(yieldReferenceProblems(ref({ standardQuantity: 0 }))).toHaveLength(1);
    const effective = INITIAL_SEED.mbrs.find((m) => m.status === 'EFFECTIVE')!;
    expect(validateRecipe({ ...effective, yieldReference: ref({ minPercent: 103 }) })).toContain('حداقل راندمان از حداکثر آن بیشتر است.');
  });

  it('scales the expected quantity to the batch size when a batch is issued, and for older batches', () => {
    const mbr = { ...INITIAL_SEED.mbrs.find((m) => m.status === 'EFFECTIVE')!, yieldReference: ref() };
    const batch = issueBatchFromMbr(mbr, { ...emptyHeader, batchNo: 'TST1', batchSizeNumeric: mbr.defaultBatchSizeNumeric * 2 }, []);
    expect(batch.yieldReference).toEqual(ref({ standardQuantity: 200 }));
    const older = { ...batch, yieldReference: undefined, batchSizeNumeric: mbr.defaultBatchSizeNumeric / 2 };
    expect(referenceForBatch(older, mbr)).toEqual(ref({ standardQuantity: 50 }));
    expect(referenceForBatch(older, { ...mbr, yieldReference: undefined })).toBeUndefined();
  });
});

const emptyHeader = {
  batchNo: '',
  batchSize: '',
  batchSizeNumeric: 0,
  issueDateFa: '۱۴۰۵/۰۸/۰۵',
  issueDateEn: '27/10/2026',
  shamsiYear: '1405',
  previousProductNameAndBatch: '',
  requesterName: '',
  requesterRole: '',
  approverName: '',
  approverRole: '',
  requestRemarks: '',
};

describe('applyReturnCheck', () => {
  const inProduction = { ...INITIAL_SEED.batches.find((b) => b.status === 'IN_PROGRESS')! } as BprProduct;
  const by = { name: 'رئیس رگولاتوری', atIso: '2026-10-28T08:00:00.000Z' };
  const input = { returnDateFa: '۱۴۰۵/۰۸/۰۶', visuallyChecked: true, deviation: null, yieldPercent: 97.456, yieldStatus: 'IN_RANGE' as const };

  it('returns the batch with the date, yield and who checked it', () => {
    const next = applyReturnCheck(inProduction, input, by);
    expect(next).toMatchObject({
      status: 'COMPLETED_RETURNED',
      returnDateFa: '۱۴۰۵/۰۸/۰۶',
      hasDeviation: false,
      yieldPercent: 97.46,
      yieldStatus: 'IN_RANGE',
      returnCheck: { returnDateFa: '۱۴۰۵/۰۸/۰۶', byName: 'رئیس رگولاتوری' },
    });
  });

  it('records a deviation with its form number and reason', () => {
    const next = applyReturnCheck(inProduction, { ...input, deviation: { formNo: ' DEV-1405-012 ', reason: ' دمای خشک‌کن ' }, yieldStatus: 'BELOW' }, by);
    expect(next).toMatchObject({ hasDeviation: true, deviationFormNo: 'DEV-1405-012', deviationDescription: 'دمای خشک‌کن', yieldStatus: 'BELOW' });
  });

  it('refuses a missing check, date, yield, status or deviation detail, and a second return', () => {
    const bad = (patch: Record<string, unknown>) => () => applyReturnCheck(inProduction, { ...input, ...patch } as typeof input, by);
    expect(bad({ visuallyChecked: false })).toThrow('تطبیق چشمی');
    expect(bad({ returnDateFa: 'دیروز' })).toThrow('تاریخ');
    expect(bad({ yieldPercent: Number.NaN })).toThrow('راندمان');
    expect(bad({ yieldStatus: 'GOOD' })).toThrow('وضعیت راندمان');
    expect(bad({ deviation: { formNo: '', reason: 'x' } })).toThrow('شمارهٔ فرم');
    expect(bad({ deviation: { formNo: 'D-1', reason: ' ' } })).toThrow('دلیل');
    expect(() => applyReturnCheck(applyReturnCheck(inProduction, input, by), input, by)).toThrow('قبلاً ثبت');
  });
});
