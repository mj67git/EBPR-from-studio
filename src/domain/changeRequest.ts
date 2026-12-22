/**
 * Batch record change requests: the paper "request to create / change / renew / delete a
 * document" form (TEM-QA-SOP-001/F.07.00), registered by QA from the form a production unit
 * sends. Each form covers one product. A new product or a new MBR version is opened only on an
 * approved request, and the request completes when that version is approved.
 */
import { parseShamsiString, toEnglishDigits } from '../utils/shamsiDate';
import { FieldErrors, firstFieldError } from './fieldErrors';
import { MbrWorkflowError } from './mbr';

export type ChangeRequestType = 'CREATE' | 'CHANGE' | 'RENEW' | 'DELETE';
/** Decision of the QA manager written on the form */
export type ChangeRequestDecision = 'PENDING' | 'APPROVED' | 'REJECTED' | 'MEETING';
/**
 * OPEN: registered, no draft yet. IN_PROGRESS: a draft version is open on it. COMPLETED: the
 * version was approved (or, for renew / delete, QA closed it). REJECTED / CANCELLED: closed
 * without a change.
 */
export type ChangeRequestStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';

export const CHANGE_REQUEST_TYPES: Array<{ id: ChangeRequestType; titleFa: string }> = [
  { id: 'CREATE', titleFa: 'درخواست ایجاد' },
  { id: 'CHANGE', titleFa: 'درخواست تغییر' },
  { id: 'RENEW', titleFa: 'درخواست تمدید' },
  { id: 'DELETE', titleFa: 'درخواست حذف' },
];

export const CHANGE_REQUEST_DECISIONS: Array<{ id: ChangeRequestDecision; titleFa: string }> = [
  { id: 'PENDING', titleFa: 'در انتظار تصمیم' },
  { id: 'APPROVED', titleFa: 'تصویب' },
  { id: 'REJECTED', titleFa: 'عدم تصویب' },
  { id: 'MEETING', titleFa: 'تشکیل جلسه هماهنگی' },
];

export const CHANGE_REQUEST_STATUS_FA: Record<ChangeRequestStatus, string> = {
  OPEN: 'ثبت‌شده',
  IN_PROGRESS: 'در حال اجرا',
  COMPLETED: 'اجراشده',
  REJECTED: 'ردشده',
  CANCELLED: 'لغوشده',
};

/** Fields copied from the paper form */
export interface ChangeRequestFields {
  /** Date on the form, Shamsi "1405/08/04" */
  formDate: string;
  requestType: ChangeRequestType;
  requestingUnit: string;
  /** Existing product the request is about (all types but CREATE) */
  productId?: string;
  /** Document name on the form: the batch record's product name */
  documentName: string;
  documentCode: string;
  reason: string;
  /** Manager of the requesting unit who signed the form */
  requesterManager: string;
  qaDecision: ChangeRequestDecision;
  meetingResults: string;
  affectedDocuments: string;
  actionsTaken: string;
}

export interface ChangeRequest extends ChangeRequestFields {
  id: string;
  /** Number assigned at registration, written on the paper form: CR-1405-001 */
  requestNo: string;
  status: ChangeRequestStatus;
  /** Version opened on this request */
  mbrId?: string;
  mbrVersion?: number;
  /** Product created on a CREATE request */
  createdProductId?: string;
  registeredBy: string;
  registeredAtIso: string;
  closedAtIso?: string;
  closeNote?: string;
  rowVersion?: number;
}

/** A rule of the change request workflow was broken (answered as 422, like MBR workflow errors) */
export class ChangeRequestError extends MbrWorkflowError {}

const LIMITS = { short: 200, long: 4000 };
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Reads and checks the form fields sent by a client; throws ChangeRequestError when invalid */
/** A form field a change request check can point at */
export type ChangeRequestField = 'formDate' | 'requestType' | 'productId' | 'requestingUnit' | 'documentName' | 'reason';

/**
 * Every problem in the fields sent by a client, by field, in the order of the form, so the form
 * can show each one next to its field at once. Empty when the fields can be saved.
 */
