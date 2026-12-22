/**
 * Who may change which account, shared by the user administration screen (to disable what may
 * not be done, with the reason) and the server (which refuses it). User management may be given to
 * roles other than the administrator, so:
 * - only an administrator may change an administrator's account or give the administrator role,
 *   so nobody raises themselves above the access they were given
 * - nobody may lock themselves out: deactivate their own account or drop their own administrator role
 * Each rule answers with its message, or null when the change is allowed.
 */
export const ADMIN_ACCOUNT_BY_ADMIN = 'حساب مدیر سامانه را فقط مدیر سامانه می‌تواند تغییر دهد.';
export const ADMIN_ROLE_BY_ADMIN = 'نقش مدیر سامانه را فقط مدیر سامانه می‌تواند بدهد.';
export const NO_SELF_LOCKOUT = 'امکان غیرفعال کردن حساب خودتان یا حذف نقش مدیر سامانه از آن وجود ندارد.';

/** An administrator's account, or the administrator role, touched by someone who is not one (null target: a new account) */
export function adminGuard(actorRoles: readonly string[], target: { roles: readonly string[] } | null, nextRoles: readonly string[]): string | null {
  if (actorRoles.includes('ADMIN')) return null;
  if (target?.roles.includes('ADMIN')) return ADMIN_ACCOUNT_BY_ADMIN;
  if (nextRoles.includes('ADMIN')) return ADMIN_ROLE_BY_ADMIN;
  return null;
}

/** The actor's own account deactivated, or stripped of the administrator role */
export function selfLockout(
  actorId: string | undefined,
  target: { id: string; roles: readonly string[] },
  next: { roles: readonly string[]; isActive: boolean }
): string | null {
  if (target.id !== actorId) return null;
  return !next.isActive || (target.roles.includes('ADMIN') && !next.roles.includes('ADMIN')) ? NO_SELF_LOCKOUT : null;
}
