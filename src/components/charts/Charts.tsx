import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Table2, BarChart3, ChartBar, ChartPie, ChevronDown, ChevronUp, ListTree } from 'lucide-react';
import { toPersianDigits } from '../../utils/pagination';
import { categoryLine, chartSummary } from '../../domain/chartSummary';
import { ViewPanel } from '../ui/MotionPanel';
import { EmptyState } from '../ui/EmptyState';

/**
 * Charts of the report pages, drawn in SVG (no chart library). Right to left like the page: the
 * first category sits on the right. Thin marks, 2px gaps, rounded data ends, a recessive grid, a
 * hover tooltip, a legend for two or more series and a table view for every chart. Each chart is
 * named for screen readers by a one-line summary, and its categories are walked with the arrow
 * keys: focus shows (and announces) what hover shows, and Enter opens what a click opens.
 */

/** Categorical colours in fixed order (validated: CVD-safe adjacent pairs, light surface) */
export const SERIES_COLORS = [
  'var(--color-chart-series-1)',
  'var(--color-chart-series-2)',
  'var(--color-chart-series-3)',
  'var(--color-chart-series-4)',
  'var(--color-chart-series-5)',
  'var(--color-chart-series-6)',
  'var(--color-chart-series-7)',
];
/** Status colour for values outside an allowed range; always with a label */
export const CRITICAL = 'var(--color-red-700)';
/** Status colour for figures that need attention (amber 700); always with a label */
export const WARNING = 'var(--color-amber-700)';
/** Colour of what is finished and only kept for the record (slate 400) */
export const MUTED = 'var(--color-chart-muted)';
/**
 * Status fills for marks (bars, segments) that sit side by side: the dataviz reference status
 * steps, far enough apart for every reader (the text-weight WARNING and CRITICAL above are too
 * close to each other as neighbouring fills). Always shown with an icon and a label.
 */
export const STATUS_FILL = { warning: 'var(--color-amber-500)', critical: 'var(--color-red-600)' } as const;
/**
 * Ordered steps (lifecycle, age bands, request status) in one blue, light to dark; what is finished
 * and only kept for the record in gray. Validated with the dataviz palette validator (--ordinal).
 */
export const STEP_BLUES = [
  'var(--color-chart-blue-1)',
  'var(--color-chart-blue-2)',
  'var(--color-chart-series-1)',
  'var(--color-chart-blue-4)',
  'var(--color-chart-blue-5)',
] as const;
export const STATUS_BLUES = [
  'var(--color-chart-blue-1)',
  'var(--color-chart-blue-3)',
  'var(--color-chart-blue-4)',
] as const;

export interface Series {
  key: string;
  label: string;
  color: string;
  values: Array<number | null>;
}

const fmt = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : toPersianDigits(Number(n.toFixed(digits)));

/** The figures each chart has drawn in this visit: a chart draws itself in only the first time it shows them */
const drawnFigures = new Set<string>();
/**
 * Whether the chart draws itself in (index.css, «draw-*»): true the first time these figures are
 * shown in this visit, false when the page is opened again with the same figures.
 */
function useDrawIn(figures: unknown): boolean {
  const key = JSON.stringify(figures);
  const seen = useRef<{ key: string; draw: boolean } | null>(null);
  if (seen.current?.key !== key) seen.current = { key, draw: !drawnFigures.has(key) };
  useEffect(() => {
    drawnFigures.add(key);
  }, [key]);
  return seen.current.draw;
}

/** A round axis maximum and its ticks */
function niceScale(max: number, ticks = 4): { max: number; step: number } {
  if (max <= 0) return { max: ticks, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return { max: step * ticks, step };
}

/** The axis of a count: whole-number ticks (1, 2, 5, 10 × a power of ten), at most four of them */
export function niceCountScale(max: number): { max: number; step: number } {
  const peak = Math.max(1, Math.ceil(max));
  const raw = peak / Math.min(4, peak);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw);
  return { max: Math.ceil(peak / step) * step, step };
}

