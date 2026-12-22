/**
 * QA review of a deviation or an out-of-range yield (TEM-QA-SOP-022 §7-2-10-4, §7-2-10-5, note 7):
 * a batch returned with either waits for the QA manager or the quality deputy, who accepts it,
 * sends it to reprocess or rejects it, with an e-signature. The batch is not archived before.
 */
import type { BatchQaReview, BprProduct, QaReviewDecision, QaReviewReason } from '../types/bpr';
import { ActorRef, actorName, actorUserId, MbrWorkflowError } from './mbr';

export const QA_DECISIONS: QaReviewDecision[] = ['ACCEPTED', 'REPROCESS', 'REJECTED'];

export const QA_DECISION_FA: Record<QaReviewDecision, string> = {
  ACCEPTED: 'بررسی شد — پذیرفته',
  REPROCESS: 'نیاز به ری‌پروسس',
  REJECTED: 'رد بچ',
};

/** Short label of the review state, for chips and the tree */
export const QA_REVIEW_STATE_FA: Record<BatchQaReview['status'], string> = {
  PENDING: 'منتظر بررسی QA',
  ACCEPTED: 'پذیرفته‌شده توسط QA',
  REPROCESS: 'نیاز به ری‌پروسس',
  REJECTED: 'بچ رد شده',
};

export const QA_REASON_FA: Record<QaReviewReason, string> = {
  DEVIATION: 'انحراف',
  YIELD: 'راندمان خارج از محدوده',
};

/** Why the batch needs a QA review; empty when it does not */
export function qaReviewReasons(batch: Pick<BprProduct, 'hasDeviation' | 'yieldStatus'>): QaReviewReason[] {
  const reasons: QaReviewReason[] = [];
  if (batch.hasDeviation) reasons.push('DEVIATION');
  if (batch.yieldStatus === 'BELOW' || batch.yieldStatus === 'ABOVE') reasons.push('YIELD');
  return reasons;
}

export const isQaReviewPending = (batch: Pick<BprProduct, 'qaReview'>) => batch.qaReview?.status === 'PENDING';

/** Decided REPROCESS and no reprocess batch requested yet */
export const needsReprocessIssue = (batch: Pick<BprProduct, 'qaReview'>) =>
  batch.qaReview?.status === 'REPROCESS' && !batch.qaReview.reprocessBatchNo;

/**
 * Opens a review when the batch has a deviation or an out-of-range yield, and drops a pending
 * one that no longer has a reason. A decided review is kept as it is.
 */
export function withOpenedQaReview(batch: BprProduct, nowIso = new Date().toISOString()): BprProduct {
  if (batch.qaReview && batch.qaReview.status !== 'PENDING') return batch;
  const reasons = qaReviewReasons(batch);
  if (reasons.length === 0) {
    if (!batch.qaReview) return batch;
    const { qaReview: _dropped, ...rest } = batch;
    return rest;
  }
  return { ...batch, qaReview: { status: 'PENDING', reasons, requestedAtIso: batch.qaReview?.requestedAtIso ?? nowIso } };
}

/** The decision of the reviewer; the person who recorded the return cannot review it */
export function decideQaReview(
  batch: BprProduct,
  input: { decision: QaReviewDecision; note: string },
  reviewer: ActorRef,
  nowIso = new Date().toISOString(),
  /** The system administrator may review a return they recorded */
  allowSelfReview = false
): BprProduct {
  const review = batch.qaReview;
  if (review?.status !== 'PENDING') throw new MbrWorkflowError('این بچ منتظر بررسی QA نیست.');
  if (!QA_DECISIONS.includes(input.decision)) throw new MbrWorkflowError('تصمیم را انتخاب کنید.');
  const note = input.note.trim();
  if (!note) throw new MbrWorkflowError('ثبت توضیح تصمیم الزامی است.');
  const reviewerId = actorUserId(reviewer);
  if (reviewerId && reviewerId === batch.returnCheck?.byUserId && !allowSelfReview) {
    throw new MbrWorkflowError('ثبت‌کنندهٔ برگشت بچ نمی‌تواند همان بچ را بررسی کند (تفکیک وظایف).');
  }
  return {
    ...batch,
    qaReview: {
      ...review,
      status: input.decision,
      decidedBy: actorName(reviewer),
      ...(reviewerId ? { decidedByUserId: reviewerId } : {}),
      decidedAtIso: nowIso,
      note,
    },
  };
}

/** Whole days from the opening of a review to its decision (null while pending) */
export function qaReviewDays(review: BatchQaReview | undefined): number | null {
  if (!review?.decidedAtIso) return null;
  const ms = Date.parse(review.decidedAtIso) - Date.parse(review.requestedAtIso);
  return Number.isNaN(ms) ? null : Math.max(0, ms / 86_400_000);
}
