import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { DIVISION_LABELS_FA, divisionOfUnit, PRODUCTION_UNITS, unitsOf } from '../../src/data/mockProducts';
import { divisionsOf, type Permission } from '../../src/domain/permissions';
import type { Division } from '../../src/types/bpr';
import { Queryable } from '../db/pool';
import { HttpError } from '../errors';

/**
 * The divisions of the plant (API, finished products) a user works in, from the role matrix
 * (division.api, division.finished): they see and act on the production lines of those divisions
 * only. Records not tied to a line (a complaint without a batch, a change request without a
 * product) belong to the line their requesting unit names, or else to the API division, where
 * every record kept before the divisions belonged. Audit entries not tied to a record (sign-in,
 * users, settings) stay visible to whoever may read the audit trail.
 */
export interface DivisionScope {
  /** Every line of the plant: nothing to filter */
  all: boolean;
  divisions: Division[];
  units: string[];
}

declare module 'express-serve-static-core' {
  interface Request {
    scope?: DivisionScope;
  }
}

export function scopeOf(permissions: readonly Permission[]): DivisionScope {
  const divisions = divisionsOf(permissions);
  const units = unitsOf(divisions).map((u) => u.id as string);
  return { all: units.length === PRODUCTION_UNITS.length, divisions, units };
}

const unitAllowed = (scope: DivisionScope, unitId: string | null | undefined) => scope.all || (!!unitId && scope.units.includes(unitId));

/** The line a change request belongs to: its product's, or the line its requesting unit names */
export const unitOfRequestingUnit = (requestingUnit: string | undefined) => PRODUCTION_UNITS.find((u) => u.nameFa === requestingUnit?.trim())?.id;

/** Unlinked records belong to the API division */
const unlinkedVisible = (scope: DivisionScope) => scope.all || scope.divisions.includes('API');

const notFound = () => new HttpError(404, 'رکورد یافت نشد.', 'NOT_FOUND');
const outsideScope = (unitId: string) =>
  new HttpError(403, `این خط تولید در ${DIVISION_LABELS_FA[divisionOfUnit(unitId) ?? 'API']} است که به آن دسترسی ندارید.`, 'DIVISION');

async function one(db: Queryable, sql: string, id: string): Promise<{ found: boolean; unit?: string | null }> {
  const { rows } = await db.query<{ unit: string | null }>(sql, [id]);
  return rows.length ? { found: true, unit: rows[0].unit } : { found: false };
}

const UNIT_OF = {
  mbr: `SELECT content->>'unitId' AS unit FROM mbrs WHERE id = $1`,
  batch: `SELECT content->>'unitId' AS unit FROM batches WHERE id = $1`,
  product: `SELECT content->>'unitId' AS unit FROM mbrs WHERE product_id = $1 LIMIT 1`,
  issuance: `SELECT b.content->>'unitId' AS unit FROM issuances i JOIN batches b ON b.id = i.batch_id WHERE i.id::text = $1`,
  complaint: `SELECT b.content->>'unitId' AS unit FROM complaints c LEFT JOIN batches b ON b.id = c.batch_id WHERE c.id = $1`,
  request: `SELECT coalesce(
                (SELECT content->>'unitId' FROM mbrs m WHERE m.product_id = coalesce(r.product_id, r.content->>'createdProductId') LIMIT 1),
                r.content->>'requestingUnit'
              ) AS unit
              FROM change_requests r WHERE r.id = $1`,
};

/**
 * Refuses a request about a record of a line outside the user's divisions: the record as if it
 * did not exist, a new record on such a line with the reason. Records are found by the address
 * (/mbrs/:id, /batches/:id, /products/:id, /issuances/:id, /complaints/:id, /change-requests/:id)
 * and by the ids a body names (a line, a product, a method, a batch).
 */
export function divisionGuard(db: Queryable): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const scope = req.scope;
    if (!scope) return next(new HttpError(403, 'محدودهٔ دسترسی کاربر مشخص نیست.', 'FORBIDDEN'));
    if (scope.all) return next();
    check(db, scope, req).then(() => next(), next);
  };
}

