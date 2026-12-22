/**
 * Extracts structural differences on fixed BPR pages from a Word (.docx) document compared to the
 * standard TEMAD templates. Only meaningful differences (not Arabic/Persian letter variants or
 * spacing/punctuation noise) are kept as sparse overrides in `FixedPagesConfig`.
 */
import type {
  FixedPageKey,
  FixedPagesConfig,
  IpqcTestRow,
  PrimaryWeighingItemConfig,
  SignatureBoxConfig,
} from '../types/bpr';
import {
  DEFAULT_DEVIATION,
  DEFAULT_EFFICIENCY,
  DEFAULT_IN_PROCESS_ANALYSIS,
  DEFAULT_LABEL_VERIFICATION,
  DEFAULT_LINE_CLEARANCE,
  DEFAULT_PACKAGING_CONTROL,
  DEFAULT_PRIMARY_WEIGHING,
  DEFAULT_PRIMARY_WEIGHING_ITEMS,
  DEFAULT_PRODUCT_RELEASE,
  DEFAULT_REQUEST_AND_TOC,
  DEFAULT_STAGE_RECONCILIATION,
  FIXED_PAGE_LABELS_FA,
  pruneFixedPages,
} from '../domain/fixedPages';
import { DocxContent, DocxTable, rowText, squash } from './docxReader';
import type { ImportIssue } from './bprWordImport';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function normalizeFa(s: string): string {
  return squash(
    s
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/ى/g, 'ی')
      .replace(/º/g, '°')
  );
}

function toLatinDigits(s: string): string {
  return s
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

/** Canonical form for comparing a Word text against the standard template without false positives */
export function compareKey(s: string): string {
  return toLatinDigits(normalizeFa(s))
    .replace(/ltr\{([^}]*)\}|rtl\{([^}]*)\}/g, '$1$2')
    .replace(/[\u200c\u200e\u200f\u2066-\u2069]/g, '')
    .replace(/[،,.:؛؟?()«»"'\-–—_[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const sameText = (a: string, b: string) => compareKey(a) === compareKey(b);

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => sameText(x, b[i]));

function firstMatchingTable(doc: DocxContent, pattern: RegExp): DocxTable | undefined {
  return doc.tables.find((t) => pattern.test(normalizeFa(t.rows.slice(0, 4).map(rowText).join(' '))));
}

function isRowNumber(raw: string): number | null {
  const s = toLatinDigits(normalizeFa(raw)).replace(/[.)\s]+/g, '');
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 40 ? n : null;
}

/** Splits a Word sign-off cell into title and optional Date & Signature sub-line */
function parseSignatureCell(raw: string): SignatureBoxConfig | null {
  const lines = raw
    .split(/\r?\n/)
    .map(normalizeFa)
    .filter(Boolean);
  if (lines.length === 0) return null;
  const dateIdx = lines.findIndex((l) => /تاریخ|امضا|Date|Signature/i.test(l) && l.length <= 50 && lines.length > 1);
  if (dateIdx > 0) {
    return {
      label: lines.slice(0, dateIdx).join(' '),
      subLabel: lines.slice(dateIdx).join(' '),
    };
  }
  return { label: lines[0], ...(lines.length > 1 ? { subLabel: lines.slice(1).join(' ') } : {}) };
}

function extractSignaturesFromRow(row: DocxTable['rows'][number]): SignatureBoxConfig[] {
  const cells = row.filter((c) => !c.continued && normalizeFa(c.text));
  if (cells.length === 0) return [];
  return cells.map((c) => parseSignatureCell(c.lines.join('\n'))).filter((s): s is SignatureBoxConfig => Boolean(s));
}

function sameSignatures(a: SignatureBoxConfig[], b: SignatureBoxConfig[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const aFull = [x.label, x.labelEn].filter(Boolean).join(' ');
    const bFull = [b[i].label, b[i].labelEn].filter(Boolean).join(' ');
    return sameText(aFull, bFull);
  });
}

// --- Per-page extractors --------------------------------------------------------------------

