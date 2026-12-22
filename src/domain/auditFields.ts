/**
 * Persian names of the fields the audit trail records changes of, so a reviewer reads «تاریخ فرم
 * CAPA» rather than `capaDateFa`. A path the lists do not know (the inside of an MBR's content) is
 * shown as recorded; the screen keeps the recorded path in a hint either way.
 */
import { CHANGE_REQUEST_DECISIONS, CHANGE_REQUEST_STATUS_FA, CHANGE_REQUEST_TYPES } from './changeRequest';
import { COMPLAINT_STATUS_FA, MEETING_VERDICTS } from './complaint';
import { ROLE_LABELS_FA, type Role } from './permissions';

/** Fields shared by several records */
const COMMON: Record<string, string> = {
  status: 'وضعیت',
  reason: 'دلیل',
  batchNo: 'شمارهٔ بچ',
  productName: 'نام محصول',
  productId: 'محصول',
  code: 'کد',
  version: 'نسخه',
  username: 'نام کاربری',
  formDateFa: 'تاریخ فرم',
  closeNote: 'جمع‌بندی بستن',
  closedAtIso: 'زمان بستن',
  closedBy: 'بسته‌شده توسط',
  // The whole form, recorded at registration
  capa: 'مقادیر ثبت‌شده',
  complaint: 'مقادیر ثبت‌شده',
  request: 'مقادیر ثبت‌شده',
};

const BY_ENTITY: Record<string, Record<string, string>> = {
  COMPLAINT: {
    complaintNo: 'شمارهٔ شکایت',
    complainant: 'نام شرکت (مشتری)',
    customerPhone: 'تلفن مشتری',
    customerFax: 'فاکس مشتری',
    customerAddress: 'آدرس مشتری',
    receivedDateFa: 'تاریخ دریافت شکایت',
    customerLetterNo: 'شمارهٔ نامهٔ مشتری',
    customerLetterDateFa: 'تاریخ نامهٔ مشتری',
    batchId: 'بچ مربوط',
    shipmentDateFa: 'تاریخ ارسال محموله',
    complaintAreas: 'زمینهٔ شکایت',
    otherArea: 'سایر زمینه‌ها',
    description: 'شرح شکایت',
    meetingDateFa: 'تاریخ جلسهٔ کمیته',
    committee: 'اعضای کمیته',
    investigation: 'نتایج بررسی شکایت',
    meetingVerdict: 'نتیجه (وارد است / نیست)',
    internalFormNo: 'شمارهٔ فرم شکایت',
    internalFormDateFa: 'تاریخ فرم شکایت',
    capaNo: 'شمارهٔ فرم CAPA',
    capaDateFa: 'تاریخ فرم CAPA',
    replyLetterNo: 'شمارهٔ نامهٔ پاسخ',
    replyLetterDateFa: 'تاریخ نامهٔ پاسخ',
    satisfactionFormDateFa: 'تاریخ فرم ارزیابی رضایت',
  },
  CAPA: {
    capaNo: 'شمارهٔ CAPA',
    initiatedBy: 'شروع‌کنندهٔ اقدامات',
    department: 'واحد',
    sources: 'منشأ (درخواست شده به دلیل)',
    otherSource: 'منشأ دیگر',
    nonConformity: 'شرح عدم انطباق',
    rootCause: 'آنالیز علل ریشه‌ای',
    actions: 'برنامهٔ اقدام',
    description: 'شرح اقدام',
    responsible: 'مسئول انجام',
    dueDateFa: 'تاریخ انجام',
    recheckDateFa: 'تاریخ بررسی مجدد',
    recheckStatus: 'وضعیت بررسی مجدد',
    remarks: 'توضیحات',
    effectivenessDateFa: 'تاریخ ارزیابی اثربخشی',
    effective: 'اثربخش بودن اقدامات',
    eliminated: 'حذف عدم انطباق',
    newCapaNo: 'کد CAPA جدید',
    documentsChanged: 'تغییر مدارک',
    relatedDocumentNo: 'کد مدرک مربوطه',
    applicableElsewhere: 'قابلیت تعمیم',
  },
  CHANGE_REQUEST: {
    requestNo: 'شمارهٔ درخواست',
    formDate: 'تاریخ فرم',
    requestType: 'نوع درخواست',
    requestingUnit: 'واحد درخواست‌کننده',
    documentName: 'نام مدرک',
    documentCode: 'کد مدرک',
    requesterManager: 'مدیر واحد درخواست‌کننده',
    qaDecision: 'تصمیم مدیر تضمین کیفیت',
    meetingResults: 'نتایج جلسهٔ هماهنگی',
    affectedDocuments: 'مدارک تأثیرگرفته',
    actionsTaken: 'اقدامات انجام‌شده',
    mbrId: 'نسخهٔ باز شده',
    mbrVersion: 'شمارهٔ نسخه',
  },
  BATCH: {
    issueDateFa: 'تاریخ صدور',
    issueDateEn: 'تاریخ صدور (میلادی)',
    permissionDateFa: 'تاریخ مجوز',
    shamsiYear: 'سال',
    returnDateFa: 'تاریخ برگشت',
    archiveDateFa: 'تاریخ بایگانی',
    expiryDateFa: 'تاریخ انقضا',
    hasDeviation: 'انحراف',
    deviationDescription: 'شرح انحراف',
    deviationFormNo: 'شمارهٔ فرم انحراف',
    isReprocessed: 'ری‌پروسس',
    reprocessReason: 'دلیل ری‌پروسس',
    yieldPercent: 'راندمان نهایی',
    yieldStatus: 'وضعیت راندمان',
  },
  USER: {
    fullName: 'نام و نام خانوادگی',
    jobTitle: 'سمت سازمانی',
    roles: 'نقش‌ها',
    isActive: 'حساب فعال',
  },
};

