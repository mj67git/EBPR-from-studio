import { createHash } from 'node:crypto';
import { applyTrackingPatch } from '../../src/domain/batch';
import {
  ControlledCopyInfo,
  Issuance,
  IssuanceKind,
  IssuanceStatus,
  parsePageCode,
  reconcilePages,
  ReconciliationReport,
  serialFor,
} from '../../src/domain/issuance';
import { MbrWorkflowError } from '../../src/domain/mbr';
import { applyReturnCheck, ReturnCheckInput } from '../../src/domain/batchReturn';
import { BprProduct } from '../../src/types/bpr';
import { formatShamsiDate, gregorianToJalali } from '../../src/utils/shamsiDate';
import { Db, Queryable, withTransaction } from '../db/pool';
import { HttpError } from '../errors';
import { Actor, appendAudit } from '../repositories/audit';
import { getBatch, NotFoundError, updateBatch } from '../repositories/catalog';
import type { PdfRenderer } from '../routes/catalog';
import { loadQrSigningKey, signSerial } from './qrSigning';
import { SignatureRequest, signedChange } from './signatures';

interface IssuanceRow {
  id: string;
  batch_id: string;
  batch_no: string;
  copy_no: number;
  serial: string;
  kind: IssuanceKind;
  status: IssuanceStatus;
  pages: number[] | null;
  total_pages: number | null;
  reason: string | null;
  requested_by: string;
  requested_by_name: string;
  requested_at: Date;
  approved_by_name: string | null;
  approved_at: Date | null;
  rejection_reason: string | null;
  printed_by_name: string | null;
  printed_at: Date | null;
  void_reason: string | null;
}

const ISSUANCE_SELECT = `
  SELECT i.*, b.batch_no, ru.full_name AS requested_by_name, au.full_name AS approved_by_name,
         pu.full_name AS printed_by_name
    FROM issuances i
    JOIN batches b ON b.id = i.batch_id
    JOIN users ru ON ru.id = i.requested_by
    LEFT JOIN users au ON au.id = i.approved_by
    LEFT JOIN users pu ON pu.id = i.printed_by`;

function toIssuance(r: IssuanceRow): Issuance & { requestedById: string } {
  return {
    id: r.id,
    batchId: r.batch_id,
    batchNo: r.batch_no,
    copyNo: r.copy_no,
    serial: r.serial,
    kind: r.kind,
    status: r.status,
    pages: r.pages,
    totalPages: r.total_pages,
    reason: r.reason,
    requestedBy: r.requested_by_name,
    requestedById: r.requested_by,
    requestedAt: r.requested_at.toISOString(),
    approvedBy: r.approved_by_name,
    approvedAt: r.approved_at?.toISOString() ?? null,
    rejectionReason: r.rejection_reason,
    printedBy: r.printed_by_name,
    printedAt: r.printed_at?.toISOString() ?? null,
    voidReason: r.void_reason,
  };
}

async function listIssuances(db: Queryable, batchId: string, lock = false) {
  const { rows } = await db.query<IssuanceRow>(
    `${ISSUANCE_SELECT} WHERE i.batch_id = $1 ORDER BY i.copy_no ${lock ? 'FOR UPDATE OF i' : ''}`,
    [batchId]
  );
  return rows.map(toIssuance);
}

async function getIssuance(db: Queryable, id: string, lock = false) {
  const { rows } = await db.query<IssuanceRow>(
    `${ISSUANCE_SELECT} WHERE i.id = $1 ${lock ? 'FOR UPDATE OF i' : ''}`,
    [id]
  );
  if (!rows[0]) throw new NotFoundError('نسخه چاپی یافت نشد.');
  return toIssuance(rows[0]);
}

/** Today's date in Iran as "۱۴۰۵/۰۸/۰۳" */
function todayShamsi(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date()).split('-');
  const j = gregorianToJalali(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  return formatShamsiDate(j.jy, j.jm, j.jd);
}

