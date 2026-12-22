/**
 * The inbox ("کارتابل"): what is waiting for the signed-in user, derived from the catalog
 * and the open controlled copies. Each section is shown only to roles that can act on it.
 */
import type { Issuance } from './issuance';
import type { Permission, Role } from './permissions';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { needsReprocessIssue } from './qaReview';
import { awaitsArchive } from './batch';
import { retentionOf } from './retention';
import { YIELD_STATUS_FA } from './yield';
import { shamsiDayNumber } from './reportStats';
import { toPersianDigits } from '../utils/pagination';
import { closeBlockers, Complaint, complaintNextStep } from './complaint';
import { ChangeRequest, changeRequestNextStep } from './changeRequest';
import { DEFAULT_QUALITY_ALERT_DAYS, QualityAlertDays } from './qualityAlerts';

/** Start of a Shamsi day as an ISO time, for items that wait from a date (issue, destruction due) */
const shamsiIso = (fa: string | null | undefined): string | undefined => {
  const day = shamsiDayNumber(fa ?? undefined);
  return day === null ? undefined : new Date(day * 86_400_000).toISOString();
};

export type ActiveIssuance = Issuance & { requestedByMe: boolean };

export type InboxSectionId =
  | 'APPROVE_MBR'
  | 'APPROVE_REPRINT'
  | 'APPROVE_REPROCESS'
  | 'REVIEW_DEVIATION'
  | 'CLOSE_COMPLAINT'
  | 'ISSUE_REPROCESS'
  | 'COMPLAINT_FOLLOW_UP'
  | 'CHANGE_REQUEST_FOLLOW_UP'
  | 'PRINT'
  | 'EDIT_DRAFT'
  | 'AWAITING_RETURN'
  | 'AWAITING_ARCHIVE'
  | 'DESTRUCTION_DUE'
  | 'WAITING_ON_OTHERS';

export interface InboxItem {
  key: string;
  /** What the item opens in the workspace */
  target: { kind: 'MBR' | 'BATCH' | 'COMPLAINT' | 'CHANGE_REQUEST'; id: string };
  title: string;
  /** Batch number, MBR code/version, or the serial of a printed copy (OPP5081342-C01) */
  reference: string;
  unitId: string;
  detail: string;
  /** ISO time the item started waiting */
  sinceIso?: string;
  /** Pellet lot: its lot group (OPP508134), so the lots of one group are listed together */
  lotGroupNo?: string;
  /** Pellet lot: its number in the group (1 for OPP5081341), read from the batch, not the reference */
  lotIndex?: number;
}

export interface InboxSection {
  id: InboxSectionId;
  title: string;
  /** Verb on the item's button */
  action: string;
  items: InboxItem[];
}

const SECTION_META: Record<InboxSectionId, { title: string; action: string }> = {
  APPROVE_MBR: { title: 'MBR منتظر تأیید شما', action: 'بررسی و تأیید' },
  APPROVE_REPRINT: { title: 'درخواست چاپ مجدد منتظر تأیید شما', action: 'بررسی' },
  APPROVE_REPROCESS: { title: 'بچ ری‌پروسس منتظر تأیید شما', action: 'بررسی و تأیید' },
  REVIEW_DEVIATION: { title: 'انحراف / راندمان خارج از محدوده — منتظر بررسی شما', action: 'بررسی و تصمیم' },
  CLOSE_COMPLAINT: { title: 'شکایت مشتری آمادهٔ بستن — منتظر امضای شما', action: 'بررسی و بستن' },
  ISSUE_REPROCESS: { title: 'ری‌پروسس تصمیم‌گرفته‌شده — منتظر صدور', action: 'صدور ری‌پروسس' },
  COMPLAINT_FOLLOW_UP: { title: 'شکایت مشتری باز — گام بعدی', action: 'ادامهٔ رسیدگی' },
  CHANGE_REQUEST_FOLLOW_UP: { title: 'درخواست ایجاد / تغییر باز — گام بعدی', action: 'ادامهٔ درخواست' },
  PRINT: { title: 'آمادهٔ چاپ نسخهٔ کنترل‌شده', action: 'چاپ' },
  EDIT_DRAFT: { title: 'پیش‌نویس‌های در دست ویرایش', action: 'ادامهٔ ویرایش' },
  AWAITING_RETURN: { title: 'در تولید — منتظر برگشت', action: 'تحویل و تطبیق' },
  AWAITING_ARCHIVE: { title: 'برگشت‌داده‌شده — منتظر بایگانی', action: 'ثبت بایگانی' },
  DESTRUCTION_DUE: { title: 'سررسید امحای بچ‌رکورد (انقضا + یک سال)', action: 'ثبت امحا' },
  WAITING_ON_OTHERS: { title: 'منتظر اقدام دیگران', action: 'مشاهده' },
};

