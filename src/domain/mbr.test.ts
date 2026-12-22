import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { BatchIssueHeader, MasterBatchRecord } from '../types/bpr';
import {
  approveMbr,
  buildMbrPreviewDocument,
  createDraftVersion,
  getEffectiveMbr,
  getPendingMbr,
  issueBatchFromMbr,
  migrateLegacyProducts,
  MbrWorkflowError,
  returnMbrToDraft,
  submitMbrForReview,
  updateDraftMbr,
} from './mbr';

const seedMbrs = (): MasterBatchRecord[] => JSON.parse(JSON.stringify(INITIAL_SEED.mbrs));
const codeineV1 = () => seedMbrs().find((m) => m.code === 'COT-01')!;

const header: BatchIssueHeader = {
  batchNo: 'COT5030899',
  batchSize: '340 kg',
  batchSizeNumeric: 340,
  issueDateFa: '۱۴۰۵/۰۸/۰۲',
  issueDateEn: '24/10/2026',
  shamsiYear: '1405',
  previousProductNameAndBatch: 'کدئین سنتز - COT5030106',
  requesterName: 'requester',
  requesterRole: 'role',
  approverName: 'approver',
  approverRole: 'role',
  requestRemarks: '',
};

/** Creates v2 of codeine, edits its first BOM row, submits and approves it. */
function approvedV2() {
  const productId = codeineV1().productId;
  let mbrs = createDraftVersion(seedMbrs(), productId, 'CC-1405-012: کاهش حلال', 'qa.user');
  const draft = getPendingMbr(mbrs, productId)!;
  const edited = updateDraftMbr(draft, (d) => ({
    ...d,
    bomItems: d.bomItems.map((b, i) => (i === 0 ? { ...b, standardAmount: '999' } : b)),
  }));
  mbrs = mbrs.map((m) => (m.id === edited.id ? edited : m));
  mbrs = submitMbrForReview(mbrs, draft.id, 'qa.user');
  mbrs = approveMbr(mbrs, draft.id, 'qa.manager');
  return { mbrs, productId, v2Id: draft.id };
}

describe('MBR lifecycle', () => {
  it('seeds exactly one effective version per product', () => {
    const mbrs = seedMbrs();
    for (const productId of new Set(mbrs.map((m) => m.productId))) {
      expect(mbrs.filter((m) => m.productId === productId && m.status === 'EFFECTIVE')).toHaveLength(1);
    }
  });

  it('only allows editing drafts', () => {
    expect(() => updateDraftMbr(codeineV1(), (m) => m)).toThrow(MbrWorkflowError);
  });

  it('does not let an edit change identity or workflow fields', () => {
    const productId = codeineV1().productId;
    const mbrs = createDraftVersion(seedMbrs(), productId, 'reason', 'qa');
    const draft = getPendingMbr(mbrs, productId)!;
    const edited = updateDraftMbr(draft, (d) => ({ ...d, status: 'EFFECTIVE', version: 99 }));
    expect(edited.status).toBe('DRAFT');
    expect(edited.version).toBe(2);
  });

  it('requires a change reason and allows only one open version per product', () => {
    const productId = codeineV1().productId;
    expect(() => createDraftVersion(seedMbrs(), productId, '  ', 'qa')).toThrow(MbrWorkflowError);
    const mbrs = createDraftVersion(seedMbrs(), productId, 'reason', 'qa');
    expect(() => createDraftVersion(mbrs, productId, 'again', 'qa')).toThrow(MbrWorkflowError);
  });

  it('approval makes the new version effective and supersedes the old one', () => {
    const { mbrs, productId, v2Id } = approvedV2();
    expect(getEffectiveMbr(mbrs, productId)!.id).toBe(v2Id);
    expect(mbrs.find((m) => m.productId === productId && m.version === 1)!.status).toBe('SUPERSEDED');
    expect(mbrs.find((m) => m.id === v2Id)!.approvedBy).toBe('qa.manager');
  });

  it('enforces the review step', () => {
    const productId = codeineV1().productId;
    let mbrs = createDraftVersion(seedMbrs(), productId, 'reason', 'qa');
    const draft = getPendingMbr(mbrs, productId)!;
    expect(() => approveMbr(mbrs, draft.id, 'qa.manager')).toThrow(MbrWorkflowError);
    mbrs = submitMbrForReview(mbrs, draft.id, 'qa');
    mbrs = returnMbrToDraft(mbrs, draft.id, 'qa.manager', 'fix step 4');
    expect(mbrs.find((m) => m.id === draft.id)!.status).toBe('DRAFT');
    expect(() => approveMbr(mbrs, draft.id, '')).toThrow(MbrWorkflowError);
  });
});

