import { verifyPassword } from '../auth/passwords';
import { Db, DbClient, Queryable, withTransaction } from '../db/pool';
import { HttpError } from '../errors';
import { Actor, appendAudit, canonicalJson, sha256 } from '../repositories/audit';
import { findUserById } from '../repositories/users';

export interface SignatureRequest {
  meaning: string;
  entityType: string;
  entityId: string;
}

/**
 * Re-authenticates the signer (21 CFR 11.200: password re-entry at each signing). Runs outside
 * the business transaction so that failed attempts are still recorded in the audit trail.
 */
export async function verifySigner(db: Db, actor: Actor, password: unknown, request: SignatureRequest): Promise<void> {
  const user = actor.userId ? await findUserById(db, actor.userId) : undefined;
  const ok = !!user && typeof password === 'string' && (await verifyPassword(password, user.password_hash));
  if (!ok) {
    await withTransaction(db, (tx) =>
      appendAudit(tx, actor, {
        action: 'E_SIGNATURE_FAILED',
        entityType: request.entityType,
        entityId: request.entityId,
        reason: request.meaning,
      })
    );
    throw new HttpError(401, 'رمز عبور امضای الکترونیکی نادرست است.', 'INVALID_SIGNATURE');
  }
}

/**
 * Records a verified signature (signer, meaning, time, hash of the signed content) linked to
 * an audit entry, inside the caller's transaction: it exists only if the signed change commits.
 */
export async function recordSignature(
  tx: Queryable,
  actor: Actor,
  request: SignatureRequest,
  signedContent: unknown
): Promise<void> {
  const contentHash = sha256(canonicalJson(signedContent));
  const auditId = await appendAudit(tx, actor, {
    action: 'E_SIGNATURE',
    entityType: request.entityType,
    entityId: request.entityId,
    reason: request.meaning,
    details: { contentHash },
  });
  await tx.query(
    `INSERT INTO signatures (user_id, full_name, meaning, entity_type, entity_id, content_hash, audit_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [actor.userId, actor.fullName, request.meaning, request.entityType, request.entityId, contentHash, auditId]
  );
}

/**
 * A change confirmed by an electronic signature (21 CFR Part 11), in the order every signed action
 * follows:
 * 1. `precheck`: the action's own rules, before the password, so a refused action is not recorded
 *    as a failed signature
 * 2. the signer re-enters the password, checked outside the transaction so a failed attempt stays
 *    in the audit trail (verifySigner)
 * 3. `change` runs in one transaction and signs exactly once with `sign(content)`, where its order
 *    of writes needs the signature (after its audit entry, or before a delete); a change that does
 *    not sign, or signs twice, is rolled back whole
 * What is signed is the action's choice, stated where it calls `sign`.
 */
export async function signedChange<T>(
  db: Db,
  actor: Actor,
  password: unknown,
  request: SignatureRequest,
  steps: {
    precheck: () => unknown;
    change: (tx: DbClient, sign: (signedContent: unknown) => Promise<void>) => Promise<T>;
  }
): Promise<T> {
  await steps.precheck();
  await verifySigner(db, actor, password, request);
  return withTransaction(db, async (tx) => {
    let signatures = 0;
    const result = await steps.change(tx, async (content) => {
      if (++signatures > 1) throw new Error(`«${request.meaning}» was signed twice.`);
      await recordSignature(tx, actor, request, content);
    });
    if (signatures !== 1) throw new Error(`«${request.meaning}» changed without its signature.`);
    return result;
  });
}

export interface SignatureRow {
  id: string;
  full_name: string;
  meaning: string;
  signed_at: Date;
  content_hash: string;
}

export async function listSignatures(db: Queryable, entityType: string, entityId: string): Promise<SignatureRow[]> {
  const { rows } = await db.query<SignatureRow>(
    `SELECT id, full_name, meaning, signed_at, content_hash FROM signatures
      WHERE entity_type = $1 AND entity_id = $2 ORDER BY signed_at`,
    [entityType, entityId]
  );
  return rows;
}
