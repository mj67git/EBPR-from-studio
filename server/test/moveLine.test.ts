import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Moving a batch record to another production line (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let admin: TestClient;
  const passwords: Record<string, string> = {};
  let cot: any;
  let method: any;

  const header = (batchNo: string) => ({
    batchNo,
    batchSize: '340 kg',
    batchSizeNumeric: 340,
    issueDateFa: '۱۴۰۵/۰۸/۰۵',
    issueDateEn: '27/10/2026',
    shamsiYear: '1405',
    previousProductNameAndBatch: '',
    requesterName: '',
    requesterRole: '',
    approverName: '',
    approverRole: '',
    requestRemarks: '',
  });
  const catalog = async () => (await officer.get('/api/catalog')).data;
  const move = (c: TestClient, productId: string, body: Record<string, unknown>) =>
    c.post(`/api/products/${productId}/move`, { reason: 'ثبت در خط اشتباه', password: passwords.admin, ...body });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['admin', ['ADMIN']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
    }
    officer = new TestClient(h.baseUrl);
    manager = new TestClient(h.baseUrl);
    admin = new TestClient(h.baseUrl);
    await officer.login('officer', passwords.officer);
    await manager.login('manager', passwords.manager);
    await admin.login('admin', passwords.admin);
    cot = (await catalog()).mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    await officer.post(`/api/mbrs/${cot.id}/batches`, { header: header('COT5040801') });
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('puts a reprocess method on its product line whatever line is sent', async () => {
    const created = await officer.post('/api/products', {
      templateMbrId: cot.id,
      code: 'COT-RP09',
      nameFa: 'ری پروسه کدئین',
      nameEn: 'Codeine (Reprocess)',
      unitId: 'LVHV_2',
      changeRequestId: await officer.approvedRequest('CREATE'),
      reprocessOfProductId: cot.productId,
    });
    expect(created.status).toBe(201);
    expect(created.data.mbr.unitId).toBe(cot.unitId);
    method = created.data.mbr;

    const imported = await officer.post('/api/products/import', {
      changeRequestId: await officer.approvedRequest('CREATE'),
      target: { kind: 'NEW', unitId: 'LVHV_2', blendOfProductId: cot.productId },
      product: { code: 'COT-MX09', nameFa: 'کدئین مخلوطی', nameEn: 'Codeine (Mixed)', productType: 'API', defaultBatchSizeNumeric: 100, batchSizeUnit: 'kg' },
      bomItems: [],
      manufacturingSteps: [{ equipmentName: 'بلندر', operationDescription: 'مخلوط کنید.', measurements: [] }],
      source: { fileName: 'mixed.docx', sha256: 'c'.repeat(64), issueCount: 0 },
    });
    expect(imported.status).toBe(201);
    expect(imported.data.mbr.unitId).toBe(cot.unitId);
  });

  it('is for the administrator only, signed, with a reason and a real change', async () => {
    expect((await move(manager, cot.productId, { unitId: 'LVHV_1', password: passwords.manager })).status).toBe(403);
    expect((await move(admin, cot.productId, { unitId: 'LVHV_1', password: 'wrong' })).status).toBe(401);
    expect((await move(admin, cot.productId, { unitId: 'LVHV_1', reason: ' ' })).status).toBe(422);
    expect((await move(admin, cot.productId, { unitId: 'NOWHERE' })).status).toBe(422);
    expect((await move(admin, cot.productId, { unitId: cot.unitId })).status).toBe(422);
    // A method stays on its product's line
    expect((await move(admin, method.productId, { unitId: 'LVHV_1' })).status).toBe(422);
  });

  it('moves every version, batch and method of the product, keeping their status', async () => {
    const res = await move(admin, cot.productId, { unitId: 'LVHV_1' });
    expect(res.status).toBe(200);
    const after = await catalog();
    const versions = after.mbrs.filter((m: any) => m.productId === cot.productId);
    expect(versions.every((m: any) => m.unitId === 'LVHV_1')).toBe(true);
    expect(versions.find((m: any) => m.id === cot.id).status).toBe('EFFECTIVE');
    expect(after.mbrs.filter((m: any) => m.reprocessOfProductId === cot.productId || m.blendOfProductId === cot.productId).every((m: any) => m.unitId === 'LVHV_1')).toBe(true);
    const batches = after.batches.filter((b: any) => b.productId === cot.productId);
    expect(batches.length).toBeGreaterThan(0);
    expect(batches.every((b: any) => b.unitId === 'LVHV_1')).toBe(true);

    const audit = await admin.get(`/api/audit?entityType=MBR&entityId=${res.data.mbrs.find((m: any) => m.productId === cot.productId && m.status === 'EFFECTIVE').id}`);
    const entry = audit.data.entries.find((e: any) => e.action === 'PRODUCT_MOVED_TO_LINE');
    expect(entry).toMatchObject({ reason: 'ثبت در خط اشتباه', details: { to: 'LVHV_1', methodsMoved: expect.arrayContaining(['COT-RP09', 'COT-MX09']) } });
  });
});
