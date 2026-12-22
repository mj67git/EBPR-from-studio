import { Router } from 'express';
import { savedViewKeys, type ViewScreen } from '../../src/domain/savedViews';
import { requirePermission, route } from '../auth/middleware';
import { Db } from '../db/pool';
import { badRequest, forbidden, HttpError } from '../errors';

function viewName(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) throw badRequest('نام نما باید بین ۱ تا ۱۰۰ نویسه باشد.');
  return value.trim();
}

export function savedViewsRoutes(db: Db, screen: ViewScreen): Router {
  const router = Router();
  router.use(requirePermission(screen === 'ledger' ? 'batchList.view' : 'reports.view'));
  const accessible = "(params->>'line' IS NULL OR params->>'line' = ANY($3::text[]))";
  router.get('/', route(async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, name, params, search FROM saved_views WHERE user_id=$1 AND screen=$2 AND ${accessible} ORDER BY name`,
      [req.user!.id, screen, req.scope!.units]
    );
    res.json(rows);
  }));
  router.post('/', route(async (req, res) => {
    const name = viewName(req.body?.name);
    const { params, search } = req.body;
    if (!params || typeof params !== 'object' || Array.isArray(params) || typeof search !== 'string' || search.length > 1000)
      throw badRequest('تنظیمات نما معتبر نیست.');
    const keys: readonly string[] = savedViewKeys[screen];
    for (const [key, value] of Object.entries(params)) {
      if (!keys.includes(key) || typeof value !== 'string' || !value.length || value.length > 1000) throw badRequest('فیلتر نما معتبر نیست.');
    }
    if (params.line && !req.scope!.units.includes(params.line)) throw forbidden();
    const { rows } = await db.query(
      'INSERT INTO saved_views(user_id,screen,name,params,search) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,params,search',
      [req.user!.id, screen, name, params, search]
    );
    res.status(201).json(rows[0]);
  }));
  const owned = `WHERE user_id=$1 AND screen=$2 AND ${accessible} AND id::text=$4`;
  router.patch('/:id', route(async (req, res) => {
    const { rows } = await db.query(`UPDATE saved_views SET name=$5 ${owned} RETURNING id,name,params,search`,
      [req.user!.id, screen, req.scope!.units, req.params.id, viewName(req.body?.name)]);
    if (!rows.length) throw new HttpError(404, 'نما یافت نشد.');
    res.json(rows[0]);
  }));
  router.delete('/:id', route(async (req, res) => {
    const { rowCount } = await db.query(`DELETE FROM saved_views ${owned}`, [req.user!.id, screen, req.scope!.units, req.params.id]);
    if (!rowCount) throw new HttpError(404, 'نما یافت نشد.');
    res.json({ ok: true });
  }));
  return router;
}
