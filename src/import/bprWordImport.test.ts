import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseBprWord, parseWordAmount, repairLabel, unswapWordDecimals } from './bprWordImport';
import { readDocx } from './docxReader';

// --- A small synthetic batch record in Word's XML (the real forms are confidential) ----------

type Cell = string | { text: string; span?: number; merge?: 'restart' | 'continue' };
const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
/** A cell written as several paragraphs: "a\nb" → two <w:p> */
const paras = (text: string) => text.split('\n').map(p).join('');
const tc = (cell: Cell) => {
  const c = typeof cell === 'string' ? { text: cell } : cell;
  const pr = `${c.span ? `<w:gridSpan w:val="${c.span}"/>` : ''}${c.merge ? `<w:vMerge w:val="${c.merge}"/>` : ''}`;
  return `<w:tc>${pr ? `<w:tcPr>${pr}</w:tcPr>` : ''}${paras(c.text)}</w:tc>`;
};
const table = (rows: Cell[][]) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map(tc).join('')}</w:tr>`).join('')}</w:tbl>`;
const docx = (body: string) =>
  zipSync({
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
    ),
  });

const stepHeader: Cell[][] = [
  ['نام و امضاء اپراتور', { text: 'اندازه گيري و كنترل', span: 2 }, 'شرح عمليات', { text: 'تاریخ', span: 2 }, 'نام تجهيزات'],
  ['نام و امضاء اپراتور', 'تنظيم نهايي', 'ثبت نتايج', 'شرح عمليات', 'زمان پايان', 'زمان شروع', 'نام تجهيزات'],
];
const stepRow = (final: string, result: string, desc: Cell, equip: Cell): Cell[] => ['', final, result, desc, '', '', equip];

const sample = docx(
  [
    p('نام محصول: كدئين سنتز'),
    p('Product Name: Codeine base'),
    p('Batch Size: 340 kg'),
    table([
      ['نام بچ ركورد:', 'كدئين سنتز'],
      ['شماره بچ / سري ساخت: COT5030106'],
    ]),
    table([
      ['عنوان: فرم بچ شیت'],
      ['رديف', 'کد کالا', 'نام کالا', 'واحد سنجش', { text: 'مقدار', span: 2 }, 'شناسه آزمایشگاهی'],
      ['رديف', 'کد کالا', 'نام کالا', 'واحد سنجش', 'استاندارد', 'تحویل شده', 'شناسه آزمایشگاهی'],
      ['1', '1319100100', 'مرفين كرود', 'كيلوگرم', { text: '600', merge: 'restart' }, '', ''],
      ['2', '1319100109', 'مرفین دادسرا', 'کیلوگرم', { text: '', merge: 'continue' }, '', ''],
      ['3', '1416103102', 'سیم پلمپ', 'کیلوگرم', '05/0', '', ''],
      ['4', '1118100100', 'آمونياك', 'كيلوگرم', '', '', ''],
    ]),
    table([
      ...stepHeader,
      stepRow('v=2000 lit', 'v(R11)= lit', { text: 'به مقدار 2000 ليتر تولوئن شارژ نماييد.', merge: 'restart' }, { text: 'راکتور شماره:', merge: 'restart' }),
      stepRow('', 'v(R20)= lit', { text: '', merge: 'continue' }, { text: '', merge: 'continue' }),
      stepRow('-', '-', 'دماي درون راكتور را تا ºC80 سرد نماييد.', { text: '', merge: 'continue' }),
      stepRow('T = 85-90 °C\nt = 1 hr', 'T= °C\nt= hr', 'دما را بالا برده و یک ساعت میکس نمایید.', { text: '', merge: 'continue' }),
      stepRow('pH= 11', 'v= lit\npH=', 'pH را با اسید تنظیم نمایید.', { text: '', merge: 'continue' }),
      ['مدیر تولید (Production Manager): تاریخ/ امضاء (Date & Signature)'],
    ]),
    table([
      ['روش اول تخليص كدئين سنتز (First Purification Method)'],
      ...stepHeader,
      stepRow('v 1600= (آب) lit', 'vآب))= lit', 'آب به درون راكتور اضافه نماييد.', 'راکتور شماره:'),
      ...stepHeader,
      stepRow('-', 'm= kg', 'وزن محصول را ثبت نماييد.', 'ترازو شماره:'),
    ]),
  ].join('')
);

