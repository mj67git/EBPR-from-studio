import { Router } from 'express';
import { requirePermission, route } from '../auth/middleware';
import { Db } from '../db/pool';
import { badRequest } from '../errors';
import { appendAudit, recentAuditChainCheck, removedRecord } from '../repositories/audit';
import { RECORD_ENTITY_TYPES, visibleAuditIds } from '../auth/divisions';
import { withTransaction } from '../db/pool';
import type { AuditSummary } from '../../src/domain/dashboard';

/** An ISO time from the query, or the given default */
const isoParam = (v: unknown, fallback: string) => {
  if (v === undefined || v === '') return fallback;
  const t = Date.parse(String(v));
  if (Number.isNaN(t)) throw badRequest('بازهٔ زمانی گزارش معتبر نیست.');
  return new Date(t).toISOString();
};

/** Report data and the record of files taken from the report pages; read-only */
export function reportRoutes(db: Db): Router {
  const router = Router();

  // Files taken from the report pages (Excel, print / PDF) are recorded the same way
  const REPORTS_FA: Record<string, string> = {
    MANAGEMENT: 'گزارش مدیریتی',
    BATCHES: 'ثبت و پیگیری بچ‌ها',
    MONITOR: 'پایش و نگهداری',
    CHANGES: 'تغییرات بچ‌رکوردها',
    AUDIT: 'سابقهٔ ممیزی',
    COMPLAINT_FORM: 'فرم شکایت مشتری',
  };
  router.post(
    '/reports/export',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      const b = req.body ?? {};
      const report = typeof b.report === 'string' && REPORTS_FA[b.report] ? b.report : null;
      const format = b.format === 'PDF' ? 'PDF' : b.format === 'XLSX' ? 'XLSX' : null;
      if (!report || !format) throw badRequest('گزارش یا قالب خروجی مشخص نیست.');
      const scope = typeof b.scope === 'string' ? b.scope.slice(0, 200) : '';
      await withTransaction(db, (tx) =>
        appendAudit(tx, req.actor!, {
          action: 'REPORT_EXPORTED',
          entityType: 'SYSTEM',
          entityId: 'reports',
          details: { report: REPORTS_FA[report], format, scope },
        })
      );
      res.status(201).json({ ok: true });
    })
  );

  /**
   * Health of the audit trail for the management dashboard: the integrity of the hash chain, and
   * the period's entries per Tehran day, people, electronic signatures and failed logins. Counts
   * only, no entry details: for audit trail readers.
   */
  router.get(
    '/reports/audit-summary',
    requirePermission('audit.view'),
    route(async (req, res) => {
      const from = isoParam(req.query.from, '1970-01-01T00:00:00.000Z');
      const to = isoParam(req.query.to, new Date().toISOString());
      if (from > to) throw badRequest('بازهٔ زمانی گزارش معتبر نیست.');
      // A user of one division counts the entries of its lines' records and those about no record
      const ids = await visibleAuditIds(db, req.scope!);
      const withRemoved = req.scope!.divisions.includes('API');
      const scopedOn = (table: string) => (ids ? `AND (entity_type <> ALL($3) OR entity_id = ANY($4)${withRemoved ? ` OR ${removedRecord(table)}` : ''})` : '');
      const scoped = scopedOn('audit_log');
      const removed = withRemoved ? ` OR ${removedRecord()}` : '';
      const scopeParams = ids ? [RECORD_ENTITY_TYPES, ids] : [];
      const [days, people, signatures, last, chain] = await Promise.all([
        db.query<{ day: number; n: number }>(
          `SELECT floor((extract(epoch FROM at) + 12600) / 86400)::int AS day, count(*)::int AS n
             FROM audit_log WHERE at >= $1 AND at < $2 ${scoped} GROUP BY 1 ORDER BY 1`,
          [from, to, ...scopeParams]
        ),
        db.query<{ users: number; failed: number }>(
          `SELECT count(DISTINCT user_id)::int AS users, count(*) FILTER (WHERE action = 'LOGIN_FAILED')::int AS failed
             FROM audit_log WHERE at >= $1 AND at < $2 ${scoped}`,
          [from, to, ...scopeParams]
        ),
        db.query<{ n: number }>(`SELECT count(*)::int AS n FROM signatures WHERE signed_at >= $1 AND signed_at < $2 ${scopedOn('signatures')}`, [from, to, ...scopeParams]),
        db.query<{ at: Date | null }>(
          `SELECT max(at) AS at FROM audit_log ${ids ? `WHERE (entity_type <> ALL($1) OR entity_id = ANY($2)${removed})` : ''}`,
          ids ? [RECORD_ENTITY_TYPES, ids] : []
        ),
        recentAuditChainCheck(db),
      ]);
      const summary: AuditSummary = {
        from,
        to,
        chain,
        total: days.rows.reduce((n, r) => n + r.n, 0),
        days: days.rows.map((r) => ({ day: r.day, count: r.n })),
        users: people.rows[0]?.users ?? 0,
        signatures: signatures.rows[0]?.n ?? 0,
        failedLogins: people.rows[0]?.failed ?? 0,
        lastAt: last.rows[0]?.at ? new Date(last.rows[0].at).toISOString() : null,
      };
      res.json(summary);
    })
  );

  return router;
}
