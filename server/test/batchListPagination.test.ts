import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHarness, TEST_DATABASE_URL, TestClient, type Harness } from './harness';
import type { BatchListResponse } from '../../src/domain/batchListApi';
import { PRODUCTION_UNITS } from '../../src/data/mockProducts';

describe.skipIf(!TEST_DATABASE_URL)('server-side batch list', () => {
  let harness: Harness;
  let admin: TestClient;
  let production: TestClient;

  beforeAll(async () => {
    harness = await startHarness();
    admin = new TestClient(harness.baseUrl);
    production = new TestClient(harness.baseUrl);
    await admin.login('list.admin', (await harness.createUser('list.admin', ['ADMIN'])).password);
    await production.login('list.production', (await harness.createUser('list.production', ['PRODUCTION'])).password);
  }, 60_000);

  afterAll(async () => { await harness?.close(); });

  it('returns line counts and paginates rows without sending every batch summary', async () => {
    const { data: full } = await admin.get('/api/catalog');
    const { data: light } = await admin.get('/api/catalog?batches=none');
    expect(light.batches).toEqual([]);
    expect(light.mbrs.length).toBe(full.mbrs.length);
    const { data: overview, status } = await admin.get('/api/batch-list?year=ALL');
    expect(status).toBe(200);
    const list = overview as BatchListResponse;
    expect(list.lines.reduce((sum, line) => sum + line.totalBatches, 0)).toBe(full.batches.length);
    const groups = new Map<string, Array<{ unitId: string; nameFa: string }>>();
    for (const batch of full.batches as Array<{ unitId: string; nameFa: string }>) {
      const key = `${batch.unitId}|${batch.nameFa}`;
      groups.set(key, [...(groups.get(key) ?? []), batch]);
    }
    const group = [...groups.values()].find((rows) => rows.length >= 2)!;
    const query = `year=ALL&line=${encodeURIComponent(group[0].unitId)}&product=${encodeURIComponent(group[0].nameFa)}&pageSize=1`;
    const first = (await admin.get(`/api/batch-list?${query}&page=1`)).data as BatchListResponse;
    const second = (await admin.get(`/api/batch-list?${query}&page=2`)).data as BatchListResponse;
    expect(first.total).toBe(group.length);
    expect(first.items).toHaveLength(1);
    expect(second.items).toHaveLength(1);
    expect(first.items[0].id).not.toBe(second.items[0].id);
    expect(first.items[0].summary).toBe(true);
    expect(first.items[0].rowVersion).toBeGreaterThan(0);
    expect(first.statusCounts.ALL).toBe(group.length);
    expect(first.substances.find((row) => row.name === group[0].nameFa)?.total).toBe(group.length);
    const archived = (await admin.get(`/api/batch-list?${query}&status=ARCHIVED`)).data as BatchListResponse;
    expect(archived.total).toBe(first.statusCounts.ARCHIVED);
    expect(archived.items.every((batch) => batch.status === 'ARCHIVED' || !!batch.archiveDateFa)).toBe(true);
    const sorted = (await admin.get(`/api/batch-list?${query}&sort=-batch`)).data as BatchListResponse;
    expect(sorted.total).toBe(group.length);
    const searched = (await admin.get(`/api/batch-list?year=ALL&search=${encodeURIComponent(first.items[0].batchNo)}`)).data as BatchListResponse;
    expect(searched.quickMatchCount).toBeGreaterThan(0);
    expect(searched.quickMatches.some((batch) => batch.id === first.items[0].id)).toBe(true);
  });

  it('keeps the production division scope even when another line is requested', async () => {
    const finished = PRODUCTION_UNITS.find((unit) => unit.division === 'FINISHED')!;
    const { data } = await production.get('/api/batch-list?year=ALL');
    expect(data.lines.some((line: { unitId: string }) => line.unitId === finished.id)).toBe(false);
    const { data: catalog } = await production.get('/api/catalog');
    expect(data.lines.reduce((sum: number, line: { totalBatches: number }) => sum + line.totalBatches, 0)).toBe(catalog.batches.length);
    const { data: other } = await production.get(`/api/batch-list?year=ALL&units=${finished.id}`);
    expect(other.lines).toEqual([]);
    expect(other.items).toEqual([]);
  });
});
