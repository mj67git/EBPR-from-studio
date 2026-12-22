/**
 * Customer complaints (EU/PIC/S GMP chapter 8), following the company's customer complaint form
 * (TEM-QA-SOP-028/F.01): the customer's complaint letter is registered; the complaint review
 * committee meets, records what the review found and whether the complaint is valid, and the
 * complaint form is filled in; the customer is answered with a reply letter. A complaint is never
 * deleted: it is
 * closed, with an e-signature, by the QA manager or the quality deputy (not by the person who
 * registered it).
 */
import { formatShamsiDate, parseShamsiString, toEnglishDigits } from '../utils/shamsiDate';
import { jalaliOfDay } from './reportSeries';
import { MbrWorkflowError } from './mbr';
import { shamsiDayNumber } from './reportStats';
import { FieldErrors, firstFieldError } from './fieldErrors';

/** What the complaint is about («زمینهٔ شکایت» on the form); a complaint may concern several */
export type ComplaintArea = 'PACKAGING' | 'QUALITY' | 'FOREIGN_MATTER' | 'COMMERCIAL' | 'TRANSPORT' | 'OTHER';
/** OPEN: registered. INVESTIGATING: the committee's review is being recorded. CLOSED: signed off. */
export type ComplaintStatus = 'OPEN' | 'INVESTIGATING' | 'CLOSED';
/** Finding of the committee: ACCEPTED = the complaint is valid («وارد است») */
export type MeetingVerdict = 'PENDING' | 'ACCEPTED' | 'REJECTED';

/** Fields of the earlier version of the form, kept on the complaints registered with it */
export type ComplaintType = 'QUALITY' | 'PACKAGING' | 'ADVERSE' | 'OTHER';
export type ComplaintSeverity = 'CRITICAL' | 'MAJOR' | 'MINOR';
export type ComplaintDecision = 'PENDING' | 'NO_ACTION' | 'RECALL';
export type RecallClass = 'I' | 'II' | 'III';

export const COMPLAINT_AREAS: Array<{ id: ComplaintArea; titleFa: string }> = [
  { id: 'PACKAGING', titleFa: 'نحوهٔ بسته‌بندی' },
  { id: 'QUALITY', titleFa: 'کیفیت مادهٔ مؤثرهٔ دارویی / فرآوردهٔ دارویی' },
  { id: 'FOREIGN_MATTER', titleFa: 'وجود اجسام خارجی' },
  { id: 'COMMERCIAL', titleFa: 'عملکرد واحد بازرگانی' },
  { id: 'TRANSPORT', titleFa: 'حمل‌ونقل' },
  { id: 'OTHER', titleFa: 'سایر موارد' },
];

export const MEETING_VERDICTS: Array<{ id: MeetingVerdict; titleFa: string }> = [
  { id: 'PENDING', titleFa: 'در انتظار جلسه' },
  { id: 'ACCEPTED', titleFa: 'شکایت وارد است' },
  { id: 'REJECTED', titleFa: 'شکایت وارد نیست' },
];
/** Verdict of a complaint; complaints registered before the meeting was recorded count as pending */
export const verdictOf = (c: Pick<ComplaintFields, 'meetingVerdict'>): MeetingVerdict => c.meetingVerdict ?? 'PENDING';
export const meetingVerdictFa = (c: Pick<ComplaintFields, 'meetingVerdict'>) =>
  MEETING_VERDICTS.find((v) => v.id === verdictOf(c))?.titleFa ?? '';
/** The committee found the complaint valid («وارد است») */
export const isValidComplaint = (c: Pick<ComplaintFields, 'meetingVerdict'>) => verdictOf(c) === 'ACCEPTED';