/**
 * Entries of the former CAPA register stay in the audit trail (it is never changed); their states
 * and sources are still said in words
 */
const CAPA_STATUS_FA: Record<string, string> = { OPEN: 'باز', IN_PROGRESS: 'در حال انجام', CLOSED: 'بسته‌شده' };
const CAPA_SOURCE_FA: Record<string, string> = {
  DEVIATION: 'فرم انحراف',
  INTERNAL_AUDIT: 'ممیزی داخلی',
  MARKET_COMPLAINT: 'شکایت بازار',
  OOS: 'فرم نتیجهٔ خارج از حد مجاز',
  EXTERNAL_AUDIT: 'ممیزی خارجی',
  APR: 'بررسی سالانهٔ محصول',
  OOT: 'فرم نتیجهٔ خارج از روال',
  MANAGEMENT: 'دغدغهٔ مدیریتی',
  OTHER: 'سایر',
};

/** Inside one row of a CAPA's action plan, «status» is whether that action was done */
const IN_CAPA_ACTION: Record<string, string> = { status: 'وضعیت انجام' };

const name = (entityType: string, key: string, parent?: string) =>
  (entityType === 'CAPA' && parent === 'actions' ? IN_CAPA_ACTION[key] : undefined) ?? BY_ENTITY[entityType]?.[key] ?? COMMON[key];

/** «actions[act-1].status» → «برنامهٔ اقدام (act-1): وضعیت انجام»; a path not all known stays as it is */
export function auditFieldFa(entityType: string, path: string): string {
  const parts = path.split('.');
  const named: string[] = [];
  let parent: string | undefined;
  for (const part of parts) {
    const m = /^([^[]+)(?:\[([^\]]+)\])?$/.exec(part);
    const label = m ? name(entityType, m[1], parent) : undefined;
    if (!m || !label) return path;
    named.push(m[2] ? `${label} (${m[2]})` : label);
    parent = m[1];
  }
  return named.join(': ');
}

/** A value said in words where the raw form says little (sources, roles, yes / no); null otherwise */
const YES_NO_OK: Record<string, string> = { YES: 'بله', NO: 'خیر', OK: 'ok', NOT_OK: 'Not ok' };
const STATUS_FA: Record<string, Record<string, string>> = {
  CAPA: CAPA_STATUS_FA,
  COMPLAINT: COMPLAINT_STATUS_FA,
  CHANGE_REQUEST: CHANGE_REQUEST_STATUS_FA,
};
const title = (list: Array<{ id: string; titleFa: string }>, id: unknown) => list.find((x) => x.id === id)?.titleFa ?? null;

export function auditValueFa(entityType: string, key: string, value: unknown): string | null {
  if (typeof value === 'boolean') return value ? 'بله' : 'خیر';
  if (typeof value === 'string' && YES_NO_OK[value]) return YES_NO_OK[value];
  if (key === 'status' && typeof value === 'string' && STATUS_FA[entityType]?.[value]) return STATUS_FA[entityType][value];
  if (key === 'meetingVerdict') return title(MEETING_VERDICTS, value);
  if (key === 'qaDecision') return title(CHANGE_REQUEST_DECISIONS, value);
  if (key === 'requestType') return title(CHANGE_REQUEST_TYPES, value);
  if (entityType === 'CAPA' && key === 'sources' && Array.isArray(value)) {
    const said = (value as Array<{ kind?: string; ref?: string }>).map((s) => {
      const title = CAPA_SOURCE_FA[String(s?.kind)] ?? String(s?.kind);
      return s?.ref ? `${title} (${s.ref})` : title;
    });
    return said.join('، ') || '—';
  }
  if (key === 'roles' && Array.isArray(value)) return value.map((r) => ROLE_LABELS_FA[r as Role] ?? String(r)).join('، ');
  return null;
}
