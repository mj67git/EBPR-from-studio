/**
 * Blended batches (بچ مخلوطی): several batches of a product blended into one. A blending method
 * is an MBR of its own (own code, blending steps, blank batch sheet) linked to the product. The
 * blended batch number is typed by QA (its last three digits start with 9, e.g. STP5070904), the
 * batch size is the total weight on the production form, and the batch sheet stays blank to be
 * filled by hand. It prints right after issuing, like a regular batch.
 */
import type { BatchIssueHeader, BprProduct, MasterBatchRecord } from '../types/bpr';
import { issueBatchFromMbr, MbrWorkflowError } from './mbr';

/** Blank batch-sheet rows printed for a blended batch (as on the paper form) */
export const BLEND_BLANK_BOM_ROWS = 13;

/** Effective blending methods of a product */
export const blendMethodsFor = (mbrs: MasterBatchRecord[], productId: string) =>
  mbrs.filter((m) => m.blendOfProductId === productId && m.status === 'EFFECTIVE');

/** Blended batch numbers end in three digits starting with 9 (…904) */
export const isBlendBatchNo = (batchNo: string) => /9\d\d$/.test(batchNo.trim());

/** A blended batch of the method's product (started from `parent`, one of its batches, or from the method) */
export function createBlendBatch(input: {
  parent?: BprProduct;
  method: MasterBatchRecord;
  header: BatchIssueHeader;
  /** Batches recorded as blended (traceability); the parent is always one of them */
  sourceBatchNos?: string[];
  existingBatches: BprProduct[];
}): BprProduct {
  const { parent, method, header } = input;
  if (!method.blendOfProductId || (parent && method.blendOfProductId !== parent.productId)) {
    throw new MbrWorkflowError(`روش ${method.code} روش مخلوطی محصول این بچ نیست.`);
  }
  const batchNo = header.batchNo.trim().toUpperCase();
  if (!isBlendBatchNo(batchNo)) {
    throw new MbrWorkflowError('شماره بچ مخلوطی باید به سه رقمی ختم شود که با ۹ شروع می‌شود (مثلاً STP5070904).');
  }
  if (!(header.batchSizeNumeric > 0)) {
    throw new MbrWorkflowError('سایز بچ مخلوطی (وزن کل بچ‌های مخلوط‌شده) را وارد کنید.');
  }
  const issued = issueBatchFromMbr(method, { ...header, batchNo }, input.existingBatches, true);
  const sources = Array.from(new Set([...(parent ? [parent.batchNo] : []), ...(input.sourceBatchNos ?? [])].map((n) => n.trim()).filter(Boolean)));
  return {
    ...issued,
    // Listed with the batches of the product it blends
    productId: method.blendOfProductId,
    unitId: parent?.unitId ?? method.unitId,
    isBlendBatch: true,
    blendSourceBatchNos: sources,
  };
}
