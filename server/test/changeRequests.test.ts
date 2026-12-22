import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getTodayJalaliParts } from '../../src/utils/shamsiDate';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Batch record change requests (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let production: TestClient;
  const passwords: Record<string, string> = {};
  const year = getTodayJalaliParts().jy;

  const fields = (overrides: Record<string, unknown> = {}) => ({
    formDate: '۱۴۰۵/۰۸/۰۴',
    requestType: 'CHANGE',
    requestingUnit: 'تولید ۱',
    documentName: 'بچ رکورد کدئین سنتز',
    documentCode: 'TEM-PR-COT',
    reason: 'افزایش سایز بچ به ۴۰۰ کیلوگرم',
    requesterManager: 'مدیر تولید ۱',
    qaDecision: 'APPROVED',
    ...overrides,
  });
  const register = (c: TestClient, f: Record<string, unknown>) => c.post('/api/change-requests', { fields: f });
  const effective = async (code: string) =>
    (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === code && m.status === 'EFFECTIVE');
  const requestById = async (id: string) =>
    (await officer.get('/api/catalog')).data.changeRequests.find((r: any) => r.id === id);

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
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('numbers requests per Shamsi year, checks the form fields, and lets only QA register them', async () => {
    const cot = await effective('COT-01');
    expect((await register(production, fields({ productId: cot.productId }))).status).toBe(403);
    expect((await register(officer, fields({ productId: cot.productId, reason: ' ' }))).status).toBe(422);
    expect((await register(officer, fields({ productId: cot.productId, formDate: '1405/13/40' }))).status).toBe(422);
    expect((await register(officer, fields())).status).toBe(422); // a change request needs its product
    expect((await register(officer, fields({ productId: 'nope' }))).status).toBe(404);

    const first = await register(officer, fields({ productId: cot.productId }));
    const second = await register(officer, fields({ requestType: 'CREATE', documentName: 'محصول تازه' }));
    expect(first.status).toBe(201);
    expect(first.data.changeRequest).toMatchObject({ requestNo: `CR-${year}-001`, status: 'OPEN', formDate: '1405/08/04' });
    expect(second.data.changeRequest.requestNo).toBe(`CR-${year}-002`);
    expect(second.data.changeRequest).not.toHaveProperty('productId');
  });

  it('opens a new version only on an approved change request of the same product', async () => {
    const cot = await effective('COT-01');
    const thb = await effective('THB-01');
    const open = (requestId?: string) => officer.post(`/api/products/${cot.productId}/versions`, { changeRequestId: requestId });

    expect((await open()).status).toBe(400);
    const pending = (await register(officer, fields({ productId: cot.productId, qaDecision: 'PENDING' }))).data.changeRequest;
    expect((await open(pending.id)).status).toBe(422);
    const create = (await register(officer, fields({ requestType: 'CREATE' }))).data.changeRequest;
    expect((await open(create.id)).status).toBe(422);
    const other = (await register(officer, fields({ productId: thb.productId }))).data.changeRequest;
    expect((await open(other.id)).status).toBe(422);

    const request = (await register(officer, fields({ productId: cot.productId }))).data.changeRequest;
    const res = await open(request.id);
    expect(res.status).toBe(201);
    expect(res.data.mbr).toMatchObject({
      version: cot.version + 1,
      changeRequestId: request.id,
      changeRequestNo: request.requestNo,
      changeReason: `${request.requestNo}: افزایش سایز بچ به ۴۰۰ کیلوگرم`,
    });
    expect(res.data.changeRequest).toMatchObject({ status: 'IN_PROGRESS', mbrId: res.data.mbr.id, mbrVersion: cot.version + 1 });

    // Type, product and decision stay fixed while the version is open
    const locked = await officer.put(`/api/change-requests/${request.id}`, {
      rowVersion: res.data.changeRequest.rowVersion,
      fields: fields({ productId: cot.productId, qaDecision: 'REJECTED' }),
    });
    expect(locked.status).toBe(422);

    // Discarding the draft frees the request; it can open a draft again
    expect((await officer.request('DELETE', `/api/mbrs/${res.data.mbr.id}`, { reason: 'اشتباه' })).status).toBe(200);
    expect(await requestById(request.id)).toMatchObject({ status: 'OPEN' });
    expect((await requestById(request.id)).mbrId).toBeUndefined();
    const again = await open(request.id);
    expect(again.status).toBe(201);

    // A request opens one version only
    expect((await officer.request('DELETE', `/api/mbrs/${again.data.mbr.id}`, { reason: 'پاکسازی' })).status).toBe(200);
  });

  it('completes the request when its version is approved, with every step in the audit trail', async () => {
    const thb = await effective('THB-01');
    const request = (await register(officer, fields({ productId: thb.productId }))).data.changeRequest;
    const draft = (await officer.post(`/api/products/${thb.productId}/versions`, { changeRequestId: request.id })).data.mbr;
    expect((await officer.reviewMbr(draft.id, 'submit', passwords.officer)).status).toBe(200);
    const approved = await manager.reviewMbr(draft.id, 'approve', passwords.manager);
    expect(approved.status).toBe(200);
    expect(approved.data.changeRequest).toMatchObject({ status: 'COMPLETED', mbrId: draft.id });
    expect(approved.data.changeRequest.closedAtIso).toBeTruthy();

    // A completed request cannot open another version
    const next = await officer.post(`/api/products/${thb.productId}/versions`, { changeRequestId: request.id });
    expect(next.status).toBe(422);

    const audit = await manager.get(`/api/audit?entityType=CHANGE_REQUEST&entityId=${request.id}`);
    expect(audit.data.entries.map((e: any) => e.action).sort()).toEqual(
      ['CHANGE_REQUEST_COMPLETED', 'CHANGE_REQUEST_REGISTERED', 'CHANGE_REQUEST_VERSION_OPENED'].sort()
    );
  });

  it('creates a new product on a create request', async () => {
    const template = await effective('COT-01');
    const request = (await register(officer, fields({ requestType: 'CREATE', documentName: 'محصول آزمایشی' }))).data.changeRequest;
    const product = { templateMbrId: template.id, code: 'CRQ-01', nameFa: 'محصول آزمایشی', nameEn: 'Test', unitId: 'PROD_1' };
    expect((await officer.post('/api/products', product)).status).toBe(400);
    const res = await officer.post('/api/products', { ...product, changeRequestId: request.id });
    expect(res.status).toBe(201);
    expect(res.data.mbr.changeRequestNo).toBe(request.requestNo);
    expect(res.data.changeRequest).toMatchObject({ status: 'IN_PROGRESS', createdProductId: res.data.mbr.productId });
  });

  it('records rejection, cancellation and the closing of renew requests', async () => {
    const cot = await effective('COT-01');
    let request = (await register(officer, fields({ productId: cot.productId, qaDecision: 'REJECTED' }))).data.changeRequest;
    expect(request.status).toBe('REJECTED');
    // The decision can be corrected while nothing is open on the request
    request = (
      await officer.put(`/api/change-requests/${request.id}`, {
        rowVersion: request.rowVersion,
        fields: fields({ productId: cot.productId, qaDecision: 'APPROVED' }),
      })
    ).data.changeRequest;
    expect(request.status).toBe('OPEN');

    const close = (id: string, outcome: string, note: string) => officer.post(`/api/change-requests/${id}/close`, { outcome, note });
    expect((await close(request.id, 'COMPLETED', 'انجام شد')).status).toBe(422); // a change completes on approval
    expect((await close(request.id, 'CANCELLED', '')).status).toBe(422);
    expect((await close(request.id, 'CANCELLED', 'واحد تولید درخواست را پس گرفت')).data.changeRequest.status).toBe('CANCELLED');

    const renew = (await register(officer, fields({ productId: cot.productId, requestType: 'RENEW' }))).data.changeRequest;
    const closed = await close(renew.id, 'COMPLETED', 'اعتبار سند تمدید شد');
    expect(closed.data.changeRequest).toMatchObject({ status: 'COMPLETED', closeNote: 'اعتبار سند تمدید شد' });
    // Follow-up fields of a closed request can still be filled in
    const followUp = await officer.put(`/api/change-requests/${renew.id}`, {
      rowVersion: closed.data.changeRequest.rowVersion,
      fields: fields({ productId: cot.productId, requestType: 'RENEW', actionsTaken: 'بایگانی شد', reason: 'تغییر داده نمی‌شود' }),
    });
    expect(followUp.data.changeRequest).toMatchObject({ actionsTaken: 'بایگانی شد', reason: 'افزایش سایز بچ به ۴۰۰ کیلوگرم' });
  });
});
