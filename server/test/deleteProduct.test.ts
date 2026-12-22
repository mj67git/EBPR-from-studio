import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Protection of controlled product records (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let admin: TestClient;
  const passwords: Record<string, string> = {};
  let thb: any;
  let firstBatchId = '';
  let methodId = '';
  let requestId = '';

  const header = (batchNo: string) => ({
    batchNo,
    batchSize: '100 kg',
    batchSizeNumeric: 100,
    issueDateFa: '۱۴۰۵/۰۸/۰۵',
    issueDateEn: '27/10/2026',
    shamsiYear: '1405',
    previousProductNameAndBatch: '',
    requesterName: '',
    requesterRole: '',
    approverName: '',
    approverRole: '',
    requestRemarks: '',
  });
  const remove = (c: TestClient, body: Record<string, unknown> = {}) =>
    c.post(`/api/products/${thb.productId}/delete`, { reason: 'داده آزمایشی', password: passwords.admin, ...body });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['admin', ['ADMIN']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
    }
    officer = new TestClient(h.baseUrl);
    admin = new TestClient(h.baseUrl);
    await officer.login('officer', passwords.officer);
    await admin.login('admin', passwords.admin);
    thb = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'THB-01' && m.status === 'EFFECTIVE');

    // Two batches, one printed with an uploaded scan, and a reprocess method draft on a request
    const first = await officer.post(`/api/mbrs/${thb.id}/batches`, { header: header('THB5040801') });
    firstBatchId = first.data.batch.id;
    await officer.post(`/api/mbrs/${thb.id}/batches`, { header: header('THB5040802') });
    expect((await officer.post(`/api/batches/${first.data.batch.id}/issuances/original`)).status).toBe(200);
    const up = await officer.request('POST', `/api/batches/${first.data.batch.id}/documents`, Buffer.from('%PDF-1.4 scan'), {
      'Content-Type': 'application/pdf',
    });
    expect(up.status).toBe(201);
    requestId = await officer.approvedRequest('CREATE');
    const method = await officer.post('/api/products', {
      templateMbrId: thb.id,
      code: 'THB-RP01',
      nameFa: 'ری پروسه تبائین',
      nameEn: 'Thebaine (Reprocess)',
      unitId: thb.unitId,
      changeRequestId: requestId,
      reprocessOfProductId: thb.productId,
    });
    methodId = method.data.mbr.id;
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('preserves versions, batches, issued copies, documents and linked change requests', async () => {
    expect((await remove(admin)).status).toBe(404);
    const { mbrs, batches, changeRequests } = (await officer.get('/api/catalog')).data;
    expect(mbrs.some((m: any) => m.id === thb.id)).toBe(true);
    expect(mbrs.some((m: any) => m.id === methodId)).toBe(true);
    expect(batches.some((b: any) => b.id === firstBatchId)).toBe(true);
    const kept = await h.db.query(
      `SELECT (SELECT count(*) FROM issuances i WHERE i.batch_id = $1) AS copies,
              (SELECT count(*) FROM batch_documents d WHERE d.batch_id = $1) AS documents`,
      [firstBatchId]
    );
    expect(kept.rows[0]).toEqual({ copies: '1', documents: '1' });
    expect(changeRequests.find((r: any) => r.id === requestId)).toMatchObject({ status: 'IN_PROGRESS', mbrId: methodId });
    await expect(h.db.query('DELETE FROM batch_documents WHERE batch_id = $1', [firstBatchId])).rejects.toThrow(/append-only/);
  });
});
