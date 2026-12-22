import { describe, expect, it } from 'vitest';
import type { DocxCell, DocxContent } from './docxReader';
import { parseBprWord } from './bprWordImport';
import { normalizeProductName } from '../domain/productName';

const cell = (col: number, span: number, text: string, continued = false): DocxCell => ({ col, span, text, lines: text ? [text] : [], continued });
// Step table columns: 0 operator, 1 final, 2 result, 3 description, 4 date, 5 equipment
const header = [
  [cell(0, 1, 'اپراتور (Operator)'), cell(1, 2, 'اندازه گیری و کنترل'), cell(3, 1, 'شرح عملیات (Operation Description)'), cell(4, 1, 'تاریخ'), cell(5, 1, 'نام تجهیزات (Equipment)')],
  [cell(0, 1, '', true), cell(1, 1, 'تنظیم نهایی (Final Adjustment)'), cell(2, 1, 'ثبت نتایج (Results Record)'), cell(3, 1, '', true), cell(4, 1, ''), cell(5, 1, '', true)],
];
const step = (desc: string, equip = 'FBC شماره:') => [cell(0, 1, ''), cell(1, 1, '-'), cell(2, 1, '-'), cell(3, 1, desc), cell(4, 1, '/ /'), cell(5, 1, equip)];

const doc = (cover: string[], tables: DocxContent['tables']): DocxContent => ({ paragraphs: cover, tables });