describe('Word batch record import', () => {
  const result = parseBprWord(readDocx(sample));

  it('reads the product from the cover page and flags a different name on the request form', () => {
    expect(result.product).toEqual({ nameFa: 'کدئین سنتز', nameEn: 'Codeine base', batchSize: 340, batchSizeUnit: 'kg', batchPrefix: 'COT' });
    // Same name after normalising Arabic letters: no warning
    expect(result.issues.filter((i) => i.area === 'product')).toEqual([]);
  });

  it('reads BOM rows with shared amounts, reversed decimals and missing amounts', () => {
    const [first, second, wire, ammonia] = result.bomItems;
    expect(result.bomItems).toHaveLength(4);
    expect(first).toMatchObject({ materialCode: '1319100100', materialName: 'مرفین کرود', unit: 'کیلوگرم', amountGroupSpan: 2 });
    expect(first.quantity?.value).toBe(600);
    expect(second).toMatchObject({ amountGroupHidden: true });
    expect(wire.quantity).toMatchObject({ value: 0.05, decimals: 2 });
    expect(ammonia.quantity).toBeUndefined();
    const bomIssues = result.issues.filter((i) => i.area === 'bom');
    expect(bomIssues.map((i) => [i.level, i.index])).toEqual([
      ['warning', 2],
      ['error', 3],
    ]);
  });

  it('groups merged rows into steps, keeps sections and page breaks, and skips signature and repeated header rows', () => {
    const steps = result.steps;
    expect(steps.map((s) => s.operationDescription)).toEqual([
      'به مقدار 2000 لیتر تولوئن شارژ نمایید.',
      'دمای درون راکتور را تا °C80 سرد نمایید.',
      'دما را بالا برده و یک ساعت میکس نمایید.',
      'pH را با اسید تنظیم نمایید.',
      'آب به درون راکتور اضافه نمایید.',
      'وزن محصول را ثبت نمایید.',
    ]);
    expect(steps[0].measurements.map((m) => [m.resultPrompt, m.finalAdjustment])).toEqual([
      ['v(R11)= lit', 'v=2000 lit'],
      ['v(R20)= lit', ''],
    ]);
    // Equipment cell merged down: same equipment group, same name
    expect(steps[1].equipmentGroupKey).toBe(steps[0].equipmentGroupKey);
    expect(steps[1].equipmentName).toBe('راکتور شماره:');
    expect(steps[4]).toMatchObject({ sectionTitleFa: 'روش اول تخلیص کدئین سنتز', sectionTitleEn: '(First Purification Method)' });
    // A Word page break does not force a new printed page: the form fills its pages
    expect(steps.some((s) => s.forceNewPage)).toBe(false);
    expect(steps[4].measurements[0]).toMatchObject({ resultPrompt: 'v(آب)= lit', finalAdjustment: 'v(آب)= 1600 lit' });
  });

  it('gives each parameter written on its own line its own row, as in the Word form', () => {
    expect(result.steps[2].measurements.map((m) => [m.resultPrompt, m.finalAdjustment])).toEqual([
      ['T= °C', 'T = 85-90 °C'],
      ['t= hr', 't = 1 hr'],
    ]);
    // A single target pairs with the value of the same symbol, not with the first line
    expect(result.steps[3].measurements.map((m) => [m.resultPrompt, m.finalAdjustment])).toEqual([
      ['v= lit', ''],
      ['pH=', 'pH= 11'],
    ]);
  });

  it('flags recorded values without a target', () => {
    const missing = result.issues.filter((i) => i.area === 'step' && i.level === 'error');
    expect(missing.map((i) => i.index)).toEqual([0, 3]);
    expect(missing[0].message).toContain('v(R20)= lit');
    expect(missing[1].message).toContain('v= lit');
  });

  it('reads cover-page values written on the line after their label', () => {
    const doc = docx(
      [p('نام محصول:'), p('استخراج مرفین کرود از پساب'), p('Product Name:'), p('Crude Morphine Extraction'), p('Batch Size: 1600 Lit')].join('')
    );
    expect(parseBprWord(readDocx(doc)).product).toMatchObject({
      nameFa: 'استخراج مرفین کرود از پساب',
      nameEn: 'Crude Morphine Extraction',
      batchSize: 1600,
      batchSizeUnit: 'Lit',
    });
  });

  it('reports a file that is not a docx', () => {
    expect(() => readDocx(new Uint8Array([1, 2, 3]))).toThrow(/معتبر نیست/);
  });
});

