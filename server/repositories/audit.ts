import type { Role } from '../../src/domain/permissions';
import { createHash } from 'node:crypto';
import { Queryable } from '../db/pool';

export interface Actor {
  userId: string | null;
  username: string;
  fullName: string;
  ip?: string;
  /** Roles of the signed-in user (absent for the system) */
  roles?: Role[];
}

export const SYSTEM_ACTOR: Actor = { userId: null, username: 'system', fullName: 'System' };

export interface AuditEntryInput {
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  details?: unknown;
}

export interface AuditRow {
  id: string;
  at: Date;
  user_id: string | null;
  username: string;
  full_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  details: unknown;
  ip: string | null;
  prev_hash: string;
  hash: string;
}

const GENESIS_HASH = '0'.repeat(64);
/** Any constant works; it only has to be the same for every writer of audit_log */
const AUDIT_LOCK_KEY = 7211002;

/** JSON with object keys sorted recursively: jsonb does not preserve key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function entryHash(prevHash: string, row: Omit<AuditRow, 'id' | 'hash' | 'prev_hash'>): string {
  return sha256(
    prevHash +
      canonicalJson({
        at: row.at.toISOString(),
        userId: row.user_id,
        username: row.username,
        fullName: row.full_name,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        reason: row.reason,
        details: row.details ?? null,
        ip: row.ip,
      })
  );
}

/**
 * Appends one audit entry. Must run inside the caller's transaction so the entry commits
 * (or rolls back) together with the change it records.
 */
export async function appendAudit(tx: Queryable, actor: Actor, entry: AuditEntryInput): Promise<string> {
  // Serialise writers so each entry chains to the true previous one
  await tx.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_LOCK_KEY]);
  const last = await tx.query<{ hash: string }>('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1');
  const prevHash = last.rows[0]?.hash ?? GENESIS_HASH;
  // Millisecond precision so the value read back hashes identically
  const at = new Date(Math.floor(Date.now()));
  const row = {
    at,
    user_id: actor.userId,
    username: actor.username,
    full_name: actor.fullName,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    reason: entry.reason ?? null,
    details: entry.details === undefined ? null : JSON.parse(JSON.stringify(entry.details)),
    ip: actor.ip ?? null,
  };
  const hash = entryHash(prevHash, row);
  const inserted = await tx.query<{ id: string }>(
    `INSERT INTO audit_log
       (at, user_id, username, full_name, action, entity_type, entity_id, reason, details, ip, prev_hash, hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING id`,
    [
      row.at,
      row.user_id,
      row.username,
      row.full_name,
      row.action,
      row.entity_type,
      row.entity_id,
      row.reason,
      row.details === null ? null : JSON.stringify(row.details),
      row.ip,
      prevHash,
      hash,
    ]
  );
  return inserted.rows[0].id;
}

export const AUDIT_VERIFY_BATCH_SIZE = 1000;

/** Recomputes the hash chain in keyset batches; returns the id of the first broken entry, if any. */
export async function verifyAuditChain(
  db: Queryable,
  batchSize = AUDIT_VERIFY_BATCH_SIZE
): Promise<{ ok: boolean; checked: number; brokenAtId?: string }> {
  const limit = Math.max(1, Math.floor(batchSize));
  let lastId = '0';
  let prevHash = GENESIS_HASH;
  let checked = 0;

  while (true) {
    const { rows } = await db.query<AuditRow>(
      'SELECT * FROM audit_log WHERE id > $1::bigint ORDER BY id ASC LIMIT $2',
      [lastId, limit]
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      checked += 1;
      if (row.prev_hash !== prevHash || entryHash(prevHash, row) !== row.hash) {
        return { ok: false, checked, brokenAtId: row.id };
      }
      prevHash = row.hash;
      lastId = row.id;
    }
    if (rows.length < limit) break;
  }
  return { ok: true, checked };
}

/** How long a full check of the chain stands for the dashboard before it is done again */
export const AUDIT_CHECK_MAX_AGE_MS = 10 * 60_000;
type ChainCheck = Awaited<ReturnType<typeof verifyAuditChain>> & { checkedAt: string };
const chainChecks = new WeakMap<Queryable, { last?: ChainCheck; running?: Promise<ChainCheck> }>();

/**
 * The last full check of the chain, with when it was done. The first call waits for one; later
 * calls answer at once, and one older than `maxAgeMs` starts a new full check in the background
 * (the next call has its result). No entry is left out of a check: only its time is reported.
 */
export async function recentAuditChainCheck(db: Queryable, maxAgeMs = AUDIT_CHECK_MAX_AGE_MS): Promise<ChainCheck> {
  let state = chainChecks.get(db);
  if (!state) chainChecks.set(db, (state = {}));
  const run = () =>
    (state.running ??= verifyAuditChain(db)
      .then((r) => (state.last = { ...r, checkedAt: new Date().toISOString() }))
      .finally(() => {
        state.running = undefined;
      }));
  if (!state.last) return run();
  if (Date.now() - Date.parse(state.last.checkedAt) >= maxAgeMs) void run().catch(() => undefined);
  return state.last;
}

