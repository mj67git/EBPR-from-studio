import { describe, expect, it } from 'vitest';
import {
  applyComplaintUpdate,
  closeBlockers,
  closeComplaint,
  Complaint,
  complaintAreasFa,
  complaintAreasOf,
  complaintCounts,
  complaintListOrder,
  complaintDays,
  complaintFieldErrors,
  complaintNextStep,
  complaintOutcomeFa,
  complaintOverdue,
  formatComplaintNo,
  hasLegacyFields,
  inComplaintFilter,
  openStatusOf,
  sanitizeComplaintFields,
} from './complaint';
import { shamsiDayNumber } from './reportStats';

const input = (overrides: Record<string, unknown> = {}) => ({
  receivedDateFa: '۱۴۰۵/۰۸/۰۴',
  complainant: 'Customer A',
  customerPhone: '000-111',
  batchNo: 'B-100',
  productName: 'Product A',
  complaintAreas: ['QUALITY'],
  description: 'Test description',
  customerLetterNo: 'L-120',
  customerLetterDateFa: '۱۴۰۵/۰۸/۰۲',
  ...overrides,
});

/** The committee's review and the complaint form recorded, the complaint found not valid */
const reviewed = {
  meetingDateFa: '1405/08/10',
  committee: [{ name: 'Member 1', role: 'QA' }, { name: 'Member 2' }],
  investigation: 'Reviewed by the committee',
  meetingVerdict: 'REJECTED' as const,
  internalFormNo: 'F-7',
  internalFormDateFa: '1405/08/10',
};
const replied = { replyLetterNo: 'R-55', replyLetterDateFa: '1405/08/12' };

const complaint = (overrides: Partial<Complaint> = {}): Complaint => ({
  ...sanitizeComplaintFields(input()),
  id: 'c1',
  complaintNo: 'CMP-1405-001',
  status: 'OPEN',
  registeredBy: 'Officer',
  registeredByUserId: 'u-officer',
  registeredAtIso: '2026-10-26T08:00:00.000Z',
  ...overrides,
});

/** Ready to close: reviewed (valid) and answered */
const ready = (overrides: Partial<Complaint> = {}) =>
  complaint({ status: 'INVESTIGATING', ...reviewed, meetingVerdict: 'ACCEPTED', ...replied, ...overrides });

