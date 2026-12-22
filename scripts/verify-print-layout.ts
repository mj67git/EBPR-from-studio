/**
 * End-to-end print verification: renders every seed MBR preview and batch through the real
 * headless-Chromium PDF renderer (server/pdf.ts) and checks that
 *   - every document fits its A4 pages (no clipped content),
 *   - the PDF page count equals the paginated page count printed in "page X of Y",
 *   - a step too tall for any page is refused instead of silently clipped.
 *
 * Usage: npm run build && npm run test:print [-- --out <dir>]   (writes the PDFs to <dir>)
 */
import { washingChecklist } from '../src/domain/extraForm.fixture';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { closeBrowser, DocumentDoesNotFitError, renderBprPdf } from '../server/pdf';
import { INITIAL_SEED } from '../src/data/seedProducts';
import { buildMbrPreviewDocument } from '../src/domain/mbr';
import { BprProduct } from '../src/types/bpr';
import { calculateBprPagination } from '../src/utils/pagination';
import { pdfFileName } from '../src/utils/printExport';

const outIndex = process.argv.indexOf('--out');
const outDir = outIndex > 0 ? process.argv[outIndex + 1] : undefined;

interface Case {
  label: string;
  document: BprProduct;
  expect: 'PDF' | 'REFUSED';
}

function countPdfPages(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

function buildCases(): Case[] {
  const cases: Case[] = [];
  for (const mbr of INITIAL_SEED.mbrs) {
    cases.push({ label: `MBR ${mbr.code} v${mbr.version}`, document: buildMbrPreviewDocument(mbr), expect: 'PDF' });
  }
  for (const batch of INITIAL_SEED.batches) {
    cases.push({ label: `Batch ${batch.batchNo}`, document: batch, expect: 'PDF' });
  }

  // Steps with long descriptions: the row-count estimate under-counts their height
  const base = INITIAL_SEED.batches[0];
  const longText = 'شرح عملیات طولانی جهت آزمون شکست صفحه بر اساس ارتفاع واقعی ردیف. '.repeat(6);
  cases.push({
    label: 'Stress: long step descriptions',
    expect: 'PDF',
    document: {
      ...base,
      id: 'stress-long-steps',
      batchNo: 'STRESS-LONG',
      manufacturingSteps: base.manufacturingSteps.map((s, i) =>
        i % 3 === 0 ? { ...s, operationDescription: `${s.operationDescription} ${longText}` } : s
      ),
    },
  });

  // Many BOM rows with wrapped material names
  cases.push({
    label: 'Stress: 60 BOM rows with long names',
    expect: 'PDF',
    document: {
      ...base,
      id: 'stress-bom',
      batchNo: 'STRESS-BOM',
      bomItems: Array.from({ length: 60 }, (_, i) => ({
        ...base.bomItems[i % base.bomItems.length],
        id: `stress-bom-${i}`,
        amountGroupSpan: undefined,
        amountGroupHidden: undefined,
        materialName:
          i % 4 === 0
            ? `${base.bomItems[i % base.bomItems.length].materialName} با نام تجاری و مشخصات تکمیلی طولانی تامین‌کننده`
            : base.bomItems[i % base.bomItems.length].materialName,
      })),
    },
  });

  // An extra form (فرم ضمیمه) longer than a page runs onto the next one, its header repeated
  cases.push({
    label: 'Stress: extra form of 5 reactors (two pages)',
    expect: 'PDF',
    document: { ...base, id: 'stress-extra', batchNo: 'STRESS-EXTRA', extraForms: [washingChecklist('xf-long', 5)] },
  });

  // A single step taller than a whole page can never fit and must be refused
  cases.push({
    label: 'Stress: single step taller than a page',
    expect: 'REFUSED',
    document: {
      ...base,
      id: 'stress-unfittable',
      batchNo: 'STRESS-UNFIT',
      manufacturingSteps: [
        { ...base.manufacturingSteps[1], operationDescription: longText.repeat(40) },
        ...base.manufacturingSteps.slice(2, 6),
      ],
    },
  });
  return cases;
}

async function main() {
  const distDir = path.resolve('dist');
  if (!existsSync(path.join(distDir, 'index.html'))) {
    console.error('dist/ not found: run `npm run build` first.');
    process.exit(2);
  }
  if (outDir) mkdirSync(outDir, { recursive: true });

  // The renderer only needs the built app; no database or login involved

  let failures = 0;
  try {
    for (const c of buildCases()) {
      const estimated = calculateBprPagination(c.document).totalPages;
      let result: { pdf: Buffer; totalPages: number } | null = null;
      let refusal: unknown = null;
      try {
        result = await renderBprPdf({ distDir }, c.document);
      } catch (err) {
        refusal = err;
      }

      if (c.expect === 'REFUSED') {
        const ok = refusal instanceof DocumentDoesNotFitError;
        if (!ok) failures++;
        console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.label}: ${ok ? 'refused (does not fit)' : 'not refused'}`);
        continue;
      }
      if (!result) {
        failures++;
        console.log(`FAIL  ${c.label}: ${String(refusal)}`);
        continue;
      }
      const actual = countPdfPages(result.pdf);
      const ok = result.totalPages > 0 && result.totalPages === actual;
      if (!ok) failures++;
      const note = result.totalPages !== estimated ? ` (row-count estimate was ${estimated})` : '';
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.label}: ${actual} PDF pages, ${result.totalPages} paginated${note}`);
      if (outDir) writeFileSync(path.join(outDir, pdfFileName(c.document, actual)), result.pdf);
    }
  } finally {
    await closeBrowser();
  }

  console.log(failures === 0 ? '\nAll print layout checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
