import React, { useCallback, useState } from 'react';
import {
  clampSplitPct,
  DEFAULT_EDITOR_SPLIT_PCT,
  MAX_EDITOR_SPLIT_PCT,
  MIN_EDITOR_SPLIT_PCT,
} from '../../domain/stepEditorHelpers';
import { toPersianDigits } from '../../utils/pagination';

const STORAGE_KEY = 'ebpr.editor.splitPct';

/** Persisted percentage width of the editor column in split-pane mode (shared across both editors) */
export function useEditorSplitRatio(defaultPct = DEFAULT_EDITOR_SPLIT_PCT) {
  const [splitPct, setSplitPctState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved !== null) return clampSplitPct(Number(saved));
    } catch {
      // Storage unavailable
    }
    return clampSplitPct(defaultPct);
  });

  const setSplitPct = useCallback((next: number, persist = true) => {
    const clamped = clampSplitPct(next);
    setSplitPctState(clamped);
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, String(clamped));
      } catch {
        // Storage unavailable
      }
    }
  }, []);

  const resetSplitPct = useCallback(() => setSplitPct(defaultPct, true), [defaultPct, setSplitPct]);

  return { splitPct, setSplitPct, resetSplitPct };
}

interface SplitResizerProps {
  /** Container wrapping both panes, used to calculate percentage width while dragging */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Visual side of the screen occupied by the editor pane ('right' in LineWorkspace, 'left' in ImportPageEditor) */
  editorSide: 'right' | 'left';
  value: number;
  onChange: (nextPct: number, persist?: boolean) => void;
  onReset: () => void;
  className?: string;
}

/**
 * Accessible vertical splitter between the editor column and the A4 preview column.
 * Supports pointer drag, keyboard arrow nudging, and double-click to reset to the balanced ratio.
 */
export const SplitResizer: React.FC<SplitResizerProps> = ({
  containerRef,
  editorSide,
  value,
  onChange,
  onReset,
  className = '',
}) => {
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setDragging(true);

    const rect = container.getBoundingClientRect();
    let latestPct = value;

    const computePct = (clientX: number) => {
      if (rect.width <= 0) return value;
      const px = editorSide === 'right' ? rect.right - clientX : clientX - rect.left;
      return clampSplitPct((px / rect.width) * 100);
    };

    const onMove = (ev: PointerEvent) => {
      latestPct = computePct(ev.clientX);
      onChange(latestPct, false);
    };

    const onUp = () => {
      setDragging(false);
      onChange(latestPct, true);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('lostpointercapture', onUp);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('lostpointercapture', onUp);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 5 : 2;
    if (e.key === 'Home') {
      e.preventDefault();
      onChange(MIN_EDITOR_SPLIT_PCT, true);
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      onChange(MAX_EDITOR_SPLIT_PCT, true);
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      // Moving divider left widens a right-side editor and narrows a left-side editor
      const moveLeft = e.key === 'ArrowLeft';
      const delta = editorSide === 'right' ? (moveLeft ? step : -step) : (moveLeft ? -step : step);
      onChange(value + delta, true);
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="تغییر عرض پنل ویرایشگر و پیش‌نمایش؛ بکشید یا دابل‌کلیک برای بازگشت به اندازهٔ متعادل"
      aria-valuemin={MIN_EDITOR_SPLIT_PCT}
      aria-valuemax={MAX_EDITOR_SPLIT_PCT}
      aria-valuenow={Math.round(value)}
      aria-valuetext={`${toPersianDigits(Math.round(value))} درصد عرض ویرایشگر`}
      tabIndex={0}
      title="برای تغییر عرض پنل بکشید (دابل‌کلیک: بازگشت به اندازهٔ متعادل)"
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={`group relative z-20 shrink-0 w-3 pointer-coarse:w-5 cursor-col-resize select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${className}`}
    >
      <span
        className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-colors ${
          dragging ? 'w-0.5 bg-brand-600' : 'bg-slate-200 group-hover:w-0.5 group-hover:bg-brand-500 group-focus-visible:bg-brand-600'
        }`}
      />
      <span
        aria-hidden="true"
        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-8 rounded-full transition-colors ${
          dragging ? 'bg-brand-600' : 'bg-slate-300/90 group-hover:bg-brand-500'
        }`}
      />
    </div>
  );
};
