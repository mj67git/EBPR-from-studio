/**
 * The history of a record as a timeline, built from the dates recorded on the record itself (the
 * paper forms' dates and the system's own times), so it is whole for records entered at the
 * initial load as well, and anyone who may see the record sees it. Who changed what, and why, stays
 * in the audit trail. Steps still ahead (an action's due date, a recheck, the end of retention) are
 * marked planned, and late once their date has passed.
 */
import type { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { formatShamsiDate } from '../utils/shamsiDate';
import type { ChangeRequest } from './changeRequest';
import { meetingVerdictFa, type Complaint } from './complaint';
import type { Issuance } from './issuance';
import { QA_DECISION_FA, QA_REASON_FA } from './qaReview';
import { isoDay, jalaliOfDay } from './reportSeries';
import { shamsiDayNumber } from './reportStats';
import { destructionDueDateFa } from './retention';

export interface TimelineEvent {
  /** Day number, for the order */
  day: number;
  dateFa: string;
  label: string;
  detail?: string;
  /** Who did it, when the record says */
  by?: string;
  /** Not happened yet */
  planned?: boolean;
  /** Planned and its date has passed */
  late?: boolean;
}

type When = { fa?: string | null; iso?: undefined } | { iso?: string | null; fa?: undefined };
type Step = Omit<TimelineEvent, 'day' | 'dateFa'> & { when: When };

const dayOf = (when: When) => ('fa' in when ? shamsiDayNumber(when.fa ?? undefined) : isoDay(when.iso));
const faOf = (day: number) => {
  const j = jalaliOfDay(day);
  return formatShamsiDate(j.jy, j.jm, j.jd);
};

/** Dated steps in date order (steps of one day keep the order given); undated ones are left out */
function timeline(steps: Array<Step | false | undefined>, today?: number): TimelineEvent[] {
  return steps
    .flatMap((s) => {
      if (!s) return [];
      const day = dayOf(s.when);
      if (day === null) return [];
      const { when: _when, ...rest } = s;
      const event: TimelineEvent = { day, dateFa: faOf(day), ...rest };
      for (const key of ['detail', 'by'] as const) if (!event[key]) delete event[key];
      if (s.planned) event.late = today !== undefined && s.late !== false && day < today;
      return [event];
    })
    .sort((a, b) => a.day - b.day);
}

export function complaintTimeline(c: Complaint): TimelineEvent[] {
  return timeline([
    { when: { fa: c.shipmentDateFa }, label: 'ارسال محموله به مشتری', detail: c.batchNo },
    { when: { fa: c.customerLetterDateFa }, label: 'نامهٔ مشتری', detail: c.customerLetterNo && `شمارهٔ ${c.customerLetterNo}` },
    { when: { fa: c.receivedDateFa }, label: 'دریافت شکایت' },
    { when: { iso: c.registeredAtIso }, label: 'ثبت در سامانه', detail: c.complaintNo, by: c.registeredBy },
    { when: { fa: c.meetingDateFa }, label: 'جلسهٔ کمیته', detail: meetingVerdictFa(c) },
    { when: { fa: c.internalFormDateFa }, label: 'فرم شکایت', detail: c.internalFormNo },
    { when: { fa: c.replyLetterDateFa }, label: 'نامهٔ پاسخ به مشتری', detail: c.replyLetterNo && `شمارهٔ ${c.replyLetterNo}` },
    { when: { fa: c.satisfactionFormDateFa }, label: 'فرم ارزیابی رضایت' },
    c.status === 'CLOSED' && { when: { iso: c.closedAtIso }, label: 'بستن شکایت', detail: c.closeNote, by: c.closedBy },
  ]);
}

export function changeRequestTimeline(r: ChangeRequest): TimelineEvent[] {
  const end = r.status === 'CANCELLED' ? 'لغو درخواست' : r.status === 'REJECTED' ? 'رد درخواست' : r.status === 'COMPLETED' ? 'بستن درخواست' : null;
  return timeline([
    { when: { fa: r.formDate }, label: 'تاریخ فرم درخواست' },
    { when: { iso: r.registeredAtIso }, label: 'ثبت در سامانه', detail: r.requestNo, by: r.registeredBy },
    !!end && { when: { iso: r.closedAtIso }, label: end, detail: r.closeNote },
  ]);
}

/** A batch from issue to destruction; `copies` are its controlled copies (printed ones are shown) */
export function batchTimeline(b: BprProduct, copies: Issuance[], today: number): TimelineEvent[] {
  const n = (v: number) => toPersianDigits(v);
  const review = b.qaReview;
  const destroyBy = destructionDueDateFa(b.expiryDateFa);
  const ahead = (fa: string | null | undefined) => (shamsiDayNumber(fa ?? undefined) ?? -Infinity) >= today;
  return timeline(
    [
      { when: { fa: b.permissionDateFa }, label: 'تاریخ مجوز' },
      b.reprocessApproval && { when: { iso: b.reprocessApproval.requestedAtIso }, label: 'درخواست ری‌پروسس', by: b.reprocessApproval.requestedBy },
      b.reprocessApproval?.status === 'APPROVED' && { when: { iso: b.reprocessApproval.approvedAtIso }, label: 'تأیید ری‌پروسس', by: b.reprocessApproval.approvedBy },
      { when: { fa: b.issueDateFa }, label: 'صدور بچ‌رکورد', detail: `MBR نسخهٔ ${n(b.mbrVersion)}` },
      ...copies
        .filter((c) => c.printedAt)
        .map((c): Step => ({ when: { iso: c.printedAt }, label: c.kind === 'REPRINT' ? 'چاپ مجدد' : 'چاپ نسخهٔ کنترل‌شده', detail: `نسخهٔ ${n(c.copyNo)}`, by: c.printedBy ?? undefined })),
      { when: { fa: b.returnDateFa }, label: 'برگشت از تولید' },
      b.returnCheck && { when: { iso: b.returnCheck.atIso }, label: 'تحویل و تطبیق چشمی', by: b.returnCheck.byName },
      review && { when: { iso: review.requestedAtIso }, label: 'ارجاع به QA', detail: review.reasons.map((r) => QA_REASON_FA[r]).join('، ') },
      review &&
        review.status !== 'PENDING' && {
          when: { iso: review.decidedAtIso },
          label: 'تصمیم QA',
          detail: review.note ? `${QA_DECISION_FA[review.status]}: ${review.note}` : QA_DECISION_FA[review.status],
          by: review.decidedBy,
        },
      { when: { fa: b.archiveDateFa }, label: 'بایگانی نهایی' },
      { when: { fa: b.expiryDateFa }, label: 'انقضای محصول', planned: ahead(b.expiryDateFa) },
      b.destruction
        ? { when: { fa: b.destruction.dateFa }, label: 'امحای نسخهٔ کاغذی', detail: `صورت‌جلسهٔ ${b.destruction.reference}`, by: b.destruction.byName }
        : !!b.archiveDateFa && { when: { fa: destroyBy }, label: 'پایان نگهداری (امحا مجاز)', planned: true },
    ],
    today
  ).map((e) => (e.label === 'انقضای محصول' && e.planned ? { ...e, late: false } : e));
}
