import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  applyStepColumnWidthsToAll,
  customStepColumnSummary,
  DEFAULT_STEP_COLUMN_WIDTHS,
  effectiveStepColumnWidths,
  isDefaultStepColumnWidths,
  isStepColumnScopeCustomized,
  leafStepColumnWidths,
  MIN_STEP_COLUMN_WIDTHS,
  moveStepColumnBorder,
  normalizeStepColumnWidths,
  pruneStepColumnWidths,
  resetStepColumnWidthsForScope,
  setStepColumnWidthsForScope,
} from './stepColumns';
import { sanitizeStepColumnWidths } from '../import/importPayload';
import { INITIAL_SEED } from '../data/seedProducts';
import { buildMbrPreviewDocument, issueBatchFromMbr } from './mbr';
import { calculateBprPagination } from '../utils/pagination';
import { BprPageRenderer } from '../components/BprPageRenderer';
import type { StepColumnWidths } from '../types/bpr';

describe('stepColumns layout and ruler math', () => {
  it('normalizes widths to sum to 100 while enforcing per-column minimums', () => {
    const out = normalizeStepColumnWidths([1, 1, 90, 2, 1, 5]);
    const total = out.reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(100, 1);
    for (let i = 0; i < 6; i++) {
      expect(out[i]).toBeGreaterThanOrEqual(MIN_STEP_COLUMN_WIDTHS[i]);
    }
    expect(normalizeStepColumnWidths([10, 20])).toEqual(DEFAULT_STEP_COLUMN_WIDTHS);
  });

  it('moves adjacent column borders without breaking minimums or total width', () => {
    // Widen «ثبت نتایج» (index 3) at the expense of «تنظیم نهایی» (index 4)
    const widened = moveStepColumnBorder(DEFAULT_STEP_COLUMN_WIDTHS, 3, 21);
    expect(widened[3]).toBe(21);
    expect(widened[4]).toBe(7);
    expect(widened.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);

    // Pushing past neighbor minimum clamps safely
    const clamped = moveStepColumnBorder(DEFAULT_STEP_COLUMN_WIDTHS, 3, 27);
    expect(clamped[4]).toBe(MIN_STEP_COLUMN_WIDTHS[4]);
    expect(clamped[3]).toBe(DEFAULT_STEP_COLUMN_WIDTHS[3] + DEFAULT_STEP_COLUMN_WIDTHS[4] - MIN_STEP_COLUMN_WIDTHS[4]);

    // Shrinking below own minimum clamps safely
    const tooSmall = moveStepColumnBorder(DEFAULT_STEP_COLUMN_WIDTHS, 3, 2);
    expect(tooSmall[3]).toBe(MIN_STEP_COLUMN_WIDTHS[3]);
    expect(tooSmall[4]).toBe(DEFAULT_STEP_COLUMN_WIDTHS[3] + DEFAULT_STEP_COLUMN_WIDTHS[4] - MIN_STEP_COLUMN_WIDTHS[3]);
  });

  it('expands 6 logical columns to 7 HTML leaf columns with Date split 50/50', () => {
    const leaf = leafStepColumnWidths([11, 13, 33, 16, 12, 15]);
    expect(leaf).toEqual([11, 6.5, 6.5, 33, 16, 12, 15]);
    expect(leaf.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
  });

  it('supports product-wide defaults and independent per-page overrides', () => {
    const wideResults: StepColumnWidths = [10, 12, 28, 24, 11, 15];
    const wideDesc: StepColumnWidths = [9, 11, 40, 15, 11, 14];

    let cfg = setStepColumnWidthsForScope(undefined, 'ALL', wideResults);
    expect(effectiveStepColumnWidths(cfg, 1)).toEqual(wideResults);
    expect(effectiveStepColumnWidths(cfg, 2)).toEqual(wideResults);
    expect(isStepColumnScopeCustomized(cfg, 'ALL')).toBe(true);
    expect(isStepColumnScopeCustomized(cfg, '2')).toBe(false);

    // Override page 2 independently
    cfg = setStepColumnWidthsForScope(cfg, '2', wideDesc);
    expect(effectiveStepColumnWidths(cfg, 1)).toEqual(wideResults);
    expect(effectiveStepColumnWidths(cfg, 2)).toEqual(wideDesc);
    expect(isStepColumnScopeCustomized(cfg, '2')).toBe(true);
    expect(customStepColumnSummary(cfg)).toEqual({ hasDefault: true, pageCount: 1 });

    // Setting page 2 back to match the default prunes the redundant override
    cfg = setStepColumnWidthsForScope(cfg, '2', wideResults);
    expect(cfg?.byPage).toBeUndefined();

    // Resetting a single page leaves the default intact
    cfg = setStepColumnWidthsForScope(cfg, '2', wideDesc);
    cfg = resetStepColumnWidthsForScope(cfg, '2');
    expect(effectiveStepColumnWidths(cfg, 2)).toEqual(wideResults);

    // Applying a page's widths to all replaces default and clears overrides
    cfg = setStepColumnWidthsForScope(cfg, '2', wideDesc);
    cfg = applyStepColumnWidthsToAll(wideDesc);
    expect(cfg).toEqual({ default: wideDesc });

    // Resetting ALL returns undefined (exact untouched default)
    expect(resetStepColumnWidthsForScope(cfg, 'ALL')).toBeUndefined();
    expect(isDefaultStepColumnWidths(DEFAULT_STEP_COLUMN_WIDTHS)).toBe(true);
    expect(pruneStepColumnWidths({ default: DEFAULT_STEP_COLUMN_WIDTHS })).toBeUndefined();
  });

  it('sanitizes incoming payloads and rejects malformed widths or keys', () => {
    expect(sanitizeStepColumnWidths(null)).toBeUndefined();
    expect(sanitizeStepColumnWidths({ default: DEFAULT_STEP_COLUMN_WIDTHS })).toBeUndefined();
    expect(
      sanitizeStepColumnWidths({
        default: [10, 12, 28, 24, 11, 15],
        byPage: {
          '0': [10, 10, 40, 20, 10, 10], // invalid 0 key ignored
          abc: [10, 10, 40, 20, 10, 10], // invalid non-numeric key ignored
          '2': [9, 11, 40, 15, 11, 14],
          '3': [10, 20], // wrong length ignored
        },
      })
    ).toEqual({
      default: [10, 12, 28, 24, 11, 15],
      byPage: {
        '2': [9, 11, 40, 15, 11, 14],
      },
    });
  });
});

describe('ManufacturingStepsPage rendering & batch issuance with custom column widths', () => {
  it('omits colgroup when default, applies per-page colgroups when customized, and carries widths to issued batches', () => {
    const seed = INITIAL_SEED.mbrs[0];
    const baseDoc = buildMbrPreviewDocument(seed);
    const basePagination = calculateBprPagination(baseDoc);
    const basePages = basePagination.pages.filter((p) => p.pageType === 'MANUFACTURING_STEPS');
    expect(basePages.length).toBeGreaterThanOrEqual(2);

    const noop = () => undefined;
    const defaultHtml = renderToStaticMarkup(
      React.createElement(BprPageRenderer, {
        product: baseDoc,
        page: basePages[0],
        tocEntries: basePagination.tocEntries,
        digitalMode: false,
        onUpdateProduct: noop,
      })
    );
    expect(defaultHtml).not.toContain('<colgroup>');
    expect(defaultHtml).not.toContain('table-fixed');

    const page1Widths: StepColumnWidths = [10, 12, 26, 26, 11, 15];
    const page2Widths: StepColumnWidths = [9, 14, 38, 14, 11, 14];
    const customMbr = {
      ...seed,
      stepColumnWidths: {
        default: page1Widths,
        byPage: { '2': page2Widths },
      },
    };
    const customDoc = buildMbrPreviewDocument(customMbr);
    const customPagination = calculateBprPagination(customDoc);
    const customPages = customPagination.pages.filter((p) => p.pageType === 'MANUFACTURING_STEPS');

    const htmlPage1 = renderToStaticMarkup(
      React.createElement(BprPageRenderer, {
        product: customDoc,
        page: customPages[0],
        tocEntries: customPagination.tocEntries,
        digitalMode: false,
        onUpdateProduct: noop,
      })
    );
    const htmlPage2 = renderToStaticMarkup(
      React.createElement(BprPageRenderer, {
        product: customDoc,
        page: customPages[1],
        tocEntries: customPagination.tocEntries,
        digitalMode: false,
        onUpdateProduct: noop,
      })
    );

    expect(htmlPage1).toContain('table-fixed');
    expect(htmlPage1).toContain('<colgroup>');
    expect(htmlPage1).toContain('width:26%'); // Results Record widened to 26% on page 1
    expect(htmlPage1).toContain('width:6%'); // Date 12% split 50/50 into 6% + 6%

    expect(htmlPage2).toContain('width:38%'); // Operation Description 38% on page 2
    expect(htmlPage2).toContain('width:7%'); // Date 14% split 50/50 into 7% + 7%

    // Issuing a batch from the MBR preserves stepColumnWidths
    const issued = issueBatchFromMbr(
      customMbr,
      {
        batchNo: 'TEST-01',
        batchSize: customMbr.defaultBatchSize,
        batchSizeNumeric: customMbr.defaultBatchSizeNumeric,
        issueDateFa: '1404/01/01',
        issueDateEn: '2025-03-21',
        shamsiYear: '1404',
        previousProductNameAndBatch: '-',
        requesterName: 'کاربر آزمایشی',
        requesterRole: 'کارشناس تولید',
        approverName: 'مدیر آزمایشی',
        approverRole: 'مدیر تضمین کیفیت',
        requestRemarks: '',
      },
      []
    );
    expect(issued.stepColumnWidths).toEqual(customMbr.stepColumnWidths);
  });
});
