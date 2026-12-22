import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readDocx } from './docxReader';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
/** A run: text, or a Symbol-font character code */
type Run = { t?: string; sym?: string; sub?: boolean; sup?: boolean; rtl?: boolean; symbolFont?: boolean };
const run = (r: Run) => {
  const pr = `${r.sub ? '<w:vertAlign w:val="subscript"/>' : ''}${r.sup ? '<w:vertAlign w:val="superscript"/>' : ''}${r.rtl ? '<w:rtl/>' : ''}${
    r.symbolFont ? '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/>' : ''
  }`;
  const body = r.sym ? `<w:sym w:font="Symbol" w:char="${r.sym}"/>` : `<w:t xml:space="preserve">${r.t}</w:t>`;
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${body}</w:r>`;
};
const para = (runs: Run[], bidi?: boolean) => `<w:p>${bidi === undefined ? '' : `<w:pPr><w:bidi w:val="${bidi ? 1 : 0}"/></w:pPr>`}${runs.map(run).join('')}</w:p>`;
/** One table cell per paragraph list, so each comes back as cell lines */
const docx = (cells: string[], normalRtl = true) =>
  zipSync({
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document ${W}><w:body><w:tbl><w:tr>${cells.map((c) => `<w:tc>${c}</w:tc>`).join('')}</w:tr></w:tbl></w:body></w:document>`
    ),
    'word/styles.xml': strToU8(
      `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:pPr>${normalRtl ? '<w:bidi/>' : ''}</w:pPr></w:style></w:styles>`
    ),
  });
const lines = (cells: string[], normalRtl = true) => readDocx(docx(cells, normalRtl)).tables[0].rows[0].map((c) => c.lines);

describe('Word cell text', () => {
  it('reads degree, plus-minus and Greek letters inserted from the Symbol font', () => {
    expect(
      lines([
        para([{ t: 'T= 25' }, { sym: 'F0B1' }, { t: '2 ' }, { sym: 'F0B0' }, { t: 'C' }]),
        para([{ t: 'T= ' }, { t: '', symbolFont: true }, { t: 'C' }]),
        para([{ sym: 'F06D' }, { t: 'g' }]),
      ])
    ).toEqual([['T= 25±2 °C'], ['T= °C'], ['μg']]);
  });

  it('reads checkboxes inserted from Wingdings and Wingdings 2 as □, and drops other Wingdings characters', () => {
    const r = (body: string, font?: string) => `<w:r>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr>` : ''}${body}</w:r>`;
    const t = (text: string) => `<w:t xml:space="preserve">${text}</w:t>`;
    expect(
      lines([
        `<w:p>${r(t('TLC: Pass'))}${r('<w:sym w:font="Wingdings" w:char="F0A8"/>')}${r(t(' Reject'))}${r('<w:sym w:font="Wingdings 2" w:char="F0A3"/>')}</w:p>`,
        `<w:p>${r(t('Pass'))}${r(t('o'), 'Wingdings')}${r(t(' Reject'))}${r(t('\uF0A3'), 'Wingdings 2')}</w:p>`,
        `<w:p>${r(t('ok'))}${r('<w:sym w:font="Wingdings" w:char="F04A"/>')}</w:p>`,
      ], false)
    ).toEqual([['TLC: Pass□ Reject□'], ['Pass□ Reject□'], ['ok']]);
  });

  it('keeps subscripts and superscripts, and reads a raised o before C as the degree sign', () => {
    expect(
      lines([
        para([{ t: 't' }, { t: 'mix', sub: true }, { t: '= 1 hr' }]),
        para([{ t: 'V' }, { t: 'آب', sub: true }, { t: '= lit' }]),
        para([{ t: 'v' }, { t: 'تازه= ', sub: true }, { t: 'lit' }]),
        para([{ t: 'T=70-80' }, { t: 'o', sup: true }, { t: 'C' }]),
        para([{ t: 'V= 2 m' }, { t: '3', sup: true }]),
      ])
    ).toEqual([['t_{mix}= 1 hr'], ['V_{آب}= lit'], ['v_{تازه}= lit'], ['T=70-80°C'], ['V= 2 m^{3}']]);
  });

  it('shows a comparison sign the way Word draws it in right-to-left runs', () => {
    expect(
      lines([
        // Typed with the Persian keyboard: Word draws the stored ">" as "<"
        para([{ t: 'T' }, { t: '> 5 ', rtl: true }, { t: '°C' }]),
        para([{ t: 'MC < 6 %' }]),
        para([{ t: '6' }, { t: ' %  ', rtl: true }, { t: '< ' }, { t: ' MC' }]),
        // Left-to-right paragraph without right-to-left runs: as stored
        para([{ t: 'T> 5 °C' }], false),
        // Persian text is shown right-to-left as stored
        para([{ t: 'دما > 5', rtl: true }]),
      ])
    ).toEqual([['T< 5 °C'], ['MC < 6 %'], ['6 % > MC'], ['T> 5 °C'], ['دما > 5']]);
  });
});
