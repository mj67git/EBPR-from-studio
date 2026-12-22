import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('One Persian name per product on a production line (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let admin: TestClient;
  let manager: TestClient;
  const passwords: Record<string, string> = {};
  let cot: any;
  let other: any;

  const catalog = async () => (await officer.get('/api/catalog')).data;
  const create = async (nameFa: string, unitId: string, code: string) =>
    officer.post('/api/products', {
      templateMbrId: cot.id,
      code,
      nameFa,
      nameEn: 'Name test',
      unitId,
      changeRequestId: await officer.approvedRequest('CREATE'),
    });
  const otherLine = () => (cot.unitId === 'PILOT' ? 'LVHV_2' : 'PILOT');

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['admin', ['ADMIN']],
      ['manager', ['QA_MANAGER']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
    }
    officer = new TestClient(h.baseUrl);
    admin = new TestClient(h.baseUrl);
    manager = new TestClient(h.baseUrl);
    await officer.login('officer', passwords.officer);
    await admin.login('admin', passwords.admin);
    await manager.login('manager', passwords.manager);
    cot = (await catalog()).mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('refuses a new product named like another on its line, written either way; another line is fine', async () => {
    const same = await create('كدئين  سنتز', cot.unitId, 'NAM-01');
    expect(same.status).toBe(422);
    expect(same.data.error).toContain('COT-01');

    const imported = await officer.post('/api/products/import', {
      changeRequestId: await officer.approvedRequest('CREATE'),
      target: { kind: 'NEW', unitId: cot.unitId },
      product: { code: 'NAM-02', nameFa: cot.nameFa, nameEn: 'Codeine', productType: 'API', defaultBatchSizeNumeric: 100, batchSizeUnit: 'kg' },
      bomItems: [],
      manufacturingSteps: [{ equipmentName: 'راکتور', operationDescription: 'هم بزنید.', measurements: [] }],
      source: { fileName: 'same.docx', sha256: 'd'.repeat(64), issueCount: 0 },
    });
    expect(imported.status).toBe(422);

    const elsewhere = await create(cot.nameFa, otherLine(), 'NAM-03');
    expect(elsewhere.status).toBe(201);
    other = elsewhere.data.mbr;
  });

  it('refuses to move a product onto a line where its name is taken', async () => {
    const moved = await admin.post(`/api/products/${other.productId}/move`, { unitId: cot.unitId, reason: 'آزمون', password: passwords.admin });
    expect(moved.status).toBe(422);
    expect((await catalog()).mbrs.find((m: any) => m.id === other.id).unitId).toBe(otherLine());
  });

  it('refuses direct renames, including a free name on an unsigned draft', async () => {
    const draft = (await create('کدئین آزمایشی', cot.unitId, 'NAM-04')).data.mbr;
    const renamed = await admin.post(`/api/products/${draft.productId}/rename`, { nameFa: cot.nameFa, reason: 'آزمون', password: passwords.admin });
    expect(renamed.status).toBe(422);
    const ok = await admin.post(`/api/products/${draft.productId}/rename`, { nameFa: 'کدئین آزمایشی ۲', reason: 'آزمون', password: passwords.admin });
    expect(ok.status).toBe(422);
    expect((await officer.get(`/api/mbrs/${draft.id}`)).data.mbr.nameFa).toBe(draft.nameFa);
  });

  it('changes the official name only through QA approval and keeps old signed and issued content on reprint', async () => {
    const newVersion = async () => officer.post(`/api/products/${cot.productId}/versions`, {
      changeRequestId: await officer.approvedRequest('CHANGE', cot.productId),
    });
    const v2 = (await newVersion()).data.mbr;
    const submittedV2 = await officer.reviewMbr(v2.id, 'submit', passwords.officer);
    expect(submittedV2.status, JSON.stringify(submittedV2.data)).toBe(200);
    expect((await manager.reviewMbr(v2.id, 'approve', passwords.manager)).status).toBe(200);
    const signedContentBefore = (await officer.get(`/api/mbrs/${v2.id}`)).data.mbr;
    const signedBefore = (await admin.get(`/api/signatures?entityType=MBR&entityId=${v2.id}`)).data.signatures;
    expect(signedBefore).toHaveLength(2);

    const oldName = v2.nameFa;
    const oldBatchNo = 'COT5030588';
    const previous = `${oldName} - COT5030587`;
    const header = (batchNo: string, previousProductNameAndBatch: string) => ({
      batchNo, previousProductNameAndBatch, batchSize: '340 kg', batchSizeNumeric: 340,
      issueDateFa: '۱۴۰۵/۰۸/۰۳', issueDateEn: '25/10/2026', shamsiYear: '1405',
      requesterName: '', requesterRole: '', approverName: '', approverRole: '', requestRemarks: '',
    });
    const oldBatch = (await officer.post(`/api/mbrs/${v2.id}/batches`, { header: header(oldBatchNo, previous) })).data.batch;
    expect((await officer.post(`/api/batches/${oldBatch.id}/issuances/original`)).status).toBe(200);
    const originalRender = h.renderCalls.at(-1)!;
    expect(originalRender).toMatchObject({ nameFa: oldName, mbrId: v2.id, previousProductNameAndBatch: previous });

    const direct = await admin.post(`/api/products/${cot.productId}/rename`, {
      nameFa: 'کدئین نام رسمی جدید', reason: 'تصحیح نام', password: passwords.admin,
    });
    expect(direct.status).toBe(422);
    const v3 = (await newVersion()).data.mbr;
    const newName = 'کدئین نام رسمی جدید';
    const edited = await officer.put(`/api/mbrs/${v3.id}`, { rowVersion: v3.rowVersion, changes: { nameFa: newName } });
    expect(edited.status).toBe(200);
    expect((await officer.post(`/api/mbrs/${v2.id}/batches`, { header: header('COT5030589', '') })).status).toBe(201);
    expect((await officer.post(`/api/mbrs/${v3.id}/batches`, { header: header('COT5030590', '') })).status).toBe(422);
    expect((await officer.reviewMbr(v3.id, 'submit', passwords.officer)).status).toBe(200);
    expect((await manager.reviewMbr(v3.id, 'approve', passwords.manager)).status).toBe(200);

    const [v1After, v2After, oldBatchAfter] = await Promise.all([
      officer.get(`/api/mbrs/${cot.id}`), officer.get(`/api/mbrs/${v2.id}`), officer.get(`/api/batches/${oldBatch.id}`),
    ]);
    expect(v1After.data.mbr).toMatchObject({ nameFa: cot.nameFa, status: 'SUPERSEDED' });
    expect(v2After.data.mbr).toMatchObject({ nameFa: oldName, status: 'SUPERSEDED' });
    expect(v2After.data.mbr).toMatchObject({
      nameFa: signedContentBefore.nameFa, nameEn: signedContentBefore.nameEn,
      bomItems: signedContentBefore.bomItems, manufacturingSteps: signedContentBefore.manufacturingSteps,
    });
    expect(oldBatchAfter.data.batch).toMatchObject({ nameFa: oldName, mbrId: v2.id, previousProductNameAndBatch: previous });
    expect(oldBatchAfter.data.batch).toEqual(oldBatch);
    expect((await admin.get(`/api/signatures?entityType=MBR&entityId=${v2.id}`)).data.signatures).toEqual(signedBefore);
    const change = (await admin.get(`/api/audit?entityType=MBR&entityId=${v3.id}`)).data.entries.find((e: any) => e.action === 'MBR_APPROVED');
    expect(change.details.nameChange).toMatchObject({
      fromMbrId: v2.id, fromVersion: v2.version, fromNameFa: oldName,
      toMbrId: v3.id, toVersion: v3.version, toNameFa: newName,
      reason: v3.changeReason, changeRequestId: v3.changeRequestId, changeRequestNo: v3.changeRequestNo,
    });

    const newBatch = await officer.post(`/api/mbrs/${v3.id}/batches`, { header: header('COT5030591', '') });
    expect(newBatch.status).toBe(201);
    expect(newBatch.data.batch).toMatchObject({ nameFa: newName, mbrId: v3.id });
    const request = await officer.post(`/api/batches/${oldBatch.id}/issuances/reprint-requests`, { reason: 'نسخه آسیب‌دیده', pages: null });
    expect(request.status).toBe(201);
    expect((await manager.post(`/api/issuances/${request.data.issuance.id}/approve`, { password: passwords.manager })).status).toBe(200);
    expect((await officer.post(`/api/issuances/${request.data.issuance.id}/print`)).status).toBe(200);
    const reprintRender = h.renderCalls.at(-1)!;
    expect(reprintRender).toMatchObject({ nameFa: originalRender.nameFa, mbrId: originalRender.mbrId, previousProductNameAndBatch: originalRender.previousProductNameAndBatch });
    expect(reprintRender.options?.controlledCopy?.serial).not.toBe(originalRender.options?.controlledCopy?.serial);
  });
  it('lets a draft hold a taken name while it is typed, but not be submitted with it', async () => {
    const draft = (await create('کدئین پیش‌نویس', cot.unitId, 'NAM-05')).data.mbr;
    const takenName = (await catalog()).mbrs.find((m: any) => m.productId === cot.productId && m.status === 'EFFECTIVE').nameFa;
    const saved = await officer.put(`/api/mbrs/${draft.id}`, { rowVersion: draft.rowVersion, changes: { nameFa: takenName } });
    expect(saved.status).toBe(200);
    const submitted = await officer.reviewMbr(draft.id, 'submit', passwords.officer);
    expect(submitted.status).toBe(422);
    expect(submitted.data.error).toContain('نام دیگری');
    // Refused before the password: not a failed signature
    const audit = await admin.get(`/api/audit?entityType=MBR&entityId=${draft.id}`);
    expect(audit.data.entries.some((e: any) => e.action === 'E_SIGNATURE_FAILED')).toBe(false);
  });

});
