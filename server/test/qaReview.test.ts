import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePageCode } from '../../src/domain/issuance';
import { signSerial } from '../services/qrSigning';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('QA review of deviations and out-of-range yields (PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};
  const passwords: Record<string, string> = {};
  const batchIds: Record<string, string> = {};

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
  const returnBody = (who: string, patch: Record<string, unknown> = {}) => ({
    returnDateFa: '۱۴۰۵/۰۸/۰۶',
    visuallyChecked: true,
    deviation: { formNo: 'DEV-1405-040', reason: 'توقف دستگاه گرانولاتور' },
    yieldPercent: 91,
    yieldStatus: 'BELOW',
    password: passwords[who],
    ...patch,
  });
  const review = (who: string, patch: Record<string, unknown> = {}) => ({
    decision: 'REPROCESS',
    note: 'ری‌پروسس طبق روش مصوب',
    password: passwords[who],
    ...patch,
  });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['regulatory', ['REGULATORY_API_HEAD']],
      ['manager', ['QA_MANAGER']],
      ['deputy', ['QUALITY_DEPUTY']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
      clients[name] = new TestClient(h.baseUrl);
      await clients[name].login(name, passwords[name]);
    }
    const mbr = (await clients.officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    for (const [key, batchNo] of [
      ['deviation', 'COT5039801'],
      ['yield', 'COT5039802'],
    ]) {
      batchIds[key] = (await clients.officer.post(`/api/mbrs/${mbr.id}/batches`, { header: header(batchNo) })).data.batch.id;
      expect((await clients.officer.post(`/api/batches/${batchIds[key]}/issuances/original`)).status).toBe(200);
    }
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('opens a review at the hand-over and holds archiving until the decision', async () => {
    const id = batchIds.deviation;
    const returned = await clients.regulatory.post(`/api/batches/${id}/return`, returnBody('regulatory'));
    expect(returned.data.batch.qaReview).toMatchObject({ status: 'PENDING', reasons: ['DEVIATION', 'YIELD'] });
    const archive = await clients.officer.track(id, { archiveDateFa: '۱۴۰۵/۰۸/۱۰' });
    expect(archive.status).toBe(422);
    expect(archive.data.error).toContain('تصمیم QA');
  });

  it('is decided by the QA manager with an explanation and an e-signature', async () => {
    const id = batchIds.deviation;
    expect((await clients.regulatory.post(`/api/batches/${id}/qa-review`, review('regulatory'))).status).toBe(403);
    expect((await clients.officer.post(`/api/batches/${id}/qa-review`, review('officer'))).status).toBe(403);
    expect((await clients.manager.post(`/api/batches/${id}/qa-review`, review('manager', { note: ' ' }))).status).toBe(422);
    expect((await clients.manager.post(`/api/batches/${id}/qa-review`, review('manager', { decision: 'LATER' }))).status).toBe(422);
    expect((await clients.manager.post(`/api/batches/${id}/qa-review`, review('manager', { password: 'wrong' }))).status).toBe(401);

    const res = await clients.manager.post(`/api/batches/${id}/qa-review`, review('manager'));
    expect(res.status).toBe(200);
    expect(res.data.batch.qaReview).toMatchObject({ status: 'REPROCESS', note: 'ری‌پروسس طبق روش مصوب' });
    expect((await clients.manager.post(`/api/batches/${id}/qa-review`, review('manager'))).status).toBe(422);

    const audit = await clients.manager.get(`/api/audit?entityType=BATCH&entityId=${id}`);
    expect(audit.data.entries.find((e: any) => e.action === 'BATCH_QA_REVIEWED').details).toMatchObject({
      decision: 'REPROCESS',
      reasons: ['DEVIATION', 'YIELD'],
      deviationFormNo: 'DEV-1405-040',
    });
    const sig = await clients.officer.get(`/api/signatures?entityType=BATCH&entityId=${id}`);
    expect(sig.data.signatures.map((s: any) => s.meaning)).toContain('تصمیم QA درباره انحراف/راندمان بچ COT5039801: نیاز به ری‌پروسس');

    expect((await clients.officer.track(id, { archiveDateFa: '۱۴۰۵/۰۸/۱۰' })).status).toBe(422);
    const copy = (await clients.officer.get(`/api/batches/${id}/issuances`)).data.issuances[0];
    const key = (await h.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'qr_signing_key'`)).rows[0].value;
    const codes = [1, 2, 3].map((page) => encodePageCode(copy.serial, page, 3, signSerial(key, copy.serial)));
    expect((await clients.officer.post(`/api/batches/${id}/reconciliation`, {
      codes, note: '', documentId: null, password: passwords.officer,
    })).status).toBe(201);
    const archived = await clients.officer.track(id, { archiveDateFa: '۱۴۰۵/۰۸/۱۰' });
    expect(archived.status).toBe(200);
    expect(archived.data.batch.status).toBe('ARCHIVED');
  });

  it('is not decided by the person who recorded the return; the quality deputy may reject the batch', async () => {
    const id = batchIds.yield;
    const returned = await clients.manager.post(
      `/api/batches/${id}/return`,
      returnBody('manager', { deviation: null, yieldPercent: 106, yieldStatus: 'ABOVE' })
    );
    expect(returned.data.batch.qaReview).toMatchObject({ status: 'PENDING', reasons: ['YIELD'] });
    const own = await clients.manager.post(`/api/batches/${id}/qa-review`, review('manager', { decision: 'ACCEPTED' }));
    expect(own.status).toBe(422);
    expect(own.data.error).toContain('تفکیک وظایف');
    const rejected = await clients.deputy.post(`/api/batches/${id}/qa-review`, review('deputy', { decision: 'REJECTED', note: 'خارج از حدود مشخصات' }));
    expect(rejected.status).toBe(200);
    expect(rejected.data.batch.qaReview).toMatchObject({ status: 'REJECTED', decidedBy: expect.any(String) });
  });
});
