import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { effectivePermissions, Permission } from '../../src/domain/permissions';
import { ServerConfig } from '../config';
import { Db } from '../db/pool';
import { forbidden, HttpError } from '../errors';
import { Actor } from '../repositories/audit';
import { UserRow } from '../repositories/users';
import { resolveSession, SESSION_COOKIE } from './sessions';
import { getRoleMatrix } from '../services/settings';
import { scopeOf } from './divisions';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserRow;
    /** What the user may do: their roles read through the role matrix in force */
    permissions?: Permission[];
    actor?: Actor;
    sessionToken?: string;
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export function actorFor(req: Request, user: UserRow): Actor {
  return { userId: user.id, username: user.username, fullName: user.full_name, ip: req.ip, roles: user.roles };
}

/**
 * CSRF guard: state-changing requests must carry a custom header, which browsers do not send
 * cross-site without a CORS preflight (the server allows none). The session cookie is also
 * SameSite=Strict.
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'bpr') {
    return next(new HttpError(403, 'درخواست نامعتبر است.', 'CSRF'));
  }
  next();
};

function readBearerToken(req: Request): string | undefined {
  const header = req.get('authorization');
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim() || undefined;
}

export function authenticate(db: Db, config: ServerConfig): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = readCookie(req, SESSION_COOKIE) || (config.iframeCookies ? readBearerToken(req) : undefined);
      const user = token ? await resolveSession(db, token, config.session) : undefined;
      if (!user) {
        return next(new HttpError(401, 'نشست شما منقضی شده است. دوباره وارد شوید.', 'UNAUTHENTICATED'));
      }
      req.user = user;
      req.permissions = effectivePermissions(user.roles, await getRoleMatrix(db));
      // The production lines of the user's divisions (division.api, division.finished)
      req.scope = scopeOf(req.permissions);
      req.actor = actorFor(req, user);
      req.sessionToken = token;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Users with a temporary password may only change it (or log out) */
export const requirePasswordChanged: RequestHandler = (req, _res, next) => {
  if (req.user?.must_change_password) {
    return next(new HttpError(403, 'ابتدا رمز عبور موقت خود را تغییر دهید.', 'PASSWORD_CHANGE_REQUIRED'));
  }
  next();
};

export function requirePermission(permission: Permission): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !req.permissions?.includes(permission)) return next(forbidden());
    next();
  };
}

/** Allows a user holding any one of the permissions */
export function requireAnyPermission(...permissions: Permission[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !permissions.some((p) => req.permissions?.includes(p))) return next(forbidden());
    next();
  };
}

/** Wraps async route handlers so rejections reach the error handler */
export const route =
  (handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    handler(req, res).catch(next);
  };
