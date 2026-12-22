import { BprProduct, RenderedBprPage } from '../types/bpr';
import { ChunkLimits, chunkLimitKey } from './pagination';

/** Overflow below this many CSS pixels is treated as sub-pixel rounding, not clipping. */
export const OVERFLOW_TOLERANCE_PX = 0.5;

export type FitPlan =
  | { kind: 'FITTED' }
  | { kind: 'ADJUST'; limits: ChunkLimits }
  | { kind: 'UNFITTABLE'; pageNumbers: number[] };

/**
 * Decides the next pagination adjustment from measured overflow.
 *
 * Only the first overflowing multi-row page is shrunk per iteration, by moving its last row
 * to the next page. Pages before it are unaffected, so their start indexes (the limit keys)
 * stay stable and limits only ever decrease: the loop always terminates.
 * A page that cannot be shrunk (single-row chunk or fixed form) is reported as UNFITTABLE so
 * the document is blocked from printing instead of being silently clipped.
 */
export function planFitAdjustment(
  pages: RenderedBprPage[],
  overflowingPageNumbers: number[],
  currentLimits: ChunkLimits,
  /** Rows of a page that must move to free its overflow (rowsToFree); one when not known */
  rowsToMove: (pageNumber: number) => number = () => 1
): FitPlan {
  if (overflowingPageNumbers.length === 0) {
    return { kind: 'FITTED' };
  }

  const overflowing = new Set(overflowingPageNumbers);
  const fixable = pages.find(
    (p) =>
      overflowing.has(p.pageNumber) &&
      p.chunkSection !== undefined &&
      p.chunkStartIndex !== undefined &&
      (p.chunkItemCount ?? 0) > 1
  );

  if (!fixable) {
    return { kind: 'UNFITTABLE', pageNumbers: [...overflowing].sort((a, b) => a - b) };
  }

  const key = chunkLimitKey(fixable.chunkSection!, fixable.chunkStartIndex!);
  return {
    kind: 'ADJUST',
    limits: { ...currentLimits, [key]: Math.max(1, (fixable.chunkItemCount ?? 1) - Math.max(1, rowsToMove(fixable.pageNumber))) },
  };
}

/**
 * How many of a page's last rows must move to the next page to free `overflowPx`: rows are the
 * table rows of one item (a manufacturing step and its measurement rows share `data-edit-ref`),
 * measured as rendered, taken from the end until their height covers the overflow. At least one.
 */
export function rowsToFree(pageEl: HTMLElement, overflowPx: number): number {
  const items = new Map<string, { top: number; bottom: number }>();
  for (const row of Array.from(pageEl.querySelectorAll<HTMLElement>('tr[data-edit-ref]'))) {
    const rect = row.getBoundingClientRect();
    const key = row.dataset.editRef!;
    const item = items.get(key);
    if (item) {
      item.top = Math.min(item.top, rect.top);
      item.bottom = Math.max(item.bottom, rect.bottom);
    } else items.set(key, { top: rect.top, bottom: rect.bottom });
  }
  const heights = [...items.values()].map((i) => i.bottom - i.top);
  let freed = 0;
  let rows = 0;
  for (let i = heights.length - 1; i >= 0 && freed < overflowPx; i--) {
    freed += heights[i];
    rows++;
  }
  return Math.max(1, rows);
}

/**
 * Returns how many CSS pixels the content of a rendered `.a4-page` extends beyond the page's
 * content box (inside its print margins). Elements marked `data-fit-ignore` (watermarks)
 * are excluded.
 *
 * HTML table cells (`<td>`, `<th>`) expand to contain all non-positioned descendants, so measuring
 * the cell itself bounds its inline text/spans without walking thousands of inner nodes.
 */
export function measurePageOverflow(pageEl: HTMLElement): number {
  const pageRect = pageEl.getBoundingClientRect();
  const style = getComputedStyle(pageEl);
  const contentBottom = pageRect.bottom - parseFloat(style.paddingBottom || '0');

  let maxBottom = -Infinity;
  const visit = (parent: HTMLElement) => {
    for (let el = parent.firstElementChild as HTMLElement | null; el; el = el.nextElementSibling as HTMLElement | null) {
      if (el.hasAttribute('data-fit-ignore')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom > maxBottom) {
        maxBottom = rect.bottom;
      }
      const tag = el.tagName;
      if (tag !== 'TD' && tag !== 'TH' && tag !== 'COLGROUP' && tag !== 'COL') {
        visit(el);
      }
    }
  };
  visit(pageEl);

  const descendantOverflow = maxBottom === -Infinity ? 0 : maxBottom - contentBottom;
  const scrollOverflow = pageEl.scrollHeight - pageEl.clientHeight;
  return Math.max(descendantOverflow, scrollOverflow, 0);
}

function firstDiffIndex<T>(a: readonly T[], b: readonly T[]): number {
  const min = Math.min(a.length, b.length);
  for (let i = 0; i < min; i++) {
    if (a[i] !== b[i]) return i;
  }
  return a.length === b.length ? Infinity : min;
}

