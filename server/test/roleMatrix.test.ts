import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '../repositories/audit';
import { DEFAULT_ROLE_PERMISSIONS, withLocks } from '../../src/domain/permissions';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('role matrix', () => {
  let h: Harness;
  let admin: TestClient;
  let officer: TestClient;
  let manager: TestClient;
  let adminId = '';
  let adminPassword = '';
  let managerPassword = '';
  const defaults = withLocks(DEFAULT_ROLE_PERMISSIONS);
  const withoutDashboard = { ...defaults, QA_OFFICER: defaults.QA_OFFICER.filter((p) => p !== 'dashboard.view') };

  beforeAll(async () => {
    h = await startHarness();
    const a = await h.createUser('matrix.admin', ['ADMIN']);
    const o = await h.createUser('matrix.officer', ['QA_OFFICER']);
    const m = await h.createUser('matrix.manager', ['QA_MANAGER']);
    adminId = a.id;
    adminPassword = a.password;
    managerPassword = m.password;
    manager = new TestClient(h.baseUrl);
    await manager.login('matrix.manager', m.password);
    admin = new TestClient(h.baseUrl);
    officer = new TestClient(h.baseUrl);
    await admin.login('matrix.admin', a.password);
    await officer.login('matrix.officer', o.password);
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('starts from the defaults and sends each user what they may do', async () => {
    const res = await admin.get('/api/settings/role-permissions');
    expect(res.status).toBe(200);
    expect(res.data.matrix).toEqual(defaults);
    expect(res.data.defaults).toEqual(defaults);
    const me = await officer.get('/api/auth/me');
    expect(me.data.user.permissions).toContain('dashboard.view');
    expect(me.data.user.permissions).not.toContain('users.manage');
  });

  it('is managed by the administrator only', async () => {
    expect((await officer.get('/api/settings/role-permissions')).status).toBe(403);
    expect((await officer.put('/api/settings/role-permissions', { matrix: withoutDashboard, reason: 'x', password: 'x' })).status).toBe(403);
  });

  it('needs a reason and the signer password, and rejects broken rules', async () => {
    expect((await admin.put('/api/settings/role-permissions', { matrix: withoutDashboard, reason: ' ', password: adminPassword })).status).toBe(400);
    expect((await admin.put('/api/settings/role-permissions', { matrix: withoutDashboard, reason: 'بازبینی', password: 'wrong-password' })).status).toBe(401);
    const draftsAndApproves = { ...defaults, QA_OFFICER: [...defaults.QA_OFFICER, 'mbr.approve'] };
    const conflict = await admin.put('/api/settings/role-permissions', { matrix: draftsAndApproves, reason: 'بازبینی', password: adminPassword });
    expect(conflict.status).toBe(422);
    expect(conflict.data.error).toMatch(/تفکیک وظایف/);
    expect((await admin.put('/api/settings/role-permissions', { matrix: defaults, reason: 'بازبینی', password: adminPassword })).status).toBe(422);
    expect((await admin.get('/api/settings/role-permissions')).data.matrix).toEqual(defaults);
  });

  it('applies a signed change at once, and records it in the audit trail', async () => {
    expect((await officer.get('/api/audit')).status).toBe(403);
    const saved = await admin.put('/api/settings/role-permissions', { matrix: withoutDashboard, reason: 'بازبینی دسترسی‌ها', password: adminPassword });
    expect(saved.status).toBe(200);
    expect(saved.data.matrix.QA_OFFICER).not.toContain('dashboard.view');

    expect((await officer.get('/api/audit')).status).toBe(403);
    expect((await officer.get('/api/auth/me')).data.user.permissions).not.toContain('dashboard.view');

    const { rows } = await h.db.query(
      `SELECT action, reason, details FROM audit_log WHERE entity_type = 'SYSTEM' AND entity_id = 'role_permissions' ORDER BY id`
    );
    const change = rows.find((r) => r.action === 'ROLE_PERMISSIONS_CHANGED');
    expect(change.reason).toBe('بازبینی دسترسی‌ها');
    expect(change.details.changes).toEqual([{ role: 'QA_OFFICER', granted: [], revoked: ['dashboard.view'] }]);
    expect(rows.map((r) => r.action)).toContain('E_SIGNATURE');
    expect(rows.map((r) => r.action)).toContain('E_SIGNATURE_FAILED');
    const sig = await h.db.query(`SELECT meaning FROM signatures WHERE entity_id = 'role_permissions'`);
    expect(sig.rows.map((r) => r.meaning)).toEqual(['تغییر ماتریس دسترسی']);

    const restored = await admin.put('/api/settings/role-permissions', { matrix: defaults, reason: 'بازگردانی', password: adminPassword });
    expect(restored.status).toBe(200);
    expect((await officer.get('/api/audit')).status).toBe(403);
    expect((await verifyAuditChain(h.db)).ok).toBe(true);
  });

  it('lets another role manage users, but keeps the administrator role and the matrix with the administrator', async () => {
    const managersToo = { ...defaults, QA_MANAGER: [...defaults.QA_MANAGER, 'users.manage'] };
    expect((await admin.put('/api/settings/role-permissions', { matrix: managersToo, reason: 'واگذاری مدیریت کاربران', password: adminPassword })).status).toBe(200);

    expect((await manager.get('/api/users')).status).toBe(200);
    const created = await manager.post('/api/users', { username: 'new.operator', fullName: 'اپراتور جدید', roles: ['PRODUCTION'], reason: 'استخدام', password: managerPassword });
    expect(created.status).toBe(201);
    expect(created.data.temporaryPassword).toBeTruthy();
    expect((await manager.post('/api/users', { username: 'new.admin', fullName: 'مدیر جدید', roles: ['ADMIN'] })).status).toBe(403);
    expect((await manager.patch(`/api/users/${created.data.user.id}`, { roles: ['PRODUCTION', 'ADMIN'], reason: 'x' })).status).toBe(403);
    expect((await manager.patch(`/api/users/${adminId}`, { isActive: false, reason: 'x' })).status).toBe(403);
    expect((await manager.post(`/api/users/${adminId}/reset-password`, { reason: 'x' })).status).toBe(403);
    expect((await manager.get('/api/settings/role-permissions')).status).toBe(200);
    expect((await manager.put('/api/settings/role-permissions', { matrix: defaults, reason: 'x', password: 'x' })).status).toBe(403);

    expect((await admin.put('/api/settings/role-permissions', { matrix: defaults, reason: 'بازگردانی', password: adminPassword })).status).toBe(200);
    expect((await manager.get('/api/users')).status).toBe(403);
  });
});
