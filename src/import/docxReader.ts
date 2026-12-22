/**
 * Minimal reader for Word (.docx) files: body paragraphs and top-level tables, with the cell
 * grid kept as Word stores it (horizontal spans and vertical-merge continuation cells), which
 * the batch record tables rely on. Works in the browser and in Node (tests).
 */
import { DOMParser } from '@xmldom/xmldom';
import bidiFactory from 'bidi-js';
import { unzipSync, strFromU8 } from 'fflate';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export interface DocxCell {
  /** First grid column the cell covers */
  col: number;
  span: number;
  text: string;
  /** Non-empty lines of the cell: its paragraphs, split at line breaks */
  lines: string[];
  /** Continuation of a vertically merged cell: Word stores it empty */
  continued: boolean;
}

export interface DocxTable {
  rows: DocxCell[][];
  /** Widths of the Word grid columns (twips), from w:tblGrid; empty when the file has none */
  gridWidths?: number[];
  /** Right-to-left table (w:bidiVisual): its first column is the rightmost on the page */
  rtl?: boolean;
}

export interface DocxContent {
  /** Text of every body paragraph outside tables, in order (text boxes included) */
  paragraphs: string[];
  tables: DocxTable[];
}

/** Collapses whitespace; Word splits text into many runs and uses non-breaking spaces */
export const squash = (s: string) =>
  s
    .replace(/[\u200e\u200f]/g, '')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();

// xmldom's node types are not the DOM's; the reader only needs this much of them
type XNode = { nodeType: number; localName?: string; namespaceURI?: string; childNodes: ArrayLike<XNode>; getAttributeNS?: (ns: string, name: string) => string | null; textContent?: string | null };

const isW = (n: XNode, name: string) => n.nodeType === 1 && n.localName === name && n.namespaceURI === W;
const children = (n: XNode) => Array.from(n.childNodes) as XNode[];
const child = (n: XNode, name: string) => children(n).find((c) => isW(c, name));
const attr = (n: XNode | undefined, name: string) => n?.getAttributeNS?.(W, name) ?? null;

type VertAlign = '' | 'sub' | 'sup';
/** One character of a paragraph with the run properties that matter for display */
interface Glyph {
  ch: string;
  va: VertAlign;
  /** In a run marked right-to-left (w:rtl) */
  rtl: boolean;
}

/** Characters of the Symbol font (Insert > Symbol in Word) that are not plain ASCII */
const SYMBOL_FONT: Record<number, string> = {
  0x22: '∀', 0x24: '∃', 0x27: '∍', 0x2a: '∗', 0x2d: '−', 0x40: '≅',
  0x41: 'Α', 0x42: 'Β', 0x44: 'Δ', 0x46: 'Φ', 0x47: 'Γ', 0x4c: 'Λ', 0x50: 'Π', 0x51: 'Θ', 0x53: 'Σ', 0x57: 'Ω',
  0x61: 'α', 0x62: 'β', 0x63: 'χ', 0x64: 'δ', 0x65: 'ε', 0x66: 'φ', 0x67: 'γ', 0x68: 'η', 0x69: 'ι', 0x6b: 'κ',
  0x6c: 'λ', 0x6d: 'μ', 0x6e: 'ν', 0x70: 'π', 0x71: 'θ', 0x72: 'ρ', 0x73: 'σ', 0x74: 'τ', 0x75: 'υ', 0x77: 'ω',
  0x78: 'ξ', 0x79: 'ψ', 0x7a: 'ζ', 0x7e: '∼',
  0xa2: '′', 0xa3: '≤', 0xa5: '∞', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓',
  0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥', 0xb4: '×', 0xb5: '∝', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡',
  0xbb: '≈', 0xbc: '…', 0xd7: '·', 0xd6: '√', 0xe5: '∑',
};

/** A Symbol-font character (w:sym, or a private-use code point in a Symbol run); '' when unknown */
export function symbolChar(code: number): string {
  const low = code >= 0xf000 ? code - 0xf000 : code;
  if (SYMBOL_FONT[low]) return SYMBOL_FONT[low];
  // Digits and punctuation of the Symbol font are the ASCII ones
  if (low >= 0x20 && low < 0x7f && !/[A-Za-z]/.test(String.fromCharCode(low))) return String.fromCharCode(low);
  return '';
}

/**
 * Box characters of the Wingdings fonts (Insert > Symbol in Word: a form's checkboxes); any box,
 * empty or ticked, is a box to tick on a printed form: «□». Other Wingdings characters are left out.
 */
