import { describe, expect, it } from 'vitest';
import { defaultFormsFor } from '../domain/recipe';
import { createDefaultFinalPackRows } from '../domain/formDefaults';
import { INITIAL_SEED } from '../data/seedProducts';
import { BprProduct, ManufacturingStep } from '../types/bpr';
import { calculateBprPagination, chunkLimitKey, chunkManufacturingSteps } from './pagination';

const codeine = INITIAL_SEED.batches.find((b) => b.batchNo === 'COT5030106')!;

function step(id: string, extra: Partial<ManufacturingStep> = {}): ManufacturingStep {
  return {
    id,
    equipmentName: 'راکتور شماره:',
    operationDescription: `step ${id}`,
    measurements: [{ id: `${id}-m`, resultPrompt: '', finalAdjustment: '' }],
    ...extra,
  };
}

describe('calculateBprPagination', () => {
  it('numbers pages contiguously and stamps the same total on every page', () => {
    for (const doc of INITIAL_SEED.batches) {
      const result = calculateBprPagination(doc);
      expect(result.pages.map((p) => p.pageNumber)).toEqual(
        Array.from({ length: result.totalPages }, (_, i) => i + 1)
      );
      expect(result.pages.every((p) => p.totalPages === result.totalPages)).toBe(true);
    }
  });

  it('produces a table of contents that covers every page after the cover exactly once', () => {
    for (const doc of INITIAL_SEED.batches) {
      const { tocEntries, totalPages } = calculateBprPagination(doc);
      expect(tocEntries[0].startPage).toBe(2);
      for (let i = 1; i < tocEntries.length; i++) {
        expect(tocEntries[i].startPage).toBe(tocEntries[i - 1].endPage + 1);
      }
      for (const entry of tocEntries) {
        expect(entry.pageCount).toBe(entry.endPage - entry.startPage + 1);
      }
      expect(tocEntries[tocEntries.length - 1].endPage).toBe(totalPages);
    }
  });

  it('ends with the product release form when the record includes it, and not on records without a form list', () => {
    const withRelease = calculateBprPagination({ ...codeine, forms: defaultFormsFor(codeine.productType) });
    const last = withRelease.pages[withRelease.pages.length - 1];
    expect(last).toMatchObject({ pageType: 'PRODUCT_RELEASE', formCode: 'TEM-QA-SOP-022/F.15.01' });
    expect(withRelease.tocEntries[withRelease.tocEntries.length - 1].titleFa).toBe('فرم آزادسازی محصول');

    // Records from before form selection keep their page count
    const legacy = calculateBprPagination({ ...codeine, forms: undefined });
    expect(legacy.pages.some((p) => p.pageType === 'PRODUCT_RELEASE')).toBe(false);
    expect(withRelease.totalPages).toBe(legacy.totalPages + 1);
  });

  it('places every BOM row and step exactly once, in order', () => {
    const { pages } = calculateBprPagination(codeine);
    const bomIds = pages.flatMap((p) => p.bomChunk?.items.map((b) => b.id) ?? []);
    const stepIds = pages.flatMap((p) => p.stepsChunk?.steps.map((s) => s.id) ?? []);
    expect(bomIds).toEqual(codeine.bomItems.map((b) => b.id));
    expect(stepIds).toEqual(codeine.manufacturingSteps.map((s) => s.id));
  });

  it('splits the BOM at 24 rows by default', () => {
    const doc: BprProduct = {
      ...codeine,
      bomItems: Array.from({ length: 30 }, (_, i) => ({ ...codeine.bomItems[0], id: `b${i}` })),
    };
    const bomPages = calculateBprPagination(doc).pages.filter((p) => p.pageType === 'BOM_SHEET');
    expect(bomPages.map((p) => p.chunkItemCount)).toEqual([24, 6]);
    expect(bomPages.map((p) => p.chunkStartIndex)).toEqual([0, 24]);
  });

  it('keeps Weighing & Packaging containers on one page up to its bound; the measured fit moves the rest', () => {
    const form = (n: number) => ({ ...codeine, forms: defaultFormsFor(codeine.productType), finalPackContainers: createDefaultFinalPackRows(n) }) as BprProduct;
    const packPages = (doc: BprProduct, limits = {}) =>
      calculateBprPagination(doc, { chunkLimits: limits }).pages.filter((p) => p.pageType === 'WEIGHING_AND_PACKAGING');
    // A 33rd container stays on the page while there is room (no longer a page of its own)
    expect(packPages(form(33)).map((p) => p.chunkItemCount)).toEqual([33]);
    // What the page cannot hold, as measured, continues on the next page
    const measured = packPages(form(70), { [chunkLimitKey('PACKAGING', 0)]: 44 });
    expect(measured.map((p) => p.chunkItemCount)).toEqual([44, 26]);
    expect(measured[1].packagingChunk?.rows[0].packNo).toBe(45);
  });

  it('applies measured chunk limits and shifts every later page', () => {
    const base = calculateBprPagination(codeine);
    const firstBom = base.pages.find((p) => p.pageType === 'BOM_SHEET')!;
    const limited = calculateBprPagination(codeine, {
      chunkLimits: { [chunkLimitKey('BOM', 0)]: firstBom.chunkItemCount! - 1 },
    });
    const bomPages = limited.pages.filter((p) => p.pageType === 'BOM_SHEET');
    expect(bomPages[0].chunkItemCount).toBe(firstBom.chunkItemCount! - 1);
    expect(bomPages[1].chunkStartIndex).toBe(firstBom.chunkItemCount! - 1);
    expect(limited.totalPages).toBe(base.totalPages + 1);
    expect(limited.tocEntries.find((e) => e.codeEn === '3-1')!.startPage).toBe(
      base.tocEntries.find((e) => e.codeEn === '3-1')!.startPage + 1
    );
  });
});

describe('chunkManufacturingSteps', () => {
  it('starts a new page only at a forced break: a section title continues the page', () => {
    const steps = [
      step('1'),
      step('2'),
      step('3', { sectionTitleFa: 'روش دوم' }),
      step('4'),
      step('5', { forceNewPage: true, sectionTitleFa: 'روش سوم' }),
    ];
    const chunks = chunkManufacturingSteps(steps);
    expect(chunks.map((c) => c.steps.map((s) => s.id))).toEqual([['1', '2', '3', '4'], ['5']]);
    // A page's heading is the section of its first step; one inside the page is a heading row
    expect(chunks.map((c) => c.sectionTitleFa)).toEqual([undefined, 'روش سوم']);
  });

  it('honours a measured limit for the page starting at a given step', () => {
    const steps = Array.from({ length: 10 }, (_, i) => step(String(i)));
    const chunks = chunkManufacturingSteps(steps, 12, { [chunkLimitKey('STEPS', 0)]: 4 });
    expect(chunks.map((c) => c.steps.length)).toEqual([4, 6]);
    expect(chunks[1].startIndex).toBe(4);
  });

  it('never produces an empty page from a zero limit', () => {
    const steps = Array.from({ length: 3 }, (_, i) => step(String(i)));
    const chunks = chunkManufacturingSteps(steps, 12, { [chunkLimitKey('STEPS', 0)]: 0 });
    expect(chunks.every((c) => c.steps.length > 0)).toBe(true);
  });
});
