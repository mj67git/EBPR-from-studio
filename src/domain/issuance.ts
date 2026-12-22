/**
 * Controlled issuance of the paper batch record (EU GMP Ch.4 §4.20, 21 CFR 211.186/188):
 * every printed copy has a serial, every page a QR code, reprints need approval, and the
 * returned record is reconciled page by page against what was issued.
 */

import type { BprProduct } from '../types/bpr';

export type IssuanceKind = 'ORIGINAL' | 'REPRINT';

/**
 * REQUESTED → APPROVED → PRINTING → ISSUED → RETURNED (reprints start as REQUESTED;
 * the original copy starts at PRINTING). REJECTED ends a request; VOIDED marks a copy
 * replaced by a full reprint; FAILED a print that did not complete.
 */
export type IssuanceStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PRINTING'
  | 'FAILED'
  | 'ISSUED'
  | 'VOIDED'
  | 'RETURNED';

export interface Issuance {
  id: string;
  batchId: string;
  batchNo: string;
  copyNo: number;
  serial: string;
  kind: IssuanceKind;
  status: IssuanceStatus;
  /** Page numbers of a partial reprint; null = the whole document */
  pages: number[] | null;
  totalPages: number | null;
  reason: string | null;
  requestedBy: string;
  requestedByMe?: boolean;
  requestedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  printedBy: string | null;
  printedAt: string | null;
  voidReason: string | null;
}

/** What the renderer prints on a controlled copy */
export interface ControlledCopyInfo {
  serial: string;
  copyNo: number;
  kind: IssuanceKind;
  issuedAtIso: string;
  issuedBy: string;
  /** Server signature of the serial (HMAC), embedded in every page's QR code */
  signature: string;
}

export const ISSUANCE_STATUS_LABELS_FA: Record<IssuanceStatus, string> = {
  REQUESTED: 'در انتظار تأیید چاپ مجدد',
  APPROVED: 'تأیید شده — آماده چاپ',
  REJECTED: 'رد شده',
  PRINTING: 'در حال چاپ',
  FAILED: 'چاپ ناموفق',
  ISSUED: 'صادر شده؛ تطبیق نسخه باز',
  VOIDED: 'باطل شده',
  RETURNED: 'برگشت و تطبیق شده',
};

const QR_PREFIX = 'BPR1';

/** Copy serial, e.g. COT5030107-C01 (copy 1 is the original) */
export function serialFor(batchNo: string, copyNo: number): string {
  return `${batchNo.trim().toUpperCase()}-C${String(copyNo).padStart(2, '0')}`;
}

/**
 * QR content of one printed page. Upper-case with ':' separators so it fits the compact
 * alphanumeric QR mode: BPR1:<serial>:<page>:<total>:<signature>
 */
export function encodePageCode(serial: string, page: number, total: number, signature: string): string {
  return [QR_PREFIX, serial.toUpperCase(), page, total, signature.toUpperCase()].join(':');
}

export interface PageCode {
  serial: string;
  page: number;
  total: number;
  signature: string;
}

export function parsePageCode(text: string): PageCode | null {
  const parts = text.trim().toUpperCase().split(':');
  if (parts.length !== 5 || parts[0] !== QR_PREFIX) return null;
  const [, serial, page, total, signature] = parts;
  const pageNo = Number(page);
  const totalNo = Number(total);
  if (!serial || !Number.isInteger(pageNo) || !Number.isInteger(totalNo) || pageNo < 1 || pageNo > totalNo) {
    return null;
  }
  return { serial, page: pageNo, total: totalNo, signature };
}

export type ScanStatus =
  | 'OK'
  | 'DUPLICATE'
  | 'UNREADABLE'
  | 'UNKNOWN_COPY'
  | 'INVALID_SIGNATURE'
  | 'VOIDED_COPY'
  | 'NOT_IN_COPY'
  | 'WRONG_PAGE_COUNT';

export const SCAN_STATUS_LABELS_FA: Record<ScanStatus, string> = {
  OK: 'معتبر',
  DUPLICATE: 'تکراری',
  UNREADABLE: 'کد نامعتبر',
  UNKNOWN_COPY: 'متعلق به این بچ نیست',
  INVALID_SIGNATURE: 'امضای کد نامعتبر (احتمال جعل)',
  VOIDED_COPY: 'از نسخه باطل‌شده',
  NOT_IN_COPY: 'این صفحه در آن نسخه چاپ نشده',
  WRONG_PAGE_COUNT: 'تعداد صفحات مغایر',
};