const QA_ROLES: Role[] = ['QA_MANAGER', 'QA_OFFICER', 'QUALITY_DEPUTY'];
const REGULATORY_ROLES: Role[] = ['REGULATORY_API_HEAD', 'REGULATORY_FP_HEAD', 'REGULATORY_EXPERT'];

/** Inbox sections in priority order; empty sections are left out */
export function buildInbox(input: {
  mbrs: MasterBatchRecord[];
  batches: BprProduct[];
  issuances: ActiveIssuance[];
  /** Customer complaints: open ones wait for their next step, complete ones for closing */
  complaints?: Complaint[];
  /** Change requests (form F.07.00): open ones wait for the QA decision, then their version or product */
  changeRequests?: ChangeRequest[];
  userId: string;
  /**
   * The account's roles: complaints are followed by the QA roles only, change requests
   * by QA and regulatory; without them (older callers), permissions alone decide
   */
  roles?: Role[];
  can: (permission: Permission) => boolean;
  /** Existing exceptions for other workflows; MBR and reprint approval always require another user */
  selfApproval?: boolean;
  /** Current time (ms), for the destruction due dates */
  now?: number;
}): InboxSection[] {
  const { mbrs, batches, issuances, complaints = [], changeRequests = [], userId, roles, can, selfApproval = false, now = Date.now() } = input;
  const hasRole = (list: Role[]) => !roles || roles.some((r) => list.includes(r));
  /** Quality records are QA's work, not the administrator's, whose account has every permission */
  const qa = hasRole(QA_ROLES);
  const changeWork = hasRole([...QA_ROLES, ...REGULATORY_ROLES]);
  const batchById = new Map(batches.map((b) => [b.id, b]));
  const mbrItem = (m: MasterBatchRecord, detail: string, sinceIso?: string): InboxItem => ({
    key: `mbr-${m.id}`,
    target: { kind: 'MBR', id: m.id },
    title: m.nameFa,
    reference: `${m.code} · v${m.version}`,
    unitId: m.unitId,
    detail,
    sinceIso,
  });
  const lastEntry = (m: MasterBatchRecord, action: MasterBatchRecord['history'][number]['action']) =>
    [...m.history].reverse().find((h) => h.action === action);

  const sections: Record<InboxSectionId, InboxItem[]> = {
    APPROVE_MBR: [],
    APPROVE_REPRINT: [],
    APPROVE_REPROCESS: [],
    REVIEW_DEVIATION: [],
    CLOSE_COMPLAINT: [],
    ISSUE_REPROCESS: [],
    PRINT: [],
    EDIT_DRAFT: [],
    AWAITING_RETURN: [],
    AWAITING_ARCHIVE: [],
    DESTRUCTION_DUE: [],
    // Quality records are followed over weeks: after the day-to-day work of production
    COMPLAINT_FOLLOW_UP: [],
    CHANGE_REQUEST_FOLLOW_UP: [],
    WAITING_ON_OTHERS: [],
  };

  for (const m of mbrs) {
    if (m.status === 'IN_REVIEW') {
      const submitted = lastEntry(m, 'SUBMITTED');
      const mine = submitted?.byUserId === userId;
      // The submitter cannot approve their own version (segregation of duties)
      if (can('mbr.approve') && submitted?.byUserId && !mine) {
        sections.APPROVE_MBR.push(mbrItem(m, `ارسال: ${submitted?.by ?? '—'}`, submitted?.atIso));
      } else if (mine || can('mbr.edit') || (!submitted?.byUserId && can('mbr.approve'))) {
        sections.WAITING_ON_OTHERS.push(mbrItem(m, submitted?.byUserId ? 'در انتظار تأیید فرد مستقل' : 'هویت ارسال‌کننده قابل احراز نیست؛ نیازمند تصمیم QA', submitted?.atIso));
      }
    } else if (m.status === 'DRAFT' && can('mbr.edit')) {
      const created = lastEntry(m, 'RETURNED_TO_DRAFT') ?? lastEntry(m, 'CREATED');
      const returned = created?.action === 'RETURNED_TO_DRAFT';
      sections.EDIT_DRAFT.push(
        mbrItem(m, returned ? `برگشت از بازبینی: ${created?.note ?? ''}` : m.changeReason, created?.atIso)
      );
    }
  }

  const batchItem = (key: string, b: BprProduct, reference: string, detail: string, sinceIso?: string): InboxItem => ({
    key,
    target: { kind: 'BATCH', id: b.id },
    title: b.nameFa,
    reference,
    unitId: b.unitId,
    detail,
    sinceIso,
    ...(b.lotGroupNo ? { lotGroupNo: b.lotGroupNo, ...(b.lotIndex ? { lotIndex: b.lotIndex } : {}) } : {}),
  });

  const batchesWithCopy = new Set<string>();
  for (const i of issuances) {
    const b = batchById.get(i.batchId);
    if (!b) continue;
    if (i.status === 'ISSUED') batchesWithCopy.add(b.id);
    const pages = i.pages ? `صفحات ${i.pages.map((n) => n.toLocaleString('fa-IR')).join('، ')}` : 'کل سند';
    if (i.status === 'REQUESTED') {
      // The requester cannot approve their own reprint, regardless of roles.
      if (can('issuance.approve') && !i.requestedByMe) {
        sections.APPROVE_REPRINT.push(
          batchItem(`iss-${i.id}`, b, i.serial, `${pages} — ${i.reason ?? ''} (${i.requestedBy})`, i.requestedAt)
        );
      } else if (i.requestedByMe) {
        sections.WAITING_ON_OTHERS.push(
          batchItem(`iss-${i.id}`, b, i.serial, `چاپ مجدد ${pages} — در انتظار تأیید فرد مستقل`, i.requestedAt)
        );
      }
    } else if ((i.status === 'APPROVED' || (i.status === 'FAILED' && i.kind === 'REPRINT' && i.approvedAt)) && can('document.print')) {
      sections.PRINT.push(
        batchItem(`iss-${i.id}`, b, i.serial, `چاپ مجدد تأییدشده (${pages})`, i.approvedAt ?? i.requestedAt)
      );
    } else if (i.status === 'ISSUED' && i.pages === null && b.status === 'IN_PROGRESS') {
      // Everyone follows copies in production; QA records the return
      sections.AWAITING_RETURN.push(
        batchItem(`iss-${i.id}`, b, i.serial, `چاپ: ${i.printedBy ?? '—'}`, i.printedAt ?? undefined)
      );
    }
  }

  for (const b of batches) {
    const approval = b.reprocessApproval;
    if (approval?.status !== 'PENDING') continue;
    const detail = `از بچ ${b.parentBatchNo ?? '—'} — ${b.reprocessReason ?? ''} (${approval.requestedBy})`;
    // The requester cannot approve their own reprocess (segregation of duties)
    if (can('mbr.approve') && (approval.requestedByUserId !== userId || selfApproval)) {
      sections.APPROVE_REPROCESS.push(batchItem(`rp-${b.id}`, b, b.batchNo, detail, approval.requestedAtIso));
    } else if (approval.requestedByUserId === userId) {
      sections.WAITING_ON_OTHERS.push(batchItem(`rp-${b.id}`, b, b.batchNo, `ری‌پروسس — در انتظار تأیید مدیر QA`, approval.requestedAtIso));
    }
  }

  for (const b of batches) {
    const review = b.qaReview;
    if (review?.status === 'PENDING') {
      const detail = [
        b.hasDeviation ? `انحراف${b.deviationFormNo ? ` (فرم ${b.deviationFormNo})` : ''}` : '',
        b.yieldPercent !== undefined ? `راندمان ${b.yieldPercent.toLocaleString('fa-IR')}٪${b.yieldStatus ? `، ${YIELD_STATUS_FA[b.yieldStatus]}` : ''}` : '',
      ]
        .filter(Boolean)
        .join(' — ');
      const recordedByMe = !!b.returnCheck?.byUserId && b.returnCheck.byUserId === userId;
      // The person who recorded the return does not review it (segregation of duties)
      if (can('deviation.review') && (!recordedByMe || selfApproval)) {
        sections.REVIEW_DEVIATION.push(
          batchItem(`qa-${b.id}`, b, b.batchNo, `${detail} (ثبت: ${b.returnCheck?.byName ?? '—'})`, review.requestedAtIso)
        );
      } else if (recordedByMe) {
        sections.WAITING_ON_OTHERS.push(batchItem(`qa-${b.id}`, b, b.batchNo, `${detail} — در انتظار بررسی مدیر QA`, review.requestedAtIso));
      }
    } else if (needsReprocessIssue(b) && can('batch.issue')) {
      sections.ISSUE_REPROCESS.push(
        batchItem(`qa-${b.id}`, b, b.batchNo, `تصمیم QA: ${review?.note ?? ''} (${review?.decidedBy ?? '—'})`, review?.decidedAtIso)
      );
    }
  }

  // Returned records whose QA decision is done wait for their archive date; archived records
  // whose retention ended (expiry + one year), for their destruction
  if (can('batch.track')) {
    const today = Math.floor(now / 86_400_000);
    for (const b of batches) {
      if (b.isSpecimen || !awaitsArchive(b)) continue;
      const detail = `برگشت: ${b.returnDateFa || '—'}${b.expiryDateFa ? '' : ' — تاریخ انقضا ثبت نشده'}`;
      sections.AWAITING_ARCHIVE.push(batchItem(`ar-${b.id}`, b, b.batchNo, detail, shamsiIso(b.returnDateFa)));
    }
    for (const b of batches) {
      const retention = retentionOf(b, today);
      if (retention.state !== 'DUE') continue;
      sections.DESTRUCTION_DUE.push(
        batchItem(`ds-${b.id}`, b, b.batchNo, `انقضا: ${b.expiryDateFa} — سررسید امحا: ${retention.dueDateFa}`, shamsiIso(retention.dueDateFa))
      );
    }
  }

  if (can('document.print')) {
    for (const b of batches) {
      if (b.status !== 'IN_PROGRESS' || batchesWithCopy.has(b.id) || b.reprocessApproval?.status === 'PENDING') continue;
      // Waiting since the batch was issued: the oldest unprinted batch comes first
      sections.PRINT.push(batchItem(`batch-${b.id}`, b, b.batchNo, `صدور: ${b.issueDateFa}`, shamsiIso(b.issueDateFa)));
    }
  }

  // Customer complaints (GMP chapter 8): QA follows each open one to its next step; once nothing is
  // missing, the QA manager or quality deputy closes it (not the person who registered it)
  for (const c of complaints) {
    const step = complaintNextStep(c);
    if (!step || !qa) continue;
    const item: InboxItem = {
      key: `cmp-${c.id}`,
      target: { kind: 'COMPLAINT', id: c.id },
      title: c.productName || 'شکایت مشتری',
      reference: c.complaintNo,
      unitId: (c.batchId && batchById.get(c.batchId)?.unitId) || '',
      detail: `${c.complainant}${c.batchNo ? ` — بچ ${c.batchNo}` : ''} — گام بعدی: ${step.titleFa}`,
      sinceIso: shamsiIso(c.receivedDateFa),
    };
    const ready = closeBlockers(c).length === 0;
    const mine = !!c.registeredByUserId && c.registeredByUserId === userId;
    if (ready && can('complaint.close') && (!mine || selfApproval)) sections.CLOSE_COMPLAINT.push(item);
    else if (ready && can('complaint.manage')) sections.WAITING_ON_OTHERS.push({ ...item, detail: `${c.complainant} — آمادهٔ بستن، در انتظار امضای مدیر تضمین کیفیت` });
    else if (!ready && can('complaint.manage')) sections.COMPLAINT_FOLLOW_UP.push(item);
  }

  // Change requests: QA records the decision (or the coordination meeting) and the renewals and
  // deletions done; drafters open the version or the product an approved request asks for. A
  // version in progress is followed as a draft.
  for (const r of changeRequests) {
    const step = changeRequestNextStep(r);
    if (!step || step.id === 'APPROVE_VERSION' || !changeWork) continue;
    const mayAct = step.id === 'OPEN_VERSION' || step.id === 'CREATE_PRODUCT' ? can('mbr.edit') : can('changeRequest.manage');
    if (!mayAct) continue;
    sections.CHANGE_REQUEST_FOLLOW_UP.push({
      key: `cr-${r.id}`,
      target: { kind: 'CHANGE_REQUEST', id: r.id },
      // The product's name says what the request is about; the name on the form when it has none
      title: mbrs.find((m) => m.productId === (r.productId ?? r.createdProductId))?.nameFa ?? r.documentName,
      reference: r.requestNo,
      unitId: (r.productId && mbrs.find((m) => m.productId === r.productId)?.unitId) || '',
      detail: `واحد ${r.requestingUnit} — گام بعدی: ${step.titleFa}`,
      sinceIso: r.registeredAtIso,
    });
  }

  // Oldest first: what has waited longest is most urgent
  const byAge = (a: InboxItem, b: InboxItem) => (a.sinceIso ?? '9').localeCompare(b.sinceIso ?? '9');
  return (Object.keys(sections) as InboxSectionId[])
    .filter((id) => sections[id].length > 0)
    .map((id) => ({
      id,
      ...SECTION_META[id],
      ...(id === 'AWAITING_RETURN' && !can('batch.track') ? { action: 'مشاهده' } : {}),
      items: [...sections[id]].sort(byAge),
    }));
}

