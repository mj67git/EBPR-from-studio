import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

/**
 * The divisions of the plant: a user of the API division sees and acts on the API lines only, a
 * user of the finished-products (syrup) division on the syrup line only, the administrator on
 * every line; for the catalog, single records, new records, prints, complaints and the audit trail.
 */
describe.skipIf(!TEST_DATABASE_URL)('Divisions of the plant (PostgreSQL)', () => {
  let h: Harness;
  const c: Record<'manager' | 'api' | 'syrup' | 'finishManager' | 'admin' | 'regFp', TestClient> = {} as never;
  let adminPassword = '';
  let finishManagerPassword = '';
  let syrupMbr = '';
  let syrupBatch = '';
  let apiMbr = '';
  let apiBatch = '';

  const header = (batchNo: string) => ({
    batchNo,
    batchSize: '500 L',
    batchSizeNumeric: 500,
    issueDateFa: '1405/09/02',
    issueDateEn: '',
    shamsiYear: '1405',
    previousProductNameAndBatch: '',
    requesterName: '',
    requesterRole: '',
    approverName: '',
    approverRole: '',
    requestRemarks: '',
  });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['api', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['syrup', ['FINISH_QA_OFFICER']],
      ['finishManager', ['FINISH_TECHNICAL_MANAGER']],
      ['admin', ['ADMIN']],
      // The finished-products regulatory head: the syrup division, with the registers
      ['regFp', ['REGULATORY_FP_HEAD']],
    ] as const) {
      const u = await h.createUser(`div.${name}`, [...roles]);
      c[name] = new TestClient(h.baseUrl);
      await c[name].login(`div.${name}`, u.password);
      if (name === 'admin') adminPassword = u.password;
      if (name === 'finishManager') finishManagerPassword = u.password;
    }
    // A syrup product, made effective, with one batch: through the API, as the administrator
    const request = await c.admin.post('/api/change-requests', {
      fields: { formDate: '1405/09/01', requestType: 'CREATE', requestingUnit: 'خط شربت ۱', documentName: 'شربت آزمایشی', reason: 'آزمون', requesterManager: 'مدیر', qaDecision: 'APPROVED' },
    });
    const imported = await c.admin.post('/api/products/import', {
      changeRequestId: request.data.changeRequest.id,
      target: { kind: 'NEW', unitId: 'FINISH_1' },
      product: { code: 'SYR-01', nameFa: 'شربت آزمایشی', nameEn: 'Test Syrup', productType: 'FINISHED_PRODUCT', defaultBatchSizeNumeric: 500, batchSizeUnit: 'L' },
      bomItems: [{ materialCode: '1', materialName: 'شکر', unit: 'kg', standardAmount: '50', quantity: { value: 50, scaling: 'PROPORTIONAL', decimals: 0 } }],
      manufacturingSteps: [{ equipmentName: 'مخزن', operationDescription: 'حل کنید.', measurements: [{ resultPrompt: '-', finalAdjustment: '-' }] }],
      source: { fileName: 'syrup.docx', sha256: 'b'.repeat(64), issueCount: 0 },
    });
    expect(imported.status).toBe(201);
    syrupMbr = imported.data.mbr.id;
    expect((await c.admin.reviewMbr(syrupMbr, 'submit', adminPassword)).status).toBe(200);
    expect((await c.api.get(`/api/mbrs/${syrupMbr}`)).status).toBe(404);
    expect((await c.manager.post(`/api/mbrs/${syrupMbr}/approve`, { password: 'irrelevant', rowVersion: 1 })).status).toBe(404);
    expect((await c.finishManager.reviewMbr(syrupMbr, 'approve', finishManagerPassword)).status).toBe(200);
    const issued = await c.admin.post(`/api/mbrs/${syrupMbr}/batches`, { header: header('SYR5090100') });
    expect(issued.status).toBe(201);
    syrupBatch = issued.data.batch.id;
    // An API product and batch from the demo catalog
    const catalog = (await c.admin.get('/api/catalog')).data;
    apiMbr = catalog.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE').id;
    apiBatch = catalog.batches.find((b: any) => b.unitId === 'PROD_1').id;
  }, 120_000);

  afterAll(async () => {
    await h?.close();
  });

  it('lists the records of the user’s lines only; the administrator sees every line', async () => {
    const units = async (who: keyof typeof c) => {
      const data = (await c[who].get('/api/catalog')).data;
      return { mbrs: new Set(data.mbrs.map((m: any) => m.unitId)), batches: new Set(data.batches.map((b: any) => b.unitId)) };
    };
    const api = await units('api');
    expect(api.mbrs.has('FINISH_1') || api.batches.has('FINISH_1')).toBe(false);
    expect(api.batches.has('PROD_1')).toBe(true);
    const syrup = await units('syrup');
    expect([...syrup.mbrs]).toEqual(['FINISH_1']);
    expect([...syrup.batches]).toEqual(['FINISH_1']);
    const admin = await units('admin');
    expect(admin.batches.has('FINISH_1') && admin.batches.has('PROD_1')).toBe(true);
    // The finished-products regulatory head is in the syrup division
    expect([...new Set((await c.regFp.get('/api/catalog')).data.batches.map((b: any) => b.unitId))]).toEqual(['FINISH_1']);
  });

  it('answers «not found» for a record of another division, and refuses to act on it', async () => {
    expect((await c.syrup.get(`/api/batches/${apiBatch}`)).status).toBe(404);
    expect((await c.syrup.get(`/api/mbrs/${apiMbr}`)).status).toBe(404);
    expect((await c.api.get(`/api/batches/${syrupBatch}`)).status).toBe(404);
    expect((await c.api.get(`/api/mbrs/${syrupMbr}`)).status).toBe(404);
    expect((await c.syrup.get(`/api/batches/${syrupBatch}`)).status).toBe(200);
    expect((await c.syrup.post(`/api/mbrs/${apiMbr}/batches`, { header: header('COT5090900') })).status).toBe(404);
    expect((await c.api.track(syrupBatch, { expiryDateFa: '1408/01/01' })).status).toBe(404);
    expect((await c.admin.get(`/api/batches/${apiBatch}`)).status).toBe(200);
  });

  it('refuses a new record on a line of another division', async () => {
    const res = await c.syrup.post('/api/products/import', {
      changeRequestId: 'x',
      target: { kind: 'NEW', unitId: 'PROD_1' },
      product: { code: 'X-01', nameFa: 'x', productType: 'API', defaultBatchSizeNumeric: 1 },
      source: { fileName: 'x.docx', sha256: 'c'.repeat(64) },
    });
    expect(res.status).toBe(403);
    expect(res.data.error).toContain('بخش API');
  });

  it('keeps prints, complaints, change requests and the audit trail to the user’s lines', async () => {
    // A complaint on the syrup batch
    const complaint = await c.admin.post('/api/complaints', {
      fields: { complainant: 'مشتری', receivedDateFa: '1405/09/01', customerLetterNo: 'L-1', customerLetterDateFa: '1405/09/01', batchId: syrupBatch, complaintAreas: ['QUALITY'], description: 'آزمون' },
    });
    expect(complaint.status).toBe(201);
    const complaintsOf = async (who: keyof typeof c) => (await c[who].get('/api/catalog')).data.complaints.map((x: any) => x.id);
    expect(await complaintsOf('regFp')).toContain(complaint.data.complaint.id);
    expect(await complaintsOf('api')).not.toContain(complaint.data.complaint.id);
    // The syrup QA role does not have the complaints register at all (the role matrix)
    expect(await complaintsOf('syrup')).toEqual([]);
    // The change request that created the syrup product
    const requestsOf = async (who: keyof typeof c) => (await c[who].get('/api/catalog')).data.changeRequests.map((x: any) => x.requestingUnit);
    expect(await requestsOf('regFp')).toContain('خط شربت ۱');
    expect(await requestsOf('api')).not.toContain('خط شربت ۱');
    expect(await requestsOf('syrup')).toEqual([]);
    // Printed copies
    expect((await c.admin.post(`/api/batches/${syrupBatch}/issuances/original`)).status).toBe(200);
    const printsOf = async (who: keyof typeof c) => (await c[who].get('/api/reports/issuances')).data.issuances.map((i: any) => i.batchId);
    expect(await printsOf('syrup')).toContain(syrupBatch);
    expect(await printsOf('api')).not.toContain(syrupBatch);
    // The audit trail: the syrup batch's entries are not the API user's; sign-ins stay visible to readers
    const audit = (await c.manager.get('/api/audit?limit=500')).data.entries;
    expect(audit.some((e: any) => e.entityId === syrupBatch)).toBe(false);
    expect(audit.some((e: any) => e.action === 'LOGIN')).toBe(true);
    const all = (await c.admin.get('/api/audit?limit=500')).data.entries;
    expect(all.some((e: any) => e.entityId === syrupBatch)).toBe(true);
  });

  it('keeps reprint approval within the requester’s division', async () => {
    const request = await c.admin.post(`/api/batches/${syrupBatch}/issuances/reprint-requests`, { reason: 'آزمون تفکیک خط', pages: [1] });
    expect(request.status).toBe(201);
    const id = request.data.issuance.id;
    expect((await c.manager.post(`/api/issuances/${id}/approve`, { password: 'irrelevant' })).status).toBe(404);
    expect((await c.finishManager.post(`/api/issuances/${id}/approve`, { password: finishManagerPassword })).status).toBe(200);
  });
});
