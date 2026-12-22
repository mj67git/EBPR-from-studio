import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { BprProduct, MasterBatchRecord } from '../types/bpr';
import { ActiveIssuance, buildInbox, daysSince, InboxItem, inboxRows, InboxSection, InboxSectionId, isOverdue, lateIn, orderInboxSections, overdueAfterOf, prioritizedInboxRows } from './inbox';
import { createDraftVersion, getPendingMbr, submitMbrForReview } from './mbr';
import { hasPermission, Role } from './permissions';

const seed = (): { mbrs: MasterBatchRecord[]; batches: BprProduct[] } => JSON.parse(JSON.stringify(INITIAL_SEED));
const codeine = (mbrs: MasterBatchRecord[]) => mbrs.find((m) => m.code === 'COT-01')!;
const officer = { userId: 'u-officer', name: 'کارشناس QA' };

/** Codeine v2 submitted for review by the officer */
function withSubmittedV2() {
  const { mbrs, batches } = seed();
  let next = createDraftVersion(mbrs, codeine(mbrs).productId, 'CC-1', officer);
  const draft = getPendingMbr(next, codeine(mbrs).productId)!;
  next = submitMbrForReview(next, draft.id, officer);
  return { mbrs: next, batches, draftId: draft.id };
}

const copy = (batch: BprProduct, patch: Partial<ActiveIssuance>): ActiveIssuance => ({
  id: `i-${Math.random()}`,
  batchId: batch.id,
  batchNo: batch.batchNo,
  copyNo: 1,
  serial: `${batch.batchNo}-C01`,
  kind: 'ORIGINAL',
  status: 'ISSUED',
  pages: null,
  totalPages: 18,
  reason: null,
  requestedBy: 'مدیر QA',
  requestedAt: '2026-10-01T08:00:00.000Z',
  approvedBy: null,
  approvedAt: null,
  rejectionReason: null,
  printedBy: 'مدیر QA',
  printedAt: '2026-10-01T08:00:00.000Z',
  voidReason: null,
  requestedByMe: false,
  ...patch,
});

const inboxFor = (roles: Role[], userId: string, data: { mbrs: MasterBatchRecord[]; batches: BprProduct[] }, issuances: ActiveIssuance[] = []) =>
  buildInbox({ ...data, issuances, userId, can: (p) => hasPermission(roles, p) });
const ids = (sections: { id: InboxSectionId }[]) => sections.map((s) => s.id);

