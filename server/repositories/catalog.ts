import { BprProduct, MasterBatchRecord } from '../../src/types/bpr';
import { getFormCodes } from '../services/settings';
import { Queryable } from '../db/pool';

export class ConcurrencyError extends Error {}
export class NotFoundError extends Error {}

interface DocRow<T> {
  content: T;
  row_version: number;
}

function withVersion<T extends object>(row: DocRow<T>): T & { rowVersion: number } {
  return { ...row.content, rowVersion: row.row_version };
}

/** Strips the transport-only field before storing */
function stripVersion<T extends { rowVersion?: number }>(doc: T): Omit<T, 'rowVersion'> {
  const { rowVersion: _ignored, ...rest } = doc;
  return rest;
}

export async function listMbrs(db: Queryable): Promise<MasterBatchRecord[]> {
  const { rows } = await db.query<DocRow<MasterBatchRecord>>(
    'SELECT content, row_version FROM mbrs ORDER BY product_id, version'
  );
  return rows.map(withVersion);
}

/** Lightweight scalar fields extracted without deserializing full recipe JSONB blobs */
export interface MbrMetadata {
  id: string;
  productId: string;
  version: number;
  unitId: MasterBatchRecord['unitId'];
  code: string;
  nameFa: string;
  reprocessOfProductId?: string;
  blendOfProductId?: string;
}

interface MbrMetadataRow {
  id: string;
  product_id: string;
  version: number;
  unit_id: MasterBatchRecord['unitId'];
  code: string;
  name_fa: string;
  reprocess_of_product_id: string | null;
  blend_of_product_id: string | null;
}

const toMbrMetadata = (r: MbrMetadataRow): MbrMetadata => ({
  id: r.id,
  productId: r.product_id,
  version: r.version,
  unitId: r.unit_id,
  code: r.code,
  nameFa: r.name_fa,
  ...(r.reprocess_of_product_id ? { reprocessOfProductId: r.reprocess_of_product_id } : {}),
  ...(r.blend_of_product_id ? { blendOfProductId: r.blend_of_product_id } : {}),
});

const MBR_METADATA_SELECT = `
  SELECT id,
         product_id,
         version,
         content->>'unitId' AS unit_id,
         content->>'code' AS code,
         content->>'nameFa' AS name_fa,
         content->>'reprocessOfProductId' AS reprocess_of_product_id,
         content->>'blendOfProductId' AS blend_of_product_id
    FROM mbrs`;

export async function productExists(db: Queryable, productId: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM mbrs WHERE product_id = $1 LIMIT 1', [productId]);
  return rows.length > 0;
}

export async function findMbrByCode(db: Queryable, code: string): Promise<{ code: string; nameFa: string } | undefined> {
  const { rows } = await db.query<{ code: string; name_fa: string }>(
    `SELECT content->>'code' AS code, content->>'nameFa' AS name_fa
       FROM mbrs
      WHERE upper(btrim(content->>'code')) = upper(btrim($1))
      LIMIT 1`,
    [code]
  );
  return rows[0] ? { code: rows[0].code, nameFa: rows[0].name_fa } : undefined;
}

export async function getProductMbrMetadata(db: Queryable, productId: string): Promise<MbrMetadata[]> {
  const { rows } = await db.query<MbrMetadataRow>(
    `${MBR_METADATA_SELECT} WHERE product_id = $1 ORDER BY version`,
    [productId]
  );
  return rows.map(toMbrMetadata);
}

export async function listMbrMetadata(db: Queryable): Promise<MbrMetadata[]> {
  const { rows } = await db.query<MbrMetadataRow>(`${MBR_METADATA_SELECT} ORDER BY product_id, version`);
  return rows.map(toMbrMetadata);
}

/** Recipe content of an MBR version (about 22 KB of its ~23); left out of the catalog list and loaded when it is opened */
export const MBR_CONTENT_FIELDS = ['bomItems', 'manufacturingSteps', 'packagingMaterials', 'ipqcTests', 'reconciliationRows', 'finalPackContainers', 'extraForms', 'fixedPages'] as const;

