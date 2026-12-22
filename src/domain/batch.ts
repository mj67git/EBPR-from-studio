import { BprProduct } from '../types/bpr';
import { parseShamsiString } from '../utils/shamsiDate';
import { MbrWorkflowError } from './mbr';
import { isQaReviewPending, needsReprocessIssue, withOpenedQaReview } from './qaReview';
import { scaleRecipe } from './recipe';

/** Batch header fields QA may correct while the batch is still in production */
export const BATCH_HEADER_FIELDS = [
  'batchNo',
  'batchSize',
  'batchSizeNumeric',
  'issueDateFa',
  'issueDateEn',
  'permissionDateFa',
  'shamsiYear',
  'previousProductNameAndBatch',
  'requesterName',
  'requesterRole',
  'approverName',
  'approverRole',
  'requestRemarks',
] as const;

/** Lifecycle tracking fields recorded from the statistics / archive dashboard */
export const BATCH_TRACKING_FIELDS = [
  'issueDateFa',
  'issueDateEn',
  'permissionDateFa',
  'shamsiYear',
  'returnDateFa',
  'archiveDateFa',
  'expiryDateFa',
  'hasDeviation',
  'deviationDescription',
  'isReprocessed',
  'reprocessReason',
] as const;

export type BatchHeaderPatch = Partial<Pick<BprProduct, (typeof BATCH_HEADER_FIELDS)[number]>>;
export type BatchTrackingPatch = Partial<Pick<BprProduct, (typeof BATCH_TRACKING_FIELDS)[number]>>;

function pick<K extends keyof BprProduct>(
  patch: Record<string, unknown>,
  fields: readonly K[]
): Partial<Pick<BprProduct, K>> {
  const out: Partial<Pick<BprProduct, K>> = {};
  for (const f of fields) {
    if (f in patch) (out as Record<string, unknown>)[f] = patch[f];
  }
  return out;
}

/**
 * Applies header corrections. Only allowed before the batch record returns from production;
 * the recipe snapshot is never touched here.
 */
export function applyHeaderPatch(
  batch: BprProduct,
  patch: Record<string, unknown>,
  otherBatches: BprProduct[]
): BprProduct {
  if (batch.status !== 'IN_PROGRESS') {
    throw new MbrWorkflowError('مشخصات بچ پس از برگشت از تولید قابل ویرایش نیست.');
  }
  const changes = pick(patch, BATCH_HEADER_FIELDS);
  if (changes.batchNo !== undefined) {
    const batchNo = String(changes.batchNo).trim();
    if (!batchNo) throw new MbrWorkflowError('شماره بچ الزامی است.');
    if (otherBatches.some((b) => b.id !== batch.id && b.batchNo.trim().toUpperCase() === batchNo.toUpperCase())) {
      throw new MbrWorkflowError(`شماره بچ ${batchNo} قبلاً صادر شده است.`);
    }
    changes.batchNo = batchNo;
  }
  const next: BprProduct = { ...batch, ...changes };
  // A corrected batch size recomputes the proportional amounts (not yet printed: the header
  // locks once a controlled copy is issued)
  const newSize = Number(changes.batchSizeNumeric);
  if (changes.batchSizeNumeric !== undefined && newSize > 0 && newSize !== batch.batchSizeNumeric) {
    next.batchSize = `${Number(newSize.toFixed(3))} ${batch.batchSizeUnit}`.trim();
    if (batch.batchSizeNumeric > 0) {
      const ratio = newSize / batch.batchSizeNumeric;
      Object.assign(next, scaleRecipe(next, ratio));
      next.scaleFactor = (batch.scaleFactor ?? 1) * ratio;
    }
  }
  return next;
}

/**
 * Returned from production and QA's decision (if one was asked) made and carried out: the record
 * waits for its archive date (the monitor's «برگشت‌داده‌شده — منتظر بایگانی»)
 */
export const awaitsArchive = (batch: BprProduct): boolean =>
  batch.status === 'COMPLETED_RETURNED' && !batch.destruction && !isQaReviewPending(batch) && !needsReprocessIssue(batch);

/**
 * Applies lifecycle tracking fields and derives the status from the recorded dates:
 * an archive date means ARCHIVED, a return date COMPLETED_RETURNED, neither IN_PROGRESS.
 * A deviation recorded on a batch not yet archived opens a QA review, which archiving waits for.
 */
export function applyTrackingPatch(batch: BprProduct, patch: Record<string, unknown>, nowIso?: string): BprProduct {
  if (batch.destruction) throw new MbrWorkflowError('این بچ‌رکورد امحا شده است و سوابق آن تغییر نمی‌کند.');
  if (typeof patch.expiryDateFa === 'string' && patch.expiryDateFa.trim() && !parseShamsiString(patch.expiryDateFa)) {
    throw new MbrWorkflowError('تاریخ انقضا معتبر نیست.');
  }
  let next: BprProduct = { ...batch, ...pick(patch, BATCH_TRACKING_FIELDS) };
  if ('hasDeviation' in patch && batch.status !== 'ARCHIVED') next = withOpenedQaReview(next, nowIso);
  const archived = !!next.archiveDateFa?.trim();
  const returned = !!next.returnDateFa?.trim();
  if (archived && !returned) {
    throw new MbrWorkflowError('بایگانی بدون ثبت تاریخ برگشت از تولید امکان‌پذیر نیست.');
  }
  if (archived && !batch.archiveDateFa?.trim() && isQaReviewPending(next)) {
    throw new MbrWorkflowError('تا تصمیم QA درباره انحراف/راندمان این بچ، بایگانی امکان‌پذیر نیست.');
  }
  next.status = archived ? 'ARCHIVED' : returned ? 'COMPLETED_RETURNED' : 'IN_PROGRESS';
  return next;
}