describe('inbox', () => {
  it('asks a QA manager to approve a submitted MBR, and shows the submitter it is waiting', () => {
    const data = withSubmittedV2();
    const manager = inboxFor(['QA_MANAGER'], 'u-manager', data);
    expect(manager.find((s) => s.id === 'APPROVE_MBR')!.items.map((i) => i.target.id)).toEqual([data.draftId]);

    const own = inboxFor(['QA_OFFICER'], officer.userId, data);
    expect(ids(own)).not.toContain('APPROVE_MBR');
    expect(own.find((s) => s.id === 'WAITING_ON_OTHERS')!.items[0].target.id).toBe(data.draftId);
  });

  it('does not ask the submitter to approve their own MBR even with approval rights', () => {
    const data = withSubmittedV2();
    for (const roles of [['QA_MANAGER'], ['ADMIN'], ['QA_OFFICER', 'QA_MANAGER']] as Role[][]) {
      const sections = inboxFor(roles, officer.userId, data);
      expect(ids(sections)).not.toContain('APPROVE_MBR');
      expect(ids(sections)).toContain('WAITING_ON_OTHERS');
    }
    const unknown = { ...data, mbrs: data.mbrs.map((m) => m.id === data.draftId ? { ...m, history: m.history.map((entry) => entry.action === 'SUBMITTED' ? { ...entry, byUserId: undefined } : entry) } : m) };
    expect(ids(inboxFor(['QA_MANAGER'], 'u-manager', unknown))).not.toContain('APPROVE_MBR');
  });

  it('lists drafts for editors only', () => {
    const { mbrs, batches } = seed();
    const next = createDraftVersion(mbrs, codeine(mbrs).productId, 'CC-2', officer);
    expect(ids(inboxFor(['QA_OFFICER'], 'x', { mbrs: next, batches }))).toContain('EDIT_DRAFT');
    expect(ids(inboxFor(['REGULATORY_EXPERT'], 'x', { mbrs: next, batches }))).toContain('EDIT_DRAFT');
    expect(ids(inboxFor(['PRODUCTION'], 'x', { mbrs: next, batches }))).not.toContain('EDIT_DRAFT');
    // Approvers do not prepare drafts
    expect(ids(inboxFor(['QA_MANAGER'], 'x', { mbrs: next, batches }))).not.toContain('EDIT_DRAFT');
  });

  it('separates unprinted batches, printed copies awaiting return and reprint requests', () => {
    const data = seed();
    const [printed, other] = data.batches.filter((b) => b.status === 'IN_PROGRESS');
    const request = copy(printed, { id: 'req', kind: 'REPRINT', status: 'REQUESTED', serial: `${printed.batchNo}-C02`, pages: [2], printedAt: null });
    const issuances = [copy(printed, { id: 'orig' }), request];

    const manager = inboxFor(['QA_MANAGER'], 'u-manager', data, issuances);
    const print = manager.find((s) => s.id === 'PRINT')!.items.map((i) => i.target.id);
    expect(print).toContain(other.id);
    expect(print).not.toContain(printed.id);
    expect(manager.find((s) => s.id === 'AWAITING_RETURN')!.items.map((i) => i.key)).toEqual(['iss-orig']);
    expect(manager.find((s) => s.id === 'APPROVE_REPRINT')!.items.map((i) => i.key)).toEqual(['iss-req']);

    // The requester waits for another manager instead
    const requester = inboxFor(['QA_MANAGER'], 'u-manager', data, [copy(printed, { id: 'orig' }), { ...request, requestedByMe: true }]);
    expect(ids(requester)).not.toContain('APPROVE_REPRINT');
    expect(requester.find((s) => s.id === 'WAITING_ON_OTHERS')!.items.map((i) => i.key)).toEqual(['iss-req']);

    // Administrator status does not waive independent approval.
    const admin = buildInbox({
      ...data,
      issuances: [copy(printed, { id: 'orig' }), { ...request, requestedByMe: true }],
      userId: 'u-admin',
      can: (p) => hasPermission(['ADMIN'], p),
      selfApproval: true,
    });
    expect(ids(admin)).not.toContain('APPROVE_REPRINT');
    expect(admin.find((s) => s.id === 'WAITING_ON_OTHERS')!.items.map((i) => i.key)).toEqual(['iss-req']);
  });

  it('shows copies in production to read-only roles, without the return action', () => {
    const data = seed();
    const b = data.batches.find((x) => x.status === 'IN_PROGRESS')!;
    const sections = inboxFor(['PRODUCTION'], 'p', data, [copy(b, { id: 'orig' })]);
    expect(ids(sections)).toEqual(['AWAITING_RETURN']);
    expect(sections[0].action).toBe('مشاهده');
  });

  it('puts approved reprints in the print list', () => {
    const data = seed();
    const b = data.batches.find((x) => x.status === 'IN_PROGRESS')!;
    const approved = copy(b, { id: 'ok', kind: 'REPRINT', status: 'APPROVED', approvedAt: '2026-10-02T08:00:00.000Z', printedAt: null });
    const sections = inboxFor(['QA_OFFICER'], 'x', data, [copy(b, {}), approved]);
    expect(sections.find((s) => s.id === 'PRINT')!.items.some((i) => i.key === 'iss-ok')).toBe(true);
  });

  it('lists unprinted batches by how long they have waited since issue, oldest first', () => {
    const data = seed();
    const inProduction = data.batches.filter((b) => b.status === 'IN_PROGRESS').slice(0, 2);
    inProduction[0].issueDateFa = '1405/08/01';
    inProduction[1].issueDateFa = '1405/03/09';
    const print = inboxFor(['QA_OFFICER'], 'x', data).find((s) => s.id === 'PRINT')!.items.filter((i) => i.key.startsWith('batch-'));
    expect(print.every((i) => !!i.sinceIso)).toBe(true);
    const order = print.map((i) => i.target.id);
    expect(order.indexOf(inProduction[1].id)).toBeLessThan(order.indexOf(inProduction[0].id));
    expect(print.find((i) => i.target.id === inProduction[1].id)!.sinceIso).toBe('2026-05-30T00:00:00.000Z');
  });

  it('counts waiting days', () => {
    expect(daysSince('2026-10-01T00:00:00.000Z', Date.parse('2026-10-05T12:00:00.000Z'))).toBe(4);
    expect(daysSince(undefined)).toBeNull();
  });
});

