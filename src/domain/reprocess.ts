/**
 * Reprocess batches. A reprocess method is an MBR of its own (own code, recipe, BOM and
 * approval) linked to the product it reprocesses. A reprocess batch is requested from a parent
 * batch, numbered on the original batch (MOE5040702.1, .2, ... even when a reprocess batch is
 * reprocessed again), and cannot be printed until the QA manager approves it.
 */
import type { BatchIssueHeader, BprProduct, MasterBatchRecord } from '../types/bpr';
import { ActorRef, actorName, actorUserId, issueBatchFromMbr, MbrWorkflowError } from './mbr';
import { needsReprocessIssue } from './qaReview';

/** The batch number reprocess numbers hang off */
export const reprocessRootOf = (batch: Pick<BprProduct, 'batchNo' | 'reprocessRootBatchNo'>) =>
  batch.reprocessRootBatchNo ?? batch.batchNo;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Next free number root.N, after every reprocess number already taken (case-insensitive) */
export function nextReprocessBatchNo(root: string, existing: Array<Pick<BprProduct, 'batchNo'>>): string {
  const pattern = new RegExp(`^${escapeRegExp(root)}\\.(\\d+)$`, 'i');
  const taken = existing.map((b) => pattern.exec(b.batchNo.trim())).filter(Boolean).map((m) => Number(m![1]));
  return `${root}.${Math.max(0, ...taken) + 1}`;
}

export const isReprocessPending = (batch: BprProduct) => batch.reprocessApproval?.status === 'PENDING';

/** A batch may be reprocessed once it is back from production, or when it has a deviation */
export const mayReprocess = (batch: Pick<BprProduct, 'status' | 'returnDateFa' | 'hasDeviation'>) =>
  batch.status !== 'IN_PROGRESS' || !!batch.returnDateFa || !!batch.hasDeviation;

/** Effective reprocess methods of a product */
export const reprocessMethodsFor = (mbrs: MasterBatchRecord[], productId: string) =>
  mbrs.filter((m) => m.reprocessOfProductId === productId && m.status === 'EFFECTIVE');

/**
 * Builds a reprocess batch of `parent` from an effective reprocess method, pending the QA
 * manager's approval, and the parent marked as reprocessed.
 */
export function createReprocessBatch(input: {
  parent: BprProduct;
  method: MasterBatchRecord;
  header: Omit<BatchIssueHeader, 'batchNo'>;
  reason: string;
  existingBatches: BprProduct[];
  requestedBy: ActorRef;
  nowIso?: string;
}): { child: BprProduct; parent: BprProduct } {
  const { parent, method, reason } = input;
  if (!reason.trim()) throw new MbrWorkflowError('ثبت علت ری‌پروسس الزامی است.');
  if (method.reprocessOfProductId !== parent.productId) {
    throw new MbrWorkflowError(`روش ${method.code} روش ری‌پروسس محصول این بچ نیست.`);
  }
  if (isReprocessPending(parent)) {
    throw new MbrWorkflowError('بچ مادر هنوز توسط مدیر تضمین کیفیت تأیید نشده است.');
  }
  if (!mayReprocess(parent)) {
    throw new MbrWorkflowError('ری‌پروسس فقط برای بچ برگشت‌داده‌شده یا دارای انحراف ثبت می‌شود.');
  }
  const root = reprocessRootOf(parent);
  const batchNo = nextReprocessBatchNo(root, input.existingBatches);
  const issued = issueBatchFromMbr(method, { ...input.header, batchNo }, input.existingBatches, true);
  const child: BprProduct = {
    ...issued,
    // Listed with the batches of the product it reprocesses
    productId: parent.productId,
    unitId: parent.unitId,
    isReprocessBatch: true,
    parentBatchNo: parent.batchNo,
    reprocessRootBatchNo: root,
    reprocessReason: reason.trim(),
    reprocessApproval: {
      status: 'PENDING',
      requestedBy: actorName(input.requestedBy),
      ...(actorUserId(input.requestedBy) ? { requestedByUserId: actorUserId(input.requestedBy) } : {}),
      requestedAtIso: input.nowIso ?? new Date().toISOString(),
    },
  };
  return {
    child,
    parent: {
      ...parent,
      isReprocessed: true,
      reprocessReason: reason.trim(),
      reprocessChildrenBatchNos: [...(parent.reprocessChildrenBatchNos ?? []), batchNo],
      // The reprocess the QA review decided on
      ...(needsReprocessIssue(parent) ? { qaReview: { ...parent.qaReview!, reprocessBatchNo: batchNo } } : {}),
    },
  };
}

