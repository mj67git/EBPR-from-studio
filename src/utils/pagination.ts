import { formTitleFa, resolveForms } from '../domain/recipe';
import { effectiveFormCodeOf } from '../domain/fixedPages';
import { extraFormLayout, extraFormsAfter } from '../domain/extraForm';
import {
  BomItem,
  BprPageType,
  BprPaginationResult,
  BprProduct,
  ChunkSection,
  FormId,
  FinalPackRow,
  ManufacturingStep,
  ReconciliationRow,
  RenderedBprPage,
  TocDocumentEntry,
} from '../types/bpr';

/**
 * Per-page row limits learned from measuring the rendered pages, keyed by
 * `chunkLimitKey(section, startIndex)`. A limit caps how many rows the page that starts
 * at `startIndex` may hold, overriding the row-count estimate (see `src/utils/pageFit.ts`).
 */
export type ChunkLimits = Record<string, number>;

export const chunkLimitKey = (section: ChunkSection, startIndex: number): string =>
  `${section}@${startIndex}`;

export interface PaginationOptions {
  bomRowsPerPage?: number;
  maxStepRowsPerPage?: number;
  reconciliationRowsPerPage?: number;
  packagingContainersPerPage?: number;
  chunkLimits?: ChunkLimits;
}

/**
 * Splits an array into chunks of a given size, honouring measured per-page limits.
 */
function chunkArray<T>(
  items: T[],
  chunkSize: number,
  section: ChunkSection,
  limits: ChunkLimits = {}
): Array<{ items: T[]; startIndex: number }> {
  if (items.length === 0) {
    return [{ items: [], startIndex: 0 }];
  }
  const chunks: Array<{ items: T[]; startIndex: number }> = [];
  let i = 0;
  while (i < items.length) {
    const limit = limits[chunkLimitKey(section, i)];
    const size = Math.max(1, Math.min(chunkSize, limit ?? chunkSize));
    chunks.push({
      items: items.slice(i, i + size),
      startIndex: i,
    });
    i += size;
  }
  return chunks;
}

/**
 * Smart chunking for Manufacturing Steps:
 * - Splits when a step has `forceNewPage: true`
 * - A new ProcessSection (`sectionTitleFa`) continues on the same page, under its own heading row;
 *   it starts a page only with `forceNewPage`
 * - Or when weighted row count on the current A4 page exceeds `maxStepRowsPerPage` (default 12)
 */
export function chunkManufacturingSteps(
  steps: ManufacturingStep[],
  maxStepRowsPerPage = 12,
  limits: ChunkLimits = {}
): Array<{
  steps: ManufacturingStep[];
  startIndex: number;
  sectionTitleFa?: string;
  sectionTitleEn?: string;
  includeTopSignOff?: boolean;
}> {
  if (steps.length === 0) {
    return [{ steps: [], startIndex: 0 }];
  }

  const chunks: Array<{
    steps: ManufacturingStep[];
    startIndex: number;
    sectionTitleFa?: string;
    sectionTitleEn?: string;
    includeTopSignOff?: boolean;
  }> = [];

  let currentSteps: ManufacturingStep[] = [];
  let currentStartIndex = 0;
  let currentRowWeight = 0;
  let activeSectionFa: string | undefined = undefined;
  let activeSectionEn: string | undefined = undefined;
  let pageHasTopSignOff = false;

  steps.forEach((step, idx) => {
    const stepSubRows = Math.max(1, step.measurements?.length || 1);
    // Estimate visual row weight so multi-line descriptions or 3-subrow measurements don't overflow A4
    const stepWeight = stepSubRows > 2 ? 1.35 : 1;

    const shouldBreakForExplicitFlag = step.forceNewPage && currentSteps.length > 0;
    const effectiveLimit = pageHasTopSignOff ? maxStepRowsPerPage - 2 : maxStepRowsPerPage;
    const shouldBreakForCapacity =
      currentSteps.length > 0 && currentRowWeight + stepWeight > effectiveLimit + 0.4;
    const measuredLimit = limits[chunkLimitKey('STEPS', currentStartIndex)];
    const shouldBreakForMeasuredLimit =
      measuredLimit !== undefined && currentSteps.length >= Math.max(1, measuredLimit);

    if (
      shouldBreakForExplicitFlag ||
      shouldBreakForCapacity ||
      shouldBreakForMeasuredLimit
    ) {
      chunks.push({
        steps: currentSteps,
        startIndex: currentStartIndex,
        sectionTitleFa: activeSectionFa,
        sectionTitleEn: activeSectionEn,
        includeTopSignOff: pageHasTopSignOff,
      });
      currentSteps = [];
      currentStartIndex = idx;
      currentRowWeight = 0;
      activeSectionFa = step.sectionTitleFa;
      activeSectionEn = step.sectionTitleEn;
      pageHasTopSignOff = Boolean(step.includeTopSignOff);
    } else if (currentSteps.length === 0) {
      activeSectionFa = step.sectionTitleFa;
      activeSectionEn = step.sectionTitleEn;
      pageHasTopSignOff = Boolean(step.includeTopSignOff);
    }

    currentSteps.push(step);
    currentRowWeight += stepWeight;
  });

  if (currentSteps.length > 0) {
    chunks.push({
      steps: currentSteps,
      startIndex: currentStartIndex,
      sectionTitleFa: activeSectionFa,
      sectionTitleEn: activeSectionEn,
      includeTopSignOff: pageHasTopSignOff,
    });
  }

  return chunks;
}

