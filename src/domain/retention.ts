/**
 * Retention of the archived paper record (TEM-QA-SOP-022 note 10): kept until one year after the
 * product's expiry, then destroyed per TEM-QA-SOP-001. The electronic record is never deleted;
 * the destruction is recorded on it.
 */
import type { BprProduct } from '../types/bpr';
import { formatShamsiDate, isJalaliLeapYear, parseShamsiString } from '../utils/shamsiDate';
import { ActorRef, actorName, actorUserId, MbrWorkflowError } from './mbr';
import { shamsiDayNumber } from './reportStats';

/** Destruction procedure the record is destroyed under */
export const DESTRUCTION_SOP = 'TEM-QA-SOP-001';

/** Expiry + one year; 30 Esfand of a leap year falls on 29 Esfand in a common year */
export function destructionDueDateFa(expiryDateFa: string | undefined): string | null {
  const parts = parseShamsiString(expiryDateFa);
  if (!parts) return null;
  const jy = parts.jy + 1;
  const jd = parts.jm === 12 && parts.jd === 30 && !isJalaliLeapYear(jy) ? 29 : parts.jd;
  return formatShamsiDate(jy, parts.jm, jd);
}

export type RetentionState =
  /** Not archived yet: retention starts at archiving */
  | 'NOT_ARCHIVED'
  /** Archived without an expiry date: the due date cannot be worked out */
  | 'NO_EXPIRY'
  | 'RETAINED'
  | 'DUE'
  | 'DESTROYED';

export const RETENTION_STATE_FA: Record<RetentionState, string> = {
  NOT_ARCHIVED: 'بایگانی نشده',
  NO_EXPIRY: 'تاریخ انقضا ثبت نشده',
  RETAINED: 'در نگهداری',
  DUE: 'سررسید امحا',
  DESTROYED: 'امحاشده',
};

export function retentionOf(
  batch: Pick<BprProduct, 'status' | 'archiveDateFa' | 'expiryDateFa' | 'destruction'>,
  todayDay: number
): { state: RetentionState; dueDateFa: string | null; daysLeft: number | null } {
  const dueDateFa = destructionDueDateFa(batch.expiryDateFa);
  const dueDay = shamsiDayNumber(dueDateFa ?? undefined);
  const daysLeft = dueDay === null ? null : dueDay - todayDay;
  if (batch.destruction) return { state: 'DESTROYED', dueDateFa, daysLeft };
  if (batch.status !== 'ARCHIVED') return { state: 'NOT_ARCHIVED', dueDateFa, daysLeft };
  if (daysLeft === null) return { state: 'NO_EXPIRY', dueDateFa, daysLeft };
  return { state: daysLeft <= 0 ? 'DUE' : 'RETAINED', dueDateFa, daysLeft };
}

/** Records the destruction of an archived record whose retention has ended */
export function recordDestruction(
  batch: BprProduct,
  input: { dateFa: string; reference: string; note?: string },
  by: ActorRef,
  todayDay: number,
  nowIso = new Date().toISOString()
): BprProduct {
  if (batch.destruction) throw new MbrWorkflowError('امحای این بچ‌رکورد قبلاً ثبت شده است.');
  const { state, dueDateFa } = retentionOf(batch, todayDay);
  if (state === 'NOT_ARCHIVED') throw new MbrWorkflowError('فقط بچ‌رکورد بایگانی‌شده امحا می‌شود.');
  if (state === 'NO_EXPIRY') throw new MbrWorkflowError('ابتدا تاریخ انقضای محصول را ثبت کنید.');
  if (state === 'RETAINED') throw new MbrWorkflowError(`مدت نگهداری تمام نشده است؛ سررسید امحا ${dueDateFa} است.`);
  const dateFa = input.dateFa.trim();
  if (!parseShamsiString(dateFa)) throw new MbrWorkflowError('تاریخ امحا معتبر نیست.');
  const reference = input.reference.trim();
  if (!reference) throw new MbrWorkflowError('شمارهٔ صورتجلسهٔ امحا را وارد کنید.');
  const note = input.note?.trim();
  const byUserId = actorUserId(by);
  return {
    ...batch,
    destruction: {
      dateFa,
      reference,
      ...(note ? { note } : {}),
      byName: actorName(by),
      ...(byUserId ? { byUserId } : {}),
      atIso: nowIso,
    },
  };
}