describe('complaint fields', () => {
  it('reads the fields of the form with Latin-digit dates', () => {
    const f = sanitizeComplaintFields(input({ complaintAreas: ['TRANSPORT', 'QUALITY', 'NOT_AN_AREA'], shipmentDateFa: '۱۴۰۵/۰۷/۲۰' }));
    expect(f).toMatchObject({
      receivedDateFa: '1405/08/04',
      customerPhone: '000-111',
      customerLetterDateFa: '1405/08/02',
      shipmentDateFa: '1405/07/20',
      // In the order of the form
      complaintAreas: ['QUALITY', 'TRANSPORT'],
      meetingVerdict: 'PENDING',
      committee: [],
    });
    expect(f).not.toHaveProperty('batchId');
    // Fields of the earlier form are not taken from a client
    expect(sanitizeComplaintFields(input({ severity: 'CRITICAL', decision: 'RECALL', rootCause: 'X' }))).not.toHaveProperty('severity');
  });

  it('rejects missing or invalid fields', () => {
    expect(() => sanitizeComplaintFields(input({ receivedDateFa: '1405/13/40' }))).toThrow(/تاریخ دریافت/);
    expect(() => sanitizeComplaintFields(input({ complainant: ' ' }))).toThrow(/نام شرکت/);
    expect(() => sanitizeComplaintFields(input({ complaintAreas: [] }))).toThrow(/زمینهٔ شکایت/);
    expect(() => sanitizeComplaintFields(input({ productName: '' }))).toThrow(/محصول/);
    expect(() => sanitizeComplaintFields(input({ description: '' }))).toThrow(/شرح/);
    expect(() => sanitizeComplaintFields(input({ customerLetterNo: ' ' }))).toThrow(/شمارهٔ نامهٔ مشتری/);
    expect(() => sanitizeComplaintFields(input({ shipmentDateFa: '1405/14/01' }))).toThrow(/ارسال محموله/);
    // The reply cannot predate the customer's letter
    expect(() => sanitizeComplaintFields(input({ replyLetterDateFa: '1405/08/01' }))).toThrow(/نامهٔ پاسخ/);
    // A batch from the system needs no typed product name
    expect(sanitizeComplaintFields(input({ productName: '', batchId: 'b1' })).batchId).toBe('b1');
  });

  it('keeps up to five named committee members', () => {
    const f = sanitizeComplaintFields(input({ committee: [{ name: ' A ', role: '' }, { name: '' }, { name: 'B', role: 'QC' }] }));
    expect(f.committee).toEqual([{ name: 'A' }, { name: 'B', role: 'QC' }]);
    const six = Array.from({ length: 6 }, (_, i) => ({ name: `M${i}` }));
    expect(complaintFieldErrors(input({ committee: six })).committee).toMatch(/حداکثر/);
  });

  it('keeps «other» only when chosen', () => {
    expect(sanitizeComplaintFields(input({ otherArea: 'Late', complaintAreas: ['QUALITY'] })).otherArea).toBe('');
    const other = sanitizeComplaintFields(input({ otherArea: 'Late', complaintAreas: ['OTHER'] }));
    expect(complaintAreasFa(other)).toBe('سایر موارد (Late)');
  });

  it('numbers complaints per Shamsi year', () => {
    expect(formatComplaintNo(1405, 7)).toBe('CMP-1405-007');
  });
});

describe('complaint field errors', () => {
  it('lists every problem at once, by field, in the order of the form', () => {
    const errors = complaintFieldErrors(input({ complainant: '', customerLetterNo: ' ', productName: '', complaintAreas: [], description: '' }));
    expect(Object.keys(errors)).toEqual(['complainant', 'customerLetterNo', 'product', 'complaintAreas', 'description']);
  });

  it('is empty for fields that can be saved', () => {
    expect(complaintFieldErrors(input())).toEqual({});
  });

  it('refuses a receipt dated after the complaint was registered (or after today, for a new one)', () => {
    const registered = shamsiDayNumber('1405/08/09')!;
    expect(complaintFieldErrors(input({ receivedDateFa: '1405/08/10' }), registered).receivedDateFa).toMatch(/بعد از تاریخ ثبت آن در سامانه \(۱۴۰۵\/۰۸\/۰۹\)/);
    expect(complaintFieldErrors(input({ receivedDateFa: '1405/08/09' }), registered)).toEqual({});
    // Without a registration day (the form's own shape checks) the date is not compared
    expect(complaintFieldErrors(input({ receivedDateFa: '1405/08/10' }))).toEqual({});
    expect(() => sanitizeComplaintFields(input({ receivedDateFa: '1405/08/10' }), registered)).toThrow(/بعد از تاریخ ثبت/);
  });

  it('points a reply dated before the customer letter at the reply date', () => {
    expect(complaintFieldErrors(input({ replyLetterDateFa: '1405/08/01' })).replyLetterDateFa).toMatch(/پیش از تاریخ نامهٔ مشتری/);
  });
});

