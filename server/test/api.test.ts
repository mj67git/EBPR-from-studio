import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonicalJson, sha256, verifyAuditChain } from '../repositories/audit';
import { BATCH_CONTENT_FIELDS } from '../repositories/catalog';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('BPR API (PostgreSQL)', () => {
  let h: Harness;
  const users: Record<string, { id: string; password: string }> = {};
  const clients: Record<string, TestClient> = {};

  beforeAll(async () => {
    h = await startHarness();
    users.officer = await h.createUser('qa.officer', ['QA_OFFICER']);
    users.manager1 = await h.createUser('qa.manager1', ['QA_MANAGER']);
    users.manager2 = await h.createUser('qa.manager2', ['QA_MANAGER']);
    users.multi = await h.createUser('qa.multi', ['QA_OFFICER', 'QA_MANAGER']);
    users.production = await h.createUser('prod.user', ['PRODUCTION']);
    users.admin = await h.createUser('it.admin', ['ADMIN']);
    for (const [key, name] of [
      ['officer', 'qa.officer'],
      ['manager1', 'qa.manager1'],
      ['manager2', 'qa.manager2'],
      ['multi', 'qa.multi'],
      ['production', 'prod.user'],
      ['admin', 'it.admin'],
    ] as const) {
      clients[key] = new TestClient(h.baseUrl);
      await clients[key].login(name, users[key].password);
    }
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  const codeine = async (client: TestClient) => {
    const { data } = await client.get('/api/catalog');
    return data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
  };

  describe('authentication', () => {
    it('rejects anonymous access and requests without the CSRF header', async () => {
      const anon = new TestClient(h.baseUrl);
      expect((await anon.get('/api/catalog')).status).toBe(401);
      const noHeader = await clients.officer.request('POST', '/api/auth/logout', {}, { 'X-Requested-With': '' });
      expect(noHeader.status).toBe(403);
    });

    it('locks the account after repeated failures and records it', async () => {
      const victim = await h.createUser('locked.user', ['PRODUCTION']);
      const c = new TestClient(h.baseUrl);
      for (let i = 0; i < 3; i++) {
        expect((await c.post('/api/auth/login', { username: 'locked.user', password: 'wrong-1' })).status).toBe(401);
      }
      const locked = await c.post('/api/auth/login', { username: 'locked.user', password: victim.password });
      expect(locked.status).toBe(423);
      const { rows } = await h.db.query(
        `SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id`,
        [victim.id]
      );
      expect(rows.map((r) => r.action)).toEqual([
        'LOGIN_FAILED',
        'LOGIN_FAILED',
        'ACCOUNT_LOCKED',
        'LOGIN_REJECTED_LOCKED',
      ]);
    });

    it('forces a temporary password to be changed before any other use', async () => {
      const created = await clients.admin.post('/api/users', {
        username: 'new.operator',
        fullName: 'اپراتور جدید',
        roles: ['PRODUCTION'],
        reason: 'استخدام',
        password: users.admin.password,
      });
      expect(created.status).toBe(201);
      const c = new TestClient(h.baseUrl);
      await c.login('new.operator', created.data.temporaryPassword);
      expect((await c.get('/api/catalog')).data.code).toBe('PASSWORD_CHANGE_REQUIRED');
      const weak = await c.post('/api/auth/change-password', {
        currentPassword: created.data.temporaryPassword,
        newPassword: 'short',
      });
      expect(weak.status).toBe(400);
      const ok = await c.post('/api/auth/change-password', {
        currentPassword: created.data.temporaryPassword,
        newPassword: 'NewSecret123',
      });
      expect(ok.status).toBe(200);
      expect((await c.get('/api/catalog')).status).toBe(200);
    });
  });

  describe('authorisation', () => {
    it('lets production view but not change the catalog', async () => {
      expect((await clients.production.get('/api/catalog')).status).toBe(200);
      const mbr = await codeine(clients.production);
      const res = await clients.production.post(`/api/products/${mbr.productId}/versions`, {});
      expect(res.status).toBe(403);
      expect((await clients.production.reviewMbr(mbr.id, 'approve', 'x')).status).toBe(403);
      expect((await clients.production.get('/api/audit')).status).toBe(403);
      expect((await clients.officer.get('/api/users')).status).toBe(403);
    });

    it('lets quality deputies read the audit trail and regulatory roles read their records', async () => {
      for (const [username, role] of [
        ['quality.deputy', 'QUALITY_DEPUTY'],
        // The finished-products regulatory head works on the syrup line (divisions.test.ts)
        ['reg.api', 'REGULATORY_API_HEAD'],
        ['reg.expert', 'REGULATORY_EXPERT'],
      ] as const) {
        const created = await clients.admin.post('/api/users', { username, fullName: username, roles: [role], reason: 'آزمون', password: users.admin.password });
        expect(created.status).toBe(201);
        expect(created.data.user.roles).toEqual([role]);
        const c = new TestClient(h.baseUrl);
        await c.login(username, created.data.temporaryPassword);
        await c.post('/api/auth/change-password', { currentPassword: created.data.temporaryPassword, newPassword: 'NewSecret123' });
        expect((await c.get('/api/catalog')).status).toBe(200);
        expect((await c.get('/api/audit')).status).toBe(role === 'QUALITY_DEPUTY' ? 200 : 403);
        const mbr = await codeine(c);
        // Regulatory prepares drafts (the request here does not exist); the quality deputy approves instead
        expect((await c.post(`/api/products/${mbr.productId}/versions`, { changeRequestId: 'x' })).status).toBe(
          role === 'QUALITY_DEPUTY' ? 403 : 404
        );
        expect((await c.get('/api/users')).status).toBe(403);
        // Regulatory registers change requests (form F.07.00); the quality deputy only reads them
        const registered = await c.post('/api/change-requests', {
          fields: { formDate: '1405/08/05', requestType: 'CHANGE', requestingUnit: 'تولید ۱', productId: mbr.productId, documentName: 'x', reason: 'y', qaDecision: 'PENDING' },
        });
        expect(registered.status).toBe(role === 'QUALITY_DEPUTY' ? 403 : 201);
        // Regulatory loads batch records from Word (an empty request body is refused after the permission check)
        expect((await c.post('/api/products/import', {})).status).toBe(role === 'QUALITY_DEPUTY' ? 403 : 400);
        // Regulatory heads issue batches; the expert does not (an empty header is refused after the permission check)
        const effectiveMbr = (await c.get('/api/catalog')).data.mbrs.find((m: any) => m.status === 'EFFECTIVE');
        const isHead = role === 'REGULATORY_API_HEAD';
        expect((await c.post(`/api/mbrs/${effectiveMbr.id}/batches`, {})).status).toBe(isHead || role === 'QUALITY_DEPUTY' ? 400 : 403);
      }
    });

    it("names the account an administrator edits or resets in the audit trail, not only its id", async () => {
      const target = await h.createUser('audit.target', ['PRODUCTION']);
      expect((await clients.admin.patch(`/api/users/${target.id}`, { jobTitle: 'اپراتور', reason: 'test' })).status).toBe(200);
      expect((await clients.admin.post(`/api/users/${target.id}/reset-password`, { reason: 'فراموشی رمز' })).status).toBe(200);
      const { rows } = await h.db.query<{ action: string; details: any }>(
        `SELECT action, details FROM audit_log WHERE entity_id = $1 AND action IN ('USER_UPDATED', 'USER_PASSWORD_RESET') ORDER BY id`,
        [target.id]
      );
      expect(rows.map((r) => [r.action, r.details?.username])).toEqual([
        ['USER_UPDATED', 'audit.target'],
        ['USER_PASSWORD_RESET', 'audit.target'],
      ]);
    });

    it('grants access only with a reason and an e-signature; other edits need a reason', async () => {
      const fields = { username: 'signed.user', fullName: 'کاربر امضاشده', roles: ['PRODUCTION'] };
      expect((await clients.admin.post('/api/users', { ...fields, password: users.admin.password })).status).toBe(400);
      expect((await clients.admin.post('/api/users', { ...fields, reason: 'x', password: 'wrong' })).status).toBe(401);
      const created = await clients.admin.post('/api/users', { ...fields, reason: 'استخدام', password: users.admin.password });
      expect(created.status).toBe(201);
      const id = created.data.user.id;
      // Roles and activation are access: signed
      expect((await clients.admin.patch(`/api/users/${id}`, { roles: ['IPQC'], reason: 'جابه‌جایی' })).status).toBe(401);
      expect((await clients.admin.patch(`/api/users/${id}`, { roles: ['IPQC'], reason: 'جابه‌جایی', password: users.admin.password })).status).toBe(200);
      expect((await clients.admin.patch(`/api/users/${id}`, { isActive: false, reason: 'ترک کار', password: users.admin.password })).status).toBe(200);
      // The job title is not access: a reason is enough
      expect((await clients.admin.patch(`/api/users/${id}`, { jobTitle: 'اپراتور', reason: 'اصلاح' })).status).toBe(200);
      expect((await clients.admin.post(`/api/users/${id}/reset-password`, {})).status).toBe(400);
      const { rows } = await h.db.query<{ meaning: string }>(`SELECT meaning FROM signatures WHERE entity_type = 'USER' AND entity_id = $1 ORDER BY signed_at`, [id]);
      expect(rows.map((r) => r.meaning)).toEqual(['ایجاد حساب signed.user', 'تغییر دسترسی حساب signed.user', 'تغییر دسترسی حساب signed.user']);
      const reasons = await h.db.query<{ action: string; reason: string }>(`SELECT action, reason FROM audit_log WHERE entity_id = $1 AND action LIKE 'USER_%' ORDER BY id`, [id]);
      expect(reasons.rows[0]).toEqual({ action: 'USER_CREATED', reason: 'استخدام' });
      // The list shows when each account last signed in
      const listed = (await clients.admin.get('/api/users')).data.users;
      expect(listed.find((u: any) => u.username === 'it.admin').lastLoginIso).toEqual(expect.any(String));
      expect(listed.find((u: any) => u.username === 'signed.user').lastLoginIso).toBeNull();
    });

    it('stops administrators from removing their own admin role', async () => {
      const res = await clients.admin.patch(`/api/users/${users.admin.id}`, { roles: ['QA_OFFICER'], reason: 'test' });
      expect(res.status).toBe(400);
    });
  });

  describe('MBR workflow with electronic signatures', () => {
    let draftId = '';
    let productId = '';

    it('creates a draft version and saves edits with optimistic locking', async () => {
      const mbr = await codeine(clients.officer);
      productId = mbr.productId;
      const created = await clients.officer.post(`/api/products/${productId}/versions`, {
        changeRequestId: await clients.officer.approvedRequest('CHANGE', productId),
      });
      expect(created.status).toBe(201);
      draftId = created.data.mbr.id;
      const bomItems = created.data.mbr.bomItems.map((b: any, i: number) =>
        i === 0 ? { ...b, standardAmount: '610' } : b
      );
      const saved = await clients.officer.put(`/api/mbrs/${draftId}`, {
        rowVersion: created.data.mbr.rowVersion,
        changes: { bomItems, status: 'EFFECTIVE' },
      });
      expect(saved.status).toBe(200);
      expect(saved.data.mbr.status).toBe('DRAFT');
      expect(saved.data.mbr.bomItems[0].standardAmount).toBe('610');

      const stale = await clients.officer.put(`/api/mbrs/${draftId}`, {
        rowVersion: created.data.mbr.rowVersion,
        changes: { nameEn: 'stale edit' },
      });
      expect(stale.status).toBe(409);

      const audit = await clients.manager1.get(`/api/audit?entityType=MBR&entityId=${draftId}`);
      const update = audit.data.entries.find((e: any) => e.action === 'MBR_DRAFT_UPDATED');
      expect(update.details.changes).toContainEqual(
        expect.objectContaining({ path: expect.stringContaining('standardAmount'), after: '610' })
      );

      // Numbers in the Persian name are saved one way: Latin digits, a space before «%»
      const renamed = await clients.officer.put(`/api/mbrs/${draftId}`, {
        rowVersion: saved.data.mbr.rowVersion,
        changes: { nameFa: 'کدئین سنتز ۹۹٫۵٪' },
      });
      expect(renamed.data.mbr.nameFa).toBe('کدئین سنتز 99.5 %');
      const restored = await clients.officer.put(`/api/mbrs/${draftId}`, {
        rowVersion: renamed.data.mbr.rowVersion,
        changes: { nameFa: mbr.nameFa },
      });
      expect(restored.data.mbr.nameFa).toBe(mbr.nameFa);
    });

    it('requires the reviewed row version before applying a signature', async () => {
      const path = `/api/mbrs/${draftId}`;
      const before = (await clients.officer.get(path)).data.mbr;
      const response = await clients.officer.post(`${path}/submit`, { password: users.officer.password });
      expect(response.status).toBe(400);
      const stale = await clients.officer.post(`${path}/submit`, {
        password: users.officer.password,
        rowVersion: before.rowVersion - 1,
      });
      expect(stale.status).toBe(409);
      expect((await clients.officer.get(path)).data.mbr).toMatchObject({ status: 'DRAFT', rowVersion: before.rowVersion });
    });

    it('requires the signer password to submit, and records failed attempts', async () => {
      // Approvers do not prepare drafts
      expect((await clients.manager1.reviewMbr(draftId, 'submit', users.manager1.password)).status).toBe(403);
      const wrong = await clients.officer.reviewMbr(draftId, 'submit', 'nope');
      expect(wrong.status).toBe(401);
      expect(wrong.data.code).toBe('INVALID_SIGNATURE');
      const ok = await clients.officer.reviewMbr(draftId, 'submit', users.officer.password);
      expect(ok.status).toBe(200);
      expect(ok.data.mbr.status).toBe('IN_REVIEW');
      const { rows } = await h.db.query(
        `SELECT action FROM audit_log WHERE entity_id = $1 AND action LIKE 'E_SIGNATURE%' ORDER BY id`,
        [draftId]
      );
      expect(rows.map((r) => r.action)).toEqual(['E_SIGNATURE_FAILED', 'E_SIGNATURE']);
      const { data } = await clients.officer.get(`/api/signatures?entityType=MBR&entityId=${draftId}`);
      expect(data.signatures[0].contentHash).toBe(sha256(canonicalJson(ok.data.mbr)));
    });

    it('enforces segregation of duties and role for approval', async () => {
      const officer = await clients.officer.reviewMbr(draftId, 'approve', users.officer.password);
      expect(officer.status).toBe(403);
    });

    it('approval supersedes the previous effective version and is signed', async () => {
      const res = await clients.manager2.reviewMbr(draftId, 'approve', users.manager2.password);
      expect(res.status).toBe(200);
      const { data } = await clients.officer.get('/api/catalog');
      const versions = data.mbrs.filter((m: any) => m.productId === productId);
      expect(versions.map((m: any) => [m.version, m.status])).toEqual([
        [1, 'SUPERSEDED'],
        [2, 'EFFECTIVE'],
      ]);
      const sigs = await clients.officer.get(`/api/signatures?entityType=MBR&entityId=${draftId}`);
      expect(sigs.data.signatures.map((s: any) => s.fullName)).toEqual(['کاربر qa.officer', 'کاربر qa.manager2']);
    });

    it('rejects administrator self approval without changing status or adding an approval signature', async () => {
      const thb = (await clients.admin.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'THB-01' && m.status === 'EFFECTIVE');
      const draft = (
        await clients.admin.post(`/api/products/${thb.productId}/versions`, {
          changeRequestId: await clients.admin.approvedRequest('CHANGE', thb.productId),
        })
      ).data.mbr;
      expect((await clients.admin.reviewMbr(draft.id, 'submit', users.admin.password)).status).toBe(200);
      const approved = await clients.admin.reviewMbr(draft.id, 'approve', users.admin.password);
      expect(approved.status).toBe(422);
      expect((await clients.admin.get(`/api/mbrs/${draft.id}`)).data.mbr.status).toBe('IN_REVIEW');
      expect((await clients.admin.get(`/api/signatures?entityType=MBR&entityId=${draft.id}`)).data.signatures).toHaveLength(1);
      expect((await h.db.query(`SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'MBR_APPROVED'`, [draft.id])).rows).toHaveLength(0);
      const independent = await clients.manager2.reviewMbr(draft.id, 'approve', users.manager2.password);
      expect(independent.status).toBe(200);
      expect(independent.data.mbrs.find((m: any) => m.id === draft.id).status).toBe('EFFECTIVE');
    });

    it('rejects multi-role self approval and a version with no verifiable submitter', async () => {
      const thb = (await clients.admin.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'THB-01' && m.status === 'EFFECTIVE');
      const draft = (await clients.multi.post(`/api/products/${thb.productId}/versions`, {
        changeRequestId: await clients.multi.approvedRequest('CHANGE', thb.productId),
      })).data.mbr;
      expect((await clients.multi.reviewMbr(draft.id, 'submit', users.multi.password)).status).toBe(200);
      expect((await clients.multi.reviewMbr(draft.id, 'approve', users.multi.password)).status).toBe(422);
      expect((await clients.manager2.reviewMbr(draft.id, 'approve', users.manager2.password)).status).toBe(200);

      const next = (await clients.multi.post(`/api/products/${thb.productId}/versions`, {
        changeRequestId: await clients.multi.approvedRequest('CHANGE', thb.productId),
      })).data.mbr;
      expect((await clients.multi.reviewMbr(next.id, 'submit', users.multi.password)).status).toBe(200);
      await h.db.query('UPDATE mbrs SET submitted_by = NULL WHERE id = $1', [next.id]);
      expect((await clients.manager2.reviewMbr(next.id, 'approve', users.manager2.password)).status).toBe(422);
      expect((await clients.manager2.get(`/api/mbrs/${next.id}`)).data.mbr.status).toBe('IN_REVIEW');
      expect((await clients.manager2.get(`/api/signatures?entityType=MBR&entityId=${next.id}`)).data.signatures).toHaveLength(1);
    });
  });

  describe('batches', () => {
    let batchId = '';

    it('issues a batch from the effective version and rejects duplicates', async () => {
      const mbr = await codeine(clients.officer);
      const header = {
        batchNo: 'COT5030799',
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
      const issued = await clients.officer.post(`/api/mbrs/${mbr.id}/batches`, { header });
      expect(issued.status).toBe(201);
      expect(issued.data.batch.mbrVersion).toBe(2);
      expect(issued.data.batch.bomItems[0].standardAmount).toBe('610');
      batchId = issued.data.batch.id;
      const dup = await clients.officer.post(`/api/mbrs/${mbr.id}/batches`, { header: { ...header, batchNo: 'cot5030799' } });
      expect(dup.status).toBe(422);
      // 900–999 is the blended batches' sequence
      const blendNo = await clients.officer.post(`/api/mbrs/${mbr.id}/batches`, { header: { ...header, batchNo: 'COT5030905' } });
      expect(blendNo.status).toBe(422);
      expect(blendNo.data.error).toContain('مخلوطی');
    });

    it('lists MBR versions as summaries and sends a version in full when it is opened', async () => {
      const catalog = (await clients.production.get('/api/catalog')).data;
      expect(catalog.mbrs.length).toBeGreaterThan(0);
      expect(catalog.mbrs.every((m: any) => m.summary === true && m.rowVersion >= 1 && m.manufacturingSteps === undefined && m.bomItems === undefined)).toBe(true);
      const listed = catalog.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
      // What the lists need stays: names, line, status, forms and the yield reference
      expect(listed).toMatchObject({ productId: expect.any(String), nameFa: expect.any(String), unitId: expect.any(String) });

      const full = await clients.production.get(`/api/mbrs/${listed.id}`);
      expect(full.status).toBe(200);
      expect(full.data.mbr.summary).toBeUndefined();
      expect(full.data.mbr.manufacturingSteps.length).toBeGreaterThan(0);
      expect(full.data.mbr.rowVersion).toBe(listed.rowVersion);

      expect((await clients.production.get('/api/mbrs/no-such-mbr')).status).toBe(404);
      expect((await new TestClient(h.baseUrl).get(`/api/mbrs/${listed.id}`)).status).toBe(401);
    });

    it('lists batches as summaries and sends a batch in full when it is opened', async () => {
      const catalog = (await clients.production.get('/api/catalog')).data;
      const listed = catalog.batches.find((b: any) => b.id === batchId);
      expect(listed).toMatchObject({ batchNo: 'COT5030799', summary: true, mbrVersion: 2 });
      expect(listed.manufacturingSteps).toBeUndefined();
      expect(listed.bomItems).toBeUndefined();
      expect(catalog.batches.every((b: any) => b.summary === true && b.rowVersion >= 1)).toBe(true);

      const full = await clients.production.get(`/api/batches/${batchId}`);
      expect(full.status).toBe(200);
      expect(full.data.batch.summary).toBeUndefined();
      expect(full.data.batch.bomItems[0].standardAmount).toBe('610');
      expect(full.data.batch.manufacturingSteps.length).toBeGreaterThan(0);
      expect(full.data.batch.rowVersion).toBe(listed.rowVersion);

      expect((await clients.production.get('/api/batches/no-such-batch')).status).toBe(404);
      expect((await new TestClient(h.baseUrl).get(`/api/batches/${batchId}`)).status).toBe(401);
    });

    it('lists each batch exactly as its record without the form content, newest first, and follows an edit', async () => {
      const summaryOf = (batch: any) => {
        const out = { ...batch, summary: true };
        for (const f of BATCH_CONTENT_FIELDS) delete out[f];
        return out;
      };
      const listed = (await clients.production.get('/api/catalog')).data.batches;
      const { rows } = await h.db.query<{ id: string }>('SELECT id FROM batches ORDER BY created_at DESC, id');
      expect(listed.map((b: any) => b.id)).toEqual(rows.map((r) => r.id));
      for (const b of listed) {
        const full = (await clients.production.get(`/api/batches/${b.id}`)).data.batch;
        expect(b).toEqual(summaryOf(full));
      }
      const edited = await clients.officer.track(batchId, { expiryDateFa: '1408/01/01' });
      expect(edited.status).toBe(200);
      const stale = await clients.officer.patch(`/api/batches/${batchId}/tracking`, {
        rowVersion: listed.find((b: any) => b.id === batchId).rowVersion,
        patch: { expiryDateFa: '1409/01/01' },
      });
      expect(stale.status).toBe(409);
      expect(stale.data.code).toBe('CONFLICT');
      const after = (await clients.production.get('/api/catalog')).data.batches.find((b: any) => b.id === batchId);
      expect(after).toEqual(summaryOf(edited.data.batch));
      // The stored summary column leaves out the same fields as the code
      const cols = await h.db.query<{ expr: string }>(
        `SELECT generation_expression AS expr FROM information_schema.columns WHERE table_name = 'batches' AND column_name = 'summary'`
      );
      for (const f of BATCH_CONTENT_FIELDS) expect(cols.rows[0]?.expr).toContain(f);
    });

    it('requires a reason to correct the batch header and never touches the recipe', async () => {
      const { data } = await clients.officer.get('/api/catalog');
      const batch = data.batches.find((b: any) => b.id === batchId);
      const noReason = await clients.officer.patch(`/api/batches/${batchId}/header`, {
        rowVersion: batch.rowVersion,
        patch: { batchSize: '345 kg' },
      });
      expect(noReason.status).toBe(422);
      const ok = await clients.officer.patch(`/api/batches/${batchId}/header`, {
        rowVersion: batch.rowVersion,
        patch: { batchSize: '345 kg', bomItems: [] },
        reason: 'اصلاح سایز بچ طبق درخواست تولید',
      });
      expect(ok.status).toBe(200);
      expect(ok.data.batch.batchSize).toBe('345 kg');
      expect(ok.data.batch.bomItems.length).toBeGreaterThan(0);
    });

    it('tracks return and deviation (reprocess batches: reprocess.test.ts)', async () => {
      const returned = await clients.officer.track(batchId, { returnDateFa: '۱۴۰۵/۰۸/۲۰', hasDeviation: true, deviationDescription: 'DEV-1405-044' });
      expect(returned.data.batch.status).toBe('COMPLETED_RETURNED');
    });

    it('prints batches only as controlled copies; MBR specimens are logged', async () => {
      // The uncontrolled batch PDF route no longer exists (see issuance.test.ts)
      expect((await clients.officer.post(`/api/batches/${batchId}/pdf`)).status).toBe(404);
      const mbr = await codeine(clients.officer);
      const res = await clients.officer.post(`/api/mbrs/${mbr.id}/pdf`);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-bpr-total-pages')).toBe('3');
      expect(h.pdfCalls).toContain(`SPECIMEN:${mbr.id}`);
      expect((await clients.production.post(`/api/mbrs/${mbr.id}/pdf`)).status).toBe(403);
      const audit = await clients.manager1.get(`/api/audit?entityType=MBR&entityId=${mbr.id}`);
      expect(audit.data.entries.some((e: any) => e.action === 'MBR_SPECIMEN_PDF_GENERATED')).toBe(true);
    });
  });

  describe('audit trail search', () => {
    it('finds entries by record number, user, action and time range', async () => {
      const mbr = await codeine(clients.officer);
      const byCode = await clients.manager1.get(`/api/audit?record=${encodeURIComponent(mbr.code.toLowerCase())}`);
      expect(byCode.status).toBe(200);
      expect(byCode.data.entries.length).toBeGreaterThan(0);
      expect(byCode.data.entries.every((e: any) => e.details?.code === mbr.code || e.entityId === mbr.id)).toBe(true);

      const byId = await clients.manager1.get(`/api/audit?record=x&recordIds=${mbr.id}`);
      expect(byId.data.entries.length).toBeGreaterThan(0);
      expect(byId.data.entries.every((e: any) => e.entityId === mbr.id)).toBe(true);

      const logins = await clients.manager1.get('/api/audit?action=LOGIN&user=MANAGER1');
      expect(logins.data.entries.length).toBeGreaterThan(0);
      expect(logins.data.entries.every((e: any) => e.action === 'LOGIN' && e.username === 'qa.manager1')).toBe(true);

      // A pattern character is taken literally
      expect((await clients.manager1.get('/api/audit?user=%25')).data.entries).toEqual([]);

      const future = new Date(Date.now() + 86_400_000).toISOString();
      expect((await clients.manager1.get(`/api/audit?from=${future}`)).data.entries).toEqual([]);
      const past = await clients.manager1.get(`/api/audit?to=${future}&from=2000-01-01T00:00:00Z&limit=5`);
      expect(past.data.entries).toHaveLength(5);
      // An unreadable time is ignored rather than failing the search
      expect((await clients.manager1.get('/api/audit?from=not-a-date&limit=1')).data.entries).toHaveLength(1);
    });

    it('gives the number of entries a search selects and any page of them', async () => {
      const all = await clients.manager1.get('/api/audit?limit=500&count=1');
      const total = all.data.total;
      expect(total).toBe(all.data.entries.length);
      expect(total).toBeGreaterThan(6);
      // Page 2 of pages of 3: the 4th to 6th entries, newest first and oldest first
      const page2 = await clients.manager1.get('/api/audit?limit=3&offset=3&count=1');
      expect(page2.data.total).toBe(total);
      expect(page2.data.entries.map((e: any) => e.id)).toEqual(all.data.entries.slice(3, 6).map((e: any) => e.id));
      const oldest2 = await clients.manager1.get('/api/audit?limit=3&offset=3&order=asc');
      expect(oldest2.data.entries.map((e: any) => e.id)).toEqual([...all.data.entries].reverse().slice(3, 6).map((e: any) => e.id));
      // The count follows the filters; without ?count=1 there is none
      const logins = await clients.manager1.get('/api/audit?action=LOGIN&count=1&limit=500');
      expect(logins.data.total).toBe(logins.data.entries.length);
      expect((await clients.manager1.get('/api/audit?limit=1')).data.total).toBeUndefined();
    });

    it('reads the trail oldest first, page after page, as well as newest first', async () => {
      const ids = (res: any) => res.data.entries.map((e: any) => BigInt(e.id));
      const newest = ids(await clients.manager1.get('/api/audit?limit=4'));
      expect(newest).toEqual([...newest].sort((a, b) => (a > b ? -1 : 1)));
      const first = ids(await clients.manager1.get('/api/audit?order=asc&limit=3'));
      expect(first).toEqual([...first].sort((a, b) => (a < b ? -1 : 1)));
      const next = ids(await clients.manager1.get(`/api/audit?order=asc&limit=3&afterId=${first[first.length - 1]}`));
      expect(next.length).toBeGreaterThan(0);
      expect(next[0] > first[first.length - 1]).toBe(true);
      expect(next).toEqual([...next].sort((a, b) => (a < b ? -1 : 1)));
    });
  });

  describe('audit trail integrity', () => {
    it('is append-only at the database level', async () => {
      await expect(h.db.query(`UPDATE audit_log SET reason = 'x'`)).rejects.toThrow(/append-only/);
      await expect(h.db.query(`DELETE FROM audit_log`)).rejects.toThrow(/append-only/);
    });

    it('detects tampering that bypasses the triggers', async () => {
      expect((await clients.manager1.get('/api/audit/verify')).data.ok).toBe(true);
      const client = await h.db.connect();
      try {
        await client.query('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update');
        await client.query(`UPDATE audit_log SET reason = 'forged' WHERE action = 'MBR_APPROVED'`);
        await client.query('ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_update');
      } finally {
        client.release();
      }
      const result = await verifyAuditChain(h.db);
      expect(result.ok).toBe(false);
      expect(result.brokenAtId).toBeDefined();
    });
  });
});