/** Every MBR version without its recipe content, so the catalog does not grow with each version; `units`: only those lines */
export async function listMbrSummaries(db: Queryable, units?: string[]): Promise<MasterBatchRecord[]> {
  const n = MBR_CONTENT_FIELDS.length;
  const { rows } = await db.query<DocRow<MasterBatchRecord>>(
    `SELECT content ${MBR_CONTENT_FIELDS.map((_, i) => `- $${i + 1}::text`).join(' ')} AS content, row_version
       FROM mbrs ${units ? `WHERE content->>'unitId' = ANY($${n + 1})` : ''} ORDER BY product_id, version`,
    units ? [...MBR_CONTENT_FIELDS, units] : [...MBR_CONTENT_FIELDS]
  );
  return rows.map((row) => ({ ...withVersion(row), summary: true as const }));
}

/**
 * Recipe and form content of a batch; left out of the catalog list and loaded when a batch is opened.
 * The `summary` column of `batches` leaves out the same fields (migration 014): change both together.
 */
export const BATCH_CONTENT_FIELDS = [
  'bomItems',
  'manufacturingSteps',
  'packagingMaterials',
  'ipqcTests',
  'reconciliationRows',
  'finalPackContainers',
  'digitalData',
  'extraForms',
  'fixedPages',
] as const;

/**
 * Every batch without its recipe and form content (about 2 KB instead of ~25 KB each), newest
 * first, as JSON text made by PostgreSQL from the stored summaries: thousands of batches are sent
 * without being parsed and serialised again here.
 */
export async function batchSummariesJson(db: Queryable, units?: string[]): Promise<string> {
  const { rows } = await db.query<{ json: string }>(
    `SELECT coalesce(json_agg(summary || jsonb_build_object('rowVersion', row_version, 'summary', true) ORDER BY created_at DESC, id), '[]')::text AS json
       FROM batches ${units ? `WHERE summary->>'unitId' = ANY($1)` : ''}`,
    units ? [units] : []
  );
  return rows[0].json;
}

export async function listBatches(db: Queryable): Promise<BprProduct[]> {
  const { rows } = await db.query<DocRow<BprProduct>>(
    'SELECT content, row_version FROM batches ORDER BY created_at DESC, id'
  );
  return rows.map(withVersion);
}

/** Loads (and row-locks, inside a transaction) all versions of a product */
export async function lockProductMbrs(tx: Queryable, productId: string): Promise<MasterBatchRecord[]> {
  const { rows } = await tx.query<DocRow<MasterBatchRecord>>(
    'SELECT content, row_version FROM mbrs WHERE product_id = $1 ORDER BY version FOR UPDATE',
    [productId]
  );
  return rows.map(withVersion);
}