const WINGDINGS_BOX: Record<string, number[]> = {
  wingdings: [0x6f, 0x70, 0x71, 0x72, 0xa8, 0xfd, 0xfe],
  'wingdings 2': [0x2a, 0xa3, 0x52, 0x54, 0x51, 0x53],
};
export function wingdingsChar(font: string, code: number): string {
  const low = code >= 0xf000 ? code - 0xf000 : code;
  return WINGDINGS_BOX[font.trim().toLowerCase()]?.includes(low) ? '□' : '';
}

const isOn = (n: XNode | undefined) => !!n && !['0', 'false', 'off'].includes(attr(n, 'val') ?? '');

/** Characters of a paragraph in stored (logical) order; text boxes inside it are included */
function paragraphGlyphs(p: XNode): Glyph[] {
  const out: Glyph[] = [];
  const walk = (n: XNode, run: { va: VertAlign; rtl: boolean; symbolFont: boolean; wingdings?: string }) => {
    for (const c of children(n)) {
      if (isW(c, 't')) {
        for (const ch of c.textContent ?? '') {
          const code = ch.codePointAt(0)!;
          // Symbol-font text stored as private-use code points (U+F020–U+F0FF)
          const symbolic = code >= 0xf020 && code <= 0xf0ff;
          const mapped = run.wingdings ? wingdingsChar(run.wingdings, code) : run.symbolFont && symbolic ? symbolChar(code) : ch;
          if (mapped) out.push({ ch: mapped, va: run.va, rtl: run.rtl });
        }
      } else if (isW(c, 'sym')) {
        const font = attr(c, 'font') ?? '';
        const code = parseInt(attr(c, 'char') ?? '', 16);
        const ch = /symbol/i.test(font) ? symbolChar(code) : /wingdings/i.test(font) ? wingdingsChar(font, code) : '';
        if (ch) out.push({ ch, va: run.va, rtl: run.rtl });
      } else if (isW(c, 'br') || isW(c, 'cr')) out.push({ ch: '\n', va: '', rtl: false });
      else if (isW(c, 'tab')) out.push({ ch: ' ', va: run.va, rtl: run.rtl });
      else if (isW(c, 'tbl')) continue; // a nested table is read on its own
      else if (isW(c, 'r')) {
        const rPr = child(c, 'rPr');
        const va = attr(rPr && child(rPr, 'vertAlign'), 'val');
        const fonts = rPr && child(rPr, 'rFonts');
        walk(c, {
          va: va === 'subscript' ? 'sub' : va === 'superscript' ? 'sup' : '',
          rtl: isOn(rPr && child(rPr, 'rtl')),
          symbolFont: /symbol/i.test(`${attr(fonts, 'ascii') ?? ''} ${attr(fonts, 'hAnsi') ?? ''}`),
          wingdings: /wingdings/i.test(attr(fonts, 'ascii') ?? '') ? attr(fonts, 'ascii')! : /wingdings/i.test(attr(fonts, 'hAnsi') ?? '') ? attr(fonts, 'hAnsi')! : undefined,
        });
      } else if (c.nodeType === 1 && !isW(c, 'rPr') && !isW(c, 'pPr')) walk(c, run);
    }
  };
  walk(p, { va: '', rtl: false, symbolFont: false });
  return out;
}

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
let bidi: Bidi | null = null;

/** Comparison signs and their mirror images */
const MIRRORED_OPERATOR: Record<string, string> = { '<': '>', '>': '<', '≤': '≥', '≥': '≤', '«': '»', '»': '«' };

/**
 * Comparison signs as Word shows them. Word lays out a line with the Unicode bidi algorithm: in
 * a right-to-left paragraph, and in runs marked right-to-left (typed with the Persian keyboard),
 * a sign that ends up right-to-left is drawn mirrored — «T> 5 °C» may be stored for what reads
 * «T< 5 °C». Such signs are replaced by the one Word draws; the order of the line is kept, so
 * labels and units stay where they are. Lines with Persian letters are left as stored (they are
 * displayed right-to-left here too, and bracket flips there are repaired by the importer).
 */
