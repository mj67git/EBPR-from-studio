/**
 * Turns a TEMAD batch record written in Word (form TEM-QA-SOP-022) into the structured recipe of
 * a draft MBR: product name and reference batch size, BOM, and manufacturing steps.
 *
 * Text is copied as written. What Word stores differently from what it shows (Arabic letters,
 * decimals typed right-to-left, labels whose brackets were flipped) is normalised, and every such
 * change, plus anything that needs a person (an empty amount, a recorded value with no target),
 * is reported as an issue for review. The import becomes a draft: it is verified against the
 * Word original and approved like any other MBR version.
 */
import { normalizeProductName } from '../domain/productName';
import type {
  BomItem,
  ExtraForm,
  FixedPageKey,
  FixedPagesConfig,
  FormId,
  IpqcTestRow,
  ManufacturingStep,
  MeasurementSubRow,
  PackagingMaterialRow,
  PelletRole,
  StepChart,
  StepChartGrid,
  StepChartGridCell,
} from '../types/bpr';
import { FORM_DEFINITIONS, formatAmount } from '../domain/recipe';
import { cellAt, DocxContent, DocxTable, rowText, squash } from './docxReader';
import { readFixedPages } from './fixedPageImport';

export type ImportIssueLevel = 'error' | 'warning' | 'info';

export interface ImportIssue {
  level: ImportIssueLevel;
  /** Where the issue is: BOM row, step, the product header, an extra form, or a fixed page */
  area: 'product' | 'bom' | 'step' | 'extra' | 'fixed';
  /** 0-based row index in `bomItems` or `steps` */
  index?: number;
  /** Which fixed page this warning belongs to (when area === 'fixed') */
  fixedPageKey?: FixedPageKey;
  message: string;
}

export interface ImportedProduct {
  nameFa: string;
  nameEn: string;
  /** Reference batch size from the cover page ("Batch Size: 340 kg") */
  batchSize: number | null;
  batchSizeUnit: string;
  /** Letters of the batch number on the form (e.g. COT of COT5030106): a hint for the product code */
  batchPrefix: string;
  /** Pellet unit record: production (issued as lots, «Lot No.» on the cover) or packaging */
  pelletRole?: PelletRole;
}

export interface WordImportResult {
  product: ImportedProduct;
  bomItems: BomItem[];
  steps: ManufacturingStep[];
  /** Packaging materials table, when the record has one */
  packagingMaterials?: PackagingMaterialRow[];
  /** Pre-filled IPQC test rows read from Word, when present */
  ipqcTests?: IpqcTestRow[];
  /** Tables outside the standard forms, kept as they are (فرم ضمیمه) */
  extraForms?: ExtraForm[];
  /** Sparse overrides for fixed pages that differed from standard templates in Word */
  fixedPages?: FixedPagesConfig;
  issues: ImportIssue[];
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Arabic letter forms Word documents often contain, mapped to the Persian ones */
export function normalizeLetters(s: string): string {
  return squash(
    s
      .replace(/ي/g, 'ی') // ي → ی
      .replace(/ك/g, 'ک') // ك → ک
      .replace(/ى/g, 'ی') // ى → ی
      .replace(/º/g, '°') // º → °
  );
}

const toLatinDigits = (s: string) =>
  s.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));

/**
 * Reads a BOM amount. Word stores a decimal typed in a right-to-left cell with its parts swapped:
 * "۰/۰۵" is stored as "05/0" and "۴/۵" as "5/4"; those are read back as 0.05 and 4.5 and flagged.
 */
export function parseWordAmount(raw: string): { value: number; decimals: number; reversed: boolean } | null {
  const s = toLatinDigits(raw).replace(/[,٬]/g, '').replace(/\s+/g, '');
  if (/^\d+(\.\d+)?$/.test(s)) {
    return { value: Number(s), decimals: s.includes('.') ? s.split('.')[1].length : 0, reversed: false };
  }
  const m = /^(\d+)[/٫](\d+)$/.exec(s);
  if (m) {
    // Stored "fraction/whole": the displayed number is whole.fraction
    const [, fraction, whole] = m;
    return { value: Number(`${whole}.${fraction}`), decimals: fraction.length, reversed: true };
  }
  return null;
}

/**
 * Decimals of step text as Word displays them. Like a BOM amount (parseWordAmount), a decimal
 * written with «/» or «٫» in a right-to-left cell is stored with its parts swapped: «۹/۳» is
 * stored for the «۳/۹» the form shows. Each such number is put back; a date (three parts) and
 * a number with «.» are left as stored. Returns the text and the numbers changed (stored → shown).
 */
export function unswapWordDecimals(text: string): { text: string; changed: Array<[string, string]> } {
  const changed: Array<[string, string]> = [];
  const out = text.replace(/(?<![0-9۰-۹/٫.])([0-9۰-۹]+)([/٫])([0-9۰-۹]+)(?![0-9۰-۹]|[/٫.][0-9۰-۹])/g, (m, a: string, sep: string, b: string) => {
    const shown = `${b}${sep}${a}`;
    if (shown !== m) changed.push([m, shown]);
    return shown;
  });
  return { text: out, changed };
}

/**
 * Labels such as "v(آب)=" come out of Word with the bracket run flipped ("vآب))="), and a final
 * adjustment "v(آب)= 1600 lit" as "v 1600= (آب) lit". Returns the repaired text, or null when
 * nothing needed fixing.
 */
export function repairLabel(text: string): string | null {
  let s = text;
  // vآب))=  →  v(آب)=
  s = s.replace(/^([A-Za-z]{1,3})\s*([؀-ۿ‌ ]+)\)\)\s*=/, (_m, sym: string, name: string) => `${sym}(${name.trim()})=`);
  // v 1600= (آب) lit  →  v(آب)= 1600 lit
  s = s.replace(
    /^([A-Za-z]{1,3})\s*([\d.,/]+)\s*=\s*\(([^)]+)\)\s*(.*)$/,
    (_m, sym: string, num: string, name: string, unit: string) => `${sym}(${name.trim()})= ${num} ${unit}`.trim()
  );
  return s === text ? null : s;
}

