import { normalizeSearch } from '../utils/search';
import { shamsiDayNumber } from './reportStats';

/** Record numbers known to the screen, to show a batch number instead of its internal id */
export interface AuditRecordNames {
  batches: Array<{ id: string; batchNo: string }>;
  mbrs: Array<{ id: string; code: string; version: number }>;
  changeRequests: Array<{ id: string; requestNo: string }>;
  complaints: Array<{ id: string; complaintNo: string }>;
}

/** Tehran is UTC+3:30 all year */
const TEHRAN_OFFSET_MS = 3.5 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Ids of the records a typed number names: a batch number, a change request or complaint
 * number, or an MBR code (every version, or one version as «CODE v2»). Matching ignores case
 * and the digit script.
 */
export function auditRecordIds(text: string, records: AuditRecordNames): string[] {
  const t = normalizeSearch(text);
  if (!t) return [];
  const same = (value: string) => normalizeSearch(value) === t;
  return [
    ...records.batches.filter((b) => same(b.batchNo)),
    ...records.mbrs.filter((m) => same(m.code) || same(`${m.code} v${m.version}`)),
    ...records.changeRequests.filter((c) => same(c.requestNo)),
    ...records.complaints.filter((c) => same(c.complaintNo)),
  ].map((r) => r.id);
}

/**
 * Times bounding a Shamsi date range in Tehran: from the start of the first day to the start of
 * the day after the last one. A missing or unreadable date leaves that side open.
 */
export function auditTimeRange(fromFa?: string, toFa?: string): { from?: string; to?: string } {
  const first = shamsiDayNumber(fromFa);
  const last = shamsiDayNumber(toFa);
  return {
    from: first === null ? undefined : new Date(first * DAY_MS - TEHRAN_OFFSET_MS).toISOString(),
    to: last === null ? undefined : new Date((last + 1) * DAY_MS - TEHRAN_OFFSET_MS).toISOString(),
  };
}