export function Legend({ items }: { items: Array<{ label: string; color: string; ring?: boolean }> }) {
  if (items.length < 2) return null;
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600" aria-label="راهنما">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <span
            className="w-2.5 h-2.5 rounded-sm"
            style={{ background: i.ring ? 'var(--color-chart-surface)' : i.color, boxShadow: i.ring ? `inset 0 0 0 2px ${i.color}` : undefined }}
          />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Title, legend, the chart or its table, and an optional drill-down list under it */
export function ChartCard({
  title,
  subtitle,
  hint,
  legend,
  table,
  children,
  footer,
  className = '',
  empty,
  emptyHint,
  emptyIcon,
  actions,
  headerExtra,
  headingLevel = 'h3',
  maxRows,
  expanded: controlledExpanded,
  onToggleExpanded,
  selectedRow,
  sidePanel,
  mainColClassName = 'lg:col-span-6',
  sideColClassName = 'lg:col-span-6',
}: {
  title: string;
  subtitle?: React.ReactNode;
  /** How to use the chart on screen (left out of print) */
  hint?: string;
  legend?: Array<{ label: string; color: string; ring?: boolean }>;
  table: {
    headers: string[];
    rows: Array<Array<string | number | null>>;
    /** Opens what clicking the same mark in the chart opens (e.g. the batches of a month) */
    onRow?: (row: number) => void;
  };
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** Nothing to draw: shows a unified empty state inside the card */
  empty?: string;
  /** Short explanation of why no data is present or how to populate it */
  emptyHint?: React.ReactNode;
  emptyIcon?: React.ComponentType<{ className?: string }>;
  /** Controls of the chart beside the title (e.g. its range) */
  actions?: React.ReactNode;
  /** Persistent controls shown below the header in both chart and table views (e.g. tabs, summary line) */
  headerExtra?: React.ReactNode;
  /** Semantic heading level so standalone cards keep a valid outline under h1 */
  headingLevel?: 'h2' | 'h3';
  /** Limits visible table rows on screen and adds a show more/less toggle instead of a cramped scroll box */
  maxRows?: number;
  /** Optional controlled expansion state shared with the chart view */
  expanded?: boolean;
  onToggleExpanded?: () => void;
  /** Highlights the row currently opened in the drill-down panel */
  selectedRow?: number | null;
  /** Optional side-by-side detail panel (desktop: beside chart/table, mobile: below) */
  sidePanel?: React.ReactNode;
  mainColClassName?: string;
  sideColClassName?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  const [localExpanded, setLocalExpanded] = useState(false);
  const titleId = useId();
  const Heading = headingLevel;
  const isExpanded = controlledExpanded ?? localExpanded;
  const toggleExpanded = onToggleExpanded ?? (() => setLocalExpanded((v) => !v));
  const hasMoreRows = maxRows !== undefined && table.rows.length > maxRows;
  const hiddenRowCount = hasMoreRows ? table.rows.length - maxRows! : 0;

  if (empty)
    return (
      <section className={`card p-4 flex flex-col gap-2 break-inside-avoid ${className}`} aria-labelledby={titleId}>
        <header>
          <Heading id={titleId} className={headingLevel === 'h2' ? 'text-base font-bold text-slate-900' : 'text-sm font-bold text-slate-900'}>
            {title}
          </Heading>
          {subtitle && <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>}
        </header>
        <EmptyState compact icon={emptyIcon} title={empty} hint={emptyHint} className="flex-1 my-auto" />
      </section>
    );

  const primaryContent = (
    <>
      {legend && !asTable && <Legend items={legend} />}
      <AnimatePresence mode="wait" initial={false}>
        {asTable ? (
          <ViewPanel panelKey="table" className="space-y-2">
            <div className={`overflow-x-auto ${maxRows === undefined ? 'max-h-80' : ''}`}>
              <table className="table-ui text-xs">
                <thead className="sticky top-0 z-10">
                  <tr>
                    {table.headers.map((h) => (
                      <th key={h} scope="col" className="text-start">
                        {h}
                      </th>
                    ))}
                    {table.onRow && <th scope="col" aria-label="فهرست بچ‌ها" />}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, r) => {
                    const isSelected = selectedRow === r;
                    const hiddenOnScreen = hasMoreRows && !isExpanded && r >= maxRows!;
                    return (
                      <tr
                        key={r}
                        aria-selected={table.onRow ? isSelected : undefined}
                        className={`${hiddenOnScreen ? 'hidden print:table-row' : ''} ${isSelected ? 'bg-brand-50/70' : ''}`}
                      >
                        {row.map((c, i) => (
                          <td key={i} className={`p-2 ${typeof c === 'number' ? 'font-mono-num' : ''} ${isSelected && i === 0 ? 'font-semibold text-brand-900' : ''}`}>
                            {typeof c === 'number' ? fmt(c, Number.isInteger(c) ? 0 : 1) : c ?? '—'}
                          </td>
                        ))}
                        {table.onRow && (
                          <td className="p-1 text-end">
                            <button
                              type="button"
                              onClick={() => table.onRow!(r)}
                              aria-pressed={isSelected}
                              className={`btn btn-sm whitespace-nowrap ${isSelected ? 'btn-secondary text-brand-800 border-brand-200' : 'btn-ghost'}`}
                              aria-label={`فهرست بچ‌های ${row[0] ?? ''}`}
                            >
                              <ListTree className="w-3.5 h-3.5" aria-hidden="true" />
                              بچ‌ها
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {hasMoreRows && (
              <button
                type="button"
                onClick={toggleExpanded}
                aria-expanded={isExpanded}
                className="no-print touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline cursor-pointer px-1 py-1"
              >
                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
                {isExpanded ? 'نمایش کمتر' : `نمایش بیشتر (${toPersianDigits(hiddenRowCount)} مورد دیگر)`}
              </button>
            )}
          </ViewPanel>
        ) : (
          <ViewPanel panelKey="chart" className="space-y-3">
            {children}
          </ViewPanel>
        )}
      </AnimatePresence>
    </>
  );

  return (
    <section className={`card p-4 space-y-3 break-inside-avoid ${className}`} aria-labelledby={titleId}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <Heading id={titleId} className={headingLevel === 'h2' ? 'text-base font-bold text-slate-900' : 'text-sm font-bold text-slate-900'}>
            {title}
          </Heading>
          {subtitle && <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>}
          {hint && <p className="no-print text-xs text-slate-600 mt-0.5">{hint}</p>}
        </div>
        {actions}
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="btn btn-sm btn-ghost no-print pointer-coarse:min-h-11 pointer-coarse:min-w-11 shrink-0 whitespace-nowrap"
          aria-pressed={asTable}
          aria-label={asTable ? `نمایش ${title} به صورت نمودار` : `نمایش ${title} به صورت جدول`}
          title={asTable ? 'نمایش نمودار' : 'نمایش جدول'}
        >
          {asTable ? <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" /> : <Table2 className="w-3.5 h-3.5" aria-hidden="true" />}
          {asTable ? 'نمودار' : 'جدول'}
        </button>
      </header>
      {headerExtra}
      {sidePanel ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className={`${mainColClassName} min-w-0 space-y-3`}>{primaryContent}</div>
          <div className={`${sideColClassName} min-w-0 border-t border-slate-100 pt-4 lg:border-t-0 lg:pt-0 lg:border-s lg:ps-5`}>
            {sidePanel}
          </div>
        </div>
      ) : (
        primaryContent
      )}
      {footer}
    </section>
  );
}

/** Width of a chart on A4 paper (the printable width less the card's padding), in CSS pixels */
const PRINT_WIDTH = 680;

/**
 * Width of the chart box in pixels, so text and marks keep their size at any width. Before
 * printing, charts are redrawn at the paper's width (synchronously, so the print uses them) and
 * measured again afterwards.
 */
function useBoxWidth(fallback = 640) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, Math.round(el.getBoundingClientRect().width)));
    measure();
    const beforePrint = () => flushSync(() => setWidth(PRINT_WIDTH));
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', measure);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', measure);
    };
  }, []);
  return [ref, width] as const;
}

const PAD = { top: 10, right: 34, bottom: 26, left: 8 };

export interface TipRow {
  label: string;
  color: string;
  value: string;
  /** Left out of the tooltip and of what is read out (zero of many series) */
  empty?: boolean;
}
export interface Tip {
  title: string;
  rows: TipRow[];
  note?: string;
}