let idCounter = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

/** Header cells of a header row, by the label each column carries */
function headerCellsOf(table: DocxTable, headerIndex: number, labels: Record<string, string[]>) {
  const cells: Record<string, { col: number; span: number }> = {};
  // The header spans two rows (group titles, then column titles); look at both
  const candidates = [...(table.rows[headerIndex] ?? []), ...(table.rows[headerIndex - 1] ?? [])];
  for (const [key, words] of Object.entries(labels)) {
    const cell = candidates.find((c) => words.some((w) => normalizeLetters(c.text).includes(w)));
    if (cell) cells[key] = { col: cell.col, span: cell.span };
  }
  return cells;
}

/** Column positions of a header row, by the label each column carries */
function columnsOf(table: DocxTable, headerIndex: number, labels: Record<string, string[]>): Record<string, number> {
  return Object.fromEntries(Object.entries(headerCellsOf(table, headerIndex, labels)).map(([k, c]) => [k, c.col]));
}

/**
 * Final-adjustment and results lines of a body row. Some forms split each of the two columns into
 * a label cell and a value cell that do not line up with the header («m_{شکر}=» | «1 kg»), and the
 * grid can change within a table. The cells between the operator column and the description are
 * read left to right: an even number splits in half (final adjustment, then results); otherwise the
 * header's results column is the boundary. A cell spanning both columns is read for both, as before.
 */
function measurementLines(
  row: DocxTable['rows'][number],
  header: Record<string, { col: number; span: number }>,
  desc: DocxTable['rows'][number][number] | undefined
): { final: string[]; result: string[] } {
  const final = header.final;
  const result = header.result;
  // A full-width note row (the description cell spans the measurement columns) has no measurement
  const old = (range?: { col: number }) => {
    const cell = range ? cellAt(row, range.col) : undefined;
    return cell && cell !== desc ? cell.lines : [];
  };
  if (!final || !result || !desc) return { final: old(final), result: old(result) };
  // Continued cells count for the split (they hold the place of a merged cell) but add no text
  const cells = row.filter((c) => c !== desc && c.col >= final.col && c.col < desc.col).sort((a, b) => a.col - b.col);
  if (cells.length <= 1) return { final: old(final), result: old(result) };
  const half = cells.length % 2 === 0 ? cells.length / 2 : cells.filter((c) => c.col < result.col).length;
  const side = (part: typeof cells, range: { col: number }) => {
    const own = part.filter((c) => !c.continued);
    if (part.length === 0) return old(range);
    if (own.length <= 1) return own[0]?.lines ?? [];
    const count = Math.max(...own.map((c) => c.lines.length));
    return Array.from({ length: count }, (_, i) => {
      const parts = own.map((c) => (c.lines[i] ?? '').trim()).filter(Boolean);
      // «-» in both the label and the value cell is one «-»
      return parts.every((p) => p === '-') ? (parts.length ? '-' : '') : squash(parts.join(' '));
    });
  };
  return { final: side(cells.slice(0, half), final), result: side(cells.slice(half), result) };
}

function readProduct(doc: DocxContent, issues: ImportIssue[]): ImportedProduct {
  const lines = doc.paragraphs.map(normalizeLetters);
  // "Label: value" on one line, or the label alone with the value on the next line
  const pick = (label: RegExp) => {
    for (let i = 0; i < lines.length; i++) {
      const m = new RegExp(`^${label.source}\\s*:\\s*(.*)$`, 'i').exec(lines[i]);
      if (!m) continue;
      const value = m[1].trim() || (lines[i + 1] && !/:\s*$/.test(lines[i + 1]) ? lines[i + 1].trim() : '');
      if (value) return value;
    }
    return '';
  };
  const nameEn = pick(/Product Name/);
  const nameFa = normalizeProductName(pick(/نام محصول/), nameEn);
  const sizeText = pick(/Batch Size/);
  const size = /([\d.,]+)\s*(\S*)/.exec(toLatinDigits(sizeText));
  const batchSize = size ? Number(size[1].replace(/,/g, '')) : null;

  // Batch number on the batch request form: its letters suggest the product code
  let batchPrefix = '';
  for (const t of doc.tables) {
    for (const row of t.rows) {
      const m = /(?:شماره بچ|Batch No\.?)[^A-Za-z]*([A-Z]{2,5})\d{3,}/.exec(normalizeLetters(rowText(row)));
      if (m) {
        batchPrefix = m[1];
        break;
      }
    }
    if (batchPrefix) break;
  }

  if (!nameFa) issues.push({ level: 'error', area: 'product', message: 'نام فارسی محصول در صفحه اول پیدا نشد؛ آن را وارد کنید.' });
  if (!nameEn) issues.push({ level: 'warning', area: 'product', message: 'نام انگلیسی محصول (Product Name) پیدا نشد.' });
  if (!batchSize) {
    issues.push({ level: 'warning', area: 'product', message: 'سایز بچ مرجع (Batch Size) در صفحه اول پیدا نشد؛ آن را وارد کنید.' });
  }

  // The request form repeats the name; a difference usually means a typo in one of them
  for (const t of doc.tables) {
    const row = t.rows.find((r) => normalizeLetters(rowText(r)).startsWith('نام بچ رکورد'));
    if (!row) continue;
    const other = normalizeProductName(normalizeLetters(row.map((c) => c.text).slice(1).join(' ')), nameEn);
    if (nameFa && other && other !== nameFa) {
      issues.push({
        level: 'warning',
        area: 'product',
        message: `نام محصول در فرم درخواست («${other}») با صفحه اول («${nameFa}») یکی نیست؛ نام صفحه اول استفاده شد.`,
      });
    }
    break;
  }

  // Pellet records: packaging blends lots (its lots table), production is numbered by lot
  const allText = doc.tables.map((t) => t.rows.map((r) => normalizeLetters(rowText(r))).join(' ')).join(' ');
  let pelletRole: PelletRole | undefined = /اطلاعات بچ ?های مخلوطی محصول میانی/.test(allText)
    ? 'PACKAGING'
    : lines.some((l) => /^Lot No\.?\s*:/i.test(l))
      ? 'PRODUCTION'
      : undefined;
  // A pellet product whose cover has neither signal: guess the role from its name, for review
  if (!pelletRole && (/pellet/i.test(nameEn) || /پلت/.test(normalizeLetters(nameFa)))) {
    pelletRole = /packaging/i.test(nameEn) || /بسته[\s\u200c]*بندی/.test(nameFa) ? 'PACKAGING' : 'PRODUCTION';
    issues.push({ level: 'warning', area: 'product', message: 'نوع بچ‌رکورد پلت (پروداکشن/بسته‌بندی) از نام محصول حدس زده شد؛ آن را بررسی کنید.' });
  }

  return {
    nameFa,
    nameEn,
    batchSize: batchSize && batchSize > 0 ? batchSize : null,
    batchSizeUnit: size?.[2] || 'kg',
    batchPrefix,
    ...(pelletRole ? { pelletRole } : {}),
  };
}

