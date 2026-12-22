import React, { memo, useCallback } from 'react';
import { GripVertical, MoreHorizontal, NotebookPen, Table2 } from 'lucide-react';
import type { ManufacturingStep } from '../../types/bpr';
import { referenceValue, resolveDescription } from '../../domain/recipe';
import { toPersianDigits } from '../../utils/pagination';
import { plainText, richText } from '../../utils/richText';
import { Menu, type MenuGroup } from '../ui/Menu';
import type { useRowDrag } from '../ui/useRowDrag';

/** Where a dragged row will go: a line above the row (or below the last one) */
export function DropLine({ end = false }: { end?: boolean }) {
  return (
    <span className={`pointer-events-none absolute inset-x-0 ${end ? '-bottom-px' : '-top-px'} z-10 h-0.5 bg-brand-600`} aria-hidden="true">
      <span className="absolute -start-1 -top-1 w-2.5 h-2.5 rounded-full bg-brand-600" />
    </span>
  );
}

export const MENU_TRIGGER_CLASS = 'grid place-items-center w-7 h-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 cursor-pointer';
export const GRIP_CLASS = 'grid place-items-center w-5 h-7 pointer-coarse:min-h-11 pointer-coarse:w-7 shrink-0 rounded text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-grab active:cursor-grabbing';

export interface ClosedStepRowProps {
  step: ManufacturingStep;
  idx: number;
  sameEquipmentAbove: boolean;
  panel: boolean;
  added: boolean;
  changed: boolean;
  hasProblem: boolean;
  dragEnabled: boolean;
  lineBefore: boolean;
  lineEnd: boolean;
  onOpen: (id: string) => void;
  moveStepsRef: React.RefObject<ReturnType<typeof useRowDrag>>;
  stepMenuRef: React.RefObject<(step: ManufacturingStep, idx: number) => MenuGroup[]>;
}

/**
 * Memoized collapsed manufacturing step row. Unchanged closed rows skip re-rendering (and skip
 * richText formatting and menu allocation) when another step is opened or edited.
 */
