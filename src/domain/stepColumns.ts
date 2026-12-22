/**
 * Column width layout and ruler math for the Manufacturing Steps table (Form 5-1).
 *
 * The printed table has 7 leaf columns in RTL order, grouped into 6 logical columns on the ruler
 * so «تاریخ» always splits evenly (50/50) between «زمان شروع» and «زمان پایان»:
 *   0: نام تجهیزات (Equipment)
 *   1: تاریخ — شروع و پایان (Date: Start Time + End Time)
 *   2: شرح عملیات (Operation Description)
 *   3: ثبت نتایج (Results Record)
 *   4: تنظیم نهایی (Final Adjustment)
 *   5: نام و امضاء اپراتور (Operator's Name & Signature)
 */
import type { StepColumnWidths, StepColumnWidthsConfig } from '../types/bpr';

export interface StepColumnSpec {
  id: 'equipment' | 'date' | 'description' | 'results' | 'finalAdjustment' | 'operator';
  labelFa: string;
  shortFa: string;
  defaultPct: number;
  minPct: number;
}

export const STEP_COLUMNS: readonly StepColumnSpec[] = [
  { id: 'equipment', labelFa: 'نام تجهیزات', shortFa: 'تجهیزات', defaultPct: 11, minPct: 6 },
  { id: 'date', labelFa: 'تاریخ (شروع و پایان)', shortFa: 'تاریخ', defaultPct: 13, minPct: 8 },
  { id: 'description', labelFa: 'شرح عملیات', shortFa: 'شرح عملیات', defaultPct: 33, minPct: 15 },
  { id: 'results', labelFa: 'ثبت نتایج', shortFa: 'ثبت نتایج', defaultPct: 16, minPct: 8 },
  { id: 'finalAdjustment', labelFa: 'تنظیم نهایی', shortFa: 'تنظیم نهایی', defaultPct: 12, minPct: 6 },
  { id: 'operator', labelFa: 'نام و امضاء اپراتور', shortFa: 'امضاء', defaultPct: 15, minPct: 7 },
] as const;

export const DEFAULT_STEP_COLUMN_WIDTHS: StepColumnWidths = [11, 13, 33, 16, 12, 15];
export const MIN_STEP_COLUMN_WIDTHS: StepColumnWidths = [6, 8, 15, 8, 6, 7];

const round1 = (n: number) => Math.round(n * 10) / 10;

export function sameStepColumnWidths(a: StepColumnWidths, b: StepColumnWidths): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 0.05);
}

export function isDefaultStepColumnWidths(widths: StepColumnWidths): boolean {
  return sameStepColumnWidths(widths, DEFAULT_STEP_COLUMN_WIDTHS);
}

/**
 * Ensures 6 valid percentages that respect every column's safe minimum and sum to exactly 100.
 */
export function normalizeStepColumnWidths(input: readonly number[]): StepColumnWidths {
  if (input.length !== 6) return [...DEFAULT_STEP_COLUMN_WIDTHS];
  const raw = input.map((v, i) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : DEFAULT_STEP_COLUMN_WIDTHS[i]
  );
  const sum = raw.reduce((a, b) => a + b, 0) || 100;
  const scaled = raw.map((v) => (v / sum) * 100);

  // Clamp columns below their minimum, taking the deficit proportionally from columns with slack
  const out = [...scaled];
  for (let pass = 0; pass < 4; pass++) {
    let deficit = 0;
    for (let i = 0; i < 6; i++) {
      if (out[i] < MIN_STEP_COLUMN_WIDTHS[i]) {
        deficit += MIN_STEP_COLUMN_WIDTHS[i] - out[i];
        out[i] = MIN_STEP_COLUMN_WIDTHS[i];
      }
    }
    if (deficit <= 0.001) break;
    const slackTotal = out.reduce((acc, v, i) => acc + Math.max(0, v - MIN_STEP_COLUMN_WIDTHS[i]), 0);
    if (slackTotal <= 0.001) return [...DEFAULT_STEP_COLUMN_WIDTHS];
    for (let i = 0; i < 6; i++) {
      const slack = Math.max(0, out[i] - MIN_STEP_COLUMN_WIDTHS[i]);
      if (slack > 0) out[i] -= (slack / slackTotal) * deficit;
    }
  }

  // Round to 0.1% and absorb any rounding remainder on the widest column (never breaking minimums)
  const rounded = out.map(round1);
  const diff = round1(100 - rounded.reduce((a, b) => a + b, 0));
  if (diff !== 0) {
    let target = 2; // Operation Description by default
    let maxVal = -1;
    for (let i = 0; i < 6; i++) {
      if (rounded[i] + diff >= MIN_STEP_COLUMN_WIDTHS[i] && rounded[i] > maxVal) {
        maxVal = rounded[i];
        target = i;
      }
    }
    rounded[target] = round1(rounded[target] + diff);
  }
  return rounded as StepColumnWidths;
}

/**
 * Moves the border between RTL column `rightIndex` (to the right) and `rightIndex + 1` (to the left).
 * The right column gets `newRightWidth` percent and the left column gets the remainder of their pair,
 * clamped so neither column falls below its safe minimum.
 */