/** «مواد بسته بندي مصرفي» table: material, unit and standard amount (pellet packaging records) */
function readPackagingMaterials(doc: DocxContent): PackagingMaterialRow[] | undefined {
  const table = doc.tables.find((t) => /مواد بسته بندی مصرفی/.test(normalizeLetters(rowText(t.rows[0] ?? []))));
  if (!table) return undefined;
  const nameRow = table.rows.findIndex((r) => /نام مواد بسته بندی/.test(normalizeLetters(rowText(r))));
  if (nameRow < 0) return undefined;
  // «استاندارد / تحویل شده» sit on the header's second row, under «مقدار»
  const subRow = table.rows.findIndex((r, i) => i > nameRow && /استاندارد|Standard/.test(normalizeLetters(rowText(r))));
  const headerIndex = subRow > 0 ? subRow : nameRow;
  const pos = columnsOf(table, headerIndex, { name: ['نام مواد بسته بندی'], unit: ['واحد'], standard: ['استاندارد', 'Standard'] });
  const rows: PackagingMaterialRow[] = [];
  for (const row of table.rows.slice(headerIndex + 1)) {
    const name = pos.name !== undefined ? normalizeLetters(cellAt(row, pos.name)?.text ?? '') : '';
    if (!name || /استاندارد|Standard|Delivered/.test(name)) continue;
    const amount = pos.standard !== undefined ? normalizeLetters(cellAt(row, pos.standard)?.text ?? '') : '';
    const parsed = parseWordAmount(amount);
    rows.push({
      id: newId('pkg'),
      materialName: name,
      unit: pos.unit !== undefined ? normalizeLetters(cellAt(row, pos.unit)?.text ?? '') : '',
      labNo: '',
      requestedAmount: parsed ? formatAmount(parsed.value, parsed.decimals) : amount,
      consumedAmount: '',
      signature: '',
    });
  }
  return rows;
}

function readBom(doc: DocxContent, issues: ImportIssue[]): BomItem[] {
  const table = doc.tables.find((t) => t.rows.some((r) => /کد کالا/.test(normalizeLetters(rowText(r))) && /نام کالا/.test(normalizeLetters(rowText(r)))));
  if (!table) {
    issues.push({ level: 'error', area: 'bom', message: 'جدول فرم بچ‌شیت (BOM) پیدا نشد.' });
    return [];
  }
  const headerIndex = table.rows.findIndex((r) => /استاندارد/.test(normalizeLetters(rowText(r))));
  const pos = columnsOf(table, headerIndex, {
    no: ['ردیف'],
    code: ['کد کالا'],
    name: ['نام کالا'],
    unit: ['واحد'],
    amount: ['استاندارد', 'مقدار'],
  });
  const items: BomItem[] = [];
  let groupHead: BomItem | null = null;

  for (const row of table.rows.slice(headerIndex + 1)) {
    const no = cellAt(row, pos.no ?? 0);
    if (!no || !/^[0-9۰-۹]+$/.test(toLatinDigits(no.text))) continue;
    const at = (k: string) => (pos[k] !== undefined ? cellAt(row, pos[k]) : undefined);
    const amountCell = at('amount');
    const index = items.length;
    const item: BomItem = {
      id: newId('bom'),
      materialCode: toLatinDigits(at('code')?.text ?? ''),
      materialName: normalizeLetters(at('name')?.text ?? ''),
      unit: normalizeLetters(at('unit')?.text ?? ''),
      standardAmount: '',
      deliveredAmount: '',
      labNo: '',
      remarks: '',
    };

    if (amountCell?.continued && groupHead) {
      // Alternative materials sharing one amount (a vertically merged amount cell)
      item.amountGroupHidden = true;
      item.standardAmount = groupHead.standardAmount;
      groupHead.amountGroupSpan = (groupHead.amountGroupSpan ?? 1) + 1;
    } else {
      groupHead = item;
      const raw = amountCell?.text ?? '';
      const amount = parseWordAmount(raw);
      if (amount) {
        const decimals = Math.max(amount.decimals, amount.value < 10 && !Number.isInteger(amount.value) ? 2 : 0);
        item.quantity = { value: amount.value, scaling: 'PROPORTIONAL', decimals };
        item.standardAmount = formatAmount(amount.value, decimals);
        if (amount.reversed) {
          issues.push({
            level: 'warning',
            area: 'bom',
            index,
            message: `ردیف ${index + 1} (${item.materialName}): عدد «${raw}» در Word برعکس ذخیره شده بود و ${amount.value} خوانده شد؛ با سند اصلی مقایسه کنید.`,
          });
        }
      } else if (raw) {
        item.standardAmount = normalizeLetters(raw);
        issues.push({ level: 'error', area: 'bom', index, message: `ردیف ${index + 1} (${item.materialName}): مقدار «${raw}» عدد نیست.` });
      } else {
        issues.push({ level: 'error', area: 'bom', index, message: `ردیف ${index + 1} (${item.materialName}): مقدار استاندارد خالی است.` });
      }
    }
    if (!item.materialName) issues.push({ level: 'error', area: 'bom', index, message: `ردیف ${index + 1}: نام ماده خالی است.` });
    if (!item.unit) issues.push({ level: 'warning', area: 'bom', index, message: `ردیف ${index + 1} (${item.materialName}): واحد خالی است.` });
    items.push(item);
  }
  if (items.length === 0) issues.push({ level: 'error', area: 'bom', message: 'در جدول BOM هیچ ردیف ماده‌ای پیدا نشد.' });
  return items;
}

