import type { ExtraForm, StepChartGridCell } from '../types/bpr';

/**
 * Test fixture: the reactor washing checklist of the hydrocortisone acetate record as an extra
 * form, laid out like its Word table (columns from the left: remarks, end, start, results,
 * operation, No.; a title row, two header rows, three reactors of four steps of two rows, and the
 * sign-off row).
 */
export function washingChecklist(id = 'xf-wash', reactors = 3): ExtraForm {
  const head = (col: number, span: number, text: string, rowSpan = 1): StepChartGridCell => ({ col, span, rowSpan, text, head: true });
  const cell = (col: number, span: number, text = '', rowSpan = 1): StepChartGridCell => ({ col, span, rowSpan, text });
  const steps = ['۳۰۰ میلی لیتر متانول را داخل راکتور بریزید.', 'به کمک خلاء جداره راکتور را کاملاً شستشو دهید.', 'به کمک بشر حلال را خالی کنید.', 'به کمک پیست جداره راکتور را با ۲۰۰ میلی لیتر استون بشویید.'];
  const names = ['راکتور (کرود)', 'راکتور (انحلال هیدروکورتیزون)', 'راکتورهای (خالص سازی)', 'راکتور (خشک کن)', 'راکتور (بازیافت)'];
  const rows: StepChartGridCell[][] = [
    [head(0, 6, 'چک لیست شستشوی راکتورهای خط تولید هیدروکورتیزون استات')],
    [head(0, 1, 'ملاحظات', 2), head(1, 2, 'تاریخ'), head(3, 1, 'ثبت نتایج', 2), head(4, 1, 'شرح عملیات', 2), head(5, 1, 'ردیف', 2)],
    [head(1, 1, 'پایان'), head(2, 1, 'شروع')],
  ];
  let n = 0;
  names.slice(0, reactors).forEach((name) => {
    rows.push([head(0, 6, name)]);
    for (const step of steps) {
      n++;
      rows.push([cell(0, 1, '', 2), cell(1, 2, '/ /'), cell(3, 1, '', 2), cell(4, 1, step, 2), cell(5, 1, String(n), 2)]);
      rows.push([cell(1, 1), cell(2, 1)]);
    }
  });
  rows.push([head(0, 4, 'تایید کننده: تاریخ/ امضاء'), head(4, 2, 'تنظیم کننده: تاریخ/ امضاء')]);
  return {
    id,
    titleFa: 'چک لیست شستشوی راکتورهای خط تولید هیدروکورتیزون استات',
    after: 'STEPS',
    headerRows: 3,
    grid: { widths: [19.62, 6.29, 7.96, 14.9, 46.57, 5.62], rows },
  };
}