/** Whole days between an ISO time and now (for "waiting N days") */
export function daysSince(iso: string | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86_400_000));
}

/** Days after which a waiting item is highlighted */
export const OVERDUE_DAYS: Partial<Record<InboxSectionId, number>> = {
  APPROVE_MBR: 3,
  APPROVE_REPRINT: 1,
  APPROVE_REPROCESS: 1,
  REVIEW_DEVIATION: 3,
  ISSUE_REPROCESS: 3,
  PRINT: 2,
  AWAITING_RETURN: 14,
  AWAITING_ARCHIVE: 14,
  DESTRUCTION_DUE: 30,
};

/**
 * Days after which an item of the section counts as overdue: the alert limit for copies in
 * production, and the quality registers' limits («بیش از N روز», so from day N + 1)
 */
export const overdueAfterOf = (id: InboxSectionId, stageAlertDays?: number, quality: QualityAlertDays = DEFAULT_QUALITY_ALERT_DAYS) => {
  if ((id === 'AWAITING_RETURN' || id === 'AWAITING_ARCHIVE') && stageAlertDays) return stageAlertDays;
  if (id === 'CLOSE_COMPLAINT' || id === 'COMPLAINT_FOLLOW_UP') return quality.complaint + 1;
  if (id === 'CHANGE_REQUEST_FOLLOW_UP') return quality.changeRequest + 1;
  return OVERDUE_DAYS[id];
};
export const isOverdue = (item: InboxItem, after: number | undefined, now = Date.now()) => {
  const days = daysSince(item.sinceIso, now);
  return after !== undefined && days !== null && days >= after;
};
/** How many items of a section are late */
export const lateIn = (s: InboxSection, stageAlertDays?: number, quality?: QualityAlertDays, now = Date.now()) =>
  s.items.filter((i) => isOverdue(i, overdueAfterOf(s.id, stageAlertDays, quality), now)).length;