/** Labels of the earlier form's fields, to show them on complaints registered with it */
export const LEGACY_COMPLAINT_TYPE_FA: Record<ComplaintType, string> = {
  QUALITY: 'نقص کیفی (ظاهر، آنالیز، خلوص)',
  PACKAGING: 'بسته‌بندی و برچسب',
  ADVERSE: 'عارضه یا عدم اثربخشی',
  OTHER: 'سایر',
};
export const LEGACY_SEVERITY_FA: Record<ComplaintSeverity, string> = { CRITICAL: 'بحرانی', MAJOR: 'عمده', MINOR: 'جزئی' };
export const LEGACY_DECISION_FA: Record<ComplaintDecision, string> = {
  PENDING: 'در انتظار تصمیم',
  NO_ACTION: 'بدون اقدام',
  RECALL: 'فراخوان',
};

export const COMPLAINT_STATUS_FA: Record<ComplaintStatus, string> = {
  OPEN: 'باز',
  INVESTIGATING: 'در حال بررسی',
  CLOSED: 'بسته‌شده',
};

/** Areas of a complaint; one registered with the earlier form has its type instead */
export function complaintAreasOf(c: Pick<ComplaintFields, 'complaintAreas' | 'complaintType'>): ComplaintArea[] {
  if (c.complaintAreas?.length) return c.complaintAreas;
  if (!c.complaintType) return [];
  return [c.complaintType === 'QUALITY' || c.complaintType === 'PACKAGING' ? c.complaintType : 'OTHER'];
}
/** «حمل‌ونقل، سایر موارد (…)» */
export function complaintAreasFa(c: Pick<ComplaintFields, 'complaintAreas' | 'complaintType' | 'otherArea'>): string {
  return complaintAreasOf(c)
    .map((a) => {
      const title = COMPLAINT_AREAS.find((x) => x.id === a)?.titleFa ?? a;
      return a === 'OTHER' && c.otherArea ? `${title} (${c.otherArea})` : title;
    })
    .join('، ');
}

/** Short outcome of a complaint for lists and registers: «وارد است», «وارد نیست» */
export function complaintOutcomeFa(c: Pick<ComplaintFields, 'meetingVerdict'>): string {
  const verdict = verdictOf(c);
  if (verdict === 'PENDING') return 'در انتظار جلسه';
  if (verdict === 'REJECTED') return 'وارد نیست';
  return 'وارد است';
}

export interface ComplaintRecall {
  recallClass: RecallClass;
  /** Date the regulator (Iran FDA) was notified, Shamsi */
  regulatorNotifiedFa: string;
  /** Date the recall started, Shamsi */
  recallDateFa: string;
  /** Quantity recalled, as written ("1200 boxes") */
  quantity: string;
}

/** A member of the complaint review committee; the member signs the printed form */
export interface CommitteeMember {
  name: string;
  /** Position, e.g. «مدیر تضمین کیفیت» */
  role?: string;
}

export const COMMITTEE_MAX = 5;

/** Fields entered by QA, in the order of the complaint form */
export interface ComplaintFields {
  // --- Customer -----------------------------------------------------------------------
  /** Company (customer) that complained */
  complainant: string;
  customerPhone?: string;
  customerFax?: string;
  customerAddress?: string;
  /** Date the complaint was received, Shamsi "1405/08/04" */
  receivedDateFa: string;
  /** Number and date of the customer's complaint letter */
  customerLetterNo?: string;
  customerLetterDateFa?: string;
  // --- Product ------------------------------------------------------------------------
  /** Batch in this system the complaint is about */
  batchId?: string;
  /** Batch number: copied from the batch, or typed for a batch issued before this system */
  batchNo: string;
  productName: string;
  /** Date the consignment was sent to the customer */
  shipmentDateFa?: string;
  // --- Complaint ----------------------------------------------------------------------
  complaintAreas?: ComplaintArea[];
  /** What «سایر موارد» is */
  otherArea?: string;
  description: string;
  // --- Committee review ---------------------------------------------------------------
  meetingDateFa?: string;
  committee?: CommitteeMember[];
  /** What the review of the complaint found («نتایج حاصل از بررسی شکایت») */
  investigation: string;
  meetingVerdict?: MeetingVerdict;
  /** Number and date of the complaint form, printed in its header */
  internalFormNo?: string;
  internalFormDateFa?: string;
  // --- Reply and follow-up ------------------------------------------------------------
  /** Number and date of the company's reply letter to the customer */
  replyLetterNo?: string;
  replyLetterDateFa?: string;
  /** Date the customer's satisfaction form (on how the complaint was handled) came back */
  satisfactionFormDateFa?: string;
  /*
   * Fields of the earlier form, kept on complaints registered with it and shown read-only; new
   * complaints do not have them.
   */
  complaintType?: ComplaintType;
  severity?: ComplaintSeverity;
  meetingNotes?: string;
  rootCause?: string;
  deviationFormNo?: string;
  decision?: ComplaintDecision;
  recall?: ComplaintRecall;
}