describe('inbox: QA review of deviations', () => {
  const withReview = (qaReview: BprProduct['qaReview']) => {
    const { mbrs, batches } = seed();
    const b = batches[0];
    batches[0] = {
      ...b,
      status: 'COMPLETED_RETURNED',
      hasDeviation: true,
      deviationFormNo: 'D-7',
      yieldPercent: 91,
      yieldStatus: 'BELOW',
      returnCheck: { returnDateFa: '۱۴۰۵/۰۸/۰۶', byName: 'رئیس رگولاتوری', byUserId: 'u-reg', atIso: '2026-10-28T08:00:00.000Z' },
      qaReview,
    };
    return { mbrs, batches, batchId: b.id };
  };
  const pending = { status: 'PENDING' as const, reasons: ['DEVIATION' as const, 'YIELD' as const], requestedAtIso: '2026-10-28T08:00:00.000Z' };

  it('asks the QA manager and the quality deputy, and shows the person who recorded the return it is waiting', () => {
    const data = withReview(pending);
    for (const role of ['QA_MANAGER', 'QUALITY_DEPUTY'] as Role[]) {
      const items = inboxFor([role], 'u-manager', data).find((s) => s.id === 'REVIEW_DEVIATION')!.items;
      expect(items.map((i) => i.target.id)).toEqual([data.batchId]);
      expect(items[0].detail).toContain('D-7');
    }
    const reg = inboxFor(['REGULATORY_API_HEAD'], 'u-reg', data);
    expect(ids(reg)).not.toContain('REVIEW_DEVIATION');
    expect(reg.find((s) => s.id === 'WAITING_ON_OTHERS')!.items.map((i) => i.key)).toContain(`qa-${data.batchId}`);
    expect(ids(inboxFor(['QA_OFFICER'], 'u-officer', data))).not.toContain('REVIEW_DEVIATION');
  });

  it('asks issuers to request the reprocess the QA review decided on, until it is requested', () => {
    const decided = { ...pending, status: 'REPROCESS' as const, decidedBy: 'مدیر QA', note: 'ری‌پروسس', decidedAtIso: '2026-10-29T08:00:00.000Z' };
    const reg = inboxFor(['REGULATORY_API_HEAD'], 'u-reg', withReview(decided));
    expect(reg.find((s) => s.id === 'ISSUE_REPROCESS')!.items[0].detail).toContain('ری‌پروسس');
    expect(ids(inboxFor(['REGULATORY_API_HEAD'], 'u-reg', withReview({ ...decided, reprocessBatchNo: 'X.1' })))).not.toContain('ISSUE_REPROCESS');
  });
});

describe('inbox: retention', () => {
  it('lists archived records whose retention ended to those who track batches', () => {
    const { mbrs, batches } = seed();
    batches[0] = { ...batches[0], status: 'ARCHIVED', returnDateFa: '۱۴۰۳/۰۲/۰۱', archiveDateFa: '۱۴۰۳/۰۲/۱۰', expiryDateFa: '۱۴۰۴/۰۱/۰۱' };
    batches[1] = { ...batches[1], status: 'ARCHIVED', returnDateFa: '۱۴۰۳/۰۲/۰۱', archiveDateFa: '۱۴۰۳/۰۲/۱۰', expiryDateFa: '۱۴۰۴/۰۱/۰۱', destruction: { dateFa: '۱۴۰۵/۰۲/۰۱', reference: 'MD-1', byName: 'QA', atIso: '' } };
    const now = Date.parse('2026-10-28T08:00:00.000Z');
    const due = buildInbox({ mbrs, batches, issuances: [], userId: 'u', can: (p) => hasPermission(['QA_OFFICER'], p), now }).find((s) => s.id === 'DESTRUCTION_DUE')!;
    expect(due.items.map((i) => i.target.id)).toEqual([batches[0].id]);
    // Waiting since the destruction became due (expiry + one year)
    expect(due.items[0].sinceIso).toBe('2026-03-21T00:00:00.000Z');
    expect(ids(buildInbox({ mbrs, batches, issuances: [], userId: 'u', can: (p) => hasPermission(['PRODUCTION'], p), now }))).not.toContain('DESTRUCTION_DUE');
  });
});