/** Sections with the most late items first; what waits on others always last */
export function orderInboxSections(sections: InboxSection[], stageAlertDays?: number, quality?: QualityAlertDays, now = Date.now()): InboxSection[] {
  return [...sections].sort(
    (a, b) =>
      Number(a.id === 'WAITING_ON_OTHERS') - Number(b.id === 'WAITING_ON_OTHERS') ||
      lateIn(b, stageAlertDays, quality, now) - lateIn(a, stageAlertDays, quality, now)
  );
}

/**
 * Rows of a section: each item on its own, except pellet lots of one group, which share a row at
 * the place of the group's first lot, in lot number order.
 */
export function inboxRows(items: InboxItem[]): InboxItem[][] {
  const rows: InboxItem[][] = [];
  const groups = new Map<string, InboxItem[]>();
  for (const item of items) {
    if (!item.lotGroupNo) {
      rows.push([item]);
      continue;
    }
    const row = groups.get(item.lotGroupNo);
    if (row) row.push(item);
    else {
      const fresh = [item];
      groups.set(item.lotGroupNo, fresh);
      rows.push(fresh);
    }
  }
  for (const row of groups.values()) row.sort((a, b) => (a.lotIndex ?? 0) - (b.lotIndex ?? 0) || a.reference.localeCompare(b.reference));
  return rows;
}

/** Show the work that has waited longest first, keeping the lots of a group together. */
export function prioritizedInboxRows(items: InboxItem[], overdueAfter: number | undefined, now = Date.now()): InboxItem[][] {
  return inboxRows(items)
    .map((row, index) => ({
      row,
      index,
      late: row.some((item) => isOverdue(item, overdueAfter, now)),
      days: Math.max(-1, ...row.map((item) => daysSince(item.sinceIso, now) ?? -1)),
    }))
    .sort((a, b) => Number(b.late) - Number(a.late) || b.days - a.days || a.index - b.index)
    .map(({ row }) => row);
}
