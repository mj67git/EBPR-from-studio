import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isoDay, jalaliOfDay } from '../../src/domain/reportSeries';
import { formatShamsiDate, getTodayJalaliParts } from '../../src/utils/shamsiDate';
import { Harness, startHarness, TEST_DATABASE_URL, TestClient } from './harness';

describe.skipIf(!TEST_DATABASE_URL)('Customer complaints (PostgreSQL)', () => {
  let h: Harness;
  const clients: Record<string, TestClient> = {};
  const passwords: Record<string, string> = {};
  const year = getTodayJalaliParts().jy;
  let batchId = '';

  const fields = (overrides: Record<string, unknown> = {}) => ({
    receivedDateFa: '۱۴۰۵/۰۸/۰۴',
    complainant: 'Customer A',
    productName: 'Product A',
    batchNo: 'OLD-001',
    complaintAreas: ['QUALITY'],
    description: 'Test description',
    customerLetterNo: 'L-120',
    customerLetterDateFa: '۱۴۰۵/۰۸/۰۲',
    ...overrides,
  });
  /** The committee's review, the complaint form and the reply recorded */
  const met = (verdict: 'ACCEPTED' | 'REJECTED') => ({
    meetingDateFa: '1405/08/05',
    committee: [{ name: 'Member 1', role: 'QA' }, { name: 'Member 2' }],
    investigation: 'Committee finding',
    internalFormNo: 'IF-12',
    internalFormDateFa: '1405/08/05',
    meetingVerdict: verdict,
    replyLetterNo: 'R-40',
    replyLetterDateFa: '1405/08/06',
  });
  const tomorrowFa = () => {
    const j = jalaliOfDay((isoDay(new Date().toISOString()) ?? 0) + 1);
    return formatShamsiDate(j.jy, j.jm, j.jd);
  };
  const register = (who: string, f: Record<string, unknown>) => clients[who].post('/api/complaints', { fields: f });
  const close = (who: string, id: string, patch: Record<string, unknown> = {}) =>
    clients[who].post(`/api/complaints/${id}/close`, { note: 'Closed after review', password: passwords[who], ...patch });

  beforeAll(async () => {
    h = await startHarness();
    for (const [name, roles] of [
      ['officer', ['QA_OFFICER']],
      ['manager', ['QA_MANAGER']],
      ['deputy', ['QUALITY_DEPUTY']],
      ['production', ['PRODUCTION']],
      ['warehouse', ['WAREHOUSE']],
    ] as const) {
      passwords[name] = (await h.createUser(name, [...roles])).password;
      clients[name] = new TestClient(h.baseUrl);
      await clients[name].login(name, passwords[name]);
    }
    const mbr = (await clients.officer.get('/api/catalog')).data.mbrs.find((m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE');
    batchId = (
      await clients.officer.post(`/api/mbrs/${mbr.id}/batches`, {
        header: {
          batchNo: 'COT5039701',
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
        },
      })
    ).data.batch.id;
  }, 60_000);

  afterAll(async () => {
    await h?.close();
  });

  it('is registered by QA only, with its fields checked, and numbered per Shamsi year', async () => {
    expect((await register('production', fields())).status).toBe(403);
    expect((await register('warehouse', fields())).status).toBe(403);
    expect((await register('officer', fields({ description: ' ' }))).status).toBe(422);
    expect((await register('officer', fields({ complaintAreas: [] }))).status).toBe(422);
    expect((await register('officer', fields({ customerLetterNo: '' }))).status).toBe(422);
    expect((await register('officer', fields({ batchId: 'nope' }))).status).toBe(404);
    // Received after the day it is registered
    const future = await register('officer', fields({ receivedDateFa: tomorrowFa() }));
    expect(future.status).toBe(422);
    expect(future.data.error).toMatch(/بعد از تاریخ ثبت/);

    const typed = await register('officer', fields());
    expect(typed.status).toBe(201);
    expect(typed.data.complaint).toMatchObject({ complaintNo: `CMP-${year}-001`, status: 'OPEN', batchNo: 'OLD-001', receivedDateFa: '1405/08/04' });

    // A batch chosen from the system gives its own number and product
    const linked = await register('deputy', fields({ batchId, batchNo: 'typed', productName: '' }));
    expect(linked.data.complaint).toMatchObject({ complaintNo: `CMP-${year}-002`, batchId, batchNo: 'COT5039701' });
    expect(linked.data.complaint.productName).toContain('COT-01');

    // Everyone who views the catalog sees the register, the warehouse included
    const listed = (await clients.warehouse.get('/api/catalog')).data.complaints;
    expect(listed.map((c: any) => c.complaintNo)).toEqual([`CMP-${year}-002`, `CMP-${year}-001`]);
  });

  it('records each edit in the audit trail and keeps the row version', async () => {
    const created = (await register('officer', fields({ batchId }))).data.complaint;
    const put = (rowVersion: number, f: Record<string, unknown>) =>
      clients.officer.put(`/api/complaints/${created.id}`, { rowVersion, fields: f });
    const updated = await put(
      created.rowVersion,
      fields({ batchId, ...met('ACCEPTED'), complaintAreas: ['PACKAGING', 'TRANSPORT'] })
    );
    expect(updated.status).toBe(200);
    expect(updated.data.complaint).toMatchObject({
      status: 'INVESTIGATING',
      rowVersion: 2,
      complaintAreas: ['PACKAGING', 'TRANSPORT'],
      committee: [{ name: 'Member 1', role: 'QA' }, { name: 'Member 2' }],
    });
    expect((await put(created.rowVersion, fields({ batchId }))).status).toBe(409);
    // An edit cannot move the receipt after the day the complaint was registered
    expect((await put(2, fields({ batchId, ...met('ACCEPTED'), receivedDateFa: tomorrowFa() }))).status).toBe(422);

    const audit = await clients.manager.get(`/api/audit?entityType=COMPLAINT&entityId=${created.id}`);
    expect(audit.data.entries.map((e: any) => e.action)).toEqual(expect.arrayContaining(['COMPLAINT_REGISTERED', 'COMPLAINT_UPDATED']));
  });

  it('is closed by the QA manager with an e-signature, not by the person who registered it', async () => {
    const created = (await register('manager', fields())).data.complaint;
    // Not reviewed yet
    expect((await close('deputy', created.id)).status).toBe(422);
    const valid = (
      await clients.manager.put(`/api/complaints/${created.id}`, { rowVersion: created.rowVersion, fields: fields(met('ACCEPTED')) })
    ).data.complaint;
    expect(valid.status).toBe('INVESTIGATING');

    expect((await close('officer', created.id)).status).toBe(403);
    expect((await close('manager', created.id)).status).toBe(422); // registered it
    expect((await close('deputy', created.id, { note: ' ' })).status).toBe(422);
    expect((await close('deputy', created.id, { password: 'wrong' })).status).toBe(401);

    const closed = await close('deputy', created.id);
    expect(closed.status).toBe(200);
    expect(closed.data.complaint).toMatchObject({ status: 'CLOSED', closeNote: 'Closed after review' });
    expect(closed.data.complaint.closedByUserId).toBeTruthy();

    // A closed complaint is no longer edited or closed again
    expect(
      (await clients.officer.put(`/api/complaints/${created.id}`, { rowVersion: closed.data.complaint.rowVersion, fields: fields() })).status
    ).toBe(422);
    expect((await close('deputy', created.id)).status).toBe(422);

    const audit = await clients.manager.get(`/api/audit?entityType=COMPLAINT&entityId=${created.id}`);
    expect(audit.data.entries.map((e: any) => e.action)).toEqual(
      expect.arrayContaining(['COMPLAINT_CLOSED', 'E_SIGNATURE', 'E_SIGNATURE_FAILED'])
    );
    const sig = await clients.officer.get(`/api/signatures?entityType=COMPLAINT&entityId=${created.id}`);
    expect(sig.data.signatures.map((s: any) => s.meaning)).toEqual([`بستن شکایت ${created.complaintNo}`]);
  });

  it('closes a complaint that is not valid, after the reply letter', async () => {
    const created = (await register('officer', fields())).data.complaint;
    const put = async (f: Record<string, unknown>) => {
      const cur = (await clients.officer.get('/api/catalog')).data.complaints.find((c: any) => c.id === created.id);
      return clients.officer.put(`/api/complaints/${created.id}`, { rowVersion: cur.rowVersion, fields: f });
    };
    const { replyLetterNo: _no, replyLetterDateFa: _date, ...withoutReply } = met('REJECTED');
    const saved = await put(fields(withoutReply));
    expect(saved.data.complaint).toMatchObject({ status: 'INVESTIGATING', meetingVerdict: 'REJECTED', internalFormNo: 'IF-12' });
    // No reply letter yet
    const early = await close('manager', created.id);
    expect(early.status).toBe(422);
    expect(early.data.error).toContain('نامهٔ پاسخ');
    await put(fields(met('REJECTED')));
    const closed = await close('manager', created.id);
    expect(closed.status).toBe(200);
    expect(closed.data.complaint).toMatchObject({ status: 'CLOSED', replyLetterNo: 'R-40' });
  });

  it('keeps the fields of the earlier form on a complaint registered with it', async () => {
    const created = (await register('officer', fields())).data.complaint;
    // As stored by the earlier form: a type, severity and recall instead of areas
    const legacy = { ...created, complaintAreas: undefined, complaintType: 'PACKAGING', severity: 'MAJOR', decision: 'RECALL', recall: { recallClass: 'II', regulatorNotifiedFa: '', recallDateFa: '', quantity: '' } };
    delete legacy.rowVersion;
    await h.db.query('UPDATE complaints SET content = $2 WHERE id = $1', [created.id, JSON.stringify(legacy)]);
    const cur = (await clients.officer.get('/api/catalog')).data.complaints.find((c: any) => c.id === created.id);
    const saved = await clients.officer.put(`/api/complaints/${created.id}`, { rowVersion: cur.rowVersion, fields: fields({ investigation: 'Reviewed' }) });
    expect(saved.status).toBe(200);
    expect(saved.data.complaint).toMatchObject({ severity: 'MAJOR', decision: 'RECALL', complaintType: 'PACKAGING', complaintAreas: ['QUALITY'] });
    expect(saved.data.complaint.recall.recallClass).toBe('II');
  });

  it('records each print of the complaint form', async () => {
    const res = await clients.officer.post('/api/reports/export', { report: 'COMPLAINT_FORM', format: 'PDF', scope: `CMP-${year}-001` });
    expect(res.status).toBe(201);
    const audit = await clients.manager.get('/api/audit?action=REPORT_EXPORTED');
    expect(JSON.stringify(audit.data.entries)).toContain('فرم شکایت مشتری');
  });
});