const STEP_COLUMNS = {
  final: ['تنظیم نهایی', 'Final Adjustment'],
  result: ['ثبت نتایج', 'Results Record'],
  desc: ['شرح عملیات', 'Operation Description'],
  equip: ['نام تجهیزات', 'Equipment'],
};

const isStepHeader = (text: string) => /تنظیم نهایی/.test(text) && /ثبت نتایج/.test(text);
const isSignatureRow = (text: string) => /Production Manager|Date & Signature/.test(text);
/** Start of a blank control chart inside the steps (pellet «کنترل خشک کن», «FBC Control Chart») */
const isChartStart = (text: string) => /Control Chart|Drying Control|کنترل خشک کن/i.test(text);
/** Stage title row of the pellet steps: «مرحله اول (First Stage): ایجاد Drug Loaded Pellet» */
const isStageTitle = (text: string) => /^مرحله\s+\S+\s*\(\s*\w+\s+Stage\s*\)/i.test(text);
/** A step row: its date cell is printed as «/ /» */
const isDatedRow = (text: string) => /\/\s*\//.test(text);

/**
 * Reads a control chart starting at `rows[start]`: notes above the grid, its column titles
 * (right to left; a two-level header such as «دما» over «تنظیم شده / مشاهده شده» is flattened),
 * its blank rows, and the notes below it. Returns the chart and the index of the first row after it.
 */
function readChart(table: DocxTable, start: number, equipCol: number | undefined, fullWidth = false) {
  const rows = table.rows;
  const label = (c: { text: string }) => normalizeLetters(c.text);
  const isEquip = (c: { col: number }) => equipCol !== undefined && c.col === equipCol;
  let equipmentName = '';
  const titleCells = rows[start].filter((c) => !c.continued && label(c));
  for (const c of titleCells) if (isEquip(c) || /شماره\s*:$/.test(label(c))) equipmentName = label(c);
  const title = titleCells.filter((c) => !isEquip(c) && !/شماره\s*:$/.test(label(c))).map(label).join(' ');
  const chart: StepChart = { title, notesBefore: [], columns: [], rows: 0, notesAfter: [] };
  let columns: Array<{ col: number; span: number; text: string }> = [];
  const gridTexts: Array<{ row: number; column: { col: number }; text: string }> = [];
  let i = start + 1;
  for (; i < rows.length; i++) {
    const row = rows[i];
    const text = normalizeLetters(rowText(row));
    if (isSignatureRow(text) || isStepHeader(text) || isDatedRow(text) || isChartStart(text) || isStageTitle(text)) break;
    // The equipment label («خشک کن شماره:») may sit in the equipment column of the chart header
    for (const c of row) if (!c.continued && /شماره\s*:$/.test(label(c))) equipmentName ||= label(c);
    const cells = row.filter((c) => !c.continued && !isEquip(c));
    const filled = cells.filter((c) => label(c) && !/شماره\s*:$/.test(label(c)));
    const numberOnly = filled.every((c) => /^\d{1,2}$/.test(label(c)));
    /** Header column a cell lies wholly inside (a grid cell), or none (a note across columns) */
    const columnOf = (c: { col: number; span: number }) =>
      columns.find((p) => c.col >= p.col && c.col + c.span <= p.col + p.span);
    if (columns.length === 0 && filled.length >= 3) {
      columns = filled.map((c) => ({ col: c.col, span: c.span, text: label(c) }));
    } else if (columns.length > 0 && chart.rows === 0 && filled.length > 0 && !numberOnly && filled.length < columns.length) {
      // Second header row: sub-columns under a group title
      for (const sub of filled) {
        const parent = columns.findIndex((p) => sub.col >= p.col && sub.col < p.col + p.span && !p.text.includes(' — '));
        if (parent < 0) continue;
        const subs = filled.filter((s) => s.col >= columns[parent].col && s.col < columns[parent].col + columns[parent].span);
        columns.splice(parent, 1, ...subs.map((s) => ({ col: s.col, span: s.span, text: `${columns[parent].text} — ${label(s)}` })));
      }
    } else if (columns.length > 0 && (filled.length === 0 || numberOnly) && chart.notesAfter.length === 0) {
      chart.rows++;
    } else if (columns.length > 0 && chart.rows > 0 && chart.notesAfter.length === 0 && filled.every((c) => columnOf(c))) {
      // A grid row with text written in its cells («وزن خشک قبل از الک Drug Loaded» in the observations column)
      for (const c of filled) gridTexts.push({ row: chart.rows, column: columnOf(c)!, text: label(c) });
      chart.rows++;
    } else if (filled.length > 0) {
      const notes = filled.map(label);
      if (columns.length === 0) chart.notesBefore.push(...notes);
      else chart.notesAfter.push(...notes);
    }
  }
  const ordered = columns.sort((a, b) => b.col - a.col);
  chart.columns = ordered.map((c) => c.text);
  if (gridTexts.length) chart.cellTexts = gridTexts.map((t) => ({ row: t.row, column: ordered.indexOf(t.column as (typeof ordered)[number]), text: t.text }));
  chart.rows = Math.max(chart.rows, 1);
  chart.grid = fullWidth ? chartGrid(table, start, i, equipCol, { fullWidth: true, headRows: 2, labelCol: equipCol }) : chartGrid(table, start, i, equipCol);
  return { chart, equipmentName, next: i };
}

/**
 * The chart rows [from, to) as laid out in Word, up to the equipment column: merged cells
 * (vMerge → rowSpan), the operator signature cells and the column widths. Title, notes and
 * column headers (rows before the first blank grid row) are marked to print bold.
 */
