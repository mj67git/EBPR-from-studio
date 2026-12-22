import { Router } from 'express';
import { requirePermission, route } from '../auth/middleware';
import { badRequest } from '../errors';
import { ComplaintService } from '../services/complaints';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const int = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n)) throw badRequest('شماره نسخه رکورد (rowVersion) ارسال نشده است.');
  return n;
};

/** Customer complaints and recalls (GMP chapter 8); listed with the catalog */
export function complaintRoutes(complaints: ComplaintService): Router {
  const router = Router();

  router.post(
    '/complaints',
    requirePermission('complaint.manage'),
    route(async (req, res) => {
      res.status(201).json({ complaint: await complaints.register(req.actor!, req.body?.fields) });
    })
  );

  router.put(
    '/complaints/:id',
    requirePermission('complaint.manage'),
    route(async (req, res) => {
      res.json({ complaint: await complaints.update(req.actor!, req.params.id, int(req.body?.rowVersion), req.body?.fields) });
    })
  );

  router.post(
    '/complaints/:id/close',
    requirePermission('complaint.close'),
    route(async (req, res) => {
      res.json({ complaint: await complaints.close(req.actor!, req.params.id, { note: str(req.body?.note), password: req.body?.password }) });
    })
  );

  return router;
}
