import { Router } from 'express';
import { requirePermission, route } from '../auth/middleware';
import { Db } from '../db/pool';
import { badRequest, HttpError } from '../errors';
import {
  getFormCodes,
  getSopReference,
  getStageAlertDays,
  getQualityAlertDays,
  isInitialLoadEnabled,
  getInitialLoadSince,
  getRoleMatrix,
  setFormCodes,
  setInitialLoadEnabled,
  setRoleMatrix,
  setStageAlertDays,
  setQualityAlertDays,
} from '../services/settings';
import { normalizeQualityAlertDays } from '../../src/domain/qualityAlerts';
import { sanitizeFormCodes, sanitizeSopReference } from '../../src/domain/formCodes';
import { normalizeAlertDays } from '../../src/domain/monitoring';
import { DEFAULT_ROLE_PERMISSIONS, withLocks } from '../../src/domain/permissions';

export function settingsRoutes(db: Db): Router {
  const router = Router();

  router.get(
    '/',
    requirePermission('catalog.view'),
    route(async (_req, res) => {
      res.json({
        initialLoadEnabled: await isInitialLoadEnabled(db),
        initialLoadSince: await getInitialLoadSince(db),
        stageAlertDays: await getStageAlertDays(db),
        qualityAlertDays: await getQualityAlertDays(db),
        formCodes: await getFormCodes(db),
        sopReference: await getSopReference(db),
      });
    })
  );

  router.put(
    '/initial-load',
    requirePermission('users.manage'),
    route(async (req, res) => {
      const enabled = req.body?.enabled;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (typeof enabled !== 'boolean') throw badRequest('وضعیت ورود اولیه مشخص نیست.');
      if (!reason) throw badRequest('دلیل تغییر را وارد کنید.');
      res.json({ initialLoadEnabled: await setInitialLoadEnabled(db, req.actor!, enabled, reason, req.body?.password) });
    })
  );

  router.put(
    '/stage-alert-days',
    requirePermission('users.manage'),
    route(async (req, res) => {
      const days = normalizeAlertDays(req.body?.days);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (days === null) throw badRequest('مهلت هر مرحله باید عددی صحیح بین ۱ و ۳۶۵ روز باشد.');
      if (!reason) throw badRequest('دلیل تغییر را وارد کنید.');
      res.json({ stageAlertDays: await setStageAlertDays(db, req.actor!, days, reason) });
    })
  );

  // Alert limits of the quality registers (complaints, change requests)
  router.put(
    '/quality-alert-days',
    requirePermission('users.manage'),
    route(async (req, res) => {
      const days = normalizeQualityAlertDays(req.body?.days);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (days === null) throw badRequest('هر مهلت باید عددی صحیح بین ۱ و ۳۶۵ روز باشد.');
      if (!reason) throw badRequest('دلیل تغییر را وارد کنید.');
      res.json({ qualityAlertDays: await setQualityAlertDays(db, req.actor!, days, reason) });
    })
  );

  // Form codes printed on new batch records, and the SOP revision they follow
  router.put(
    '/form-codes',
    requirePermission('users.manage'),
    route(async (req, res) => {
      const { codes, problems } = sanitizeFormCodes(req.body?.formCodes);
      const { sop, problems: sopProblems } = sanitizeSopReference(req.body?.sopReference);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (problems.length || sopProblems.length) throw badRequest([...problems, ...sopProblems].join(' '));
      if (!reason) throw badRequest('دلیل تغییر را وارد کنید.');
      res.json(await setFormCodes(db, req.actor!, codes, sop!, reason));
    })
  );

  // Role matrix: what each role may do (administrator, e-signed)
  router.get(
    '/role-permissions',
    requirePermission('users.manage'),
    route(async (_req, res) => {
      res.json({ matrix: await getRoleMatrix(db), defaults: withLocks(DEFAULT_ROLE_PERMISSIONS) });
    })
  );

  router.put(
    '/role-permissions',
    requirePermission('users.manage'),
    route(async (req, res) => {
      // Whoever manages users sees the matrix; only the administrator changes it
      if (!req.user!.roles.includes('ADMIN')) throw new HttpError(403, 'ماتریس دسترسی را فقط مدیر سامانه می‌تواند تغییر دهد.', 'FORBIDDEN');
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (!reason) throw badRequest('دلیل تغییر را وارد کنید.');
      res.json({ matrix: await setRoleMatrix(db, req.actor!, req.body?.matrix, reason, req.body?.password) });
    })
  );

  return router;
}