function displayedOperators(glyphs: Glyph[], paragraphRtl: boolean): Glyph[] {
  if (!glyphs.some((g) => MIRRORED_OPERATOR[g.ch])) return glyphs;
  if (glyphs.some((g) => ARABIC_LETTER.test(g.ch))) return glyphs;
  if (!paragraphRtl && !glyphs.some((g) => g.rtl)) return glyphs;
  bidi ??= bidiFactory();
  // Runs marked right-to-left become right-to-left embeddings (RLE … PDF)
  let text = '';
  const index: number[] = [];
  let inRtl = false;
  glyphs.forEach((g, i) => {
    if (g.rtl !== inRtl) {
      text += inRtl ? '\u202C' : '\u202B';
      inRtl = g.rtl;
    }
    index[i] = text.length;
    text += g.ch;
  });
  if (inRtl) text += '\u202C';
  const { levels } = bidi.getEmbeddingLevels(text, paragraphRtl ? 'rtl' : 'ltr');
  return glyphs.map((g, i) => (MIRRORED_OPERATOR[g.ch] && levels[index[i]] & 1 ? { ...g, ch: MIRRORED_OPERATOR[g.ch] } : g));
}

/**
 * Text of glyphs with subscripts as `_{…}` and superscripts as `^{…}` (rendered by
 * utils/richText); a raised o or 0 before C or F is the degree sign.
 */
function markup(glyphs: Glyph[]): string {
  let out = '';
  for (let i = 0; i < glyphs.length; ) {
    const va = glyphs[i].va;
    let j = i;
    while (j < glyphs.length && glyphs[j].va === va) j++;
    const text = glyphs.slice(i, j).map((g) => g.ch).join('');
    const next = glyphs.slice(j).map((g) => g.ch).join('').trimStart();
    if (va === 'sup' && /^[oO0°º˚]$/.test(text.trim()) && /^[CF]/.test(next)) out += '°';
    else if (va && text.trim()) {
      // Spaces or an "=" formatted along with the subscript stay on the line
      const [, lead, body, rest] = /^(\s*)(.*?)([\s=]*)$/s.exec(text)!;
      out += body ? `${lead}${va === 'sub' ? '_' : '^'}{${body}}${rest}` : text;
    }
    else out += text;
    i = j;
  }
  return out;
}

/** Whether a paragraph is right-to-left: its own w:bidi, else its style's (or the default style's) */
function paragraphRtl(p: XNode, styles: ParagraphStyles): boolean {
  const pPr = child(p, 'pPr');
  const own = pPr && child(pPr, 'bidi');
  if (own) return isOn(own);
  const styleId = attr(pPr && child(pPr, 'pStyle'), 'val');
  return styles.rtl(styleId);
}

/** Text of a paragraph (line breaks as spaces) with sub/superscript markup */
function paragraphText(p: XNode): string {
  return markup(paragraphGlyphs(p).map((g) => (g.ch === '\n' ? { ...g, ch: ' ' } : g)));
}

/** All paragraphs below a node, not entering nested tables */
function paragraphsOf(n: XNode, out: string[] = []): string[] {
  for (const c of children(n)) {
    if (isW(c, 'p')) {
      out.push(squash(paragraphText(c)));
      // Text boxes (cover page) live inside the paragraph's drawing
      for (const box of findAll(c, 'txbxContent')) paragraphsOf(box, out);
    } else if (isW(c, 'tbl')) continue;
    else if (c.nodeType === 1) paragraphsOf(c, out);
  }
  return out;
}

/** Lines of a table cell, comparison signs as Word displays them: each paragraph, split at line breaks */
function cellLines(tc: XNode, styles: ParagraphStyles): string[] {
  const out: string[] = [];
  for (const p of findAll(tc, 'p')) {
    const rtl = paragraphRtl(p, styles);
    let line: Glyph[] = [];
    const flush = () => {
      const text = squash(markup(displayedOperators(line, rtl)));
      if (text) out.push(text);
      line = [];
    };
    for (const g of paragraphGlyphs(p)) {
      if (g.ch === '\n') flush();
      else line.push(g);
    }
    flush();
  }
  return out;
}

/** Paragraph styles of the document: which are right-to-left (following basedOn) */
interface ParagraphStyles {
  rtl(styleId: string | null): boolean;
}

