import { describe, expect, it } from 'vitest';
import type { BprProduct } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import type { Complaint } from './complaint';
import type { Issuance } from './issuance';
import { batchTimeline, changeRequestTimeline, complaintTimeline, type TimelineEvent } from './recordTimeline';
import { shamsiDayNumber } from './reportStats';

const today = shamsiDayNumber('1405/08/20')!;
const lines = (events: TimelineEvent[]) =>
  events.map((e) => [e.dateFa, e.label, e.detail ?? '', e.by ?? '', e.planned ? (e.late ? 'late' : 'planned') : ''].join(' | ').replace(/( \| )+$/, ''));

describe('complaint timeline', () => {
  const base = {
    complaintNo: 'CMP-1405-007',
    status: 'OPEN',
    registeredBy: 'کارشناس QA',
    registeredAtIso: '2026-10-26T08:00:00.000Z', // 1405/08/04
    receivedDateFa: '1405/08/03',
    customerLetterNo: 'L-12',
    customerLetterDateFa: '1405/08/01',
    batchNo: 'COT5030106',
  } as unknown as Complaint;

  it('orders the dated steps of the form by date, with who registered it', () => {
    expect(lines(complaintTimeline(base))).toEqual([
      '۱۴۰۵/۰۸/۰۱ | نامهٔ مشتری | شمارهٔ L-12',
      '۱۴۰۵/۰۸/۰۳ | دریافت شکایت',
      '۱۴۰۵/۰۸/۰۴ | ثبت در سامانه | CMP-1405-007 | کارشناس QA',
    ]);
  });

  it('adds the committee, the forms, the reply and the closing as they are recorded', () => {
    const closed = {
      ...base,
      status: 'CLOSED',
      shipmentDateFa: '1405/07/20',
      meetingDateFa: '1405/08/10',
      meetingVerdict: 'ACCEPTED',
      internalFormNo: 'F-3',
      internalFormDateFa: '1405/08/10',
      replyLetterNo: 'R-9',
      replyLetterDateFa: '1405/08/15',
      satisfactionFormDateFa: '1405/08/18',
      closedBy: 'مدیر QA',
      closedAtIso: '2026-11-09T08:00:00.000Z', // 1405/08/18
      closeNote: 'پاسخ داده شد',
    } as Complaint;
    expect(lines(complaintTimeline(closed)).map((l) => l.split(' | ').slice(0, 2).join(' | '))).toEqual([
      '۱۴۰۵/۰۷/۲۰ | ارسال محموله به مشتری',
      '۱۴۰۵/۰۸/۰۱ | نامهٔ مشتری',
      '۱۴۰۵/۰۸/۰۳ | دریافت شکایت',
      '۱۴۰۵/۰۸/۰۴ | ثبت در سامانه',
      '۱۴۰۵/۰۸/۱۰ | جلسهٔ کمیته',
      '۱۴۰۵/۰۸/۱۰ | فرم شکایت',
      '۱۴۰۵/۰۸/۱۵ | نامهٔ پاسخ به مشتری',
      '۱۴۰۵/۰۸/۱۸ | فرم ارزیابی رضایت',
      '۱۴۰۵/۰۸/۱۸ | بستن شکایت',
    ]);
    const meeting = complaintTimeline(closed).find((e) => e.label === 'جلسهٔ کمیته');
    expect(meeting?.detail).toBe('شکایت وارد است');
    expect(complaintTimeline(closed).at(-1)).toMatchObject({ by: 'مدیر QA', detail: 'پاسخ داده شد' });
  });

  it('skips a date that cannot be read', () => {
    expect(lines(complaintTimeline({ ...base, shipmentDateFa: '14/5' } as Complaint))).toHaveLength(3);
  });
});

describe('change request timeline', () => {
  it('has the form date, the registration and how it ended', () => {
    const r = {
      requestNo: 'CR-1405-009',
      formDate: '1405/08/02',
      status: 'CANCELLED',
      registeredBy: 'کارشناس رگولاتوری',
      registeredAtIso: '2026-10-25T08:00:00.000Z', // 1405/08/03
      closedAtIso: '2026-10-30T08:00:00.000Z', // 1405/08/08
      closeNote: 'تکراری',
    } as unknown as ChangeRequest;
    expect(lines(changeRequestTimeline(r))).toEqual([
      '۱۴۰۵/۰۸/۰۲ | تاریخ فرم درخواست',
      '۱۴۰۵/۰۸/۰۳ | ثبت در سامانه | CR-1405-009 | کارشناس رگولاتوری',
      '۱۴۰۵/۰۸/۰۸ | لغو درخواست | تکراری',
    ]);
    expect(changeRequestTimeline({ ...r, status: 'COMPLETED', closeNote: '' } as ChangeRequest).at(-1)?.label).toBe('بستن درخواست');
    expect(changeRequestTimeline({ ...r, status: 'OPEN', closedAtIso: undefined } as ChangeRequest)).toHaveLength(2);
  });
});

