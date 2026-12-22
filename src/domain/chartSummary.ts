/**
 * Text that stands in for a chart where the picture cannot be seen: the name a screen reader
 * reads for the chart, and the line it announces for the category in focus.
 */
import { toPersianDigits } from '../utils/pagination';

export interface SummarySeries {
  label: string;
  values: Array<number | null>;
}

const num = (n: number, unit = '') => `${toPersianDigits(Number(n.toFixed(1)))}${unit}`;

/** Largest value and where it is, or null when there is nothing to show */
function peakOf(categories: string[], values: Array<number | null>) {
  let at = -1;
  values.forEach((v, i) => {
    if (v !== null && v > 0 && (at < 0 || v > (values[at] ?? 0))) at = i;
  });
  return at < 0 ? null : { category: categories[at], value: values[at] as number };
}

/**
 * One sentence for a chart: how many categories, and per series (or for the stacked total) the
 * sum and the highest category. Rates are not summed.
 */
export function chartSummary({
  categories,
  series,
  unit = '',
  stacked = false,
  summable = true,
}: {
  categories: string[];
  series: SummarySeries[];
  unit?: string;
  stacked?: boolean;
  /** False for rates and averages, whose sum means nothing */
  summable?: boolean;
}): string {
  const head = `${toPersianDigits(categories.length)} دسته`;
  if (categories.length === 0 || series.every((s) => s.values.every((v) => !v))) return `${head}؛ داده‌ای ثبت نشده است`;
  const parts: string[] = [];
  if (stacked && series.length > 1) {
    const totals = categories.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
    const peak = peakOf(categories, totals)!;
    parts.push(
      `جمع ${num(
        totals.reduce((a, b) => a + b, 0),
        unit
      )}، بیشترین ${peak.category} با ${num(peak.value, unit)}`
    );
  } else {
    for (const s of series) {
      const peak = peakOf(categories, s.values);
      if (!peak) {
        parts.push(`${s.label}: بدون مورد`);
        continue;
      }
      const total = s.values.reduce<number>((a, v) => a + (v ?? 0), 0);
      parts.push(`${s.label}: ${summable ? `جمع ${num(total, unit)}، ` : ''}بیشترین ${peak.category} با ${num(peak.value, unit)}`);
    }
  }
  return `${head}؛ ${parts.join('؛ ')}`;
}

/** The line read out for one category: its name and the non-empty values in it */
export function categoryLine(title: string, rows: Array<{ label: string; value: string; empty?: boolean }>): string {
  const shown = rows.filter((r) => !r.empty);
  return `${title}: ${shown.length ? shown.map((r) => `${r.label} ${r.value}`).join('، ') : 'بدون مورد'}`;
}