function readStyles(xml: Uint8Array | undefined): ParagraphStyles {
  const byId = new Map<string, { bidi?: boolean; basedOn?: string }>();
  let defaultId: string | null = null;
  if (xml) {
    const doc = new DOMParser().parseFromString(strFromU8(xml), 'text/xml') as unknown as { documentElement: XNode };
    for (const st of children(doc.documentElement).filter((c) => isW(c, 'style'))) {
      if (attr(st, 'type') !== 'paragraph') continue;
      const id = attr(st, 'styleId') ?? '';
      const pPr = child(st, 'pPr');
      const bidiEl = pPr && child(pPr, 'bidi');
      byId.set(id, { bidi: bidiEl ? isOn(bidiEl) : undefined, basedOn: attr(child(st, 'basedOn'), 'val') ?? undefined });
      if (['1', 'true'].includes(attr(st, 'default') ?? '')) defaultId = id;
    }
  }
  const rtl = (id: string | null, depth = 0): boolean => {
    const st = id ? byId.get(id) : undefined;
    if (!st || depth > 20) return id !== defaultId && defaultId ? rtl(defaultId, depth + 1) : false;
    if (st.bidi !== undefined) return st.bidi;
    return st.basedOn ? rtl(st.basedOn, depth + 1) : false;
  };
  return { rtl: (id) => rtl(id ?? defaultId) };
}

function findAll(n: XNode, name: string, out: XNode[] = []): XNode[] {
  for (const c of children(n)) {
    if (isW(c, name)) out.push(c);
    else if (c.nodeType === 1) findAll(c, name, out);
  }
  return out;
}

type Bidi = ReturnType<typeof bidiFactory>;

function readTable(tbl: XNode, styles: ParagraphStyles): DocxTable {
  const rows: DocxCell[][] = [];
  for (const tr of children(tbl).filter((c) => isW(c, 'tr'))) {
    let col = Number(attr(child(child(tr, 'trPr') ?? tr, 'gridBefore'), 'val') ?? 0) || 0;
    const cells: DocxCell[] = [];
    // Cells can sit directly in the row or inside content controls (w:sdt/w:sdtContent)
    const tcs = children(tr).flatMap((c) => (isW(c, 'tc') ? [c] : isW(c, 'sdt') ? findAll(c, 'tc') : []));
    for (const tc of tcs) {
      const tcPr = child(tc, 'tcPr');
      const span = Number(attr(child(tcPr ?? tc, 'gridSpan'), 'val') ?? 1) || 1;
      const vMerge = tcPr ? child(tcPr, 'vMerge') : undefined;
      const continued = !!vMerge && (attr(vMerge, 'val') ?? 'continue') === 'continue';
      const text = squash(paragraphsOf(tc).join(' '));
      cells.push({ col, span, text, lines: cellLines(tc, styles), continued });
      col += span;
    }
    rows.push(cells);
  }
  const grid = child(tbl, 'tblGrid');
  const gridWidths = grid ? children(grid).filter((c) => isW(c, 'gridCol')).map((c) => Number(attr(c, 'w')) || 0) : [];
  const tblPr = child(tbl, 'tblPr');
  const bidi = tblPr ? child(tblPr, 'bidiVisual') : undefined;
  const rtl = !!bidi && !['0', 'false', 'off'].includes(attr(bidi, 'val') ?? '');
  return { rows, gridWidths, ...(rtl ? { rtl: true } : {}) };
}

/** Top-level tables of the body, in document order (tables nested in cells are skipped) */
function tablesOf(n: XNode, styles: ParagraphStyles, out: DocxTable[] = []): DocxTable[] {
  for (const c of children(n)) {
    if (isW(c, 'tbl')) out.push(readTable(c, styles));
    else if (c.nodeType === 1 && !isW(c, 'p')) tablesOf(c, styles, out);
  }
  return out;
}

export function readDocx(data: Uint8Array): DocxContent {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, { filter: (f) => f.name === 'word/document.xml' || f.name === 'word/styles.xml' });
  } catch {
    throw new Error('فایل Word (docx) معتبر نیست. اگر فرمت قدیمی .doc است، در Word با Save As به .docx تبدیل کنید.');
  }
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('محتوای سند Word پیدا نشد.');
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'text/xml') as unknown as { documentElement: XNode };
  const body = child(doc.documentElement, 'body');
  if (!body) throw new Error('محتوای سند Word پیدا نشد.');
  return { paragraphs: paragraphsOf(body).filter(Boolean), tables: tablesOf(body, readStyles(files['word/styles.xml'])) };
}

/** Cell covering a grid column */
export const cellAt = (row: DocxCell[], col: number) => row.find((c) => c.col <= col && col < c.col + c.span);
export const rowText = (row: DocxCell[]) => row.map((c) => c.text).join(' ');
