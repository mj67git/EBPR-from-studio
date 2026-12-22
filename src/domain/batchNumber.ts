import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { formatShamsiDate, parseShamsiString, toEnglishDigits, type JalaliDateParts } from '../utils/shamsiDate';

/**
 * Batch numbers: the product's three letters, the last digit of the Shamsi year, the month (01–12),
 * then 0 and a three-digit sequence that starts at 100 each year and goes up by one for each
 * batch of the product (COT5090100). Pellet production lot groups leave out the 0 (OPP509100);
 * each lot appends its number, 1–4. Blended batches have a sequence of their own from 900
 * (COT5090900), which the other batches do not count. Reprocess batches are numbered on the
 * original batch (`nextReprocessBatchNo`).
 */
const BATCH = /^[A-Z]+\d\d{2}0(\d{3})$/;
const LOT_GROUP = /^[A-Z]+\d\d{2}(\d{3})$/;
const FIRST = 100;
const BLEND_FROM = 900;

export const MAX_BATCH_RANGE = 50;

export function canIssueBatchRange(mbr: MasterBatchRecord): boolean {
  return mbr.status === 'EFFECTIVE' && !mbr.pelletRole && !mbr.reprocessOfProductId && !mbr.blendOfProductId;
}

export function batchNumbersInRange(first: string, last: string, mbrCode: string, issueDateFa: string):
  { numbers: string[]; date: JalaliDateParts; error?: never } | { numbers?: never; error: string } {
  const date = parseShamsiString(issueDateFa);
  if (!date || toEnglishDigits(formatShamsiDate(date.jy, date.jm, date.jd)) !== toEnglishDigits(issueDateFa.trim())) {
    return { error: 'تاریخ صدور معتبر نیست.' };
  }
  const letters = mbrCode.split('-')[0].trim().toUpperCase();
  const prefix = `${letters}${date.jy % 10}${String(date.jm).padStart(2, '0')}0`;
  const sequence = (value: string) => {
    const number = toEnglishDigits(value.trim()).toUpperCase();
    const suffix = number.slice(prefix.length);
    return number.startsWith(prefix) && /^\d{3}$/.test(suffix) ? Number(suffix) : NaN;
  };
  const start = sequence(first);
  const end = sequence(last);
  if (!/^[A-Z]+$/.test(letters) || ![start, end].every((n) => n >= FIRST && n < BLEND_FROM)) {
    return { error: 'ابتدا و انتهای بازه باید شمارهٔ عادی همین ماده و ماه صدور، با دنبالهٔ ۱۰۰ تا ۸۹۹ باشند.' };
  }
  if (end < start) return { error: 'شمارهٔ پایان باید برابر یا بزرگ‌تر از شمارهٔ شروع باشد.' };
  const count = end - start + 1;
  if (count > MAX_BATCH_RANGE) return { error: 'در هر درخواست حداکثر ۵۰ بچ‌رکورد قابل صدور است.' };
  return { numbers: Array.from({ length: count }, (_, index) => `${prefix}${start + index}`), date };
}

type NumberedBatch = Pick<BprProduct, 'batchNo' | 'shamsiYear'> & Partial<Pick<BprProduct, 'isReprocessBatch' | 'lotGroupNo'>>;

export function suggestBatchNo(input: {
  /** The product's letters (COT) */
  letters: string;
  /** Shamsi year and month of the issue date */
  jy: number;
  jm: number;
  /** Batches already issued for the product */
  productBatches: NumberedBatch[];
  /** Every batch number in use, upper case */
  taken: Set<string>;
  /** A pellet production lot group */
  lotGroup?: boolean;
  /** A blended batch (its product's batches are those of the product blended) */
  blend?: boolean;
}): string {
  const letters = input.letters.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(letters)) return '';
  const pattern = input.lotGroup ? LOT_GROUP : BATCH;
  let next = input.blend ? BLEND_FROM : FIRST;
  for (const b of input.productBatches) {
    if (b.isReprocessBatch || b.shamsiYear !== String(input.jy)) continue;
    const seq = Number(pattern.exec(input.lotGroup ? b.lotGroupNo ?? '' : b.batchNo.toUpperCase())?.[1] ?? NaN);
    if (seq >= BLEND_FROM === !!input.blend && seq >= next) next = seq + 1;
  }
  const head = `${letters}${input.jy % 10}${String(input.jm).padStart(2, '0')}${input.lotGroup ? '' : '0'}`;
  const inUse = (n: number) => input.taken.has(input.lotGroup ? `${head}${n}1` : `${head}${n}`);
  while (inUse(next)) next++;
  return `${head}${next}`;
}