function chartGrid(
  table: DocxTable,
  from: number,
  to: number,
  equipCol: number | undefined,
  /**
   * A grid with its row labels in the equipment column (`fullWidth`): the first `headRows` rows
   * and the label cells print bold; the rest are filled by hand
   */
  layout?: { fullWidth?: boolean; headRows: number; labelCol?: number }
): StepChartGrid {
  const region = table.rows.slice(from, to);
  const tableEnd = Math.max(...table.rows.flat().map((c) => c.col + c.span));
  // The chart ends where its equipment cell («FBC شماره:») starts; the grid can differ from the table header's
  const labelCols = region.flat().filter((c) => /شماره\s*:$/.test(normalizeLetters(c.text))).map((c) => c.col);
  const end = layout?.fullWidth
    ? tableEnd
    : labelCols.length
      ? Math.min(...labelCols)
      : equipCol ?? Math.max(...region.flat().map((c) => c.col + c.span));
  // A merged cell carried over from above the chart (a shared operator cell) starts again in the chart
  const coveredUntil = new Map<number, number>();
  const ownRows = region.map((row, r) =>
    row.filter((c) => {
      if (c.col >= end) return false;
      if (c.continued && (coveredUntil.get(c.col) ?? -1) >= r) return false;
      let rowSpan = 1;
      while (r + rowSpan < region.length && region[r + rowSpan].some((x) => x.continued && x.col === c.col)) rowSpan++;
      coveredUntil.set(c.col, r + rowSpan - 1);
      return true;
    })
  );
  const own = (row: DocxTable['rows'][number]) => ownRows[region.indexOf(row)];
  const isBlank = (row: DocxTable['rows'][number]) => {
    const cells = own(row);
    return cells.length > 1 && cells.every((c) => !c.text.trim() || /^\d{1,2}$/.test(c.text.trim()));
  };
  const firstData = region.findIndex((row, i) => i > 0 && isBlank(row));
  const rows = region.map((row, r) =>
    own(row).map((c) => {
      let rowSpan = 1;
      while (r + rowSpan < region.length && region[r + rowSpan].some((x) => x.continued && x.col === c.col)) rowSpan++;
      const cell: StepChartGridCell = { col: c.col, span: Math.min(c.span, end - c.col), rowSpan, text: normalizeLetters(c.text) };
      if (layout) {
        if (r < layout.headRows || (layout.labelCol !== undefined && c.col + c.span > layout.labelCol)) cell.head = true;
      } else if (firstData < 0 || r < firstData) cell.head = true;
      return cell;
    })
  );
  const raw = (table.gridWidths ?? []).slice(0, end);
  const widths = raw.length === end && raw.every((w) => w > 0) ? raw : Array.from({ length: end }, () => 1);
  const total = widths.reduce((a, b) => a + b, 0);
  return {
    widths: widths.map((w) => Math.round((w / total) * 10000) / 100),
    rows,
    ...(layout?.fullWidth ? { fullWidth: true } : {}),
  };
}

/** «روش اول تخلیص (First Purification Method)» → the Persian title and the English one in brackets */
function sectionTitles(text: string): Pick<ManufacturingStep, 'sectionTitleFa' | 'sectionTitleEn'> {
  const m = /^(.*?)\s*\(([^)]*)\)?\s*$/.exec(text);
  return { sectionTitleFa: (m?.[1] || text).trim(), ...(m?.[2] ? { sectionTitleEn: `(${m[2].trim()})` } : {}) };
}

/** A row that is one cell across the whole table: a section title or a table title */
function isFullWidthTitle(table: DocxTable, row: DocxTable['rows'][number]): boolean {
  const own = row.filter((c) => !c.continued);
  const end = Math.max(...table.rows.flat().map((c) => c.col + c.span));
  return own.length === 1 && own[0].col === 0 && own[0].span >= end && normalizeLetters(own[0].text) !== '';
}