function readRequestAndToc(doc: DocxContent, out: FixedPagesConfig): void {
  // 1. Default remarks in Request Form
  const reqTable = firstMatchingTable(doc, /نام بچ رکورد|درخواست بچ/);
  if (reqTable) {
    for (const row of reqTable.rows) {
      const txt = normalizeFa(rowText(row));
      const m = /^توضیحات\s*:\s*(.+)$/.exec(txt);
      if (m && m[1].trim() && !/^[.…\-–—_]+$/.test(m[1].trim())) {
        out.requestAndToc = { ...(out.requestAndToc ?? {}), defaultRemarks: m[1].trim() };
        break;
      }
    }
  }

  // 2. Section 2 Analysis Documents in TOC table
  const tocTable = firstMatchingTable(doc, /چک ?لیست مدارک/);
  if (!tocTable) return;
  let inAnalysis = false;
  const analysisDocs: string[] = [];
  for (const row of tocTable.rows) {
    const txt = normalizeFa(rowText(row));
    if (/مدارک آنالیز|Analysis Documents/i.test(txt)) {
      inAnalysis = true;
      continue;
    }
    if (!inAnalysis) continue;
    if (/رگولاتوری|کنترل کیفیت|امضا|Signature/i.test(txt)) break;
    const cells = row.filter((c) => !c.continued).map((c) => normalizeFa(c.text));
    // Pick the cell that holds the document title (not the row code like 1-2 or «موجود است»)
    const titleCell = cells.find(
      (c) => c.length >= 4 && !/^[۰-۹0-9]+[-/][۰-۹0-9]+$/.test(c) && !/موجود است/.test(c)
    );
    if (titleCell) analysisDocs.push(titleCell);
  }
  if (analysisDocs.length > 0 && !sameList(analysisDocs, DEFAULT_REQUEST_AND_TOC.analysisDocs)) {
    out.requestAndToc = { ...(out.requestAndToc ?? {}), analysisDocs };
  }
}

function readPrimaryWeighing(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /توزین اولیه|Primary Weighing/i);
  if (!table) return;
  const items: PrimaryWeighingItemConfig[] = [];
  for (const row of table.rows) {
    const own = row.filter((c) => !c.continued);
    if (own.length < 3) continue;
    // Find row number cell & checklist text cell (longest text)
    const numCell = own.find((c) => isRowNumber(c.text) !== null);
    if (!numCell) continue;
    const textCell = own
      .filter((c) => c !== numCell)
      .sort((a, b) => normalizeFa(b.text).length - normalizeFa(a.text).length)[0];
    const text = normalizeFa(textCell?.text ?? '');
    if (!text || text.length < 6) continue;
    // Determine if Production column has a check (not just "-" or empty)
    const checkCells = own.filter((c) => c !== numCell && c !== textCell);
    const prodCell = checkCells.length >= 3 ? checkCells[1] : undefined;
    const prodText = normalizeFa(prodCell?.text ?? '');
    const hasProductionCheck = prodCell ? !/^[-–—]*$/.test(prodText) : false;
    items.push({ text, hasProductionCheck });
  }
  if (items.length >= 3) {
    const defaultTexts = DEFAULT_PRIMARY_WEIGHING_ITEMS.map((i) => i.text);
    const readTexts = items.map((i) => i.text);
    const textsDiffer = !sameList(readTexts, defaultTexts);
    if (textsDiffer) {
      out.primaryWeighing = { ...(out.primaryWeighing ?? {}), items };
    }
  }
  const lastRow = table.rows[table.rows.length - 1];
  if (lastRow && /امضا|Signature/i.test(normalizeFa(rowText(lastRow)))) {
    const sigs = extractSignaturesFromRow(lastRow);
    if (sigs.length >= 2 && !sameSignatures(sigs, DEFAULT_PRIMARY_WEIGHING.signatures)) {
      out.primaryWeighing = { ...(out.primaryWeighing ?? {}), signatures: sigs };
    }
  }
}