/**
 * Reprocess of a batch issued before the software (only on paper): the typed number is the
 * parent and the root of the reprocess numbers; the batch belongs to the method's product.
 */
export function createOutsideReprocessBatch(input: {
  parentBatchNo: string;
  method: MasterBatchRecord;
  header: Omit<BatchIssueHeader, 'batchNo'>;
  reason: string;
  existingBatches: BprProduct[];
  requestedBy: ActorRef;
  nowIso?: string;
}): BprProduct {
  const { method, reason } = input;
  const root = input.parentBatchNo.trim().toUpperCase();
  if (!root) throw new MbrWorkflowError('شماره بچ مادر را وارد کنید.');
  if (!method.reprocessOfProductId) throw new MbrWorkflowError(`${method.code} روش ری‌پروسس نیست.`);
  if (input.existingBatches.some((b) => b.batchNo.trim().toUpperCase() === root)) {
    throw new MbrWorkflowError(`بچ ${root} در نرم‌افزار ثبت شده است؛ آن را از فهرست بچ‌ها انتخاب کنید.`);
  }
  if (!reason.trim()) throw new MbrWorkflowError('ثبت علت ری‌پروسس الزامی است.');
  const batchNo = nextReprocessBatchNo(root, input.existingBatches);
  const issued = issueBatchFromMbr(method, { ...input.header, batchNo }, input.existingBatches, true);
  return {
    ...issued,
    productId: method.reprocessOfProductId,
    unitId: method.unitId,
    isReprocessBatch: true,
    parentBatchNo: root,
    reprocessRootBatchNo: root,
    parentOutsideSystem: true,
    reprocessReason: reason.trim(),
    reprocessApproval: {
      status: 'PENDING',
      requestedBy: actorName(input.requestedBy),
      ...(actorUserId(input.requestedBy) ? { requestedByUserId: actorUserId(input.requestedBy) } : {}),
      requestedAtIso: input.nowIso ?? new Date().toISOString(),
    },
  };
}

/** QA manager approval; the person who requested the reprocess cannot approve it */
export function approveReprocessBatch(
  batch: BprProduct,
  approver: ActorRef,
  nowIso = new Date().toISOString(),
  /** The system administrator may approve a reprocess they requested */
  allowSelfApproval = false
): BprProduct {
  const approval = batch.reprocessApproval;
  if (!approval || approval.status !== 'PENDING') {
    throw new MbrWorkflowError('این بچ ری‌پروسس منتظر تأیید نیست.');
  }
  const approverId = actorUserId(approver);
  if (approverId && approverId === approval.requestedByUserId && !allowSelfApproval) {
    throw new MbrWorkflowError('درخواست‌کننده ری‌پروسس نمی‌تواند همان درخواست را تأیید کند (تفکیک وظایف).');
  }
  return { ...batch, reprocessApproval: { ...approval, status: 'APPROVED', approvedBy: actorName(approver), approvedAtIso: nowIso } };
}

/** Parent after a pending reprocess batch was rejected (and removed) */
export function withoutReprocessChild(parent: BprProduct, childBatchNo: string): BprProduct {
  const children = (parent.reprocessChildrenBatchNos ?? []).filter((n) => n !== childBatchNo);
  const next: BprProduct = { ...parent, reprocessChildrenBatchNos: children, isReprocessed: children.length > 0 };
  // A reprocess the QA review decided on waits to be requested again
  if (parent.qaReview?.reprocessBatchNo === childBatchNo) {
    const { reprocessBatchNo: _removed, ...review } = parent.qaReview;
    next.qaReview = review;
  }
  return next;
}
