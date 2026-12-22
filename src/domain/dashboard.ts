/**
 * Figures of the management dashboard (#/): where the batch records stand in their lifecycle, and
 * the period's customer complaints, change requests, retention and audit trail, month by
 * month. Pure functions: the page passes the records, the period's months and today (a day number,
 * as `shamsiDayNumber` gives them). Each figure says what it counts, so a card can state its basis.
 */
import type { BprProduct, MasterBatchRecord, ProductionUnitId } from '../types/bpr';
import { isoDay, MonthBucket, retentionCounts } from './reportSeries';
import { shamsiDayNumber } from './reportStats';
import type { FirstPrints } from './issuance';
import { MonitorStage, monitorBatches } from './monitoring';
import { retentionOf } from './retention';
import { COMPLAINT_AREAS, COMPLAINT_OVERDUE_DAYS, Complaint, complaintAreasOf, complaintOverdue, complaintsReceivedIn, isValidComplaint } from './complaint';
import { CHANGE_REQUEST_TYPES, ChangeRequest, ChangeRequestStatus } from './changeRequest';
import { computeChangeStats, OPEN_REQUEST_ALERT_DAYS } from './changeStats';
import type { InboxSection } from './inbox';

export interface DayRange {
  from: number;
  to: number;
}

const inRange = (day: number | null, r: DayRange) => day !== null && day >= r.from && day <= r.to;

/** How many of the items fall in each month (an item without a date counts nowhere) */
export function countByMonth<T>(items: readonly T[], dayOf: (item: T) => number | null, months: MonthBucket[]): number[] {
  const out = months.map(() => 0);
  for (const item of items) {
    const day = dayOf(item);
    if (day === null) continue;
    const i = months.findIndex((m) => day >= m.from && day <= m.to);
    if (i >= 0) out[i]++;
  }
  return out;
}

// --- Lifecycle of the batch records ---------------------------------------------------------

export type LifecycleStepId = 'ISSUE' | 'PRODUCTION' | 'RETURN' | 'QA' | 'ARCHIVE' | 'DESTRUCTION';

export interface LifecycleStep {
  id: LifecycleStepId;
  titleFa: string;
  /** Records in this step today */
  now: number;
  /** What `now` counts */
  nowFa: string;
  /** Records that passed this step in the period; null for a step nothing leaves on a date of its own */
  inPeriod: number | null;
  inPeriodFa: string | null;
  /** Records in this step that need someone: over the stage alert limit, retention ended, no expiry date */
  alert: number;
  alertFa: string;
  /** Monitoring stages of the step, the first one opened by a link */
  stages: MonitorStage[];
}

const STEPS: Array<Omit<LifecycleStep, 'now' | 'inPeriod' | 'alert' | 'alertFa'> & { dayOf: ((b: BprProduct) => number | null) | null }> = [
  {
    id: 'ISSUE',
    titleFa: 'صدور',
    nowFa: 'منتظر چاپ نسخهٔ کنترل‌شده یا ری‌پروسس',
    inPeriodFa: 'صادرشده در دوره',
    stages: ['AWAITING_PRINT', 'REPROCESS_APPROVAL', 'REPROCESS_ISSUE'],
    dayOf: (b) => shamsiDayNumber(b.issueDateFa),
  },
  { id: 'PRODUCTION', titleFa: 'تولید', nowFa: 'در تولید، منتظر برگشت', inPeriodFa: null, stages: ['IN_PRODUCTION'], dayOf: null },
  {
    id: 'RETURN',
    titleFa: 'برگشت',
    nowFa: 'برگشت‌شده، منتظر بایگانی',
    inPeriodFa: 'برگشت‌شده در دوره',
    stages: ['AWAITING_ARCHIVE'],
    dayOf: (b) => shamsiDayNumber(b.returnDateFa),
  },
  {
    id: 'QA',
    titleFa: 'بررسی QA',
    nowFa: 'منتظر تصمیم QA (انحراف یا راندمان)',
    inPeriodFa: 'تصمیم‌گرفته‌شده در دوره',
    stages: ['QA_REVIEW'],
    dayOf: (b) => (b.qaReview && b.qaReview.status !== 'PENDING' ? isoDay(b.qaReview.decidedAtIso) : null),
  },
  {
    id: 'ARCHIVE',
    titleFa: 'بایگانی',
    nowFa: 'بایگانی و در نگهداری',
    inPeriodFa: 'بایگانی‌شده در دوره',
    stages: ['RETAINED', 'NO_EXPIRY'],
    dayOf: (b) => shamsiDayNumber(b.archiveDateFa),
  },
  {
    id: 'DESTRUCTION',
    titleFa: 'امحا',
    nowFa: 'سررسید امحا یا امحاشده',
    inPeriodFa: 'امحاشده در دوره',
    stages: ['DESTRUCTION_DUE', 'DESTROYED'],
    dayOf: (b) => shamsiDayNumber(b.destruction?.dateFa),
  },
];

