import { washingChecklist } from '../domain/extraForm.fixture';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { createBlendBatch } from '../domain/blend';
import { buildMbrPreviewDocument, issueBatchFromMbr } from '../domain/mbr';
import { createPelletLots } from '../domain/pellet';
import { PELLET_FORM_SETS } from '../domain/recipe';
import type { BatchIssueHeader, BprProduct, MasterBatchRecord } from '../types/bpr';
import { calculateBprPagination } from '../utils/pagination';
import { BprPageRenderer } from './BprPageRenderer';

/**
 * Safety net for splitting BprPageRenderer: every page of the seed documents rendered to HTML and
 * compared with the committed files in __snapshots__/bpr-pages. A refactor must leave them as they
 * are; a deliberate change to a printed form updates them with `vitest run -u`.
 */

const header = (batchNo: string, extra: Partial<BatchIssueHeader> = {}): BatchIssueHeader => ({
  batchNo,
  batchSize: '',
  batchSizeNumeric: 0,
  issueDateFa: '۱۴۰۵/۰۸/۰۵',
  issueDateEn: '27/10/2026',
  shamsiYear: '1405',
  previousProductNameAndBatch: '',
  requesterName: 'سارا احمدی',
  requesterRole: 'سرپرست تولید',
  approverName: 'علی رضایی',
  approverRole: 'مدیر تضمین کیفیت',
  requestRemarks: '',
  ...extra,
});

/** Everything the operator records on the form, so the filled cells and ticks are rendered */
function filled(doc: BprProduct): BprProduct {
  return {
    ...doc,
    requestRemarks: 'درخواست طبق برنامه تولید',
    bomItems: doc.bomItems.map((item, i) => ({ ...item, deliveredAmount: `${i + 1}.5 kg`, labNo: `LAB-${100 + i}`, remarks: i % 2 ? 'ok' : '' })),
    manufacturingSteps: doc.manufacturingSteps.map((step, i) => ({
      ...step,
      equipmentNoValue: `EQ-${i + 1}`,
      startDate: '1405/08/06',
      startTime: '08:30',
      endTime: '09:45',
      operatorSignature: 'م. کریمی',
    })),
    digitalData: {
      ...doc.digitalData,
      tocStatus: new Proxy({}, { get: () => true }),
      primaryWeighingChecks: new Proxy({}, { get: () => ({ warehouse: 'YES', production: 'NO', ipqc: 'YES', status: 'YES' }) }),
      lineClearanceChecks: new Proxy({}, { get: (_, k) => (Number(k) % 2 ? 'YES' : 'NO') }),
      secondaryWeighingChecks: new Proxy({}, { get: (_, k) => (String(k).endsWith('-2') ? 'NO' : 'YES') }),
      prePackagingChecks: new Proxy({}, { get: (_, k) => (Number(k) % 2 ? 'APPROVED' : 'REJECTED') }),
      postPackagingChecks: new Proxy({}, { get: () => 'APPROVED' }),
      deviationNotes: 'انحرافی مشاهده نشد',
      producedAmount: '98.4',
      standardExpectedAmount: '100',
      efficiencyPercent: '98.4',
      calculationNotes: 'طبق فرمول',
      finalDisposition: 'APPROVED',
      ipqcOverallResult: 'PASS',
    },
  };
}

/** One line per element, so a change shows as a readable diff */
function renderDocument(doc: BprProduct, digitalMode: boolean): string {
  const { pages, tocEntries } = calculateBprPagination(doc);
  return pages
    .map(
      (page) =>
        `<!-- page ${page.pageNumber}/${page.totalPages} ${page.pageType} -->\n` +
        renderToStaticMarkup(
          <BprPageRenderer product={doc} page={page} tocEntries={tocEntries} digitalMode={digitalMode} onUpdateProduct={() => undefined} />
        ).replace(/></g, '>\n<')
    )
    .join('\n');
}