export interface Complaint extends ComplaintFields {
  id: string;
  /** Number assigned at registration: CMP-1405-001 */
  complaintNo: string;
  status: ComplaintStatus;
  registeredBy: string;
  registeredByUserId?: string;
  registeredAtIso: string;
  closedBy?: string;
  closedByUserId?: string;
  closedAtIso?: string;
  closeNote?: string;
  rowVersion?: number;
}

/** The complaint has fields of the earlier form */
export const hasLegacyFields = (c: ComplaintFields) =>
  !!(c.complaintType || c.severity || c.meetingNotes || c.rootCause || c.deviationFormNo || (c.decision && c.decision !== 'PENDING') || c.recall);

/** A complaint rule was broken (answered as 422, like MBR workflow errors) */
export class ComplaintError extends MbrWorkflowError {}

const LIMITS = { short: 200, long: 4000 };
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A form field a complaint check can point at */
export type ComplaintField =
  | 'complainant'
  | 'receivedDateFa'
  | 'customerLetterNo'
  | 'customerLetterDateFa'
  | 'product'
  | 'shipmentDateFa'
  | 'complaintAreas'
  | 'description'
  | 'meetingDateFa'
  | 'committee'
  | 'internalFormDateFa'
  | 'replyLetterDateFa'
  | 'satisfactionFormDateFa';

const isDate = (v: unknown) => !!parseShamsiString(toEnglishDigits(text(v, 10)));
const badOptionalDate = (v: unknown) => !!text(v, 10) && !isDate(v);
const dayOf = (v: unknown) => shamsiDayNumber(toEnglishDigits(text(v, 10))) ?? 0;

/**
 * Every problem in the fields sent by a client, by field, in the order of the form, so the form
 * can show each one next to its field at once. Empty when the fields can be saved. With
 * `registeredDay` (the day the complaint was registered; today for a new one) the complaint
 * cannot have been received after it.
 */
