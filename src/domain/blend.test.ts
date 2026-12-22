import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { MasterBatchRecord } from '../types/bpr';
import { createBlendBatch, isBlendBatchNo } from './blend';
import { issueBatchFromMbr } from './mbr';
import { validateRecipe } from './recipe';

const cot = INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01' && m.status === 'EFFECTIVE')!;
const parent = INITIAL_SEED.batches.find((b) => b.productId === cot.productId && !b.isReprocessBatch)!;
const method: MasterBatchRecord = {
  ...cot,
  id: 'mbr-mx',
  productId: 'product-mx',
  code: 'COT-MX01',
  nameFa: 'کدئین سنتز مخلوطی',
  blendOfProductId: cot.productId,
  bomItems: [],
};
const header = (batchNo: string, size = 73.18) => ({
  batchNo,
  batchSize: '',
  batchSizeNumeric: size,
  issueDateFa: '۱۴۰۵/۰۸/۰۵',
  issueDateEn: '27/10/2026',
  shamsiYear: '1405',
  previousProductNameAndBatch: '',
  requesterName: '',
  requesterRole: '',
  approverName: '',
  approverRole: '',
  requestRemarks: '',
});

describe('blended batches', () => {
  it('takes the typed number when its last three digits start with 9', () => {
    expect(isBlendBatchNo('STP5070904')).toBe(true);
    expect(isBlendBatchNo('STP5070104')).toBe(false);
    const batch = createBlendBatch({ parent, method, header: header('cot5030901'), sourceBatchNos: ['COT5030105'], existingBatches: INITIAL_SEED.batches });
    expect(batch).toMatchObject({
      batchNo: 'COT5030901',
      productId: parent.productId,
      mbrId: 'mbr-mx',
      isBlendBatch: true,
      bomItems: [],
      blendSourceBatchNos: [parent.batchNo, 'COT5030105'],
    });
    expect(batch.reprocessApproval).toBeUndefined();
  });

  it('refuses a wrong number, a missing size, a duplicate and another product’s method', () => {
    const base = { parent, method, existingBatches: INITIAL_SEED.batches };
    expect(() => createBlendBatch({ ...base, header: header('COT5030105') })).toThrow(/۹/);
    expect(() => createBlendBatch({ ...base, header: header('COT5030901', 0) })).toThrow(/سایز/);
    expect(() => createBlendBatch({ ...base, existingBatches: [{ ...parent, batchNo: 'COT5030901' }], header: header('COT5030901') })).toThrow(/قبلاً/);
    expect(() => createBlendBatch({ ...base, method: { ...method, blendOfProductId: 'x' }, header: header('COT5030901') })).toThrow(/روش مخلوطی/);
  });

  it('is not issued as a regular batch, and its method may keep a blank batch sheet', () => {
    expect(() => issueBatchFromMbr(method, header('COT5030901'), [])).toThrow(/مخلوطی/);
    expect(validateRecipe(method)).not.toContain('فرمول ساخت (BOM) هیچ ردیفی ندارد.');
    expect(validateRecipe({ ...method, blendOfProductId: undefined })).toContain('فرمول ساخت (BOM) هیچ ردیفی ندارد.');
  });
});
