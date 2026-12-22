import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePageCode } from '../../src/domain/issuance';
import { signSerial } from '../services/qrSigning';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Hand-over of the paper record, checked by eye (PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};
  const passwords: Record<string, string> = {};
  let batchId = '';

  const header = {
    batchNo: 'COT5039701',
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
  };
  const returnBody = (patch: Record<string, unknown> = {}) => ({
    returnDateFa: '۱۴۰۵/۰۸/۰۶',
    visuallyChecked: true,
    deviation: { formNo: 'DEV-1405-031', reason: 'افت دمای راکتور در مرحله ۳' },
    yieldPercent: 91.5,
    yieldStatus: 'BELOW',
    password: passwords.regulatory,
    ...patch,
  });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['regulatory', ['REGULATORY_EXPERT']],
      ['production', ['PRODUCTION']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
      clients[name] = new TestClient(h.baseUrl);
      await clients[name].login(name, passwords[name]);
    }
    const mbr = (await clients.officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    batchId = (await clients.officer.post(`/api/mbrs/${mbr.id}/batches`, { header })).data.batch.id;
    expect((await clients.officer.post(`/api/batches/${batchId}/issuances/original`)).status).toBe(200);
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is recorded by the regulatory unit with a reason for a deviation, and never twice', async () => {
    expect((await clients.production.post(`/api/batches/${batchId}/return`, returnBody({ password: passwords.production }))).status).toBe(403);
    expect((await clients.regulatory.post(`/api/batches/${batchId}/return`, returnBody({ visuallyChecked: false }))).status).toBe(422);
    expect((await clients.regulatory.post(`/api/batches/${batchId}/return`, returnBody({ deviation: { formNo: '', reason: 'x' } }))).status).toBe(422);
    expect((await clients.regulatory.post(`/api/batches/${batchId}/return`, returnBody({ yieldPercent: 'زیاد' }))).status).toBe(422);
    expect((await clients.regulatory.post(`/api/batches/${batchId}/return`, returnBody({ password: 'wrong' }))).status).toBe(401);

    const res = await clients.regulatory.post(`/api/batches/${batchId}/return`, returnBody());
    expect(res.status).toBe(200);
    expect(res.data.batch).toMatchObject({
      status: 'COMPLETED_RETURNED',
      returnDateFa: '۱۴۰۵/۰۸/۰۶',
      hasDeviation: true,
      deviationFormNo: 'DEV-1405-031',
      deviationDescription: 'افت دمای راکتور در مرحله ۳',
      yieldPercent: 91.5,
      yieldStatus: 'BELOW',
      returnCheck: { returnDateFa: '۱۴۰۵/۰۸/۰۶' },
    });
    expect((await clients.regulatory.post(`/api/batches/${batchId}/return`, returnBody())).status).toBe(422);
  });

  it('keeps printed copies open without serial-level evidence, while signing the visual hand-over', async () => {
    const overview = (await clients.officer.get(`/api/batches/${batchId}/issuances`)).data;
    expect(overview.issuances.some((i: any) => i.status === 'ISSUED')).toBe(true);
    expect(overview.reconciliations[0]).toMatchObject({ complete: true, note: 'تطبیق چشمی' });
    const audit = await clients.manager.get(`/api/audit?entityType=BATCH&entityId=${batchId}`);
    const entry = audit.data.entries.find((e: any) => e.action === 'BATCH_RETURN_CHECKED');
    expect(entry.details).toMatchObject({ method: 'VISUAL', copiesReturned: 0, yieldPercent: 91.5, yieldStatus: 'BELOW', deviation: { formNo: 'DEV-1405-031' } });
    const sig = await clients.officer.get(`/api/signatures?entityType=BATCH&entityId=${batchId}`);
    expect(sig.data.signatures.map((s: any) => s.meaning)).toContain('تحویل و تطبیق چشمی بچ‌رکورد COT5039701');
  });

  it('can reconcile the identified printed copy after the visual hand-over', async () => {
    const copy = (await clients.officer.get(`/api/batches/${batchId}/issuances`)).data.issuances[0];
    const key = (await h.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'qr_signing_key'`)).rows[0].value;
    const codes = [1, 2, 3].map((page) => encodePageCode(copy.serial, page, 3, signSerial(key, copy.serial)));
    const checked = await clients.officer.post(`/api/batches/${batchId}/reconciliation`, {
      codes, note: '', documentId: null, password: passwords.officer,
    });
    expect(checked.status).toBe(201);
    expect(checked.data.batch.status).toBe('COMPLETED_RETURNED');
    expect((await clients.officer.get(`/api/batches/${batchId}/issuances`)).data.issuances[0].status).toBe('RETURNED');
  });

  it('saves the yield reference of a draft MBR, clean, and checks it before approval', async () => {
    const mbr = (await clients.officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    const created = await clients.officer.post(`/api/products/${mbr.productId}/versions`, {
      changeRequestId: await clients.officer.approvedRequest('CHANGE', mbr.productId),
    });
    const draft = created.data.mbr;
    const saved = await clients.officer.put(`/api/mbrs/${draft.id}`, {
      rowVersion: draft.rowVersion,
      changes: { yieldReference: { standardQuantity: 250, unit: ' kg ', minPercent: 95, maxPercent: 'x', extra: 1 } },
    });
    expect(saved.data.mbr.yieldReference).toEqual({ standardQuantity: 250, unit: 'kg', minPercent: 95, maxPercent: null });
    const cleared = await clients.officer.put(`/api/mbrs/${draft.id}`, {
      rowVersion: saved.data.mbr.rowVersion,
      changes: { yieldReference: { standardQuantity: null, unit: 'kg', minPercent: null, maxPercent: null } },
    });
    expect(cleared.data.mbr.yieldReference).toBeUndefined();
  });
});