/**
 * Core Dynamic Pagination & Auto-Indexing Engine for TEMAD BPR Documents.
 * Automatically calculates the exact page number for every form (1-1 through 12-1),
 * splits multi-page BOM, Manufacturing Steps, Batch Reconciliation, and Final Packaging tables,
 * and populates the dynamic Table of Contents on Page 2.
 */
export function calculateBprPagination(
  product: BprProduct,
  options: PaginationOptions = {}
): BprPaginationResult {
  const bomRowsPerPage = options.bomRowsPerPage ?? 24;
  const maxStepRowsPerPage = options.maxStepRowsPerPage ?? 12;
  // Landscape sheet: 12 rows, as on the paper form
  const reconciliationRowsPerPage = options.reconciliationRowsPerPage ?? 12;
  // An upper bound: the measured fit (useFittedPagination) moves what does not fit to the next page
  const packagingContainersPerPage = options.packagingContainersPerPage ?? 80;
  const limits = options.chunkLimits ?? {};

  const pages: RenderedBprPage[] = [];
  const tocEntries: TocDocumentEntry[] = [];

  // 1. Page 1: Cover Page
  pages.push({
    pageNumber: 1,
    totalPages: 0, // populated at end
    pageType: 'COVER',
    formCode: 'TEM-QA-SOP-022',
    titleFa: `بچ رکورد ${product.nameFa}`,
    titleEn: `BPR for ${product.nameEn}`,
  });

  // 2. Page 2: Form 1-1 BPR Request Form + Form 2-1 Production & Laboratory Documents Checklist (TOC)
  const form1Page = pages.length + 1; // Always Page 2
  pages.push({
    pageNumber: form1Page,
    totalPages: 0,
    pageType: 'REQUEST_AND_TOC',
    formCode: effectiveFormCodeOf(product, 'CHECKLIST'),
    titleFa: 'فرم درخواست بچ رکورد',
    titleEn: '(BPR Request Form)',
    tocCode: '1-1',
  });
  tocEntries.push({
    code: '۱-۱',
    codeEn: '1-1',
    titleFa: 'فرم درخواست بچ رکورد',
    formCode: effectiveFormCodeOf(product, 'REQUEST'),
    startPage: form1Page,
    endPage: form1Page,
    pageCount: 1,
  });

  // 3. The configured forms in print order; each is numbered n-1 in the contents table
  const recordTitleFa = `بچ رکورد ${product.nameFa}`;
  const recordTitleEn = `BPR for ${product.nameEn}`;
  let formNumber = 1;
  const summary = { bomPages: 0, manufacturingStepPages: 0, reconciliationPages: 0, packagingPages: 0 };

  /** Appends one form's pages (one per chunk) and its contents entry */
  const addForm = <C,>(
    def: { pageType: BprPageType; formCode: string; titleFa: string },
    chunks: C[],
    toPage: (chunk: C, idx: number) => Partial<RenderedBprPage>
  ): number => {
    formNumber += 1;
    const codeEn = `${formNumber}-1`;
    const startPage = pages.length + 1;
    chunks.forEach((chunk, idx) => {
      pages.push({
        pageNumber: pages.length + 1,
        totalPages: 0,
        pageType: def.pageType,
        formCode: def.formCode,
        titleFa: recordTitleFa,
        titleEn: recordTitleEn,
        tocCode: codeEn,
        ...(chunks.length > 1 || toPage(chunk, idx).chunkSection
          ? { chunkIndex: idx + 1, totalChunks: chunks.length }
          : {}),
        ...toPage(chunk, idx),
      });
    });
    tocEntries.push({
      code: toPersianDigits(codeEn),
      codeEn,
      titleFa: def.titleFa,
      formCode: def.formCode,
      startPage,
      endPage: pages.length,
      pageCount: chunks.length,
    });
    return chunks.length;
  };
  const single = [null];

  /** The extra forms (فرم ضمیمه) placed after a form; long ones run onto more pages by blocks of rows */
  const addExtraForms = (after: FormId | 'END') => {
    for (const form of extraFormsAfter(product.extraForms, after)) {
      const { header, blocks } = extraFormLayout(form.grid, form.headerRows);
      const section: ChunkSection = `EXTRA:${form.id}`;
      // Everything on one page until measured: the fit moves what does not fit to the next page
      const chunks = chunkArray(blocks, Math.max(1, blocks.length), section, limits);
      addForm({ pageType: 'EXTRA_FORM', formCode: form.formCode ?? '', titleFa: form.titleFa }, chunks, (chunk) => {
        const rowIndexes = [...header];
        const blockStarts: Record<number, number> = {};
        chunk.items.forEach((block, i) => {
          blockStarts[rowIndexes.length] = chunk.startIndex + i;
          rowIndexes.push(...block);
        });
        return {
          chunkSection: section,
          chunkStartIndex: chunk.startIndex,
          chunkItemCount: chunk.items.length,
          extraFormChunk: { form, rowIndexes, startBlock: chunk.startIndex, blockStarts },
        };
      });
    }
  };
  const placed = resolveForms(product);

  for (const form of placed) {
    switch (form) {
      case 'MIXED_LOTS':
        addForm(
          { pageType: 'MIXED_LOTS', formCode: effectiveFormCodeOf(product, 'MIXED_LOTS'), titleFa: formTitleFa('MIXED_LOTS', product) },
          single,
          () => ({})
        );
        break;
      case 'STAGE_RECONCILIATION':
        addForm(
          { pageType: 'STAGE_RECONCILIATION', formCode: effectiveFormCodeOf(product, 'STAGE_RECONCILIATION'), titleFa: formTitleFa('STAGE_RECONCILIATION', product) },
          single,
          () => ({})
        );
        break;
      case 'BOM': {
        const chunks = chunkArray<BomItem>(product.bomItems, bomRowsPerPage, 'BOM', limits);
        summary.bomPages = addForm(
          { pageType: 'BOM_SHEET', formCode: effectiveFormCodeOf(product, 'BOM'), titleFa: 'فرم بچ شیت' },
          chunks,
          (chunk) => ({
            chunkSection: 'BOM',
            chunkStartIndex: chunk.startIndex,
            chunkItemCount: chunk.items.length,
            bomChunk: chunk,
          })
        );
        break;
      }
      case 'PRIMARY_WEIGHING':
        addForm(
          { pageType: 'PRIMARY_WEIGHING', formCode: effectiveFormCodeOf(product, 'PRIMARY_WEIGHING'), titleFa: 'چک لیست توزین اولیه' },
          single,
          () => ({})
        );
        break;
      case 'LINE_CLEARANCE':
        addForm(
          {
            pageType: 'LINE_CLEARANCE_SECONDARY_WEIGHING',
            formCode: effectiveFormCodeOf(product, 'LINE_CLEARANCE'),
            titleFa: 'چک لیست پاکسازی خطوط و انجام توزین ثانویه',
          },
          single,
          () => ({})
        );
        break;
      case 'STEPS': {
        const chunks = chunkManufacturingSteps(product.manufacturingSteps, maxStepRowsPerPage, limits);
        summary.manufacturingStepPages = addForm(
          { pageType: 'MANUFACTURING_STEPS', formCode: effectiveFormCodeOf(product, 'STEPS'), titleFa: formTitleFa('STEPS', product) },
          chunks,
          (chunk) => ({
            chunkSection: 'STEPS',
            chunkStartIndex: chunk.startIndex,
            chunkItemCount: chunk.steps.length,
            stepsChunk: chunk,
          })
        );
        break;
      }
      case 'DEVIATION':
        addForm(
          {
            pageType: 'DEVIATION_ATTACHMENT',
            formCode: effectiveFormCodeOf(product, 'DEVIATION'),
            titleFa: 'الصاق فرم انحراف و فرم توقف تولید',
          },
          single,
          () => ({})
        );
        break;
      case 'PACKAGING_CONTROL':
        addForm(
          { pageType: 'PACKAGING_CONTROL', formCode: effectiveFormCodeOf(product, 'PACKAGING_CONTROL'), titleFa: 'کنترل بسته بندی' },
          single,
          () => ({})
        );
        break;
      case 'IPQC':
        addForm(
          { pageType: 'IN_PROCESS_ANALYSIS', formCode: effectiveFormCodeOf(product, 'IPQC'), titleFa: 'آزمایشات حین فرآیند' },
          single,
          () => ({})
        );
        break;
      case 'LABEL':
        addForm(
          { pageType: 'LABEL_VERIFICATION', formCode: effectiveFormCodeOf(product, 'LABEL'), titleFa: 'فرم تایید مندرجات لیبل' },
          single,
          () => ({})
        );
        break;
      case 'EFFICIENCY':
        addForm(
          {
            pageType: 'EFFICIENCY_AND_FINAL_STATUS',
            formCode: effectiveFormCodeOf(product, 'EFFICIENCY'),
            titleFa: 'راندمان و وضعیت نهایی محصول',
          },
          single,
          () => ({})
        );
        break;
      case 'RECONCILIATION': {
        // Default 12 blank rows when the product defines none
        const source: ReconciliationRow[] =
          product.reconciliationRows.length > 0
            ? product.reconciliationRows
            : Array.from({ length: 12 }, (_, idx) => ({
                id: `rec-empty-${idx + 1}`,
                materialName: '',
                labNo: '',
                standardBomAmount: '',
                unit: '',
                receivedFromWarehouseA: '',
                actualConsumedB: '',
                excessRequestedE: '',
                wasteAmountC: '',
                returnableToWarehouseD: '',
                reconciliationResult: '',
                yieldPercent: '',
                remarks: '',
              }));
        const chunks = chunkArray<ReconciliationRow>(source, reconciliationRowsPerPage, 'RECONCILIATION', limits);
        summary.reconciliationPages = addForm(
          { pageType: 'BATCH_RECONCILIATION', formCode: effectiveFormCodeOf(product, 'RECONCILIATION'), titleFa: 'فرم تطبیق بچ' },
          chunks,
          (chunk) => ({
            chunkSection: 'RECONCILIATION',
            chunkStartIndex: chunk.startIndex,
            chunkItemCount: chunk.items.length,
            reconciliationChunk: { rows: chunk.items, startIndex: chunk.startIndex },
          })
        );
        break;
      }
      case 'WEIGHING_PACKAGING': {
        // Containers in two halves side by side; a blank form has 32 (1..16 / 17..32)
        const source: FinalPackRow[] =
          product.finalPackContainers.length > 0
            ? product.finalPackContainers
            : Array.from({ length: 32 }, (_, idx) => ({
                packNo: idx + 1,
                grossWeight: '',
                tareWeight: '',
                netWeight: '',
                operator: '',
                departmentHead: '',
                reweight: '',
              }));
        const chunks = chunkArray<FinalPackRow>(source, packagingContainersPerPage, 'PACKAGING', limits);
        summary.packagingPages = addForm(
          { pageType: 'WEIGHING_AND_PACKAGING', formCode: effectiveFormCodeOf(product, 'WEIGHING_PACKAGING'), titleFa: 'توزین و بسته بندی' },
          chunks,
          (chunk) => ({
            chunkSection: 'PACKAGING',
            chunkStartIndex: chunk.startIndex,
            chunkItemCount: chunk.items.length,
            packagingChunk: { rows: chunk.items, startIndex: chunk.startIndex },
          })
        );
        break;
      }
      case 'RELEASE':
        addForm(
          { pageType: 'PRODUCT_RELEASE', formCode: effectiveFormCodeOf(product, 'RELEASE'), titleFa: 'فرم آزادسازی محصول' },
          single,
          () => ({})
        );
        break;
    }
    addExtraForms(form);
  }
  // At the end: those so placed, and those after a form this record does not have
  addExtraForms('END');
  const missing = new Set((product.extraForms ?? []).map((f) => f.after).filter((a): a is FormId => a !== 'END' && !placed.includes(a)));
  missing.forEach(addExtraForms);

  const totalPages = pages.length;
  for (const p of pages) {
    p.totalPages = totalPages;
  }

  return { totalPages, pages, tocEntries, summary };
}

/**
 * Helper to convert Western digits to Persian digits for authentic GMP rendering
 */
export function toPersianDigits(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(value).replace(/\d/g, (d) => persianDigits[Number(d)]);
}