export function changeRequestFieldErrors(input: unknown): FieldErrors<ChangeRequestField> {
  const r = (input ?? {}) as Record<string, unknown>;
  const e: FieldErrors<ChangeRequestField> = {};
  const requestType = CHANGE_REQUEST_TYPES.find((t) => t.id === r.requestType)?.id;
  if (!parseShamsiString(toEnglishDigits(text(r.formDate, 10)))) e.formDate = 'تاریخ فرم را به‌صورت شمسی وارد کنید.';
  if (!text(r.requestingUnit, LIMITS.short)) e.requestingUnit = 'واحد درخواست‌کننده را وارد کنید.';
  if (!requestType) e.requestType = 'نوع درخواست (ایجاد / تغییر / تمدید / حذف) را انتخاب کنید.';
  else if (requestType !== 'CREATE' && !text(r.productId, 80)) e.productId = 'محصولی که درخواست مربوط به آن است را انتخاب کنید.';
  if (!text(r.documentName, LIMITS.short)) e.documentName = 'نام مدرک (نام محصول) را وارد کنید.';
  if (!text(r.reason, LIMITS.long)) e.reason = 'دلیل تغییر / ایجاد / حذف را وارد کنید.';
  return e;
}

export function sanitizeChangeRequestFields(input: unknown): ChangeRequestFields {
  const first = firstFieldError(changeRequestFieldErrors(input));
  if (first) throw new ChangeRequestError(first);
  const r = (input ?? {}) as Record<string, unknown>;
  const requestType = CHANGE_REQUEST_TYPES.find((t) => t.id === r.requestType)!.id;
  const qaDecision = CHANGE_REQUEST_DECISIONS.find((d) => d.id === r.qaDecision)?.id ?? 'PENDING';
  const fields: ChangeRequestFields = {
    formDate: toEnglishDigits(text(r.formDate, 10)),
    requestType,
    requestingUnit: text(r.requestingUnit, LIMITS.short),
    documentName: text(r.documentName, LIMITS.short),
    documentCode: text(r.documentCode, 80),
    reason: text(r.reason, LIMITS.long),
    requesterManager: text(r.requesterManager, LIMITS.short),
    qaDecision,
    meetingResults: text(r.meetingResults, LIMITS.long),
    affectedDocuments: text(r.affectedDocuments, LIMITS.long),
    actionsTaken: text(r.actionsTaken, LIMITS.long),
  };
  if (requestType !== 'CREATE') fields.productId = text(r.productId, 80);
  return fields;
}

/** "CR-1405-007" */
/**
 * The next step of a request still being worked on, or null once it is closed: the QA decision
 * (or the coordination meeting), then the version or product opened on it (or, for renew and
 * delete, recording that it was done), then the approval of that version.
 */
export function changeRequestNextStep(
  r: Pick<ChangeRequest, 'status' | 'qaDecision' | 'requestType' | 'mbrVersion'>
): { id: 'DECIDE' | 'OPEN_VERSION' | 'CREATE_PRODUCT' | 'RECORD_DONE' | 'APPROVE_VERSION'; titleFa: string } | null {
  if (r.status === 'IN_PROGRESS') return { id: 'APPROVE_VERSION', titleFa: `تکمیل و تأیید نسخهٔ ${r.mbrVersion ? r.mbrVersion.toLocaleString('fa-IR') : 'جدید'}` };
  if (r.status !== 'OPEN') return null;
  if (r.qaDecision === 'PENDING') return { id: 'DECIDE', titleFa: 'تصمیم مدیر تضمین کیفیت' };
  if (r.qaDecision === 'MEETING') return { id: 'DECIDE', titleFa: 'جلسهٔ هماهنگی و تصمیم' };
  if (r.qaDecision !== 'APPROVED') return null;
  if (r.requestType === 'CHANGE') return { id: 'OPEN_VERSION', titleFa: 'باز کردن نسخهٔ جدید' };
  if (r.requestType === 'CREATE') return { id: 'CREATE_PRODUCT', titleFa: 'تعریف محصول جدید' };
  return { id: 'RECORD_DONE', titleFa: 'ثبت انجام درخواست' };
}

export const formatRequestNo = (shamsiYear: number, seq: number) => `CR-${shamsiYear}-${String(seq).padStart(3, '0')}`;

/** Status after the decision changes on a request that has no version yet */
export function statusForDecision(current: ChangeRequestStatus, decision: ChangeRequestDecision): ChangeRequestStatus {
  if (current !== 'OPEN' && current !== 'REJECTED') return current;
  return decision === 'REJECTED' ? 'REJECTED' : 'OPEN';
}

