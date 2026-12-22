/**
 * How the audit trail and the record histories are shown in Persian: dates and times (Tehran),
 * the names of the recorded actions and of who acted.
 */
import { isoDay, jalaliOfDay } from './reportSeries';

const fa = (s: string) => s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

/** Shamsi date (and time, Tehran) of an ISO time */
export function isoFa(iso: string | null | undefined, withTime = false): string {
  const day = isoDay(iso);
  if (day === null || !iso) return '—';
  const j = jalaliOfDay(day);
  const date = `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
  if (!withTime) return fa(date);
  const t = new Date(Date.parse(iso) + 3.5 * 3_600_000);
  return fa(`${date} ${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`);
}

/** Persian name of every action the audit trail records: the trail's filter, its rows and its Excel */
export const AUDIT_ACTION_FA: Record<string, string> = {
  LOGIN: 'ورود به سامانه',
  LOGOUT: 'خروج از سامانه',
  LOGIN_FAILED: 'ورود ناموفق',
  LOGIN_REJECTED_LOCKED: 'ورود رد شده (حساب قفل)',
  ACCOUNT_LOCKED: 'قفل شدن حساب',
  PASSWORD_CHANGED: 'تغییر رمز عبور',
  USER_CREATED: 'ایجاد کاربر',
  USER_UPDATED: 'ویرایش کاربر یا نقش',
  USER_PASSWORD_RESET: 'بازنشانی رمز کاربر',
  E_SIGNATURE: 'امضای الکترونیکی',
  E_SIGNATURE_FAILED: 'امضای الکترونیکی ناموفق',
  MBR_CREATED: 'ایجاد MBR',
  MBR_IMPORTED: 'ورود MBR از Word',
  MBR_VERSION_CREATED: 'ایجاد نسخهٔ جدید MBR',
  MBR_DRAFT_UPDATED: 'ویرایش پیش‌نویس MBR',
  MBR_DRAFT_DISCARDED: 'حذف پیش‌نویس MBR',
  MBR_SUBMITTED: 'ارسال MBR برای تأیید',
  MBR_RETURNED_TO_DRAFT: 'برگشت MBR به پیش‌نویس',
  MBR_APPROVED: 'تأیید و لازم‌الاجرا شدن MBR',
  MBR_SUPERSEDED: 'منسوخ شدن نسخهٔ MBR',
  MBR_SPECIMEN_PDF_GENERATED: 'تولید PDF نمونهٔ MBR',
  ROLE_PERMISSIONS_CHANGED: 'تغییر ماتریس دسترسی',
  BATCH_PDF_GENERATED: 'تولید PDF بچ',
  BATCH_REPROCESS_ISSUED: 'صدور بچ ری‌پروسس',
  CHANGE_REQUEST_CANCELLED: 'لغو درخواست تغییر',
  DEMO_CATALOG_SEEDED: 'بارگذاری کاتالوگ نمونه',
  BATCH_ISSUED: 'صدور بچ',
  BATCH_BLEND_ISSUED: 'صدور بچ مخلوطی',
  BATCH_HEADER_UPDATED: 'اصلاح مشخصات بچ',
  BATCH_TRACKING_UPDATED: 'ثبت تاریخ برگشت / بایگانی / انحراف',
  BATCH_RETURN_CHECKED: 'تحویل و تطبیق چشمی بچ‌رکورد',
  BATCH_RECONCILED: 'تطبیق صفحات با بارکد',
  BATCH_QA_REVIEWED: 'تصمیم QA دربارهٔ انحراف / راندمان',
  BATCH_REPROCESS_REQUESTED: 'درخواست ری‌پروسس',
  BATCH_REPROCESS_APPROVED: 'تأیید ری‌پروسس',
  BATCH_REPROCESS_REJECTED: 'رد درخواست ری‌پروسس',
  BATCH_DESTROYED: 'ثبت امحای بچ‌رکورد',
  COPY_ISSUED: 'چاپ نسخهٔ کنترل‌شده',
  COPY_PRINT_FAILED: 'چاپ ناموفق نسخه',
  REPRINT_REQUESTED: 'درخواست چاپ مجدد',
  REPRINT_APPROVED: 'تأیید چاپ مجدد',
  REPRINT_REJECTED: 'رد چاپ مجدد',
  DOCUMENT_UPLOADED: 'بارگذاری فایل اسکن',
  CHANGE_REQUEST_REGISTERED: 'ثبت درخواست تغییر',
  CHANGE_REQUEST_UPDATED: 'ویرایش درخواست تغییر',
  CHANGE_REQUEST_COMPLETED: 'بستن درخواست تغییر',
  CHANGE_REQUEST_VERSION_OPENED: 'باز کردن نسخه روی درخواست تغییر',
  CHANGE_REQUEST_VERSION_DISCARDED: 'حذف نسخهٔ باز شده روی درخواست',
  PRODUCT_RENAMED: 'اصلاح نام محصول',
  PRODUCT_MOVED_TO_LINE: 'انتقال محصول به خط دیگر',
  PRODUCT_DELETED: 'حذف کامل محصول (مدیر سامانه)',
  FORM_CODES_CHANGED: 'تغییر کد فرم‌ها',
  STAGE_ALERT_DAYS_CHANGED: 'تغییر مهلت مراحل',
  QUALITY_ALERT_DAYS_CHANGED: 'تغییر مهلت‌های دفترهای کیفیت',
  INITIAL_LOAD_ENABLED: 'فعال‌سازی ورود اولیه',
  INITIAL_LOAD_DISABLED: 'غیرفعال‌سازی ورود اولیه',
  REPORT_EXPORTED: 'تهیهٔ خروجی گزارش',
  COMPLAINT_REGISTERED: 'ثبت شکایت مشتری',
  COMPLAINT_UPDATED: 'ویرایش / بررسی شکایت مشتری',
  COMPLAINT_CLOSED: 'بستن شکایت مشتری',
  CAPA_REGISTERED: 'ثبت اقدام اصلاحی و پیشگیرانه (CAPA)',
  CAPA_UPDATED: 'ویرایش / پیگیری CAPA',
  CAPA_CLOSED: 'بستن CAPA',
};
export const auditActionFa = (action: string) => AUDIT_ACTION_FA[action] ?? action;

/** Who acted, as shown: the app's own account (server/repositories/audit.ts SYSTEM_ACTOR) is «سامانه» */
export const actorFa = (fullName: string, username: string) => (username === 'system' ? 'سامانه' : fullName);
