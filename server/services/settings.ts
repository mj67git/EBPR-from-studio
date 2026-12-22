import { Db, Queryable, withTransaction } from '../db/pool';
import { Actor, appendAudit } from '../repositories/audit';
import { HttpError } from '../errors';
import { signedChange } from './signatures';
import {
  DEFAULT_ROLE_PERMISSIONS,
  RoleMatrix,
  roleMatrixChanges,
  withNewPermissionDefaults,
  sanitizeRoleMatrix,
  withLocks,
} from '../../src/domain/permissions';
import { DEFAULT_STAGE_ALERT_DAYS, normalizeAlertDays } from '../../src/domain/monitoring';
import { DEFAULT_QUALITY_ALERT_DAYS, normalizeQualityAlertDays, QualityAlertDays } from '../../src/domain/qualityAlerts';
import {
  DEFAULT_FORM_CODES,
  DEFAULT_SOP_REFERENCE,
  FormCodeKey,
  FormCodes,
  overridesOf,
  SopReference,
} from '../../src/domain/formCodes';

const INITIAL_LOAD_KEY = 'initial_load_enabled';

/** Reason recorded on batch records loaded during the initial load */
export const INITIAL_LOAD_REASON = 'ورود اولیه بچ‌رکورد موجود (قبل از راه‌اندازی سامانه)';

/**
 * Initial load of existing batch records: while the administrator keeps it on, QA may import
 * records from Word without a change request. Off by default.
 */
export async function isInitialLoadEnabled(db: Queryable): Promise<boolean> {
  const { rows } = await db.query<{ value: string }>('SELECT value FROM app_settings WHERE key = $1', [INITIAL_LOAD_KEY]);
  return rows[0]?.value === 'true';
}

/**
 * Turns the initial load on or off. While on, records come in without a change request, so the
 * switch is signed by the administrator (21 CFR Part 11), like other changes to who may do what.
 */