/**
 * Checks that a request can open a draft: approved, nothing open on it yet, and of the right
 * kind for the product (CREATE for a new product, CHANGE for a new version of that product).
 */
export function assertUsableForDraft(
  request: ChangeRequest,
  target: { kind: 'NEW' } | { kind: 'VERSION'; productId: string }
): void {
  const no = request.requestNo;
  if (request.status !== 'OPEN') {
    throw new ChangeRequestError(`درخواست ${no} در وضعیت «${CHANGE_REQUEST_STATUS_FA[request.status]}» است و نسخه جدیدی روی آن باز نمی‌شود.`);
  }
  if (request.qaDecision !== 'APPROVED') {
    throw new ChangeRequestError(`درخواست ${no} هنوز توسط مدیر تضمین کیفیت تصویب نشده است.`);
  }
  if (target.kind === 'NEW' && request.requestType !== 'CREATE') {
    throw new ChangeRequestError(`برای تعریف محصول جدید، درخواست باید از نوع «ایجاد» باشد (${no}).`);
  }
  if (target.kind === 'VERSION') {
    if (request.requestType !== 'CHANGE') {
      throw new ChangeRequestError(`برای نسخه جدید، درخواست باید از نوع «تغییر» باشد (${no}).`);
    }
    if (request.productId !== target.productId) {
      throw new ChangeRequestError(`درخواست ${no} مربوط به محصول دیگری است.`);
    }
  }
}

/** Requests a draft can be opened on, for a new product or for a given product */
export function usableRequests(
  requests: ChangeRequest[],
  target: { kind: 'NEW' } | { kind: 'VERSION'; productId: string }
): ChangeRequest[] {
  return requests.filter((r) => {
    try {
      assertUsableForDraft(r, target);
      return true;
    } catch {
      return false;
    }
  });
}

/** The reason recorded on a version opened on a request */
export const versionReasonOf = (request: ChangeRequest) => `${request.requestNo}: ${request.reason}`;

/**
 * Applies edited form fields. Closed requests keep everything but the follow-up fields; once a
 * version is open, the request type, product and approval stay as they are.
 */
export function applyChangeRequestUpdate(current: ChangeRequest, fields: ChangeRequestFields): ChangeRequest {
  if (current.status === 'COMPLETED' || current.status === 'CANCELLED') {
    return { ...current, affectedDocuments: fields.affectedDocuments, actionsTaken: fields.actionsTaken };
  }
  if (current.status === 'IN_PROGRESS') {
    if (fields.requestType !== current.requestType || (fields.productId ?? '') !== (current.productId ?? '')) {
      throw new ChangeRequestError('پس از باز شدن نسخه روی این درخواست، نوع درخواست و محصول قابل تغییر نیست.');
    }
    if (fields.qaDecision !== 'APPROVED') {
      throw new ChangeRequestError('روی این درخواست نسخه باز شده است؛ برای تغییر تصمیم، ابتدا پیش‌نویس را حذف کنید.');
    }
    return { ...current, ...fields };
  }
  return { ...current, ...fields, productId: fields.productId, status: statusForDecision(current.status, fields.qaDecision) };
}

/**
 * Closes a request by hand: a renew / delete request once its actions are done, or any request
 * without an open version that will not go ahead.
 */
export function closeChangeRequest(
  current: ChangeRequest,
  outcome: 'COMPLETED' | 'CANCELLED',
  note: string,
  atIso: string
): ChangeRequest {
  if (!note.trim()) throw new ChangeRequestError(outcome === 'CANCELLED' ? 'دلیل لغو درخواست را وارد کنید.' : 'اقدامات انجام‌شده را وارد کنید.');
  if (current.status !== 'OPEN') {
    throw new ChangeRequestError(`درخواست ${current.requestNo} در وضعیت «${CHANGE_REQUEST_STATUS_FA[current.status]}» است و قابل بستن نیست.`);
  }
  if (outcome === 'COMPLETED') {
    if (current.requestType === 'CREATE' || current.requestType === 'CHANGE') {
      throw new ChangeRequestError('درخواست ایجاد یا تغییر با تأیید نسخه بچ‌رکورد مربوط به آن خودکار بسته می‌شود.');
    }
    if (current.qaDecision !== 'APPROVED') throw new ChangeRequestError(`درخواست ${current.requestNo} تصویب نشده است.`);
  }
  return { ...current, status: outcome, closedAtIso: atIso, closeNote: note.trim() };
}
