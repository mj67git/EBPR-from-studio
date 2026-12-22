import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, TEST_DATABASE_URL, TestClient, type Harness } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('personal saved views', () => {
  let h: Harness;
  let owner: TestClient;
  let peer: TestClient;
  const path = '/api/saved-views/monitor';
  const view = { name: 'پیگیری', params: { stage: 'AWAITING_ARCHIVE', sort: '-days' }, search: 'COT' };
  beforeAll(async () => {
    h = await startHarness();
    [owner, peer] = await Promise.all(['viewer1','viewer2'].map(async username => {
      const client = new TestClient(h.baseUrl);
      await client.login(username, (await h.createUser(username, ['ADMIN'])).password);
      return client;
    }));
  }, 60000);
  afterAll(async () => { await h?.close(); });
  it('isolates views by account and screen throughout their lifecycle', async () => {
    const created = await owner.post(path, view);
    expect(created.status).toBe(201);
    const resource = path + '/' + created.data.id;
    expect((await peer.get(path)).data).toEqual([]);
    expect((await peer.patch(resource, {name:'تغییر'})).status).toBe(404);
    expect((await peer.request('DELETE', resource)).status).toBe(404);
    expect((await owner.get('/api/saved-views/ledger')).data).toEqual([]);
    expect((await owner.post(path, view)).status).toBe(409);
    expect((await owner.patch(resource, {name:'جدید'})).data).toMatchObject({...view, name:'جدید'});
    expect((await owner.request('DELETE', resource)).status).toBe(200);
    expect((await owner.get(path)).data).toEqual([]);
  });
});