/** A copy in production locks the batch header: the paper must match the record */
export async function hasIssuedCopy(db: Queryable, batchId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM issuances WHERE batch_id = $1 AND status IN ('PRINTING', 'ISSUED', 'RETURNED') LIMIT 1`,
    [batchId]
  );
  return rows.length > 0;
}

export type { BatchDocumentMeta as DocumentMeta, ReconciliationRecord } from '../../src/api/types';
import type { BatchDocumentMeta as DocumentMeta, ReconciliationRecord } from '../../src/api/types';

const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export function createIssuanceService(db: Db, renderPdf: PdfRenderer) {
  let signingKey: Promise<string> | null = null;
  const key = () => (signingKey ??= loadQrSigningKey(db));

  /** Renders a copy and records the outcome; the copy row must be in PRINTING state */
  async function printCopy(actor: Actor, copy: Issuance, batch: BprProduct): Promise<{ pdf: Buffer; issuance: Issuance }> {
    const controlledCopy: ControlledCopyInfo = {
      serial: copy.serial,
      copyNo: copy.copyNo,
      kind: copy.kind,
      issuedAtIso: new Date().toISOString(),
      issuedBy: actor.fullName,
      signature: signSerial(await key(), copy.serial),
    };
    let rendered: { pdf: Buffer; totalPages: number };
    try {
      rendered = await renderPdf(batch, { controlledCopy, pages: copy.pages ?? undefined });
    } catch (err) {
      await withTransaction(db, async (tx) => {
        await tx.query(`UPDATE issuances SET status = 'FAILED' WHERE id = $1`, [copy.id]);
        await appendAudit(tx, actor, {
          action: 'COPY_PRINT_FAILED',
          entityType: 'BATCH',
          entityId: batch.id,
          details: { serial: copy.serial, error: String((err as Error)?.message ?? err).slice(0, 300) },
        });
      });
      throw err;
    }

    const issuance = await withTransaction(db, async (tx) => {
      await tx.query(
        `UPDATE issuances SET status = 'ISSUED', total_pages = $2, printed_by = $3, printed_at = now() WHERE id = $1`,
        [copy.id, rendered.totalPages, actor.userId]
      );
      // A full reprint replaces every earlier copy still in production
      const voided: string[] = [];
      if (copy.kind === 'REPRINT' && copy.pages === null) {
        const { rows } = await tx.query<{ serial: string }>(
          `UPDATE issuances SET status = 'VOIDED', void_reason = $3
            WHERE batch_id = $1 AND id <> $2 AND status = 'ISSUED' RETURNING serial`,
          [batch.id, copy.id, `جایگزین با نسخه ${copy.serial}`]
        );
        voided.push(...rows.map((r) => r.serial));
      }
      await appendAudit(tx, actor, {
        action: 'COPY_ISSUED',
        entityType: 'BATCH',
        entityId: batch.id,
        details: {
          serial: copy.serial,
          kind: copy.kind,
          pages: copy.pages ?? 'ALL',
          totalPages: rendered.totalPages,
          pdfSha256: createHash('sha256').update(rendered.pdf).digest('hex'),
          voided,
        },
      });
      return getIssuance(tx, copy.id);
    });
    return { pdf: rendered.pdf, issuance };
  }

  async function requireInProduction(tx: Queryable, batchId: string): Promise<BprProduct> {
    const batch = await getBatch(tx, batchId, true);
    if (batch.status !== 'IN_PROGRESS') {
      throw new MbrWorkflowError('این بچ از تولید برگشت داده شده است؛ چاپ نسخه جدید امکان‌پذیر نیست.');
    }
    if (batch.reprocessApproval?.status === 'PENDING') {
      throw new MbrWorkflowError('بچ ری‌پروسس پیش از تأیید مدیر تضمین کیفیت قابل چاپ نیست.');
    }
    return batch;
  }

  return {
    async overview(batchId: string, actorId: string | null) {
      const [issuances, reconciliations, documents] = await Promise.all([
        listIssuances(db, batchId),
        db.query(
          `SELECT r.*, u.full_name FROM reconciliations r JOIN users u ON u.id = r.performed_by
            WHERE r.batch_id = $1 ORDER BY r.performed_at DESC`,
          [batchId]
        ),
        db.query(
          `SELECT d.id, d.kind, d.file_name, d.content_type, d.size_bytes, d.sha256, d.uploaded_at, u.full_name
             FROM batch_documents d JOIN users u ON u.id = d.uploaded_by
            WHERE d.batch_id = $1 ORDER BY d.uploaded_at DESC`,
          [batchId]
        ),
      ]);
      return {
        issuances: issuances.map(({ requestedById, ...rest }) => ({ ...rest, requestedByMe: requestedById === actorId })),
        reconciliations: reconciliations.rows.map(
          (r): ReconciliationRecord => ({
            id: r.id,
            complete: r.complete,
            totalPages: r.total_pages,
            missingPages: r.missing_pages,
            report: r.report,
            note: r.note,
            documentId: r.document_id,
            performedBy: r.full_name,
            performedAt: r.performed_at.toISOString(),
          })
        ),
        documents: documents.rows.map(
          (d): DocumentMeta => ({
            id: d.id,
            kind: d.kind,
            fileName: d.file_name,
            contentType: d.content_type,
            sizeBytes: d.size_bytes,
            sha256: d.sha256,
            uploadedBy: d.full_name,
            uploadedAt: d.uploaded_at.toISOString(),
          })
        ),
      };
    },

    /**
     * Copies still open across all batches (awaiting approval or print, or in production):
     * the work lists of the inbox. `requestedByMe` lets a manager see requests they cannot approve.
     */
    /** Every controlled copy and reprint request, for the reports (oldest first) */
    async allIssuances() {
      const { rows } = await db.query<IssuanceRow>(`${ISSUANCE_SELECT} ORDER BY i.requested_at`);
      return rows.map(toIssuance).map(({ requestedById: _id, ...rest }) => rest);
    },

    async activeIssuances(actorId: string) {
      const { rows } = await db.query<IssuanceRow>(
        `${ISSUANCE_SELECT} WHERE i.status IN ('REQUESTED', 'APPROVED', 'FAILED', 'ISSUED') ORDER BY i.requested_at`
      );
      return rows.map(toIssuance).map(({ requestedById, ...rest }) => ({ ...rest, requestedByMe: requestedById === actorId }));
    },

    /** Prints the original controlled copy (C01). Possible once; later copies are reprints. */
    async printOriginal(actor: Actor, batchId: string) {
      const { copy, batch } = await withTransaction(db, async (tx) => {
        const batch = await requireInProduction(tx, batchId);
        const existing = (await listIssuances(tx, batchId)).find((i) => i.kind === 'ORIGINAL');
        if (existing && existing.status !== 'FAILED') {
          throw new MbrWorkflowError(
            `نسخه اصلی (${existing.serial}) قبلاً چاپ شده است. برای نسخه دیگر، درخواست چاپ مجدد ثبت کنید.`
          );
        }
        let id: string;
        if (existing) {
          // Retry of a print that failed: same serial, nothing reached the printer
          await tx.query(`UPDATE issuances SET status = 'PRINTING', requested_by = $2 WHERE id = $1`, [
            existing.id,
            actor.userId,
          ]);
          id = existing.id;
        } else {
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO issuances (batch_id, copy_no, serial, kind, status, requested_by)
             VALUES ($1, 1, $2, 'ORIGINAL', 'PRINTING', $3) RETURNING id`,
            [batchId, serialFor(batch.batchNo, 1), actor.userId]
          );
          id = rows[0].id;
        }
        return { copy: await getIssuance(tx, id), batch };
      });
      return printCopy(actor, copy, batch);
    },

    async requestReprint(actor: Actor, batchId: string, reason: string, pages: number[] | null) {
      if (!reason.trim()) throw new MbrWorkflowError('ثبت دلیل چاپ مجدد الزامی است.');
      return withTransaction(db, async (tx) => {
        const batch = await requireInProduction(tx, batchId);
        const copies = await listIssuances(tx, batchId);
        const issued = copies.filter((i) => i.status === 'ISSUED');
        if (issued.length === 0) throw new MbrWorkflowError('هنوز نسخه‌ای از این بچ صادر نشده است.');
        const totalPages = issued.find((i) => i.pages === null)?.totalPages ?? 0;
        if (pages && (pages.length === 0 || pages.some((p) => !Number.isInteger(p) || p < 1 || p > totalPages))) {
          throw new MbrWorkflowError(`شماره صفحات باید بین ۱ و ${totalPages} باشد.`);
        }
        const copyNo = Math.max(...copies.map((c) => c.copyNo)) + 1;
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO issuances (batch_id, copy_no, serial, kind, status, pages, reason, requested_by)
           VALUES ($1, $2, $3, 'REPRINT', 'REQUESTED', $4, $5, $6) RETURNING id`,
          [batchId, copyNo, serialFor(batch.batchNo, copyNo), pages, reason.trim(), actor.userId]
        );
        const created = await getIssuance(tx, rows[0].id);
        await appendAudit(tx, actor, {
          action: 'REPRINT_REQUESTED',
          entityType: 'BATCH',
          entityId: batchId,
          reason,
          details: { serial: created.serial, pages: pages ?? 'ALL' },
        });
        return created;
      });
    },

    async approveReprint(actor: Actor, issuanceId: string, password: unknown) {
      const copy = await getIssuance(db, issuanceId);
      const request: SignatureRequest = {
        meaning: `تأیید چاپ مجدد ${copy.serial}${copy.pages ? ` (صفحات ${copy.pages.join('، ')})` : ''} بچ ${copy.batchNo}`,
        entityType: 'BATCH',
        entityId: copy.batchId,
      };
      return signedChange(db, actor, password, request, {
        // No check of its own before the password: the request is checked in the transaction, as before
        precheck: () => undefined,
        change: async (tx, sign) => {
          const current = await getIssuance(tx, issuanceId, true);
          if (current.status !== 'REQUESTED') throw new MbrWorkflowError('این درخواست در انتظار تأیید نیست.');
          if (!actor.userId || !current.requestedById) {
            throw new MbrWorkflowError('هویت درخواست‌کنندهٔ چاپ مجدد قابل احراز نیست؛ تأیید به تصمیم QA نیاز دارد.');
          }
          if (current.requestedById === actor.userId) {
            throw new MbrWorkflowError('درخواست‌کننده چاپ مجدد نمی‌تواند همان درخواست را تأیید کند (تفکیک وظایف).');
          }
          await tx.query(`UPDATE issuances SET status = 'APPROVED', approved_by = $2, approved_at = now() WHERE id = $1`, [
            issuanceId,
            actor.userId,
          ]);
          await appendAudit(tx, actor, {
            action: 'REPRINT_APPROVED',
            entityType: 'BATCH',
            entityId: current.batchId,
            details: { serial: current.serial },
          });
          // Signed: the reprint approved (copy, pages, reason)
          await sign({ serial: current.serial, pages: current.pages, reason: current.reason });
          return getIssuance(tx, issuanceId);
        },
      });
    },

    async rejectReprint(actor: Actor, issuanceId: string, reason: string) {
      if (!reason.trim()) throw new MbrWorkflowError('ثبت دلیل رد الزامی است.');
      return withTransaction(db, async (tx) => {
        const current = await getIssuance(tx, issuanceId, true);
        if (current.status !== 'REQUESTED' && current.status !== 'APPROVED') {
          throw new MbrWorkflowError('این درخواست قابل رد نیست.');
        }
        await tx.query(`UPDATE issuances SET status = 'REJECTED', rejection_reason = $2 WHERE id = $1`, [issuanceId, reason]);
        await appendAudit(tx, actor, {
          action: 'REPRINT_REJECTED',
          entityType: 'BATCH',
          entityId: current.batchId,
          reason,
          details: { serial: current.serial },
        });
        return getIssuance(tx, issuanceId);
      });
    },

    /** Prints an approved reprint once */
    async printReprint(actor: Actor, issuanceId: string) {
      const { copy, batch } = await withTransaction(db, async (tx) => {
        const current = await getIssuance(tx, issuanceId, true);
        // A failed print of an approved reprint may be retried: nothing reached the printer
        const retryable = current.status === 'FAILED' && current.kind === 'REPRINT' && current.approvedAt !== null;
        if (current.status !== 'APPROVED' && !retryable) {
          throw new MbrWorkflowError('فقط درخواست تأییدشده قابل چاپ است.');
        }
        const batch = await requireInProduction(tx, current.batchId);
        await tx.query(`UPDATE issuances SET status = 'PRINTING' WHERE id = $1`, [issuanceId]);
        return { copy: { ...current, status: 'PRINTING' as const }, batch };
      });
      return printCopy(actor, copy, batch);
    },

    /** Marks a copy stuck in PRINTING as FAILED (e.g. after a server restart mid-render) with a required reason */
    async markPrintFailed(actor: Actor, issuanceId: string, reason: string) {
      const trimmed = reason.trim();
      if (!trimmed) throw new MbrWorkflowError('ثبت دلیل ناموفق بودن چاپ الزامی است.');
      return withTransaction(db, async (tx) => {
        const current = await getIssuance(tx, issuanceId, true);
        if (current.status !== 'PRINTING') {
          throw new MbrWorkflowError('فقط نسخهٔ در حال چاپ قابل ثبت به‌عنوان چاپ ناموفق است.');
        }
        await tx.query(`UPDATE issuances SET status = 'FAILED', void_reason = $2 WHERE id = $1`, [issuanceId, trimmed]);
        await appendAudit(tx, actor, {
          action: 'COPY_PRINT_FAILED',
          entityType: 'BATCH',
          entityId: current.batchId,
          reason: trimmed,
          details: { serial: current.serial, manualRecovery: true },
        });
        return getIssuance(tx, issuanceId);
      });
    },

    /** Checks scanned page codes without recording anything */
    async checkPages(batchId: string, codes: string[]): Promise<ReconciliationReport> {
      const k = await key();
      return reconcilePages({
        issuances: await listIssuances(db, batchId),
        codes,
        isSignatureValid: (c) => signSerial(k, c.serial) === c.signature,
      });
    },

    async uploadDocument(
      actor: Actor,
      batchId: string,
      file: { fileName: string; contentType: string; content: Buffer; kind: string }
    ): Promise<DocumentMeta> {
      if (file.content.length === 0) throw new HttpError(400, 'فایل خالی است.', 'BAD_REQUEST');
      if (file.content.length > MAX_DOCUMENT_BYTES) throw new HttpError(413, 'حجم فایل بیش از ۲۵ مگابایت است.', 'TOO_LARGE');
      if (file.contentType !== 'application/pdf' || file.content.subarray(0, 5).toString('latin1') !== '%PDF-') {
        throw new HttpError(400, 'فقط فایل PDF قابل بارگذاری است.', 'BAD_REQUEST');
      }
      const sha256 = createHash('sha256').update(file.content).digest('hex');
      return withTransaction(db, async (tx) => {
        await getBatch(tx, batchId);
        const { rows } = await tx.query(
          `INSERT INTO batch_documents (batch_id, kind, file_name, content_type, size_bytes, sha256, content, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, uploaded_at`,
          [batchId, file.kind, file.fileName, file.contentType, file.content.length, sha256, file.content, actor.userId]
        );
        await appendAudit(tx, actor, {
          action: 'DOCUMENT_UPLOADED',
          entityType: 'BATCH',
          entityId: batchId,
          details: { documentId: rows[0].id, fileName: file.fileName, sizeBytes: file.content.length, sha256 },
        });
        return {
          id: rows[0].id,
          kind: file.kind,
          fileName: file.fileName,
          contentType: file.contentType,
          sizeBytes: file.content.length,
          sha256,
          uploadedBy: actor.fullName,
          uploadedAt: rows[0].uploaded_at.toISOString(),
        };
      });
    },

    async getDocument(batchId: string, documentId: string) {
      const { rows } = await db.query(
        `SELECT file_name, content_type, content FROM batch_documents WHERE id = $1 AND batch_id = $2`,
        [documentId, batchId]
      );
      if (!rows[0]) throw new NotFoundError('فایل یافت نشد.');
      return { fileName: rows[0].file_name as string, contentType: rows[0].content_type as string, content: rows[0].content as Buffer };
    },

    /**
     * Records the hand-over of the paper record from production, checked by eye (e-signed): its
     * date, any deviation with the report form number and the final yield. This records the
     * batch hand-over, but does not claim that any identified printed copy was received.
     */
    async recordReturn(
      actor: Actor,
      batchId: string,
      input: ReturnCheckInput & { password: unknown }
    ): Promise<{ batch: BprProduct }> {
      const current = await getBatch(db, batchId);
      const request: SignatureRequest = {
        meaning: `تحویل و تطبیق چشمی بچ‌رکورد ${current.batchNo}`,
        entityType: 'BATCH',
        entityId: batchId,
      };
      return signedChange(db, actor, input.password, request, {
        // Validate before asking for the signature
        precheck: () => applyReturnCheck(current, input, { name: actor.fullName, userId: actor.userId ?? undefined, atIso: new Date().toISOString() }),
        change: async (tx, sign) => {
          const batch = await getBatch(tx, batchId, true);
          const next = applyReturnCheck(batch, input, { name: actor.fullName, userId: actor.userId ?? undefined, atIso: new Date().toISOString() });
          const copies = await listIssuances(tx, batchId);
          const totalPages = Math.max(0, ...copies.map((c) => c.totalPages ?? 0));
          const summary = {
            method: 'VISUAL',
            returnDateFa: next.returnDateFa,
            deviation: next.hasDeviation ? { formNo: next.deviationFormNo, reason: next.deviationDescription } : null,
            yieldPercent: next.yieldPercent,
            yieldStatus: next.yieldStatus,
            ...(next.expiryDateFa ? { expiryDateFa: next.expiryDateFa } : {}),
          };
          await tx.query(
            `INSERT INTO reconciliations (batch_id, complete, total_pages, missing_pages, report, note, document_id, performed_by)
             VALUES ($1, true, $2, '{}', $3, $4, NULL, $5)`,
            [batchId, totalPages, JSON.stringify(summary), 'تطبیق چشمی', actor.userId]
          );
          const saved = await updateBatch(tx, next);
          await appendAudit(tx, actor, {
            action: 'BATCH_RETURN_CHECKED',
            entityType: 'BATCH',
            entityId: batchId,
            reason: next.hasDeviation ? next.deviationDescription ?? null : null,
            details: {
              batchNo: batch.batchNo,
              ...summary,
              copiesReturned: 0,
              ...(next.qaReview ? { qaReviewReasons: next.qaReview.reasons } : {}),
            },
          });
          // Signed: the hand-over check (method, return date, deviation, yield)
          await sign(summary);
          return { batch: saved };
        },
      });
    },

    /**
     * Records the page reconciliation of the returned paper record (e-signed). A copy becomes
     * RETURNED only after its own pages have been verified, including earlier QR checks.
     * An incomplete reconciliation requires an explanation (e.g. a deviation number).
     */
    async reconcile(
      actor: Actor,
      batchId: string,
      input: { codes: string[]; note: string; documentId: string | null; password: unknown }
    ): Promise<{ record: ReconciliationRecord; batch: BprProduct }> {
      const batchForMeaning = await getBatch(db, batchId);
      const request: SignatureRequest = {
        meaning: `تأیید تطبیق صفحات برگشتی بچ ${batchForMeaning.batchNo}`,
        entityType: 'BATCH',
        entityId: batchId,
      };
      return signedChange(db, actor, input.password, request, {
        // No check of its own before the password: the returned pages are checked in the transaction, as before
        precheck: () => undefined,
        change: async (tx, sign) => {
          const batch = await getBatch(tx, batchId, true);
          const copies = await listIssuances(tx, batchId, true);
          const signingKey = await key();
          const report = reconcilePages({
            issuances: copies,
            codes: input.codes,
            isSignatureValid: (code) => signSerial(signingKey, code.serial) === code.signature,
          });
          if (report.totalPages === 0) throw new MbrWorkflowError('هیچ نسخه صادرشده‌ای برای تطبیق وجود ندارد.');
          if (!report.complete && !input.note.trim()) {
            throw new MbrWorkflowError('تطبیق ناقص است؛ توضیح (مثلاً شماره گزارش انحراف) الزامی است.');
          }
          if (input.documentId) {
            const doc = await tx.query('SELECT 1 FROM batch_documents WHERE id = $1 AND batch_id = $2', [input.documentId, batchId]);
            if (!doc.rows[0]) throw new MbrWorkflowError('فایل اسکن متعلق به این بچ نیست.');
          }
          // Only new QR reconciliations contribute page evidence. Earlier records did not
          // identify which copy was actually returned and cannot safely establish custody.
          const { rows: previous } = await tx.query<{ report: { method?: string; results?: ReconciliationReport['results'] } }>(
            `SELECT report FROM reconciliations WHERE batch_id = $1 AND report->>'method' = 'QR'`,
            [batchId]
          );
          const received = new Map<string, Set<number>>();
          for (const result of [...previous.flatMap((row) => row.report.results ?? []), ...report.results]) {
            if (result.status !== 'OK' || !result.serial || !result.page) continue;
            const serial = result.serial.toUpperCase();
            if (!received.has(serial)) received.set(serial, new Set());
            received.get(serial)!.add(result.page);
          }
          const expectedPages = (copy: Issuance) =>
            copy.pages ?? Array.from({ length: copy.totalPages ?? 0 }, (_, index) => index + 1);
          const missingFor = (copy: Issuance) =>
            expectedPages(copy).filter((page) => !received.get(copy.serial.toUpperCase())?.has(page));
          const returnedCopies = copies.filter((copy) =>
            copy.status === 'ISSUED' && expectedPages(copy).length > 0 && missingFor(copy).length === 0
          );
          const outstandingCopies = copies
            .filter((copy) => copy.status === 'ISSUED' && !returnedCopies.some((returned) => returned.id === copy.id))
            .map((copy) => ({ id: copy.id, serial: copy.serial, missingPages: missingFor(copy) }));
          const storedReport = {
            ...report,
            method: 'QR' as const,
            returnedCopies: returnedCopies.map((copy) => ({ id: copy.id, serial: copy.serial })),
            outstandingCopies,
          };
          const { rows } = await tx.query(
            `INSERT INTO reconciliations (batch_id, complete, total_pages, missing_pages, report, note, document_id, performed_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, performed_at`,
            [
              batchId,
              report.complete,
              report.totalPages,
              report.missingPages,
              JSON.stringify(storedReport),
              input.note.trim() || null,
              input.documentId,
              actor.userId,
            ]
          );
          for (const copy of returnedCopies) {
            await tx.query(`UPDATE issuances SET status = 'RETURNED' WHERE id = $1 AND status = 'ISSUED'`, [copy.id]);
          }
          const returned =
            batch.status === 'IN_PROGRESS' && outstandingCopies.length === 0 && !copies.some((copy) => copy.status === 'PRINTING')
              ? applyTrackingPatch(batch, { returnDateFa: batch.returnDateFa || todayShamsi() })
              : batch;
          const savedBatch = returned === batch ? batch : await updateBatch(tx, returned);
          await appendAudit(tx, actor, {
            action: 'BATCH_RECONCILED',
            entityType: 'BATCH',
            entityId: batchId,
            reason: input.note.trim() || null,
            details: {
              complete: report.complete,
              totalPages: report.totalPages,
              missingPages: report.missingPages,
              returnedCopies: storedReport.returnedCopies,
              outstandingCopies,
              receivedPages: Object.fromEntries([...received].map(([serial, pages]) => [serial, [...pages].sort((a, b) => a - b)])),
              problems: report.results.filter((r) => r.status !== 'OK'),
              documentId: input.documentId,
            },
          });
          // Signed: the page check of the returned record
          await sign(storedReport);
          return {
            record: {
              id: rows[0].id,
              complete: report.complete,
              totalPages: report.totalPages,
              missingPages: report.missingPages,
              report: storedReport,
              note: input.note.trim() || null,
              documentId: input.documentId,
              performedBy: actor.fullName,
              performedAt: rows[0].performed_at.toISOString(),
            },
            batch: savedBatch,
          };
        },
      });
    },
  };
}

export type IssuanceService = ReturnType<typeof createIssuanceService>;

/** Parses and de-duplicates codes sent by a client (scanner input, decoded scan) */
export function normalizeCodes(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && c.length < 200)
    .slice(0, 2000)
    .map((c) => (parsePageCode(c) ? c.toUpperCase() : c));
}