function readLineClearance(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /پاکسازی خطوط|توزین ثانویه|Secondary Weighing/i);
  if (!table) return;
  let part: 'NONE' | 'CLEARANCE' | 'SECONDARY' = 'NONE';
  const clearanceItems: string[] = [];
  const secondaryItems: Array<string | string[]> = [];

  for (const row of table.rows) {
    const txt = normalizeFa(rowText(row));
    // Section name if filled
    const secMatch = /نام بخش\s*(?:\(Section Name\))?\s*:\s*(.+)$/.exec(txt);
    if (secMatch && secMatch[1].trim() && !/^[.…\-–—_]+$/.test(secMatch[1].trim())) {
      out.lineClearance = { ...(out.lineClearance ?? {}), defaultSectionName: secMatch[1].trim() };
    }
    if (/چک ?لیست پاکسازی خطوط|Line Clearance Checklist/i.test(txt)) {
      part = 'CLEARANCE';
      continue;
    }
    if (/چک ?لیست توزین ثانویه|Secondary Weighing Checklist/i.test(txt)) {
      part = 'SECONDARY';
      continue;
    }
    if (/امضا|Signature/i.test(txt)) {
      if (part === 'CLEARANCE') part = 'NONE';
      continue;
    }
    if (part === 'NONE') continue;
    const own = row.filter((c) => !c.continued);
    const numCell = own.find((c) => isRowNumber(c.text) !== null);
    const textCell = own
      .filter((c) => c !== numCell && !/^(بلی|خیر|\s)+$/.test(normalizeFa(c.text)))
      .sort((a, b) => normalizeFa(b.text).length - normalizeFa(a.text).length)[0];
    const itemText = normalizeFa(textCell?.text ?? '');
    if (!itemText || itemText.length < 6) continue;

    if (part === 'CLEARANCE') {
      if (numCell) clearanceItems.push(itemText);
    } else if (part === 'SECONDARY') {
      if (numCell) {
        secondaryItems.push(itemText);
      } else if (secondaryItems.length > 0) {
        // Second question merged under the previous row number
        const prev = secondaryItems[secondaryItems.length - 1];
        secondaryItems[secondaryItems.length - 1] = Array.isArray(prev) ? [...prev, itemText] : [prev, itemText];
      }
    }
  }

  if (clearanceItems.length >= 2 && !sameList(clearanceItems, DEFAULT_LINE_CLEARANCE.clearanceItems)) {
    out.lineClearance = { ...(out.lineClearance ?? {}), clearanceItems };
  }
  const flatRead = secondaryItems.flatMap((x) => (Array.isArray(x) ? x : [x]));
  const flatDefault = DEFAULT_LINE_CLEARANCE.secondaryItems.flatMap((x) => (Array.isArray(x) ? x : [x]));
  if (secondaryItems.length >= 2 && !sameList(flatRead, flatDefault)) {
    out.lineClearance = { ...(out.lineClearance ?? {}), secondaryItems };
  }
}

function readPackagingControl(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /کنترل بسته ?بندی|Packaging Control/i);
  if (!table) return;
  let section: 'NONE' | 'PRE' | 'POST' = 'NONE';
  const preChecks: string[] = [];
  const postChecks: string[] = [];

  for (const row of table.rows) {
    const lines = row
      .filter((c) => !c.continued)
      .flatMap((c) => c.lines)
      .map(normalizeFa)
      .filter(Boolean);
    for (const line of lines) {
      if (/کنترل پیش از بسته ?بندی/.test(line)) {
        section = 'PRE';
        continue;
      }
      if (/کنترل پس از بسته ?بندی/.test(line)) {
        section = 'POST';
        continue;
      }
      if (/مسئول بسته ?بندی|اپراتور بسته ?بندی|امضا|با کنترل موارد فوق/.test(line)) {
        if (section === 'PRE') section = 'NONE';
        continue;
      }
      if (section === 'NONE') continue;
      if (/^[۰-۹0-9]+\s*[).]/.test(line) && !/لیبل مورد استفاده/.test(line)) {
        const clean = line.replace(/\s*(تایید|عدم تایید|تأیید|عدم تأیید|□|☐|☑).*$/, '').trim();
        if (clean.length >= 6) {
          if (section === 'PRE') preChecks.push(clean);
          else postChecks.push(clean);
        }
      }
    }
  }

  if (preChecks.length >= 2 && !sameList(preChecks, DEFAULT_PACKAGING_CONTROL.preChecks)) {
    out.packagingControl = { ...(out.packagingControl ?? {}), preChecks };
  }
  if (postChecks.length >= 2 && !sameList(postChecks, DEFAULT_PACKAGING_CONTROL.postChecks)) {
    out.packagingControl = { ...(out.packagingControl ?? {}), postChecks };
  }
}