/**
 * Keyboard and screen reader access to the categories of a chart (marks laid out right to left):
 * the box takes focus, the arrow keys move between categories, Enter selects, and the category in
 * focus is announced.
 */
function useCategoryKeys(count: number, hover: number | null, setHover: (i: number | null) => void, onSelect?: (i: number) => void, start?: number | null) {
  return {
    tabIndex: count > 0 ? 0 : -1,
    onFocus: (e: React.FocusEvent) => {
      if (e.target === e.currentTarget && hover === null && count > 0) setHover(start ?? 0);
    },
    onBlur: () => setHover(null),
    onKeyDown: (e: React.KeyboardEvent) => {
      const at = hover ?? -1;
      const go = (i: number) => {
        e.preventDefault();
        setHover(Math.max(0, Math.min(count - 1, i)));
      };
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') go(at + 1);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') go(at - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(count - 1);
      else if ((e.key === 'Enter' || e.key === ' ') && onSelect && hover !== null) {
        e.preventDefault();
        onSelect(hover);
      } else if (e.key === 'Escape') setHover(null);
    },
  };
}

const keyHint = (select: boolean, opens = 'فهرست بچ‌ها') => `با کلیدهای جهت مرور کنید${select ? `، Enter ${opens} را باز می‌کند` : ''}.`;
const BOX = 'relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2';

/** Shared frame: y grid with its labels on the right, x labels under the categories (right to left) */
function Frame({
  categories,
  height,
  yMax,
  yStep,
  unit = '',
  children,
  hover,
  onHover,
  onSelect,
  selected,
  tooltip,
  summary,
}: {
  categories: string[];
  height: number;
  yMax: number;
  yStep: number;
  unit?: string;
  children: (x: (i: number) => number, y: (v: number) => number, band: number) => React.ReactNode;
  hover: number | null;
  onHover: (i: number | null) => void;
  onSelect?: (i: number) => void;
  selected?: number | null;
  tooltip: (i: number) => Tip;
  /** What a screen reader reads for the whole chart */
  summary: string;
}) {
  const [box, W] = useBoxWidth();
  const keys = useCategoryKeys(categories.length, hover, onHover, onSelect, selected);
  const plotW = W - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, categories.length);
  const x = (i: number) => W - PAD.right - band * (i + 0.5);
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const ticks = Array.from({ length: Math.round(yMax / yStep) + 1 }, (_, k) => k * yStep);
  // Long series: label every few months, fewer on a narrow chart
  const every = Math.ceil(categories.length / Math.max(3, Math.floor(plotW / 64)));
  const tip = hover !== null ? tooltip(hover) : null;
  return (
    <div ref={box} className={BOX} onMouseLeave={() => onHover(null)} role="group" aria-label={`${summary}. ${keyHint(!!onSelect)}`} {...keys}>
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full h-auto" aria-hidden="true">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--color-chart-muted)' : 'var(--color-chart-grid)'} strokeWidth={1} />
            <text x={W - PAD.right + 6} y={y(t) + 3.5} fontSize={12} fill="var(--color-chart-axis-text)" textAnchor="start">
              {toPersianDigits(Number(t.toFixed(2)))}
              {unit}
            </text>
          </g>
        ))}
        {hover !== null && <rect x={x(hover) - band / 2} y={PAD.top} width={band} height={plotH} fill="var(--color-chart-ink)" opacity={0.04} />}
        {children(x, y, band)}
        {categories.map((c, i) =>
          i % every === 0 ? (
            <text key={c + i} x={x(i)} y={height - 8} fontSize={12} fill="var(--color-chart-axis-text)" textAnchor="middle">
              {c}
            </text>
          ) : null
        )}
        {categories.map((c, i) => (
          <rect
            key={`hit-${i}`}
            x={x(i) - band / 2}
            y={PAD.top}
            width={band}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => onHover(i)}
            onClick={onSelect ? () => onSelect(i) : undefined}
            style={{ cursor: onSelect ? 'pointer' : 'default' }}
          />
        ))}
      </svg>
      {tip && hover !== null && (
        <div
          className="no-print pointer-events-none absolute top-1 z-10 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: `${Math.min(70, Math.max(2, (x(hover) / W) * 100 - 14))}%` }}
        >
          <TooltipRows tip={tip} />
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {tip ? `${categoryLine(tip.title, tip.rows)}${tip.note ? `، ${tip.note}` : ''}` : ''}
      </p>
    </div>
  );
}

const TooltipRows = ({ tip }: { tip: Tip }) => {
  const rows = tip.rows.filter((r) => !r.empty);
  return (
    <div className="space-y-0.5">
      <div className="font-bold text-slate-800">{tip.title}</div>
      {rows.length === 0 && <div className="text-slate-600">بدون مورد</div>}
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-1.5 text-slate-600">
          <span className="w-2 h-2 rounded-sm" style={{ background: r.color }} />
          <span>{r.label}:</span>
          <span className="font-mono-num font-bold text-slate-900">{r.value}</span>
        </div>
      ))}
      {tip.note && <div className="text-slate-600">{tip.note}</div>}
    </div>
  );
};

const isEmpty = (series: Series[]) => series.every((s) => s.values.every((v) => !v));

/** What a chart shows when the period has nothing for it */
export const NoData = ({
  text = 'در این دوره موردی ثبت نشده است.',
  hint,
  icon = BarChart3,
}: {
  text?: string;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) => (
  <EmptyState
    compact
    icon={icon}
    title={text}
    hint={hint}
    className="rounded-lg bg-slate-50/70"
  />
);

/** Path of a bar whose data end (top) is rounded and whose base is square */
const barPath = (x: number, y: number, w: number, h: number, r = 4) => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
};

