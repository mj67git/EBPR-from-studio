import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recentAuditChainCheck } from '../repositories/audit';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Audit trail summary of the management dashboard (PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['manager', ['QA_MANAGER']],
      ['deputy', ['QUALITY_DEPUTY']],
      ['expert', ['REGULATORY_EXPERT']],
      ['production', ['PRODUCTION']],
    ] as const) {
      const { password } = await h.createUser(name, [...roles]);
      clients[name] = new TestClient(h.baseUrl);
      await clients[name].login(name, password);
    }
    // A failed login is counted on its own
    await new TestClient(h.baseUrl).post('/api/auth/login', { username: 'manager', password: 'wrong-1' });
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  const range = 'from=2020-01-01T00:00:00Z&to=2099-01-01T00:00:00Z';

  it('gives the dashboard counts and the chain check, without the entries, to audit readers', async () => {
    expect((await clients.expert.get('/api/reports/audit-summary')).status).toBe(403);
    for (const who of ['manager', 'deputy']) {
      const res = await clients[who].get(`/api/reports/audit-summary?${range}`);
      expect(res.status).toBe(200);
      expect(res.data.chain).toMatchObject({ ok: true });
      expect(res.data.total).toBeGreaterThanOrEqual(4);
      expect(res.data.days.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(res.data.total);
      expect(res.data.users).toBeGreaterThanOrEqual(3);
      expect(res.data.failedLogins).toBe(1);
      expect(res.data.signatures).toBe(0);
      expect(Date.parse(res.data.lastAt)).not.toBeNaN();
      expect(res.data).not.toHaveProperty('entries');
    }
  });

  it('refuses users without the dashboard or the audit trail, and a broken range', async () => {
    expect((await clients.production.get(`/api/reports/audit-summary?${range}`)).status).toBe(403);
    expect((await clients.manager.get('/api/reports/audit-summary?from=nonsense')).status).toBe(400);
    expect((await clients.manager.get('/api/reports/audit-summary?from=2030-01-01T00:00:00Z&to=2020-01-01T00:00:00Z')).status).toBe(400);
  });

  it('reports the last full check of the chain with its time, and checks again in the background once it is old', async () => {
    const first = await recentAuditChainCheck(h.db, 60_000);
    expect(first).toMatchObject({ ok: true, checkedAt: expect.any(String) });
    expect(await recentAuditChainCheck(h.db, 60_000)).toBe(first);
    // Too old: answered at once with the last result, while a new full check runs
    expect(await recentAuditChainCheck(h.db, 0)).toBe(first);
    await new Promise((r) => setTimeout(r, 300));
    const next = await recentAuditChainCheck(h.db, 60_000);
    expect(next).not.toBe(first);
    expect(next.ok).toBe(true);
    const res = await clients.manager.get(`/api/reports/audit-summary?${range}`);
    expect(res.data.chain).toMatchObject({ ok: true, checkedAt: expect.any(String) });
  });

  it('leaves out a role since removed from the app (the inspector): no role shown, nothing allowed', async () => {
    const { password } = await h.createUser('old.inspector', ['INSPECTOR' as never]);
    const old = new TestClient(h.baseUrl);
    const login = await old.login('old.inspector', password);
    expect(login.data.user).toMatchObject({ roles: [], permissions: [] });
    expect((await old.get(`/api/reports/audit-summary?${range}`)).status).toBe(403);
    expect((await old.get('/api/catalog')).status).toBe(403);
  });

  it('counts the entries of a day in Tehran time', async () => {
    const res = await clients.manager.get(`/api/reports/audit-summary?${range}`);
    const now = Date.now();
    const today = Math.floor((now + 3.5 * 3_600_000) / 86_400_000);
    expect(res.data.days.map((d: { day: number }) => d.day)).toContain(today);
    // Nothing in a range before the first entry
    const empty = await clients.manager.get('/api/reports/audit-summary?from=2000-01-01T00:00:00Z&to=2001-01-01T00:00:00Z');
    expect(empty.data).toMatchObject({ total: 0, days: [], users: 0, failedLogins: 0 });
  });
});