const effective = INITIAL_SEED.mbrs.filter((m) => m.status === 'EFFECTIVE');
const cot = effective.find((m) => m.code === 'COT-01')!;
const pelletProduction: MasterBatchRecord = { ...cot, id: 'mbr-opp', code: 'OPP-01', pelletRole: 'PRODUCTION', bomItems: [], forms: PELLET_FORM_SETS.PRODUCTION, defaultBatchSizeNumeric: 202.5 };
const pelletPackaging: MasterBatchRecord = { ...cot, id: 'mbr-opp-p', code: 'OPP-02', pelletRole: 'PACKAGING', bomItems: [], forms: PELLET_FORM_SETS.PACKAGING, defaultBatchSizeNumeric: 820 };
const blendMethod: MasterBatchRecord = { ...cot, id: 'mbr-mx', productId: 'product-mx', code: 'COT-MX01', nameFa: 'کدئین سنتز مخلوطی', blendOfProductId: cot.productId, bomItems: [] };
const cotParent = INITIAL_SEED.batches.find((b) => b.productId === cot.productId && !b.isReprocessBatch)!;

/** Batches: one issued from each effective MBR, pellet lots, a mixed-lots packaging batch, reprocess and blend */
const batches: Array<[string, BprProduct]> = [
  ...effective.map((m, i): [string, BprProduct] => [
    `batch-${m.code}`,
    issueBatchFromMbr(m, header(`${m.code.slice(0, 3)}50${String(i).padStart(5, '0')}`, { batchSizeNumeric: m.defaultBatchSizeNumeric }), []),
  ]),
  ['lot-OPP5081342', createPelletLots({ mbr: pelletProduction, header: header('OPP508134', { batchSizeNumeric: 202.5 }), lotCount: 4, existingBatches: [] })[1]],
  [
    'mixed-lots-OPP5090001',
    issueBatchFromMbr(pelletPackaging, header('OPP5090001', { mixedLots: [{ batchNo: 'OPP5081341', weight: 202.5 }, { batchNo: 'OPP5081342', weight: 198 }] }), []),
  ],
  ['reprocess-COT5030104-RP1', INITIAL_SEED.batches.find((b) => b.batchNo === 'COT5030104-RP1')!],
  ['blend-COT5030901', createBlendBatch({ parent: cotParent, method: blendMethod, header: header('cot5030901', { batchSizeNumeric: 73.18 }), sourceBatchNos: ['COT5030105'], existingBatches: INITIAL_SEED.batches })],
];

const file = (name: string) => `./__snapshots__/bpr-pages/${name}.html`;

