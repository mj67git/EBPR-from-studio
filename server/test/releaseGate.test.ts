import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendAudit, SYSTEM_ACTOR } from '../repositories/audit';
import { insertMbr } from '../repositories/catalog';
import { withTransaction } from '../db/pool';
import { encodePageCode } from '../../src/domain/issuance';
import { signSerial } from '../services/qrSigning';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('QA-01 release blockers (synthetic PostgreSQL)', () => {
  let h: Harness;
  const c: Record<string, TestClient> = {};
  const password: Record<string, string> = {};
  const header = (batchNo: string) => ({
    batchNo, batchSize: '340 kg', batchSizeNumeric: 340, issueDateFa: '۱۴۰۵/۰۸/۰۳', issueDateEn: '25/10/2026', shamsiYear: '1405',
    previousProductNameAndBatch: '', requesterName: '', requesterRole: '', approverName: '', approverRole: '', requestRemarks: '',
  });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['api', ['QA_OFFICER']], ['finish', ['FINISH_QA_OFFICER']], ['manager', ['QA_MANAGER']], ['finishManager', ['FINISH_TECHNICAL_MANAGER']], ['admin', ['ADMIN']],
    ] as const) {
      password[name] = (await h.createUser(`gate.${name}`, [...roles])).password;
      c[name] = new TestClient(h.baseUrl);
      await c[name].login(`gate.${name}`, password[name]);
    }
  }, 60_000);
  afterAll(async () => { await h?.close(); });

  it('runs separate API and Finished Product draft, approval, issue, print and return paths', async () => {
    const apiBase = (await c.api.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'THB-01' && m.status === 'EFFECTIVE');
    const apiDraft = await c.api.post(`/api/products/${apiBase.productId}/versions`, {
      changeRequestId: await c.api.approvedRequest('CHANGE', apiBase.productId),
    });
    expect(apiDraft.status).toBe(201);
    const apiId = apiDraft.data.mbr.id;
    expect((await c.api.reviewMbr(apiId, 'submit', password.api)).status).toBe(200);
    expect((await c.manager.reviewMbr(apiId, 'approve', password.manager)).status).toBe(200);
    const apiBatch = await c.api.post(`/api/mbrs/${apiId}/batches`, { header: header('THB5030891') });
    expect(apiBatch.status).toBe(201);
    expect((await c.api.post(`/api/batches/${apiBatch.data.batch.id}/issuances/original`)).status).toBe(200);
    expect((await c.api.post(`/api/batches/${apiBatch.data.batch.id}/return`, {
      returnDateFa: '۱۴۰۵/۰۸/۰۶', visuallyChecked: true, deviation: null,
      yieldPercent: 99, yieldStatus: 'IN_RANGE', password: password.api,
    })).data.batch.status).toBe('COMPLETED_RETURNED');

    const change = await c.admin.post('/api/change-requests', { fields: {
      formDate: '1405/08/04', requestType: 'CREATE', requestingUnit: 'خط شربت ۱',
      documentName: 'شربت آزمایشی CI', reason: 'آزمون', requesterManager: 'مدیر', qaDecision: 'APPROVED',
    } });
    expect(change.status).toBe(201);
    const imported = await c.finish.post('/api/products/import', {
      changeRequestId: change.data.changeRequest.id, target: { kind: 'NEW', unitId: 'FINISH_1' },
      product: { code: 'QAF-02', nameFa: 'شربت آزمایشی CI', nameEn: 'CI syrup', productType: 'FINISHED_PRODUCT', defaultBatchSizeNumeric: 500, batchSizeUnit: 'L' },
      bomItems: [{ materialCode: '1', materialName: 'شکر', unit: 'kg', standardAmount: '50', quantity: { value: 50, scaling: 'PROPORTIONAL', decimals: 0 } }],
      manufacturingSteps: [{ equipmentName: 'مخزن', operationDescription: 'حل کنید.', measurements: [{ resultPrompt: '-', finalAdjustment: '-' }] }],
      source: { fileName: 'synthetic-finish.docx', sha256: 'c'.repeat(64), issueCount: 0 },
    });
    expect(imported.status).toBe(201);
    const finishId = imported.data.mbr.id;
    expect((await c.finish.reviewMbr(finishId, 'submit', password.finish)).status).toBe(200);
    expect((await c.finishManager.reviewMbr(finishId, 'approve', password.finishManager)).status).toBe(200);
    const finishBatch = await c.finish.post(`/api/mbrs/${finishId}/batches`, { header: header('QAF5030891') });
    expect(finishBatch.status).toBe(201);
    expect((await c.finish.post(`/api/batches/${finishBatch.data.batch.id}/issuances/original`)).status).toBe(200);
    const returned = await c.finish.post(`/api/batches/${finishBatch.data.batch.id}/return`, {
      returnDateFa: '۱۴۰۵/۰۸/۰۶', visuallyChecked: true, deviation: null,
      yieldPercent: 99, yieldStatus: 'IN_RANGE', password: password.finish,
    });
    expect(returned.status).toBe(200);
    expect(returned.data.batch.status).toBe('COMPLETED_RETURNED');
    expect((await c.api.get(`/api/batches/${finishBatch.data.batch.id}`)).status).toBe(404);
    expect((await c.finish.get(`/api/batches/${apiBatch.data.batch.id}`)).status).toBe(404);
  });

  it('CYB-01: limits Word history before newest-five selection and hides unknown origins', async () => {
    const apiMbr = (await c.api.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    const finish = { ...((await c.admin.get(`/api/mbrs/${apiMbr.id}`)).data.mbr), id: 'qa01-finish-mbr', productId: 'qa01-finish-product', code: 'QAF-01', unitId: 'FINISH_1' };
    const sha = 'e'.repeat(64);
    await withTransaction(h.db, async (tx) => {
      await insertMbr(tx, finish, null);
      for (let i = 0; i < 5; i++) await appendAudit(tx, SYSTEM_ACTOR, {
        action: 'MBR_IMPORTED', entityType: 'MBR', entityId: apiMbr.id,
        details: { sha256: sha, code: `API-${i}`, version: 1, fileName: `api-${i}.docx` },
      });
      for (let i = 0; i < 6; i++) await appendAudit(tx, SYSTEM_ACTOR, {
        action: 'MBR_IMPORTED', entityType: 'MBR', entityId: finish.id,
        details: { sha256: sha, code: `FIN-${i}`, version: 1, fileName: `finish-${i}.docx` },
      });
      await appendAudit(tx, SYSTEM_ACTOR, {
        action: 'MBR_IMPORTED', entityType: 'MBR', entityId: 'missing-origin',
        details: { sha256: sha, code: 'UNKNOWN', version: 1, fileName: 'unknown.docx' },
      });
    });
    const path = `/api/products/import/source/${sha}`;
    expect((await c.manager.get(path)).status).toBe(403);
    expect((await c.api.get(path)).data.imports.map((x: any) => x.code)).toEqual(['API-4', 'API-3', 'API-2', 'API-1', 'API-0']);
    expect((await c.finish.get(path)).data.imports.map((x: any) => x.code)).toEqual(['FIN-5', 'FIN-4', 'FIN-3', 'FIN-2', 'FIN-1']);
    expect((await c.admin.get(path)).data.imports.map((x: any) => x.code)).not.toContain('UNKNOWN');
  });

  it('GMP-01: keeps signed MBR and issued batch names intact and reprints historical content', async () => {
    const old = (await c.api.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    const draft = (await c.api.post(`/api/products/${old.productId}/versions`, {
      changeRequestId: await c.api.approvedRequest('CHANGE', old.productId),
    })).data.mbr;
    expect((await c.api.reviewMbr(draft.id, 'submit', password.api)).status).toBe(200);
    expect((await c.manager.reviewMbr(draft.id, 'approve', password.manager)).status).toBe(200);
    const before = (await c.api.get(`/api/mbrs/${draft.id}`)).data.mbr;
    const issued = await c.api.post(`/api/mbrs/${draft.id}/batches`, { header: header('COT5030888') });
    expect(issued.status).toBe(201);
    const batch = issued.data.batch;
    expect((await c.api.post(`/api/batches/${batch.id}/issuances/original`)).status).toBe(200);
    const originalPdfName = h.renderCalls.at(-1)!.nameFa;
    const rename = await c.admin.post(`/api/products/${old.productId}/rename`, {
      nameFa: 'نام نمایشی تازه برای آزمون', reason: 'آزمون محدود در CI', password: password.admin,
    });
    expect([200, 422]).toContain(rename.status);
    expect.soft((await c.api.get(`/api/mbrs/${draft.id}`)).data.mbr.nameFa).toBe(before.nameFa);
    expect.soft((await c.api.get(`/api/mbrs/${old.id}`)).data.mbr.nameFa).toBe(old.nameFa);
    expect.soft((await c.api.get(`/api/batches/${batch.id}`)).data.batch.nameFa).toBe(batch.nameFa);
    const request = await c.api.post(`/api/batches/${batch.id}/issuances/reprint-requests`, { reason: 'نسخه تاریخی', pages: [1] });
    expect(request.status).toBe(201);
    expect((await c.manager.post(`/api/issuances/${request.data.issuance.id}/approve`, { password: password.manager })).status).toBe(200);
    expect((await c.api.post(`/api/issuances/${request.data.issuance.id}/print`)).status).toBe(200);
    expect.soft(h.renderCalls.at(-1)!.nameFa).toBe(originalPdfName);
  });

  it('GMP-02: blocks archive with an open copy and permits it after final reconciliation', async () => {
    const mbr = (await c.api.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    const issued = await c.api.post(`/api/mbrs/${mbr.id}/batches`, { header: header('COT5030889') });
    expect(issued.status).toBe(201);
    const id = issued.data.batch.id;
    expect((await c.api.post(`/api/batches/${id}/issuances/original`)).status).toBe(200);
    const request = await c.api.post(`/api/batches/${id}/issuances/reprint-requests`, { reason: 'صفحه ۲ آسیب دید', pages: [2] });
    expect(request.status).toBe(201);
    expect((await c.manager.post(`/api/issuances/${request.data.issuance.id}/approve`, { password: password.manager })).status).toBe(200);
    expect((await c.api.post(`/api/issuances/${request.data.issuance.id}/print`)).status).toBe(200);
    const copies = (await c.api.get(`/api/batches/${id}/issuances`)).data.issuances;
    const original = copies.find((x: any) => x.kind === 'ORIGINAL');
    const partial = copies.find((x: any) => x.kind === 'REPRINT');
    const key = (await h.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'qr_signing_key'`)).rows[0].value;
    const codes = [1, 2, 3].map((page) => encodePageCode(original.serial, page, 3, signSerial(key, original.serial)));
    const returned = await c.api.post(`/api/batches/${id}/reconciliation`, { codes, note: 'نسخه اصلی دریافت شد؛ چاپ جزئی هنوز نزد تولید است', documentId: null, password: password.api });
    expect(returned.status).toBe(201);
    const after = (await c.api.get(`/api/batches/${id}/issuances`)).data.issuances;
    expect(after.find((x: any) => x.id === original.id).status).toBe('RETURNED');
    expect(after.find((x: any) => x.id === partial.id).status).toBe('ISSUED');
    expect(returned.data.batch.status).toBe('IN_PROGRESS');
    const handOver = await c.api.post(`/api/batches/${id}/return`, {
      returnDateFa: '۱۴۰۵/۰۸/۰۶', visuallyChecked: true, deviation: null,
      yieldPercent: 99, yieldStatus: 'IN_RANGE', password: password.api,
    });
    expect(handOver.status).toBe(200);
    expect(handOver.data.batch.status).toBe('COMPLETED_RETURNED');
    const beforeArchive = (await c.api.get(`/api/batches/${id}`)).data.batch;
    const blockedArchive = await c.api.track(id, { archiveDateFa: '۱۴۰۵/۰۸/۰۷' });
    expect(blockedArchive.status).toBe(422);
    expect(blockedArchive.data.error).toContain('نسخه‌های چاپی باز');
    expect((await c.api.get(`/api/batches/${id}`)).data.batch).toMatchObject({
      status: 'COMPLETED_RETURNED', rowVersion: beforeArchive.rowVersion,
    });
    const partialCode = encodePageCode(partial.serial, 2, 3, signSerial(key, partial.serial));
    const final = await c.api.post(`/api/batches/${id}/reconciliation`, {
      codes: [partialCode], note: 'صفحه چاپ مجدد دریافت شد', documentId: null, password: password.api,
    });
    expect(final.status).toBe(201);
    expect(final.data.batch.status).toBe('COMPLETED_RETURNED');
    expect((await c.api.get(`/api/batches/${id}/issuances`)).data.issuances.find((x: any) => x.id === partial.id).status).toBe('RETURNED');
    const archived = await c.api.track(id, { archiveDateFa: '۱۴۰۵/۰۸/۰۷' });
    expect(archived.status).toBe(200);
    expect(archived.data.batch.status).toBe('ARCHIVED');
  });
});