describe('inbox: archive', () => {
  it('lists returned records waiting for their archive date to those who track batches, once QA has decided', () => {
    const { mbrs, batches } = seed();
    const returned = { status: 'COMPLETED_RETURNED' as const, returnDateFa: '۱۴۰۵/۰۸/۰۱', archiveDateFa: '', expiryDateFa: '' };
    batches[0] = { ...batches[0], ...returned, isSpecimen: false, qaReview: undefined };
    batches[1] = { ...batches[1], ...returned, isSpecimen: false, qaReview: { status: 'PENDING', reasons: [], requestedAtIso: '2026-10-23T08:00:00.000Z' } };
    batches[2] = { ...batches[2], ...returned, isSpecimen: false, expiryDateFa: '۱۴۰۷/۰۱/۰۱', qaReview: { status: 'ACCEPTED', reasons: [], requestedAtIso: '', decidedBy: 'مدیر QA', decidedAtIso: '2026-10-24T08:00:00.000Z' } };
    const others = batches.slice(3).map((b) => (b.status === 'COMPLETED_RETURNED' ? { ...b, status: 'ARCHIVED' as const, archiveDateFa: '۱۴۰۵/۰۸/۰۲' } : b));
    const all = [...batches.slice(0, 3), ...others];
    const section = buildInbox({ mbrs, batches: all, issuances: [], userId: 'u', can: (p) => hasPermission(['QA_OFFICER'], p) }).find((s) => s.id === 'AWAITING_ARCHIVE')!;
    // The one under QA review waits for the decision, not for the archive
    expect(section.items.map((i) => i.target.id)).toEqual([batches[0].id, batches[2].id]);
    expect(section.action).toBe('ثبت بایگانی');
    expect(section.items[0].detail).toContain('تاریخ انقضا ثبت نشده');
    expect(section.items[1].detail).not.toContain('تاریخ انقضا ثبت نشده');
    expect(section.items[0].sinceIso).toBe('2026-10-23T00:00:00.000Z');
    expect(ids(buildInbox({ mbrs, batches: all, issuances: [], userId: 'u', can: (p) => hasPermission(['PRODUCTION'], p) }))).not.toContain('AWAITING_ARCHIVE');
  });
});

describe('inboxRows', () => {
  const item = (reference: string, lotGroupNo?: string, lotIndex?: number): InboxItem => ({
    key: reference,
    target: { kind: 'BATCH', id: reference },
    title: 'امپرازول پلت',
    reference,
    unitId: 'PELLET',
    detail: '',
    ...(lotGroupNo ? { lotGroupNo, lotIndex } : {}),
  });

  it('lists the lots of one group in a single row, in number order, where the first lot was', () => {
    const rows = inboxRows([
      item('OPP5080130'),
      item('OPP5081343', 'OPP508134', 3),
      item('COT5030106'),
      item('OPP5081341', 'OPP508134', 1),
      item('OPP5081342', 'OPP508134', 2),
    ]);
    expect(rows.map((r) => r.map((i) => i.reference))).toEqual([
      ['OPP5080130'],
      ['OPP5081341', 'OPP5081342', 'OPP5081343'],
      ['COT5030106'],
    ]);
  });

  it('orders the printed copies of lots by lot number, whose serials all end in the copy number', () => {
    const rows = inboxRows([
      item('OPP5081342-C01', 'OPP508134', 2),
      item('OPP5081344-C01', 'OPP508134', 4),
      item('OPP5081341-C01', 'OPP508134', 1),
      item('OPP5081343-C01', 'OPP508134', 3),
    ]);
    expect(rows[0].map((i) => i.lotIndex)).toEqual([1, 2, 3, 4]);
  });

  it('puts overdue and longest-waiting work first without splitting a lot group', () => {
    const now = Date.parse('2026-11-20T12:00:00.000Z');
    const waiting = (reference: string, days: number, lotGroupNo?: string, lotIndex?: number) => ({
      ...item(reference, lotGroupNo, lotIndex),
      sinceIso: new Date(now - days * 86_400_000).toISOString(),
    });
    const rows = prioritizedInboxRows([
      waiting('new', 1),
      waiting('lot-2', 4, 'lot', 2),
      waiting('old', 6),
      waiting('lot-1', 8, 'lot', 1),
      waiting('recent', 2),
    ], 3, now);
    expect(rows.map((row) => row.map((entry) => entry.reference))).toEqual([
      ['lot-1', 'lot-2'],
      ['old'],
      ['recent'],
      ['new'],
    ]);
  });
});

