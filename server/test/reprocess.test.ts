import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Reprocess methods and batches (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let production: TestClient;
  const passwords: Record<string, string> = {};
  let cot: any;
  let method: any;
  let parentId = '';

  const header = (overrides: Record<string, unknown> = {}) => ({
    batchSize: '50 kg',
    batchSizeNumeric: 50,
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
  const batches = async () => (await officer.get('/api/catalog')).data.batches;
  const reprocess = (c: TestClient, batchId: string, body: Record<string, unknown> = {}) =>
    c.post(`/api/batches/${batchId}/reprocess`, { methodMbrId: method.id, reason: 'ناخالصی خارج از حد', header: header(), ...body });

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
    const parent = await officer.post(`/api/mbrs/${cot.id}/batches`, { header: header({ batchNo: 'COT5040702', batchSize: '340 kg', batchSizeNumeric: 340 }) });
    parentId = parent.data.batch.id;
    // Only a batch back from production or with a deviation is reprocessed
    expect((await officer.track(parentId, { hasDeviation: true })).status).toBe(200);
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('defines a reprocess method as its own record of the product, approved like any MBR', async () => {
    const request = await officer.approvedRequest('CREATE');
    const product = { templateMbrId: cot.id, code: 'COT-RP01', nameFa: 'ری پروسه کدئین', nameEn: 'Codeine reprocess', unitId: 'PROD_1', changeRequestId: request };
    const bad = await officer.post('/api/products', { ...product, reprocessOfProductId: 'nope' });
    expect(bad.status).toBe(404);
    const created = await officer.post('/api/products', { ...product, reprocessOfProductId: cot.productId });
    expect(created.status).toBe(201);
    const draft = created.data.mbr;
    expect(draft).toMatchObject({ reprocessOfProductId: cot.productId, code: 'COT-RP01' });
    expect(draft.productId).not.toBe(cot.productId);
    expect((await officer.reviewMbr(draft.id, 'submit', passwords.officer)).status).toBe(200);
    const approved = await manager.reviewMbr(draft.id, 'approve', passwords.manager);
    expect(approved.status).toBe(200);
    method = approved.data.mbrs.find((m: any) => m.id === draft.id);

    // No method of a method, and no regular batches from a method
    const nested = await officer.post('/api/products', { ...product, code: 'X', changeRequestId: await officer.approvedRequest('CREATE'), reprocessOfProductId: method.productId });
    expect(nested.status).toBe(422);
    expect((await officer.post(`/api/mbrs/${method.id}/batches`, { header: header({ batchNo: 'X1' }) })).status).toBe(422);
  });

  it('requests a reprocess batch numbered on the parent, pending the QA manager', async () => {
    expect((await reprocess(production, parentId)).status).toBe(403);
    expect((await reprocess(officer, parentId, { methodMbrId: '' })).status).toBe(400);
    expect((await reprocess(officer, parentId, { reason: '' })).status).toBe(422);
    expect((await reprocess(officer, parentId, { methodMbrId: cot.id })).status).toBe(422);
    // A batch still in production, without a deviation, is not reprocessed
    const running = await officer.post(`/api/mbrs/${cot.id}/batches`, { header: header({ batchNo: 'COT5040703', batchSize: '340 kg', batchSizeNumeric: 340 }) });
    const refused = await reprocess(officer, running.data.batch.id);
    expect(refused.status).toBe(422);
    expect(refused.data.error).toMatch(/برگشت/);

    const res = await reprocess(officer, parentId);
    expect(res.status).toBe(201);
    expect(res.data.batch).toMatchObject({
      batchNo: 'COT5040702.1',
      productId: cot.productId,
      mbrId: method.id,
      isReprocessBatch: true,
      parentBatchNo: 'COT5040702',
      batchSize: '50 kg',
      reprocessApproval: { status: 'PENDING' },
    });
    expect(res.data.parent).toMatchObject({ isReprocessed: true, reprocessChildrenBatchNos: ['COT5040702.1'] });

    // Not printable before approval
    const print = await officer.post(`/api/batches/${res.data.batch.id}/issuances/original`);
    expect(print.status).toBe(422);
    expect(print.data.error).toContain('تأیید مدیر');
  });

  it('is approved by the QA manager with an e-signature, then prints', async () => {
    const child = (await batches()).find((b: any) => b.batchNo === 'COT5040702.1');
    expect((await officer.post(`/api/batches/${child.id}/reprocess/approve`, { password: passwords.officer })).status).toBe(403);
    expect((await manager.post(`/api/batches/${child.id}/reprocess/approve`, { password: 'wrong' })).status).toBe(401);
    const ok = await manager.post(`/api/batches/${child.id}/reprocess/approve`, { password: passwords.manager });
    expect(ok.status).toBe(200);
    expect(ok.data.batch.reprocessApproval).toMatchObject({ status: 'APPROVED' });
    const signatures = await manager.get(`/api/signatures?entityType=BATCH&entityId=${child.id}`);
    expect(signatures.data.signatures[0].meaning).toContain('COT5040702.1');
    expect((await officer.post(`/api/batches/${child.id}/issuances/original`)).status).toBe(200);
  });

  it('numbers a reprocess of the reprocess on the original batch, and a rejected one frees its number', async () => {
    const first = (await batches()).find((b: any) => b.batchNo === 'COT5040702.1');
    expect((await officer.track(first.id, { hasDeviation: true })).status).toBe(200);
    const second = await reprocess(officer, first.id);
    expect(second.data.batch).toMatchObject({ batchNo: 'COT5040702.2', parentBatchNo: 'COT5040702.1' });

    expect((await manager.post(`/api/batches/${second.data.batch.id}/reprocess/reject`, { reason: '' })).status).toBe(422);
    const rejected = await manager.post(`/api/batches/${second.data.batch.id}/reprocess/reject`, { reason: 'روش انتخاب‌شده مناسب نیست' });
    expect(rejected.status).toBe(200);
    expect(rejected.data.parent).toMatchObject({ batchNo: 'COT5040702.1', isReprocessed: false, reprocessChildrenBatchNos: [] });
    expect((await batches()).some((b: any) => b.batchNo === 'COT5040702.2')).toBe(false);

    const audit = await manager.get(`/api/audit?entityType=BATCH&entityId=${second.data.batch.id}`);
    expect(audit.data.entries.map((e: any) => e.action).sort()).toEqual(['BATCH_REPROCESS_REJECTED', 'BATCH_REPROCESS_REQUESTED']);
    // An approved batch cannot be rejected
    expect((await manager.post(`/api/batches/${first.id}/reprocess/reject`, { reason: 'x' })).status).toBe(422);

    const again = await reprocess(officer, first.id);
    expect(again.data.batch.batchNo).toBe('COT5040702.2');
  });

  it('starts a reprocess from the method by the parent number, in the software or issued before it', async () => {
    const byNo = (c: TestClient, parentBatchNo: string, body: Record<string, unknown> = {}) =>
      c.post('/api/reprocess', { methodMbrId: method.id, parentBatchNo, reason: 'OOS', header: header(), ...body });
    expect((await byNo(production, 'COT4010101')).status).toBe(403);
    expect((await byNo(officer, ' ')).status).toBe(400);
    expect((await byNo(officer, 'COT4010101', { reason: '' })).status).toBe(422);

    // A batch in the software is used as the parent
    const inSystem = await byNo(officer, 'cot5040702');
    expect(inSystem.status).toBe(201);
    expect(inSystem.data.batch).toMatchObject({ batchNo: 'COT5040702.3', parentBatchNo: 'COT5040702' });
    expect(inSystem.data.parent.reprocessChildrenBatchNos).toContain('COT5040702.3');

    // A batch issued before the software: numbered on the typed number, pending the QA manager
    const outside = await byNo(officer, 'cot4010101');
    expect(outside.status).toBe(201);
    expect(outside.data.parent).toBeNull();
    expect(outside.data.batch).toMatchObject({
      batchNo: 'COT4010101.1',
      productId: cot.productId,
      parentBatchNo: 'COT4010101',
      parentOutsideSystem: true,
      reprocessApproval: { status: 'PENDING' },
    });
    expect((await byNo(officer, 'COT4010101')).data.batch.batchNo).toBe('COT4010101.2');
    const id = outside.data.batch.id;
    expect((await officer.post(`/api/batches/${id}/issuances/original`)).status).toBe(422);
    expect((await manager.post(`/api/batches/${id}/reprocess/approve`, { password: passwords.manager })).status).toBe(200);
    expect((await officer.post(`/api/batches/${id}/issuances/original`)).status).toBe(200);

    // Rejecting a reprocess whose parent is outside the software
    const second = (await batches()).find((b: any) => b.batchNo === 'COT4010101.2');
    const rejected = await manager.post(`/api/batches/${second.id}/reprocess/reject`, { reason: 'تکراری' });
    expect(rejected.status).toBe(200);
    expect(rejected.data.parent).toBeNull();
  });
});