/** Columns per category: stacked (parts of a total) or side by side (series compared) */
export function ColumnChart({
  categories,
  series,
  stacked = false,
  height = 230,
  unit = '',
  onSelect,
  selected,
  summable = true,
  emptyText,
  emptyHint,
}: {
  categories: string[];
  series: Series[];
  stacked?: boolean;
  height?: number;
  unit?: string;
  onSelect?: (i: number) => void;
  selected?: number | null;
  /** False for averages, whose sum means nothing */
  summable?: boolean;
  /** Said instead of empty axes when nothing was recorded */
  emptyText?: string;
  emptyHint?: React.ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const draw = useDrawIn(['column', categories, series.map((s) => s.values)]);
  if (isEmpty(series)) return <NoData text={emptyText} hint={emptyHint} />;
  const totals = categories.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const peak = stacked ? Math.max(0, ...totals) : Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
  // Counts have whole-number ticks; averages (not summable) may have fractions
  const { max, step } = summable ? niceCountScale(peak) : niceScale(peak);
  // With many series, a zero says nothing; with one or two it is the answer
  const hideZero = series.length > 2;
  return (
    <Frame
      categories={categories}
      height={height}
      yMax={max}
      yStep={step}
      unit={unit}
      hover={hover}
      onHover={setHover}
      onSelect={onSelect}
      selected={selected}
      summary={chartSummary({ categories, series, unit, stacked, summable })}
      tooltip={(i) => ({
        title: categories[i] + (stacked && series.length > 1 ? ` — جمع ${fmt(totals[i])}` : ''),
        rows: series.map((s) => ({ label: s.label, color: s.color, value: `${fmt(s.values[i], 1)}${unit}`, empty: hideZero && !s.values[i] })),
      })}
    >
      {(x, y, band) => {
        const groupW = Math.min(band * 0.7, stacked ? 30 : 16 * series.length + 2 * (series.length - 1));
        const barW = stacked ? groupW : (groupW - 2 * (series.length - 1)) / series.length;
        return categories.map((_, i) => {
          let base = 0;
          const dim = selected !== undefined && selected !== null && selected !== i;
          return (
            <g key={i} opacity={dim ? 0.35 : 1} className={draw ? 'draw-rise' : undefined} style={{ '--i': i } as React.CSSProperties}>
              {series.map((s, k) => {
                const v = s.values[i] ?? 0;
                if (v <= 0) return null;
                if (stacked) {
                  const top = y(base + v);
                  const h = y(base) - top - (base > 0 ? 2 : 0);
                  base += v;
                  const isTop = series.slice(k + 1).every((n) => (n.values[i] ?? 0) <= 0);
                  return isTop ? (
                    <path key={s.key} d={barPath(x(i) - barW / 2, top, barW, Math.max(1, h))} fill={s.color} />
                  ) : (
                    <rect key={s.key} x={x(i) - barW / 2} y={top} width={barW} height={Math.max(1, h)} fill={s.color} />
                  );
                }
                // Side by side, first series on the right
                const left = x(i) + groupW / 2 - (k + 1) * barW - k * 2;
                return <path key={s.key} d={barPath(left, y(v), barW, y(0) - y(v))} fill={s.color} />;
              })}
            </g>
          );
        });
      }}
    </Frame>
  );
}

/** A smooth line through the points (Catmull-Rom as cubic Béziers), never above the top or below the floor */
function smoothPath(points: Array<[number, number]>, top: number, floor: number): string {
  if (points.length < 2) return points.length ? `M${points[0][0]},${points[0][1]}` : '';
  const clamp = (v: number) => Math.min(floor, Math.max(top, v));
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[Math.max(0, i - 1)];
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const [x3, y3] = points[Math.min(points.length - 1, i + 2)];
    d += ` C${x1 + (x2 - x0) / 6},${clamp(y1 + (y2 - y0) / 6)} ${x2 - (x3 - x1) / 6},${clamp(y2 - (y3 - y1) / 6)} ${x2},${y2}`;
  }
  return d;
}

/**
 * Lines over the categories; a missing value breaks the line. A category marked weak (a rate over
 * too few cases to trust) gets a hollow point, and its note says why. As an `area` (one series, a
 * trend over time) the line is smooth with a soft fill under it, light columns mark the categories,
 * and one value (the latest) can be written beside its point.
 */