describe('BprPageRenderer pages', () => {
  it.each(effective.map((m) => [m.code, m] as const))('MBR specimen %s', async (code, mbr) => {
    await expect(renderDocument(buildMbrPreviewDocument(mbr), false)).toMatchFileSnapshot(file(`specimen-${code}`));
  });

  it.each(batches)('%s blank, filled, and filled in digital mode', async (name, batch) => {
    await expect(renderDocument(batch, false)).toMatchFileSnapshot(file(`${name}.blank`));
    await expect(renderDocument(filled(batch), false)).toMatchFileSnapshot(file(`${name}.filled`));
    await expect(renderDocument(filled(batch), true)).toMatchFileSnapshot(file(`${name}.digital`));
  });

  it('prints no blank for the value of a row marked «بدون خط نوشتن», only there', () => {
    const doc = issueBatchFromMbr(cot, header('COT5099001', { batchSizeNumeric: cot.defaultBatchSizeNumeric }), []);
    const step = doc.manufacturingSteps.find((s) => s.measurements.length >= 2)!;
    const withMark: BprProduct = {
      ...doc,
      manufacturingSteps: doc.manufacturingSteps.map((s) =>
        s.id === step.id ? { ...s, measurements: s.measurements.map((m, i) => ({ ...m, resultPrompt: i === 0 ? 'TLC: Pass□' : 'Reject□', ...(i === 0 ? { noResultLine: true } : {}) })) } : s
      ),
    };
    const lines = (html: string) => (html.match(/bpr-write-line /g) ?? []).length;
    const blank = { ...withMark, manufacturingSteps: withMark.manufacturingSteps.map((s) => ({ ...s, measurements: s.measurements.map(({ noResultLine: _n, ...m }) => m) })) };
    expect(lines(renderDocument(blank, false)) - lines(renderDocument(withMark, false))).toBe(1);
    expect(renderDocument(withMark, false)).toContain('TLC: Pass<span class="bpr-box"');
    // Digital mode keeps its input for the value
    expect(renderDocument(withMark, true)).toBe(renderDocument(blank, true));
  });

  it('prints a section that starts inside a page as a heading row kept with its first step', () => {
    const doc = issueBatchFromMbr(cot, header('COT5099002', { batchSizeNumeric: cot.defaultBatchSizeNumeric }), []);
    const steps = doc.manufacturingSteps.slice(0, 4).map(({ forceNewPage: _f, sectionTitleFa: _s, sectionTitleEn: _e, ...s }, i) =>
      i === 2 ? { ...s, sectionTitleFa: 'روش دوم تخلیص', sectionTitleEn: '(Second Method)' } : s
    );
    const html = renderDocument({ ...doc, manufacturingSteps: steps }, false);
    const stepsPages = html.split('<!-- page ').filter((p) => p.includes('MANUFACTURING_STEPS'));
    expect(stepsPages).toHaveLength(1);
    expect(stepsPages[0]).toContain('روش دوم تخلیص');
    expect(stepsPages[0]).toContain(`<tr data-edit-ref="step:${steps[2].id}">\n<td colSpan="7"`);
  });

  it('prints the notes row («توضیحات Remarks:») as one row across the table, without date, results or signature', () => {
    const doc = issueBatchFromMbr(cot, header('COT5099003', { batchSizeNumeric: cot.defaultBatchSizeNumeric }), []);
    const steps = doc.manufacturingSteps.slice(0, 3).map(({ forceNewPage: _f, sectionTitleFa: _s, sectionTitleEn: _e, ...s }) => s);
    const remarks = { ...steps[2], id: 'remarks', equipmentName: '', equipmentGroupKey: 'remarks', operationDescription: 'توضیحات Remarks:', remarksRow: true };
    const html = renderDocument({ ...doc, manufacturingSteps: [steps[0], steps[1], remarks] }, false);
    const row = html.split('<tr data-edit-ref="step:remarks">')[1]?.split('</tr>')[0] ?? '';
    expect(row).toMatch(/^\n<td colSpan="7"[^>]*>توضیحات Remarks:<\/td>\n$/);
    expect(html.match(/data-edit-ref="step:remarks"/g)).toHaveLength(1);
  });

  it('prints an extra form (فرم ضمیمه) after the manufacturing steps, as laid out in Word', async () => {
    const html = renderDocument(buildMbrPreviewDocument({ ...cot, extraForms: [washingChecklist()] }), false);
    const page = html.split('<!-- page ').find((p) => p.includes('EXTRA_FORM -->'))!;
    expect(page).toContain('چک لیست شستشوی راکتورهای خط تولید هیدروکورتیزون استات');
    await expect(page).toMatchFileSnapshot(file('extra-form-washing-checklist'));
  });

  it('freezes the extra forms into each batch issued from the version', () => {
    const doc = issueBatchFromMbr({ ...cot, extraForms: [washingChecklist()] }, header('COT5099004', { batchSizeNumeric: cot.defaultBatchSizeNumeric }), []);
    expect(doc.extraForms).toEqual([washingChecklist()]);
    expect(calculateBprPagination(doc).pages.some((p) => p.pageType === 'EXTRA_FORM')).toBe(true);
  });

  it('renders the same markup twice', () => {
    const batch = filled(batches[0][1]);
    expect(renderDocument(batch, true)).toBe(renderDocument(batch, true));
  });
});