export interface ScanResult {
  code: string;
  status: ScanStatus;
  serial?: string;
  page?: number;
}

export interface ReconciliationReport {
  totalPages: number;
  foundPages: number[];
  missingPages: number[];
  results: ScanResult[];
  /** All pages present from valid copies and no suspicious page scanned */
  complete: boolean;
  /** Recorded QR checks add custody details for each physical copy. */
  method?: 'QR' | 'VISUAL';
  returnedCopies?: { id: string; serial: string }[];
  outstandingCopies?: { id: string; serial: string; missingPages: number[] }[];
}

/**
 * Checks scanned page codes against the copies issued for one batch.
 * `isSignatureValid` is supplied by the server (which holds the signing key); clients that
 * cannot verify pass nothing and get a provisional report.
 */
export function reconcilePages(input: {
  issuances: Issuance[];
  codes: string[];
  isSignatureValid?: (code: PageCode) => boolean;
}): ReconciliationReport {
  const fullCopies = input.issuances.filter((i) => i.pages === null && i.totalPages);
  const totalPages = fullCopies.reduce((max, i) => Math.max(max, i.totalPages ?? 0), 0);
  const bySerial = new Map(input.issuances.map((i) => [i.serial.toUpperCase(), i]));
  const found = new Set<number>();
  const seen = new Set<string>();
  const results: ScanResult[] = [];

  for (const raw of input.codes) {
    const code = raw.trim();
    if (!code) continue;
    const parsed = parsePageCode(code);
    if (!parsed) {
      results.push({ code, status: 'UNREADABLE' });
      continue;
    }
    const base = { code, serial: parsed.serial, page: parsed.page };
    const key = `${parsed.serial}:${parsed.page}`;
    const copy = bySerial.get(parsed.serial);
    let status: ScanStatus;
    if (!copy) status = 'UNKNOWN_COPY';
    else if (input.isSignatureValid && !input.isSignatureValid(parsed)) status = 'INVALID_SIGNATURE';
    else if (copy.status === 'VOIDED') status = 'VOIDED_COPY';
    else if (copy.status !== 'ISSUED' && copy.status !== 'RETURNED') status = 'UNKNOWN_COPY';
    else if (parsed.total !== totalPages) status = 'WRONG_PAGE_COUNT';
    else if (copy.pages && !copy.pages.includes(parsed.page)) status = 'NOT_IN_COPY';
    else if (seen.has(key)) status = 'DUPLICATE';
    else status = 'OK';

    seen.add(key);
    if (status === 'OK') found.add(parsed.page);
    results.push({ ...base, status });
  }

  const missingPages: number[] = [];
  for (let p = 1; p <= totalPages; p++) if (!found.has(p)) missingPages.push(p);
  const suspicious = results.some((r) => r.status !== 'OK' && r.status !== 'DUPLICATE');
  return {
    totalPages,
    foundPages: [...found].sort((a, b) => a - b),
    missingPages,
    results,
    complete: totalPages > 0 && missingPages.length === 0 && !suspicious,
  };
}

/** Parses "3, 7-9" into [3, 7, 8, 9] within 1..total; returns null when invalid */
export function parsePageList(text: string, total: number): number[] | null {
  const pages = new Set<number>();
  const normalized = text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[،]/g, ',');
  for (const part of normalized.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to > total || from > to) return null;
    for (let p = from; p <= to; p++) pages.add(p);
  }
  return pages.size ? [...pages].sort((a, b) => a - b) : null;
}

/**
 * When the controlled copy of each batch was first printed, by batch id: production starts then.
 * Null where the copies are not known (not read yet, or the request failed).
 */
export type FirstPrints = ReadonlyMap<string, string>;

/** The first print of each batch, whatever became of that copy later (voided, returned); unprinted batches are left out */
export function firstPrints(issuances: ReadonlyArray<Pick<Issuance, 'batchId' | 'printedAt'>>): Map<string, string> {
  const first = new Map<string, string>();
  for (const i of issuances) {
    if (!i.printedAt) continue;
    const seen = first.get(i.batchId);
    if (!seen || Date.parse(i.printedAt) < Date.parse(seen)) first.set(i.batchId, i.printedAt);
  }
  return first;
}

/** Issued but its controlled copy not printed yet, so not in production; false while the copies are not known */
export const awaitsPrint = (batch: BprProduct, prints: FirstPrints | null): boolean =>
  batch.status === 'IN_PROGRESS' && prints !== null && !prints.has(batch.id);