describe('batch timeline', () => {
  const base = {
    batchNo: 'COT5030106',
    mbrVersion: 3,
    issueDateFa: '1405/03/09',
    permissionDateFa: '1405/03/08',
    hasDeviation: false,
  } as unknown as BprProduct;
  const copy = (patch: Partial<Issuance>): Issuance =>
    ({ copyNo: 1, kind: 'ORIGINAL', status: 'PRINTED', printedBy: 'کارشناس QA', printedAt: '2026-05-31T08:00:00.000Z', ...patch }) as Issuance; // 1405/03/10

  it('goes from issue through printing, return, QA review and archive to destruction (seen after it)', () => {
    const b = {
      ...base,
      returnDateFa: '1405/04/20',
      returnCheck: { returnDateFa: '1405/04/20', byName: 'کارشناس QA', atIso: '2026-07-12T08:00:00.000Z' }, // 1405/04/21
      qaReview: { status: 'ACCEPTED', reasons: ['DEVIATION'], requestedAtIso: '2026-07-12T09:00:00.000Z', decidedBy: 'مدیر QA', decidedAtIso: '2026-07-14T08:00:00.000Z', note: 'بی‌اثر بر کیفیت' },
      archiveDateFa: '1405/04/25',
      expiryDateFa: '1406/03/01',
      destruction: { dateFa: '1407/03/05', reference: 'IM-14', byName: 'مدیر QA', atIso: '2028-05-26T08:00:00.000Z' },
    } as BprProduct;
    expect(lines(batchTimeline(b, [copy({}), copy({ copyNo: 2, kind: 'REPRINT', printedAt: '2026-06-01T08:00:00.000Z' }), copy({ copyNo: 3, printedAt: null })], shamsiDayNumber('1407/04/01')!))).toEqual([
      '۱۴۰۵/۰۳/۰۸ | تاریخ مجوز',
      '۱۴۰۵/۰۳/۰۹ | صدور بچ‌رکورد | MBR نسخهٔ ۳',
      '۱۴۰۵/۰۳/۱۰ | چاپ نسخهٔ کنترل‌شده | نسخهٔ ۱ | کارشناس QA',
      '۱۴۰۵/۰۳/۱۱ | چاپ مجدد | نسخهٔ ۲ | کارشناس QA',
      '۱۴۰۵/۰۴/۲۰ | برگشت از تولید',
      '۱۴۰۵/۰۴/۲۱ | تحویل و تطبیق چشمی |  | کارشناس QA',
      '۱۴۰۵/۰۴/۲۱ | ارجاع به QA | انحراف',
      '۱۴۰۵/۰۴/۲۳ | تصمیم QA | بررسی شد — پذیرفته: بی‌اثر بر کیفیت | مدیر QA',
      '۱۴۰۵/۰۴/۲۵ | بایگانی نهایی',
      '۱۴۰۶/۰۳/۰۱ | انقضای محصول',
      '۱۴۰۷/۰۳/۰۵ | امحای نسخهٔ کاغذی | صورت‌جلسهٔ IM-14 | مدیر QA',
    ]);
  });

  it('shows the expiry and the end of retention as due while they are ahead', () => {
    const b = { ...base, archiveDateFa: '1405/04/25', expiryDateFa: '1405/12/01' } as BprProduct;
    expect(lines(batchTimeline(b, [], today)).slice(-2)).toEqual([
      '۱۴۰۵/۱۲/۰۱ | انقضای محصول |  |  | planned',
      '۱۴۰۶/۱۲/۰۱ | پایان نگهداری (امحا مجاز) |  |  | planned',
    ]);
    const due = { ...base, archiveDateFa: '1404/04/25', expiryDateFa: '1404/05/01' } as BprProduct;
    expect(batchTimeline(due, [], today).at(-1)).toMatchObject({ label: 'پایان نگهداری (امحا مجاز)', planned: true, late: true });
  });

  it('records the approval of a reprocess batch', () => {
    const b = {
      ...base,
      reprocessApproval: { status: 'APPROVED', requestedBy: 'رگولاتوری', requestedAtIso: '2026-05-29T08:00:00.000Z', approvedBy: 'مدیر QA', approvedAtIso: '2026-05-30T08:00:00.000Z' },
    } as BprProduct;
    expect(lines(batchTimeline(b, [], today)).filter((l) => l.includes('ری‌پروسس'))).toEqual([
      '۱۴۰۵/۰۳/۰۸ | درخواست ری‌پروسس |  | رگولاتوری',
      '۱۴۰۵/۰۳/۰۹ | تأیید ری‌پروسس |  | مدیر QA',
    ]);
  });
});