/**
 * Keeps previously measured chunk limits that are guaranteed unchanged between two revisions of
 * the same document (same header/forms and strictly before the first edited row and its preceding
 * page boundary). This avoids re-converging dozens of untouched pages on every edit while staying
 * 100% exact when an edited row grows or shrinks.
 */
export function preserveChunkLimits(
  prevDoc: BprProduct,
  nextDoc: BprProduct,
  prevLimits: ChunkLimits
): ChunkLimits {
  if (Object.keys(prevLimits).length === 0) return {};
  if (
    prevDoc.id !== nextDoc.id ||
    prevDoc.code !== nextDoc.code ||
    prevDoc.nameFa !== nextDoc.nameFa ||
    prevDoc.nameEn !== nextDoc.nameEn ||
    prevDoc.batchSize !== nextDoc.batchSize ||
    prevDoc.batchNo !== nextDoc.batchNo ||
    prevDoc.issueDateFa !== nextDoc.issueDateFa ||
    prevDoc.issueDateEn !== nextDoc.issueDateEn ||
    prevDoc.mbrVersion !== nextDoc.mbrVersion ||
    prevDoc.isSpecimen !== nextDoc.isSpecimen ||
    prevDoc.forms !== nextDoc.forms ||
    prevDoc.fixedPages?.header !== nextDoc.fixedPages?.header
  ) {
    return {};
  }

  const bomDiff =
    prevDoc.fixedPages?.bomMeta !== nextDoc.fixedPages?.bomMeta
      ? 0
      : firstDiffIndex(prevDoc.bomItems, nextDoc.bomItems);
  const stepsDiff =
    prevDoc.stepColumnWidths !== nextDoc.stepColumnWidths
      ? 0
      : firstDiffIndex(prevDoc.manufacturingSteps, nextDoc.manufacturingSteps);
  const recDiff =
    prevDoc.fixedPages?.reconciliationMeta !== nextDoc.fixedPages?.reconciliationMeta
      ? 0
      : firstDiffIndex(prevDoc.reconciliationRows, nextDoc.reconciliationRows);
  const packDiff =
    prevDoc.fixedPages?.weighingPackagingMeta !== nextDoc.fixedPages?.weighingPackagingMeta
      ? 0
      : firstDiffIndex(prevDoc.finalPackContainers, nextDoc.finalPackContainers);

  const kept: ChunkLimits = {};
  for (const [key, count] of Object.entries(prevLimits)) {
    const sep = key.lastIndexOf('@');
    if (sep < 0) continue;
    const section = key.slice(0, sep);
    const start = Number(key.slice(sep + 1));
    if (!Number.isInteger(start) || start < 0) continue;
    // Strictly `< diff` drops both the page holding the changed row and the page just before it
    // (in case shortening the changed row allows it to pull back up onto the preceding page).
    if (section === 'BOM' && start + count < bomDiff) kept[key] = count;
    else if (section === 'STEPS' && start + count < stepsDiff) kept[key] = count;
    else if (section === 'RECONCILIATION' && start + count < recDiff) kept[key] = count;
    else if (section === 'PACKAGING' && start + count < packDiff) kept[key] = count;
  }
  return kept;
}

/**
 * First 1-based page number that must be re-measured after an edit on an already-FITTED document.
 * Pages strictly before this number kept identical content, header, and chunk limits, so the
 * off-screen fit probe can skip mounting and measuring them entirely (huge win on 30+ page BPRs).
 */