describe('complaints of the earlier form', () => {
  const legacy = () =>
    complaint({
      complaintAreas: undefined,
      complaintType: 'ADVERSE',
      severity: 'MAJOR',
      rootCause: 'Cause',
      decision: 'RECALL',
      recall: { recallClass: 'II', regulatorNotifiedFa: '', recallDateFa: '', quantity: '' },
    });

  it('reads their type as an area and knows they have earlier fields', () => {
    expect(complaintAreasOf(legacy())).toEqual(['OTHER']);
    expect(complaintAreasOf(complaint({ complaintAreas: undefined, complaintType: 'PACKAGING' }))).toEqual(['PACKAGING']);
    expect(hasLegacyFields(legacy())).toBe(true);
    expect(hasLegacyFields(complaint())).toBe(false);
  });

  it('keeps the earlier fields when the complaint is edited', () => {
    const next = applyComplaintUpdate(legacy(), sanitizeComplaintFields(input({ investigation: 'Done' })));
    expect(next).toMatchObject({ severity: 'MAJOR', rootCause: 'Cause', decision: 'RECALL', complaintAreas: ['QUALITY'] });
    expect(next.recall?.recallClass).toBe('II');
  });
});

describe('complaint status and updates', () => {
  it('is open until the committee review is recorded', () => {
    expect(openStatusOf(sanitizeComplaintFields(input()))).toBe('OPEN');
    expect(openStatusOf(sanitizeComplaintFields(input({ internalFormNo: 'F-1' })))).toBe('INVESTIGATING');
    expect(openStatusOf(sanitizeComplaintFields(input({ investigation: 'Started' })))).toBe('INVESTIGATING');
    expect(openStatusOf(sanitizeComplaintFields(input({ committee: [{ name: 'A' }] })))).toBe('INVESTIGATING');
  });

  it('updates an open complaint and drops a cleared batch', () => {
    const next = applyComplaintUpdate(complaint({ batchId: 'b1' }), sanitizeComplaintFields(input({ investigation: 'Done' })));
    expect(next.status).toBe('INVESTIGATING');
    expect(next).not.toHaveProperty('batchId');
  });

  it('does not edit a closed complaint', () => {
    expect(() => applyComplaintUpdate(complaint({ status: 'CLOSED' }), sanitizeComplaintFields(input()))).toThrow(/بسته شده/);
  });
});

describe('closing a complaint', () => {
  const at = '2026-11-01T09:00:00.000Z';
  const manager = { name: 'Manager', userId: 'u-manager' };

  it('lists what is missing before closing', () => {
    expect(closeBlockers(complaint())).toEqual([
      'تاریخ جلسه',
      'اعضای کمیتهٔ بررسی شکایت',
      'نتایج حاصل از بررسی شکایت',
      'نتیجه (شکایت وارد است / وارد نیست)',
      'شمارهٔ فرم شکایت',
      'تاریخ فرم شکایت',
      'شمارهٔ نامهٔ پاسخ',
      'تاریخ نامهٔ پاسخ',
    ]);
    expect(closeBlockers(ready({ replyLetterNo: '' }))).toEqual(['شمارهٔ نامهٔ پاسخ']);
    expect(closeBlockers(ready())).toEqual([]);
  });

  it('closes a valid or a not valid complaint once answered', () => {
    const notValid = complaint({ status: 'INVESTIGATING', ...reviewed, ...replied });
    expect(closeBlockers(notValid)).toEqual([]);
    expect(complaintOutcomeFa(notValid)).toBe('وارد نیست');
    expect(closeComplaint(notValid, 'Answered', manager, at).status).toBe('CLOSED');
    expect(complaintOutcomeFa(ready())).toBe('وارد است');
    expect(closeBlockers(ready())).toEqual([]);
  });

  it('needs a note, a complete review, and someone other than the registrant', () => {
    expect(() => closeComplaint(ready(), ' ', manager, at)).toThrow(/جمع‌بندی/);
    expect(() => closeComplaint(complaint(), 'Done', manager, at)).toThrow(/تاریخ جلسه/);
    expect(() => closeComplaint(ready({ investigation: '' }), 'Done', manager, at)).toThrow(/نتایج حاصل/);
    expect(() => closeComplaint(ready(), 'Done', { name: 'Officer', userId: 'u-officer' }, at)).toThrow(/ثبت‌کنندهٔ شکایت/);
    // The administrator is not bound by segregation of duties
    expect(closeComplaint(ready(), 'Done', { name: 'Officer', userId: 'u-officer' }, at, true).status).toBe('CLOSED');
  });

  it('records who closed it and when, once', () => {
    const closed = closeComplaint(ready(), ' Done ', manager, at);
    expect(closed).toMatchObject({ status: 'CLOSED', closedBy: 'Manager', closedByUserId: 'u-manager', closedAtIso: at, closeNote: 'Done' });
    expect(() => closeComplaint(closed, 'Again', manager, at)).toThrow(/قبلاً بسته/);
  });

  it('counts days from receipt to closing, or to today while open', () => {
    const received = shamsiDayNumber('1405/08/04')!;
    expect(complaintDays(complaint(), received + 5)).toBe(5);
    // 1405/08/04 is 2026-10-26; closed on 2026-11-01 (Tehran)
    expect(complaintDays(closeComplaint(ready(), 'Done', manager, at), received + 99)).toBe(6);
  });
});

