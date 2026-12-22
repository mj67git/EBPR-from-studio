/**
 * Batch record change metrics for the reports page: change requests (form F.07.00) and the MBR
 * versions approved on them. Every figure comes from stored dates; nothing is estimated.
 */
import type { MasterBatchRecord } from '../types/bpr';
import { gregorianToJalali } from '../utils/shamsiDate';
import { CHANGE_REQUEST_TYPES, ChangeRequest, ChangeRequestStatus, ChangeRequestType } from './changeRequest';

/** Default days an open request may wait before it is flagged */
export const OPEN_REQUEST_ALERT_DAYS = 30;

const DAY_MS = 86_400_000;

/** Shamsi year of an ISO time, in local time */
export function shamsiYearOf(iso: string | undefined): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate()).jy;
}

/** Year a request was registered in: the one in its number (CR-1405-001) */
export const requestYear = (r: ChangeRequest): number | null => {
  const m = /^CR-(\d{4})-/.exec(r.requestNo);
  return m ? Number(m[1]) : shamsiYearOf(r.registeredAtIso);
};

const daysBetween = (fromIso: string, toMs: number) => Math.max(0, Math.floor((toMs - new Date(fromIso).getTime()) / DAY_MS));

const average = (values: number[]): number | null =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;

export interface ApprovedChange {
  mbr: MasterBatchRecord;
  /** Request the version was opened on; absent for versions from before the register */
  request?: ChangeRequest;
}

export interface ProductChangeCount {
  productId: string;
  code: string;
  nameFa: string;
  /** Versions after the first approved in the period */
  revisions: number;
  requests: number;
}

export interface ChangeStats {
  total: number;
  byType: Record<ChangeRequestType, number>;
  byStatus: Record<ChangeRequestStatus, number>;
  /** Requests per requesting unit, most first */
  byUnit: Array<{ unit: string; count: number }>;
  /** Registered or in progress, oldest first, with days since registration */
  open: Array<{ request: ChangeRequest; ageDays: number }>;
  /** Open longer than the alert limit */
  overdue: number;
  /** Mean days from registration to the approval of the version, over completed requests with a version */
  avgDaysToComplete: number | null;
  /** Revisions (version 2 onwards) approved in the period, newest first */
  approvedChanges: ApprovedChange[];
  /** Products with the most revisions and requests in the period */
  topProducts: ProductChangeCount[];
}

/**
 * Metrics of one Shamsi year (or all years with 'ALL'). Requests count in the year they were
 * registered; versions in the year they were approved.
 */
export function computeChangeStats(
  requests: ChangeRequest[],
  mbrs: MasterBatchRecord[],
  year: number | 'ALL',
  nowMs: number,
  /** Days an open request may wait before it is flagged */
  overdueDays = OPEN_REQUEST_ALERT_DAYS
): ChangeStats {
  const inYear = requests.filter((r) => year === 'ALL' || requestYear(r) === year);
  const byType = Object.fromEntries(CHANGE_REQUEST_TYPES.map((t) => [t.id, 0])) as Record<ChangeRequestType, number>;
  const byStatus: Record<ChangeRequestStatus, number> = { OPEN: 0, IN_PROGRESS: 0, COMPLETED: 0, REJECTED: 0, CANCELLED: 0 };
  const units = new Map<string, number>();
  for (const r of inYear) {
    byType[r.requestType] += 1;
    byStatus[r.status] += 1;
    const unit = r.requestingUnit.trim() || 'نامشخص';
    units.set(unit, (units.get(unit) ?? 0) + 1);
  }

  const open = inYear
    .filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS')
    .map((request) => ({ request, ageDays: daysBetween(request.registeredAtIso, nowMs) }))
    .sort((a, b) => b.ageDays - a.ageDays);

  const requestById = new Map(requests.map((r) => [r.id, r]));
  const completedDays = inYear
    .filter((r) => r.status === 'COMPLETED' && r.mbrId && r.closedAtIso)
    .map((r) => (new Date(r.closedAtIso!).getTime() - new Date(r.registeredAtIso).getTime()) / DAY_MS);

  const approvedChanges = mbrs
    .filter((m) => m.version > 1 && m.approvedAtIso && (m.status === 'EFFECTIVE' || m.status === 'SUPERSEDED'))
    .filter((m) => year === 'ALL' || shamsiYearOf(m.approvedAtIso) === year)
    .sort((a, b) => b.approvedAtIso!.localeCompare(a.approvedAtIso!))
    .map((mbr) => ({ mbr, request: mbr.changeRequestId ? requestById.get(mbr.changeRequestId) : undefined }));

  const products = new Map<string, ProductChangeCount>();
  const latest = new Map<string, MasterBatchRecord>();
  for (const m of mbrs) if (!latest.has(m.productId) || latest.get(m.productId)!.version < m.version) latest.set(m.productId, m);
  const entry = (productId: string) => {
    const m = latest.get(productId);
    if (!m) return null;
    if (!products.has(productId)) products.set(productId, { productId, code: m.code, nameFa: m.nameFa, revisions: 0, requests: 0 });
    return products.get(productId)!;
  };
  for (const { mbr } of approvedChanges) {
    const e = entry(mbr.productId);
    if (e) e.revisions += 1;
  }
  for (const r of inYear) {
    const e = entry(r.productId ?? r.createdProductId ?? '');
    if (e) e.requests += 1;
  }

  return {
    total: inYear.length,
    byType,
    byStatus,
    byUnit: [...units].map(([unit, count]) => ({ unit, count })).sort((a, b) => b.count - a.count),
    open,
    overdue: open.filter((o) => o.ageDays > overdueDays).length,
    avgDaysToComplete: average(completedDays),
    approvedChanges,
    topProducts: [...products.values()]
      .filter((p) => p.revisions + p.requests > 0)
      .sort((a, b) => b.revisions - a.revisions || b.requests - a.requests)
      .slice(0, 5),
  };
}

export interface VersionHistoryEntry {
  mbr: MasterBatchRecord;
  request?: ChangeRequest;
  createdAtIso?: string;
}

/** Every version of a product, newest first, with the request each was opened on */
export function productChangeHistory(mbrs: MasterBatchRecord[], requests: ChangeRequest[], productId: string): VersionHistoryEntry[] {
  const requestById = new Map(requests.map((r) => [r.id, r]));
  return mbrs
    .filter((m) => m.productId === productId)
    .sort((a, b) => b.version - a.version)
    .map((mbr) => ({
      mbr,
      request: mbr.changeRequestId ? requestById.get(mbr.changeRequestId) : undefined,
      createdAtIso: mbr.history.find((h) => h.action === 'CREATED')?.atIso,
    }));
}

/** Shamsi years with requests or approved revisions, newest first */
export function changeYears(requests: ChangeRequest[], mbrs: MasterBatchRecord[]): number[] {
  const years = new Set<number>();
  for (const r of requests) {
    const y = requestYear(r);
    if (y) years.add(y);
  }
  for (const m of mbrs) {
    const y = m.version > 1 ? shamsiYearOf(m.approvedAtIso) : null;
    if (y) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}