/** One thing past its limit, at the top of the dashboard: how many, what, and how serious */
export interface AttentionItem {
  /** A lifecycle step's id, or COMPLAINTS / CHANGES */
  key: LifecycleStepId | 'COMPLAINTS' | 'CHANGES';
  count: number;
  labelFa: string;
  tone: 'danger' | 'warning';
}

/** What a late record of a step is called, before its limit */
const LATE_IN_STEP: Partial<Record<LifecycleStepId, string>> = {
  ISSUE: 'صادرشده و چاپ‌نشده',
  PRODUCTION: 'در تولید',
  RETURN: 'برگشتی منتظر بایگانی',
  QA: 'منتظر تصمیم QA',
};

/**
 * Everything that is late today, in one list: overdue complaints first (they reach the customer),
 * then the lifecycle steps in their order, then the change requests. Nothing late, an empty list.
 */
export function attentionItems(
  steps: Array<Pick<LifecycleStep, 'id' | 'alert'>>,
  late: { complaints: number; changes: number },
  days: { steps: number; complaint: number; change: number }
): AttentionItem[] {
  const n = (v: number) => v.toLocaleString('fa-IR');
  const items: AttentionItem[] = [
    { key: 'COMPLAINTS', count: late.complaints, labelFa: `شکایت بیش از ${n(days.complaint)} روز باز`, tone: 'danger' },
    ...steps.map(
      (s): AttentionItem => ({
        key: s.id,
        count: s.alert,
        labelFa:
          s.id === 'ARCHIVE' ? 'بایگانی بی تاریخ انقضا' : s.id === 'DESTRUCTION' ? 'سررسید امحا' : `${LATE_IN_STEP[s.id]} بیش از ${n(days.steps)} روز`,
        tone: 'warning',
      })
    ),
    { key: 'CHANGES', count: late.changes, labelFa: `درخواست تغییر بیش از ${n(days.change)} روز باز`, tone: 'warning' },
  ];
  return items.filter((i) => i.count > 0);
}

/**
 * The six steps of a record's life (issue → production → return → QA → archive → destruction):
 * how many records are in each today (the monitoring stage), how many passed it in the period,
 * and how many of those in it need attention. Specimens are left out. A batch is issued until its
 * controlled copy is printed, and in production from then (`prints`; null while not known).
 */
export function lifecycleSteps(batches: BprProduct[], range: DayRange, today: number, alertDays: number, prints: FirstPrints | null): LifecycleStep[] {
  const rows = monitorBatches(batches, today, alertDays, prints);
  const real = batches.filter((b) => !b.isSpecimen);
  return STEPS.map(({ dayOf, ...step }) => {
    const mine = rows.filter((r) => step.stages.includes(r.stage));
    const alert =
      step.id === 'DESTRUCTION'
        ? { alert: mine.filter((r) => r.stage === 'DESTRUCTION_DUE').length, alertFa: 'سررسید امحا' }
        : step.id === 'ARCHIVE'
          ? { alert: mine.filter((r) => r.stage === 'NO_EXPIRY').length, alertFa: 'تاریخ انقضا ثبت نشده' }
          : { alert: mine.filter((r) => r.overdue).length, alertFa: `بیش از ${alertDays.toLocaleString('fa-IR')} روز در این مرحله` };
    return {
      ...step,
      now: mine.length,
      inPeriod: dayOf ? real.filter((b) => inRange(dayOf(b), range)).length : null,
      ...alert,
    };
  });
}

// --- Customer complaints ----------------------------------------------------------------------