export function complaintFieldErrors(input: unknown, registeredDay?: number): FieldErrors<ComplaintField> {
  const r = (input ?? {}) as Record<string, unknown>;
  const e: FieldErrors<ComplaintField> = {};

  if (!text(r.complainant, LIMITS.short)) e.complainant = 'نام شرکت (مشتری) را وارد کنید.';
  if (!isDate(r.receivedDateFa)) e.receivedDateFa = 'تاریخ دریافت شکایت را به‌صورت شمسی وارد کنید.';
  else if (registeredDay !== undefined && dayOf(r.receivedDateFa) > registeredDay) {
    const j = jalaliOfDay(registeredDay);
    e.receivedDateFa = `تاریخ دریافت شکایت نمی‌تواند بعد از تاریخ ثبت آن در سامانه (${formatShamsiDate(j.jy, j.jm, j.jd)}) باشد.`;
  }
  if (!text(r.customerLetterNo, 80)) e.customerLetterNo = 'شمارهٔ نامهٔ مشتری را وارد کنید.';
  if (!isDate(r.customerLetterDateFa)) e.customerLetterDateFa = 'تاریخ نامهٔ مشتری را به‌صورت شمسی وارد کنید.';
  if (!text(r.batchId, 80) && !text(r.productName, LIMITS.short)) e.product = 'بچ مربوط را انتخاب کنید یا نام محصول را وارد کنید.';
  if (badOptionalDate(r.shipmentDateFa)) e.shipmentDateFa = 'تاریخ ارسال محموله را به‌صورت شمسی وارد کنید.';
  if (!Array.isArray(r.complaintAreas) || !r.complaintAreas.some((a) => COMPLAINT_AREAS.some((x) => x.id === a))) {
    e.complaintAreas = 'دست‌کم یک زمینهٔ شکایت را انتخاب کنید.';
  }
  if (!text(r.description, LIMITS.long)) e.description = 'شرح شکایت را وارد کنید.';
  if (badOptionalDate(r.meetingDateFa)) e.meetingDateFa = 'تاریخ جلسه را به‌صورت شمسی وارد کنید.';
  if (Array.isArray(r.committee) && r.committee.filter((m) => text((m as CommitteeMember)?.name, 100)).length > COMMITTEE_MAX) {
    e.committee = `کمیته حداکثر ${COMMITTEE_MAX} عضو دارد.`;
  }
  if (badOptionalDate(r.internalFormDateFa)) e.internalFormDateFa = 'تاریخ فرم شکایت را به‌صورت شمسی وارد کنید.';
  if (badOptionalDate(r.replyLetterDateFa)) e.replyLetterDateFa = 'تاریخ نامهٔ پاسخ را به‌صورت شمسی وارد کنید.';
  else if (text(r.replyLetterDateFa, 10) && isDate(r.customerLetterDateFa) && dayOf(r.replyLetterDateFa) < dayOf(r.customerLetterDateFa)) {
    e.replyLetterDateFa = 'تاریخ نامهٔ پاسخ نمی‌تواند پیش از تاریخ نامهٔ مشتری باشد.';
  }
  if (badOptionalDate(r.satisfactionFormDateFa)) e.satisfactionFormDateFa = 'تاریخ دریافت فرم ارزیابی رضایت را به‌صورت شمسی وارد کنید.';
  return e;
}

/**
 * Reads and checks the fields sent by a client; throws ComplaintError with the first problem
 * when invalid. The batch number and product of a batch chosen from the system are filled in by
 * the server. Fields of the earlier form are not taken from a client.
 */
export function sanitizeComplaintFields(input: unknown, registeredDay?: number): ComplaintFields {
  const first = firstFieldError(complaintFieldErrors(input, registeredDay));
  if (first) throw new ComplaintError(first);
  const r = (input ?? {}) as Record<string, unknown>;
  const date = (v: unknown) => toEnglishDigits(text(v, 10));
  const meetingVerdict = MEETING_VERDICTS.find((v) => v.id === r.meetingVerdict)?.id ?? 'PENDING';
  const areas = COMPLAINT_AREAS.map((a) => a.id).filter((id) => (r.complaintAreas as unknown[]).includes(id));
  const committee = (Array.isArray(r.committee) ? r.committee : [])
    .map((m) => (m ?? {}) as Record<string, unknown>)
    .map((m) => ({ name: text(m.name, 100), role: text(m.role, 100) }))
    .filter((m) => m.name)
    .map((m) => (m.role ? m : { name: m.name }));

  const fields: ComplaintFields = {
    complainant: text(r.complainant, LIMITS.short),
    customerPhone: text(r.customerPhone, 60),
    customerFax: text(r.customerFax, 60),
    customerAddress: text(r.customerAddress, 400),
    receivedDateFa: date(r.receivedDateFa),
    customerLetterNo: text(r.customerLetterNo, 80),
    customerLetterDateFa: date(r.customerLetterDateFa),
    batchNo: text(r.batchNo, 80),
    productName: text(r.productName, LIMITS.short),
    shipmentDateFa: date(r.shipmentDateFa),
    complaintAreas: areas,
    otherArea: areas.includes('OTHER') ? text(r.otherArea, LIMITS.short) : '',
    description: text(r.description, LIMITS.long),
    meetingDateFa: date(r.meetingDateFa),
    committee,
    investigation: text(r.investigation, LIMITS.long),
    meetingVerdict,
    internalFormNo: text(r.internalFormNo, 80),
    internalFormDateFa: date(r.internalFormDateFa),
    // A complaint that is not valid has no corrective action
    replyLetterNo: text(r.replyLetterNo, 80),
    replyLetterDateFa: date(r.replyLetterDateFa),
    satisfactionFormDateFa: date(r.satisfactionFormDateFa),
  };
  const batchId = text(r.batchId, 80);
  if (batchId) fields.batchId = batchId;
  return fields;
}

