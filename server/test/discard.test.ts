import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Discarding draft MBR versions (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let production: TestClient;
  const passwords: Record<string, string> = {};
  const del = (c: TestClient, id: string, reason?: string) =>
    c.request('DELETE', `/api/mbrs/${id}`, reason === undefined ? {} : { reason });
  const mbrsOf = async (productId: string) =>
    (await officer.get('/api/catalog')).data.mbrs.filter((m: any) => m.productId === productId);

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

  it('deletes a draft with a reason, keeps earlier versions, and records the draft in the audit trail', async () => {
    const effective = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'MOR-01');
    const draft = (await officer.post(`/api/products/${effective.productId}/versions`, { changeRequestId: await officer.approvedRequest('CHANGE', effective.productId) })).data.mbr;

    expect((await manager.request('DELETE', `/api/mbrs/${draft.id}`, { reason: 'x' })).status).toBe(403);
    expect((await del(officer, draft.id)).status).toBe(422);
    const res = await del(officer, draft.id, 'به اشتباه ایجاد شد');
    expect(res.status).toBe(200);

    const versions = await mbrsOf(effective.productId);
    expect(versions.map((m: any) => m.id)).toEqual([effective.id]);
    const audit = await manager.get(`/api/audit?entityType=MBR&entityId=${draft.id}`);
    const entry = audit.data.entries.find((e: any) => e.action === 'MBR_DRAFT_DISCARDED');
    expect(entry.reason).toBe('به اشتباه ایجاد شد');
    expect(entry.details.draft.version).toBe(2);
    // A new version can be opened again afterwards
    expect((await officer.post(`/api/products/${effective.productId}/versions`, { changeRequestId: await officer.approvedRequest('CHANGE', effective.productId) })).status).toBe(201);
  });

  it('refuses to delete versions that were submitted or approved', async () => {
    const effective = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'THB-01');
    expect((await del(officer, effective.id, 'x')).status).toBe(422);
    const draft = (await officer.post(`/api/products/${effective.productId}/versions`, { changeRequestId: await officer.approvedRequest('CHANGE', effective.productId) })).data.mbr;
    expect((await officer.reviewMbr(draft.id, 'submit', passwords.officer)).status).toBe(200);
    expect((await del(officer, draft.id, 'x')).status).toBe(422);
    expect((await mbrsOf(effective.productId)).length).toBe(2);
  });
});
