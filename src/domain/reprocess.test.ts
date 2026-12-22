import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { issueBatchFromMbr } from './mbr';
import { approveReprocessBatch, createOutsideReprocessBatch, createReprocessBatch, mayReprocess, nextReprocessBatchNo, withoutReprocessChild } from './reprocess';

const cot = INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01' && m.status === 'EFFECTIVE')!;
// A batch back from production: only such a batch, or one with a deviation, is reprocessed
const parent: BprProduct = {
  ...INITIAL_SEED.batches.find((b) => b.productId === cot.productId && !b.isReprocessBatch)!,
  status: 'COMPLETED_RETURNED',
  returnDateFa: '۱۴۰۵/۰۸/۰۱',
};
const method: MasterBatchRecord = {
  ...cot,
  id: 'mbr-rp',
  productId: 'product-rp',
  code: 'COT-RP01',
  nameFa: 'ری پروسه کدئین',
  reprocessOfProductId: cot.productId,
  defaultBatchSizeNumeric: 100,
};
const header = {
  batchSize: '50 kg',
  batchSizeNumeric: 50,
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
const officer = { name: 'کارشناس', userId: 'u-officer' };
const manager = { name: 'مدیر QA', userId: 'u-manager' };

describe('reprocess batches', () => {
  it('numbers reprocess batches on the original batch', () => {
    expect(nextReprocessBatchNo('MOE5040702', [])).toBe('MOE5040702.1');
    expect(nextReprocessBatchNo('MOE5040702', [{ batchNo: 'MOE5040702.1' }, { batchNo: 'moe5040702.3' }, { batchNo: 'MOE50407021' }])).toBe(
      'MOE5040702.4'
    );
  });

  it('issues a pending batch from the reprocess method, listed under the parent product', () => {
    const { child, parent: updated } = createReprocessBatch({ parent, method, header, reason: 'OOS ناخالصی', existingBatches: INITIAL_SEED.batches, requestedBy: officer });
    expect(child).toMatchObject({
      batchNo: `${parent.batchNo}.1`,
      productId: parent.productId,
      mbrId: 'mbr-rp',
      code: 'COT-RP01',
      nameFa: 'ری پروسه کدئین',
      isReprocessBatch: true,
      parentBatchNo: parent.batchNo,
      reprocessRootBatchNo: parent.batchNo,
      scaleFactor: 0.5,
      reprocessApproval: { status: 'PENDING', requestedByUserId: 'u-officer' },
    });
    expect(updated).toMatchObject({ isReprocessed: true, reprocessChildrenBatchNos: [`${parent.batchNo}.1`] });

    // Reprocessing the reprocess batch continues on the original number
    const approved = { ...approveReprocessBatch(child, manager), status: 'COMPLETED_RETURNED' as const, returnDateFa: '۱۴۰۵/۰۸/۲۰' };
    const second = createReprocessBatch({ parent: approved, method, header, reason: 'دوباره', existingBatches: [...INITIAL_SEED.batches, child], requestedBy: officer });
    expect(second.child.batchNo).toBe(`${parent.batchNo}.2`);
    expect(second.child.parentBatchNo).toBe(`${parent.batchNo}.1`);
  });

  it('reprocesses only a batch back from production or with a deviation', () => {
    const inProduction: BprProduct = { ...parent, status: 'IN_PROGRESS', returnDateFa: undefined, archiveDateFa: undefined, hasDeviation: false };
    expect(mayReprocess(inProduction)).toBe(false);
    expect(mayReprocess({ ...inProduction, returnDateFa: '۱۴۰۵/۰۲/۰۴', status: 'COMPLETED_RETURNED' })).toBe(true);
    expect(mayReprocess({ ...inProduction, status: 'ARCHIVED' })).toBe(true);
    expect(mayReprocess({ ...inProduction, hasDeviation: true })).toBe(true);
    expect(() => createReprocessBatch({ parent: inProduction, method, header, reason: 'x', existingBatches: [], requestedBy: officer })).toThrow(/برگشت/);
  });

  it('needs a reason, a method of the same product and an approved parent', () => {
    const base = { parent, method, header, reason: 'x', existingBatches: [] as BprProduct[], requestedBy: officer };
    expect(() => createReprocessBatch({ ...base, reason: ' ' })).toThrow(/علت/);
    expect(() => createReprocessBatch({ ...base, method: { ...method, reprocessOfProductId: 'other' } })).toThrow(/روش ری‌پروسس/);
    const pending = createReprocessBatch(base).child;
    expect(() => createReprocessBatch({ ...base, parent: pending })).toThrow(/تأیید نشده/);
  });

  it('is approved by someone other than the requester, and cannot be issued as a normal batch', () => {
    const { child } = createReprocessBatch({ parent, method, header, reason: 'x', existingBatches: [], requestedBy: officer });
    expect(() => approveReprocessBatch(child, officer)).toThrow(/تفکیک وظایف/);
    const approved = approveReprocessBatch(child, manager, '2026-10-27T10:00:00Z');
    expect(approved.reprocessApproval).toMatchObject({ status: 'APPROVED', approvedBy: 'مدیر QA', approvedAtIso: '2026-10-27T10:00:00Z' });
    expect(() => approveReprocessBatch(approved, manager)).toThrow(/منتظر تأیید نیست/);
    expect(() => issueBatchFromMbr(method, { ...header, batchNo: 'X1' }, [])).toThrow(/بچ مادر/);
  });

  it('reprocesses a batch issued before the software by its typed number', () => {
    const base = { parentBatchNo: ' cot4010101 ', method, header, reason: 'OOS', existingBatches: INITIAL_SEED.batches, requestedBy: officer };
    const child = createOutsideReprocessBatch(base);
    expect(child).toMatchObject({
      batchNo: 'COT4010101.1',
      productId: cot.productId,
      unitId: cot.unitId,
      parentBatchNo: 'COT4010101',
      reprocessRootBatchNo: 'COT4010101',
      parentOutsideSystem: true,
      reprocessApproval: { status: 'PENDING' },
    });
    expect(createOutsideReprocessBatch({ ...base, existingBatches: [...INITIAL_SEED.batches, child] }).batchNo).toBe('COT4010101.2');
    expect(() => createOutsideReprocessBatch({ ...base, parentBatchNo: parent.batchNo })).toThrow(/انتخاب کنید/);
    expect(() => createOutsideReprocessBatch({ ...base, reason: '' })).toThrow(/علت/);
  });

  it('frees the parent when its only pending reprocess is rejected', () => {
    const { child, parent: updated } = createReprocessBatch({ parent, method, header, reason: 'x', existingBatches: [], requestedBy: officer });
    expect(withoutReprocessChild(updated, child.batchNo)).toMatchObject({ isReprocessed: false, reprocessChildrenBatchNos: [] });
  });
});

describe('reprocess decided by the QA review', () => {
  it('links the requested reprocess batch to the decision, and unlinks it when the request is rejected', () => {
    const decided: BprProduct = {
      ...parent,
      qaReview: { status: 'REPROCESS', reasons: ['DEVIATION'], requestedAtIso: '2026-10-28T08:00:00.000Z', decidedBy: 'مدیر QA', note: 'ری‌پروسس' },
    };
    const { child, parent: updated } = createReprocessBatch({ parent: decided, method, header, reason: 'تصمیم QA', existingBatches: INITIAL_SEED.batches, requestedBy: officer });
    expect(updated.qaReview?.reprocessBatchNo).toBe(child.batchNo);
    expect(withoutReprocessChild(updated, child.batchNo).qaReview).toEqual(decided.qaReview);
    // A reprocess requested without a QA decision leaves the review alone
    expect(createReprocessBatch({ parent, method, header, reason: 'x', existingBatches: INITIAL_SEED.batches, requestedBy: officer }).parent.qaReview).toBeUndefined();
  });
});