export interface AuditQuery {
  entityType?: string;
  entityId?: string;
  userId?: string;
  /**
   * A record as people name it (batch number, request or complaint number, MBR code, or an id):
   * entries of the records in `entityIds`, of the id itself, or whose details carry that number
   */
  record?: { text: string; entityIds: string[] };
  action?: string;
  /** Part of the user name or full name of the person who acted */
  user?: string;
  /** Entries at or after this time */
  from?: Date;
  /** Entries before this time */
  to?: Date;
  limit?: number;
  /** Newest first (the default): the next page holds the entries before this one */
  beforeId?: string;
  /** Oldest first: the next page holds the entries after this one */
  afterId?: string;
  /** Entries skipped before the page (a page further on in the list) */
  offset?: number;
  order?: 'asc' | 'desc';
  /** Only these records' entries, plus the entries not about a line's record (sign-in, users, settings) */
  visibleIds?: string[];
  /** Also the entries of records that no longer exist (a discarded draft, a rejected reprocess): the API division's */
  showRemoved?: boolean;
}

/** Entity types whose entries belong to a production line's record (server/auth/divisions.ts) */
export const LINE_RECORD_TYPES = ['MBR', 'BATCH', 'COMPLAINT', 'CHANGE_REQUEST'];

/** An entry about a record that no longer exists, whose line cannot be told any more */
export const removedRecord = (table = 'audit_log') => `(NOT EXISTS (SELECT 1 FROM mbrs m WHERE m.id = ${table}.entity_id OR m.product_id = ${table}.entity_id)
  AND NOT EXISTS (SELECT 1 FROM batches b WHERE b.id = ${table}.entity_id)
  AND NOT EXISTS (SELECT 1 FROM complaints c WHERE c.id = ${table}.entity_id)
  AND NOT EXISTS (SELECT 1 FROM change_requests r WHERE r.id = ${table}.entity_id))`;

/** Details keys that carry a record's number */
const RECORD_NUMBER_KEYS = ['batchNo', 'requestNo', 'complaintNo', 'code'];

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The WHERE clause and its parameters for the filters of a query */
function auditFilter(q: AuditQuery): { where: string[]; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.entityType) {
    params.push(q.entityType);
    where.push(`entity_type = $${params.length}`);
  }
  if (q.entityId) {
    params.push(q.entityId);
    where.push(`entity_id = $${params.length}`);
  }
  if (q.userId) {
    params.push(q.userId);
    where.push(`user_id = $${params.length}`);
  }
  if (q.record) {
    params.push(q.record.entityIds);
    const ids = `$${params.length}::text[]`;
    params.push(q.record.text);
    const text = `$${params.length}`;
    const numbers = RECORD_NUMBER_KEYS.map((k) => `upper(details->>'${k}') = upper(${text})`).join(' OR ');
    where.push(`(entity_id = ANY(${ids}) OR entity_id = ${text} OR ${numbers})`);
  }
  if (q.action) {
    params.push(q.action);
    where.push(`action = $${params.length}`);
  }
  if (q.user) {
    params.push(likePattern(q.user));
    where.push(`(username ILIKE $${params.length} OR full_name ILIKE $${params.length})`);
  }
  if (q.from) {
    params.push(q.from);
    where.push(`at >= $${params.length}`);
  }
  if (q.to) {
    params.push(q.to);
    where.push(`at < $${params.length}`);
  }
  if (q.beforeId) {
    params.push(q.beforeId);
    where.push(`id < $${params.length}`);
  }
  if (q.afterId) {
    params.push(q.afterId);
    where.push(`id > $${params.length}`);
  }
  if (q.visibleIds) {
    params.push(LINE_RECORD_TYPES);
    params.push(q.visibleIds);
    where.push(`(entity_type <> ALL($${params.length - 1}) OR entity_id = ANY($${params.length})${q.showRemoved ? ` OR ${removedRecord()}` : ''})`);
  }
  return { where, params };
}

export async function listAudit(db: Queryable, q: AuditQuery): Promise<AuditRow[]> {
  const { where, params } = auditFilter(q);
  params.push(Math.min(Math.max(q.limit ?? 100, 1), 500));
  const limit = `$${params.length}`;
  params.push(Math.max(Math.floor(q.offset ?? 0), 0));
  const direction = q.order === 'asc' ? 'ASC' : 'DESC';
  const { rows } = await db.query<AuditRow>(
    `SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY id ${direction} LIMIT ${limit} OFFSET $${params.length}`,
    params
  );
  return rows;
}

/** How many entries the filters of a query select (for page numbers) */
export async function countAudit(db: Queryable, q: AuditQuery): Promise<number> {
  const { where, params } = auditFilter(q);
  const { rows } = await db.query<{ n: string }>(
    `SELECT count(*) AS n FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`,
    params
  );
  return Number(rows[0].n);
}
