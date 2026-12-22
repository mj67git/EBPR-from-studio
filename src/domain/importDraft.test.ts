import { washingChecklist } from './extraForm.fixture';
import { describe, expect, it } from 'vitest';
import type { WordImportResult } from '../import/bprWordImport';
import type { RenderedBprPage } from '../types/bpr';
import {
  applyPreviewEdits,
  editorTargetOf,
  editorTargetOfRef,
  ImportHeader,
  importEditCount,
  importPreviewMbr,
  initialImportRecipe,
  recipeOf,
} from './importDraft';
import { buildMbrPreviewDocument, createBlankMbrTemplate } from './mbr';
import { PELLET_FORM_SETS } from './recipe';
import { calculateBprPagination } from '../utils/pagination';

const result: WordImportResult = {
  product: { nameFa: 'محصول نمونه', nameEn: 'Sample', batchSize: 100, batchSizeUnit: 'kg', batchPrefix: 'SMP' },
  bomItems: [
    { id: 'b1', materialCode: '1001', materialName: 'ماده الف', unit: 'kg', standardAmount: '۱۰', deliveredAmount: '', labNo: '', remarks: '' },
    { id: 'b2', materialCode: '', materialName: '', unit: '', standardAmount: '', deliveredAmount: '', labNo: '', remarks: '' },
  ],
  steps: [
    { id: 's1', equipmentName: 'راکتور', operationDescription: 'شارژ کنید.', measurements: [{ id: 'm1', resultPrompt: '-', finalAdjustment: '-' }] },
    { id: 's2', equipmentName: 'راکتور', operationDescription: 'هم بزنید.', measurements: [{ id: 'm2', resultPrompt: '-', finalAdjustment: '-' }], forceNewPage: true },
  ],
  issues: [],
};

const header: ImportHeader = {
  code: 'SMP-01',
  nameFa: 'محصول نمونه',
  nameEn: 'Sample',
  productType: 'API',
  batchSize: '100',
  batchSizeUnit: 'kg',
  target: 'NEW',
  unitId: 'PROD_2',
  pelletRole: '',
  reprocessOfProductId: '',
  blendOfProductId: '',
};

describe('import draft document', () => {
  it('starts from a blank record for a new product, with the parsed rows and a pellet form set', () => {
    const recipe = initialImportRecipe(result, header);
    expect(recipe.bomItems.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(recipe.manufacturingSteps).toHaveLength(2);
    expect(recipe.forms).toBeUndefined();
    expect(recipe.reconciliationRows.length).toBeGreaterThan(0);
    expect(initialImportRecipe(result, { ...header, pelletRole: 'PACKAGING' }).forms).toEqual(PELLET_FORM_SETS.PACKAGING);
    // A blending record keeps no empty batch-sheet rows
    expect(initialImportRecipe(result, { ...header, blendOfProductId: 'p1' }).bomItems.map((b) => b.id)).toEqual(['b1']);
  });

  it('keeps the forms and fixed-form rows of the latest version for a new version', () => {
    const latest = { ...createBlankMbrTemplate(), id: 'mbr-1', productId: 'p1', version: 3, code: 'OLD-01', unitId: 'PROD_1' as const, forms: ['BOM' as const, 'STEPS' as const] };
    const recipe = initialImportRecipe(result, header, latest);
    expect(recipe.forms).toEqual(['BOM', 'STEPS']);
    const mbr = importPreviewMbr({ ...header, target: 'VERSION' }, recipe, latest);
    expect(mbr).toMatchObject({ version: 4, code: 'OLD-01', unitId: 'PROD_1', status: 'DRAFT', nameFa: 'محصول نمونه', defaultBatchSize: '100 kg' });
  });

  it('copies editor changes back and counts them', () => {
    const base = initialImportRecipe(result, header);
    const mbr = importPreviewMbr(header, base);
    const preview = buildMbrPreviewDocument(mbr);
    const edited = applyPreviewEdits(mbr, {
      ...preview,
      nameFa: 'نام تازه',
      bomItems: preview.bomItems.map((b) => (b.id === 'b1' ? { ...b, materialName: 'ماده ب' } : b)),
      forms: ['BOM', 'STEPS'],
    });
    expect(edited.nameFa).toBe('نام تازه');
    expect(edited.id).toBe(mbr.id);
    const recipe = recipeOf(edited);
    expect(recipe).not.toHaveProperty('pelletRole');
    expect(importEditCount(base, base)).toBe(0);
    expect(importEditCount(base, recipe)).toBe(2);
  });

  it('opens the extra forms tab at the form of a page or a row clicked on it', () => {
    const mbr = { ...importPreviewMbr(header, initialImportRecipe(result, header)), extraForms: [washingChecklist()] };
    const page = calculateBprPagination(buildMbrPreviewDocument(mbr)).pages.find((p) => p.pageType === 'EXTRA_FORM')!;
    expect(editorTargetOf(page)).toEqual({ tab: 'EXTRA', rowId: 'xf-wash' });
    expect(editorTargetOfRef('extra:xf-wash#3')).toEqual({ tab: 'EXTRA', rowId: 'xf-wash' });
  });

  it('opens the editor that changes a page, at its first row', () => {
    const mbr = importPreviewMbr(header, initialImportRecipe(result, header));
    const { pages } = calculateBprPagination(buildMbrPreviewDocument(mbr));
    const target = (type: RenderedBprPage['pageType']) => editorTargetOf(pages.find((p) => p.pageType === type)!);
    expect(target('COVER')).toEqual({ tab: 'META' });
    expect(target('BOM_SHEET')).toEqual({ tab: 'BOM', rowId: 'b1' });
    const stepPages = pages.filter((p) => p.pageType === 'MANUFACTURING_STEPS');
    expect(stepPages.map((p) => editorTargetOf(p).rowId)).toEqual(['s1', 's2']);
    expect(target('BATCH_RECONCILIATION').tab).toBe('RECONCILIATION');
    expect(target('DEVIATION_ATTACHMENT')).toMatchObject({ tab: 'META', note: expect.stringContaining('فرم ثابت') });
  });

  it('reads a clicked row reference', () => {
    expect(editorTargetOfRef('bom:b1')).toEqual({ tab: 'BOM', rowId: 'b1' });
    expect(editorTargetOfRef('step:s-1:x')).toEqual({ tab: 'STEPS', rowId: 's-1:x' });
    expect(editorTargetOfRef('other:1')).toBeNull();
    expect(editorTargetOfRef('bom:')).toBeNull();
  });
});
