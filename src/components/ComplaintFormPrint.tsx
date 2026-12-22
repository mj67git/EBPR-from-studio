import React from 'react';
import { createPortal } from 'react-dom';
import { COMMITTEE_MAX, Complaint, COMPLAINT_AREAS, complaintAreasOf, verdictOf } from '../domain/complaint';
import { isoFa } from '../domain/auditLabels';
import { toPersianDigits } from '../utils/pagination';

/** Code of the company's customer complaint form */
export const COMPLAINT_FORM_CODE = 'TEM-QA-SOP-028/F.01';

const fa = (v?: string) => (v ? toPersianDigits(v) : '');
const box = (on: boolean) => (on ? '☑' : '☐');

/**
 * The customer complaint form as the company prints it (TEM-QA-SOP-028/F.01): customer, product,
 * what the complaint is about, the review's findings and whether the complaint is valid, the
 * reply letter, the committee members (who sign on paper) and the follow-up.
 * Put in the page body and shown only while the form is printed (index.css: print-complaint-form).
 */
export function ComplaintFormPrint({ complaint: c, printedBy, printedAtIso }: { complaint: Complaint; printedBy: string; printedAtIso: string }) {
  const areas = complaintAreasOf(c);
  const verdict = verdictOf(c);
  const members = Array.from({ length: COMMITTEE_MAX }, (_, i) => c.committee?.[i]);
  const line = <span className="cf-line" />;

  return createPortal(
    <div className="complaint-form-print" dir="rtl">
      <table className="cf-head">
        <tbody>
          <tr>
            <td className="cf-head-meta">
              <div>
                تاریخ: <b>{fa(c.internalFormDateFa) || line}</b>
              </div>
              <div>
                شماره: <b>{fa(c.internalFormNo) || line}</b>
              </div>
              <div>شماره صفحه: ۱ از ۱</div>
            </td>
            <td className="cf-head-title">
              <div className="cf-company">شرکت تولید مواد اولیه داروپخش (تماد)</div>
              <div className="cf-title">فرم شکایت مشتری</div>
            </td>
            <td className="cf-head-logo">
              <img src="/brand/temad-logo.png" alt="لوگوی شرکت" />
            </td>
          </tr>
        </tbody>
      </table>

      <table className="cf-body">
        <colgroup>
          <col style={{ width: '17%' }} />
          <col style={{ width: '33%' }} />
          <col style={{ width: '17%' }} />
          <col style={{ width: '33%' }} />
        </colgroup>
        <tbody>
          <tr>
            <th colSpan={4} className="cf-section">
              مشخصات مشتری
            </th>
          </tr>
          <tr>
            <th>نام شرکت:</th>
            <td>{c.complainant}</td>
            <th>تلفن تماس:</th>
            <td dir="ltr" className="cf-num">
              {fa(c.customerPhone)}
            </td>
          </tr>
          <tr>
            <th rowSpan={2}>آدرس شرکت:</th>
            <td rowSpan={2}>{c.customerAddress}</td>
            <th>فاکس:</th>
            <td dir="ltr" className="cf-num">
              {fa(c.customerFax)}
            </td>
          </tr>
          <tr>
            <th>تاریخ دریافت شکایت:</th>
            <td className="cf-num">{fa(c.receivedDateFa)}</td>
          </tr>
          <tr>
            <th colSpan={4} className="cf-section">
              شکایت از محصول
            </th>
          </tr>
          <tr>
            <th>نام محصول:</th>
            <td>{c.productName}</td>
            <td colSpan={2}>
              <div>
                شماره بچ: <b dir="ltr">{c.batchNo || '—'}</b>
              </div>
              <div>
                تاریخ ارسال محموله به مشتری: <b>{fa(c.shipmentDateFa)}</b>
              </div>
            </td>
          </tr>
          <tr>
            <th colSpan={4} className="cf-section">
              زمینه شکایت
            </th>
          </tr>
          <tr>
            <td colSpan={4}>
              <div className="cf-areas">
                {COMPLAINT_AREAS.map((a) => (
                  <span key={a.id}>
                    <span className="cf-box">{box(areas.includes(a.id))}</span> {a.titleFa}
                    {a.id === 'OTHER' && c.otherArea ? `: ${c.otherArea}` : ''}
                  </span>
                ))}
              </div>
            </td>
          </tr>
          <tr>
            <td colSpan={4} className="cf-text">
              <b>شرح شکایت: </b>
              {c.customerLetterNo && (
                <>
                  طبق نامه {fa(c.customerLetterNo)} مورخ {fa(c.customerLetterDateFa)}،{' '}
                </>
              )}
              {c.description}
            </td>
          </tr>
          <tr>
            <td colSpan={4} className="cf-text cf-results">
              <b>نتایج حاصل از بررسی شکایت: </b>
              <div className="cf-pre">{c.investigation}</div>
              <div className="cf-verdict">
                <span>
                  <span className="cf-box">{box(verdict === 'ACCEPTED')}</span> شکایت وارد است
                </span>
                <span>
                  <span className="cf-box">{box(verdict === 'REJECTED')}</span> شکایت وارد نیست
                </span>
              </div>
            </td>
          </tr>
          <tr>
            <td colSpan={4}>
              <b>تاریخ / شماره نامه پاسخ به مشتری: </b>
              {c.replyLetterNo ? (
                <>
                  {fa(c.replyLetterDateFa)} / {fa(c.replyLetterNo)}
                </>
              ) : (
                line
              )}
            </td>
          </tr>
          <tr>
            <th colSpan={4} className="cf-section cf-start">
              تایید اعضای کمیته بررسی شکایت مشتری:
            </th>
          </tr>
          <tr>
            <td colSpan={4} className="cf-committee-cell">
              <table className="cf-committee">
                <tbody>
                  <tr>
                    {members.map((m, i) => (
                      <td key={i}>
                        <div>{toPersianDigits(i + 1)}- نام و نام خانوادگی</div>
                        <div className="cf-member">{m ? `${m.name}${m.role ? ` (${m.role})` : ''}` : ''}</div>
                        <div>تاریخ و امضاء</div>
                        <div className="cf-sign" />
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <th colSpan={4} className="cf-section">
              پیگیری شکایت
            </th>
          </tr>
          <tr>
            <td colSpan={4} className="cf-committee-cell">
              <table className="cf-committee">
                <tbody>
                  <tr>
                    <td>
                      <div>تاریخ دریافت فرم ارزیابی رضایت از روند رسیدگی به شکایت:</div>
                      <div className="cf-member">{fa(c.satisfactionFormDateFa)}</div>
                    </td>
                    <td>
                      <div>امضاء مدیر تضمین کیفیت:</div>
                      <div className="cf-sign" />
                    </td>
                    <td>
                      <div>امضاء مسئول فنی:</div>
                      <div className="cf-sign" />
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>

      <div className="cf-foot">
        <span dir="ltr">{COMPLAINT_FORM_CODE}</span>
        <span>
          چاپ از سامانه: <span dir="ltr">{c.complaintNo}</span> · {printedBy} · {isoFa(printedAtIso)}
          {c.closedAtIso && <> · بسته‌شده با امضای الکترونیکی {c.closedBy} در {isoFa(c.closedAtIso)}</>}
        </span>
      </div>
    </div>,
    document.body
  );
}