export async function getMbr(db: Queryable, id: string, lock = false): Promise<MasterBatchRecord> {
  const { rows } = await db.query<DocRow<MasterBatchRecord>>(
    `SELECT content, row_version FROM mbrs WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [id]
  );
  if (!rows[0]) throw new NotFoundError('نسخه MBR یافت نشد.');
  return withVersion(rows[0]);
}

export async function insertMbr(tx: Queryable, mbr: MasterBatchRecord, userId: string | null): Promise<MasterBatchRecord> {
  const content = stripVersion(mbr);
  await tx.query(
    `INSERT INTO mbrs (id, product_id, version, status, content, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [mbr.id, mbr.productId, mbr.version, mbr.status, JSON.stringify(content), userId]
  );
  return { ...content, rowVersion: 1 } as MasterBatchRecord;
}

/**
 * Writes a changed MBR. With `expectedRowVersion`, fails with ConcurrencyError when someone
 * else saved the record in the meantime.
 */
export async function updateMbr(
  tx: Queryable,
  mbr: MasterBatchRecord,
  opts: { expectedRowVersion?: number; submittedBy?: string; approvedBy?: string } = {}
): Promise<MasterBatchRecord> {
  const content = stripVersion(mbr);
  const params: unknown[] = [mbr.id, mbr.status, JSON.stringify(content), opts.submittedBy ?? null, opts.approvedBy ?? null];
  let versionCheck = '';
  if (opts.expectedRowVersion !== undefined) {
    params.push(opts.expectedRowVersion);
    versionCheck = `AND row_version = $${params.length}`;
  }
  const { rows } = await tx.query<{ row_version: number }>(
    `UPDATE mbrs SET status = $2, content = $3,
            submitted_by = COALESCE($4, submitted_by),
            approved_by = COALESCE($5, approved_by),
            row_version = row_version + 1, updated_at = now()
      WHERE id = $1 ${versionCheck}
      RETURNING row_version`,
    params
  );
  if (!rows[0]) {
    throw new ConcurrencyError('این سند هم‌زمان توسط کاربر دیگری تغییر کرده است. صفحه را به‌روز کنید.');
  }
  return { ...content, rowVersion: rows[0].row_version } as MasterBatchRecord;
}

export async function getBatch(db: Queryable, id: string, lock = false): Promise<BprProduct> {
  const { rows } = await db.query<DocRow<BprProduct>>(
    `SELECT content, row_version FROM batches WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [id]
  );
  if (!rows[0]) throw new NotFoundError('بچ یافت نشد.');
  return withVersion(rows[0]);
}

export async function insertBatch(tx: Queryable, batch: BprProduct, userId: string | null): Promise<BprProduct> {
  // The batch keeps the form codes it is issued with, so later corrections do not change its reprints
  const content = stripVersion(batch.formCodes ? batch : { ...batch, formCodes: await getFormCodes(tx) });
  await tx.query(
    `INSERT INTO batches (id, product_id, mbr_id, batch_no, status, content, issued_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [batch.id, batch.productId, batch.mbrId, batch.batchNo, batch.status, JSON.stringify(content), userId]
  );
  return { ...content, rowVersion: 1 } as BprProduct;
}

export async function updateBatch(
  tx: Queryable,
  batch: BprProduct,
  expectedRowVersion?: number
): Promise<BprProduct> {
  const content = stripVersion(batch);
  const params: unknown[] = [batch.id, batch.batchNo, batch.status, JSON.stringify(content)];
  let versionCheck = '';
  if (expectedRowVersion !== undefined) {
    params.push(expectedRowVersion);
    versionCheck = `AND row_version = $${params.length}`;
  }
  const { rows } = await tx.query<{ row_version: number }>(
    `UPDATE batches SET batch_no = $2, status = $3, content = $4,
            row_version = row_version + 1, updated_at = now()
      WHERE id = $1 ${versionCheck}
      RETURNING row_version`,
    params
  );
  if (!rows[0]) {
    throw new ConcurrencyError('این بچ هم‌زمان توسط کاربر دیگری تغییر کرده است. صفحه را به‌روز کنید.');
  }
  return { ...content, rowVersion: rows[0].row_version } as BprProduct;
}

/** A batch by its number (case-insensitive), row-locked inside a transaction */
export async function getBatchByNo(db: Queryable, batchNo: string): Promise<BprProduct> {
  const { rows } = await db.query<DocRow<BprProduct>>(
    'SELECT content, row_version FROM batches WHERE upper(batch_no) = upper($1) FOR UPDATE',
    [batchNo]
  );
  if (!rows[0]) throw new NotFoundError(`بچ ${batchNo} یافت نشد.`);
  return withVersion(rows[0]);
}

export async function listBatchNumbers(db: Queryable): Promise<BprProduct[]> {
  // Minimal shape needed for duplicate checks
  const { rows } = await db.query<{ id: string; batch_no: string }>('SELECT id, batch_no FROM batches');
  return rows.map((r) => ({ id: r.id, batchNo: r.batch_no }) as BprProduct);
}