export const ClosedStepRow = memo(function ClosedStepRow({
  step,
  idx,
  sameEquipmentAbove,
  panel,
  added,
  changed,
  hasProblem,
  dragEnabled,
  lineBefore,
  lineEnd,
  onOpen,
  moveStepsRef,
  stepMenuRef,
}: ClosedStepRowProps) {
  const values = step.measurements.flatMap((m) =>
    m.parameter
      ? [`${m.parameter.label} = ${referenceValue(m.parameter)} ${m.parameter.unit}`.trim()]
      : m.finalAdjustment && !/^[-–—\s]*$/.test(m.finalAdjustment)
        ? [plainText(m.finalAdjustment)]
        : []
  );
  const grid = step.chart?.grid;
  const what = step.chart
    ? `${step.chart.title || 'جدول'}${grid ? ` (${toPersianDigits(grid.rows.length)} ردیف × ${toPersianDigits(grid.widths.length)} ستون)` : ''}`
    : resolveDescription(step).trim()
      ? richText(resolveDescription(step))
      : '—';
  const markClass = added ? 'border-s-2 border-s-emerald-600 bg-emerald-50/30' : changed ? 'border-s-2 border-s-amber-500 bg-amber-50/35' : '';
  const getMenu = useCallback(() => stepMenuRef.current(step, idx), [stepMenuRef, step, idx]);

  return (
    <>
      {step.sectionTitleFa?.trim() && (
        <div className="flex items-center gap-2 px-3 pt-3 pb-1 text-xs font-bold text-slate-600" aria-hidden="true">
          <span>{step.sectionTitleFa}</span>
          {step.sectionTitleEn && <span className="font-normal text-slate-500" dir="ltr">{step.sectionTitleEn}</span>}
          <span className="h-px flex-1 bg-slate-100" />
        </div>
      )}
      <div
        data-row-id={step.id}
        onDragOver={dragEnabled ? (e) => moveStepsRef.current.row(idx).onDragOver(e) : undefined}
        onDrop={dragEnabled ? (e) => moveStepsRef.current.row(idx).onDrop(e) : undefined}
        onKeyDown={dragEnabled ? (e) => moveStepsRef.current.row(idx).onKeyDown(e) : undefined}
        className={`relative scroll-mt-28 flex gap-2 text-xs items-center px-2.5 py-1 bg-white hover:bg-slate-50/70 ${panel ? 'flex-wrap' : ''} ${markClass}`}
      >
        {dragEnabled && lineBefore && <DropLine />}
        {dragEnabled && lineEnd && <DropLine end />}
        <span
          draggable={dragEnabled}
          onDragStart={dragEnabled ? (e) => moveStepsRef.current.handle(idx).onDragStart(e) : undefined}
          onDragEnd={dragEnabled ? () => moveStepsRef.current.handle(idx).onDragEnd() : undefined}
          className={dragEnabled ? GRIP_CLASS : 'grid place-items-center w-5 h-7 shrink-0 rounded text-slate-200 cursor-not-allowed'}
          title={dragEnabled ? 'برای جابه‌جایی بکشید (یا Alt+↑ / Alt+↓ در ردیف)' : 'هنگام فعال بودن فیلتر، جابه‌جایی ردیف غیرفعال است'}
          aria-hidden="true"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </span>
        <div className="w-6 flex flex-col items-center gap-1">
          <span className={`font-mono-num ${hasProblem ? 'font-bold text-amber-800' : 'text-slate-500'}`}>{toPersianDigits(idx + 1)}</span>
        </div>
        {(added || changed) && (
          <span className={`chip shrink-0 ${added ? 'chip-success' : 'chip-warning'}`}>
            {added ? 'تازه' : 'تغییر کرده'}
          </span>
        )}
        <button
          type="button"
          onClick={() => onOpen(step.id)}
          aria-expanded={false}
          className={`flex-1 min-w-0 grid ${panel ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[8.5rem_minmax(0,1fr)_auto]'} items-center gap-3 text-start rounded-md px-1 py-1 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand-600`}
        >
          <span className="sr-only">باز کردن مرحلهٔ {toPersianDigits(idx + 1)}: </span>
          <span className={`truncate ${panel ? 'hidden' : ''} ${sameEquipmentAbove ? 'text-slate-500' : 'text-slate-600'}`}>
            {step.remarksRow ? (
              <span className="inline-flex items-center gap-1">
                <NotebookPen className="w-3.5 h-3.5" aria-hidden="true" />
                ردیف توضیحات
              </span>
            ) : step.chart ? (
              <span className="inline-flex items-center gap-1">
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                جدول
              </span>
            ) : sameEquipmentAbove ? (
              '↳ همان تجهیز'
            ) : (
              step.equipmentName || '—'
            )}
          </span>
          <span className="truncate ui-caption text-slate-900">{what}</span>
          <span className="flex items-center gap-1.5">
            {values.slice(0, 2).map((v, i) => (
              <span key={i} className="max-w-48 truncate rounded bg-slate-100 px-1.5 font-mono-num ui-caption text-slate-700" dir="auto">
                {v}
              </span>
            ))}
            {values.length > 2 && <span className="ui-caption text-slate-500">+{toPersianDigits(values.length - 2)}</span>}
            {step.critical && <span className="rounded-md border border-slate-300 px-1.5 ui-caption text-slate-700">بحرانی</span>}
            {step.forceNewPage && <span className="rounded-md border border-slate-300 px-1.5 ui-caption text-slate-700">صفحهٔ جدید</span>}
          </span>
        </button>
        <div className="flex items-center gap-1">
          <Menu
            trigger={<MoreHorizontal className="w-4 h-4" />}
            triggerClassName={MENU_TRIGGER_CLASS}
            triggerLabel={`کارهای مرحلهٔ ${toPersianDigits(idx + 1)}`}
            align="left"
            floating
            width="w-72"
            groups={getMenu}
          />
        </div>
      </div>
    </>
  );
});
