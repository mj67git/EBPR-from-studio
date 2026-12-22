import { ALL_ROLES, Role } from '../../src/domain/permissions';
import type { PublicUser } from '../../src/api/types';
import { Queryable } from '../db/pool';

export type { PublicUser };

export interface UserRow {
  id: string;
  username: string;
  full_name: string;
  job_title: string;
  roles: Role[];
  password_hash: string;
  must_change_password: boolean;
  is_active: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  password_changed_at: Date;
  created_at: Date;
  updated_at: Date;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    jobTitle: row.job_title,
    // A role since removed from the app (the inspector) is left out
    roles: sanitizeRoles(row.roles),
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lockedUntil: row.locked_until && row.locked_until > new Date() ? row.locked_until.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export function sanitizeRoles(input: unknown): Role[] {
  if (!Array.isArray(input)) return [];
  return Array.from(new Set(input.filter((r): r is Role => ALL_ROLES.includes(r as Role))));
}

export async function findUserByUsername(db: Queryable, username: string): Promise<UserRow | undefined> {
  const { rows } = await db.query<UserRow>('SELECT * FROM users WHERE lower(username) = lower($1)', [username]);
  return rows[0];
}

export async function findUserById(db: Queryable, id: string): Promise<UserRow | undefined> {
  const { rows } = await db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0];
}

export async function listUsers(db: Queryable): Promise<UserRow[]> {
  const { rows } = await db.query<UserRow>('SELECT * FROM users ORDER BY is_active DESC, full_name');
  return rows;
}

export async function countUsers(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ n: string }>('SELECT count(*) AS n FROM users');
  return Number(rows[0].n);
}

export async function insertUser(
  db: Queryable,
  user: { username: string; fullName: string; jobTitle: string; roles: Role[]; passwordHash: string; id?: string }
): Promise<UserRow> {
  // An id given by the caller lets a signature name the account before it exists
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (id, username, full_name, job_title, roles, password_hash)
     VALUES (COALESCE($6::uuid, gen_random_uuid()), $1, $2, $3, $4, $5) RETURNING *`,
    [user.username, user.fullName, user.jobTitle, user.roles, user.passwordHash, user.id ?? null]
  );
  return rows[0];
}
