import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Pellet production lots and packaging batches (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let manager: TestClient;
  let production: TestClient;
  let admin: TestClient;
  const passwords: Record<string, string> = {};
  const mbrs: Record<string, any> = {};

  const header = (overrides: Record<string, unknown> = {}) => ({
    batchNo: 'OPP508134',
    batchSize: '',
    batchSizeNumeric: 202.5,
    issueDateFa: '۱۴۰۵/۰۸/۰۵',
    issueDateEn: '27/10/2026',
    shamsiYear: '1405',
    previousProductNameAndBatch: '',
    requesterName: '',
    requesterRole: '',
    approverName: '',
    approverRole: '',
    requestRemarks: '',
    ...overrides,
  });

  const importRecord = async (code: string, nameFa: string, pelletRole: string, extra: Record<string, unknown> = {}) => {
    const res = await officer.post('/api/products/import', {
      changeRequestId: await officer.approvedRequest('CREATE'),
      target: { kind: 'NEW', unitId: 'PELLET' },
      product: { code, nameFa, nameEn: nameFa, productType: 'PELLET', defaultBatchSizeNumeric: 202.5, batchSizeUnit: 'kg', pelletRole },
      bomItems: [],
      manufacturingSteps: [
        { equipmentName: 'FBC شماره:', operationDescription: 'دستگاه را روشن کنید.', measurements: [{ resultPrompt: '-', finalAdjustment: '-' }] },
        {
          equipmentName: 'FBC شماره:',
          operationDescription: 'FBC Control Chart I-I',
          measurements: [],
          chart: { title: 'FBC Control Chart I-I', notesBefore: ['تاریخ (Date):'], columns: ['ردیف (No.)', 'زمان (Time)', 'دمای بستر (Bed Temp)'], rows: 12, notesAfter: ['توضیحات (Remarks):'], injected: 1 },
        },
      ],
      source: { fileName: `${code}.docx`, sha256: 'd'.repeat(64), issueCount: 0 },
      ...extra,
    });
    expect(res.status).toBe(201);
    const draft = res.data.mbr;
    expect((await officer.reviewMbr(draft.id, 'submit', passwords.officer)).status).toBe(200);
    const approved = await manager.reviewMbr(draft.id, 'approve', passwords.manager);
    expect(approved.status).toBe(200);
    return approved.data.mbrs.find((m: any) => m.id === draft.id);
  };

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['production', ['PRODUCTION']],
      ['admin', ['ADMIN']],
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
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('imports pellet records with their forms, a blank batch sheet and control charts', async () => {
    mbrs.production = await importRecord('OPP-01', 'امپرازول پلت', 'PRODUCTION');
    expect(mbrs.production).toMatchObject({
      pelletRole: 'PRODUCTION',
      bomItems: [],
      forms: ['BOM', 'PRIMARY_WEIGHING', 'LINE_CLEARANCE', 'STEPS', 'DEVIATION', 'IPQC', 'EFFICIENCY', 'RECONCILIATION'],
    });
    expect(mbrs.production.manufacturingSteps[1].chart).toEqual({
      title: 'FBC Control Chart I-I',
      notesBefore: ['تاریخ (Date):'],
      columns: ['ردیف (No.)', 'زمان (Time)', 'دمای بستر (Bed Temp)'],
      rows: 12,
      notesAfter: ['توضیحات (Remarks):'],
    });
    mbrs.packaging = await importRecord('OPP-02', 'امپرازول پلت (بسته بندی)', 'PACKAGING', {
      packagingMaterials: [{ materialName: 'سیلیکاژل', unit: 'کیلوگرم', requestedAmount: '۴' }],
    });
    expect(mbrs.packaging.forms[0]).toBe('MIXED_LOTS');
    expect(mbrs.packaging.forms).toContain('STAGE_RECONCILIATION');
    expect(mbrs.packaging.packagingMaterials).toMatchObject([{ materialName: 'سیلیکاژل', requestedAmount: '۴' }]);
  });

  it('issues a production record as lots, never as a single batch', async () => {
    const id = mbrs.production.id;
    expect((await officer.post(`/api/mbrs/${id}/batches`, { header: header() })).status).toBe(422);
    expect((await production.post(`/api/mbrs/${id}/lots`, { header: header(), lotCount: 4 })).status).toBe(403);
    expect((await officer.post(`/api/mbrs/${id}/lots`, { header: header(), lotCount: 12 })).status).toBe(422);
    const res = await officer.post(`/api/mbrs/${id}/lots`, { header: header(), lotCount: 4 });
    expect(res.status).toBe(201);
    expect(res.data.batches.map((b: any) => [b.batchNo, b.lotIndex, b.batchSize])).toEqual([
      ['OPP5081341', 1, '202.5 kg'],
      ['OPP5081342', 2, '202.5 kg'],
      ['OPP5081343', 3, '202.5 kg'],
      ['OPP5081344', 4, '202.5 kg'],
    ]);
    // A lot of the group already exists: nothing is issued
    expect((await officer.post(`/api/mbrs/${id}/lots`, { header: header(), lotCount: 4 })).status).toBe(422);
    expect((await officer.post(`/api/batches/${res.data.batches[0].id}/issuances/original`)).status).toBe(200);
  });

  it('sizes a packaging batch by the weights of the lots it blends', async () => {
    const id = mbrs.packaging.id;
    expect((await officer.post(`/api/mbrs/${id}/batches`, { header: header({ batchNo: 'OPP5080130' }) })).status).toBe(422);
    const lots = [
      { batchNo: 'OPP5081341', weight: 203.8 },
      { batchNo: 'OPP5081342', weight: 203 },
      { batchNo: 'OPP5071303', weight: 204 },
    ];
    const res = await officer.post(`/api/mbrs/${id}/batches`, { header: header({ batchNo: 'OPP5080130', batchSizeNumeric: 1, mixedLots: lots }) });
    expect(res.status).toBe(201);
    expect(res.data.batch).toMatchObject({ batchNo: 'OPP5080130', batchSize: '610.8 kg', batchSizeNumeric: 610.8, pelletRole: 'PACKAGING', mixedLots: lots });
  });

  it('rejects direct renaming without changing pellet records or previous-batch text', async () => {
    // A later batch names a lot as its previous batch
    const lot = (await officer.get('/api/catalog')).data.batches.find((b: any) => b.batchNo === 'OPP5081341');
    const later = await officer.post(`/api/mbrs/${mbrs.packaging.id}/batches`, {
      header: header({ batchNo: 'OPP5080131', mixedLots: [{ batchNo: 'OPP5081343', weight: 200 }], previousProductNameAndBatch: `${lot.nameFa} - OPP5081341` }),
    });
    expect(later.status).toBe(201);
    const rename = (c: TestClient, body: Record<string, unknown>) =>
      c.post(`/api/products/${mbrs.production.productId}/rename`, { nameFa: 'امپرازول پلت ۸٫۵٪', reason: 'عدد نام وارونه ثبت شده بود', password: passwords.admin, ...body });
    expect((await rename(officer, { password: passwords.officer })).status).toBe(403);
    expect((await rename(admin, { reason: ' ' })).status).toBe(422);
    expect((await rename(admin, { nameFa: 'امپرازول پلت' })).status).toBe(422);
    expect((await rename(admin, { password: 'wrong' })).status).toBe(422);
    expect((await rename(admin, {})).status).toBe(422);
    const catalog = (await officer.get('/api/catalog')).data;
    const of = (productId: string) => catalog.batches.filter((b: any) => b.productId === productId);
    expect(catalog.mbrs.find((m: any) => m.id === mbrs.production.id).nameFa).toBe('امپرازول پلت');
    expect(catalog.mbrs.find((m: any) => m.id === mbrs.packaging.id).nameFa).toBe('امپرازول پلت (بسته بندی)');
    expect(new Set(of(mbrs.production.productId).map((b: any) => b.nameFa))).toEqual(new Set(['امپرازول پلت']));
    expect(new Set(of(mbrs.packaging.productId).map((b: any) => b.nameFa))).toEqual(new Set(['امپرازول پلت (بسته بندی)']));
    expect(catalog.batches.find((b: any) => b.batchNo === 'OPP5080131').previousProductNameAndBatch).toBe('امپرازول پلت - OPP5081341');

    const audit = await admin.get(`/api/audit?entityType=MBR&entityId=${mbrs.production.id}`);
    expect(audit.data.entries.some((e: any) => e.action === 'PRODUCT_RENAMED')).toBe(false);
  });
});

