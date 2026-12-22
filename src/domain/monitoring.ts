/**
 * Monitoring of issued and returned batch records by the head of regulatory (TEM-QA-SOP-022
 * note 9): where each batch is in its lifecycle, since when, and which ones have stayed in a
 * stage longer than the alert limit set by the administrator.
 */
import type { BprProduct } from '../types/bpr';
import { awaitsPrint, type FirstPrints } from './issuance';
import { isReprocessPending } from './reprocess';
import { isQaReviewPending, needsReprocessIssue } from './qaReview';
import { shamsiDayNumber } from './reportStats';
import { retentionOf } from './retention';

/** Default alert limit (days in one stage); the administrator may change it */
export const DEFAULT_STAGE_ALERT_DAYS = 14;

export type MonitorStage =
  | 'REPROCESS_APPROVAL'
  | 'AWAITING_PRINT'
  | 'IN_PRODUCTION'
  | 'QA_REVIEW'
  | 'REPROCESS_ISSUE'
  | 'AWAITING_ARCHIVE'
  | 'RETAINED'
  | 'NO_EXPIRY'
  | 'DESTRUCTION_DUE'
  | 'DESTROYED';

export const MONITOR_STAGE_FA: Record<MonitorStage, string> = {
  REPROCESS_APPROVAL: 'منتظر تأیید ری‌پروسس',
  AWAITING_PRINT: 'صادرشده — منتظر چاپ',
  IN_PRODUCTION: 'در تولید — منتظر برگشت',
  QA_REVIEW: 'منتظر بررسی QA',
  REPROCESS_ISSUE: 'منتظر صدور ری‌پروسس',
  AWAITING_ARCHIVE: 'برگشت‌داده‌شده — منتظر بایگانی',
  RETAINED: 'بایگانی و در نگهداری',
  NO_EXPIRY: 'بایگانی — تاریخ انقضا ثبت نشده',
  DESTRUCTION_DUE: 'سررسید امحا',
  DESTROYED: 'امحاشده',
};

/** Stages a batch should leave within the alert limit */
export const TIMED_STAGES: MonitorStage[] = ['REPROCESS_APPROVAL', 'AWAITING_PRINT', 'IN_PRODUCTION', 'QA_REVIEW', 'REPROCESS_ISSUE', 'AWAITING_ARCHIVE'];

export interface MonitorRow {
  batch: BprProduct;
  stage: MonitorStage;
  /** Whole days in this stage; null when its start is not recorded */
  days: number | null;
  /** Longer in a timed stage than the alert limit */
  overdue: boolean;
  /** Destruction due date, once archived with an expiry date */
  destructionDueFa: string | null;
}

const isoDay = (iso: string | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? null : Math.floor(t / 86_400_000);
};

export function monitorRow(batch: BprProduct, todayDay: number, alertDays: number, prints: FirstPrints | null): MonitorRow {
  const retention = retentionOf(batch, todayDay);
  let stage: MonitorStage;
  let since: number | null = null;
  if (isReprocessPending(batch)) {
    stage = 'REPROCESS_APPROVAL';
    since = isoDay(batch.reprocessApproval?.requestedAtIso);
  } else if (awaitsPrint(batch, prints)) {
    stage = 'AWAITING_PRINT';
    since = shamsiDayNumber(batch.issueDateFa);
  } else if (batch.status === 'IN_PROGRESS') {
    // From the first print; from issue while the copies are not known
    stage = 'IN_PRODUCTION';
    const printed = prints?.get(batch.id);
    since = printed ? isoDay(printed) : shamsiDayNumber(batch.issueDateFa);
  } else if (isQaReviewPending(batch)) {
    stage = 'QA_REVIEW';
    since = isoDay(batch.qaReview?.requestedAtIso);
  } else if (needsReprocessIssue(batch)) {
    stage = 'REPROCESS_ISSUE';
    since = isoDay(batch.qaReview?.decidedAtIso);
  } else if (batch.status === 'COMPLETED_RETURNED') {
    stage = 'AWAITING_ARCHIVE';
    since = shamsiDayNumber(batch.returnDateFa);
  } else if (retention.state === 'DESTROYED') {
    stage = 'DESTROYED';
    since = shamsiDayNumber(batch.destruction?.dateFa);
  } else if (retention.state === 'NO_EXPIRY') {
    stage = 'NO_EXPIRY';
    since = shamsiDayNumber(batch.archiveDateFa);
  } else if (retention.state === 'DUE') {
    stage = 'DESTRUCTION_DUE';
    since = retention.daysLeft === null ? null : todayDay + retention.daysLeft;
  } else {
    stage = 'RETAINED';
    since = shamsiDayNumber(batch.archiveDateFa);
  }
  const days = since === null ? null : Math.max(0, todayDay - since);
  return {
    batch,
    stage,
    days,
    overdue: TIMED_STAGES.includes(stage) && days !== null && days > alertDays,
    destructionDueFa: retention.dueDateFa,
  };
}

export function monitorBatches(batches: BprProduct[], todayDay: number, alertDays: number, prints: FirstPrints | null): MonitorRow[] {
  return batches.filter((b) => !b.isSpecimen).map((b) => monitorRow(b, todayDay, alertDays, prints));
}

/** Alert limit sent by a client or stored in the settings: whole days, 1 to 365 */
/** Needs someone's attention: overdue in a stage, retention ended, or no expiry date to work it out */
export const isMonitorAlert = (r: MonitorRow) => r.overdue || r.stage === 'DESTRUCTION_DUE' || r.stage === 'NO_EXPIRY';

/** Default order of the monitor: overdue first, then the longest in its stage */
export const monitorRowOrder = (a: MonitorRow, b: MonitorRow) => Number(b.overdue) - Number(a.overdue) || (b.days ?? -1) - (a.days ?? -1);

export function normalizeAlertDays(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
}
