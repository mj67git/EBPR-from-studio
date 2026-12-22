import { Router } from 'express';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '../auth/passwords';
import { actorFor, authenticate, route } from '../auth/middleware';
import { createSession, deleteSession, purgeExpiredSessions, SESSION_COOKIE } from '../auth/sessions';
import { ServerConfig } from '../config';
import { Db, withTransaction } from '../db/pool';
import { badRequest, HttpError } from '../errors';
import { appendAudit } from '../repositories/audit';
import { findUserByUsername, toPublicUser, UserRow } from '../repositories/users';
import { getRoleMatrix } from '../services/settings';
import { effectivePermissions } from '../../src/domain/permissions';

export function authRoutes(db: Db, config: ServerConfig): Router {
  /** The signed-in user as the client sees it, with what they may do */
  const withPermissions = async (user: UserRow) => ({
    ...toPublicUser(user),
    permissions: effectivePermissions(user.roles, await getRoleMatrix(db)),
  });
  const router = Router();

  const cookieOptionsFor = (req: import('express').Request) => {
    const origin = req.get('origin') || req.get('referer') || '';
    const isExplicitLocalHttp = origin.startsWith('http://127.0.0.1') || origin.startsWith('http://localhost');
    const useIframeCookie = config.iframeCookies && !isExplicitLocalHttp;
    return {
      httpOnly: true,
      sameSite: useIframeCookie ? ('none' as const) : ('strict' as const),
      secure: config.cookieSecure || req.secure || useIframeCookie,
      ...(useIframeCookie ? { partitioned: true } : {}),
      path: '/',
    };
  };

  router.post(
    '/login',
    route(async (req, res) => {
      const username = String(req.body?.username ?? '').trim();
      const password = String(req.body?.password ?? '');
      if (!username || !password) throw badRequest('نام کاربری و رمز عبور را وارد کنید.');

      const user = await findUserByUsername(db, username);
      const anonymous = { userId: null, username, fullName: username, ip: req.ip };

      if (user?.locked_until && user.locked_until > new Date()) {
        await withTransaction(db, (tx) =>
          appendAudit(tx, actorFor(req, user), {
            action: 'LOGIN_REJECTED_LOCKED',
            entityType: 'USER',
            entityId: user.id,
          })
        );
        throw new HttpError(423, 'حساب کاربری به دلیل تلاش‌های ناموفق موقتاً قفل شده است.', 'LOCKED');
      }

      const valid = !!user && user.is_active && (await verifyPassword(password, user.password_hash));
      if (!valid) {
        await withTransaction(db, async (tx) => {
          if (user) {
            const { rows } = await tx.query<{ failed_login_count: number }>(
              // After an expired lock the count starts again from one
              `WITH n AS (
                 SELECT CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
                             ELSE failed_login_count + 1 END AS count
                   FROM users WHERE id = $1
               )
               UPDATE users SET failed_login_count = n.count,
                      locked_until = CASE WHEN n.count >= $2 THEN now() + make_interval(mins => $3) END
                 FROM n WHERE id = $1 RETURNING failed_login_count`,
              [user.id, config.maxFailedLogins, config.lockoutMinutes]
            );
            const locked = rows[0].failed_login_count >= config.maxFailedLogins;
            await appendAudit(tx, actorFor(req, user), {
              action: locked ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
              entityType: 'USER',
              entityId: user.id,
              details: { failedAttempts: rows[0].failed_login_count, inactive: !user.is_active },
            });
          } else {
            await appendAudit(tx, anonymous, { action: 'LOGIN_FAILED', entityType: 'USER', entityId: username });
          }
        });
        throw new HttpError(401, 'نام کاربری یا رمز عبور نادرست است.', 'INVALID_CREDENTIALS');
      }

      const token = await withTransaction(db, async (tx) => {
        await tx.query('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1', [user!.id]);
        await appendAudit(tx, actorFor(req, user!), { action: 'LOGIN', entityType: 'USER', entityId: user!.id });
        return createSession(tx, user!.id, config.session);
      });
      // Serverless hosts have no background timer: clean up expired sessions on login
      purgeExpiredSessions(db, config.session).catch(() => undefined);
      res.cookie(SESSION_COOKIE, token, { ...cookieOptionsFor(req), maxAge: config.session.maxLifetimeHours * 3600_000 });
      res.json({
        user: await withPermissions(user!),
        ...(config.iframeCookies ? { sessionToken: token } : {}),
      });
    })
  );

  router.post(
    '/logout',
    authenticate(db, config),
    route(async (req, res) => {
      await withTransaction(db, async (tx) => {
        await deleteSession(tx, req.sessionToken!);
        await appendAudit(tx, req.actor!, { action: 'LOGOUT', entityType: 'USER', entityId: req.user!.id });
      });
      res.clearCookie(SESSION_COOKIE, cookieOptionsFor(req));
      res.json({ ok: true });
    })
  );

  router.get(
    '/me',
    authenticate(db, config),
    route(async (req, res) => {
      res.json({ user: { ...toPublicUser(req.user!), permissions: req.permissions } });
    })
  );

  router.post(
    '/change-password',
    authenticate(db, config),
    route(async (req, res) => {
      const current = String(req.body?.currentPassword ?? '');
      const next = String(req.body?.newPassword ?? '');
      const user = req.user!;
      if (!(await verifyPassword(current, user.password_hash))) {
        throw new HttpError(401, 'رمز عبور فعلی نادرست است.', 'INVALID_CREDENTIALS');
      }
      const policyError = checkPasswordPolicy(next, user.username);
      if (policyError) throw badRequest(policyError);
      if (await verifyPassword(next, user.password_hash)) throw badRequest('رمز عبور جدید باید با رمز فعلی متفاوت باشد.');

      const hash = await hashPassword(next);
      await withTransaction(db, async (tx) => {
        await tx.query(
          `UPDATE users SET password_hash = $2, must_change_password = false,
                  password_changed_at = now(), updated_at = now() WHERE id = $1`,
          [user.id, hash]
        );
        // Other sessions of this user end; the current one stays signed in
        await tx.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> encode(sha256($2::bytea), \'hex\')', [
          user.id,
          Buffer.from(req.sessionToken!, 'utf8'),
        ]);
        await appendAudit(tx, req.actor!, { action: 'PASSWORD_CHANGED', entityType: 'USER', entityId: user.id });
      });
      res.json({ user: { ...toPublicUser({ ...user, must_change_password: false }), permissions: req.permissions } });
    })
  );

  return router;
}
