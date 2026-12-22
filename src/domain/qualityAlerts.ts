/**
 * Alert limits of the quality registers, set by the administrator: days a complaint or a change
 * request may stay open before the registers, the inbox and the dashboard flag it as late
 * («بیش از N روز»).
 */
import { OPEN_REQUEST_ALERT_DAYS } from './changeStats';
import { COMPLAINT_OVERDUE_DAYS } from './complaint';

export interface QualityAlertDays {
  complaint: number;
  changeRequest: number;
}

export const DEFAULT_QUALITY_ALERT_DAYS: QualityAlertDays = {
  complaint: COMPLAINT_OVERDUE_DAYS,
  changeRequest: OPEN_REQUEST_ALERT_DAYS,
};

const days = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
};

/** The limits sent by a client or stored, each a whole number of days from 1 to 365; null when not */
export function normalizeQualityAlertDays(value: unknown): QualityAlertDays | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const complaint = days(v.complaint);
  const changeRequest = days(v.changeRequest);
  return complaint && changeRequest ? { complaint, changeRequest } : null;
}