export function verifiedPrefixBefore(
  prevDoc: BprProduct,
  nextDoc: BprProduct,
  prevPages: readonly RenderedBprPage[]
): number {
  if (prevPages.length === 0) return 1;
  if (
    prevDoc.id !== nextDoc.id ||
    prevDoc.code !== nextDoc.code ||
    prevDoc.nameFa !== nextDoc.nameFa ||
    prevDoc.nameEn !== nextDoc.nameEn ||
    prevDoc.batchSize !== nextDoc.batchSize ||
    prevDoc.batchNo !== nextDoc.batchNo ||
    prevDoc.issueDateFa !== nextDoc.issueDateFa ||
    prevDoc.issueDateEn !== nextDoc.issueDateEn ||
    prevDoc.mbrVersion !== nextDoc.mbrVersion ||
    prevDoc.isSpecimen !== nextDoc.isSpecimen ||
    prevDoc.forms !== nextDoc.forms ||
    prevDoc.extraForms !== nextDoc.extraForms ||
    prevDoc.fixedPages?.header !== nextDoc.fixedPages?.header
  ) {
    return 1;
  }

  const bomDiff =
    prevDoc.fixedPages?.bomMeta !== nextDoc.fixedPages?.bomMeta
      ? 0
      : firstDiffIndex(prevDoc.bomItems, nextDoc.bomItems);
  const stepsDiff =
    prevDoc.stepColumnWidths !== nextDoc.stepColumnWidths
      ? 0
      : firstDiffIndex(prevDoc.manufacturingSteps, nextDoc.manufacturingSteps);
  const recDiff =
    prevDoc.fixedPages?.reconciliationMeta !== nextDoc.fixedPages?.reconciliationMeta
      ? 0
      : firstDiffIndex(prevDoc.reconciliationRows, nextDoc.reconciliationRows);
  const packDiff =
    prevDoc.fixedPages?.weighingPackagingMeta !== nextDoc.fixedPages?.weighingPackagingMeta
      ? 0
      : firstDiffIndex(prevDoc.finalPackContainers, nextDoc.finalPackContainers);

  const isPageUnchanged = (p: RenderedBprPage): boolean => {
    switch (p.pageType) {
      case 'COVER':
        return prevDoc.fixedPages?.cover === nextDoc.fixedPages?.cover;
      case 'REQUEST_AND_TOC':
        return (
          prevDoc.requesterName === nextDoc.requesterName &&
          prevDoc.requesterRole === nextDoc.requesterRole &&
          prevDoc.approverName === nextDoc.approverName &&
          prevDoc.approverRole === nextDoc.approverRole &&
          prevDoc.requestRemarks === nextDoc.requestRemarks &&
          prevDoc.previousProductNameAndBatch === nextDoc.previousProductNameAndBatch &&
          prevDoc.fixedPages?.requestAndToc === nextDoc.fixedPages?.requestAndToc
        );
      case 'BOM_SHEET':
        return (
          p.chunkStartIndex !== undefined &&
          p.chunkItemCount !== undefined &&
          p.chunkStartIndex + p.chunkItemCount < bomDiff
        );
      case 'PRIMARY_WEIGHING':
        return prevDoc.fixedPages?.primaryWeighing === nextDoc.fixedPages?.primaryWeighing;
      case 'LINE_CLEARANCE_SECONDARY_WEIGHING':
        return (
          prevDoc.previousProductNameAndBatch === nextDoc.previousProductNameAndBatch &&
          prevDoc.fixedPages?.lineClearance === nextDoc.fixedPages?.lineClearance
        );
      case 'MANUFACTURING_STEPS':
        return (
          p.chunkStartIndex !== undefined &&
          p.chunkItemCount !== undefined &&
          p.chunkStartIndex + p.chunkItemCount < stepsDiff
        );
      case 'DEVIATION_ATTACHMENT':
        return prevDoc.fixedPages?.deviation === nextDoc.fixedPages?.deviation;
      case 'PACKAGING_CONTROL':
        return (
          prevDoc.packagingMaterials === nextDoc.packagingMaterials &&
          prevDoc.fixedPages?.packagingControl === nextDoc.fixedPages?.packagingControl
        );
      case 'MIXED_LOTS':
        return (
          prevDoc.packagingMaterials === nextDoc.packagingMaterials &&
          prevDoc.mixedLots === nextDoc.mixedLots &&
          prevDoc.fixedPages?.mixedLotsMeta === nextDoc.fixedPages?.mixedLotsMeta
        );
      case 'IN_PROCESS_ANALYSIS':
        return (
          prevDoc.ipqcTests === nextDoc.ipqcTests &&
          prevDoc.fixedPages?.inProcessAnalysis === nextDoc.fixedPages?.inProcessAnalysis
        );
      case 'LABEL_VERIFICATION':
        return prevDoc.fixedPages?.labelVerification === nextDoc.fixedPages?.labelVerification;
      case 'EFFICIENCY_AND_FINAL_STATUS':
        return (
          prevDoc.yieldReference === nextDoc.yieldReference &&
          prevDoc.batchSizeNumeric === nextDoc.batchSizeNumeric &&
          prevDoc.batchSizeUnit === nextDoc.batchSizeUnit &&
          prevDoc.fixedPages?.efficiency === nextDoc.fixedPages?.efficiency
        );
      case 'STAGE_RECONCILIATION':
        return prevDoc.fixedPages?.stageReconciliation === nextDoc.fixedPages?.stageReconciliation;
      case 'BATCH_RECONCILIATION':
        return (
          p.chunkStartIndex !== undefined &&
          p.chunkItemCount !== undefined &&
          p.chunkStartIndex + p.chunkItemCount < recDiff
        );
      case 'WEIGHING_AND_PACKAGING':
        return (
          p.chunkStartIndex !== undefined &&
          p.chunkItemCount !== undefined &&
          p.chunkStartIndex + p.chunkItemCount < packDiff
        );
      case 'PRODUCT_RELEASE':
        return prevDoc.fixedPages?.productRelease === nextDoc.fixedPages?.productRelease;
      default:
        return false;
    }
  };

  for (const p of prevPages) {
    if (!isPageUnchanged(p)) return p.pageNumber;
  }
  return prevPages[prevPages.length - 1].pageNumber + 1;
}
