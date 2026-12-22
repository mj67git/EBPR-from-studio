import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Batch range issuance', () => {
  let harness: Harness;
  let officer: TestClient;
  let production: TestClient;
  let path: string;
  const batchNo = (sequence: number) => `COT5090${sequence}`;
  const request = (first: number, last: number) => ({
    firstBatchNo: batchNo(first),
    lastBatchNo: batchNo(last),
    previousBatches: Array.from({ length: last - first + 1 }, (_, index) => index ? batchNo(first + index - 1) : ''),
    header: {
      batchSize: '340 kg', batchSizeNumeric: 340, issueDateFa: '۱۴۰۵/۰۹/۰۸', issueDateEn: '', shamsiYear: '',
      previousProductNameAndBatch: '', requesterName: 'درخواست‌کننده', requesterRole: '', approverName: '', approverRole: '', requestRemarks: '',
    },
  });

  beforeAll(async () => {
    harness = await startHarness();
    officer = new TestClient(harness.baseUrl);
    production = new TestClient(harness.baseUrl);
    await officer.login('qa.range', (await harness.createUser('qa.range', ['QA_OFFICER'])).password);
    await production.login('prod.range', (await harness.createUser('prod.range', ['PRODUCTION'])).password);
    const { data } = await officer.get('/api/catalog');
    const mbr = data.mbrs.find((record: { code: string; status: string }) => record.code === 'COT-01' && record.status === 'EFFECTIVE');
    path = `/api/mbrs/${mbr.id}/batches/range`;
  }, 60_000);

  afterAll(async () => { await harness?.close(); });

  it('creates ten independent records with reviewed headers and one audit entry per record', async () => {
    const input = request(700, 709);
    input.firstBatchNo = 'cot۵۰۹۰۷۰۰';
    input.previousBatches[0] = 'محصول قبلی - PRE01';
    const result = await officer.post(path, input);
    expect(result.status).toBe(201);
    expect(result.data.batches).toMatchObject(input.previousBatches.map((previousProductNameAndBatch, index) => ({
      batchNo: batchNo(700 + index), previousProductNameAndBatch, issueDateFa: '۱۴۰۵/۰۹/۰۸', issueDateEn: '29/11/2026',
      shamsiYear: '1405', status: 'IN_PROGRESS', batchSizeNumeric: 340, requesterName: 'درخواست‌کننده',
    })));
    const ids = result.data.batches.map((batch: { id: string }) => batch.id);
    expect(new Set(ids).size).toBe(10);
    const { rows } = await harness.db.query(
      `SELECT details->>'batchNo' AS number FROM audit_log WHERE action = 'BATCH_ISSUED' AND entity_id = ANY($1::text[]) ORDER BY id`, [ids]
    );
    expect(rows.map((row) => row.number)).toEqual(Array.from({ length: 10 }, (_, index) => batchNo(700 + index)));

    const conflict = await officer.post(path, request(699, 701));
    expect(conflict.status).toBe(409);
    expect(conflict.data.error).toContain(batchNo(700));
    const missing = await harness.db.query('SELECT id FROM batches WHERE batch_no = $1', [batchNo(699)]);
    expect(missing.rowCount).toBe(0);
  });

  it('replays concurrent copies of one request and rejects a changed payload under that key', async () => {
    const input = { ...request(760, 762), requestId: crypto.randomUUID() };
    const [first, replay] = await Promise.all([officer.post(path, input), officer.post(path, input)]);
    expect([first.status, replay.status]).toEqual([201, 201]);
    expect(first.data.batches).toEqual(replay.data.batches);
    const ids = first.data.batches.map((batch: { id: string }) => batch.id);
    const audit = await harness.db.query("SELECT id FROM audit_log WHERE action='BATCH_ISSUED' AND entity_id=ANY($1::text[])", [ids]);
    expect(audit.rowCount).toBe(3);
    expect((await officer.post(path, { ...input, header: { ...input.header, requestRemarks: 'تغییر' } })).status).toBe(409);
    expect((await officer.post(path, { ...input, requestId: crypto.randomUUID() })).status).toBe(409);
    expect((await production.post(path, input)).status).toBe(403);
    expect((await officer.post(path, { ...input, requestId: 'invalid' })).status).toBe(400);
  });

  it('rejects invalid ranges, invalid headers and unauthorized users', async () => {
    const input = request(720, 722);
    expect((await production.post(path, input)).status).toBe(403);
    const invalid = [
      { ...input, firstBatchNo: input.lastBatchNo, lastBatchNo: input.firstBatchNo },
      { ...input, lastBatchNo: 'COT5100722' },
      { ...input, lastBatchNo: batchNo(900) },
      { ...input, lastBatchNo: batchNo(770) },
      { ...input, previousBatches: [] },
      { ...input, header: { ...input.header, batchSizeNumeric: 0 } },
    ];
    for (const payload of invalid) expect((await officer.post(path, payload)).status).toBe(422);
    const { rowCount } = await harness.db.query('SELECT id FROM batches WHERE batch_no = $1', [input.firstBatchNo]);
    expect(rowCount).toBe(0);
  });

  it('commits just one full range when two requests overlap', async () => {
    const results = await Promise.all([officer.post(path, request(750, 752)), officer.post(path, request(752, 754))]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const winner = results.find((result) => result.status === 201)!;
    const { rows } = await harness.db.query(
      'SELECT batch_no FROM batches WHERE batch_no BETWEEN $1 AND $2 ORDER BY batch_no', [batchNo(750), batchNo(754)]
    );
    expect(rows.map((row) => row.batch_no)).toEqual(winner.data.batches.map((batch: { batchNo: string }) => batch.batchNo));
    expect(rows).toHaveLength(3);
  });
});
