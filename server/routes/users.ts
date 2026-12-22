import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { adminGuard, selfLockout } from '../../src/domain/accounts';
import { diffDocuments } from '../../src/domain/diff';
import { generateTemporaryPassword, hashPassword } from '../auth/passwords';
import { route } from '../auth/middleware';
import { deleteUserSessions } from '../auth/sessions';
import { Db, withTransaction } from '../db/pool';
import { badRequest, HttpError } from '../errors';
import { appendAudit } from '../repositories/audit';
import { findUserById, findUserByUsername, insertUser, listUsers, sanitizeRoles, toPublicUser } from '../repositories/users';
import { signedChange } from '../services/signatures';

/** Refuses a change of an administrator's account, or of the administrator role, by someone who is not one (domain/accounts.ts) */
function guardAdministrators(actorRoles: readonly string[], target: { roles: readonly string[] } | null, nextRoles: readonly string[]) {
  const problem = adminGuard(actorRoles, target, nextRoles);
  if (problem) throw new HttpError(403, problem, 'FORBIDDEN');
}

/** User administration; mounted behind the `users.manage` permission. */
export function userRoutes(db: Db): Router {
  const router = Router();

  router.get(
    '/',
    route(async (_req, res) => {
      // When each account last signed in: the periodic review of access looks for unused accounts
      const { rows } = await db.query<{ user_id: string; at: Date }>(
        `SELECT user_id, max(at) AS at FROM audit_log WHERE action = 'LOGIN' AND user_id IS NOT NULL GROUP BY user_id`
      );
      const lastLogin = new Map(rows.map((r) => [r.user_id, new Date(r.at).toISOString()]));
      res.json({ users: (await listUsers(db)).map((u) => ({ ...toPublicUser(u), lastLoginIso: lastLogin.get(u.id) ?? null })) });
    })
  );

  router.post(
    '/',
    route(async (req, res) => {
      const username = String(req.body?.username ?? '').trim();
      const fullName = String(req.body?.fullName ?? '').trim();
      const jobTitle = String(req.body?.jobTitle ?? '').trim();
      const roles = sanitizeRoles(req.body?.roles);
      if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
        throw badRequest('نام کاربری باید ۳ تا ۴۰ کاراکتر از حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.');
      }
      if (!fullName) throw badRequest('نام و نام خانوادگی الزامی است.');
      if (roles.length === 0) throw badRequest('حداقل یک نقش انتخاب کنید.');
      guardAdministrators(req.user!.roles, null, roles);
      const reason = String(req.body?.reason ?? '').trim();
      if (!reason) throw badRequest('ثبت دلیل ایجاد حساب الزامی است.');
      if (await findUserByUsername(db, username)) throw badRequest(`نام کاربری ${username} قبلاً ثبت شده است.`);

      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await hashPassword(temporaryPassword);
      // A new account is access given: signed by whoever creates it (Annex 11 §12)
      const id = randomUUID();
      const user = await signedChange(db, req.actor!, req.body?.password, { meaning: `ایجاد حساب ${username}`, entityType: 'USER', entityId: id }, {
        precheck: () => undefined,
        change: async (tx, sign) => {
          const created = await insertUser(tx, { id, username, fullName, jobTitle, roles, passwordHash });
          await appendAudit(tx, req.actor!, {
            action: 'USER_CREATED',
            entityType: 'USER',
            entityId: created.id,
            reason,
            details: { username, fullName, jobTitle, roles },
          });
          await sign({ username, roles, isActive: true });
          return created;
        },
      });
      // The temporary password is shown once to the administrator and must be changed at first login
      res.status(201).json({ user: toPublicUser(user), temporaryPassword });
    })
  );

  router.patch(
    '/:id',
    route(async (req, res) => {
      const reason = String(req.body?.reason ?? '').trim();
      if (!reason) throw badRequest('ثبت دلیل تغییر الزامی است.');
      const user = await findUserById(db, req.params.id);
      if (!user) throw new HttpError(404, 'کاربر یافت نشد.', 'NOT_FOUND');
      const next = {
        fullName: req.body?.fullName !== undefined ? String(req.body.fullName).trim() : user.full_name,
        jobTitle: req.body?.jobTitle !== undefined ? String(req.body.jobTitle).trim() : user.job_title,
        roles: req.body?.roles !== undefined ? sanitizeRoles(req.body.roles) : user.roles,
        isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : user.is_active,
      };
      /** The account's own rules, checked before any password */
      const check = () => {
        if (!next.fullName) throw badRequest('نام و نام خانوادگی الزامی است.');
        if (next.roles.length === 0) throw badRequest('حداقل یک نقش انتخاب کنید.');
        guardAdministrators(req.user!.roles, user, next.roles);
        // Nobody can lock themselves out: deactivate their own account or drop their own administrator role
        const lockout = selfLockout(req.user!.id, user, next);
        if (lockout) throw badRequest(lockout);
      };
      const save = async (tx: Parameters<Parameters<typeof withTransaction>[1]>[0]) => {
        const { rows } = await tx.query(
          `UPDATE users SET full_name = $2, job_title = $3, roles = $4, is_active = $5, updated_at = now()
            WHERE id = $1 RETURNING *`,
          [user.id, next.fullName, next.jobTitle, next.roles, next.isActive]
        );
        if (!next.isActive) await deleteUserSessions(tx, user.id);
        await appendAudit(tx, req.actor!, {
          action: 'USER_UPDATED',
          entityType: 'USER',
          entityId: user.id,
          reason,
          details: {
            // The account edited, by name: the audit trail shows it instead of its id
            username: user.username,
            changes: diffDocuments(
              { fullName: user.full_name, jobTitle: user.job_title, roles: user.roles, isActive: user.is_active },
              next
            ),
          },
        });
        return rows[0];
      };
      // Roles and activation are access: changed with an e-signature; the name and title with a reason
      const sameRoles = next.roles.length === user.roles.length && next.roles.every((r) => user.roles.includes(r));
      const accessChanged = !sameRoles || next.isActive !== user.is_active;
      const updated = accessChanged
        ? await signedChange(db, req.actor!, req.body?.password, { meaning: `تغییر دسترسی حساب ${user.username}`, entityType: 'USER', entityId: user.id }, {
            precheck: check,
            change: async (tx, sign) => {
              const row = await save(tx);
              await sign({ username: user.username, roles: next.roles, isActive: next.isActive });
              return row;
            },
          })
        : await withTransaction(db, async (tx) => {
            check();
            return save(tx);
          });
      res.json({ user: toPublicUser(updated) });
    })
  );

  router.post(
    '/:id/reset-password',
    route(async (req, res) => {
      guardAdministrators(req.user!.roles, await findUserById(db, req.params.id) ?? null, []);
      const reason = String(req.body?.reason ?? '').trim();
      if (!reason) throw badRequest('ثبت دلیل بازنشانی رمز الزامی است.');
      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await hashPassword(temporaryPassword);
      const user = await withTransaction(db, async (tx) => {
        const { rows } = await tx.query(
          `UPDATE users SET password_hash = $2, must_change_password = true, failed_login_count = 0,
                  locked_until = NULL, password_changed_at = now(), updated_at = now()
            WHERE id = $1 RETURNING *`,
          [req.params.id, passwordHash]
        );
        if (!rows[0]) throw new HttpError(404, 'کاربر یافت نشد.', 'NOT_FOUND');
        await deleteUserSessions(tx, req.params.id);
        await appendAudit(tx, req.actor!, {
          action: 'USER_PASSWORD_RESET',
          entityType: 'USER',
          entityId: req.params.id,
          reason,
          details: { username: rows[0].username },
        });
        return rows[0];
      });
      res.json({ user: toPublicUser(user), temporaryPassword });
    })
  );

  return router;
}