function readIpqc(doc: DocxContent, out: FixedPagesConfig): IpqcTestRow[] | undefined {
  const table = firstMatchingTable(doc, /آزمایشات حین فرآیند|In Process Analysis/i);
  if (!table) return undefined;
  const headerIdx = table.rows.findIndex((r) => /مرحله عملیات|Operation Stage/i.test(normalizeFa(rowText(r))));
  if (headerIdx < 0) return undefined;

  const headerCells = table.rows[headerIdx].filter((c) => !c.continued);
  const stageCol = headerCells.find((c) => /مرحله عملیات|Operation Stage/i.test(normalizeFa(c.text)))?.col;
  const typeCol = headerCells.find((c) => /نوع آزمایش|Test Type/i.test(normalizeFa(c.text)))?.col;
  if (stageCol === undefined && typeCol === undefined) return undefined;

  const rows: IpqcTestRow[] = [];
  let hasPrefilled = false;
  for (let i = headerIdx + 1; i < table.rows.length; i++) {
    const row = table.rows[i];
    const txt = normalizeFa(rowText(row));
    if (/نتیجه آزمایش|Test Result|مهر آزمایشگاه|مدیر کنترل کیفیت|مسئول فنی/i.test(txt)) break;
    const stage = stageCol !== undefined ? normalizeFa(row.find((c) => c.col === stageCol)?.text ?? '') : '';
    const testType = typeCol !== undefined ? normalizeFa(row.find((c) => c.col === typeCol)?.text ?? '') : '';
    if (stage || testType) hasPrefilled = true;
    rows.push({
      id: `ipqc-word-${rows.length + 1}`,
      operationStage: stage,
      testType,
      requestNo: '',
      results: '',
      analyzer: '',
      signature: '',
    });
  }

  // Check sign-offs
  const lastRow = table.rows[table.rows.length - 1];
  if (lastRow && /امضا|Signature/i.test(normalizeFa(rowText(lastRow)))) {
    const sigs = extractSignaturesFromRow(lastRow);
    if (sigs.length >= 2 && !sameSignatures(sigs, DEFAULT_IN_PROCESS_ANALYSIS.signatures)) {
      out.inProcessAnalysis = { ...(out.inProcessAnalysis ?? {}), signatures: sigs };
    }
  }

  return hasPrefilled ? rows : undefined;
}

function readDeviation(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /الصاق فرم انحراف|فرم توقف تولید|Deviation Form/i);
  if (!table) return;
  for (const row of table.rows) {
    const txt = normalizeFa(rowText(row));
    if (/در صورت وجود انحراف/.test(txt)) {
      const faLine = row
        .flatMap((c) => c.lines)
        .map(normalizeFa)
        .find((l) => /در صورت وجود انحراف/.test(l));
      if (faLine && !sameText(faLine, DEFAULT_DEVIATION.instructionFa)) {
        out.deviation = { ...(out.deviation ?? {}), instructionFa: faLine };
      }
      break;
    }
  }
}

function readLabelVerification(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /تایید مندرجات لیبل|تأیید مندرجات لیبل|Label Verification/i);
  if (!table) return;
  const lastRow = table.rows[table.rows.length - 1];
  if (lastRow && /امضا|Signature/i.test(normalizeFa(rowText(lastRow)))) {
    const sigs = extractSignaturesFromRow(lastRow);
    if (sigs.length >= 2 && !sameSignatures(sigs, DEFAULT_LABEL_VERIFICATION.signatures)) {
      out.labelVerification = { ...(out.labelVerification ?? {}), signatures: sigs };
    }
  }
}

function readEfficiency(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /راندمان و وضعیت نهایی|Process Efficiency/i);
  if (!table) return;
  const full = normalizeFa(table.rows.map(rowText).join('\n'));
  // Detect non-kg amount unit if the table explicitly uses گرم / لیتر / عدد instead of کیلوگرم
  if (!full.includes('کیلوگرم')) {
    const altUnit = ['گرم', 'لیتر', 'میلی لیتر', 'عدد'].find((u) => full.includes(u));
    if (altUnit && !sameText(altUnit, DEFAULT_EFFICIENCY.amountUnit)) {
      out.efficiency = { ...(out.efficiency ?? {}), amountUnit: altUnit };
    }
  }
  const lastRow = table.rows[table.rows.length - 1];
  if (lastRow && /امضا|Signature/i.test(normalizeFa(rowText(lastRow)))) {
    const sigs = extractSignaturesFromRow(lastRow);
    if (sigs.length >= 2 && !sameSignatures(sigs, DEFAULT_EFFICIENCY.signatures)) {
      out.efficiency = { ...(out.efficiency ?? {}), signatures: sigs };
    }
  }
}

