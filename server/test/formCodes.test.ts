import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Form codes managed by the administrator (PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};
  let mbrId = '';

  const header = (batchNo: string) => ({
    batchNo,
    batchSize: '340 kg',
    batchSizeNumeric: 340,
    issueDateFa: '۱۴۰۵/۰۸/۰۳',
    issueDateEn: '25/10/2026',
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
      ['officer', ['QA_OFFICER']],
      ['admin', ['ADMIN']],
    ] as const) {
      const { password } = await h.createUser(name, [...roles]);
      clients[name] = new TestClient(h.baseUrl);
      await clients[name].login(name, password);
    }
    mbrId = (await clients.officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE').id;
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('lists the current codes and the SOP reference; the yield form is under SOP-022', async () => {
    const settings = (await clients.officer.get('/api/settings')).data;
    expect(settings.formCodes.EFFICIENCY).toBe('TEM-QA-SOP-022/F.11.01');
    expect(settings.sopReference).toEqual({ code: 'TEM-QA-SOP-022.01', validUntilFa: '۱۴۰۸/۰۴/۲۸' });
  });

  it('is changed by the administrator only, with a reason, and audited', async () => {
    const body = (patch: Record<string, unknown> = {}) => ({
      formCodes: { STEPS: 'TEM-QA-SOP-022/F.07.00' },
      sopReference: { code: 'TEM-QA-SOP-022.01', validUntilFa: '۱۴۰۸/۰۴/۲۸' },
      reason: 'کد فرم مراحل طبق فایل Word',
      ...patch,
    });
    expect((await clients.officer.put('/api/settings/form-codes', body())).status).toBe(403);
    expect((await clients.admin.put('/api/settings/form-codes', body({ formCodes: { STEPS: '!' } }))).status).toBe(400);
    expect((await clients.admin.put('/api/settings/form-codes', body({ sopReference: { code: 'X', validUntilFa: '' } }))).status).toBe(400);
    expect((await clients.admin.put('/api/settings/form-codes', body({ reason: '' }))).status).toBe(400);

    const first = await clients.officer.post(`/api/mbrs/${mbrId}/batches`, { header: header('COT5030811') });
    expect(first.data.batch.formCodes.STEPS).toBe('TEM-QA-SOP-022/F.06.00');

    const res = await clients.admin.put('/api/settings/form-codes', body());
    expect(res.status).toBe(200);
    expect(res.data.formCodes.STEPS).toBe('TEM-QA-SOP-022/F.07.00');
    const audit = await clients.admin.get('/api/audit?entityType=SYSTEM&entityId=form_codes');
    expect(audit.data.entries[0]).toMatchObject({
      action: 'FORM_CODES_CHANGED',
      details: { changes: [{ form: 'STEPS', from: 'TEM-QA-SOP-022/F.06.00', to: 'TEM-QA-SOP-022/F.07.00' }] },
    });

    // New batches take the new code; a batch issued before keeps its own
    const second = await clients.officer.post(`/api/mbrs/${mbrId}/batches`, { header: header('COT5030812') });
    expect(second.data.batch.formCodes.STEPS).toBe('TEM-QA-SOP-022/F.07.00');
    expect((await clients.officer.get(`/api/batches/${first.data.batch.id}`)).data.batch.formCodes.STEPS).toBe('TEM-QA-SOP-022/F.06.00');
  });
});