export function LineChart({
  categories,
  series,
  height = 230,
  unit = '',
  yMax,
  weak,
  notes,
  emptyText,
  emptyHint,
  area = false,
  callout,
}: {
  categories: string[];
  series: Series[];
  height?: number;
  unit?: string;
  yMax?: number;
  weak?: boolean[];
  /** A line under the values in the tooltip of each category */
  notes?: string[];
  emptyText?: string;
  emptyHint?: React.ReactNode;
  area?: boolean;
  /** With `area`: words beside the point of one category (e.g. the latest: «۱۲ بچ») */
  callout?: { index: number; text: string };
}) {
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId();
  const draw = useDrawIn(['line', categories, series.map((s) => s.values)]);
  // A rate of zero is a value; only a series with no value at all is empty
  if (series.every((s) => s.values.every((v) => v === null))) return <NoData text={emptyText} hint={emptyHint} />;
  const peak = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const { max, step } = niceScale(yMax ?? peak);
  return (
    <Frame
      categories={categories}
      height={height}
      yMax={max}
      yStep={step}
      unit={unit}
      hover={hover}
      onHover={setHover}
      summary={chartSummary({ categories, series, unit, summable: false })}
      tooltip={(i) => ({
        title: categories[i],
        rows: series.map((s) => ({ label: s.label, color: s.color, value: s.values[i] === null ? '—' : `${fmt(s.values[i], 1)}${unit}` })),
        note: notes?.[i],
      })}
    >
      {(x, y) =>
        area ? (
          series.slice(0, 1).map((s) => {
            const points = s.values.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)] as [number, number]]));
            const line = smoothPath(points, y(max), y(0));
            const last = points[points.length - 1];
            const marked = callout && s.values[callout.index] !== null ? ([x(callout.index), y(s.values[callout.index]!)] as [number, number]) : null;
            const text = marked ? callout!.text : null;
            const textW = text ? text.length * 7 + 26 : 0;
            return (
              <g key={s.key}>
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                {categories.map((_, i) => (
                  <line key={i} x1={x(i)} x2={x(i)} y1={y(max)} y2={y(0)} stroke="var(--color-chart-grid-subtle)" strokeWidth={1} />
                ))}
                {points.length > 1 && (
                  <path d={`${line} L${last[0]},${y(0)} L${points[0][0]},${y(0)} Z`} fill={`url(#${gradientId})`} className={draw ? 'draw-fade' : undefined} />
                )}
                <path d={line} pathLength={1} fill="none" stroke={s.color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" className={draw ? 'draw-line' : undefined} />
                {s.values.map((v, i) =>
                  v === null ? null : (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={hover === i ? 6.5 : 5}
                      fill={s.color}
                      stroke="var(--color-chart-surface)"
                      strokeWidth={2.5}
                      className={draw ? 'draw-pop' : undefined}
                      style={{ '--i': i } as React.CSSProperties}
                    />
                  )
                )}
                {text && marked && (() => {
                  // Place the callout beside its point, choosing the inner side so it stays clear of the dot and chart edge
                  const onLeft = marked[0] < textW + 14;
                  const cx = onLeft ? marked[0] + textW / 2 + 10 : Math.max(textW / 2 + 2, marked[0] - textW / 2 - 10);
                  const cy = Math.max(16, marked[1] - 20);
                  return (
                    <g className={draw ? 'draw-fade' : undefined} transform={`translate(${cx},${cy})`}>
                      <rect x={-textW / 2} y={-14} width={textW} height={28} rx={14} fill="var(--color-chart-surface)" stroke="var(--color-chart-border)" filter="drop-shadow(0 2px 4px rgb(15 23 42 / 0.12))" />
                      <circle cx={textW / 2 - 12} cy={0} r={3.5} fill={s.color} />
                      <text x={textW / 2 - 22} y={4.5} fontSize={13} fontWeight={700} fill="var(--color-chart-ink)" textAnchor="start" direction="rtl">
                        {text}
                      </text>
                    </g>
                  );
                })()}
              </g>
            );
          })
        ) : series.map((s) => {
          const segments: string[] = [];
          let current = '';
          s.values.forEach((v, i) => {
            if (v === null) {
              if (current) segments.push(current);
              current = '';
            } else current += `${current ? 'L' : 'M'}${x(i)},${y(v)} `;
          });
          if (current) segments.push(current);
          return (
            <g key={s.key}>
              {segments.map((d, k) => (
                <path key={k} d={d} pathLength={1} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={draw ? 'draw-line' : undefined} />
              ))}
              {s.values.map((v, i) =>
                v === null ? null : weak?.[i] ? (
                  <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 4} fill="var(--color-chart-surface)" stroke={s.color} strokeWidth={2} className={draw ? 'draw-pop' : undefined} style={{ '--i': i } as React.CSSProperties} />
                ) : (
                  <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 4} fill={s.color} stroke="var(--color-chart-surface)" strokeWidth={2} className={draw ? 'draw-pop' : undefined} style={{ '--i': i } as React.CSSProperties} />
                )
              )}
            </g>
          );
        })
      }
    </Frame>
  );
}

/** Yield of each batch over time against the allowed range (a band); points outside it in the status colour */
export function YieldChart({
  points,
  min,
  max,
  dayLabel,
  height = 240,
}: {
  points: Array<{ batchNo: string; day: number; yieldPercent: number; outOfRange: boolean }>;
  min: number | null;
  max: number | null;
  dayLabel: (day: number) => string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useBoxWidth();
  const keys = useCategoryKeys(points.length, hover, setHover);
  const values = points.map((p) => p.yieldPercent);
  const lo = Math.floor(Math.min(...values, min ?? Infinity, 100) / 5) * 5 - 5;
  const hi = Math.ceil(Math.max(...values, max ?? -Infinity, 100) / 5) * 5 + 5;
  const plotW = W - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const days = points.map((p) => p.day);
  const d0 = Math.min(...days);
  const d1 = Math.max(...days);
  // Right to left: the earliest batch on the right
  const x = (d: number) => (d1 === d0 ? W - PAD.right - plotW / 2 : W - PAD.right - ((d - d0) / (d1 - d0)) * (plotW - 24) - 12);
  const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const tickValues = Array.from({ length: 5 }, (_, k) => lo + k * ((hi - lo) / 4));
  const outside = points.filter((p) => p.outOfRange).length;
  const summary = `${toPersianDigits(points.length)} بچ، ${toPersianDigits(outside)} خارج از محدوده؛ کمترین ${fmt(Math.min(...values), 1)}٪ و بیشترین ${fmt(Math.max(...values), 1)}٪${
    min !== null && max !== null ? `؛ محدودهٔ مجاز ${fmt(min)}٪ تا ${fmt(max)}٪` : ''
  }`;
  const at = hover !== null ? points[hover] : null;
  return (
    <div ref={box} className={BOX} onMouseLeave={() => setHover(null)} role="group" aria-label={`${summary}. ${keyHint(false)}`} {...keys}>
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full h-auto" aria-hidden="true">
        {tickValues.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-chart-grid)" />
            <text x={W - PAD.right + 6} y={y(t) + 3.5} fontSize={12} fill="var(--color-chart-axis-text)">
              {toPersianDigits(Math.round(t))}٪
            </text>
          </g>
        ))}
        {min !== null && max !== null && (
          <rect x={PAD.left} width={plotW} y={y(max)} height={y(min) - y(max)} fill="var(--color-chart-series-3)" opacity={0.12} />
        )}
        {[min, max].map((v, k) =>
          v === null ? null : (
            <line key={k} x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--color-chart-series-3)" strokeWidth={1} strokeDasharray="4 3" />
          )
        )}
        <path
          d={points.map((p, i) => `${i ? 'L' : 'M'}${x(p.day)},${y(p.yieldPercent)}`).join(' ')}
          fill="none"
          stroke="var(--color-chart-muted)"
          strokeWidth={1}
        />
        {points.map((p, i) => (
          <g key={p.batchNo + i} onMouseEnter={() => setHover(i)}>
            <circle cx={x(p.day)} cy={y(p.yieldPercent)} r={10} fill="transparent" />
            <circle
              cx={x(p.day)}
              cy={y(p.yieldPercent)}
              r={hover === i ? 5.5 : 4.5}
              fill={p.outOfRange ? CRITICAL : SERIES_COLORS[0]}
              stroke="var(--color-chart-surface)"
              strokeWidth={2}
            />
          </g>
        ))}
        {[points[0], points[points.length - 1]].map((p, k) =>
          p ? (
            <text key={k} x={x(p.day)} y={height - 8} fontSize={12} fill="var(--color-chart-axis-text)" textAnchor="middle">
              {dayLabel(p.day)}
            </text>
          ) : null
        )}
      </svg>
      {at && (
        <div
          className="no-print pointer-events-none absolute top-1 z-10 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: `${Math.min(70, Math.max(2, (x(at.day) / W) * 100 - 14))}%` }}
        >
          <div className="font-bold font-mono-num" dir="ltr">
            {at.batchNo}
          </div>
          <div className="text-slate-600">
            {dayLabel(at.day)}، راندمان <span className="font-mono-num font-bold text-slate-900">{fmt(at.yieldPercent, 1)}٪</span>
            {at.outOfRange && <span className="text-red-700 font-bold">، خارج از محدوده</span>}
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {at ? `بچ ${at.batchNo}، ${dayLabel(at.day)}، راندمان ${fmt(at.yieldPercent, 1)}٪${at.outOfRange ? '، خارج از محدوده' : ''}` : ''}
      </p>
    </div>
  );
}

