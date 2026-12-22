import { describe, expect, it } from 'vitest';
import { seedDemoCatalog } from '../bootstrap';
import { migrate } from '../db/migrate';
import { createPool, withTransaction } from '../db/pool';
import { appendAudit, SYSTEM_ACTOR, verifyAuditChain } from '../repositories/audit';
import {
  findMbrByCode,
  getProductMbrMetadata,
  listMbrMetadata,
  listMbrs,
  productExists,
} from '../repositories/catalog';

async function setupPglite() {
  const db = createPool('pglite://memory');
  await migrate(db);
  return db;
}

describe('Phase 2 DB and audit optimizations (PGlite)', () => {
  it('streams verifyAuditChain across keyset batches and detects later-batch tampering', async () => {
    const db = await setupPglite();
    try {
      const ids: string[] = [];
      await withTransaction(db, async (tx) => {
        for (let i = 0; i < 13; i++) {
          ids.push(
            await appendAudit(tx, SYSTEM_ACTOR, {
              action: 'BATCH_ISSUED',
              entityType: 'BATCH',
              entityId: `batch-${i}`,
              reason: `test-${i}`,
            })
          );
        }
      });

      expect(await verifyAuditChain(db, 4)).toEqual({ ok: true, checked: 13 });

      const targetId = ids[9];
      const client = await db.connect();
      try {
        await client.query('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update');
        await client.query(`UPDATE audit_log SET reason = 'tampered' WHERE id = $1::bigint`, [targetId]);
        await client.query('ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update');
      } finally {
        client.release();
      }

      const tampered = await verifyAuditChain(db, 4);
      expect(tampered).toEqual({ ok: false, checked: 10, brokenAtId: targetId });
    } finally {
      await db.end();
    }
  });

  it('applies migration 015 targeted indexes', async () => {
    const db = await setupPglite();
    try {
      const { rows } = await db.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
        [[
          'audit_log_action_id_idx',
          'mbrs_unit_id_idx',
          'mbrs_code_key_idx',
          'batches_summary_unit_idx',
        ]]
      );
      expect(rows.map((r) => r.indexname).sort()).toEqual([
        'audit_log_action_id_idx',
        'batches_summary_unit_idx',
        'mbrs_code_key_idx',
        'mbrs_unit_id_idx',
      ]);
    } finally {
      await db.end();
    }
  });

  it('serves narrow MBR metadata, existence, and code lookups matching full documents', async () => {
    const db = await setupPglite();
    try {
      await seedDemoCatalog(db);
      const full = await listMbrs(db);
      const meta = await listMbrMetadata(db);
      expect(meta).toHaveLength(full.length);
      expect(meta.map((m) => ({ id: m.id, productId: m.productId, version: m.version, code: m.code, unitId: m.unitId }))).toEqual(
        full.map((m) => ({ id: m.id, productId: m.productId, version: m.version, code: m.code, unitId: m.unitId }))
      );

      const sample = full[0];
      expect(await productExists(db, sample.productId)).toBe(true);
      expect(await productExists(db, 'missing-product-id')).toBe(false);

      expect(await findMbrByCode(db, `  ${sample.code.toLowerCase()}  `)).toEqual({
        code: sample.code,
        nameFa: sample.nameFa,
      });
      expect(await findMbrByCode(db, 'NON-EXISTENT-CODE')).toBeUndefined();

      const productMeta = await getProductMbrMetadata(db, sample.productId);
      expect(productMeta.map((m) => m.id)).toEqual(
        full.filter((m) => m.productId === sample.productId).map((m) => m.id)
      );
    } finally {
      await db.end();
    }
  });
});
