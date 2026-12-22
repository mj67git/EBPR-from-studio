import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePageCode } from '../../src/domain/issuance';
import { signSerial } from '../services/qrSigning';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Controlled issuance and reconciliation (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let production: TestClient;
  let admin: TestClient;
  let multi: TestClient;
  const passwords: Record<string, string> = {};
  let batchId = '';
  let signingKey = '';

  const codesFor = (serial: string, pages: number[], total = 3) =>
    pages.map((p) => encodePageCode(serial, p, total, signSerial(signingKey, serial)));
  const overview = async () => (await officer.get(`/api/batches/${batchId}/issuances`)).data;

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['production', ['PRODUCTION']],
      ['admin', ['ADMIN']],
      ['multi', ['QA_OFFICER', 'QA_MANAGER']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
    }
    officer = new TestClient(h.baseUrl);
    manager = new TestClient(h.baseUrl);
    production = new TestClient(h.baseUrl);
    await officer.login('officer', passwords.officer);
    await manager.login('manager', passwords.manager);
    await production.login('production', passwords.production);
    admin = new TestClient(h.baseUrl);
    await admin.login('admin', passwords.admin);
    multi = new TestClient(h.baseUrl);
    await multi.login('multi', passwords.multi);

    const { data } = await officer.get('/api/catalog');
    const mbr = data.mbrs.find((m: any) => m.code === 'COT-01');
    const issued = await officer.post(`/api/mbrs/${mbr.id}/batches`, {
      header: {
        batchNo: 'COT5030500',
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
      },
    });
    batchId = issued.data.batch.id;
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('prints the original controlled copy exactly once, with QR signing data', async () => {
    expect((await production.post(`/api/batches/${batchId}/issuances/original`)).status).toBe(403);
    const first = await officer.post(`/api/batches/${batchId}/issuances/original`);
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('application/pdf');
    const call = h.renderCalls.at(-1)!;
    expect(call.options?.controlledCopy).toMatchObject({ serial: 'COT5030500-C01', copyNo: 1, kind: 'ORIGINAL' });
    signingKey = (await h.db.query(`SELECT value FROM app_settings WHERE key = 'qr_signing_key'`)).rows[0].value;
    expect(call.options?.controlledCopy?.signature).toBe(signSerial(signingKey, 'COT5030500-C01'));

    const again = await officer.post(`/api/batches/${batchId}/issuances/original`);
    expect(again.status).toBe(422);
    const { issuances } = await overview();
    expect(issuances.map((i: any) => [i.serial, i.status, i.totalPages])).toEqual([['COT5030500-C01', 'ISSUED', 3]]);
  });

  it('locks the batch header and manual return while the copy is in production', async () => {
    const { data } = await officer.get('/api/catalog');
    const batch = data.batches.find((b: any) => b.id === batchId);
    const header = await officer.patch(`/api/batches/${batchId}/header`, {
      rowVersion: batch.rowVersion,
      patch: { batchSize: '350 kg' },
      reason: 'test',
    });
    expect(header.status).toBe(422);
    const ret = await officer.track(batchId, { returnDateFa: '۱۴۰۵/۰۸/۱۰' });
    expect(ret.status).toBe(422);
  });

  it('requires a different QA manager to approve, with e-signature, before a partial reprint', async () => {
    const req = await officer.post(`/api/batches/${batchId}/issuances/reprint-requests`, {
      reason: 'صفحه ۲ آسیب دید',
      pages: [2],
    });
    expect(req.status).toBe(201);
    const id = req.data.issuance.id;
    expect(req.data.issuance.serial).toBe('COT5030500-C02');
    expect((await officer.post(`/api/issuances/${id}/print`)).status).toBe(422);
    expect((await officer.post(`/api/issuances/${id}/approve`, { password: passwords.officer })).status).toBe(403);
    expect((await manager.post(`/api/issuances/${id}/approve`, { password: 'wrong' })).status).toBe(401);
    expect((await manager.post(`/api/issuances/${id}/approve`, { password: passwords.manager })).status).toBe(200);
    const printed = await officer.post(`/api/issuances/${id}/print`);
    expect(printed.status).toBe(200);
    expect(h.renderCalls.at(-1)!.options?.pages).toEqual([2]);
    expect((await officer.post(`/api/issuances/${id}/print`)).status).toBe(422);
  });

  it('lets an approved reprint whose print failed be printed again without new approval', async () => {
    const req = await officer.post(`/api/batches/${batchId}/issuances/reprint-requests`, { reason: 'retry', pages: [3] });
    const id = req.data.issuance.id;
    await manager.post(`/api/issuances/${id}/approve`, { password: passwords.manager });
    h.failNextRender();
    expect((await officer.post(`/api/issuances/${id}/print`)).status).toBe(500);
    const failed = (await overview()).issuances.find((i: any) => i.id === id);
    expect(failed.status).toBe('FAILED');
    expect((await officer.post(`/api/issuances/${id}/print`)).status).toBe(200);
    expect((await overview()).issuances.find((i: any) => i.id === id).status).toBe('ISSUED');
  });

  it('stops a requester from approving their own reprint', async () => {
    const req = await manager.post(`/api/batches/${batchId}/issuances/reprint-requests`, { reason: 'test', pages: null });
    const id = req.data.issuance.id;
    const own = await manager.post(`/api/issuances/${id}/approve`, { password: passwords.manager });
    expect(own.status).toBe(422);
    // The inbox lists open copies across batches and marks the caller's own requests
    const forManager = (await manager.get('/api/issuances/active')).data.issuances;
    const forOfficer = (await officer.get('/api/issuances/active')).data.issuances;
    expect(forManager.find((i: any) => i.id === id)).toMatchObject({ status: 'REQUESTED', requestedByMe: true });
    expect(forOfficer.find((i: any) => i.id === id)).toMatchObject({ status: 'REQUESTED', requestedByMe: false });
    expect(forOfficer.some((i: any) => i.serial === 'COT5030500-C01' && i.status === 'ISSUED')).toBe(true);
    expect((await manager.post(`/api/issuances/${id}/reject`, { reason: 'نیاز نیست' })).status).toBe(200);
    expect((await officer.get('/api/issuances/active')).data.issuances.some((i: any) => i.id === id)).toBe(false);
  });


  it('voids earlier copies when a full reprint is printed', async () => {
    const req = await officer.post(`/api/batches/${batchId}/issuances/reprint-requests`, {
      reason: 'نسخه مفقود شد',
      pages: null,
    });
    await manager.post(`/api/issuances/${req.data.issuance.id}/approve`, { password: passwords.manager });
    expect((await officer.post(`/api/issuances/${req.data.issuance.id}/print`)).status).toBe(200);
    const { issuances } = await overview();
    expect(issuances.map((i: any) => [i.serial, i.status])).toEqual([
      ['COT5030500-C01', 'VOIDED'],
      ['COT5030500-C02', 'VOIDED'],
      ['COT5030500-C03', 'VOIDED'],
      ['COT5030500-C04', 'REJECTED'],
      ['COT5030500-C05', 'ISSUED'],
    ]);
  });

  it('checks scanned pages: voided copies, forged codes and missing pages', async () => {
    const forged = encodePageCode('COT5030500-C05', 3, 3, 'DEADBEEF00');
    const check = await officer.post(`/api/batches/${batchId}/reconciliation/check`, {
      codes: [...codesFor('COT5030500-C01', [1]), ...codesFor('COT5030500-C05', [1, 2]), forged],
    });
    expect(check.data.report.results.map((r: any) => r.status)).toEqual([
      'VOIDED_COPY',
      'OK',
      'OK',
      'INVALID_SIGNATURE',
    ]);
    expect(check.data.report.missingPages).toEqual([3]);
    expect(check.data.report.complete).toBe(false);
  });

  it('stores the scanned record as an immutable PDF document', async () => {
    const notPdf = await officer.request('POST', `/api/batches/${batchId}/documents`, Buffer.from('hello'), {
      'Content-Type': 'application/pdf',
    });
    expect(notPdf.status).toBe(400);
    const up = await officer.request('POST', `/api/batches/${batchId}/documents`, Buffer.from('%PDF-1.4 scanned'), {
      'Content-Type': 'application/pdf',
      'X-File-Name': encodeURIComponent('اسکن بچ.pdf'),
    });
    expect(up.status).toBe(201);
    expect(up.data.document.fileName).toBe('اسکن بچ.pdf');
    const down = await officer.get(`/api/batches/${batchId}/documents/${up.data.document.id}`);
    expect(Buffer.from(down.data).toString()).toBe('%PDF-1.4 scanned');
    await expect(h.db.query('DELETE FROM batch_documents')).rejects.toThrow(/append-only/);
    passwords.documentId = up.data.document.id;
  });

  it('records an e-signed reconciliation that returns the batch from production', async () => {
    const incomplete = await officer.post(`/api/batches/${batchId}/reconciliation`, {
      codes: codesFor('COT5030500-C05', [1, 2]),
      note: '',
      password: passwords.officer,
    });
    expect(incomplete.status).toBe(422);

    const done = await officer.post(`/api/batches/${batchId}/reconciliation`, {
      codes: codesFor('COT5030500-C05', [1, 2, 3]),
      note: '',
      documentId: passwords.documentId,
      password: passwords.officer,
    });
    expect(done.status).toBe(201);
    expect(done.data.record.complete).toBe(true);
    expect(done.data.batch.status).toBe('COMPLETED_RETURNED');
    expect(done.data.batch.returnDateFa).toMatch(/^[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}$/);

    const { issuances, reconciliations } = await overview();
    expect(issuances.find((i: any) => i.serial === 'COT5030500-C05').status).toBe('RETURNED');
    expect(reconciliations).toHaveLength(1);
    expect((await officer.post(`/api/batches/${batchId}/issuances/original`)).status).toBe(422);
    const sig = await officer.get(`/api/signatures?entityType=BATCH&entityId=${batchId}`);
    expect(sig.data.signatures.map((s: any) => s.meaning)).toContain('تأیید تطبیق صفحات برگشتی بچ COT5030500');
  });

  it('accumulates verified pages across signed checks before returning their copy', async () => {
    const mbr = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    const source = (await officer.get(`/api/batches/${batchId}`)).data.batch;
    const created = await officer.post(`/api/mbrs/${mbr.id}/batches`, { header: { ...source, batchNo: 'COT5030503' } });
    expect(created.status).toBe(201);
    const id = created.data.batch.id;
    expect((await officer.post(`/api/batches/${id}/issuances/original`)).status).toBe(200);
    const invalid = await officer.post(`/api/batches/${id}/reconciliation`, {
      codes: [encodePageCode('COT5030503-C01', 1, 3, 'DEADBEEF')],
      note: 'کد نامعتبر برای بررسی', password: passwords.officer,
    });
    expect(invalid.status).toBe(201);
    expect(invalid.data.record.report.returnedCopies).toEqual([]);
    expect(invalid.data.batch.status).toBe('IN_PROGRESS');
    const first = await officer.post(`/api/batches/${id}/reconciliation`, {
      codes: codesFor('COT5030503-C01', [1, 2]), note: 'صفحه سوم هنوز دریافت نشده', password: passwords.officer,
    });
    expect(first.status).toBe(201);
    expect(first.data.batch.status).toBe('IN_PROGRESS');
    expect((await officer.get(`/api/batches/${id}/issuances`)).data.issuances[0].status).toBe('ISSUED');
    const second = await officer.post(`/api/batches/${id}/reconciliation`, {
      codes: codesFor('COT5030503-C01', [3]), note: 'صفحه سوم دریافت شد', password: passwords.officer,
    });
    expect(second.status).toBe(201);
    expect(second.data.batch.status).toBe('COMPLETED_RETURNED');
    expect((await officer.get(`/api/batches/${id}/issuances`)).data.issuances[0].status).toBe('RETURNED');
    expect(second.data.record.report.returnedCopies).toEqual([{ id: (await officer.get(`/api/batches/${id}/issuances`)).data.issuances[0].id, serial: 'COT5030503-C01' }]);
  });

  it('rejects administrator and multi-role self approval while preserving independent signed approval', async () => {
    // A batch of its own, so the approved reprint does not touch the copies above
    const mbr = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01');
    const header = { ...(await officer.get(`/api/batches/${batchId}`)).data.batch, batchNo: 'COT5030501' };
    const issued = await officer.post(`/api/mbrs/${mbr.id}/batches`, { header });
    expect(issued.status).toBe(201);
    const otherId = issued.data.batch.id;
    expect((await officer.post(`/api/batches/${otherId}/issuances/original`)).status).toBe(200);

    const req = await admin.post(`/api/batches/${otherId}/issuances/reprint-requests`, { reason: 'صفحه آسیب‌دیده', pages: null });
    expect(req.status, JSON.stringify(req.data)).toBe(201);
    const id = req.data.issuance.id;
    expect((await admin.get('/api/issuances/active')).data.issuances.find((i: any) => i.id === id)).toMatchObject({ requestedByMe: true });
    const signaturesBefore = (await admin.get(`/api/signatures?entityType=BATCH&entityId=${otherId}`)).data.signatures.length;
    const self = await admin.post(`/api/issuances/${id}/approve`, { password: passwords.admin });
    expect(self.status).toBe(422);
    expect((await admin.get('/api/issuances/active')).data.issuances.find((i: any) => i.id === id).status).toBe('REQUESTED');
    expect((await admin.get(`/api/signatures?entityType=BATCH&entityId=${otherId}`)).data.signatures).toHaveLength(signaturesBefore);
    expect((await h.db.query(`SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'REPRINT_APPROVED'`, [otherId])).rows).toHaveLength(0);
    expect((await manager.post(`/api/issuances/${id}/approve`, { password: passwords.manager })).status).toBe(200);
    expect((await admin.get(`/api/signatures?entityType=BATCH&entityId=${otherId}`)).data.signatures).toHaveLength(signaturesBefore + 1);
    expect((await h.db.query(`SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'REPRINT_APPROVED'`, [otherId])).rows).toHaveLength(1);

    const another = await officer.post(`/api/mbrs/${mbr.id}/batches`, { header: { ...header, batchNo: 'COT5030502' } });
    expect(another.status).toBe(201);
    const anotherId = another.data.batch.id;
    expect((await officer.post(`/api/batches/${anotherId}/issuances/original`)).status).toBe(200);
    const request = await multi.post(`/api/batches/${anotherId}/issuances/reprint-requests`, { reason: 'درخواست چندنقشی', pages: [2] });
    expect(request.status).toBe(201);
    const multiId = request.data.issuance.id;
    expect((await multi.post(`/api/issuances/${multiId}/approve`, { password: passwords.multi })).status).toBe(422);
    expect((await manager.post(`/api/issuances/${multiId}/approve`, { password: passwords.manager })).status).toBe(200);
  });
});
