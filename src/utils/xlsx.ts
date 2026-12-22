/**
 * A small .xlsx writer for the reports: right-to-left sheets with a title, styled header,
 * frozen header row and filter, column widths, borders, light zebra rows and status colours.
 * The parts are SpreadsheetML zipped with fflate; strings are written inline.
 */
import { strToU8, zipSync } from 'fflate';

/** Cell looks: plain text, a number, wrapped long text, a bold label, or a status colour */
export type XlsxStyle = 'text' | 'number' | 'wrap' | 'label' | 'ok' | 'warn' | 'muted';
export type XlsxValue = string | number | null | undefined;
export type XlsxCell = XlsxValue | { v: XlsxValue; s: XlsxStyle };

export interface XlsxColumn {
  header: string;
  /** Width in characters */
  width: number;
  /** Default look of the column's cells */
  style?: XlsxStyle;
}

export interface XlsxTable {
  /** Heading above the table (summary sheets with several tables) */
  heading?: string;
  columns: XlsxColumn[];
  rows: XlsxCell[][];
}

export interface XlsxSheet {
  name: string;
  title: string;
  subtitle?: string;
  tables: XlsxTable[];
}

export interface XlsxWorkbook {
  title: string;
  sheets: XlsxSheet[];
}

// Style indices into cellXfs below; zebra variants follow their base style
const XF = {
  title: 1,
  subtitle: 2,
  header: 3,
  text: 4,
  number: 6,
  wrap: 8,
  ok: 10,
  warn: 11,
  muted: 12,
  heading: 13,
  label: 14,
} as const;
const ZEBRA: Partial<Record<XlsxStyle, number>> = { text: 5, number: 7, wrap: 9, label: 15 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.###"/></numFmts>
<fonts count="9">
<font><sz val="10"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="14"/><color rgb="FF1E3A8A"/><name val="Tahoma"/><family val="2"/></font>
<font><sz val="10"/><color rgb="FF64748B"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Tahoma"/><family val="2"/></font>
<font><sz val="10"/><color rgb="FF17663A"/><name val="Tahoma"/><family val="2"/></font>
<font><sz val="10"/><color rgb="FF92400E"/><name val="Tahoma"/><family val="2"/></font>
<font><sz val="10"/><color rgb="FF475569"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FF1E3A8A"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="10"/><name val="Tahoma"/><family val="2"/></font>
</fonts>
<fills count="7">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF4F6FA"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE3F4EA"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFDF1DF"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF0F3"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD5DCE6"/></left><right style="thin"><color rgb="FFD5DCE6"/></right><top style="thin"><color rgb="FFD5DCE6"/></top><bottom style="thin"><color rgb="FFD5DCE6"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="8" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
<xf numFmtId="0" fontId="8" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const escapeXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Characters XML 1.0 does not allow
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Column letter of a zero-based index (0 → A, 26 → AA) */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Excel sheet names: at most 31 characters, none of []:*?/\ */
const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Sheet';
const quoted = (name: string) => `'${sheetName(name).replace(/'/g, "''")}'`;

function valueXml(ref: string, v: XlsxValue, xf: number): string {
  if (v === null || v === undefined || v === '') return `<c r="${ref}" s="${xf}"/>`;
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${xf}"><v>${v}</v></c>`;
  return `<c r="${ref}" s="${xf}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(v))}</t></is></c>`;
}

function cellXml(ref: string, cell: XlsxCell, base: XlsxStyle, zebra: boolean): string {
  const { v, s } = cell !== null && typeof cell === 'object' ? cell : { v: cell, s: undefined };
  const style = s ?? base;
  return valueXml(ref, v, zebra && ZEBRA[style] !== undefined ? ZEBRA[style]! : XF[style]);
}

interface SheetLayout {
  xml: string;
  /** Header row of a single-table sheet, for the frozen pane, filter and printed titles */
  headerRow?: number;
  lastRow: number;
  lastCol: string;
}

function sheetXml(sheet: XlsxSheet, selected: boolean): SheetLayout {
  const width = Math.max(...sheet.tables.map((t) => t.columns.length));
  const lastCol = columnLetter(width - 1);
  const colWidths = Array.from({ length: width }, (_, i) => Math.max(...sheet.tables.map((t) => t.columns[i]?.width ?? 0), 8));
  const rows: string[] = [];
  const merges: string[] = [];
  let r = 0;
  const addRow = (cells: string, height?: number) => {
    rows.push(`<row r="${r}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells}</row>`);
  };

  r++;
  addRow(valueXml(`A${r}`, sheet.title, XF.title), 28);
  merges.push(`A${r}:${lastCol}${r}`);
  if (sheet.subtitle) {
    r++;
    addRow(valueXml(`A${r}`, sheet.subtitle, XF.subtitle), 20);
    merges.push(`A${r}:${lastCol}${r}`);
  }

  let headerRow: number | undefined;
  let lastRow = r;
  sheet.tables.forEach((table, t) => {
    r++; // blank line above each table
    if (table.heading) {
      r++;
      addRow(valueXml(`A${r}`, table.heading, XF.heading), 22);
    }
    r++;
    if (t === 0) headerRow = r;
    addRow(table.columns.map((c, i) => valueXml(`${columnLetter(i)}${r}`, c.header, XF.header)).join(''), 32);
    table.rows.forEach((row, ri) => {
      r++;
      addRow(
        table.columns.map((c, i) => cellXml(`${columnLetter(i)}${r}`, row[i], c.style ?? 'text', ri % 2 === 1)).join(''),
        table.columns.some((c) => c.style === 'wrap') ? undefined : 20
      );
    });
    lastRow = r;
  });

  const single = sheet.tables.length === 1;
  const tableWidth = columnLetter(sheet.tables[0].columns.length - 1);
  const pane =
    single && headerRow
      ? `<pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headerRow + 1}" sqref="A${headerRow + 1}"/>`
      : '';
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${lastCol}${lastRow}"/>
<sheetViews><sheetView rightToLeft="1" showGridLines="0"${selected ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
${single && headerRow && sheet.tables[0].rows.length > 0 ? `<autoFilter ref="A${headerRow}:${tableWidth}${lastRow}"/>` : ''}
<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
<printOptions horizontalCentered="1"/>
<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter>${escapeXml(`&C${sheet.title} ،  &P / &N`)}</oddFooter></headerFooter>
</worksheet>`;
  return { xml, headerRow: single ? headerRow : undefined, lastRow, lastCol: tableWidth };
}

/** The .xlsx file of a workbook */
export function buildXlsx(book: XlsxWorkbook, now = new Date()): Uint8Array {
  const layouts = book.sheets.map((s, i) => sheetXml(s, i === 0));
  const names = book.sheets.map((s) => sheetName(s.name));
  const definedNames = layouts.flatMap((l, i) =>
    l.headerRow
      ? [
          `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escapeXml(quoted(names[i]))}!$A$${l.headerRow}:$${l.lastCol}$${l.lastRow}</definedName>`,
          `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${escapeXml(quoted(names[i]))}!$${l.headerRow}:$${l.headerRow}</definedName>`,
        ]
      : []
  );
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${escapeXml(book.title)}</dc:title><dc:creator>TEMAD BPR</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${now.toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created>
</cp:coreProperties>`),
    'docProps/app.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>TEMAD BPR</Application></Properties>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView/></bookViews>
<sheets>${names.map((n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
${definedNames.length ? `<definedNames>${definedNames.join('')}</definedNames>` : ''}
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    'xl/styles.xml': strToU8(STYLES),
  };
  layouts.forEach((l, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(l.xml);
  });
  return zipSync(files, { level: 6 });
}

/** Saves a workbook as a download */
export function downloadXlsx(fileName: string, book: XlsxWorkbook): void {
  const data = buildXlsx(book);
  const blob = new Blob([data as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
