import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Structured recipe via the API (PostgreSQL)', () => {
  let h: Harness;
  let officer: TestClient;
  let password = '';

  beforeAll(async () => {
    h = await startHarness();
    password = (await h.createUser('officer', ['QA_OFFICER'])).password;
    officer = new TestClient(h.baseUrl);
    await officer.login('officer', password);
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  const effective = async (code: string) =>
    (await officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === code && m.status === 'EFFECTIVE');

  it('issues a batch with amounts computed for its batch size', async () => {
    const mbr = await effective('COT-01');
    const res = await officer.post(`/api/mbrs/${mbr.id}/batches`, {
      header: {
        batchNo: 'COT5038800',
        batchSize: 'ignored',
        batchSizeNumeric: 680,
        issueDateFa: '۱۴۰۵/۰۸/۰۴',
        issueDateEn: '26/10/2026',
        shamsiYear: '1405',
        previousProductNameAndBatch: '',
        requesterName: '',
        requesterRole: '',
        approverName: '',
        approverRole: '',
        requestRemarks: '',
      },
    });
    expect(res.status).toBe(201);
    expect(res.data.batch.batchSize).toBe('680 kg');
    expect(res.data.batch.scaleFactor).toBe(2);
    expect(res.data.batch.bomItems[0].standardAmount).toBe('۱۲۰۰');
  });

  it('saves the form selection of a draft and refuses to submit an incomplete recipe', async () => {
    const mbr = await effective('NLX-05');
    const draft = (await officer.post(`/api/products/${mbr.productId}/versions`, { changeRequestId: await officer.approvedRequest('CHANGE', mbr.productId) })).data.mbr;
    const bomItems = draft.bomItems.map((b: any, i: number) => (i === 0 ? { ...b, quantity: undefined } : b));
    const saved = await officer.put(`/api/mbrs/${draft.id}`, {
      rowVersion: draft.rowVersion,
      changes: { forms: ['BOM', 'STEPS', 'EFFICIENCY'], bomItems },
    });
    expect(saved.data.mbr.forms).toEqual(['BOM', 'STEPS', 'EFFICIENCY']);
    const submit = await officer.reviewMbr(draft.id, 'submit', password);
    expect(submit.status).toBe(422);
    expect(submit.data.error).toContain('ردیف ۱ BOM');
  });
});