export async function setInitialLoadEnabled(db: Db, actor: Actor, enabled: boolean, reason: string, password: unknown): Promise<boolean> {
  if ((await isInitialLoadEnabled(db)) === enabled) return enabled;
  const meaning = `${enabled ? 'فعال' : 'غیرفعال'} کردن ورود اولیهٔ سوابق موجود`;
  return signedChange(db, actor, password, { meaning, entityType: 'SYSTEM', entityId: 'initial_load' }, {
    precheck: () => undefined,
    change: async (tx, sign) => {
      await tx.query(
        `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [INITIAL_LOAD_KEY, String(enabled)]
      );
      await appendAudit(tx, actor, {
        action: enabled ? 'INITIAL_LOAD_ENABLED' : 'INITIAL_LOAD_DISABLED',
        entityType: 'SYSTEM',
        entityId: 'initial_load',
        reason,
      });
      await sign({ initialLoadEnabled: enabled });
      return enabled;
    },
  });
}

/** While the initial load is on: since when and by whom it was turned on (from the audit trail) */
export async function getInitialLoadSince(db: Queryable): Promise<{ atIso: string; by: string } | null> {
  if (!(await isInitialLoadEnabled(db))) return null;
  const { rows } = await db.query<{ at: Date; full_name: string }>(
    `SELECT at, full_name FROM audit_log WHERE action = 'INITIAL_LOAD_ENABLED' AND entity_id = 'initial_load' ORDER BY id DESC LIMIT 1`
  );
  return rows[0] ? { atIso: new Date(rows[0].at).toISOString(), by: rows[0].full_name } : null;
}

const STAGE_ALERT_KEY = 'stage_alert_days';

/** Days a batch may stay in one stage before the regulatory monitoring flags it (TEM-QA-SOP-022 note 9) */
export async function getStageAlertDays(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ value: string }>('SELECT value FROM app_settings WHERE key = $1', [STAGE_ALERT_KEY]);
  return normalizeAlertDays(rows[0]?.value) ?? DEFAULT_STAGE_ALERT_DAYS;
}

export async function setStageAlertDays(db: Db, actor: Actor, days: number, reason: string): Promise<number> {
  return withTransaction(db, async (tx) => {
    const before = await getStageAlertDays(tx);
    if (before === days) return days;
    await tx.query(
      `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [STAGE_ALERT_KEY, String(days)]
    );
    await appendAudit(tx, actor, {
      action: 'STAGE_ALERT_DAYS_CHANGED',
      entityType: 'SYSTEM',
      entityId: 'stage_alert_days',
      reason,
      details: { from: before, to: days },
    });
    return days;
  });
}

const QUALITY_ALERT_KEY = 'quality_alert_days';

/** Days an open complaint or change request may wait before it is flagged */
export async function getQualityAlertDays(db: Queryable): Promise<QualityAlertDays> {
  const { rows } = await db.query<{ value: string }>('SELECT value FROM app_settings WHERE key = $1', [QUALITY_ALERT_KEY]);
  let stored: unknown = null;
  try {
    stored = rows[0] ? JSON.parse(rows[0].value) : null;
  } catch {
    stored = null;
  }
  return normalizeQualityAlertDays(stored) ?? DEFAULT_QUALITY_ALERT_DAYS;
}

export async function setQualityAlertDays(db: Db, actor: Actor, days: QualityAlertDays, reason: string): Promise<QualityAlertDays> {
  return withTransaction(db, async (tx) => {
    const before = await getQualityAlertDays(tx);
    if (JSON.stringify(before) === JSON.stringify(days)) return days;
    await tx.query(
      `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [QUALITY_ALERT_KEY, JSON.stringify(days)]
    );
    await appendAudit(tx, actor, {
      action: 'QUALITY_ALERT_DAYS_CHANGED',
      entityType: 'SYSTEM',
      entityId: 'quality_alert_days',
      reason,
      details: { from: before, to: days },
    });
    return days;
  });
}

const FORM_CODES_KEY = 'form_codes';
const SOP_REFERENCE_KEY = 'sop_reference';

async function readJson<T>(db: Queryable, key: string): Promise<T | null> {
  const { rows } = await db.query<{ value: string }>('SELECT value FROM app_settings WHERE key = $1', [key]);
  try {
    return rows[0] ? (JSON.parse(rows[0].value) as T) : null;
  } catch {
    return null;
  }
}

/** Every form's current code: the defaults with the administrator's corrections */
export async function getFormCodes(db: Queryable): Promise<Record<FormCodeKey, string>> {
  return { ...DEFAULT_FORM_CODES, ...((await readJson<FormCodes>(db, FORM_CODES_KEY)) ?? {}) };
}

export async function getSopReference(db: Queryable): Promise<SopReference> {
  return (await readJson<SopReference>(db, SOP_REFERENCE_KEY)) ?? DEFAULT_SOP_REFERENCE;
}

/** Saves the form codes and the SOP reference; the changes are audited with the reason */
export async function setFormCodes(
  db: Db,
  actor: Actor,
  codes: FormCodes,
  sop: SopReference,
  reason: string
): Promise<{ formCodes: Record<FormCodeKey, string>; sopReference: SopReference }> {
  return withTransaction(db, async (tx) => {
    const before = await getFormCodes(tx);
    const beforeSop = await getSopReference(tx);
    const after = { ...DEFAULT_FORM_CODES, ...codes };
    const changes = (Object.keys(after) as FormCodeKey[])
      .filter((k) => before[k] !== after[k])
      .map((k) => ({ form: k, from: before[k], to: after[k] }));
    const sopChanged = beforeSop.code !== sop.code || beforeSop.validUntilFa !== sop.validUntilFa;
    if (changes.length === 0 && !sopChanged) return { formCodes: before, sopReference: beforeSop };
    const upsert = `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    await tx.query(upsert, [FORM_CODES_KEY, JSON.stringify(overridesOf(after))]);
    await tx.query(upsert, [SOP_REFERENCE_KEY, JSON.stringify(sop)]);
    await appendAudit(tx, actor, {
      action: 'FORM_CODES_CHANGED',
      entityType: 'SYSTEM',
      entityId: 'form_codes',
      reason,
      details: { changes, ...(sopChanged ? { sop: { from: beforeSop, to: sop } } : {}) },
    });
    return { formCodes: after, sopReference: sop };
  });
}

const ROLE_MATRIX_KEY = 'role_permissions';

/**
 * What each role may do: the administrator's matrix, or the defaults while none is saved. Read
 * on every request, so a change applies at once on every server instance.
 */
export async function getRoleMatrix(db: Queryable): Promise<RoleMatrix> {
  const saved = await readJson<Partial<RoleMatrix>>(db, ROLE_MATRIX_KEY);
  // Permissions added since the matrix was saved start with their default roles
  return withLocks(saved ? withNewPermissionDefaults(saved) : DEFAULT_ROLE_PERMISSIONS);
}

/** Saves a new role matrix, signed by the administrator; each role's changes go to the audit trail */
export async function setRoleMatrix(db: Db, actor: Actor, input: unknown, reason: string, password: unknown): Promise<RoleMatrix> {
  let next: RoleMatrix;
  try {
    next = sanitizeRoleMatrix(input);
  } catch (err) {
    throw new HttpError(422, (err as Error).message, 'INVALID_ROLE_MATRIX');
  }
  const signature = { meaning: 'تغییر ماتریس دسترسی', entityType: 'SYSTEM', entityId: ROLE_MATRIX_KEY };
  return signedChange(db, actor, password, signature, {
    // No check of its own before the password: the matrix was checked above
    precheck: () => undefined,
    change: async (tx, sign) => {
      const before = await getRoleMatrix(tx);
      const changes = roleMatrixChanges(before, next);
      if (changes.length === 0) throw new HttpError(422, 'تغییری در ماتریس دسترسی ثبت نشده است.', 'NO_CHANGE');
      await tx.query(
        `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [ROLE_MATRIX_KEY, JSON.stringify(next)]
      );
      await appendAudit(tx, actor, {
        action: 'ROLE_PERMISSIONS_CHANGED',
        entityType: 'SYSTEM',
        entityId: ROLE_MATRIX_KEY,
        reason,
        details: { changes },
      });
      // Signed: the new matrix and the reason for it
      await sign({ matrix: next, reason });
      return next;
    },
  });
}