describe('pellet Word records', () => {
  it('reads stage titles and blank control charts of a production record', () => {
    const r = parseBprWord(
      doc(['نام محصول: امپرازول پلت', 'Product Name: Omeprazole Pellet', 'Batch Size: 202.5 kg', 'Lot No.: OPP5081344'], [
        {
          rows: [
            ...header,
            [cell(0, 6, 'مرحله اول (First Stage): ایجاد Drug Loaded Pellet')],
            step('دستگاه FBC را چک نمایید.'),
            [cell(0, 1, ''), cell(1, 4, 'FBC Control Chart I-I'), cell(5, 1, 'FBC شماره:')],
            [cell(0, 1, '', true), cell(1, 2, 'تاریخ (Date):'), cell(3, 2, 'زمان شروع عملیات (Start Time):'), cell(5, 1, '', true)],
            [cell(0, 1, '', true), cell(1, 1, 'فشار هوا (Air Pressure)'), cell(2, 1, 'دمای بستر (Bed Temp)'), cell(3, 1, 'زمان (Time)'), cell(4, 1, 'ردیف (No.)'), cell(5, 1, '', true)],
            ...[1, 2, 3].map((n) => [cell(0, 1, '', true), cell(1, 1, ''), cell(2, 1, ''), cell(3, 1, ''), cell(4, 1, String(n)), cell(5, 1, '', true)]),
            [cell(0, 6, 'توضیحات (Remarks):')],
            step('پس از پایان کار دستگاه را بشویید.'),
          ],
        },
      ])
    );
    expect(r.product.pelletRole).toBe('PRODUCTION');
    expect(r.issues.find((i) => i.area === 'bom')?.level).toBe('info');
    expect(r.steps).toHaveLength(3);
    expect(r.steps[0].sectionTitleFa).toBe('مرحله اول (First Stage): ایجاد Drug Loaded Pellet');
    expect(r.steps[1]).toMatchObject({
      equipmentName: 'FBC شماره:',
      chart: {
        title: 'FBC Control Chart I-I',
        notesBefore: ['تاریخ (Date):', 'زمان شروع عملیات (Start Time):'],
        columns: ['ردیف (No.)', 'زمان (Time)', 'دمای بستر (Bed Temp)', 'فشار هوا (Air Pressure)'],
        rows: 3,
        notesAfter: ['توضیحات (Remarks):'],
      },
    });
    expect(r.steps[2].operationDescription).toBe('پس از پایان کار دستگاه را بشویید.');
  });

  it('reads the drying-control chart like the Word form: equipment label, grouped header, a row with text', () => {
    const blank = [cell(0, 1, ''), cell(1, 1, ''), cell(2, 1, ''), cell(3, 1, ''), cell(4, 1, ''), cell(5, 1, '', true)];
    const r = parseBprWord(
      doc(['Lot No.: OPP5081344'], [
        {
          rows: [
            ...header,
            [cell(0, 6, 'کنترل خشک کن (Drying Control)')],
            [cell(0, 2, 'مشاهدات و ملاحظات (Observations & Considerations)'), cell(2, 2, 'دما (Temp)'), cell(4, 1, 'زمان (Date)'), cell(5, 1, 'خشک کن شماره:')],
            [cell(0, 2, '', true), cell(2, 1, 'مشاهده شده (P.V)'), cell(3, 1, 'تنظیم شده (S.V)'), cell(4, 1, '', true), cell(5, 1, '', true)],
            blank,
            blank,
            blank,
            [cell(0, 1, ''), cell(1, 1, 'وزن خشک قبل از الک Drug Loaded'), cell(2, 1, ''), cell(3, 1, ''), cell(4, 1, ''), cell(5, 1, '', true)],
            blank,
            step('از پلت‌ها نمونه برداری شود.', ''),
          ],
        },
      ])
    );
    expect(r.steps[0]).toMatchObject({
      equipmentName: 'خشک کن شماره:',
      chart: {
        title: 'کنترل خشک کن (Drying Control)',
        columns: ['زمان (Date)', 'دما (Temp) — تنظیم شده (S.V)', 'دما (Temp) — مشاهده شده (P.V)', 'مشاهدات و ملاحظات (Observations & Considerations)'],
        rows: 5,
        cellTexts: [{ row: 3, column: 3, text: 'وزن خشک قبل از الک Drug Loaded' }],
        notesAfter: [],
      },
    });
    expect(r.steps[1].operationDescription).toBe('از پلت‌ها نمونه برداری شود.');
  });

  it('keeps the Word grid of a chart: operator cells, a tall observations cell and the text cell where Word has them', () => {
    const row = (first: boolean, text = '') => [cell(0, 1, '', !first), cell(1, 1, text, !first), cell(2, 1, ''), cell(3, 1, ''), cell(4, 1, ''), cell(5, 1, '', true)];
    const r = parseBprWord(
      doc(['Lot No.: OPP5081344'], [
        {
          gridWidths: [400, 2600, 1000, 1000, 1000, 2000],
          rows: [
            ...header,
            [cell(0, 6, 'کنترل خشک کن (Drying Control)')],
            [cell(0, 2, 'مشاهدات و ملاحظات (Observations & Considerations)'), cell(2, 2, 'دما (Temp)'), cell(4, 1, 'زمان (Date)'), cell(5, 1, 'خشک کن شماره:')],
            [cell(0, 2, '', true), cell(2, 1, 'مشاهده شده (P.V)'), cell(3, 1, 'تنظیم شده (S.V)'), cell(4, 1, '', true), cell(5, 1, '', true)],
            row(true),
            row(false),
            row(false),
            row(true, 'وزن خشک قبل از الک Drug Loaded'),
            row(false),
            step('از پلت‌ها نمونه برداری شود.', ''),
          ],
        },
      ])
    );
    const grid = r.steps[0].chart?.grid;
    expect(grid?.widths).toEqual([6.67, 43.33, 16.67, 16.67, 16.67]);
    expect(grid?.rows[0]).toEqual([{ col: 0, span: 5, rowSpan: 1, text: 'کنترل خشک کن (Drying Control)', head: true }]);
    expect(grid?.rows[1].map((c) => [c.col, c.span, c.rowSpan, c.head])).toEqual([[0, 2, 2, true], [2, 2, 1, true], [4, 1, 2, true]]);
    expect(grid?.rows[3].slice(0, 2)).toEqual([{ col: 0, span: 1, rowSpan: 3, text: '' }, { col: 1, span: 1, rowSpan: 3, text: '' }]);
    expect(grid?.rows[4].map((c) => c.col)).toEqual([2, 3, 4]);
    expect(grid?.rows[6].slice(0, 2)).toEqual([{ col: 0, span: 1, rowSpan: 2, text: '' }, { col: 1, span: 1, rowSpan: 2, text: 'وزن خشک قبل از الک Drug Loaded' }]);
    expect(grid?.rows).toHaveLength(8);
  });

  it('keeps the operator cell merged down an FBC chart and shares one equipment cell between consecutive charts', () => {
    const chart = (title: string, equip: string, first: boolean) => [
      [cell(0, 1, '', !first), cell(1, 4, title), cell(5, 1, equip, !first)],
      [cell(0, 1, '', true), cell(1, 1, 'فشار هوا (Air Pressure)'), cell(2, 1, 'دمای بستر (Bed Temp)'), cell(3, 1, 'زمان (Time)'), cell(4, 1, 'ردیف (No.)'), cell(5, 1, '', true)],
      ...[1, 2].map((n) => [cell(0, 1, '', true), cell(1, 1, ''), cell(2, 1, ''), cell(3, 1, ''), cell(4, 1, String(n)), cell(5, 1, '', true)]),
    ];
    const r = parseBprWord(
      doc(['Lot No.: OPP5081344'], [
        {
          rows: [
            ...header,
            step('دستگاه FBC را چک نمایید.'),
            ...chart('FBC Control Chart II-I', 'FBC شماره:', true),
            ...chart('FBC Control Chart II-II', '', false),
            step('پس از پایان کار دستگاه را بشویید.'),
          ],
        },
      ])
    );
    const [, first, second] = r.steps;
    expect(first.chart?.grid?.rows[0][0]).toMatchObject({ col: 0, span: 1, rowSpan: 4 });
    expect(first.chart?.grid?.rows[2].map((c) => c.head)).toEqual([undefined, undefined, undefined, undefined]);
    expect(second.chart?.title).toBe('FBC Control Chart II-II');
    expect(second.chart?.grid?.rows[0][0]).toMatchObject({ col: 0, span: 1, rowSpan: 4 });
    expect(second.equipmentName).toBe('FBC شماره:');
    expect(second.equipmentGroupKey).toBe(first.equipmentGroupKey);
  });

  it('writes the Persian name with the decimal the English name gives', () => {
    expect(normalizeProductName('امپرازول پلت 5/8%', 'Omeprazole Pellet 8.5%')).toBe('امپرازول پلت 8.5 %');
    expect(normalizeProductName('امپرازول پلت 5/8% (بسته بندی)', 'Omeprazole Pellet 8.5% )Packaging(')).toBe('امپرازول پلت 8.5 % (بسته بندی)');
    expect(normalizeProductName('امپرازول پلت 8.5%', 'Omeprazole Pellet 8.5%')).toBe('امپرازول پلت 8.5 %');
    expect(normalizeProductName('قرص ۱/۲ میلی گرم', 'Tablet 1 mg')).toBe('قرص 1/2 میلی گرم');
    const r = parseBprWord(
      doc(['نام محصول: امپرازول پلت 5/8%', 'Product Name: Omeprazole Pellet 8.5%'], [
        { rows: [[cell(0, 1, 'نام بچ رکورد'), cell(1, 1, 'امپرازول پلت 5/8%')]] },
      ])
    );
    expect(r.product.nameFa).toBe('امپرازول پلت 8.5 %');
    expect(r.issues.some((i) => i.message.includes('فرم درخواست'))).toBe(false);
  });

  it('guesses the pellet role from the name when the cover has no lot number, with a warning to review it', () => {
    const role = (cover: string[]) => {
      const r = parseBprWord(doc(cover, []));
      return [r.product.pelletRole, r.issues.some((i) => i.message.includes('از نام محصول حدس'))];
    };
    expect(role(['نام محصول: لنسوپرازول پلت 8.5 %', 'Product Name: Lansoprazole Pellet 8.5%'])).toEqual(['PRODUCTION', true]);
    expect(role(['نام محصول: لنسوپرازول پلت 8.5 % (بسته بندی)', 'Product Name: Lansoprazole Pellet 8.5% (Packaging)'])).toEqual(['PACKAGING', true]);
    expect(role(['نام محصول: سیپروترون استات', 'Product Name: Cyproterone Acetate'])).toEqual([undefined, false]);
    expect(role(['نام محصول: امپرازول پلت 5/8%', 'Product Name: Omeprazole Pellet 8.5%', 'Lot No.: OPP5081344'])).toEqual(['PRODUCTION', false]);
  });

  it('keeps targets in Final Adjustment when the Word grid splits label and value cells', () => {
    // Header: final adjustment cols 1–6, results 7–12, description 13, date 14, equipment 15
    const head = [
      [cell(0, 1, 'اپراتور (Operator)'), cell(1, 12, 'اندازه گیری و کنترل'), cell(13, 1, 'شرح عملیات (Operation Description)'), cell(14, 1, 'تاریخ'), cell(15, 1, 'نام تجهیزات (Equipment)')],
      [cell(0, 1, '', true), cell(1, 6, 'تنظیم نهایی (Final Adjustment)'), cell(7, 6, 'ثبت نتایج (Results Record)'), cell(13, 1, '', true), cell(14, 1, ''), cell(15, 1, '', true)],
    ];
    const lines = (col: number, span: number, ls: string[]): DocxCell => ({ col, span, text: ls.join(' '), lines: ls, continued: false });
    const r = parseBprWord(
      doc(['Lot No.: OPP5081344'], [
        {
          rows: [
            ...head,
            // label | value (the value cell crosses the header boundary) | label | value
            [cell(0, 1, ''), lines(1, 5, ['m_{شکر}=', 'm_{شکر} =']), cell(6, 2, '1 kg'), cell(8, 1, 'm_{شکر}='), cell(9, 4, 'kg'), cell(13, 1, 'شربت را تهیه کنید.'), cell(14, 1, '/ /'), cell(15, 1, 'مخزن شماره:')],
            // the second result is on the next Word row
            [cell(0, 1, '', true), cell(1, 5, '', true), cell(6, 2, '', true), cell(8, 2, 'm_{شکر} ='), cell(10, 3, 'kg'), cell(13, 1, '', true), cell(14, 1, '', true), cell(15, 1, '', true)],
            // two targets on one line of the final adjustment cell
            [cell(0, 1, ''), lines(1, 6, ['rpm= 20 To 100 t=5-10 h']), lines(7, 6, ['rpm=', 't= h']), cell(13, 1, 'دور پمپ را افزایش دهید.'), cell(14, 1, '/ /'), cell(15, 1, 'FBC شماره:')],
            // a full-width note row
            [cell(0, 1, ''), cell(1, 13, 'مقدار پلت تولید شده بعداز الک:'), cell(14, 1, '/ /'), cell(15, 1, '')],
          ],
        },
      ])
    );
    const m = r.steps.map((s) => s.measurements.map((x) => [x.resultPrompt, x.finalAdjustment]));
    expect(m[0]).toEqual([
      ['m_{شکر}= kg', 'm_{شکر}= 1 kg'],
      ['m_{شکر} = kg', 'm_{شکر} ='],
    ]);
    expect(m[1]).toEqual([
      ['rpm=', 'rpm= 20 To 100'],
      ['t= h', 't=5-10 h'],
    ]);
    expect(r.steps[2].operationDescription).toBe('مقدار پلت تولید شده بعداز الک:');
    expect(m[2]).toEqual([['-', '-']]);
  });

  it('reads the «توضیحات Remarks» row closing the step table as one row across the table, without date or results', () => {
    const r = parseBprWord(
      doc(['Lot No.: OPP5081444'], [
        {
          rows: [
            ...header,
            step('دستگاه را روشن کنید.'),
            [cell(0, 6, 'توضیحات Remarks:')],
            [cell(0, 3, 'مدیر تولید (Production Manager): تاریخ/ امضاء (Date & Signature)'), cell(3, 3, 'کارشناس/ رئیس تولید (Production Expert/ Chief) تاریخ/ امضاء (Date & Signature)')],
          ],
        },
      ])
    );
    expect(r.steps).toHaveLength(2);
    expect(r.steps[1]).toMatchObject({ remarksRow: true, operationDescription: 'توضیحات Remarks:', equipmentName: '' });
    expect(r.steps[1].equipmentGroupKey).not.toBe(r.steps[0].equipmentGroupKey);
    expect(r.steps[0].remarksRow).toBeUndefined();
  });

  it('keeps a table outside the standard forms as an extra form, after the form before it, as laid out in Word', () => {
    // A right-to-left Word table (first cell rightmost): No., operation, results, date (start / end), remarks
    const washing = {
      rtl: true,
      gridWidths: [588, 4873, 1559, 833, 658, 2053],
      rows: [
        [cell(0, 6, 'چك ليست شستشوي راكتورهاي خط توليد هیدروکورتیزون استات')],
        [cell(0, 1, 'رديف'), cell(1, 1, 'شرح عمليات'), cell(2, 1, 'ثبت نتايج'), cell(3, 2, 'تاريخ'), cell(5, 1, 'ملاحظات')],
        [cell(0, 1, '', true), cell(1, 1, '', true), cell(2, 1, '', true), cell(3, 1, 'شروع'), cell(4, 1, 'پايان'), cell(5, 1, '', true)],
        [cell(0, 6, 'راكتور (کرود)')],
        [cell(0, 1, '1'), cell(1, 1, '300 ميلي ليتر متانول را داخل راكتور بريزيد.'), cell(2, 1, ''), cell(3, 2, '/ /'), cell(5, 1, '')],
        [cell(0, 1, '', true), cell(1, 1, '', true), cell(2, 1, '', true), cell(3, 1, ''), cell(4, 1, ''), cell(5, 1, '', true)],
        [cell(0, 2, 'تنظيم كننده : تاريخ/ امضاء'), cell(2, 4, 'تاييدكننده: تاريخ/ امضاء')],
      ],
    };
    const r = parseBprWord(
      doc(['Lot No.: HYA5050105'], [
        { rows: [[cell(0, 5, 'عنوان: چک لیست توزین اولیه (Primary Weighing Checklist)')], [cell(0, 5, 'تاریخ شروع کار')], [cell(0, 5, '')]] },
        { rows: [...header, step('دستگاه را روشن کنید.')] },
        washing,
        // A short sign-off table and a standard form after it are not extra forms
        { rows: [[cell(0, 3, 'امضاء مدیر تولید'), cell(3, 3, 'امضاء مدیر کنترل کیفیت')]] },
        { rows: [[cell(0, 6, 'عنوان : فرم تطبیق بچ (Batch reconcilation)')], [cell(0, 6, 'راندمان بچ')], [cell(0, 6, '')]] },
      ])
    );
    expect(r.extraForms).toHaveLength(1);
    const form = r.extraForms![0];
    expect(form).toMatchObject({ titleFa: 'چک لیست شستشوی راکتورهای خط تولید هیدروکورتیزون استات', after: 'STEPS', headerRows: 2 });
    // Columns from the left, as printed: remarks … No. at the right
    expect(form.grid.widths).toEqual([19.43, 6.23, 7.89, 14.76, 46.13, 5.57]);
    expect(form.grid.rows[1].map((c) => [c.col, c.span, c.rowSpan, c.text, c.head])).toEqual([
      [5, 1, 2, 'ردیف', true],
      [4, 1, 2, 'شرح عملیات', true],
      [3, 1, 2, 'ثبت نتایج', true],
      [1, 2, 1, 'تاریخ', true],
      [0, 1, 2, 'ملاحظات', true],
    ]);
    expect(form.grid.rows[3][0]).toMatchObject({ col: 0, span: 6, head: true, text: 'راکتور (کرود)' });
    expect(form.grid.rows[4][0]).toMatchObject({ col: 5, text: '1' });
    expect(form.grid.rows[4][0].head).toBeUndefined();
    expect(form.grid.rows[6].map((c) => c.head)).toEqual([true, true]);
    const notice = r.issues.find((i) => i.area === 'extra')!;
    expect(notice).toMatchObject({ level: 'warning', index: 0 });
    expect(notice.message).toContain('بعد از «فرم مراحل تولید»');
  });

  it('recognises a packaging record by its lots table and reads its packaging materials', () => {
    const r = parseBprWord(
      doc(['نام محصول: امپرازول پلت (بسته بندی)', 'Batch Size: 820 kg', 'Batch No.: OPP5080130'], [
        {
          rows: [
            [cell(0, 5, 'عنوان: مواد بسته بندی مصرفی (Packaging Materials)')],
            [cell(0, 1, 'توضیحات'), cell(1, 1, 'شماره آزمایشگاه'), cell(2, 2, 'مقدار (Amount)'), cell(4, 1, 'واحد (Unit)'), cell(5, 1, 'نام مواد بسته بندی (Name)')],
            [cell(0, 1, '', true), cell(1, 1, '', true), cell(2, 1, 'تحویل شده ( Delivered )'), cell(3, 1, 'استاندارد (Standard)'), cell(4, 1, '', true), cell(5, 1, '', true)],
            [cell(0, 1, ''), cell(1, 1, ''), cell(2, 1, ''), cell(3, 1, '300/3'), cell(4, 1, 'کیلوگرم'), cell(5, 1, 'کیسه نایلون مشکی')],
          ],
        },
        { rows: [[cell(0, 6, 'عنوان: جدول اطلاعات بچ های مخلوطی محصول میانی')]] },
      ])
    );
    expect(r.product.pelletRole).toBe('PACKAGING');
    expect(r.packagingMaterials).toMatchObject([{ materialName: 'کیسه نایلون مشکی', unit: 'کیلوگرم', requestedAmount: '۳/۳' }]);
  });
});
