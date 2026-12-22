import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Columns3, CopyCheck, RotateCcw } from 'lucide-react';
import type { RenderedBprPage, StepColumnWidths, StepColumnWidthsConfig } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import {
  applyStepColumnWidthsToAll,
  customStepColumnSummary,
  DEFAULT_STEP_COLUMN_WIDTHS,
  effectiveStepColumnWidths,
  isStepColumnScopeCustomized,
  leafStepColumnWidths,
  MIN_STEP_COLUMN_WIDTHS,
  moveStepColumnBorder,
  resetStepColumnWidthsForScope,
  setStepColumnWidthsForScope,
  STEP_COLUMNS,
  type StepColumnScope,
} from '../domain/stepColumns';

interface StepColumnRulerProps {
  config: StepColumnWidthsConfig | undefined;
  stepPages: RenderedBprPage[];
  openStepId: string | null;
  onChange: (next: StepColumnWidthsConfig | undefined, ownStep?: boolean) => void;
}

/**
 * Interactive 6-column RTL width ruler for the Manufacturing Steps table (Form 5-1).
 * Mirrors the drag-and-keyboard border interaction of StepTableEditor, allowing users
 * to tune widths either across all steps pages or independently for any individual page.
 */
export const StepColumnRuler: React.FC<StepColumnRulerProps> = ({
  config,
  stepPages,
  openStepId,
  onChange,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [scope, setScope] = useState<StepColumnScope>('ALL');
  const rulerRef = useRef<HTMLDivElement>(null);

  const validPageKeys = new Set(
    stepPages
      .map((p) => p.chunkIndex)
      .filter((n): n is number => typeof n === 'number' && n >= 1)
      .map(String)
  );
  const activeScope: StepColumnScope = scope === 'ALL' || validPageKeys.has(scope) ? scope : 'ALL';

  const activeWidths: StepColumnWidths =
    activeScope === 'ALL'
      ? (config?.default ?? DEFAULT_STEP_COLUMN_WIDTHS)
      : (effectiveStepColumnWidths(config, Number(activeScope)) ?? DEFAULT_STEP_COLUMN_WIDTHS);

  const leafWidths = leafStepColumnWidths(activeWidths);
  const summary = customStepColumnSummary(config);
  const isCustomized = isStepColumnScopeCustomized(config, activeScope);

  const openStepPage = openStepId
    ? stepPages.find((p) => p.stepsChunk?.steps.some((s) => s.id === openStepId))
    : undefined;
  const openStepScope = openStepPage?.chunkIndex ? String(openStepPage.chunkIndex) : undefined;

  const statusText = (() => {
    if (!summary.hasDefault && summary.pageCount === 0) return 'پیش‌فرض';
    if (summary.hasDefault && summary.pageCount > 0) {
      return `سفارشی (کل + ${toPersianDigits(summary.pageCount)} صفحه)`;
    }
    if (summary.hasDefault) return 'سفارشی (همهٔ صفحات)';
    return `سفارشی (${toPersianDigits(summary.pageCount)} صفحه)`;
  })();

  const dragBorder = (rightIndex: number) => (e: React.PointerEvent<HTMLSpanElement>) => {
    const ruler = rulerRef.current;
    if (!ruler) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const total = ruler.getBoundingClientRect();
    if (total.width <= 0) return;

    const startWidths = activeWidths;
    const pctBefore = startWidths.slice(0, rightIndex).reduce((acc, v) => acc + v, 0);
    // In RTL, column `rightIndex` starts at `rightEdge` and expands leftward as pointer moves left
    const rightEdge = total.right - (pctBefore / 100) * total.width;
    let firstMove = true;

    const move = (ev: PointerEvent) => {
      const nextRightWidth = ((rightEdge - ev.clientX) / total.width) * 100;
      const nextWidths = moveStepColumnBorder(startWidths, rightIndex, nextRightWidth);
      onChange(setStepColumnWidthsForScope(config, activeScope, nextWidths), firstMove);
      firstMove = false;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const nudgeBorder = (rightIndex: number) => (e: React.KeyboardEvent<HTMLSpanElement>) => {
    // In RTL, moving the border left widens the right column; moving it right narrows it
    const delta = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const step = e.shiftKey ? delta * 2 : delta;
    const nextWidths = moveStepColumnBorder(activeWidths, rightIndex, activeWidths[rightIndex] + step);
    onChange(setStepColumnWidthsForScope(config, activeScope, nextWidths), true);
  };

  return (
    <div className="rounded-lg border border-brand-200 bg-brand-50/40">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 text-xs text-start cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      >
        <span className="inline-flex items-center gap-1.5 font-bold text-brand-900">
          <Columns3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          عرض ستون‌های جدول روش ساخت
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            className={`rounded-lg px-1.5 py-0.5 ui-caption font-semibold ${
              summary.hasDefault || summary.pageCount > 0
                ? 'bg-brand-100 text-brand-900'
                : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            {statusText}
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-slate-600" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-600" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-brand-200/70 text-xs">
          {/* Scope selector: all steps pages or a specific page */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="text-slate-700 font-semibold whitespace-nowrap">محدودهٔ اعمال:</span>
              <select
                value={activeScope}
                onChange={(e) => setScope(e.target.value)}
                aria-label="انتخاب صفحهٔ روش ساخت برای تنظیم عرض ستون‌ها"
                className="field min-w-0 flex-1 max-w-sm h-8 py-0 text-xs bg-white"
              >
                <option value="ALL">
                  همهٔ صفحات روش ساخت (پیش‌فرض محصول){config?.default ? ' • سفارشی' : ''}
                </option>
                {stepPages.map((p) => {
                  const key = String(p.chunkIndex ?? 1);
                  const hasOverride = Boolean(config?.byPage?.[key]);
                  const section = p.stepsChunk?.sectionTitleFa?.trim();
                  return (
                    <option key={key} value={key}>
                      صفحهٔ {toPersianDigits(p.chunkIndex ?? 1)} روش ساخت (برگهٔ {toPersianDigits(p.pageNumber)})
                      {section ? ` — ${section.slice(0, 28)}` : ''}
                      {hasOverride ? ' • سفارشی' : ''}
                    </option>
                  );
                })}
              </select>
            </label>

            {openStepScope && openStepScope !== activeScope && (
              <button
                type="button"
                onClick={() => setScope(openStepScope)}
                className="btn btn-sm btn-ghost h-8 px-2 text-xs text-brand-800"
              >
                انتخاب صفحهٔ مرحلهٔ باز (صفحهٔ {toPersianDigits(Number(openStepScope))})
              </button>
            )}
          </div>

          {/* 6-column RTL interactive ruler */}
          <div className="overflow-x-auto pb-0.5">
            <div className="min-w-[26rem]">
              <div
                ref={rulerRef}
                dir="rtl"
                aria-label="خط‌کش تغییر عرض ستون‌های جدول روش ساخت"
                className="relative flex h-12 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 select-none"
              >
                {STEP_COLUMNS.map((col, i) => {
                  const w = activeWidths[i];
                  const tooltip =
                    col.id === 'date'
                      ? `${col.labelFa}: ${toPersianDigits(Math.round(w))}٪ (زمان شروع ${toPersianDigits(leafWidths[1])}٪ + زمان پایان ${toPersianDigits(leafWidths[2])}٪)`
                      : `${col.labelFa}: ${toPersianDigits(Math.round(w))}٪ (حداقل ${toPersianDigits(col.minPct)}٪)`;
                  return (
                    <div
                      key={col.id}
                      title={tooltip}
                      style={{ width: `${w}%` }}
                      className={`relative flex flex-col items-center justify-center px-1 text-center border-s border-dashed border-slate-300 first:border-s-0 min-w-0 ${
                        col.id === 'results' ? 'bg-brand-50/50' : ''
                      }`}
                    >
                      <span className="w-full truncate font-semibold text-slate-800 leading-tight">
                        {col.shortFa}
                      </span>
                      <span className="font-mono-num text-xs text-slate-600 leading-tight">
                        {toPersianDigits(Math.round(w))}٪
                      </span>
                      {i < STEP_COLUMNS.length - 1 && (
                        <span
                          role="separator"
                          aria-orientation="vertical"
                          aria-valuenow={Math.round(w)}
                          aria-valuemin={MIN_STEP_COLUMN_WIDTHS[i]}
                          aria-valuemax={Math.round(w + activeWidths[i + 1] - MIN_STEP_COLUMN_WIDTHS[i + 1])}
                          aria-label={`مرز بین ${col.labelFa} و ${STEP_COLUMNS[i + 1].labelFa}؛ با کشیدن یا کلیدهای چپ و راست عرض را تغییر دهید`}
                          tabIndex={0}
                          onPointerDown={dragBorder(i)}
                          onKeyDown={nudgeBorder(i)}
                          className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-col-resize z-10 outline-none group focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
                        >
                          <span className="absolute inset-y-1 left-1/2 -translate-x-1/2 w-1 rounded bg-slate-300 group-hover:bg-brand-600 group-focus-visible:bg-brand-600" />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Help caption & quick actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              مرز میان ستون‌ها را بکشید؛ ستون «تاریخ» به‌طور مساوی میان زمان شروع و پایان (هرکدام{' '}
              <span className="font-mono-num">{toPersianDigits(leafWidths[1])}٪</span>) تقسیم می‌شود.
              {activeScope === 'ALL' && summary.pageCount > 0 && (
                <> ({toPersianDigits(summary.pageCount)} صفحه تنظیم اختصاصی دارند.)</>
              )}
              {activeScope !== 'ALL' && !isCustomized && ' (در حال ارث‌بری از پیش‌فرض محصول)'}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeScope !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onChange(applyStepColumnWidthsToAll(activeWidths), true)}
                  className="btn btn-sm btn-ghost h-7 px-2 text-xs text-brand-800"
                  title="این عرض ستون‌ها روی همهٔ صفحات روش ساخت اعمال شود"
                >
                  <CopyCheck className="w-3.5 h-3.5" />
                  اعمال روی همهٔ صفحات
                </button>
              )}
              {isCustomized && (
                <button
                  type="button"
                  onClick={() => onChange(resetStepColumnWidthsForScope(config, activeScope), true)}
                  className="btn btn-sm btn-ghost h-7 px-2 text-xs text-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {activeScope === 'ALL' ? 'بازگشت همه به پیش‌فرض' : 'بازگشت این صفحه به پیش‌فرض'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