async function check(db: Queryable, scope: DivisionScope, req: Request) {
  const path = req.path;
  // Match resource names as Express does, preserving the original case of each record ID.
  const byPath: Array<[RegExp, string]> = [
    [/^\/mbrs\/([^/]+)/i, UNIT_OF.mbr],
    [/^\/batches\/([^/]+)/i, UNIT_OF.batch],
    [/^\/products\/(?!import(?:\/|$))([^/]+)/i, UNIT_OF.product],
    [/^\/issuances\/(?!active(?:\/|$))([^/]+)/i, UNIT_OF.issuance],
    [/^\/complaints\/([^/]+)/i, UNIT_OF.complaint],
    [/^\/change-requests\/([^/]+)/i, UNIT_OF.request],
  ];
  for (const [re, sql] of byPath) {
    const m = re.exec(path);
    if (!m) continue;
    const r = await one(db, sql, decodeURIComponent(m[1]));
    // Unknown records go on to the route, which answers «not found»
    if (r.found && !visibleUnit(scope, r.unit)) throw notFound();
    break;
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (/^\/signatures\/?$/i.test(path) && typeof req.query.entityId === 'string') {
      const sql = req.query.entityType === 'MBR' ? UNIT_OF.mbr : req.query.entityType === 'BATCH' ? UNIT_OF.batch : null;
      if (sql) {
        const r = await one(db, sql, req.query.entityId);
        if (r.found && !visibleUnit(scope, r.unit)) throw notFound();
      }
    }
    return;
  }
  // Ids named in the body of a change
  const b = (req.body ?? {}) as Record<string, any>;
  const lineOf = async (sql: string, id: unknown): Promise<{ found: boolean; unit?: string | null }> =>
    typeof id === 'string' && id ? one(db, sql, id) : { found: false };
  const units: Array<string | null | undefined> = [];
  if (typeof b.unitId === 'string') units.push(b.unitId);
  if (typeof b.target?.unitId === 'string') units.push(b.target.unitId);
  for (const [sql, id] of [
    [UNIT_OF.product, b.target?.productId],
    [UNIT_OF.product, b.reprocessOfProductId],
    [UNIT_OF.product, b.blendOfProductId],
    [UNIT_OF.product, b.fields?.productId],
    [UNIT_OF.mbr, b.templateMbrId],
    [UNIT_OF.mbr, b.methodMbrId],
    [UNIT_OF.batch, b.fields?.batchId],
  ] as const) {
    const r = await lineOf(sql, id);
    if (r.found) units.push(r.unit);
  }
  if (typeof b.fields?.requestingUnit === 'string') {
    const u = unitOfRequestingUnit(b.fields.requestingUnit);
    if (u) units.push(u);
  }
  const outside = units.find((u) => !visibleUnit(scope, u));
  if (outside !== undefined) throw outside ? outsideScope(outside) : notFound();
}

/** A record's line seen by the user; a value that names no line (a requesting unit) is unlinked */
function visibleUnit(scope: DivisionScope, unit: string | null | undefined): boolean {
  const known = PRODUCTION_UNITS.find((u) => u.id === unit) ?? PRODUCTION_UNITS.find((u) => u.nameFa === unit);
  return known ? unitAllowed(scope, known.id) : unlinkedVisible(scope);
}

/** Ids of the records of the user's lines, for the lists and the audit trail; null: everything */
export async function visibleRecords(
  db: Queryable,
  scope: DivisionScope
): Promise<null | { mbrs: Set<string>; products: Set<string>; batches: Set<string>; complaints: Set<string>; requests: Set<string> }> {
  if (scope.all) return null;
  const [mbrs, batches, complaints, requests] = await Promise.all([
    db.query<{ id: string; product_id: string }>(`SELECT id, product_id FROM mbrs WHERE content->>'unitId' = ANY($1)`, [scope.units]),
    db.query<{ id: string }>(`SELECT id FROM batches WHERE summary->>'unitId' = ANY($1)`, [scope.units]),
    db.query<{ id: string; batch_id: string | null }>(`SELECT id, batch_id FROM complaints`),
    db.query<{ id: string; product_id: string | null; unit: string | null }>(
      `SELECT id, coalesce(product_id, content->>'createdProductId') AS product_id, content->>'requestingUnit' AS unit FROM change_requests`
    ),
  ]);
  const products = new Set(mbrs.rows.map((r) => r.product_id));
  const batchIds = new Set(batches.rows.map((r) => r.id));
  return {
    mbrs: new Set(mbrs.rows.map((r) => r.id)),
    products,
    batches: batchIds,
    complaints: new Set(complaints.rows.filter((c) => (c.batch_id ? batchIds.has(c.batch_id) : unlinkedVisible(scope))).map((c) => c.id)),
    requests: new Set(
      requests.rows
        .filter((r) => (r.product_id ? products.has(r.product_id) : visibleUnit(scope, unitOfRequestingUnit(r.unit ?? undefined) ?? null)))
        .map((r) => r.id)
    ),
  };
}

/** Every id the audit trail may show entries of (records of the user's lines); null: everything */
export async function visibleAuditIds(db: Queryable, scope: DivisionScope): Promise<string[] | null> {
  const v = await visibleRecords(db, scope);
  return v ? [...v.mbrs, ...v.products, ...v.batches, ...v.complaints, ...v.requests] : null;
}

/** Audit entity types that are records of a line; the others (sign-in, users, settings) are shown to every reader */
export { LINE_RECORD_TYPES as RECORD_ENTITY_TYPES } from '../repositories/audit';