/** The notes row of the step table: one written cell, «توضیحات Remarks:» / «ملاحظات (Remarks):», nothing else on the row */
function isRemarksRow(row: DocxTable['rows'][number]): boolean {
  const filled = row.filter((c) => !c.continued && normalizeLetters(c.text));
  return filled.length === 1 && /^(توضیحات|ملاحظات|remarks)[\s(:]/i.test(normalizeLetters(filled[0].text) + ' ');
}

/**
 * Rows of a small grid written under a step without a date («زمان افزایش آب: مرحله اول … ساعت:»,
 * «زمان / دما: شروع، نیم ساعت اول …»): four or more short cells and no «=» target.
 */
function isGridRow(row: DocxTable['rows'][number]): boolean {
  const text = normalizeLetters(rowText(row));
  if (isDatedRow(text) || isStepHeader(text) || /شرح عملیات/.test(text) || isSignatureRow(text) || isStageTitle(text) || isChartStart(text)) return false;
  const filled = row.filter((c) => !c.continued && normalizeLetters(c.text));
  return (
    filled.length >= 4 &&
    filled.every((c) => {
      const t = normalizeLetters(c.text);
      return !t.includes('=') && t !== '-' && !/شماره\s*:$/.test(t) && t.length <= 30;
    })
  );
}

function readSteps(doc: DocxContent, issues: ImportIssue[]): ManufacturingStep[] {
  const steps: ManufacturingStep[] = [];
  let groupKey = '';
  let groupCounter = 0;
  const tables = doc.tables.filter((t) => t.rows.some((r) => isStepHeader(normalizeLetters(rowText(r)))));
  if (tables.length === 0) issues.push({ level: 'error', area: 'step', message: 'جدول روش ساخت (مراحل تولید) پیدا نشد.' });

  tables.forEach((table, tableIndex) => {
    const headerIndex = table.rows.findIndex((r) => isStepHeader(normalizeLetters(rowText(r))));
    const headerCells = headerCellsOf(table, headerIndex, STEP_COLUMNS);
    const pos = Object.fromEntries(Object.entries(headerCells).map(([k, c]) => [k, c.col])) as Record<string, number>;
    // A title row above the header names a section ("روش اول تخلیص ... (First Purification ...)",
    // or one cell across the table repeated on each Word page: «سنتز … (Synthesis …)»)
    const title = normalizeLetters(rowText(table.rows[0]));
    const section = headerIndex > 1 && (/روش/.test(title) || isFullWidthTitle(table, table.rows[0])) ? title : '';
    let pendingSection = section;
    // A Word table after the first began a new Word page; the printed form fills its pages instead
    // (no forceNewPage), but a chart is not shared across it
    let newPage = tableIndex > 0;

    for (let r = headerIndex + 1; r < table.rows.length; r++) {
      const row = table.rows[r];
      const text = normalizeLetters(rowText(row));
      if (isSignatureRow(text)) continue;
      if (isStageTitle(text)) {
        pendingSection = text;
        continue;
      }
      if (isRemarksRow(row)) {
        // «توضیحات Remarks:» across the table: a row to write notes in, without date, results or signature
        steps.push({
          id: newId('step'),
          equipmentName: '',
          equipmentGroupKey: `word-remarks-${++groupCounter}`,
          operationDescription: text,
          measurements: [{ id: newId('m'), resultPrompt: '-', finalAdjustment: '-' }],
          remarksRow: true,
        });
        groupKey = '';
        newPage = false;
        continue;
      }
      if (isFullWidthTitle(table, row)) {
        const after = table.rows.slice(r + 1).find((x) => normalizeLetters(rowText(x)));
        const afterText = after ? normalizeLetters(rowText(after)) : '';
        if (!after || isStepHeader(afterText) || /شرح عملیات/.test(afterText)) {
          // A section title over the header repeated below it («سنتز محصول نهایی (Final Product Synthesis)»)
          pendingSection = text;
          continue;
        }
        const gridFollows = !!after && !isDatedRow(afterText) && after.filter((c) => !c.continued && normalizeLetters(c.text)).length >= 3;
        if (!isChartStart(text) && gridFollows) {
          // A titled grid across the whole table, its row labels in the equipment column («کنترل دمای تقطیر حلال»)
          const { chart, next } = readChart(table, r, pos.equip, true);
          const step: ManufacturingStep = {
            id: newId('step'),
            equipmentName: '',
            equipmentGroupKey: `word-table-${++groupCounter}`,
            operationDescription: chart.title,
            measurements: [{ id: newId('m'), resultPrompt: '-', finalAdjustment: '-' }],
            chart,
          };
          groupKey = '';
          if (pendingSection) {
            Object.assign(step, sectionTitles(pendingSection));
            pendingSection = '';
          }
          newPage = false;
          steps.push(step);
          r = next - 1;
          continue;
        }
      }
      if (steps.length > 0 && isGridRow(row)) {
        // A grid written under the previous step, without a title
        let next = r + 1;
        while (next < table.rows.length && isGridRow(table.rows[next])) next++;
        const region = table.rows.slice(r, next);
        if (next - r < 2 && region[0].filter((c) => !c.continued && normalizeLetters(c.text)).length < 4) continue;
        const coversEquip = pos.equip !== undefined && region.some((x) => x.some((c) => !c.continued && c.col <= pos.equip && pos.equip < c.col + c.span));
        const first = region[0].filter((c) => !c.continued && normalizeLetters(c.text)).sort((a, b) => b.col - a.col);
        const label = first[0];
        const grid = chartGrid(table, r, next, pos.equip, { fullWidth: coversEquip, headRows: 1, labelCol: label.col });
        const chart: StepChart = {
          title: normalizeLetters(label.text),
          notesBefore: [],
          columns: first.slice(1).map((c) => normalizeLetters(c.text)),
          rows: Math.max(1, next - r - 1),
          notesAfter: [],
          grid,
        };
        const previous = steps[steps.length - 1];
        const step: ManufacturingStep = {
          id: newId('step'),
          equipmentName: coversEquip ? '' : previous.equipmentName,
          // Under the previous step's equipment cell, unless the grid covers the equipment column
          equipmentGroupKey: coversEquip ? `word-table-${++groupCounter}` : previous.equipmentGroupKey ?? (groupKey || `word-eq-${++groupCounter}`),
          operationDescription: chart.title,
          measurements: [{ id: newId('m'), resultPrompt: '-', finalAdjustment: '-' }],
          chart,
        };
        if (coversEquip) groupKey = '';
        steps.push(step);
        r = next - 1;
        continue;
      }
      if (isChartStart(text)) {
        const { chart, equipmentName, next } = readChart(table, r, pos.equip);
        // Two charts under one merged equipment cell in Word share it (FBC Control Chart II-I and II-II)
        const previous = steps[steps.length - 1];
        const shared = !equipmentName && previous?.chart && !pendingSection && !newPage;
        const step: ManufacturingStep = {
          id: newId('step'),
          equipmentName: shared ? previous.equipmentName : equipmentName,
          equipmentGroupKey: shared && previous.equipmentGroupKey ? previous.equipmentGroupKey : `word-chart-${++groupCounter}`,
          operationDescription: chart.title,
          measurements: [{ id: newId('m'), resultPrompt: '-', finalAdjustment: '-' }],
          chart,
        };
        groupKey = '';
        if (pendingSection) {
          Object.assign(step, sectionTitles(pendingSection));
          pendingSection = '';
        }
        newPage = false;
        steps.push(step);
        r = next - 1;
        continue;
      }
      if (isStepHeader(text) || /شرح عملیات/.test(text)) {
        // The header repeated where the table continues on the next Word page
        newPage = true;
        continue;
      }
      const at = (k: keyof typeof STEP_COLUMNS) => (pos[k] !== undefined ? cellAt(row, pos[k]) : undefined);
      const desc = at('desc');
      if (!desc) continue;
      const continues = desc.continued && steps.length > 0;
      const stepIndex = continues ? steps.length - 1 : steps.length;
      // Decimals Word stored swapped, put back as the form shows them, each one reported for checking
      const fixed: Array<[string, string]> = [];
      const shown = (s: string) => {
        const r = unswapWordDecimals(s);
        fixed.push(...r.changed);
        return r.text;
      };
      const rawLines = measurementLines(row, headerCells, desc);
      const lines = { result: rawLines.result.map(shown), final: rawLines.final.map(shown) };
      const description = shown(normalizeLetters(desc.text));
      if (fixed.length) {
        issues.push({
          level: 'warning',
          area: 'step',
          index: stepIndex,
          message: `مرحله ${stepIndex + 1}: عدد ${fixed.map(([from]) => `«${from}»`).join('، ')} در Word برعکس ذخیره شده بود و ${fixed.map(([, to]) => `«${to}»`).join('، ')} خوانده شد؛ با سند اصلی مقایسه کنید.`,
        });
      }
      const measurements = readMeasurements(lines.result, lines.final, stepIndex, issues);

      if (continues) {
        const previous = steps[steps.length - 1].measurements;
        for (const m of measurements) {
          // A result on the next Word row for a target written above it («m_{شکر} =» … «m_{شکر} = kg»)
          const target = !m.finalAdjustment.trim()
            ? previous.find((p) => !p.resultPrompt.trim() && labelOf(p.finalAdjustment) !== '' && labelOf(p.finalAdjustment) === labelOf(m.resultPrompt))
            : undefined;
          if (target) target.resultPrompt = m.resultPrompt;
          else previous.push(m);
        }
        continue;
      }
      if (!desc.text && measurements.length === 0) continue;

      const equip = at('equip');
      if (!equip?.continued || !groupKey) groupKey = `word-eq-${++groupCounter}`;
      const step: ManufacturingStep = {
        id: newId('step'),
        equipmentName: equip?.continued ? steps[steps.length - 1]?.equipmentName ?? '' : normalizeLetters(equip?.text ?? ''),
        equipmentGroupKey: groupKey,
        operationDescription: description,
        measurements: measurements.length ? measurements : [{ id: newId('m'), resultPrompt: '-', finalAdjustment: '-' }],
      };
      if (pendingSection) {
        Object.assign(step, sectionTitles(pendingSection));
        pendingSection = '';
      }
      newPage = false;
      steps.push(step);
    }
  });

  // A recorded value needs its target on the same row
  steps.forEach((step, index) => {
    step.measurements.forEach((m) => {
      const prompt = m.resultPrompt.trim();
      if (prompt && prompt !== '-' && !m.finalAdjustment.trim()) {
        issues.push({
          level: 'error',
          area: 'step',
          index,
          message: `مرحله ${index + 1}: برای «${prompt}» در Word تنظیم نهایی نوشته نشده است؛ مقدار هدف را وارد کنید یا «-» بگذارید.`,
        });
      }
    });
  });
  return steps;
}

/** Symbol before "=" (case kept: T is temperature, t is time), without spaces */
const labelOf = (s: string) => (s.includes('=') ? s.slice(0, s.indexOf('=')).replace(/\s+/g, '') : '');

/**
 * Measurement rows of one table row. Several parameters of one operation are written as separate
 * lines in the Results and Final Adjustment cells; line i of one column pairs with line i of the
 * other, giving one printed row per parameter as in the Word form.
 */
function readMeasurements(resultLines: string[], finalLines: string[], stepIndex: number, issues: ImportIssue[]): MeasurementSubRow[] {
  const results = resultLines.map(normalizeLetters).filter(Boolean);
  let finals = finalLines.map(normalizeLetters).filter(Boolean);
  // One recorded value with a target that wrapped onto several lines (not several labelled targets)
  if (results.length <= 1 && finals.length > 1 && !finals.every((f) => f.includes('='))) finals = [finals.join(' ')];
  // Several targets written on one line («rpm= 20 To 100 t=5-10 h»): split where the next recorded label starts
  if (finals.length < results.length) {
    const labels = [...new Set(results.map(labelOf).filter(Boolean))].map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (labels.length) {
      const next = new RegExp(`\\s+(?=(?:${labels.join('|')})\\s*=)`);
      finals = finals.flatMap((f) => f.split(next).map((x) => x.trim()).filter(Boolean));
    }
  }
  if (results.length === 0 && finals.length === 0) return [];
  if (results.length > 1 && finals.length > 1 && results.length !== finals.length) {
    issues.push({
      level: 'warning',
      area: 'step',
      index: stepIndex,
      message: `مرحله ${stepIndex + 1}: تعداد سطرهای «ثبت نتایج» (${results.length}) و «تنظیم نهایی» (${finals.length}) در Word برابر نیست؛ جفت شدن پارامترها را بررسی کنید.`,
    });
  }
  // Pair by label first (a single "pH= 11" belongs to "pH=", not to the "v=" above it), then by order
  const pairs: [string, string][] = results.map((r) => [r, '']);
  const unpaired: string[] = [];
  const taken = new Set<number>();
  for (const f of finals) {
    const i = results.findIndex((r, k) => !taken.has(k) && labelOf(r) !== '' && labelOf(r) === labelOf(f));
    if (i >= 0) {
      taken.add(i);
      pairs[i][1] = f;
    } else unpaired.push(f);
  }
  for (const f of unpaired) {
    const i = results.findIndex((_r, k) => !taken.has(k));
    if (i >= 0) {
      taken.add(i);
      pairs[i][1] = f;
    } else pairs.push(['', f]);
  }

  const rows: MeasurementSubRow[] = [];
  for (const pair of pairs) {
    let [resultPrompt, finalAdjustment] = pair;
    for (const field of ['result', 'final'] as const) {
      const value = field === 'result' ? resultPrompt : finalAdjustment;
      const fixed = repairLabel(value);
      if (!fixed) continue;
      issues.push({
        level: 'info',
        area: 'step',
        index: stepIndex,
        message: `مرحله ${stepIndex + 1}: «${value}» به «${fixed}» اصلاح شد (جهت متن در Word به‌هم ریخته بود).`,
      });
      if (field === 'result') resultPrompt = fixed;
      else finalAdjustment = fixed;
    }
    rows.push({ id: newId('m'), resultPrompt, finalAdjustment });
  }
  return rows;
}

/**
 * The standard form a table of the Word record belongs to, by what it says: its title or its
 * column titles. Tables of the request and contents page, and short sign-off tables, are under no form.
 */
const STANDARD_TITLES: Array<[RegExp, FormId | null]> = [
  [/چک ?لیست مدارک|درخواست بچ|نام بچ رکورد|شماره بچ \/ سری ساخت/, null],
  [/مواد بسته ?بندی مصرفی|بچ های مخلوطی/, 'MIXED_LOTS'],
  [/بچ ?شیت|Batch Sheet|کد کالا/, 'BOM'],
  [/توزین اولیه|Primary Weighing/, 'PRIMARY_WEIGHING'],
  [/پاکسازی خطوط|توزین ثانویه|Secondary Weighing/, 'LINE_CLEARANCE'],
  [/تنظیم نهایی|Control Chart|کنترل خشک ?کن/, 'STEPS'],
  [/فرم انحراف|توقف تولید|Deviation/, 'DEVIATION'],
  [/کنترل بسته ?بندی|Packaging Control/, 'PACKAGING_CONTROL'],
  [/حین فرآیند|In Process/i, 'IPQC'],
  [/لیبل|Lable|Label/i, 'LABEL'],
  [/راندمان|وضعیت نهایی|Efficiency/i, 'EFFICIENCY'],
  [/Batch Reconciliation مراحل/i, 'STAGE_RECONCILIATION'],
  [/تطبیق بچ|Batch reconcil/i, 'RECONCILIATION'],
  [/توزین و بسته ?بندی|Weighing & Packaging/i, 'WEIGHING_PACKAGING'],
  [/آزادسازی|Product Release/i, 'RELEASE'],
];

/** The title of a table that opens with one: a cell across the table, or a row reading «عنوان: …» */
function tableTitle(table: DocxTable): string | null {
  const first = table.rows[0];
  if (!first) return null;
  const text = normalizeLetters(rowText(first)).trim();
  if (/^عنوان\s*:/.test(text)) return text.replace(/^عنوان\s*:\s*/, '');
  return isFullWidthTitle(table, first) ? text : null;
}

/**
 * A Word table as an extra form, laid out as in Word: the title row and the column titles bold
 * (the header printed on each page), a heading across the table («راکتور (کرود)») and the sign-off
 * row bold; a right-to-left table (w:bidiVisual) turned to the grid's left-to-right columns.
 */
export function extraFormOfTable(table: DocxTable, title: string, after: ExtraForm['after']): ExtraForm {
  const second = (table.rows[1] ?? []).filter((c) => !c.continued);
  const headerRows = table.rows.length > 1 && second.length >= 2 ? 2 : 1;
  const grid = chartGrid(table, 0, table.rows.length, undefined, { fullWidth: true, headRows: headerRows });
  const cols = grid.widths.length;
  grid.rows.forEach((row) =>
    row.forEach((cell) => {
      if (cell.span === cols && row.length === 1) cell.head = true;
      if (/امضا/.test(cell.text)) cell.head = true;
      if (table.rtl) cell.col = cols - cell.col - cell.span;
    })
  );
  if (table.rtl) grid.widths.reverse();
  return { id: newId('xf'), titleFa: title, after, headerRows, grid };
}

/** Tables of a Word file that could become an extra form: every table of two rows or more, with its title or its first words */
export function extraFormCandidates(doc: DocxContent): Array<{ table: DocxTable; title: string; rows: number }> {
  return doc.tables
    .filter((t) => t.rows.length >= 2)
    .map((t) => ({ table: t, title: tableTitle(t) ?? normalizeLetters(rowText(t.rows[0])).slice(0, 80), rows: t.rows.length }));
}

/**
 * Tables of the Word record outside the standard forms (e.g. «چک لیست شستشوی راکتورهای خط تولید»),
 * kept as extra forms (فرم ضمیمه): a titled table of three rows or more that no form reader takes and
 * whose title and column titles name no standard form. It is placed after the standard form of the
 * table before it (the end when none), its layout as in Word, right-to-left tables turned to the
 * grid's left-to-right columns. Each one is reported for review.
 */
function readExtraForms(doc: DocxContent, issues: ImportIssue[]): ExtraForm[] {
  const forms: ExtraForm[] = [];
  let lastForm: FormId | null = null;
  doc.tables.forEach((table, index) => {
    const text = normalizeLetters(table.rows.slice(0, 3).map(rowText).join(' '));
    const known = STANDARD_TITLES.find(([re]) => re.test(text));
    if (known) {
      if (known[1]) lastForm = known[1];
      return;
    }
    const title = tableTitle(table);
    if (!title || table.rows.length < 3) return;
    const form = extraFormOfTable(table, title, lastForm ?? 'END');
    forms.push(form);
    issues.push({
      level: 'warning',
      area: 'extra',
      index: forms.length - 1,
      message: `صفحهٔ «${title}» (جدول ${index + 1} فایل) در قالب‌های استاندارد نبود؛ به‌عنوان فرم ضمیمه ${
        form.after === 'END' ? 'در آخر بچ‌رکورد' : `بعد از «${FORM_DEFINITIONS.find((f) => f.id === form.after)?.titleFa}»`
      } وارد شد. جایگاه و جدول آن را بررسی کنید.`,
    });
  });
  return forms;
}

export function parseBprWord(doc: DocxContent): WordImportResult {
  const issues: ImportIssue[] = [];
  const product = readProduct(doc, issues);
  const bomItems = readBom(doc, issues);
  if (product.pelletRole && bomItems.length === 0) {
    // Pellet records print a blank batch sheet, filled by hand
    const i = issues.findIndex((x) => x.area === 'bom' && x.level === 'error');
    if (i >= 0) issues.splice(i, 1, { level: 'info', area: 'bom', message: 'بچ شیت این بچ‌رکورد پلت خالی است و در چاپ با ردیف‌های خالی برای تکمیل دستی می‌آید.' });
  }
  const steps = readSteps(doc, issues);
  const packagingMaterials = readPackagingMaterials(doc);
  const extraForms = readExtraForms(doc, issues);
  const { fixedPages, ipqcTests } = readFixedPages(doc, issues);
  return {
    product,
    bomItems,
    steps,
    ...(packagingMaterials ? { packagingMaterials } : {}),
    ...(ipqcTests ? { ipqcTests } : {}),
    extraForms,
    ...(fixedPages ? { fixedPages } : {}),
    issues,
  };
}