/** "CMP-1405-007" */
export const formatComplaintNo = (shamsiYear: number, seq: number) => `CMP-${shamsiYear}-${String(seq).padStart(3, '0')}`;

/** Status of a complaint that is not closed, from what has been recorded on it */
export const openStatusOf = (fields: ComplaintFields): ComplaintStatus =>
  fields.meetingDateFa ||
  fields.committee?.length ||
  fields.investigation ||
  verdictOf(fields) !== 'PENDING' ||
  fields.internalFormNo ||
  // Complaints of the earlier form
  fields.rootCause ||
  (fields.decision && fields.decision !== 'PENDING')
    ? 'INVESTIGATING'
    : 'OPEN';

/**
 * Applies edited fields; a closed complaint is no longer edited. Fields of the earlier form that
 * the complaint has stay on it (they are not edited any more).
 */
export function applyComplaintUpdate(current: Complaint, fields: ComplaintFields): Complaint {
  if (current.status === 'CLOSED') throw new ComplaintError(`شکایت ${current.complaintNo} بسته شده است و قابل ویرایش نیست.`);
  const next: Complaint = { ...current, ...fields };
  if (!fields.batchId) delete next.batchId;
  return { ...next, status: openStatusOf(next) };
}

/** What the committee still has to record: its meeting, members, findings, verdict and the form */
function meetingMissing(c: ComplaintFields): string[] {
  const missing: string[] = [];
  if (!c.meetingDateFa) missing.push('تاریخ جلسه');
  if (!c.committee?.length) missing.push('اعضای کمیتهٔ بررسی شکایت');
  if (!c.investigation) missing.push('نتایج حاصل از بررسی شکایت');
  if (verdictOf(c) === 'PENDING') missing.push('نتیجه (شکایت وارد است / وارد نیست)');
  if (!c.internalFormNo) missing.push('شمارهٔ فرم شکایت');
  if (!c.internalFormDateFa) missing.push('تاریخ فرم شکایت');
  return missing;
}

function replyMissing(c: ComplaintFields): string[] {
  const missing: string[] = [];
  if (!c.replyLetterNo) missing.push('شمارهٔ نامهٔ پاسخ');
  if (!c.replyLetterDateFa) missing.push('تاریخ نامهٔ پاسخ');
  return missing;
}

/** What is still missing before a complaint can be closed; empty when it can be */
export const closeBlockers = (c: ComplaintFields): string[] => [...meetingMissing(c), ...replyMissing(c)];

/** Default days after which an open complaint is overdue: a customer is answered within a month */
export const COMPLAINT_OVERDUE_DAYS = 30;

export type ComplaintStep = 'MEETING' | 'REPLY' | 'CLOSE';

/**
 * The next step of an open complaint on its route, or null once closed: the committee's review
 * and the complaint form, then the reply letter,
 * then closing.
 */
export function complaintNextStep(c: ComplaintFields & { status?: ComplaintStatus }): { id: ComplaintStep; titleFa: string } | null {
  if (c.status === 'CLOSED') return null;
  if (meetingMissing(c).length) return { id: 'MEETING', titleFa: 'جلسهٔ کمیته و ثبت فرم شکایت' };
  if (replyMissing(c).length) return { id: 'REPLY', titleFa: 'نامهٔ پاسخ به مشتری' };
  return { id: 'CLOSE', titleFa: 'آمادهٔ بستن' };
}

/**
 * Closes a complaint once the committee has reviewed it and the customer is answered. The person who registered it does not close it (segregation of duties),
 * unless `allowSelf` (the administrator).
 */
