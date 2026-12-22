import { Router } from 'express';
import { visibleAuditIds } from '../auth/divisions';
import { route } from '../auth/middleware';
import { Db } from '../db/pool';
import { AuditQuery, countAudit, listAudit, verifyAuditChain } from '../repositories/audit';

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const time = (v: unknown) => {
  const t = str(v) ? Date.parse(str(v)!) : Number.NaN;
  return Number.isNaN(t) ? undefined : new Date(t);
};

/** Read-only audit trail access; mounted behind the `audit.view` permission. */
export function auditRoutes(db: Db): Router {
  const router = Router();

  router.get(
    '/',
    route(async (req, res) => {
      const query: AuditQuery = {
        entityType: str(req.query.entityType),
        entityId: str(req.query.entityId),
        userId: str(req.query.userId),
        record: str(req.query.record)
          ? {
              text: str(req.query.record)!,
              entityIds: (str(req.query.recordIds) ?? '').split(',').filter(Boolean).slice(0, 50),
            }
          : undefined,
        action: str(req.query.action),
        user: str(req.query.user),
        from: time(req.query.from),
        to: time(req.query.to),
        beforeId: str(req.query.beforeId),
        afterId: str(req.query.afterId),
        order: req.query.order === 'asc' ? 'asc' : 'desc',
        limit: Number(req.query.limit) || 100,
        offset: Number(req.query.offset) || 0,
        visibleIds: (await visibleAuditIds(db, req.scope!)) ?? undefined,
        showRemoved: req.scope!.divisions.includes('API'),
      };
      const rows = await listAudit(db, query);
      res.json({
        // With ?count=1: how many entries the filters select, for page numbers
        ...(req.query.count === '1' ? { total: await countAudit(db, query) } : {}),
        entries: rows.map((r) => ({
          id: r.id,
          at: r.at.toISOString(),
          userId: r.user_id,
          username: r.username,
          fullName: r.full_name,
          action: r.action,
          entityType: r.entity_type,
          entityId: r.entity_id,
          reason: r.reason,
          details: r.details,
          ip: r.ip,
        })),
      });
    })
  );

  router.get(
    '/verify',
    route(async (_req, res) => {
      res.json(await verifyAuditChain(db));
    })
  );

  return router;
}
