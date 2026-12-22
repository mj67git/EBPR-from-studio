import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Importing batch records from Word (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let production: TestClient;
  let admin: TestClient;
  let adminPassword = '';
  const sha256 = 'a'.repeat(64);

  const payload = (overrides: Record<string, unknown> = {}, changeRequestId = '') => ({
    changeRequestId,
    target: { kind: 'NEW', unitId: 'PROD_2' },
    product: { code: 'IMP-01', nameFa: 'محصول وارداتی', nameEn: 'Imported', productType: 'INTERMEDIATE', defaultBatchSizeNumeric: 200, batchSizeUnit: 'kg' },
    bomItems: [
      { materialCode: '1001', materialName: 'ماده الف', unit: 'کیلوگرم', standardAmount: '۱۰۰', quantity: { value: 100, scaling: 'PROPORTIONAL', decimals: 0 }, amountGroupSpan: 2, injected: 'x' },
      { materialCode: '1002', materialName: 'ماده ب', unit: 'کیلوگرم', standardAmount: '۱۰۰', amountGroupHidden: true },
    ],
    manufacturingSteps: [
      {
        equipmentName: 'راکتور شماره:',
        equipmentGroupKey: 'word-eq-1',
        operationDescription: 'ماده الف را شارژ کنید.',
        measurements: [{ resultPrompt: 'm(A)=       kg', finalAdjustment: 'm= 100 kg' }],
        sectionTitleFa: 'روش اول',
        forceNewPage: true,
      },
    ],
    source: { fileName: 'IMP-review.docx', sha256, issueCount: 2 },
    ...overrides,
  });

  beforeAll(async () => {
    h = await startHarness();
    const o = await h.createUser('officer', ['QA_OFFICER']);
    const p = await h.createUser('production', ['PRODUCTION']);
    officer = new TestClient(h.baseUrl);
    production = new TestClient(h.baseUrl);
    await officer.login('officer', o.password);
    await production.login('production', p.password);
    const a = await h.createUser('admin2', ['ADMIN']);
    admin = new TestClient(h.baseUrl);
    await admin.login('admin2', a.password);
    adminPassword = a.password;
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('creates version 1 of a new product as a draft, with only known fields, and audits the source file', async () => {
    // Approvers do not prepare drafts
    const m = await h.createUser('manager', ['QA_MANAGER']);
    const manager = new TestClient(h.baseUrl);
    await manager.login('manager', m.password);
    expect((await manager.post('/api/products/import', payload())).status).toBe(403);
    const res = await officer.post('/api/products/import', payload({}, await officer.approvedRequest('CREATE')));
    expect(res.status).toBe(201);
    const mbr = res.data.mbr;
    expect(mbr).toMatchObject({ version: 1, status: 'DRAFT', code: 'IMP-01', unitId: 'PROD_2', productType: 'INTERMEDIATE', defaultBatchSizeNumeric: 200, defaultBatchSize: '200 kg' });
    expect(mbr.changeReason).toBe(`${res.data.changeRequest.requestNo}: آزمایش`);
    expect(mbr.changeRequestNo).toBe(res.data.changeRequest.requestNo);
    expect(mbr.bomItems).toHaveLength(2);
    expect(mbr.bomItems[0]).not.toHaveProperty('injected');
    expect(mbr.bomItems[0].quantity.value).toBe(100);
    expect(mbr.bomItems[1].amountGroupHidden).toBe(true);
    expect(mbr.manufacturingSteps[0]).toMatchObject({ sectionTitleFa: 'روش اول', forceNewPage: true });

    const audit = await admin.get(`/api/audit?entityType=MBR&entityId=${mbr.id}`);
    const entry = audit.data.entries.find((e: any) => e.action === 'MBR_IMPORTED');
    expect(entry.details).toMatchObject({ fileName: 'IMP-review.docx', sha256, mode: 'NEW', bomRows: 2, steps: 1, openIssues: 2 });
  });

  it('tells whether a file was imported before, by its fingerprint', async () => {
    const res = await officer.get(`/api/products/import/source/${sha256}`);
    expect(res.status).toBe(200);
    expect(res.data.imports[0]).toMatchObject({ code: 'IMP-01', version: 1, fileName: 'IMP-review.docx', atIso: expect.any(String), by: expect.any(String) });
    expect((await officer.get(`/api/products/import/source/${'f'.repeat(64)}`)).data.imports).toEqual([]);
    expect((await officer.get('/api/products/import/source/not-a-hash')).status).toBe(400);
  });

  it('refuses a code already used by another product', async () => {
    const res = await officer.post('/api/products/import', payload({}, await officer.approvedRequest('CREATE')));
    expect(res.status).toBe(422);
    expect(res.data.error).toContain('IMP-01');
  });

  it('imports into a new draft version of an existing product', async () => {
    const cot = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01');
    const res = await officer.post(
      '/api/products/import',
      payload({ target: { kind: 'VERSION', productId: cot.productId } }, await officer.approvedRequest('CHANGE', cot.productId))
    );
    expect(res.status).toBe(201);
    expect(res.data.mbr).toMatchObject({ productId: cot.productId, version: 2, status: 'DRAFT', code: 'COT-01', nameFa: 'محصول وارداتی' });
    // Only one open version per product
    const second = await officer.approvedRequest('CHANGE', cot.productId);
    expect((await officer.post('/api/products/import', payload({ target: { kind: 'VERSION', productId: cot.productId } }, second))).status).toBe(422);
  });

  it('loads existing records without a change request only while the administrator allows it', async () => {
    const initial = (code: string) => payload({ initialLoad: true, product: { ...payload().product, code, nameFa: `محصول وارداتی ${code}` } });
    expect((await officer.get('/api/settings')).data.initialLoadEnabled).toBe(false);
    expect((await officer.post('/api/products/import', initial('INI-01'))).status).toBe(422);

    expect((await officer.put('/api/settings/initial-load', { enabled: true, reason: 'x' })).status).toBe(403);
    expect((await admin.put('/api/settings/initial-load', { enabled: true, password: adminPassword })).status).toBe(400);
    // It sets change control aside: signed
    expect((await admin.put('/api/settings/initial-load', { enabled: true, reason: 'شروع ورود سوابق' })).status).toBe(401);
    expect((await admin.put('/api/settings/initial-load', { enabled: true, reason: 'شروع ورود سوابق', password: adminPassword })).data.initialLoadEnabled).toBe(true);
    // Since when, and by whom, is said with the setting
    expect((await officer.get('/api/settings')).data.initialLoadSince).toMatchObject({ atIso: expect.any(String), by: expect.any(String) });

    const res = await officer.post('/api/products/import', initial('INI-01'));
    expect(res.status).toBe(201);
    expect(res.data.changeRequest).toBeNull();
    expect(res.data.mbr).toMatchObject({ initialLoad: true, changeReason: 'ورود اولیه بچ‌رکورد موجود (قبل از راه‌اندازی سامانه)', status: 'DRAFT' });
    expect(res.data.mbr.changeRequestId).toBeUndefined();
    const audit = await admin.get('/api/audit?entityType=SYSTEM&entityId=initial_load');
    expect(audit.data.entries.filter((e: any) => e.action !== 'E_SIGNATURE_FAILED').map((e: any) => [e.action, e.reason])).toEqual(
      expect.arrayContaining([['INITIAL_LOAD_ENABLED', 'شروع ورود سوابق'], ['E_SIGNATURE', 'فعال کردن ورود اولیهٔ سوابق موجود']])
    );

    await admin.put('/api/settings/initial-load', { enabled: false, reason: 'ورود سوابق تمام شد', password: adminPassword });
    expect((await officer.get('/api/settings')).data.initialLoadSince).toBeNull();
    expect((await officer.post('/api/products/import', initial('INI-02'))).status).toBe(422);
  });

  it('rejects malformed requests', async () => {
    expect((await officer.post('/api/products/import', payload())).status).toBe(400);
    const id = await officer.approvedRequest('CREATE');
    expect((await officer.post('/api/products/import', payload({ source: { fileName: 'x.docx', sha256: 'nope' } }, id))).status).toBe(400);
    expect((await officer.post('/api/products/import', payload({ bomItems: 'not a list', product: { ...payload().product, code: 'IMP-02' } }, id))).status).toBe(400);
    expect((await officer.post('/api/products/import', payload({ target: { kind: 'NEW', unitId: 'NOWHERE' } }, id))).status).toBe(400);
  });

  it('keeps extra forms (فرم ضمیمه) bounded, saves their edits on the draft, and leaves them out of the catalog list', async () => {
    const grid = {
      widths: [20, 80],
      rows: [
        [{ col: 0, span: 2, rowSpan: 1, text: 'چک لیست شستشو', head: true, junk: 1 }],
        [{ col: 0, span: 1, rowSpan: 1, text: '' }, { col: 1, span: 9, rowSpan: 7, text: 'راکتور را بشویید.' }],
      ],
    };
    const res = await officer.post(
      '/api/products/import',
      payload(
        {
          product: { ...payload().product, code: 'IMP-XF', nameFa: 'محصول با فرم ضمیمه' },
          extraForms: [
            { id: 'xf-1', titleFa: 'چک لیست شستشو', after: 'STEPS', headerRows: 1, grid, extra: 'x' },
            { id: 'xf-2', titleFa: 'بی جدول', after: 'STEPS' },
            { id: 'xf-3', titleFa: 'جای ناشناخته', after: 'NOT_A_FORM', grid },
          ],
          source: { fileName: 'IMP-xf.docx', sha256, issueCount: 0 },
        },
        await officer.approvedRequest('CREATE')
      )
    );
    expect(res.status).toBe(201);
    const mbr = res.data.mbr;
    expect(mbr.extraForms.map((f: any) => [f.id, f.after])).toEqual([['xf-1', 'STEPS'], ['xf-3', 'END']]);
    expect(mbr.extraForms[0]).not.toHaveProperty('extra');
    expect(mbr.extraForms[0].headerRows).toBe(1);
    expect(mbr.extraForms[0].grid.rows[0][0]).not.toHaveProperty('junk');
    // Spans kept inside the table
    expect(mbr.extraForms[0].grid.rows[1][1]).toMatchObject({ span: 1, rowSpan: 1 });

    const saved = await officer.put(`/api/mbrs/${mbr.id}`, {
      rowVersion: mbr.rowVersion,
      changes: { extraForms: [{ ...mbr.extraForms[0], titleFa: 'چک لیست شستشوی راکتورها', after: 'END', injected: true }] },
    });
    expect(saved.status).toBe(200);
    expect(saved.data.mbr.extraForms).toEqual([{ ...mbr.extraForms[0], titleFa: 'چک لیست شستشوی راکتورها', after: 'END' }]);
    expect((await officer.get(`/api/mbrs/${mbr.id}`)).data.mbr.extraForms).toHaveLength(1);
    const listed = (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.id === mbr.id);
    expect(listed).not.toHaveProperty('extraForms');
  });

  it('keeps what was edited before saving: forms, fixed-form rows, tolerances and parameters, and audits the edit count', async () => {
    const steps = payload().manufacturingSteps as any[];
    const res = await officer.post(
      '/api/products/import',
      payload(
        {
          product: { ...payload().product, code: 'IMP-ED', nameFa: 'محصول وارداتی ویرایش‌شده' },
          bomItems: [{ materialCode: '1001', materialName: 'ماده الف', unit: 'kg', standardAmount: '۱۰', quantity: { value: 10, scaling: 'FIXED', decimals: 1, tolerance: { kind: 'PERCENT', value: 2 } } }],
          manufacturingSteps: [
            {
              ...steps[0],
              critical: true,
              measurements: [{ resultPrompt: 'T=    °C', finalAdjustment: '', resultLineMm: 8, parameter: { label: 'T', unit: '°C', min: 60, max: 66, critical: true, scaling: 'FIXED', decimals: 0, junk: 1 } }],
            },
          ],
          forms: ['BOM', 'STEPS', 'RECONCILIATION', 'NOT_A_FORM', 'BOM'],
          reconciliationRows: [{ id: 'rec-row-1', materialName: 'ماده الف', unit: 'kg', standardBomAmount: '۱۰', extra: 'x' }],
          finalPackContainers: [{ grossWeight: '' }, { grossWeight: '' }],
          yieldReference: { standardQuantity: 9, unit: 'kg', minPercent: 90, maxPercent: 100 },
          source: { fileName: 'IMP-edited.docx', sha256, issueCount: 0, editCount: 7 },
        },
        await officer.approvedRequest('CREATE')
      )
    );
    expect(res.status).toBe(201);
    const mbr = res.data.mbr;
    expect(mbr.forms).toEqual(['BOM', 'STEPS', 'RECONCILIATION']);
    expect(mbr.bomItems[0].quantity).toEqual({ value: 10, scaling: 'FIXED', decimals: 1, tolerance: { kind: 'PERCENT', value: 2 } });
    expect(mbr.manufacturingSteps[0].critical).toBe(true);
    expect(mbr.manufacturingSteps[0].measurements[0].resultLineMm).toBe(8);
    expect(mbr.manufacturingSteps[0].measurements[0].parameter).toEqual({ label: 'T', unit: '°C', min: 60, max: 66, critical: true, scaling: 'FIXED', decimals: 0 });
    expect(mbr.reconciliationRows).toHaveLength(1);
    expect(mbr.reconciliationRows[0]).toMatchObject({ materialName: 'ماده الف', standardBomAmount: '۱۰' });
    expect(mbr.reconciliationRows[0]).not.toHaveProperty('extra');
    expect(mbr.finalPackContainers.map((r: any) => r.packNo)).toEqual([1, 2]);
    expect(mbr.yieldReference).toEqual({ standardQuantity: 9, unit: 'kg', minPercent: 90, maxPercent: 100 });

    const audit = await admin.get(`/api/audit?entityType=MBR&entityId=${mbr.id}`);
    expect(audit.data.entries.find((e: any) => e.action === 'MBR_IMPORTED').details.editedBeforeSave).toBe(7);
  });
});