describe('overdue complaints', () => {
  it('is late once open more than the limit, counted in whole days from receipt', () => {
    const received = shamsiDayNumber('1405/07/01')!;
    const c = complaint({ receivedDateFa: '1405/07/01' });
    expect(complaintOverdue(c, received + 30, 30)).toBe(false);
    expect(complaintOverdue(c, received + 31, 30)).toBe(true);
    expect(complaintOverdue(c, received + 31, 45)).toBe(false);
    expect(complaintOverdue({ ...c, status: 'CLOSED', closedAtIso: '2026-12-01T08:00:00Z' }, received + 400, 30)).toBe(false);
  });
});

describe('next step of a complaint', () => {
  it('follows the route: committee and form, reply letter, closing', () => {
    expect(complaintNextStep(complaint())!.id).toBe('MEETING');
    expect(complaintNextStep(ready({ replyLetterNo: '', replyLetterDateFa: '' }))!.id).toBe('REPLY');
    expect(complaintNextStep(ready())!.id).toBe('CLOSE');
    expect(complaintNextStep(ready({ status: 'CLOSED' }))).toBeNull();
  });

  it('answers a complaint that is not valid', () => {
    expect(complaintNextStep(complaint(reviewed))!.id).toBe('REPLY');
    expect(complaintNextStep(complaint({ ...reviewed, ...replied }))!.id).toBe('CLOSE');
  });
});

describe('complaints list', () => {
  const today = shamsiDayNumber('1405/09/20')!;
  const list = [
    complaint({ id: 'a', status: 'CLOSED', receivedDateFa: '1405/01/01', meetingVerdict: 'ACCEPTED' }),
    complaint({ id: 'b', status: 'OPEN', receivedDateFa: '1405/09/10' }),
    complaint({ id: 'c', status: 'INVESTIGATING', receivedDateFa: '1405/07/01', meetingVerdict: 'ACCEPTED' }),
    complaint({ id: 'd', status: 'CLOSED', receivedDateFa: '1405/02/01' }),
  ];

  it('counts each status, the valid complaints and the open ones past the limit', () => {
    expect(complaintCounts(list, today, 30)).toEqual({ OPEN: 1, INVESTIGATING: 1, CLOSED: 2, VALID: 2, OVERDUE: 1 });
  });

  it('filters by status, by valid, by overdue, or not at all', () => {
    const ids = (f: Parameters<typeof inComplaintFilter>[1]) => list.filter((c) => inComplaintFilter(c, f, today, 30)).map((c) => c.id);
    expect(ids('')).toEqual(['a', 'b', 'c', 'd']);
    expect(ids('CLOSED')).toEqual(['a', 'd']);
    expect(ids('VALID')).toEqual(['a', 'c']);
    expect(ids('OVERDUE')).toEqual(['c']);
  });

  it('lists open complaints first, the oldest received on top, and keeps closed ones in their order', () => {
    expect([...list].sort(complaintListOrder).map((c) => c.id)).toEqual(['c', 'b', 'a', 'd']);
  });
});
