import { createHash } from 'node:crypto';
import { applyHeaderPatch, applyTrackingPatch } from '../../src/domain/batch';
import { batchNumbersInRange, canIssueBatchRange } from '../../src/domain/batchNumber';
import { issueBatchFromMbr, MbrWorkflowError } from '../../src/domain/mbr';
import { BatchIssueHeader, BatchRangeIssue, BprProduct, MasterBatchRecord } from '../../src/types/bpr';
import { createPelletLots } from '../../src/domain/pellet';
import { formatGregorianDate, formatShamsiDate, jalaliToGregorian } from '../../src/utils/shamsiDate';
import { Db, Queryable, withTransaction } from '../db/pool';
import { Actor, appendAudit } from '../repositories/audit';
import {
  getBatch,
  getMbr,
  ConcurrencyError,
  insertBatch,
  listBatchNumbers,
  updateBatch,
} from '../repositories/catalog';
import { hasIssuedCopy } from './issuance';
import { changedOnly } from './catalogHelpers';

async function auditIssuedBatch(tx: Queryable, actor: Actor, mbr: MasterBatchRecord, saved: BprProduct) {
  await appendAudit(tx, actor, {
    action: 'BATCH_ISSUED',
    entityType: 'BATCH',
    entityId: saved.id,
    details: {
      batchNo: saved.batchNo,
      mbrId: mbr.id,
      mbrVersion: mbr.version,
      batchSize: saved.batchSize,
      ...(saved.mixedLots ? { mixedLots: saved.mixedLots } : {}),
    },
  });
}