function readStageReconciliation(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /Batch Reconciliation مراحل/i);
  if (!table) return;
  const headerIdx = table.rows.findIndex((r) => /پارامتر های کنترلی|پارامترهای کنترلی/.test(normalizeFa(rowText(r))));
  if (headerIdx < 0) return;
  const headerCells = table.rows[headerIdx].filter((c) => !c.continued);
  const paramIdx = headerCells.findIndex((c) => /پارامتر/.test(normalizeFa(c.text)));
  if (paramIdx < 0) return;
  const stageHeaders = headerCells
    .filter((_, i) => i !== paramIdx)
    .map((c) => normalizeFa(c.text));
  if (stageHeaders.length > 0 && !sameList(stageHeaders, DEFAULT_STAGE_RECONCILIATION.stageHeaders)) {
    out.stageReconciliation = { ...(out.stageReconciliation ?? {}), stageHeaders };
  }
}

function readProductRelease(doc: DocxContent, out: FixedPagesConfig): void {
  const table = firstMatchingTable(doc, /فرم آزادسازی محصول|Product Release Form/i);
  if (!table) return;
  const headerIdx = table.rows.findIndex((r) => /شرح نواقص|Completion Date|Missing/i.test(normalizeFa(rowText(r))));
  if (headerIdx >= 0) {
    const docs: string[] = [];
    for (let i = headerIdx + 1; i < table.rows.length; i++) {
      const row = table.rows[i];
      const txt = normalizeFa(rowText(row));
      if (/بچ رکورد تکمیل شده|رگولاتوری تحویل|امضا|Signature/i.test(txt)) break;
      const first = row.find((c) => !c.continued && normalizeFa(c.text) && !/^(کامل|ناقص|\s)+$/.test(normalizeFa(c.text)));
      const title = normalizeFa(first?.text ?? '');
      if (title && title.length >= 3) docs.push(title);
    }
    if (docs.length >= 2 && !sameList(docs, DEFAULT_PRODUCT_RELEASE.documents)) {
      out.productRelease = { ...(out.productRelease ?? {}), documents: docs };
    }
  }
  const lastRow = table.rows[table.rows.length - 1];
  if (lastRow && /امضا|Signature/i.test(normalizeFa(rowText(lastRow)))) {
    const sigs = extractSignaturesFromRow(lastRow);
    if (sigs.length >= 2 && !sameSignatures(sigs, DEFAULT_PRODUCT_RELEASE.signatures)) {
      out.productRelease = { ...(out.productRelease ?? {}), signatures: sigs };
    }
  }
}

/**
 * Inspects standard fixed-form tables in a Word document and returns sparse overrides + prefilled
 * IPQC rows whenever they differ from the standard templates, logging one review warning per page.
 */
export function readFixedPages(
  doc: DocxContent,
  issues: ImportIssue[]
): { fixedPages?: FixedPagesConfig; ipqcTests?: IpqcTestRow[] } {
  const raw: FixedPagesConfig = {};
  readRequestAndToc(doc, raw);
  readPrimaryWeighing(doc, raw);
  readLineClearance(doc, raw);
  readPackagingControl(doc, raw);
  const ipqcTests = readIpqc(doc, raw);
  readDeviation(doc, raw);
  readLabelVerification(doc, raw);
  readEfficiency(doc, raw);
  readStageReconciliation(doc, raw);
  readProductRelease(doc, raw);

  const fixedPages = pruneFixedPages(raw);
  const flagged = new Set<FixedPageKey>();
  if (fixedPages) {
    for (const key of Object.keys(fixedPages) as FixedPageKey[]) {
      flagged.add(key);
    }
  }
  if (ipqcTests?.length) {
    flagged.add('inProcessAnalysis');
  }
  for (const key of flagged) {
    issues.push({
      level: 'warning',
      area: 'fixed',
      fixedPageKey: key,
      message: `صفحهٔ ثابت «${FIXED_PAGE_LABELS_FA[key]}» در فایل Word با قالب استاندارد تفاوت داشت و به‌طور خودکار خوانده شد؛ آن را در ویرایش صفحات بررسی کنید.`,
    });
  }
  return {
    ...(fixedPages ? { fixedPages } : {}),
    ...(ipqcTests ? { ipqcTests } : {}),
  };
}
