/**
 * The document edited in the Word import page before it is saved: the parsed recipe laid over
 * the record the draft will start from, shown and edited like a draft MBR. Nothing here reaches
 * the server until the user saves the draft.
 */
import type { WordImportResult } from '../import/bprWordImport';
import type {
  BprProduct,
  FixedPageKey,
  MasterBatchRecord,
  MbrRecipe,
  PelletRole,
  ProductionUnitId,
  ProductType,
  RenderedBprPage,
} from '../types/bpr';
import { diffDocuments } from './diff';
import { pageTypeToFixedKey, pruneFixedPages } from './fixedPages';
import { pruneStepColumnWidths } from './stepColumns';
import { createBlankMbrTemplate, extractRecipe, recipeFields } from './mbr';
import { PELLET_FORM_SETS } from './recipe';

/** Product fields of the import form that shape the document */
export interface ImportHeader {
  code: string;
  nameFa: string;
  nameEn: string;
  productType: ProductType;
  batchSize: string;
  batchSizeUnit: string;
  target: 'NEW' | 'VERSION';
  unitId: ProductionUnitId;
  pelletRole: '' | PelletRole;
  reprocessOfProductId: string;
  blendOfProductId: string;
}

/** Editor tabs a page or row opens */
export type EditorTab = 'META' | 'BOM' | 'STEPS' | 'RECONCILIATION' | 'PACKAGING' | 'MATERIALS' | 'EXTRA' | 'FIXED_PAGE';