/**
 * More than one month has something: a monthly chart says more than its total. With a single
 * month, the chart is one bar (dataviz: then the number is the chart).
 */
export const hasTrend = (values: Array<number | null>) => values.filter((v) => (v ?? 0) > 0).length >= 2;

/**
 * Horizontal bars of consecutive parts (stages of one route) per category, on one scale: the
 * length is the whole route, each part its share; a 2px gap between parts. The legend is the
 * card's; every value is also in the card's table.
 */
export function StackedBars({
  items,
  parts,
  unit = '',
  emptyText,
  emptyHint,
}: {
  items: Array<{ key: string; label: string; values: Array<number | null>; note?: string }>;
  parts: Array<{ label: string; color: string }>;
  unit?: string;
  emptyText?: string;
  emptyHint?: React.ReactNode;
}) {
  const totals = items.map((i) => i.values.reduce<number>((n, v) => n + (v ?? 0), 0));
  const peak = Math.max(0, ...totals);
  if (!peak) return <NoData text={emptyText} hint={emptyHint} />;
  return (
    <ul className="space-y-2">
      {items.map((item, r) => {
        const said = parts.map((p, k) => `${p.label} ${fmt(item.values[k], 1)}${unit}`).join('، ');
        return (
          <li
            key={item.key}
            className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2 text-xs"
            aria-label={`${item.label}: ${said}؛ جمع ${fmt(totals[r], 1)}${unit}${item.note ? `، ${item.note}` : ''}`}
          >
            <span className="truncate text-slate-700">{item.label}</span>
            <span className="flex gap-0.5 h-3" dir="rtl" aria-hidden="true">
              {parts.map((p, k) => {
                const v = item.values[k] ?? 0;
                if (v <= 0) return null;
                return (
                  <span
                    key={p.label}
                    className="h-full min-w-1 first:rounded-r last:rounded-l"
                    style={{ width: `${(v / peak) * 100}%`, background: p.color }}
                    title={`${p.label}: ${fmt(v, 1)}${unit}`}
                  />
                );
              })}
            </span>
            <span className="text-end min-w-16">
              <span className="font-mono-num font-bold text-slate-900">
                {fmt(totals[r], 1)}
                {unit}
              </span>
              {item.note && <span className="block text-slate-600">{item.note}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Horizontal bars for a ranked list (labels on the right, bars growing leftwards) */
export function BarList({
  items,
  unit = '',
  color = SERIES_COLORS[0],
  onSelect,
  selectLabel = 'فهرست بچ‌ها',
  selectedKey,
  maxItems,
  expanded: controlledExpanded,
  onToggleExpanded,
}: {
  items: Array<{ key: string; label: string; value: number | null; note?: string; color?: string }>;
  unit?: string;
  color?: string;
  onSelect?: (key: string) => void;
  /** What a click on a row opens, for screen readers */
  selectLabel?: string;
  selectedKey?: string | null;
  maxItems?: number;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const peak = useMemo(() => Math.max(1, ...items.map((i) => i.value ?? 0)), [items]);
  const draw = useDrawIn(['bars', items.map((i) => [i.key, i.value])]);
  const isExpanded = controlledExpanded ?? localExpanded;
  const toggleExpanded = onToggleExpanded ?? (() => setLocalExpanded((v) => !v));
  const hasMore = maxItems !== undefined && items.length > maxItems;
  const hiddenCount = hasMore ? items.length - maxItems! : 0;
  const row = 'w-full grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] items-center gap-2 px-2 py-1.5 text-xs text-start rounded-md transition-colors';
  const body = (i: (typeof items)[number], n: number, isSelected: boolean) => (
    <>
      <span className={`truncate ${isSelected ? 'font-semibold text-brand-900' : 'text-slate-700'}`}>{i.label}</span>
      <span className="h-3 rounded-l bg-slate-100 overflow-hidden flex justify-start" dir="rtl" aria-hidden="true">
        <span
          className={`h-full rounded-l ${draw ? 'draw-grow' : ''}`}
          style={{ width: `${((i.value ?? 0) / peak) * 100}%`, background: i.color ?? color, '--i': n } as React.CSSProperties}
        />
      </span>
      <span className={`font-mono-num font-bold min-w-10 text-end ${isSelected ? 'text-brand-900' : 'text-slate-900'}`}>
        {fmt(i.value, 1)}
        {unit}
      </span>
    </>
  );
  return (
    <div className="space-y-2">
      <ul className="space-y-1">
        {items.map((i, n) => {
          const isSelected = selectedKey === i.key;
          const hiddenOnScreen = hasMore && !isExpanded && n >= maxItems!;
          return (
            <li key={i.key} className={hiddenOnScreen ? 'hidden print:block' : ''}>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(i.key)}
                  aria-pressed={isSelected}
                  className={`${row} cursor-pointer ${isSelected ? 'bg-brand-50/80 ring-1 ring-inset ring-brand-200/80' : 'hover:bg-slate-50'}`}
                  title={i.note}
                >
                  {body(i, n, isSelected)}
                  <span className="sr-only">{i.note ? `، ${i.note}` : ''}؛ {selectLabel}</span>
                </button>
              ) : (
                <div className={row} title={i.note}>
                  {body(i, n, false)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <button
          type="button"
          onClick={toggleExpanded}
          aria-expanded={isExpanded}
          className="no-print touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline cursor-pointer px-2 py-1"
        >
          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
          {isExpanded ? 'نمایش کمتر' : `نمایش بیشتر (${toPersianDigits(hiddenCount)} مورد دیگر)`}
        </button>
      )}
    </div>
  );
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
  /** Shown under the label in the legend and the tooltip (e.g. «۳ دیرکرد») */
  note?: string;
  /** A status part (a status colour): its icon goes with its label, so colour never says it alone */
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}

/** Path of one part of a ring, clockwise from angle a0 to a1 (radians, 0 at the top) */
function ringSlice(a0: number, a1: number, outer: number, inner: number, c = 50) {
  const pt = (a: number, r: number) => `${c + r * Math.sin(a)},${c - r * Math.cos(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(a0, outer)} A${outer},${outer} 0 ${large} 1 ${pt(a1, outer)} L${pt(a1, inner)} A${inner},${inner} 0 ${large} 0 ${pt(a0, inner)} Z`;
}

/** The ring, in its 100-unit box: a slim band, and how far a part under the pointer thickens */
const RING_OUTER = 47;
const RING_INNER = 37;
const RING_POP = 3;

/**
 * Parts of one whole as a slim ring, with the whole in its centre and a legend laid out as a
 * table (colour, name, count, share), so no figure is written twice. For a few parts that do not overlap (at most five or six), where the whole itself
 * matters; to compare the parts with each other, bars read better. Hover or the arrow keys
 * thicken a part, fade the others, put it in the centre and mark its legend row; when the legend stands
 * beside the ring and the part faces it, a line in the part's colour joins the two (a part
 * across the ring gets none: its line would have to go round the ring). A click opens the part.
 */
export function DonutChart({
  segments,
  onSelect,
  centerLabel,
  centerValue,
  size = 176,
  emptyText,
  emptyHint,
  summaryTitle,
}: {
  segments: Segment[];
  onSelect?: (key: string) => void;
  /** What the whole is, under the total in the centre (e.g. «بایگانی‌شده») */
  centerLabel: string;
  /** Shown in the centre instead of the sum (null hides a total already shown beside the chart) */
  centerValue?: string | null;
  size?: number;
  emptyText?: string;
  emptyHint?: React.ReactNode;
  summaryTitle: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = segments.reduce((n, s) => n + s.value, 0);
  const draw = useDrawIn(['ring', segments.map((s) => [s.key, s.value])]);
  const maskId = useId();
  const keys = useCategoryKeys(segments.length, hover, setHover, onSelect ? (i) => { if (segments[i].value > 0) onSelect(segments[i].key); } : undefined);
  const boxRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const [lead, setLead] = useState<{ d: string; from: [number, number]; to: [number, number]; color: string } | null>(null);
  // Where the line leaves each part (radians clockwise from the top): its point nearest the legend,
  // which stands to the left of the ring (3π/2), kept a little inside its ends
  const anchors = useMemo(() => {
    let at = 0;
    return segments.map((s) => {
      const a0 = total ? (at / total) * 2 * Math.PI : 0;
      at += s.value;
      const a1 = total ? (at / total) * 2 * Math.PI : 0;
      const inset = Math.min(0.15, (a1 - a0) / 2);
      return Math.min(Math.max((3 * Math.PI) / 2, a0 + inset), a1 - inset);
    });
  }, [segments, total]);
  useLayoutEffect(() => {
    const box = boxRef.current?.getBoundingClientRect();
    const ring = ringRef.current?.getBoundingClientRect();
    const row = hover !== null ? rowRefs.current[hover]?.getBoundingClientRect() : undefined;
    const part = hover !== null ? segments[hover] : undefined;
    const ex = hover !== null ? Math.sin(anchors[hover]) : 0;
    // Only with the legend beside the ring (on a phone it goes under it) and the part facing it
    if (!box || !ring || !row || !part?.value || row.right > ring.left - 8 || ex > -0.35) {
      setLead(null);
      return;
    }
    const ey = -Math.cos(anchors[hover!]);
    const k = ring.width / 100;
    const cx = ring.left - box.left + ring.width / 2;
    const cy = ring.top - box.top + ring.height / 2;
    const r0 = (RING_OUTER + RING_POP + 0.5) * k;
    const x0 = cx + ex * r0;
    const y0 = cy + ey * r0;
    const x1 = cx + ex * (r0 + 10);
    const y1 = cy + ey * (r0 + 10);
    const endX = row.right - box.left + 2;
    const endY = row.top - box.top + row.height / 2;
    // Out of the part, across to the gap between ring and legend, then along to the row: from a
    // point outside the ring and left of its centre, a line further left never meets the ring
    const gapX = Math.min(x1, (ring.left - box.left + endX) / 2);
    setLead({ d: `M${x0} ${y0}L${x1} ${y1}L${gapX} ${y1}L${gapX} ${endY}L${endX} ${endY}`, from: [x0, y0], to: [endX, endY], color: part.color });
  }, [hover, segments, anchors]);
  if (!total) return <NoData text={emptyText} hint={emptyHint} icon={ChartPie} />;
  const pct = (v: number) => `${fmt((v / total) * 100, 0)}٪`;
  const summary = `${summaryTitle}: ${segments.map((s) => `${s.label} ${fmt(s.value)}`).join('، ')}؛ جمع ${fmt(total)}`;
  const tip = hover !== null ? segments[hover] : null;
  // The 2px surface gap between parts, in the ring's own units
  const gap = (2 * 100) / size;
  let at = 0;
  const arcs = segments.map((s, i) => {
    const a0 = (at / total) * 2 * Math.PI;
    at += s.value;
    return { s, i, a0, a1: (at / total) * 2 * Math.PI };
  });
  return (
    <div ref={boxRef} className="relative flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
      <div
        ref={ringRef}
        className={`${BOX} shrink-0 rounded-full`}
        style={{ width: size, height: size }}
        role="group"
        aria-label={`${summary}. ${keyHint(!!onSelect, 'فهرست آن بخش')}`}
        onMouseLeave={() => setHover(null)}
        {...keys}
      >
        <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible" aria-hidden="true">
          {/* Drawing in: the ring is uncovered clockwise from the top */}
          {draw && (
            <mask id={maskId} maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120">
              <circle cx={50} cy={50} r={42} fill="none" stroke="#fff" strokeWidth={24} pathLength={1} transform="rotate(-90 50 50)" className="draw-line draw-sweep" />
            </mask>
          )}
          <g mask={draw ? `url(#${maskId})` : undefined}>
          {arcs
            .filter((a) => a.s.value > 0)
            .map(({ s, i, a0, a1 }) => {
              const on = hover === i;
              const outer = on ? RING_OUTER + RING_POP : RING_OUTER;
              const props = {
                fill: s.color,
                stroke: 'var(--color-chart-surface)',
                strokeWidth: gap,
                strokeLinejoin: 'round' as const,
              };
              return (
                <g
                  key={s.key}
                  onMouseEnter={() => setHover(i)}
                  onClick={onSelect ? () => onSelect(s.key) : undefined}
                  className="transition-opacity duration-150 motion-reduce:transition-none"
                  style={{ cursor: onSelect ? 'pointer' : 'default', opacity: hover !== null && !on ? 0.3 : 1 }}
                >
                  {/* A whole ring of one part: two halves, as one arc cannot close on itself */}
                  {a1 - a0 >= 2 * Math.PI - 1e-6 ? (
                    <>
                      <path d={ringSlice(0, Math.PI, outer, RING_INNER)} {...props} stroke="none" />
                      <path d={ringSlice(Math.PI, 2 * Math.PI, outer, RING_INNER)} {...props} stroke="none" />
                    </>
                  ) : (
                    <path d={ringSlice(a0, a1, outer, RING_INNER)} {...props} />
                  )}
                </g>
              );
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-center px-[17%]" aria-hidden="true">
          {tip ? (
            <>
              <span className="max-w-full text-xs text-slate-600 leading-tight line-clamp-2">{tip.label}</span>
              <span className="text-2xl font-bold font-mono-num leading-none text-slate-900">{fmt(tip.value)}</span>
              <span className="text-xs font-mono-num text-slate-600">{pct(tip.value)}</span>
            </>
          ) : (
            <>
              {centerValue !== null && <span className="text-2xl font-bold font-mono-num leading-none text-slate-900">{centerValue ?? fmt(total)}</span>}
              <span className="text-xs text-slate-600 leading-tight line-clamp-2">{centerLabel}</span>
            </>
          )}
        </div>
        <p className="sr-only" aria-live="polite">
          {tip ? `${tip.label}: ${fmt(tip.value)}، ${pct(tip.value)}${tip.note ? `، ${tip.note}` : ''}` : ''}
        </p>
      </div>
      <ul className="min-w-52 max-w-80 flex-1 divide-y divide-slate-100 text-xs" aria-hidden="true">
        {segments.map((s, i) => (
          <li
            key={s.key}
            ref={(el) => {
              rowRefs.current[i] = el;
            }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onClick={onSelect && s.value > 0 ? () => onSelect(s.key) : undefined}
            className={`grid grid-cols-[0.625rem_minmax(0,1fr)_auto_2.75rem] items-center gap-x-2 rounded px-1.5 py-1.5 transition-opacity duration-150 motion-reduce:transition-none ${onSelect && s.value > 0 ? 'cursor-pointer hover:bg-slate-50' : ''} ${hover === i ? 'bg-slate-100' : ''} ${hover !== null && hover !== i ? 'opacity-50' : ''}`}
          >
            {/* An empty part stays listed, faded and without a share, so the list keeps its order */}
            <span className={`w-2.5 h-2.5 rounded-sm ${s.value ? '' : 'opacity-35'}`} style={{ background: s.color }} />
            <span className={`min-w-0 ${s.value ? 'text-slate-700' : 'text-slate-600'}`}>
              {s.icon && <s.icon className="inline w-3.5 h-3.5 -mt-0.5 ms-1 text-slate-600" aria-hidden="true" />}
              {s.label}
              {s.note && <span className="block text-amber-800 font-semibold">{s.note}</span>}
            </span>
            <span className={`font-mono-num text-end ${s.value ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{fmt(s.value)}</span>
            <span className="font-mono-num text-end text-slate-600">{s.value > 0 ? pct(s.value) : '—'}</span>
          </li>
        ))}
      </ul>
      {lead && (
        <svg className="pointer-events-none absolute inset-0 w-full h-full overflow-visible" aria-hidden="true">
          <path d={lead.d} fill="none" stroke={lead.color} strokeWidth={1.5} strokeLinejoin="round" />
          <circle cx={lead.from[0]} cy={lead.from[1]} r={2.5} fill={lead.color} />
          <circle cx={lead.to[0]} cy={lead.to[1]} r={2.5} fill={lead.color} />
        </svg>
      )}
    </div>
  );
}

export type ChartForm = 'donut' | 'bars';

/** Shows the same parts as a ring or as ranked bars: the ring for the whole, the bars to compare the parts */
export function ChartToggle({ value, onChange }: { value: ChartForm; onChange: (form: ChartForm) => void }) {
  const thumbId = useId();
  const option = (form: ChartForm, label: string, Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>) => {
    const active = value === form;
    return (
      <button
        type="button"
        onClick={() => onChange(form)}
        aria-pressed={active}
        title={label}
        aria-label={label}
        className={`relative touch-hit grid place-items-center w-7 h-7 rounded-md cursor-pointer transition-colors duration-150 ${active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'}`}
      >
        {active && (
          <motion.span
            layoutId={thumbId}
            transition={{ type: 'spring', stiffness: 450, damping: 35 }}
            className="absolute inset-0 rounded-md bg-white shadow-sm ring-1 ring-slate-200"
            aria-hidden="true"
          />
        )}
        <Icon className="relative w-4 h-4" aria-hidden="true" />
      </button>
    );
  };
  return (
    <div className="no-print inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5" role="group" aria-label="شکل نمودار">
      {option('donut', 'نمودار دونات', ChartPie)}
      {option('bars', 'نمودار میله‌ای', ChartBar)}
    </div>
  );
}
