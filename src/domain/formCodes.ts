/**
 * Codes of the forms printed on a batch record (TEM-QA-SOP-022 §11, annexes). The defaults
 * follow the program's forms; the system administrator corrects them when QA revises a form.
 * An issued batch keeps the codes it was issued with, so a later change does not alter its
 * reprints; a batch issued before the codes were kept follows the current list.
 */
import type { BprProduct, FormId } from '../types/bpr';
import { parseShamsiString } from '../utils/shamsiDate';
import { shamsiDayNumber } from './reportStats';

export type FormCodeKey = 'REQUEST' | 'CHECKLIST' | FormId;
export type FormCodes = Partial<Record<FormCodeKey, string>>;

export const FORM_CODE_DEFINITIONS: Array<{ key: FormCodeKey; titleFa: string; code: string }> = [
  { key: 'REQUEST', titleFa: 'فرم درخواست بچ‌رکورد', code: 'TEM-QA-SOP-022/F.01.00' },
  { key: 'CHECKLIST', titleFa: 'چک‌لیست مدارک تولید و آزمایشگاه', code: 'TEM-QA-SOP-022/F.02.01' },
  { key: 'MIXED_LOTS', titleFa: 'مواد بسته‌بندی مصرفی و بچ‌های مخلوطی (پلت)', code: 'TEM-QA-SOP-022/F.03.02' },
  { key: 'BOM', titleFa: 'فرم بچ شیت', code: 'TEM-QA-SOP-022/F.03.01' },
  { key: 'PRIMARY_WEIGHING', titleFa: 'چک‌لیست توزین اولیه', code: 'TEM-QA-SOP-022/F.04.00' },
  { key: 'LINE_CLEARANCE', titleFa: 'چک‌لیست پاک‌سازی خطوط و توزین ثانویه', code: 'TEM-QA-SOP-022/F.05.00' },
  { key: 'STEPS', titleFa: 'فرم مراحل تولید', code: 'TEM-QA-SOP-022/F.06.00' },
  { key: 'DEVIATION', titleFa: 'الصاق فرم انحراف و فرم توقف تولید', code: 'TEM-QA-SOP-022/F.07.00' },
  { key: 'PACKAGING_CONTROL', titleFa: 'کنترل بسته‌بندی', code: 'TEM-QA-SOP-022/F.08.01' },
  { key: 'IPQC', titleFa: 'آزمایشات حین فرآیند', code: 'TEM-QA-SOP-022/F.09.00' },
  { key: 'LABEL', titleFa: 'فرم تأیید مندرجات لیبل', code: 'TEM-QA-SOP-022/F.10.00' },
  // Was printed as TEM-QA-SOP-055/F.11.01; the SOP annex lists it under SOP-022
  { key: 'EFFICIENCY', titleFa: 'راندمان و وضعیت نهایی محصول', code: 'TEM-QA-SOP-022/F.11.01' },
  { key: 'STAGE_RECONCILIATION', titleFa: 'تطبیق مراحل مختلف تولید (پلت)', code: 'TEM-QA-SOP-022/F.11.02' },
  { key: 'RECONCILIATION', titleFa: 'فرم تطبیق بچ', code: 'TEM-QA-SOP-022/F.12.00' },
  { key: 'WEIGHING_PACKAGING', titleFa: 'توزین و بسته‌بندی', code: 'TEM-QA-SOP-022/F.13.00' },
  { key: 'RELEASE', titleFa: 'فرم آزادسازی محصول', code: 'TEM-QA-SOP-022/F.15.01' },
];

export const DEFAULT_FORM_CODES = Object.fromEntries(FORM_CODE_DEFINITIONS.map((f) => [f.key, f.code])) as Record<FormCodeKey, string>;

/** Code printed for a form of this document */
export const formCodeOf = (doc: Pick<BprProduct, 'formCodes'>, key: FormCodeKey) => doc.formCodes?.[key] || DEFAULT_FORM_CODES[key];

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9 ./_-]{2,59}$/i;

/** A code the server accepts (Latin letters, digits and . / _ -), for the form to check as it is typed */
export const isFormCode = (code: string) => CODE_PATTERN.test(code.trim());

/** Keeps the known keys with a plausible code, trimmed; refuses anything else */
export function sanitizeFormCodes(input: unknown): { codes: FormCodes; problems: string[] } {
  const codes: FormCodes = {};
  const problems: string[] = [];
  if (!input || typeof input !== 'object') return { codes, problems: ['فهرست کد فرم‌ها ارسال نشده است.'] };
  for (const def of FORM_CODE_DEFINITIONS) {
    const raw = (input as Record<string, unknown>)[def.key];
    if (raw === undefined || raw === null || raw === '') continue;
    const code = typeof raw === 'string' ? raw.trim() : '';
    if (!CODE_PATTERN.test(code)) problems.push(`کد «${def.titleFa}» معتبر نیست.`);
    else codes[def.key] = code;
  }
  return { codes, problems };
}

/** Only the codes that differ from the defaults (what is stored in the settings) */
export const overridesOf = (codes: FormCodes): FormCodes =>
  Object.fromEntries(Object.entries(codes).filter(([k, v]) => v && v !== DEFAULT_FORM_CODES[k as FormCodeKey])) as FormCodes;

/** The procedure the batch records follow, and when its revision has to be reviewed */
export interface SopReference {
  /** e.g. TEM-QA-SOP-022.01 */
  code: string;
  /** Shamsi date until which the revision is valid */
  validUntilFa: string;
}

export const DEFAULT_SOP_REFERENCE: SopReference = { code: 'TEM-QA-SOP-022.01', validUntilFa: '۱۴۰۸/۰۴/۲۸' };

/** Days before the end of validity from which the administrator is warned */
export const SOP_REVIEW_WARNING_DAYS = 90;

export function sanitizeSopReference(input: unknown): { sop: SopReference | null; problems: string[] } {
  const raw = (input ?? {}) as Record<string, unknown>;
  const code = typeof raw.code === 'string' ? raw.code.trim() : '';
  const validUntilFa = typeof raw.validUntilFa === 'string' ? raw.validUntilFa.trim() : '';
  const problems: string[] = [];
  if (!CODE_PATTERN.test(code)) problems.push('کد روش اجرایی معتبر نیست.');
  if (!parseShamsiString(validUntilFa)) problems.push('تاریخ اعتبار روش اجرایی معتبر نیست.');
  return { sop: problems.length ? null : { code, validUntilFa }, problems };
}

/** Days left in the SOP revision's validity, and whether the administrator should be warned */
export function sopValidity(sop: SopReference, todayDay: number): { daysLeft: number | null; warn: boolean } {
  const end = shamsiDayNumber(sop.validUntilFa);
  const daysLeft = end === null ? null : end - todayDay;
  return { daysLeft, warn: daysLeft !== null && daysLeft <= SOP_REVIEW_WARNING_DAYS };
}
