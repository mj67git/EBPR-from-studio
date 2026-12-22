import { createHash, randomBytes } from 'node:crypto';
import { Queryable } from '../db/pool';
import { UserRow } from '../repositories/users';

export const SESSION_COOKIE = 'bpr_session';

export interface SessionConfig {
  /** Inactivity timeout (Annex 11 §12: automatic logoff) */
  idleTimeoutMinutes: number;
  /** Absolute lifetime regardless of activity */
  maxLifetimeHours: number;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Queryable, userId: string, config: SessionConfig): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(hours => $3))`,
    [hashToken(token), userId, config.maxLifetimeHours]
  );
  return token;
}

/**
 * Returns the active user for a session token and refreshes its activity time, or undefined
 * when the session is unknown, expired, idle too long or the user was deactivated.
 */
export async function resolveSession(
  db: Queryable,
  token: string,
  config: SessionConfig
): Promise<UserRow | undefined> {
  const { rows } = await db.query<UserRow>(
    `UPDATE sessions s SET last_seen_at = now()
       FROM users u
      WHERE s.token_hash = $1
        AND s.user_id = u.id
        AND u.is_active
        AND s.expires_at > now()
        AND s.last_seen_at > now() - make_interval(mins => $2)
     RETURNING u.*`,
    [hashToken(token), config.idleTimeoutMinutes]
  );
  return rows[0];
}

export async function deleteSession(db: Queryable, token: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

export async function deleteUserSessions(db: Queryable, userId: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

export async function purgeExpiredSessions(db: Queryable, config: SessionConfig): Promise<void> {
  await db.query(
    `DELETE FROM sessions WHERE expires_at < now() OR last_seen_at < now() - make_interval(mins => $1)`,
    [config.idleTimeoutMinutes]
  );
}