/** Issued batch records: issue, lots, header and tracking edits, print record */
export function createBatchService(db: Db) {
  return {
    async issueBatch(actor: Actor, mbrId: string, header: BatchIssueHeader): Promise<BprProduct> {
      return withTransaction(db, async (tx) => {
        const mbr = await getMbr(tx, mbrId, true);
        const batch = issueBatchFromMbr(mbr, header, await listBatchNumbers(tx));
        const saved = await insertBatch(tx, batch, actor.userId);
        await auditIssuedBatch(tx, actor, mbr, saved);
        return saved;
      });
    },

    async issueBatchRange(actor: Actor, mbrId: string, header: BatchIssueHeader, range: BatchRangeIssue): Promise<BprProduct[]> {
      return withTransaction(db, async (tx) => {
        const mbr = await getMbr(tx, mbrId, true);
        // The MBR lock serializes both issuance and receipt lookup for this key.
        const receiptKey = [mbrId, actor.userId, range.requestId];
        const hash = createHash('sha256').update(JSON.stringify([header, range.firstBatchNo, range.lastBatchNo, range.previousBatches])).digest('hex');
        if (range.requestId) {
          const { rows } = await tx.query<{ payload_hash: string; batch_ids: string[] }>(
            'SELECT payload_hash, batch_ids FROM batch_range_receipts WHERE mbr_id=$1 AND user_id=$2 AND request_id=$3', receiptKey
          );
          if (rows[0]) {
            if (rows[0].payload_hash !== hash) throw new ConcurrencyError('این شناسهٔ درخواست قبلاً برای مشخصات دیگری ثبت شده است.');
            const records = await tx.query<{ batch: BprProduct }>(
              `SELECT content || jsonb_build_object('rowVersion', row_version) AS batch FROM batches
               WHERE id = ANY($1::text[]) ORDER BY array_position($1::text[], id)`, [rows[0].batch_ids]
            );
            if (records.rowCount !== rows[0].batch_ids.length) throw new ConcurrencyError('بعضی از بچ‌های این درخواست دیگر در دسترس نیستند.');
            return records.rows.map(row => row.batch);
          }
        }
        if (!canIssueBatchRange(mbr)) throw new MbrWorkflowError('صدور گروهی فقط برای بچ عادی از نسخهٔ لازم‌الاجرای MBR مجاز است.');
        if (!(header.batchSizeNumeric > 0)) throw new MbrWorkflowError('سایز هر بچ باید بزرگ‌تر از صفر باشد.');
        const result = batchNumbersInRange(range.firstBatchNo, range.lastBatchNo, mbr.code, header.issueDateFa);
        if (!result.numbers) throw new MbrWorkflowError(result.error);
        const { numbers, date: { jy, jm, jd } } = result;
        if (numbers.length !== range.previousBatches.length) throw new MbrWorkflowError('فهرست بچ‌های قبلی باید با بازهٔ شماره‌ها هم‌خوان باشد.');
        const { rows } = await tx.query<{ number: string }>(
          'SELECT upper(batch_no) AS number FROM batches WHERE upper(batch_no) = ANY($1::text[])', [numbers]
        );
        const taken = new Set(rows.map(row => row.number));
        const duplicates = numbers.filter((number) => taken.has(number));
        if (duplicates.length) throw new ConcurrencyError(`شماره‌های زیر قبلاً صادر شده‌اند: ${duplicates.join('، ')}`);
        const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
        const common = { ...header, issueDateFa: formatShamsiDate(jy, jm, jd), issueDateEn: formatGregorianDate(gy, gm, gd), shamsiYear: String(jy) };
        const saved: BprProduct[] = [];
        for (const [index, batchNo] of numbers.entries()) {
          // The range is unique and was checked against all existing numbers above; the unique index covers concurrent writes.
          const batch = issueBatchFromMbr(mbr, { ...common, batchNo, previousProductNameAndBatch: range.previousBatches[index].trim() }, []);
          try {
            saved.push(await insertBatch(tx, batch, actor.userId));
          } catch (error) {
            if ((error as { constraint?: string }).constraint === 'batches_batch_no_key') {
              throw new ConcurrencyError(`شماره بچ ${batchNo} هم‌زمان صادر شده است. هیچ بچی از این درخواست ثبت نشد.`);
            }
            throw error;
          }
        }
        for (const batch of saved) await auditIssuedBatch(tx, actor, mbr, batch);
        if (range.requestId) {
          await tx.query(
            'INSERT INTO batch_range_receipts(mbr_id,user_id,request_id,payload_hash,batch_ids) VALUES ($1,$2,$3,$4,$5)',
            [...receiptKey, hash, saved.map(batch => batch.id)]
          );
        }
        return saved;
      });
    },

    /** Pellet production: the lots of one lot group (OPP5081341 … OPP5081344), issued together */
    async issueLots(actor: Actor, mbrId: string, header: BatchIssueHeader, lotCount: number): Promise<BprProduct[]> {
      return withTransaction(db, async (tx) => {
        const mbr = await getMbr(tx, mbrId, true);
        const lots = createPelletLots({ mbr, header, lotCount, existingBatches: await listBatchNumbers(tx) });
        const saved: BprProduct[] = [];
        for (const lot of lots) saved.push(await insertBatch(tx, lot, actor.userId));
        for (const lot of saved) {
          await appendAudit(tx, actor, {
            action: 'BATCH_ISSUED',
            entityType: 'BATCH',
            entityId: lot.id,
            details: {
              batchNo: lot.batchNo,
              mbrId,
              mbrVersion: mbr.version,
              batchSize: lot.batchSize,
              lotGroupNo: lot.lotGroupNo,
              lot: `${lot.lotIndex}/${lot.lotCount}`,
            },
          });
        }
        return saved;
      });
    },

    async updateBatchHeader(
      actor: Actor,
      batchId: string,
      expectedRowVersion: number,
      patch: Record<string, unknown>,
      reason: string
    ): Promise<BprProduct> {
      return withTransaction(db, async (tx) => {
        const current = await getBatch(tx, batchId, true);
        const next = applyHeaderPatch(current, patch, await listBatchNumbers(tx));
        const diff = changedOnly(current, next);
        if (diff.length === 0) return current;
        if (!reason.trim()) throw new MbrWorkflowError('ثبت دلیل تغییر مشخصات بچ الزامی است.');
        // The printed copy in production must match the record
        if (await hasIssuedCopy(tx, batchId)) {
          throw new MbrWorkflowError('پس از صدور نسخه کنترل‌شده، مشخصات بچ قابل اصلاح نیست.');
        }
        const saved = await updateBatch(tx, next, expectedRowVersion);
        await appendAudit(tx, actor, {
          action: 'BATCH_HEADER_UPDATED',
          entityType: 'BATCH',
          entityId: batchId,
          reason,
          details: { batchNo: saved.batchNo, changes: diff },
        });
        return saved;
      });
    },

    async updateBatchTracking(
      actor: Actor,
      batchId: string,
      patch: Record<string, unknown>,
      expectedRowVersion: number
    ): Promise<BprProduct> {
      return withTransaction(db, async (tx) => {
        const current = await getBatch(tx, batchId, true);
        if (current.rowVersion !== expectedRowVersion) throw new ConcurrencyError('این بچ هم‌زمان ویرایش شده است.');
        const next = applyTrackingPatch(current, patch);
        const diff = changedOnly(current, next);
        if (diff.length === 0) return current;
        // A visual batch hand-over does not identify which printed copies came back.
        // Check the physical copy register at the archive transition, under the batch lock.
        if (current.status !== 'ARCHIVED' && next.status === 'ARCHIVED') {
          const openCopy = await tx.query(
            `SELECT 1 FROM issuances WHERE batch_id = $1 AND status IN ('PRINTING', 'ISSUED') LIMIT 1`,
            [batchId]
          );
          if (openCopy.rows[0]) {
            throw new MbrWorkflowError('تا تطبیق تمام نسخه‌های چاپی باز، بایگانی امکان‌پذیر نیست.');
          }
        }
        // A batch with copies in production returns through page reconciliation
        if (current.status === 'IN_PROGRESS' && next.status !== 'IN_PROGRESS') {
          const outstanding = await tx.query(
            `SELECT 1 FROM issuances WHERE batch_id = $1 AND status = 'ISSUED' LIMIT 1`,
            [batchId]
          );
          if (outstanding.rows[0]) {
            throw new MbrWorkflowError('برگشت این بچ باید از طریق «تطبیق صفحات برگشتی» ثبت شود.');
          }
        }
        const saved = await updateBatch(tx, next);
        await appendAudit(tx, actor, {
          action: 'BATCH_TRACKING_UPDATED',
          entityType: 'BATCH',
          entityId: batchId,
          details: { batchNo: saved.batchNo, changes: diff },
        });
        return saved;
      });
    },

    async recordPrint(
      actor: Actor,
      entity: { type: 'BATCH' | 'MBR'; id: string; label: string },
      totalPages: number
    ): Promise<void> {
      await withTransaction(db, (tx) =>
        appendAudit(tx, actor, {
          action: entity.type === 'BATCH' ? 'BATCH_PDF_GENERATED' : 'MBR_SPECIMEN_PDF_GENERATED',
          entityType: entity.type,
          entityId: entity.id,
          details: { label: entity.label, totalPages },
        })
      );
    },
  };
}
