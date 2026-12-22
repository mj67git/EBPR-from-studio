import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Blended batches (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let production: TestClient;
  const passwords: Record<string, string> = {};
  let cot: any;
  let method: any;
  let parentId = '';

  const header = (overrides: Record<string, unknown> = {}) => ({
    batchNo: 'COT5040904',
    batchSize: '',
    batchSizeNumeric: 73.18,
    issueDateFa: '۱۴۰۵/۰۸/۰۵',
    issueDateEn: '27/10/2026',
    shamsiYear: '1405',
    previousProductNameAndBatch: '',
    requesterName: '',
    requesterRole: '',
    approverName: '',
    approverRole: '',
    requestRemarks: '',
    ...overrides,
  });
  const blend = (c: TestClient, body: Record<string, unknown> = {}) =>
    c.post(`/api/batches/${parentId}/blend`, { methodMbrId: method.id, header: header(), sourceBatchNos: ['COT5040701', 'NOPE'], ...body });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['production', ['PRODUCTION']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
    }
    officer = new TestClient(h.baseUrl);
    manager = new TestClient(h.baseUrl);
    production = new TestClient(h.baseUrl);
    await officer.login('officer', passwords.officer);
    await manager.login('manager', passwords.manager);
    await production.login('production', passwords.production);
    cot = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    for (const batchNo of ['COT5040701', 'COT5040702']) {
      const issued = await officer.post(`/api/mbrs/${cot.id}/batches`, { header: header({ batchNo, batchSize: '340 kg', batchSizeNumeric: 340 }) });
      parentId ||= issued.data.batch.id;
    }
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('defines a blending method with a blank batch sheet, approved like any MBR', async () => {
    const created = await officer.post('/api/products', {
      templateMbrId: cot.id,
      code: 'COT-MX01',
      nameFa: 'کدئین سنتز مخلوطی',
      nameEn: 'Codeine (Mixed)',
      unitId: 'PROD_1',
      changeRequestId: await officer.approvedRequest('CREATE'),
      blendOfProductId: cot.productId,
    });
    expect(created.status).toBe(201);
    const draft = created.data.mbr;
    expect(draft.blendOfProductId).toBe(cot.productId);
    const saved = await officer.put(`/api/mbrs/${draft.id}`, { rowVersion: draft.rowVersion, changes: { bomItems: [] } });
    expect(saved.status).toBe(200);
    expect((await officer.reviewMbr(draft.id, 'submit', passwords.officer)).status).toBe(200);
    const approved = await manager.reviewMbr(draft.id, 'approve', passwords.manager);
    expect(approved.status).toBe(200);
    method = approved.data.mbrs.find((m: any) => m.id === draft.id);
    expect((await officer.post(`/api/mbrs/${method.id}/batches`, { header: header() })).status).toBe(422);
  });

  it('issues a blended batch with the typed number and size, printable right away', async () => {
    expect((await blend(production)).status).toBe(403);
    expect((await blend(officer, { header: header({ batchNo: 'COT5040705' }) })).status).toBe(422);
    expect((await blend(officer, { header: header({ batchSizeNumeric: 0 }) })).status).toBe(422);
    const res = await blend(officer);
    expect(res.status).toBe(201);
    expect(res.data.batch).toMatchObject({
      batchNo: 'COT5040904',
      productId: cot.productId,
      mbrId: method.id,
      isBlendBatch: true,
      batchSize: '73.18 kg',
      bomItems: [],
      blendSourceBatchNos: ['COT5040701'],
    });
    expect((await blend(officer)).status).toBe(422); // duplicate number
    expect((await officer.post(`/api/batches/${res.data.batch.id}/issuances/original`)).status).toBe(200);
    const audit = await manager.get(`/api/audit?entityType=BATCH&entityId=${res.data.batch.id}`);
    expect(audit.data.entries.some((e: any) => e.action === 'BATCH_BLEND_ISSUED')).toBe(true);
  });

  it('issues a blended batch from the method itself', async () => {
    expect((await production.post(`/api/mbrs/${method.id}/blend`, { header: header({ batchNo: 'COT5040905' }) })).status).toBe(403);
    expect((await officer.post(`/api/mbrs/${cot.id}/blend`, { header: header({ batchNo: 'COT5040905' }) })).status).toBe(422);
    const res = await officer.post(`/api/mbrs/${method.id}/blend`, { header: header({ batchNo: 'COT5040905' }), sourceBatchNos: ['COT5040702'] });
    expect(res.status).toBe(201);
    expect(res.data.batch).toMatchObject({ batchNo: 'COT5040905', productId: cot.productId, isBlendBatch: true, blendSourceBatchNos: ['COT5040702'] });
  });

  it('imports a blending record from Word without its blank batch-sheet rows', async () => {
    const res = await officer.post('/api/products/import', {
      changeRequestId: await officer.approvedRequest('CREATE'),
      target: { kind: 'NEW', unitId: 'PROD_1', blendOfProductId: cot.productId },
      product: { code: 'COT-MX02', nameFa: 'کدئین مخلوطی', nameEn: 'Codeine (Mixed)', productType: 'API', defaultBatchSizeNumeric: 73.18, batchSizeUnit: 'kg' },
      bomItems: [
        { materialCode: '', materialName: '', unit: '', standardAmount: '' },
        { materialCode: '', materialName: ' ', unit: '', standardAmount: '' },
      ],
      manufacturingSteps: [{ equipmentName: 'بلندر', operationDescription: 'بچ‌ها را ۳۰ دقیقه مخلوط کنید.', measurements: [] }],
      source: { fileName: 'STPMixed.docx', sha256: 'b'.repeat(64), issueCount: 0 },
    });
    expect(res.status).toBe(201);
    expect(res.data.mbr).toMatchObject({ blendOfProductId: cot.productId, bomItems: [] });
  });
});
