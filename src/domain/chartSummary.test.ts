import { describe, expect, it } from 'vitest';
import { categoryLine, chartSummary } from './chartSummary';

describe('chart summary', () => {
  const categories = ['فروردین', 'اردیبهشت', 'خرداد'];

  it('names the total and the highest category of a stacked chart', () => {
    const series = [
      { label: 'خط ۱', values: [1, 4, 0] },
      { label: 'خط ۲', values: [2, 0, 1] },
    ];
    expect(chartSummary({ categories, series, stacked: true })).toBe('۳ دسته؛ جمع ۸، بیشترین اردیبهشت با ۴');
  });

  it('gives each series its own peak, and leaves out sums of rates', () => {
    const series = [
      { label: 'انحراف', values: [10, null, 25.5] },
      { label: 'راندمان', values: [null, null, null] },
    ];
    expect(chartSummary({ categories, series, unit: '٪', summable: false })).toBe('۳ دسته؛ انحراف: بیشترین خرداد با ۲۵.۵٪؛ راندمان: بدون مورد');
  });

  it('says so when there is nothing to draw', () => {
    expect(chartSummary({ categories: [], series: [] })).toBe('۰ دسته؛ داده‌ای ثبت نشده است');
    expect(
      chartSummary({
        categories,
        series: [{ label: 'x', values: [0, 0, null] }],
      })
    ).toBe('۳ دسته؛ داده‌ای ثبت نشده است');
  });

  it('reads out the non-empty values of one category', () => {
    expect(
      categoryLine('مهر ۰۵', [
        { label: 'خط ۱', value: '۳' },
        { label: 'خط ۲', value: '۰', empty: true },
      ])
    ).toBe('مهر ۰۵: خط ۱ ۳');
    expect(categoryLine('مهر ۰۵', [{ label: 'خط ۲', value: '۰', empty: true }])).toBe('مهر ۰۵: بدون مورد');
  });
});
