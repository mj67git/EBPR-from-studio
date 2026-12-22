import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BprPageRenderer } from '../components/BprPageRenderer';
import { INITIAL_SEED } from '../data/seedProducts';
import {
  DEFAULT_COVER,
  DEFAULT_EFFICIENCY,
  DEFAULT_LINE_CLEARANCE,
  DEFAULT_PRIMARY_WEIGHING_ITEMS,
  DEFAULT_PRODUCT_RELEASE,
  countFixedPageChanges,
  effectiveFormCodeOf,
  isFixedPageCustomized,
  pruneFixedPages,
  resetFixedPage,
  withFixedPagePatch,
} from '../domain/fixedPages';
import { buildMbrPreviewDocument, issueBatchFromMbr } from '../domain/mbr';
import { editorTargetOf } from '../domain/importDraft';
import type { FixedPagesConfig } from '../types/bpr';
import { calculateBprPagination } from '../utils/pagination';
import type { ImportIssue } from './bprWordImport';
import type { DocxCell, DocxContent, DocxTable } from './docxReader';
import { compareKey, readFixedPages } from './fixedPageImport';
import { sanitizeImportedFixedPages } from './importPayload';

function cell(col: number, text: string, opts: { span?: number; continued?: boolean } = {}): DocxCell {
  return {
    col,
    span: opts.span ?? 1,
    text,
    lines: text.split('\n').filter(Boolean),
    continued: opts.continued ?? false,
  };
}

function makeTable(rows: string[][]): DocxTable {
  return {
    rows: rows.map((r) => r.map((txt, idx) => cell(idx, txt))),
  };
}

