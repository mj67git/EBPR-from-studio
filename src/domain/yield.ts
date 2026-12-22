/**
 * Yield of a returned batch (TEM-QA-SOP-022 §7-2-10-1: yield = actual / standard × 100). The user
 * reads the final yield from the returned paper record; the program compares it with the
 * product's allowed range only to suggest whether it is in range, and the user decides.
 */
import type { YieldReference, YieldStatus } from '../types/bpr';

export const YIELD_STATUS_FA: Record<YieldStatus, string> = {
  IN_RANGE: 'داخل محدودهٔ مجاز',
  BELOW: 'کمتر از محدودهٔ مجاز',
  ABOVE: 'بیشتر از محدودهٔ مجاز',
};

/** A reference with neither a quantity nor a range tells the user nothing */
export const hasYieldReference = (ref: YieldReference | undefined): ref is YieldReference =>
  !!ref && (ref.standardQuantity !== null || ref.minPercent !== null || ref.maxPercent !== null);

/** In range, below or above the allowed range; null when no range is defined or no yield given */
export function suggestYieldStatus(percent: number | null, ref: YieldReference | undefined): YieldStatus | null {
  if (percent === null || !Number.isFinite(percent) || !ref) return null;
  if (ref.minPercent === null && ref.maxPercent === null) return null;
  if (ref.minPercent !== null && percent < ref.minPercent) return 'BELOW';
  if (ref.maxPercent !== null && percent > ref.maxPercent) return 'ABOVE';
  return 'IN_RANGE';
}

/** «۹۵–۱۰۲٪», «حداقل ۹۵٪» or «حداکثر ۱۰۲٪» */
export function describeYieldRange(ref: YieldReference | undefined): string | null {
  if (!ref || (ref.minPercent === null && ref.maxPercent === null)) return null;
  if (ref.minPercent !== null && ref.maxPercent !== null) return `${ref.minPercent}–${ref.maxPercent}%`;
  return ref.minPercent !== null ? `حداقل ${ref.minPercent}%` : `حداکثر ${ref.maxPercent}%`;
}

/** Problems of a reference entered in the MBR editor */
export function yieldReferenceProblems(ref: YieldReference | undefined): string[] {
  if (!ref) return [];
  const problems: string[] = [];
  if (ref.standardQuantity !== null && !(ref.standardQuantity > 0)) problems.push('مقدار استاندارد محصول باید بزرگ‌تر از صفر باشد.');
  for (const v of [ref.minPercent, ref.maxPercent]) {
    if (v !== null && !(v >= 0 && v <= 1000)) problems.push('محدودهٔ راندمان باید عددی بین ۰ و ۱۰۰۰ درصد باشد.');
  }
  if (ref.minPercent !== null && ref.maxPercent !== null && ref.minPercent > ref.maxPercent) {
    problems.push('حداقل راندمان از حداکثر آن بیشتر است.');
  }
  return [...new Set(problems)];
}

/**
 * Yield reference at a batch's size: the one copied (and scaled) when the batch was issued, else
 * the MBR's scaled by the batch size (batches issued before the reference existed)
 */
export function referenceForBatch(
  batch: { yieldReference?: YieldReference; batchSizeNumeric: number },
  mbr: { yieldReference?: YieldReference; defaultBatchSizeNumeric: number } | undefined
): YieldReference | undefined {
  if (batch.yieldReference) return batch.yieldReference;
  const ref = mbr?.yieldReference;
  if (!ref) return undefined;
  const factor = batch.batchSizeNumeric > 0 && mbr.defaultBatchSizeNumeric > 0 ? batch.batchSizeNumeric / mbr.defaultBatchSizeNumeric : 1;
  return ref.standardQuantity === null ? ref : { ...ref, standardQuantity: Math.round(ref.standardQuantity * factor * 1000) / 1000 };
}