export interface ComplaintFigures {
  /** Received per month of the period */
  received: number[];
  total: number;
  /** Of those received in the period: closed, and found valid by the committee */
  closed: number;
  valid: number;
  /** Closed out of received in the period, %; null when none were received */
  closedShare: number | null;
  /** Areas of the period's complaints, most first (a complaint may name several) */
  areas: Array<{ id: string; titleFa: string; count: number }>;
  /** Open today, whenever received, and those open longer than the alert limit */
  openNow: number;
  overdueNow: number;
}

export function complaintFigures(complaints: Complaint[], months: MonthBucket[], range: DayRange, today: number, overdueDays = COMPLAINT_OVERDUE_DAYS): ComplaintFigures {
  const inPeriod = complaintsReceivedIn(complaints, range.from, range.to);
  const closed = inPeriod.filter((c) => c.status === 'CLOSED').length;
  const open = complaints.filter((c) => c.status !== 'CLOSED');
  return {
    received: countByMonth(inPeriod, (c) => shamsiDayNumber(c.receivedDateFa), months),
    total: inPeriod.length,
    closed,
    valid: inPeriod.filter(isValidComplaint).length,
    closedShare: inPeriod.length ? Math.round((closed / inPeriod.length) * 1000) / 10 : null,
    areas: COMPLAINT_AREAS.map((a) => ({ id: a.id, titleFa: a.titleFa, count: inPeriod.filter((c) => complaintAreasOf(c).includes(a.id)).length }))
      .filter((a) => a.count > 0)
      .sort((a, b) => b.count - a.count),
    openNow: open.length,
    overdueNow: open.filter((c) => complaintOverdue(c, today, overdueDays)).length,
  };
}

// --- Change requests --------------------------------------------------------------------------

/** Batches of the report's scope: no specimens, on the line and of the product chosen ('ALL' for any) */
export function batchesInScope(batches: BprProduct[], line: ProductionUnitId | 'ALL', product = 'ALL'): BprProduct[] {
  return batches.filter((b) => !b.isSpecimen && (line === 'ALL' || b.unitId === line) && (product === 'ALL' || b.productId === product));
}

/** Products offered by the product filter on a line: [productId, name], by name */
export function scopeProducts(batches: BprProduct[], line: ProductionUnitId | 'ALL'): Array<[string, string]> {
  const m = new Map<string, string>();
  for (const b of batchesInScope(batches, line)) m.set(b.productId, b.nameFa);
  return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fa'));
}

/** Requests about the products of a production line (by the line of their batch record) */
export function requestsOfLine(requests: ChangeRequest[], mbrs: MasterBatchRecord[], line: ProductionUnitId | 'ALL'): ChangeRequest[] {
  if (line === 'ALL') return requests;
  const onLine = new Set(mbrs.filter((m) => m.unitId === line).map((m) => m.productId));
  return requests.filter((r) => onLine.has(r.productId ?? r.createdProductId ?? ''));
}

/** Status groups of a request, in the order of its life; rejected and cancelled are one ending */
export const CHANGE_STATUS_GROUPS: Array<{ id: string; titleFa: string; statuses: ChangeRequestStatus[] }> = [
  { id: 'OPEN', titleFa: 'ثبت شده', statuses: ['OPEN'] },
  { id: 'IN_PROGRESS', titleFa: 'در حال اجرا', statuses: ['IN_PROGRESS'] },
  { id: 'COMPLETED', titleFa: 'اجرا شده', statuses: ['COMPLETED'] },
  { id: 'ENDED', titleFa: 'رد یا لغو شده', statuses: ['REJECTED', 'CANCELLED'] },
];

export interface ChangeFigures {
  /** Registered per month of the period */
  registered: number[];
  total: number;
  /** The period's requests by status group (CHANGE_STATUS_GROUPS order) and by type */
  byStatus: number[];
  byType: Array<{ id: string; titleFa: string; count: number }>;
  /** Mean days from registration to the approved version, over the period's completed requests */
  avgDaysToComplete: number | null;
  /** Open today, whenever registered, and those open longer than the alert limit */
  openNow: number;
  overdueNow: number;
}

export function requestsRegisteredIn(requests: ChangeRequest[], range: DayRange) {
  return requests.filter((r) => inRange(isoDay(r.registeredAtIso), range));
}