describe('inbox: customer complaints', () => {
  const base = {
    id: 'c1', complaintNo: 'CMP-1405-001', status: 'OPEN' as const, receivedDateFa: '1405/08/01', complainant: 'Customer A',
    batchNo: 'B-1', productName: 'Product A', complaintAreas: ['QUALITY' as const], description: 'd', investigation: '',
    registeredBy: 'Officer', registeredByUserId: 'u-officer', registeredAtIso: '2026-10-23T08:00:00.000Z',
  };
  const ready = {
    ...base, id: 'c2', complaintNo: 'CMP-1405-002', status: 'INVESTIGATING' as const,
    meetingDateFa: '1405/08/05', committee: [{ name: 'M' }], investigation: 'n', internalFormNo: 'IF-1', internalFormDateFa: '1405/08/05',
    meetingVerdict: 'REJECTED' as const, replyLetterNo: 'R-1', replyLetterDateFa: '1405/08/06',
  };
  /** Valid, not answered yet: waits for the reply letter */
  const valid = { ...ready, id: 'c4', complaintNo: 'CMP-1405-004', meetingVerdict: 'ACCEPTED' as const, replyLetterNo: '', replyLetterDateFa: '' };
  const closed = { ...ready, id: 'c3', complaintNo: 'CMP-1405-003', status: 'CLOSED' as const };
  const data = { ...seed(), complaints: [base, ready, closed, valid] };
  const sectionsFor = (roles: Role[], userId: string) => buildInbox({ ...data, issuances: [], userId, can: (p) => hasPermission(roles, p) });

  it('asks QA to take an open complaint to its next step, and a closer to sign a complete one', () => {
    const manager = sectionsFor(['QA_MANAGER'], 'u-manager');
    const followUp = manager.find((s) => s.id === 'COMPLAINT_FOLLOW_UP')!.items;
    expect(followUp.map((i) => [i.reference, i.target.kind])).toEqual([
      ['CMP-1405-001', 'COMPLAINT'],
      ['CMP-1405-004', 'COMPLAINT'],
    ]);
    expect(followUp[0].detail).toContain('جلسهٔ کمیته و ثبت فرم شکایت');
    // A valid complaint goes on to the reply letter
    expect(followUp[1].detail).toContain('نامهٔ پاسخ به مشتری');
    expect(manager.find((s) => s.id === 'CLOSE_COMPLAINT')!.items.map((i) => i.reference)).toEqual(['CMP-1405-002']);
    expect(manager.find((s) => s.id === 'COMPLAINT_FOLLOW_UP')!.items[0].sinceIso).toBe('2026-10-23T00:00:00.000Z');
  });

  it('does not ask the person who registered a complaint to close it, nor roles outside QA', () => {
    const registrar = sectionsFor(['QA_MANAGER'], 'u-officer');
    expect(ids(registrar)).not.toContain('CLOSE_COMPLAINT');
    expect(registrar.find((s) => s.id === 'WAITING_ON_OTHERS')!.items.map((i) => i.reference)).toContain('CMP-1405-002');
    expect(ids(sectionsFor(['PRODUCTION'], 'p'))).not.toContain('COMPLAINT_FOLLOW_UP');
  });
});

