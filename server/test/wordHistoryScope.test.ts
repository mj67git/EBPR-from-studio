import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../db/pool';
import { appendAudit, SYSTEM_ACTOR } from '../repositories/audit';
import { getMbr, insertMbr } from '../repositories/catalog';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('CYB-01 Word import history scope (synthetic PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['api', ['QA_OFFICER']],
      ['finish', ['FINISH_QA_OFFICER']],
      ['both', ['QA_OFFICER', 'FINISH_QA_OFFICER']],
      ['admin', ['ADMIN']],
      ['withoutImport', ['QA_MANAGER']],
    ] as const) {
      const user = await h.createUser(`cyb01.${name}`, [...roles]);
      clients[name] = new TestClient(h.baseUrl);
      await clients[name].login(`cyb01.${name}`, user.password);
    }
  }, 60_000);

  afterAll(async () => { await h?.close(); });

  it('filters by the MBR line before newest-five and hides missing or unknown origins', async () => {
    const apiId = (await clients.admin.get('/api/catalog')).data.mbrs
      .find((mbr: { code: string; status: string }) => mbr.code === 'COT-01' && mbr.status === 'EFFECTIVE').id;
    const original = await getMbr(h.db, apiId);
    const finish = { ...original, id: 'cyb01-finish-mbr', productId: 'cyb01-finish-product', code: 'CYB-FIN', unitId: 'FINISH_1' as const };
    const unknownLine = { ...original, id: 'cyb01-unknown-line-mbr', productId: 'cyb01-unknown-product', code: 'CYB-UNKNOWN', unitId: 'UNKNOWN_LINE' as typeof original.unitId };
    const sha = 'e'.repeat(64);
    const mixedSha = 'f'.repeat(64);
    await withTransaction(h.db, async (tx) => {
      await insertMbr(tx, finish, null);
      await insertMbr(tx, unknownLine, null);
      const record = (entityId: string, code: string, entityType = 'MBR', sourceSha = sha) => appendAudit(tx, SYSTEM_ACTOR, {
        action: 'MBR_IMPORTED', entityType, entityId,
        details: { sha256: sourceSha, code, version: 1, fileName: `${code}.docx` },
      });
      for (let i = 0; i < 5; i++) await record(apiId, `API-${i}`);
      for (let i = 0; i < 6; i++) await record(finish.id, `FIN-${i}`);
      await record('missing-mbr', 'MISSING');
      await record(unknownLine.id, 'UNKNOWN-LINE');
      await record(apiId, 'WRONG-TYPE', 'BATCH');
      await record(apiId, 'API-MIXED', 'MBR', mixedSha);
      await record(finish.id, 'FIN-MIXED', 'MBR', mixedSha);
    });

    const path = `/api/products/import/source/${sha}`;
    const imports = async (name: string) => {
      const response = await clients[name].get(path);
      expect(response.status).toBe(200);
      return response.data.imports as Array<{ atIso: string; by: string; code: string; version: number; fileName: string }>;
    };
    expect((await clients.withoutImport.get(path)).status).toBe(403);
    expect((await imports('api')).map((entry) => entry.code)).toEqual(['API-4', 'API-3', 'API-2', 'API-1', 'API-0']);
    expect((await imports('finish')).map((entry) => entry.code)).toEqual(['FIN-5', 'FIN-4', 'FIN-3', 'FIN-2', 'FIN-1']);
    for (const name of ['both', 'admin']) {
      const rows = await imports(name);
      expect(rows.map((entry) => entry.code)).toEqual(['FIN-5', 'FIN-4', 'FIN-3', 'FIN-2', 'FIN-1']);
      expect(Object.keys(rows[0]).sort()).toEqual(['atIso', 'by', 'code', 'fileName', 'version']);
      expect(rows[0].fileName).toBe('FIN-5.docx');
      expect(rows[0].version).toBe(1);
    }
    expect((await clients.api.get(`/api/products/import/source/${mixedSha}`)).data.imports.map((entry: { code: string }) => entry.code)).toEqual(['API-MIXED']);
    expect((await clients.finish.get(`/api/products/import/source/${mixedSha}`)).data.imports.map((entry: { code: string }) => entry.code)).toEqual(['FIN-MIXED']);
    for (const name of ['both', 'admin']) {
      expect((await clients[name].get(`/api/products/import/source/${mixedSha}`)).data.imports.map((entry: { code: string }) => entry.code))
        .toEqual(['FIN-MIXED', 'API-MIXED']);
    }
  });
});