describe('Tables written inside the manufacturing steps', () => {
  const dated = (final: string, result: string, desc: string, equip: Cell): Cell[] => ['', final, result, desc, '/ /', '', equip];
  const doc = docx(
    table([
      ...stepHeader,
      dated('T = 30-40 °C', 'T = °C', 'تقطیر را شروع کنید و نتایج را ثبت نمایید.', 'راکتور شماره:'),
      [{ text: 'کنترل دمای تقطیر حلال', span: 7 }],
      ['ساعت سوم', { text: 'ساعت دوم', span: 2 }, { text: 'ساعت اول', span: 3 }, 'زمان'],
      ['', { text: '', span: 2 }, { text: '', span: 3 }, 'دما'],
      ['Lit:', { text: 'Lit:', span: 2 }, { text: 'Lit:', span: 3 }, 'میزان مقطر'],
      dated('-', '-', 'محتویات راکتور را 2 ساعت میکس و هر نیم ساعت دما را یادداشت نمایید.', { text: 'راکتور شماره:', merge: 'restart' }),
      ['نیم ساعت دوم', { text: 'نیم ساعت اول', span: 2 }, 'شروع', { text: 'زمان', span: 2 }, { text: '', merge: 'continue' }],
      ['°C', { text: '°C', span: 2 }, '°C', { text: 'دما', span: 2 }, { text: '', merge: 'continue' }],
      dated('m= 10 kg', 'm= kg', 'رسوبات را صاف نمایید.', { text: '', merge: 'continue' }),
      [{ text: 'سنتز محصول نهایی (Final Product Synthesis)', span: 7 }],
      ...stepHeader,
      dated('T = 40-45 °C', 'T = °C', 'رسوبات را خشک نمایید.', 'آون شماره:'),
    ])
  );
  const steps = parseBprWord(readDocx(doc)).steps;

  it('reads a titled table across the step table as one table, its labels in the equipment column', () => {
    expect(steps.map((s) => s.operationDescription)).toEqual([
      'تقطیر را شروع کنید و نتایج را ثبت نمایید.',
      'کنترل دمای تقطیر حلال',
      'محتویات راکتور را 2 ساعت میکس و هر نیم ساعت دما را یادداشت نمایید.',
      'زمان',
      'رسوبات را صاف نمایید.',
      'رسوبات را خشک نمایید.',
    ]);
    const grid = steps[1].chart!.grid!;
    expect(grid.fullWidth).toBe(true);
    expect(grid.widths).toHaveLength(7);
    expect(grid.rows[0]).toEqual([{ col: 0, span: 7, rowSpan: 1, text: 'کنترل دمای تقطیر حلال', head: true }]);
    expect(grid.rows[3].find((c) => c.col === 6)).toMatchObject({ text: 'میزان مقطر', head: true });
    expect(grid.rows[3].find((c) => c.col === 0)).toMatchObject({ text: 'Lit:' });
    expect(grid.rows[3].find((c) => c.col === 0)?.head).toBeUndefined();
  });

  it('reads an untitled table under a step as a table sharing its equipment cell', () => {
    const table = steps[3];
    expect(table.chart?.grid?.fullWidth).toBeUndefined();
    expect(table.equipmentGroupKey).toBe(steps[2].equipmentGroupKey);
    expect(steps[4].equipmentGroupKey).toBe(steps[2].equipmentGroupKey);
    expect(table.chart!.grid!.rows.map((r) => r.map((c) => c.text))).toEqual([
      ['نیم ساعت دوم', 'نیم ساعت اول', 'شروع', 'زمان'],
      ['°C', '°C', '°C', 'دما'],
    ]);
  });

  it('takes the title row over the header of a page as its section, whatever its wording', () => {
    const page = docx(
      table([
        [{ text: 'سنتز محصول میانی (Intermediate Synthesis)', span: 7 }],
        ...stepHeader,
        dated('m= 52 kg', 'm= kg', 'حلال را شارژ کنید.', 'راکتور شماره:'),
      ])
    );
    expect(parseBprWord(readDocx(page)).steps[0]).toMatchObject({
      sectionTitleFa: 'سنتز محصول میانی',
      sectionTitleEn: '(Intermediate Synthesis)',
    });
  });

  it('takes a title row over a repeated header as the next section', () => {
    expect(steps[5]).toMatchObject({ sectionTitleFa: 'سنتز محصول نهایی', sectionTitleEn: '(Final Product Synthesis)' });
  });
});