export function changeFigures(
  requests: ChangeRequest[],
  mbrs: MasterBatchRecord[],
  months: MonthBucket[],
  range: DayRange,
  nowMs: number,
  overdueDays = OPEN_REQUEST_ALERT_DAYS
): ChangeFigures {
  const inPeriod = requestsRegisteredIn(requests, range);
  const period = computeChangeStats(inPeriod, mbrs, 'ALL', nowMs, overdueDays);
  const all = computeChangeStats(requests, mbrs, 'ALL', nowMs, overdueDays);
  return {
    registered: countByMonth(inPeriod, (r) => isoDay(r.registeredAtIso), months),
    total: inPeriod.length,
    byStatus: CHANGE_STATUS_GROUPS.map((g) => g.statuses.reduce((n, s) => n + period.byStatus[s], 0)),
    byType: CHANGE_REQUEST_TYPES.map((t) => ({ id: t.id, titleFa: t.titleFa, count: period.byType[t.id] })).filter((t) => t.count > 0),
    avgDaysToComplete: period.avgDaysToComplete === null ? null : Math.round(period.avgDaysToComplete * 10) / 10,
    openNow: all.open.length,
    overdueNow: all.overdue,
  };
}

// --- Retention and destruction ------------------------------------------------------------

export interface RetentionFigures {
  /** Archived records by state today */
  counts: Record<'RETAINED' | 'NO_EXPIRY' | 'DUE' | 'DESTROYED', number>;
  /** Retained records whose destruction falls due within `horizon` days, soonest first */
  upcoming: Array<{ batch: BprProduct; dueDateFa: string; daysLeft: number }>;
  /** Destroyed per month of the period */
  destroyed: number[];
}

export function retentionFigures(batches: BprProduct[], months: MonthBucket[], today: number, horizon = 90): RetentionFigures {
  const real = batches.filter((b) => !b.isSpecimen);
  const by = retentionCounts(real, today);
  const upcoming = real
    .map((batch) => ({ batch, r: retentionOf(batch, today) }))
    .filter(({ r }) => r.state === 'RETAINED' && r.daysLeft !== null && r.daysLeft <= horizon)
    .map(({ batch, r }) => ({ batch, dueDateFa: r.dueDateFa!, daysLeft: r.daysLeft! }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
  return {
    counts: { RETAINED: by.RETAINED.length, NO_EXPIRY: by.NO_EXPIRY.length, DUE: by.DUE.length, DESTROYED: by.DESTROYED.length },
    upcoming,
    destroyed: countByMonth(real, (b) => shamsiDayNumber(b.destruction?.dateFa), months),
  };
}

// --- Audit trail ----------------------------------------------------------------------------

/** Answer of GET /api/reports/audit-summary */
export interface AuditSummary {
  from: string;
  to: string;
  /** Integrity of the whole hash chain, at its last full check (`checkedAt`, ISO; done again every 10 minutes) */
  chain: { ok: boolean; checked: number; brokenAtId?: string; checkedAt: string };
  /** Entries in the range, and per Tehran day (day numbers as `isoDay` gives them) */
  total: number;
  days: Array<{ day: number; count: number }>;
  /** People who did anything, electronic signatures and failed logins in the range */
  users: number;
  signatures: number;
  failedLogins: number;
  /** Time of the newest entry of the whole trail */
  lastAt: string | null;
}

/** Audit entries per month, from the per-day counts */
export function auditByMonth(days: AuditSummary['days'], months: MonthBucket[]): number[] {
  return months.map((m) => days.filter((d) => d.day >= m.from && d.day <= m.to).reduce((n, d) => n + d.count, 0));
}

/** The ISO times that bound a range of day numbers in Tehran time: from its first moment to just after its last day */
export function rangeIso(range: DayRange): { from: string; to: string } {
  const offset = 3.5 * 3_600_000;
  return { from: new Date(range.from * 86_400_000 - offset).toISOString(), to: new Date((range.to + 1) * 86_400_000 - offset).toISOString() };
}

// --- Inbox --------------------------------------------------------------------------------

/** Items waiting for the user (not those waiting on others) and when each started waiting, by month */
export function inboxFigures(sections: InboxSection[], months: MonthBucket[]): { count: number; arrivals: number[] } {
  const items = sections.filter((s) => s.id !== 'WAITING_ON_OTHERS').flatMap((s) => s.items);
  return { count: items.length, arrivals: countByMonth(items, (i) => isoDay(i.sinceIso), months) };
}