describe('inbox: change requests', () => {
  const req = (id: string, status: string, qaDecision: string, requestType: string) =>
    ({ id, requestNo: `CR-1405-00${id}`, status, qaDecision, requestType, documentName: 'Doc', requestingUnit: 'Unit', formDate: '1405/08/01',
       documentCode: 'X', reason: 'r', requesterManager: '', meetingResults: '', affectedDocuments: '', actionsTaken: '',
       registeredBy: 'QA', registeredAtIso: '2026-10-01T08:00:00.000Z' }) as never;
  const data = { ...seed(), changeRequests: [req('1', 'OPEN', 'APPROVED', 'CHANGE'), req('2', 'OPEN', 'PENDING', 'CHANGE'), req('3', 'IN_PROGRESS', 'APPROVED', 'CHANGE'), req('4', 'COMPLETED', 'APPROVED', 'CHANGE')] };
  const refs = (roles: Role[]) =>
    buildInbox({ ...data, issuances: [], userId: 'u', can: (p) => hasPermission(roles, p) }).find((s) => s.id === 'CHANGE_REQUEST_FOLLOW_UP')?.items.map((i) => [i.reference, i.target.kind]) ?? [];

  it('asks QA for the decision and the version of an approved request; a draft in progress is followed as a draft', () => {
    expect(refs(['QA_OFFICER'])).toEqual([['CR-1405-001', 'CHANGE_REQUEST'], ['CR-1405-002', 'CHANGE_REQUEST']]);
    expect(refs(['PRODUCTION'])).toEqual([]);
  });

  it('follows a request under the name of its product, for QA and regulatory, not the administrator', () => {
    const { mbrs, batches } = seed();
    const product = codeine(mbrs);
    const withProduct = { ...(req('1', 'OPEN', 'APPROVED', 'RENEW') as object), productId: product.productId } as never;
    const inbox = (roles: Role[]) => buildInbox({ mbrs, batches, changeRequests: [withProduct], issuances: [], userId: 'u', roles, can: (p) => hasPermission(roles, p) });
    const item = inbox(['REGULATORY_EXPERT']).find((s) => s.id === 'CHANGE_REQUEST_FOLLOW_UP')!.items[0];
    expect(item.title).toBe(product.nameFa);
    expect(ids(inbox(['ADMIN']))).not.toContain('CHANGE_REQUEST_FOLLOW_UP');
  });
});

describe('inbox: late items', () => {
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const waiting = (days: number): InboxItem => ({
    key: `k${days}`,
    target: { kind: 'BATCH', id: `b${days}` },
    title: '',
    reference: '',
    unitId: 'PROD_1',
    detail: '',
    sinceIso: new Date(now - days * 86_400_000).toISOString(),
  });
  const section = (id: InboxSectionId, days: number[]): InboxSection => ({ id, title: id, action: '', items: days.map(waiting) });

  it('takes the limit of each section: fixed days, the stage alert, and the quality registers from day N + 1', () => {
    expect(overdueAfterOf('APPROVE_MBR')).toBe(3);
    expect(overdueAfterOf('AWAITING_RETURN')).toBe(14);
    expect(overdueAfterOf('AWAITING_RETURN', 7)).toBe(7);
    expect(overdueAfterOf('AWAITING_ARCHIVE', 7)).toBe(7);
    expect(overdueAfterOf('PRINT', 7)).toBe(2);
    expect(overdueAfterOf('CLOSE_COMPLAINT', undefined, { complaint: 30, changeRequest: 60 })).toBe(31);
    expect(overdueAfterOf('CHANGE_REQUEST_FOLLOW_UP', undefined, { complaint: 30, changeRequest: 60 })).toBe(61);
    expect(overdueAfterOf('WAITING_ON_OTHERS')).toBeUndefined();
  });

  it('counts an item late from the limit day on; an undated item or a section with no limit is never late', () => {
    expect(isOverdue(waiting(3), 3, now)).toBe(true);
    expect(isOverdue(waiting(2), 3, now)).toBe(false);
    expect(isOverdue({ ...waiting(9), sinceIso: undefined }, 3, now)).toBe(false);
    expect(isOverdue(waiting(99), undefined, now)).toBe(false);
    expect(lateIn(section('APPROVE_MBR', [1, 3, 5]), undefined, undefined, now)).toBe(2);
  });

  it('puts the sections with the most late items first and what waits on others last', () => {
    const order = orderInboxSections(
      [section('WAITING_ON_OTHERS', [40, 40]), section('PRINT', [0]), section('APPROVE_MBR', [5, 6]), section('APPROVE_REPRINT', [2])],
      undefined,
      undefined,
      now
    );
    expect(ids(order)).toEqual(['APPROVE_MBR', 'APPROVE_REPRINT', 'PRINT', 'WAITING_ON_OTHERS']);
  });
});