export interface EditorTarget {
  tab: EditorTab;
  /** Row to bring into view in the tab */
  rowId?: string;
  /** Fixed page key to edit (used in the Word import page editor) */
  fixedPage?: FixedPageKey;
  /** Optional subsection within a fixed page */
  section?: string;
  /** Shown for a fixed form: what about it can be changed */
  note?: string;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * The recipe the draft is created with, as the server builds it: the forms and fixed-form rows of
 * the record it starts from (the latest version, or a blank record), the parsed BOM, steps and
 * packaging materials over them, and the pellet form set for a pellet record.
 */
export function initialImportRecipe(result: WordImportResult, header: Pick<ImportHeader, 'pelletRole' | 'blendOfProductId'>, base?: MasterBatchRecord): MbrRecipe {
  const start = extractRecipe(base ?? createBlankMbrTemplate());
  // The file's own extra forms and fixed-page differences: those of the base are replaced by what the file contains
  const { pelletRole: _role, extraForms: _baseExtra, fixedPages: _baseFixed, ...recipe } = start;
  const fixedPages = pruneFixedPages(result.fixedPages ? clone(result.fixedPages) : undefined);
  return {
    ...recipe,
    // A blending record's batch sheet is blank on paper: its empty rows are printed, not stored
    bomItems: clone(header.blendOfProductId ? result.bomItems.filter((i) => i.materialName.trim() || i.materialCode.trim()) : result.bomItems),
    manufacturingSteps: clone(result.steps),
    ...(result.packagingMaterials ? { packagingMaterials: clone(result.packagingMaterials) } : {}),
    ...(result.ipqcTests?.length ? { ipqcTests: clone(result.ipqcTests) } : {}),
    ...(result.extraForms?.length ? { extraForms: clone(result.extraForms) } : {}),
    ...(fixedPages ? { fixedPages } : {}),
    ...(header.pelletRole ? { forms: [...PELLET_FORM_SETS[header.pelletRole]] } : {}),
  };
}

/** The draft as it will be saved, for the preview pages and the editor */
export function importPreviewMbr(header: ImportHeader, recipe: MbrRecipe, base?: MasterBatchRecord): MasterBatchRecord {
  const size = Number(header.batchSize) || 0;
  const unit = header.batchSizeUnit.trim() || 'kg';
  // The base's own fields, not its catalog marking: the preview carries a recipe of its own
  const { summary: _summary, ...start } = base && header.target === 'VERSION' ? base : createBlankMbrTemplate();
  return {
    ...start,
    ...recipe,
    id: 'import-preview',
    productId: start.productId,
    version: start.version + 1,
    status: 'DRAFT',
    code: header.target === 'VERSION' && base ? base.code : header.code.trim(),
    nameFa: header.nameFa,
    nameEn: header.nameEn,
    productType: header.productType,
    unitId: header.target === 'VERSION' && base ? base.unitId : header.unitId,
    defaultBatchSizeNumeric: size,
    defaultBatchSize: size > 0 ? `${size} ${unit}` : '',
    batchSizeUnit: unit,
    ...(header.pelletRole ? { pelletRole: header.pelletRole } : {}),
    ...(header.reprocessOfProductId ? { reprocessOfProductId: header.reprocessOfProductId } : {}),
    ...(header.blendOfProductId ? { blendOfProductId: header.blendOfProductId } : {}),
    history: [],
  };
}

/**
 * Edits made on the preview document (the editor works on a batch-shaped document) copied back
 * into the record: the product fields and the recipe; identity and workflow fields are left alone.
 */
export function applyPreviewEdits(mbr: MasterBatchRecord, edited: BprProduct): MasterBatchRecord {
  const fixedPages = edited.fixedPages === mbr.fixedPages ? mbr.fixedPages : pruneFixedPages(edited.fixedPages);
  const stepColumnWidths =
    edited.stepColumnWidths === mbr.stepColumnWidths ? mbr.stepColumnWidths : pruneStepColumnWidths(edited.stepColumnWidths);
  return {
    ...mbr,
    nameFa: edited.nameFa,
    nameEn: edited.nameEn,
    productType: edited.productType,
    isMainProduct: edited.isMainProduct,
    unitId: edited.unitId,
    forms: edited.forms,
    defaultBatchSize: edited.batchSize,
    defaultBatchSizeNumeric: edited.batchSizeNumeric,
    batchSizeUnit: edited.batchSizeUnit,
    bomItems: edited.bomItems,
    manufacturingSteps: edited.manufacturingSteps,
    packagingMaterials: edited.packagingMaterials,
    ipqcTests: edited.ipqcTests,
    reconciliationRows: edited.reconciliationRows,
    finalPackContainers: edited.finalPackContainers,
    yieldReference: edited.yieldReference,
    extraForms: edited.extraForms,
    fixedPages,
    stepColumnWidths,
  };
}

/** The recipe part of an edited preview record, without the pellet role (a field of the form) */
export function recipeOf(mbr: MasterBatchRecord): MbrRecipe {
  const { pelletRole: _role, ...recipe } = recipeFields(mbr);
  return recipe;
}

/** How many fields of the parsed file the user changed before saving */
export const importEditCount = (before: MbrRecipe, after: MbrRecipe) => diffDocuments(before, after, '', 10000).length;

const FIXED_NOTE =
  'این صفحه فرم ثابت است و در تولید پر می‌شود. آمدن یا نیامدن آن در سند با «فرم‌های بچ‌رکورد» در مشخصات محصول تعیین می‌شود.';

/** The editor that changes what a page shows, and the first row of the page */
export function editorTargetOf(page: RenderedBprPage, allowFixedPageEdit = false): EditorTarget {
  switch (page.pageType) {
    case 'COVER':
    case 'REQUEST_AND_TOC':
      if (allowFixedPageEdit) {
        return { tab: 'FIXED_PAGE', fixedPage: page.pageType === 'COVER' ? 'cover' : 'requestAndToc' };
      }
      return { tab: 'META' };
    case 'BOM_SHEET':
      return { tab: 'BOM', rowId: page.bomChunk?.items[0]?.id };
    case 'MANUFACTURING_STEPS':
      return { tab: 'STEPS', rowId: page.stepsChunk?.steps[0]?.id };
    case 'BATCH_RECONCILIATION':
      return { tab: 'RECONCILIATION' };
    case 'WEIGHING_AND_PACKAGING':
      return { tab: 'PACKAGING' };
    case 'MIXED_LOTS':
    case 'PACKAGING_CONTROL':
      return { tab: 'MATERIALS' };
    case 'EXTRA_FORM':
      return { tab: 'EXTRA', rowId: page.extraFormChunk?.form.id };
    default: {
      if (allowFixedPageEdit) {
        const key = pageTypeToFixedKey(page.pageType);
        if (key) return { tab: 'FIXED_PAGE', fixedPage: key };
      }
      return { tab: 'META', note: FIXED_NOTE };
    }
  }
}

/** A row or fixed section clicked on a page (`data-edit-ref="bom:<id>"` / `"step:<id>"` / `"extra:<form id>#<block>"` / `"fixed:<key>:<section>"`) */
export function editorTargetOfRef(ref: string, allowFixedPageEdit = false): EditorTarget | null {
  const [kind, ...rest] = ref.split(':');
  const rowId = rest.join(':');
  if (!rowId) return null;
  if (kind === 'bom') return { tab: 'BOM', rowId };
  if (kind === 'step') return { tab: 'STEPS', rowId };
  if (kind === 'extra') return { tab: 'EXTRA', rowId: rowId.split('#')[0] };
  if (kind === 'fixed' && allowFixedPageEdit) {
    const [fixedKey, section] = rest;
    if (fixedKey) return { tab: 'FIXED_PAGE', fixedPage: fixedKey as FixedPageKey, ...(section ? { section } : {}) };
  }
  return null;
}
