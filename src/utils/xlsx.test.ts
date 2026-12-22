import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildXlsx, columnLetter, XlsxWorkbook } from './xlsx';

const book: XlsxWorkbook = {
  title: 'گزارش',
  sheets: [
    {
      name: 'بچ‌ها',
      title: 'گزارش بچ‌ها',
      subtitle: 'سال ۱۴۰۵',
      tables: [
        {
          columns: [
            { header: 'شماره بچ', width: 14 },
            { header: 'سایز', width: 10, style: 'number' },
            { header: 'وضعیت', width: 12 },
          ],
          rows: [
            ['OPP5081341', 202.5, { v: 'برگشت‌داده‌شده', s: 'ok' }],
            ['A & <B> "C"', null, { v: 'جاری', s: 'warn' }],
          ],
        },
      ],
    },
    {
      name: 'خلاصه: سال [1405]',
      title: 'خلاصه',
      tables: [
        { heading: 'شاخص‌ها', columns: [{ header: 'شاخص', width: 20, style: 'label' }, { header: 'مقدار', width: 10, style: 'number' }], rows: [['بچ‌ها', 33]] },
        { heading: 'خطوط', columns: [{ header: 'خط', width: 12 }], rows: [['پلت']] },
      ],
    },
  ],
};

describe('buildXlsx', () => {
  const files = unzipSync(buildXlsx(book, new Date('2026-10-28T08:00:00Z')));
  const text = (name: string) => strFromU8(files[name]);

  it('writes the package parts of a workbook with two right-to-left sheets', () => {
    expect(Object.keys(files).sort()).toEqual(
      [
        '[Content_Types].xml',
        '_rels/.rels',
        'docProps/app.xml',
        'docProps/core.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/styles.xml',
        'xl/workbook.xml',
        'xl/worksheets/sheet1.xml',
        'xl/worksheets/sheet2.xml',
      ].sort()
    );
    expect(text('xl/workbook.xml')).toContain('<sheet name="خلاصه  سال  1405 " sheetId="2"');
    expect(text('xl/worksheets/sheet1.xml')).toContain('rightToLeft="1"');
  });

  it('freezes and filters the header of a single-table sheet and repeats it when printed', () => {
    const sheet = text('xl/worksheets/sheet1.xml');
    // Title row 1, subtitle row 2, blank row 3, header row 4
    expect(sheet).toContain('<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>');
    expect(sheet).toContain('<autoFilter ref="A4:C6"/>');
    expect(text('xl/workbook.xml')).toContain(`<definedName name="_xlnm.Print_Titles" localSheetId="0">'بچ‌ها'!$4:$4</definedName>`);
    expect(text('xl/worksheets/sheet2.xml')).not.toContain('<pane');
  });

  it('writes numbers as numbers, text inline and escaped, and status colours', () => {
    const sheet = text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="B5" s="6"><v>202.5</v></c>');
    expect(sheet).toContain('<t xml:space="preserve">A &amp; &lt;B&gt; &quot;C&quot;</t>');
    expect(sheet).toContain('<c r="C5" s="10" t="inlineStr">');
    expect(sheet).toContain('<c r="C6" s="11" t="inlineStr">');
    // Second data row is a zebra row
    expect(sheet).toContain('<c r="A6" s="5" t="inlineStr">');
    expect(sheet).toContain('<c r="B6" s="7"/>');
  });

  it('names columns past Z', () => {
    expect([0, 25, 26, 51, 52].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
  });
});
