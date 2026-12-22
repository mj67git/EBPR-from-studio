import { ChangeRequest } from '../../src/domain/changeRequest';
import { Queryable } from '../db/pool';
import { ConcurrencyError, NotFoundError } from './catalog';

interface Row {
  content: ChangeRequest;
  row_version: number;
}

const withVersion = (row: Row): ChangeRequest => ({ ...row.content, rowVersion: row.row_version });

function stripVersion(request: ChangeRequest): Omit<ChangeRequest, 'rowVersion'> {
  const { rowVersion: _ignored, ...rest } = request;
  return rest;
}

export async function listChangeRequests(db: Queryable): Promise<ChangeRequest[]> {
  const { rows } = await db.query<Row>('SELECT content, row_version FROM change_requests ORDER BY shamsi_year DESC, seq DESC');
  return rows.map(withVersion);
}

export async function getChangeRequest(db: Queryable, id: string, lock = false): Promise<ChangeRequest> {
  const { rows } = await db.query<Row>(
    `SELECT content, row_version FROM change_requests WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [id]
  );
  if (!rows[0]) throw new NotFoundError('درخواست تغییر یافت نشد.');
  return withVersion(rows[0]);
}

/** The request a version was opened on, if any */
export async function findChangeRequestByMbr(db: Queryable, mbrId: string): Promise<ChangeRequest | null> {
  const { rows } = await db.query<Row>('SELECT content, row_version FROM change_requests WHERE mbr_id = $1 FOR UPDATE', [mbrId]);
  return rows[0] ? withVersion(rows[0]) : null;
}

/** Next sequence number of a Shamsi year; call inside the transaction that inserts */
export async function nextChangeRequestSeq(tx: Queryable, shamsiYear: number): Promise<number> {
  await tx.query('SELECT pg_advisory_xact_lock(7211003, $1)', [shamsiYear]);
  const { rows } = await tx.query<{ n: number }>(
    'SELECT COALESCE(max(seq), 0) + 1 AS n FROM change_requests WHERE shamsi_year = $1',
    [shamsiYear]
  );
  return Number(rows[0].n);
}

export async function insertChangeRequest(
  tx: Queryable,
  request: ChangeRequest,
  numbering: { shamsiYear: number; seq: number },
  userId: string | null
): Promise<ChangeRequest> {
  const content = stripVersion(request);
  await tx.query(
    `INSERT INTO change_requests (id, request_no, shamsi_year, seq, status, product_id, mbr_id, content, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      request.id,
      request.requestNo,
      numbering.shamsiYear,
      numbering.seq,
      request.status,
      request.productId ?? request.createdProductId ?? null,
      request.mbrId ?? null,
      JSON.stringify(content),
      userId,
    ]
  );
  return { ...content, rowVersion: 1 };
}

export async function updateChangeRequest(
  tx: Queryable,
  request: ChangeRequest,
  expectedRowVersion?: number
): Promise<ChangeRequest> {
  const content = stripVersion(request);
  const params: unknown[] = [
    request.id,
    request.status,
    request.productId ?? request.createdProductId ?? null,
    request.mbrId ?? null,
    JSON.stringify(content),
  ];
  let versionCheck = '';
  if (expectedRowVersion !== undefined) {
    params.push(expectedRowVersion);
    versionCheck = `AND row_version = $${params.length}`;
  }
  const { rows } = await tx.query<{ row_version: number }>(
    `UPDATE change_requests SET status = $2, product_id = $3, mbr_id = $4, content = $5,
            row_version = row_version + 1, updated_at = now()
      WHERE id = $1 ${versionCheck}
      RETURNING row_version`,
    params
  );
  if (!rows[0]) throw new ConcurrencyError('این درخواست هم‌زمان توسط کاربر دیگری تغییر کرده است. صفحه را به‌روز کنید.');
  return { ...content, rowVersion: rows[0].row_version };
}