export function closeComplaint(
  current: Complaint,
  note: string,
  closer: { name: string; userId?: string },
  atIso: string,
  allowSelf = false
): Complaint {
  if (current.status === 'CLOSED') throw new ComplaintError(`شکایت ${current.complaintNo} قبلاً بسته شده است.`);
  if (!note.trim()) throw new ComplaintError('جمع‌بندی بستن شکایت را وارد کنید.');
  const missing = closeBlockers(current);
  if (missing.length) throw new ComplaintError(`پیش از بستن شکایت این موارد را ثبت کنید: ${missing.join('، ')}.`);
  if (!allowSelf && closer.userId && closer.userId === current.registeredByUserId) {
    throw new ComplaintError('ثبت‌کنندهٔ شکایت نمی‌تواند خودش آن را ببندد؛ بستن با مدیر تضمین کیفیت یا معاونت کیفیت دیگری است.');
  }
  return {
    ...current,
    status: 'CLOSED',
    closedBy: closer.name,
    ...(closer.userId ? { closedByUserId: closer.userId } : {}),
    closedAtIso: atIso,
    closeNote: note.trim(),
  };
}

/** Days from receipt to closing, or to `today` (a day number) while open */
export function complaintDays(c: Complaint, today: number): number | null {
  const from = shamsiDayNumber(c.receivedDateFa);
  const closed = c.closedAtIso ? Date.parse(c.closedAtIso) : Number.NaN;
  // Closing day in Tehran time (UTC+3:30), on the same day numbering as shamsiDayNumber
  const to = c.status === 'CLOSED' ? (Number.isNaN(closed) ? null : Math.floor((closed + 3.5 * 3_600_000) / 86_400_000)) : today;
  return from === null || to === null ? null : Math.max(0, to - from);
}

/**
 * Open longer than `limit` days since it was received: the one definition of a late complaint for
 * the register, the inbox and the dashboard
 */
export function complaintOverdue(c: Complaint, today: number, limit: number): boolean {
  if (c.status === 'CLOSED') return false;
  const days = complaintDays(c, today);
  return days !== null && days > limit;
}

/** Filter of the complaints list: a status, valid complaints, or overdue ones; '' for all */
export type ComplaintListFilter = '' | ComplaintStatus | 'VALID' | 'OVERDUE';

export const inComplaintFilter = (c: Complaint, filter: ComplaintListFilter, today: number, limit: number): boolean =>
  filter === 'VALID' ? isValidComplaint(c) : filter === 'OVERDUE' ? complaintOverdue(c, today, limit) : !filter || c.status === filter;

/** Count of each filter of the complaints list */
export function complaintCounts(list: Complaint[], today: number, limit: number): Record<Exclude<ComplaintListFilter, ''>, number> {
  const c = { OPEN: 0, INVESTIGATING: 0, CLOSED: 0, VALID: 0, OVERDUE: 0 };
  for (const x of list) {
    c[x.status] += 1;
    if (isValidComplaint(x)) c.VALID += 1;
    if (complaintOverdue(x, today, limit)) c.OVERDUE += 1;
  }
  return c;
}

/** Order of the complaints list: open ones first, the longest waiting on top; closed ones as given */
export function complaintListOrder(a: Complaint, b: Complaint): number {
  const open = (c: Complaint) => (c.status === 'CLOSED' ? 1 : 0);
  const received = (c: Complaint) => shamsiDayNumber(c.receivedDateFa) ?? 0;
  return open(a) - open(b) || (open(a) === 0 ? received(a) - received(b) : 0);
}

/** Complaints about a batch */
export const complaintsOfBatch = (complaints: Complaint[], batchId: string) => complaints.filter((c) => c.batchId === batchId);

/** Complaints received between two day numbers (inclusive) */
export const complaintsReceivedIn = (complaints: Complaint[], from: number, to: number) =>
  complaints.filter((c) => {
    const d = shamsiDayNumber(c.receivedDateFa);
    return d !== null && d >= from && d <= to;
  });