export function moveStepColumnBorder(
  widths: StepColumnWidths,
  rightIndex: number,
  newRightWidth: number
): StepColumnWidths {
  if (rightIndex < 0 || rightIndex >= 5) return widths;
  const pair = round1(widths[rightIndex] + widths[rightIndex + 1]);
  const minRight = MIN_STEP_COLUMN_WIDTHS[rightIndex];
  const minLeft = MIN_STEP_COLUMN_WIDTHS[rightIndex + 1];
  const clampedRight = round1(Math.min(Math.max(newRightWidth, minRight), pair - minLeft));
  const clampedLeft = round1(pair - clampedRight);
  const next = [...widths] as StepColumnWidths;
  next[rightIndex] = clampedRight;
  next[rightIndex + 1] = clampedLeft;
  return next;
}

/**
 * Expands the 6 logical ruler widths into the 7 HTML `<col>` widths of the Manufacturing Steps table,
 * splitting «تاریخ» evenly into Start Time and End Time.
 */
export function leafStepColumnWidths(widths: StepColumnWidths): [number, number, number, number, number, number, number] {
  const halfDate = round1(widths[1] / 2);
  const otherHalfDate = round1(widths[1] - halfDate);
  return [widths[0], halfDate, otherHalfDate, widths[2], widths[3], widths[4], widths[5]];
}

/**
 * Effective custom widths for a 1-based Manufacturing Steps page (`chunkIndex`).
 * Returns `undefined` when the page should keep the untouched standard layout (zero snapshot drift).
 */
export function effectiveStepColumnWidths(
  config: StepColumnWidthsConfig | undefined,
  chunkIndex: number | undefined
): StepColumnWidths | undefined {
  if (!config) return undefined;
  const pageKey = chunkIndex !== undefined && chunkIndex >= 1 ? String(chunkIndex) : undefined;
  const pageWidths = pageKey ? config.byPage?.[pageKey] : undefined;
  if (pageWidths) return pageWidths;
  return config.default;
}

/** Removes redundant entries equal to the inherited/standard widths; returns undefined when empty. */
export function pruneStepColumnWidths(
  config: StepColumnWidthsConfig | undefined
): StepColumnWidthsConfig | undefined {
  if (!config) return undefined;
  const def =
    config.default && !isDefaultStepColumnWidths(config.default)
      ? normalizeStepColumnWidths(config.default)
      : undefined;
  const inherited = def ?? DEFAULT_STEP_COLUMN_WIDTHS;

  const byPage: Record<string, StepColumnWidths> = {};
  if (config.byPage) {
    for (const [k, v] of Object.entries(config.byPage)) {
      if (!/^[1-9]\d{0,2}$/.test(k)) continue;
      const norm = normalizeStepColumnWidths(v);
      if (!sameStepColumnWidths(norm, inherited)) {
        byPage[k] = norm;
      }
    }
  }
  const hasPages = Object.keys(byPage).length > 0;
  if (!def && !hasPages) return undefined;
  return {
    ...(def ? { default: def } : {}),
    ...(hasPages ? { byPage } : {}),
  };
}

export type StepColumnScope = 'ALL' | string; // 'ALL' or 1-based chunkIndex string like "1", "2"

/** Updates widths for either all steps pages ('ALL') or one specific page ("1", "2", ...). */
export function setStepColumnWidthsForScope(
  config: StepColumnWidthsConfig | undefined,
  scope: StepColumnScope,
  widths: StepColumnWidths
): StepColumnWidthsConfig | undefined {
  const norm = normalizeStepColumnWidths(widths);
  if (scope === 'ALL') {
    return pruneStepColumnWidths({
      ...(config ?? {}),
      default: norm,
    });
  }
  return pruneStepColumnWidths({
    ...(config ?? {}),
    byPage: {
      ...(config?.byPage ?? {}),
      [scope]: norm,
    },
  });
}

/** Resets widths for either the whole product ('ALL') or a single page override. */
export function resetStepColumnWidthsForScope(
  config: StepColumnWidthsConfig | undefined,
  scope: StepColumnScope
): StepColumnWidthsConfig | undefined {
  if (!config) return undefined;
  if (scope === 'ALL') return undefined;
  if (!config.byPage || !(scope in config.byPage)) return pruneStepColumnWidths(config);
  const { [scope]: _removed, ...rest } = config.byPage;
  return pruneStepColumnWidths({
    ...(config.default ? { default: config.default } : {}),
    ...(Object.keys(rest).length ? { byPage: rest } : {}),
  });
}

/** Applies the given widths as the product-wide default and clears per-page exceptions. */
export function applyStepColumnWidthsToAll(widths: StepColumnWidths): StepColumnWidthsConfig | undefined {
  return pruneStepColumnWidths({ default: normalizeStepColumnWidths(widths) });
}

export function isStepColumnScopeCustomized(
  config: StepColumnWidthsConfig | undefined,
  scope: StepColumnScope
): boolean {
  if (!config) return false;
  if (scope === 'ALL') return Boolean(config.default) || Boolean(config.byPage && Object.keys(config.byPage).length > 0);
  return Boolean(config.byPage?.[scope]);
}

export function customStepColumnSummary(config: StepColumnWidthsConfig | undefined): {
  hasDefault: boolean;
  pageCount: number;
} {
  return {
    hasDefault: Boolean(config?.default),
    pageCount: config?.byPage ? Object.keys(config.byPage).length : 0,
  };
}
