/**
 * Pellet unit (بخش پلت). A production record is issued as lots: the number OPP508134 is the lot
 * group and its lots are OPP5081341 … OPP5081344 (four by default), each a batch record of its
 * own. A packaging record (e.g. OPP5080130) blends lots; their weights, recorded in the table
 * «جدول اطلاعات بچ های مخلوطی محصول میانی», add up to its batch size (domain/mbr withMixedLots).
 */
import type { BatchIssueHeader, BprProduct, MasterBatchRecord } from '../types/bpr';
import { issueBatchFromMbr, MbrWorkflowError } from './mbr';

export const DEFAULT_LOT_COUNT = 4;
/** Lots are numbered with one digit after the group number */
export const MAX_LOT_COUNT = 9;

export const lotNumbers = (group: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${group.trim().toUpperCase()}${i + 1}`);

/** Lots of a pellet production record, issued together */
export function createPelletLots(input: {
  mbr: MasterBatchRecord;
  /** batchNo is the lot group number */
  header: BatchIssueHeader;
  lotCount: number;
  existingBatches: BprProduct[];
}): BprProduct[] {
  const { mbr, header, lotCount } = input;
  if (mbr.pelletRole !== 'PRODUCTION') throw new MbrWorkflowError(`${mbr.code} بچ‌رکورد پروداکشن پلت نیست.`);
  const group = header.batchNo.trim().toUpperCase();
  if (!/^[A-Z]{2,5}\d+$/.test(group)) {
    throw new MbrWorkflowError('شماره گروه لات باید سه حرف اختصاری و عدد باشد (مثلاً OPP508134).');
  }
  if (!Number.isInteger(lotCount) || lotCount < 1 || lotCount > MAX_LOT_COUNT) {
    throw new MbrWorkflowError(`تعداد لات‌ها باید بین ۱ تا ${MAX_LOT_COUNT} باشد.`);
  }
  const lots: BprProduct[] = [];
  for (const [i, batchNo] of lotNumbers(group, lotCount).entries()) {
    const lot = issueBatchFromMbr(mbr, { ...header, batchNo }, [...input.existingBatches, ...lots], true);
    lots.push({ ...lot, lotGroupNo: group, lotIndex: i + 1, lotCount });
  }
  return lots;
}

type PelletProduct = { productId: string; latest: Pick<MasterBatchRecord, 'pelletRole' | 'code' | 'nameFa' | 'unitId'> };
const baseName = (nameFa: string) => nameFa.replace(/\(\s*بسته[\s‌]*بندی\s*\)/g, '').replace(/[\s‌]+/g, ' ').trim();
const codeLetters = (code: string) => (code.split('-')[0] || '').trim().toUpperCase();

/**
 * The packaging record of each pellet production record (production product id → packaging
 * product id): same line, and the same name without «(بسته بندی)», else the same code letters
 * (OPP-01 / OPP-02) when only one packaging record has them.
 */
export function pairPelletProducts(products: PelletProduct[]): Map<string, string> {
  const pairs = new Map<string, string>();
  const productions = products.filter((p) => p.latest.pelletRole === 'PRODUCTION');
  for (const pack of products.filter((p) => p.latest.pelletRole === 'PACKAGING')) {
    const sameLine = productions.filter((p) => p.latest.unitId === pack.latest.unitId && !pairs.has(p.productId));
    const byName = sameLine.filter((p) => baseName(p.latest.nameFa) === baseName(pack.latest.nameFa));
    const byCode = sameLine.filter((p) => codeLetters(p.latest.code) === codeLetters(pack.latest.code));
    const mother = byName.length === 1 ? byName[0] : byCode.length === 1 ? byCode[0] : undefined;
    if (mother) pairs.set(mother.productId, pack.productId);
  }
  return pairs;
}