describe('Word text repairs', () => {
  it('reads decimals Word stored right-to-left', () => {
    expect(parseWordAmount('600')).toEqual({ value: 600, decimals: 0, reversed: false });
    expect(parseWordAmount('۱۲۰۰')).toEqual({ value: 1200, decimals: 0, reversed: false });
    expect(parseWordAmount('5/4')).toEqual({ value: 4.5, decimals: 1, reversed: true });
    expect(parseWordAmount('2.5')).toEqual({ value: 2.5, decimals: 1, reversed: false });
    expect(parseWordAmount('حدود ۵')).toBeNull();
  });

  it('repairs flipped label brackets and leaves correct labels alone', () => {
    expect(repairLabel('mسود))= kg')).toBe('m(سود)= kg');
    expect(repairLabel('v 1600= (آب) lit')).toBe('v(آب)= 1600 lit');
    expect(repairLabel('v(R11)= lit')).toBeNull();
    expect(repairLabel('T= 80 °C')).toBeNull();
  });
});

describe('Decimals of step text stored swapped by Word', () => {
  it('puts back «a/b» and «a٫b» as Word shows them, and leaves dates, «.» decimals and whole numbers alone', () => {
    expect(unswapWordDecimals('pH را به ۹/۳ برسانید')).toEqual({ text: 'pH را به ۳/۹ برسانید', changed: [['۹/۳', '۳/۹']] });
    expect(unswapWordDecimals('بین 3/9-5/9 نگه دارید').text).toBe('بین 9/3-9/5 نگه دارید');
    expect(unswapWordDecimals('مقدار ۵٫۴ کیلوگرم').text).toBe('مقدار ۴٫۵ کیلوگرم');
    expect(unswapWordDecimals('تاریخ ۱۴۰۵/۰۸/۰۱ و pH 3.9 و 2000 lit')).toEqual({ text: 'تاریخ ۱۴۰۵/۰۸/۰۱ و pH 3.9 و 2000 lit', changed: [] });
  });

  it('repairs a step description and its target on import, and asks for a check', () => {
    const doc = docx(
      table([
        ...stepHeader,
        stepRow('pH= 9/3', 'pH=', 'pH را با اسید به ۹/۳ برسانید.', 'راکتور شماره:'),
      ])
    );
    const result = parseBprWord(readDocx(doc));
    expect(result.steps[0].operationDescription).toBe('pH را با اسید به ۳/۹ برسانید.');
    expect(result.steps[0].measurements[0].finalAdjustment).toBe('pH= 3/9');
    const warning = result.issues.find((i) => i.area === 'step' && i.message.includes('برعکس'));
    expect(warning?.message).toContain('«۹/۳»');
    expect(warning?.message).toContain('«۳/۹»');
  });
});
