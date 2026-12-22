import { MbrWorkflowError } from '../../src/domain/mbr';
import { BatchIssueHeader, BprProduct, QaReviewDecision } from '../../src/types/bpr';
import {
  approveReprocessBatch,
  createOutsideReprocessBatch,
  createReprocessBatch,
  withoutReprocessChild,
} from '../../src/domain/reprocess';
import { decideQaReview, QA_DECISION_FA } from '../../src/domain/qaReview';
import { DESTRUCTION_SOP, recordDestruction } from '../../src/domain/retention';
import { createBlendBatch } from '../../src/domain/blend';
import { Db, withTransaction } from '../db/pool';
import { Actor, appendAudit } from '../repositories/audit';
import {
  getBatch,
  getBatchByNo,
  getMbr,
  insertBatch,
  listBatchNumbers,
  updateBatch,
} from '../repositories/catalog';
import { bypassesSegregation } from '../../src/domain/permissions';
import { SignatureRequest, signedChange } from './signatures';
import { asRef } from './catalogHelpers';

/** Batch quality: reprocess, blending, QA review of deviations, destruction */
export function createBatchQualityService(db: Db) {
  return {
    /**
     * Requests a reprocess batch of `parentBatchId` from an effective reprocess method. The batch
     * is numbered on the original batch and waits for the QA manager's approval before printing.
     */
    async createReprocess(
      actor: Actor,
      parentBatchId: string,
      input: { methodMbrId: string; reason: string; header: Omit<BatchIssueHeader, 'batchNo'> }
    ): Promise<{ batch: BprProduct; parent: BprProduct }> {
      return withTransaction(db, async (tx) => {
        const parent = await getBatch(tx, parentBatchId, true);
        const method = await getMbr(tx, input.methodMbrId, true);
        const { child, parent: updatedParent } = createReprocessBatch({
          parent,
          method,
          header: input.header,
          reason: input.reason,
          existingBatches: await listBatchNumbers(tx),
          requestedBy: asRef(actor),
        });
        const batch = await insertBatch(tx, child, actor.userId);
        const savedParent = await updateBatch(tx, updatedParent);
        await appendAudit(tx, actor, {
          action: 'BATCH_REPROCESS_REQUESTED',
          entityType: 'BATCH',
          entityId: batch.id,
          reason: input.reason.trim(),
          details: {
            batchNo: batch.batchNo,
            parentBatchId,
            parentBatchNo: parent.batchNo,
            method: method.code,
            methodVersion: method.version,
            batchSize: batch.batchSize,
          },
        });
        return { batch, parent: savedParent };
      });
    },

    /**
     * Reprocess requested from the method by the parent's number: a batch in the software goes
     * through createReprocess; a number not in the software is a batch issued before it (on paper).
     */
    async createReprocessByNo(
      actor: Actor,
      input: { methodMbrId: string; parentBatchNo: string; reason: string; header: Omit<BatchIssueHeader, 'batchNo'> }
    ): Promise<{ batch: BprProduct; parent: BprProduct | null }> {
      const found = await db.query<{ id: string }>('SELECT id FROM batches WHERE upper(batch_no) = upper($1)', [input.parentBatchNo.trim()]);
      if (found.rows[0]) return this.createReprocess(actor, found.rows[0].id, input);
      return withTransaction(db, async (tx) => {
        const method = await getMbr(tx, input.methodMbrId, true);
        const child = createOutsideReprocessBatch({
          parentBatchNo: input.parentBatchNo,
          method,
          header: input.header,
          reason: input.reason,
          existingBatches: await listBatchNumbers(tx),
          requestedBy: asRef(actor),
        });
        const batch = await insertBatch(tx, child, actor.userId);
        await appendAudit(tx, actor, {
          action: 'BATCH_REPROCESS_REQUESTED',
          entityType: 'BATCH',
          entityId: batch.id,
          reason: input.reason.trim(),
          details: {
            batchNo: batch.batchNo,
            parentBatchNo: batch.parentBatchNo,
            parentOutsideSystem: true,
            method: method.code,
            methodVersion: method.version,
            batchSize: batch.batchSize,
          },
        });
        return { batch, parent: null };
      });
    },

    /** Issues a blended batch of the parent batch's product; it prints right away like a regular batch */
    async createBlend(
      actor: Actor,
      parentBatchId: string | null,
      input: { methodMbrId: string; header: BatchIssueHeader; sourceBatchNos: string[] }
    ): Promise<BprProduct> {
      return withTransaction(db, async (tx) => {
        const parent = parentBatchId ? await getBatch(tx, parentBatchId) : undefined;
        const method = await getMbr(tx, input.methodMbrId, true);
        const existing = await listBatchNumbers(tx);
        const known = new Set(existing.map((b) => b.batchNo.toUpperCase()));
        const sources = input.sourceBatchNos.filter((n) => known.has(n.trim().toUpperCase())).slice(0, 50);
        const blend = createBlendBatch({ parent, method, header: input.header, sourceBatchNos: sources, existingBatches: existing });
        const saved = await insertBatch(tx, blend, actor.userId);
        await appendAudit(tx, actor, {
          action: 'BATCH_BLEND_ISSUED',
          entityType: 'BATCH',
          entityId: saved.id,
          details: {
            batchNo: saved.batchNo,
            method: method.code,
            methodVersion: method.version,
            batchSize: saved.batchSize,
            sourceBatchNos: saved.blendSourceBatchNos,
          },
        });
        return saved;
      });
    },

    async approveReprocess(actor: Actor, batchId: string, password: unknown): Promise<BprProduct> {
      const current = await getBatch(db, batchId);
      const request: SignatureRequest = {
        meaning: `تأیید صدور بچ ری‌پروسس ${current.batchNo} (بچ مادر ${current.parentBatchNo ?? '—'})`,
        entityType: 'BATCH',
        entityId: batchId,
      };
      return signedChange(db, actor, password, request, {
        // No check of its own before the password: the request is checked in the transaction, as before
        precheck: () => undefined,
        change: async (tx, sign) => {
          const batch = await getBatch(tx, batchId, true);
          const approved = approveReprocessBatch(batch, asRef(actor), undefined, bypassesSegregation(actor.roles));
          const saved = await updateBatch(tx, approved);
          await appendAudit(tx, actor, {
            action: 'BATCH_REPROCESS_APPROVED',
            entityType: 'BATCH',
            entityId: batchId,
            details: { batchNo: saved.batchNo, parentBatchNo: saved.parentBatchNo },
          });
          // Signed: the reprocess batch approved
          await sign(approved);
          return saved;
        },
      });
    },

    /**
     * QA decision on a deviation or an out-of-range yield (TEM-QA-SOP-022 §7-2-10, note 7),
     * e-signed: accepted, reprocess or rejected. Archiving waits for it.
     */
    async reviewDeviation(
      actor: Actor,
      batchId: string,
      input: { decision: QaReviewDecision; note: string; password: unknown }
    ): Promise<BprProduct> {
      const current = await getBatch(db, batchId);
      const request: SignatureRequest = {
        meaning: `تصمیم QA درباره انحراف/راندمان بچ ${current.batchNo}: ${QA_DECISION_FA[input.decision]}`,
        entityType: 'BATCH',
        entityId: batchId,
      };
      return signedChange(db, actor, input.password, request, {
        // Validated before the password is checked, so a refused decision does not count as a failed signature
        precheck: () => decideQaReview(current, input, asRef(actor), undefined, bypassesSegregation(actor.roles)),
        change: async (tx, sign) => {
          const batch = await getBatch(tx, batchId, true);
          const decided = decideQaReview(batch, input, asRef(actor), undefined, bypassesSegregation(actor.roles));
          const saved = await updateBatch(tx, decided);
          await appendAudit(tx, actor, {
            action: 'BATCH_QA_REVIEWED',
            entityType: 'BATCH',
            entityId: batchId,
            reason: input.note.trim(),
            details: {
              batchNo: saved.batchNo,
              decision: input.decision,
              reasons: decided.qaReview?.reasons,
              deviationFormNo: saved.deviationFormNo || null,
              yieldPercent: saved.yieldPercent ?? null,
              yieldStatus: saved.yieldStatus ?? null,
            },
          });
          // Signed: the QA decision on the deviation / yield
          await sign(decided.qaReview);
          return saved;
        },
      });
    },

    /**
     * Destruction of an archived paper record one year after the product's expiry (TEM-QA-SOP-022
     * note 10, TEM-QA-SOP-001), e-signed. The electronic record and its history are kept.
     */
    async recordDestruction(
      actor: Actor,
      batchId: string,
      input: { dateFa: string; reference: string; note: string; password: unknown }
    ): Promise<BprProduct> {
      const today = Math.floor(Date.now() / 86_400_000);
      const current = await getBatch(db, batchId);
      const request: SignatureRequest = {
        meaning: `امحای بچ‌رکورد ${current.batchNo} طبق ${DESTRUCTION_SOP} (صورتجلسه ${input.reference.trim()})`,
        entityType: 'BATCH',
        entityId: batchId,
      };
      return signedChange(db, actor, input.password, request, {
        // Validated before the password is checked, so a refused destruction does not count as a failed signature
        precheck: () => recordDestruction(current, input, asRef(actor), today),
        change: async (tx, sign) => {
          const batch = await getBatch(tx, batchId, true);
          const destroyed = recordDestruction(batch, input, asRef(actor), today);
          const saved = await updateBatch(tx, destroyed);
          await appendAudit(tx, actor, {
            action: 'BATCH_DESTROYED',
            entityType: 'BATCH',
            entityId: batchId,
            reason: destroyed.destruction?.note ?? null,
            details: {
              batchNo: saved.batchNo,
              dateFa: destroyed.destruction?.dateFa,
              reference: destroyed.destruction?.reference,
              expiryDateFa: saved.expiryDateFa,
              archiveDateFa: saved.archiveDateFa,
            },
          });
          // Signed: the destruction (date, minutes, by whom)
          await sign(destroyed.destruction);
          return saved;
        },
      });
    },

    /** Rejects a pending reprocess batch: it was never printed, so it is removed (kept in the audit trail) */
    async rejectReprocess(actor: Actor, batchId: string, reason: string): Promise<{ id: string; parent: BprProduct | null }> {
      if (!reason.trim()) throw new MbrWorkflowError('ثبت دلیل رد الزامی است.');
      return withTransaction(db, async (tx) => {
        const batch = await getBatch(tx, batchId, true);
        if (batch.reprocessApproval?.status !== 'PENDING') {
          throw new MbrWorkflowError('فقط بچ ری‌پروسس در انتظار تأیید قابل رد است.');
        }
        const used = await tx.query(
          `SELECT 1 FROM issuances WHERE batch_id = $1 UNION ALL SELECT 1 FROM batch_documents WHERE batch_id = $1 LIMIT 1`,
          [batchId]
        );
        if (used.rows[0]) throw new MbrWorkflowError('برای این بچ نسخه یا فایل ثبت شده است و قابل حذف نیست.');
        let parent: BprProduct | null = null;
        if (batch.parentBatchNo && !batch.parentOutsideSystem) {
          parent = await updateBatch(tx, withoutReprocessChild(await getBatchByNo(tx, batch.parentBatchNo), batch.batchNo));
        }
        await tx.query('DELETE FROM batches WHERE id = $1', [batchId]);
        await appendAudit(tx, actor, {
          action: 'BATCH_REPROCESS_REJECTED',
          entityType: 'BATCH',
          entityId: batchId,
          reason: reason.trim(),
          details: { batchNo: batch.batchNo, parentBatchNo: batch.parentBatchNo ?? null, batch },
        });
        return { id: batchId, parent };
      });
    },
  };
}
