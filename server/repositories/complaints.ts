import { Complaint } from '../../src/domain/complaint';
import { Queryable } from '../db/pool';
import { ConcurrencyError, NotFoundError } from './catalog';

interface Row {
  content: Complaint;
  row_version: number;
}

const withVersion = (row: Row): Complaint => ({ ...row.content, rowVersion: row.row_version });

function stripVersion(complaint: Complaint): Omit<Complaint, 'rowVersion'> {
  const { rowVersion: _ignored, ...rest } = complaint;
  return rest;
}

export async function listComplaints(db: Queryable): Promise<Complaint[]> {
  const { rows } = await db.query<Row>('SELECT content, row_version FROM complaints ORDER BY shamsi_year DESC, seq DESC');
  return rows.map(withVersion);
}

export async function getComplaint(db: Queryable, id: string, lock = false): Promise<Complaint> {
  const { rows } = await db.query<Row>(`SELECT content, row_version FROM complaints WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw new NotFoundError('شکایت یافت نشد.');
  return withVersion(rows[0]);
}

/** Next sequence number of a Shamsi year; call inside the transaction that inserts */
export async function nextComplaintSeq(tx: Queryable, shamsiYear: number): Promise<number> {
  await tx.query('SELECT pg_advisory_xact_lock(7211006, $1)', [shamsiYear]);
  const { rows } = await tx.query<{ n: number }>('SELECT COALESCE(max(seq), 0) + 1 AS n FROM complaints WHERE shamsi_year = $1', [
    shamsiYear,
  ]);
  return Number(rows[0].n);
}

export async function insertComplaint(
  tx: Queryable,
  complaint: Complaint,
  numbering: { shamsiYear: number; seq: number },
  userId: string | null
): Promise<Complaint> {
  const content = stripVersion(complaint);
  await tx.query(
    `INSERT INTO complaints (id, complaint_no, shamsi_year, seq, status, batch_id, content, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      complaint.id,
      complaint.complaintNo,
      numbering.shamsiYear,
      numbering.seq,
      complaint.status,
      complaint.batchId ?? null,
      JSON.stringify(content),
      userId,
    ]
  );
  return { ...content, rowVersion: 1 };
}

export async function updateComplaint(tx: Queryable, complaint: Complaint, expectedRowVersion?: number): Promise<Complaint> {
  const content = stripVersion(complaint);
  const params: unknown[] = [complaint.id, complaint.status, complaint.batchId ?? null, JSON.stringify(content)];
  let versionCheck = '';
  if (expectedRowVersion !== undefined) {
    params.push(expectedRowVersion);
    versionCheck = `AND row_version = $${params.length}`;
  }
  const { rows } = await tx.query<{ row_version: number }>(
    `UPDATE complaints SET status = $2, batch_id = $3, content = $4, row_version = row_version + 1, updated_at = now()
      WHERE id = $1 ${versionCheck}
      RETURNING row_version`,
    params
  );
  if (!rows[0]) throw new ConcurrencyError('این شکایت هم‌زمان توسط کاربر دیگری تغییر کرده است. صفحه را به‌روز کنید.');
  return { ...content, rowVersion: rows[0].row_version };
}
