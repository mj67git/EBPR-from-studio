import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePageCode } from '../../src/domain/issuance';
import { signSerial } from '../services/qrSigning';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Retention, destruction and the stage alert limit (PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};
  const passwords: Record<string, string> = {};
  let batchId = '';

  const header = {
    batchNo: 'COT5030801',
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
  const destroy = (who: string, patch: Record<string, unknown> = {}) => ({
    dateFa: '۱۴۰۵/۰۸/۱۰',
    reference: 'MD-1405-012',
    note: 'امحا با حضور نماینده QA',
    password: passwords[who],
    ...patch,
  });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['regulatory', ['REGULATORY_EXPERT']],
      ['production', ['PRODUCTION']],
      ['admin', ['ADMIN']],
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

  it('records the expiry date at the hand-over and refuses an invalid one in the tracking fields', async () => {
    const returned = await clients.regulatory.post(`/api/batches/${batchId}/return`, {
      returnDateFa: '۱۴۰۵/۰۸/۰۶',
      visuallyChecked: true,
      deviation: null,
      yieldPercent: 98,
      yieldStatus: 'IN_RANGE',
      expiryDateFa: '۱۴۰۷/۰۸/۰۱',
      password: passwords.regulatory,
    });
    expect(returned.status).toBe(200);
    expect(returned.data.batch.expiryDateFa).toBe('۱۴۰۷/۰۸/۰۱');
    expect((await clients.officer.track(batchId, { expiryDateFa: 'نامعلوم' })).status).toBe(422);
    expect((await clients.officer.track(batchId, { archiveDateFa: '۱۴۰۵/۰۸/۰۷' })).status).toBe(422);
    const copy = (await clients.officer.get(`/api/batches/${batchId}/issuances`)).data.issuances[0];
    const key = (await h.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'qr_signing_key'`)).rows[0].value;
    const codes = [1, 2, 3].map((page) => encodePageCode(copy.serial, page, 3, signSerial(key, copy.serial)));
    expect((await clients.officer.post(`/api/batches/${batchId}/reconciliation`, {
      codes, note: '', documentId: null, password: passwords.officer,
    })).status).toBe(201);
    const archived = await clients.officer.track(batchId, { archiveDateFa: '۱۴۰۵/۰۸/۰۷' });
    expect(archived.data.batch.status).toBe('ARCHIVED');
  });

  it('refuses destruction before expiry + one year, then records it with an e-signature', async () => {
    const early = await clients.officer.post(`/api/batches/${batchId}/destruction`, destroy('officer'));
    expect(early.status).toBe(422);
    expect(early.data.error).toContain('سررسید امحا');

    // Expiry corrected to two years ago: the retention has ended
    await clients.officer.track(batchId, { expiryDateFa: '۱۴۰۳/۰۱/۰۱' });
    expect((await clients.production.post(`/api/batches/${batchId}/destruction`, destroy('production'))).status).toBe(403);
    expect((await clients.officer.post(`/api/batches/${batchId}/destruction`, destroy('officer', { reference: '' }))).status).toBe(422);
    expect((await clients.officer.post(`/api/batches/${batchId}/destruction`, destroy('officer', { password: 'wrong' }))).status).toBe(401);

    const res = await clients.officer.post(`/api/batches/${batchId}/destruction`, destroy('officer'));
    expect(res.status).toBe(200);
    expect(res.data.batch).toMatchObject({ status: 'ARCHIVED', destruction: { dateFa: '۱۴۰۵/۰۸/۱۰', reference: 'MD-1405-012' } });
    expect((await clients.officer.post(`/api/batches/${batchId}/destruction`, destroy('officer'))).status).toBe(422);
    // The electronic record stays, unchangeable
    expect((await clients.officer.get(`/api/batches/${batchId}`)).status).toBe(200);
    expect((await clients.officer.track(batchId, { archiveDateFa: '' })).status).toBe(422);

    const audit = await clients.admin.get(`/api/audit?entityType=BATCH&entityId=${batchId}`);
    expect(audit.data.entries.find((e: any) => e.action === 'BATCH_DESTROYED').details).toMatchObject({ reference: 'MD-1405-012', expiryDateFa: '۱۴۰۳/۰۱/۰۱' });
    const sig = await clients.officer.get(`/api/signatures?entityType=BATCH&entityId=${batchId}`);
    expect(sig.data.signatures.map((s: any) => s.meaning)).toContain('امحای بچ‌رکورد COT5030801 طبق TEM-QA-SOP-001 (صورتجلسه MD-1405-012)');
  });

  it('lets the administrator change the stage alert limit, with a reason', async () => {
    expect((await clients.officer.get('/api/settings')).data.stageAlertDays).toBe(14);
    expect((await clients.officer.put('/api/settings/stage-alert-days', { days: 21, reason: 'x' })).status).toBe(403);
    expect((await clients.admin.put('/api/settings/stage-alert-days', { days: 0, reason: 'x' })).status).toBe(400);
    expect((await clients.admin.put('/api/settings/stage-alert-days', { days: 21, reason: '' })).status).toBe(400);
    const res = await clients.admin.put('/api/settings/stage-alert-days', { days: 21, reason: 'تصمیم بازنگری مدیریت' });
    expect(res.data.stageAlertDays).toBe(21);
    expect((await clients.officer.get('/api/settings')).data.stageAlertDays).toBe(21);

    // Alert limits of the quality registers: defaults, administrator only, whole days, with a reason, audited
    expect((await clients.officer.get('/api/settings')).data.qualityAlertDays).toEqual({ complaint: 30, changeRequest: 30 });
    const limits = { complaint: 45, changeRequest: 20 };
    expect((await clients.officer.put('/api/settings/quality-alert-days', { days: limits, reason: 'x' })).status).toBe(403);
    expect((await clients.admin.put('/api/settings/quality-alert-days', { days: { ...limits, complaint: 0 }, reason: 'x' })).status).toBe(400);
    expect((await clients.admin.put('/api/settings/quality-alert-days', { days: limits, reason: '' })).status).toBe(400);
    expect((await clients.admin.put('/api/settings/quality-alert-days', { days: limits, reason: 'بازنگری مدیریت' })).data.qualityAlertDays).toEqual(limits);
    expect((await clients.officer.get('/api/settings')).data.qualityAlertDays).toEqual(limits);
    const qualityAudit = await clients.admin.get('/api/audit?entityType=SYSTEM&entityId=quality_alert_days');
    expect(qualityAudit.data.entries.map((e: any) => e.action)).toContain('QUALITY_ALERT_DAYS_CHANGED');
    const audit = await clients.admin.get('/api/audit?entityType=SYSTEM&entityId=stage_alert_days');
    expect(audit.data.entries[0]).toMatchObject({ action: 'STAGE_ALERT_DAYS_CHANGED', details: { from: 14, to: 21 } });
  });
});