describe('batch issuance', () => {
  it('only issues from an effective version', () => {
    const productId = codeineV1().productId;
    const mbrs = createDraftVersion(seedMbrs(), productId, 'reason', 'qa');
    expect(() => issueBatchFromMbr(getPendingMbr(mbrs, productId)!, header, [])).toThrow(MbrWorkflowError);
  });

  it('rejects duplicate batch numbers (case-insensitive)', () => {
    expect(() =>
      issueBatchFromMbr(codeineV1(), { ...header, batchNo: 'cot5030106' }, INITIAL_SEED.batches)
    ).toThrow(MbrWorkflowError);
  });

  it('keeps numbers ending in 900–999 for blended batches', () => {
    expect(() => issueBatchFromMbr(codeineV1(), { ...header, batchNo: 'COT5090905' }, [])).toThrow(/مخلوطی/);
    expect(issueBatchFromMbr(codeineV1(), { ...header, batchNo: 'COT5090899' }, []).batchNo).toBe('COT5090899');
  });

  it('freezes a copy of the recipe: later MBR versions do not change issued batches', () => {
    const v1 = codeineV1();
    const batch = issueBatchFromMbr(v1, header, INITIAL_SEED.batches);
    expect(batch.mbrId).toBe(v1.id);
    expect(batch.mbrVersion).toBe(1);
    expect(batch.status).toBe('IN_PROGRESS');
    expect(batch.bomItems).toEqual(v1.bomItems);
    expect(batch.bomItems).not.toBe(v1.bomItems);

    const { mbrs, productId } = approvedV2();
    const v2 = getEffectiveMbr(mbrs, productId)!;
    expect(v2.bomItems[0].standardAmount).toBe('999');
    expect(batch.bomItems[0].standardAmount).toBe(v1.bomItems[0].standardAmount);
    expect(issueBatchFromMbr(v2, header, []).bomItems[0].standardAmount).toBe('999');
  });

  it('marks MBR previews as SPECIMEN', () => {
    const preview = buildMbrPreviewDocument(codeineV1());
    expect(preview.isSpecimen).toBe(true);
    expect(preview.batchNo).toBe('SPECIMEN');
  });
});

describe('migrateLegacyProducts', () => {
  it('links every legacy record to an MBR of its product without losing its recipe', () => {
    const legacy = INITIAL_SEED.batches.map(({ productId, mbrId, mbrVersion, ...rest }) => rest);
    const { mbrs, batches } = migrateLegacyProducts(legacy);
    expect(batches.map((b) => b.id)).toEqual(legacy.map((l) => l.id));
    for (const b of batches) {
      const mbr = mbrs.find((m) => m.id === b.mbrId)!;
      expect(mbr.productId).toBe(b.productId);
      expect(mbr.code).toBe(b.code);
    }
    const reprocess = batches.find((b) => b.isReprocessBatch)!;
    const original = legacy.find((l) => l.id === reprocess.id)!;
    expect(reprocess.manufacturingSteps).toEqual(original.manufacturingSteps);
    // The reprocess batch belongs to its parent product, whose MBR is taken from a regular batch
    expect(mbrs.find((m) => m.id === reprocess.mbrId)!.nameFa).not.toContain('ری‌پروسس');
  });
});