describe('fixedPageImport & fixedPages domain', () => {
  it('ignores Arabic letter variants and punctuation noise when comparing against standard templates', () => {
    expect(compareKey('چك ليست توزين اوليه')).toBe(compareKey('چک لیست توزین اولیه'));
    expect(compareKey('۱۲۳ - آزمون (تست)')).toBe(compareKey('123 آزمون تست'));

    const standardDoc: DocxContent = {
      paragraphs: [],
      tables: [
        makeTable([
          ['چك ليست توزين اوليه Primary Weighing Checklist'],
          ...DEFAULT_PRIMARY_WEIGHING_ITEMS.map((item, idx) => [
            String(idx + 1),
            item.text.replace(/ی/g, 'ي').replace(/ک/g, 'ك'),
            'بلی خیر',
            item.hasProductionCheck ? 'بلی خیر' : '-',
            'بلی خیر',
          ]),
        ]),
        makeTable([
          ['فرم آزادسازي محصول Product Release Form'],
          ['عنوان مدرک', 'وضعيت', 'شرح نواقص'],
          ...DEFAULT_PRODUCT_RELEASE.documents.map((d) => [d.replace(/ی/g, 'ي'), 'کامل ناقص', '']),
        ]),
      ],
    };

    const issues: ImportIssue[] = [];
    const res = readFixedPages(standardDoc, issues);
    expect(res.fixedPages).toBeUndefined();
    expect(res.ipqcTests).toBeUndefined();
    expect(issues.filter((i) => i.area === 'fixed')).toHaveLength(0);
  });

  it('extracts meaningful differences from Word fixed pages and emits checkable review warnings', () => {
    const customPrimary = DEFAULT_PRIMARY_WEIGHING_ITEMS.map((item, i) =>
      i === 0 ? { ...item, text: 'آیا مواد اولیه در انبار قرنطینه مجدداً بازرسی شده‌اند؟' } : item
    );
    const customClearance = [...DEFAULT_LINE_CLEARANCE.clearanceItems, 'آیا کالیبراسیون سنسور دما بررسی شده است؟'];
    const customReleaseDocs = [...DEFAULT_PRODUCT_RELEASE.documents, 'گزارش تایید بسته‌بندی ثانویه'];

    const doc: DocxContent = {
      paragraphs: [],
      tables: [
        makeTable([
          ['چک لیست توزین اولیه'],
          ...customPrimary.map((item, idx) => [
            String(idx + 1),
            item.text,
            'بلی خیر',
            item.hasProductionCheck ? 'بلی خیر' : '-',
            'بلی خیر',
          ]),
        ]),
        makeTable([
          ['چک لیست پاکسازی خطوط و انجام توزین ثانویه'],
          ['چک لیست پاکسازی خطوط'],
          ...customClearance.map((item, idx) => [String(idx + 1), item, 'بلی خیر']),
        ]),
        makeTable([
          ['آزمایشات حین فرآیند In Process Analysis'],
          ['مرحله عملیات (Operation Stage)', 'نوع آزمایش (Test Type)', 'شماره درخواست', 'نتایج'],
          ['خشک‌کردن مرحله ۱', 'رطوبت (LOD ≤ 1%)', '', ''],
          ['تخلیص نهایی', 'خلوص HPLC', '', ''],
        ]),
        makeTable([
          ['راندمان و وضعیت نهایی محصول'],
          ['مقدار محصول تولیدی (گرم): ........'],
        ]),
        makeTable([
          ['فرم آزادسازی محصول'],
          ['نام مدرک', 'وضعیت', 'شرح نواقص'],
          ...customReleaseDocs.map((d) => [d, 'کامل ناقص', '']),
        ]),
      ],
    };

    const issues: ImportIssue[] = [];
    const res = readFixedPages(doc, issues);

    expect(res.fixedPages?.primaryWeighing?.items?.[0].text).toBe(customPrimary[0].text);
    expect(res.fixedPages?.lineClearance?.clearanceItems).toEqual(customClearance);
    expect(res.fixedPages?.efficiency?.amountUnit).toBe('گرم');
    expect(res.fixedPages?.productRelease?.documents).toEqual(customReleaseDocs);
    expect(res.ipqcTests).toHaveLength(2);
    expect(res.ipqcTests?.[0].operationStage).toBe('خشک‌کردن مرحله ۱');
    expect(res.ipqcTests?.[1].testType).toBe('خلوص HPLC');

    const fixedKeys = new Set(issues.filter((i) => i.area === 'fixed').map((i) => i.fixedPageKey));
    expect(fixedKeys).toEqual(new Set(['primaryWeighing', 'lineClearance', 'inProcessAnalysis', 'efficiency', 'productRelease']));
  });

  it('prunes defaults, tracks change counts, and resets individual fixed pages cleanly', () => {
    let fp: FixedPagesConfig | undefined;
    fp = withFixedPagePatch(fp, 'cover', { mainTitleEn: 'CUSTOM RECORD' });
    expect(isFixedPageCustomized(fp, 'cover')).toBe(true);
    expect(countFixedPageChanges(fp, 'cover')).toBe(1);

    // Setting back to the exact default prunes the section back to undefined
    fp = withFixedPagePatch(fp, 'cover', { mainTitleEn: DEFAULT_COVER.mainTitleEn });
    expect(fp).toBeUndefined();
    expect(countFixedPageChanges(fp, 'cover')).toBe(0);

    fp = withFixedPagePatch(fp, 'efficiency', { amountUnit: 'گرم', formCode: 'TEM-QA-CUSTOM-11' });
    fp = withFixedPagePatch(fp, 'cover', { batchNoLabel: 'کد بچ:' });
    expect(countFixedPageChanges(fp, 'efficiency')).toBe(2);
    expect(countFixedPageChanges(fp, 'cover')).toBe(1);

    fp = resetFixedPage(fp, 'efficiency');
    expect(isFixedPageCustomized(fp, 'efficiency')).toBe(false);
    expect(isFixedPageCustomized(fp, 'cover')).toBe(true);
    expect(pruneFixedPages({ efficiency: { amountUnit: DEFAULT_EFFICIENCY.amountUnit } })).toBeUndefined();
  });

  it('sanitizes fixedPages payloads strictly and prunes unknown or default fields', () => {
    const sanitized = sanitizeImportedFixedPages({
      cover: {
        mainTitleEn: 'A'.repeat(500),
        nameFaLabel: DEFAULT_COVER.nameFaLabel,
        injectedField: 'evil',
      },
      primaryWeighing: {
        items: Array.from({ length: 60 }, (_, i) => ({ text: `بند ${i + 1}`, hasProductionCheck: i % 2 === 0 })),
        signatures: Array.from({ length: 12 }, (_, i) => ({ label: `امضا ${i + 1}` })),
      },
      unknownPage: { foo: 'bar' },
    });

    expect(sanitized?.cover?.mainTitleEn).toHaveLength(200);
    expect(sanitized?.cover?.nameFaLabel).toBeUndefined();
    expect((sanitized?.cover as Record<string, unknown>)?.injectedField).toBeUndefined();
    expect((sanitized as Record<string, unknown>)?.unknownPage).toBeUndefined();
    expect(sanitized?.primaryWeighing?.items).toHaveLength(40);
    expect(sanitized?.primaryWeighing?.signatures).toHaveLength(8);
    expect(sanitizeImportedFixedPages({ cover: { mainTitleEn: DEFAULT_COVER.mainTitleEn } })).toBeUndefined();
  });

  it('renders customized fixed pages on A4 and preserves fixedPages across issued batches', () => {
    const baseMbr = INITIAL_SEED.mbrs.find((m) => m.status === 'EFFECTIVE')!;
    const fixedPages: FixedPagesConfig = {
      cover: { mainTitleEn: 'SPECIAL BATCH RECORD', batchNoLabel: 'کد اختصاصی بچ:' },
      requestAndToc: { checklistFormCode: 'TEM-CUSTOM-TOC-02' },
      primaryWeighing: {
        formCode: 'TEM-CUSTOM-PW-01',
        items: [{ text: 'بند سفارشی توزین اولیه برای آزمایش', hasProductionCheck: true }],
      },
      efficiency: { amountUnit: 'گرم' },
    };
    const customMbr = { ...baseMbr, fixedPages };

    // Issued batch carries fixedPages even when scaled to a different batch size
    const issued = issueBatchFromMbr(
      customMbr,
      {
        batchNo: 'TST5010100',
        batchSize: `${baseMbr.defaultBatchSizeNumeric * 2} ${baseMbr.batchSizeUnit}`,
        batchSizeNumeric: baseMbr.defaultBatchSizeNumeric * 2,
        issueDateFa: '۱۴۰۵/۰۱/۱۰',
        issueDateEn: '30/03/2026',
        shamsiYear: '1405',
        previousProductNameAndBatch: 'ندارد',
        requesterName: 'کاربر تست',
        requesterRole: 'تولید',
        approverName: 'مدیر تست',
        approverRole: 'تضمین کیفیت',
        requestRemarks: '',
      },
      []
    );
    expect(issued.fixedPages).toEqual(fixedPages);

    const preview = buildMbrPreviewDocument(customMbr);
    expect(effectiveFormCodeOf(preview, 'PRIMARY_WEIGHING')).toBe('TEM-CUSTOM-PW-01');

    const paginated = calculateBprPagination(preview);
    const coverPage = paginated.pages.find((p) => p.pageType === 'COVER')!;
    const tocPage = paginated.pages.find((p) => p.pageType === 'REQUEST_AND_TOC')!;
    const pwPage = paginated.pages.find((p) => p.pageType === 'PRIMARY_WEIGHING')!;
    const effPage = paginated.pages.find((p) => p.pageType === 'EFFICIENCY_AND_FINAL_STATUS')!;

    expect(paginated.tocEntries.some((e) => e.formCode === 'TEM-CUSTOM-PW-01')).toBe(true);
    expect(editorTargetOf(coverPage, false)).toEqual({ tab: 'META' });
    expect(editorTargetOf(pwPage, false)?.tab).toBe('META');
    expect(editorTargetOf(pwPage, false)?.note).toBeTruthy();
    expect(editorTargetOf(coverPage, true)).toEqual({ tab: 'FIXED_PAGE', fixedPage: 'cover' });
    expect(editorTargetOf(pwPage, true)).toEqual({ tab: 'FIXED_PAGE', fixedPage: 'primaryWeighing' });

    const noop = () => {};
    const coverHtml = renderToStaticMarkup(
      React.createElement(BprPageRenderer, { product: preview, page: coverPage, tocEntries: paginated.tocEntries, digitalMode: false, onUpdateProduct: noop })
    );
    const tocHtml = renderToStaticMarkup(
      React.createElement(BprPageRenderer, { product: preview, page: tocPage, tocEntries: paginated.tocEntries, digitalMode: false, onUpdateProduct: noop })
    );
    const pwHtml = renderToStaticMarkup(
      React.createElement(BprPageRenderer, { product: preview, page: pwPage, tocEntries: paginated.tocEntries, digitalMode: false, onUpdateProduct: noop })
    );
    const effHtml = renderToStaticMarkup(
      React.createElement(BprPageRenderer, { product: preview, page: effPage, tocEntries: paginated.tocEntries, digitalMode: false, onUpdateProduct: noop })
    );

    expect(coverHtml).toContain('SPECIAL BATCH RECORD');
    expect(coverHtml).toContain('کد اختصاصی بچ:');
    expect(tocHtml).toContain('TEM-CUSTOM-TOC-02');
    expect(pwHtml).toContain('TEM-CUSTOM-PW-01');
    expect(pwHtml).toContain('بند سفارشی توزین اولیه برای آزمایش');
    expect(effHtml).toContain('<span>گرم</span>');
    expect(effHtml).not.toContain('<span>کیلوگرم</span>');
  });
});
