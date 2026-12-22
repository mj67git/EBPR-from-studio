import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  Table2,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
} from 'lucide-react';
import {
  alignOf,
  buildStepTable,
  canMerge,
  CellRange,
  cellMap,
  insertColumn,
  insertRow,
  isHead,
  mergeRange,
  moveColumnBorder,
  rangeOf,
  removeColumns,
  removeRows,
  setAlign,
  setCellText,
  spanRange,
  splitCell,
  toggleHead,
} from '../domain/stepTable';
import { CellAlign, StepChart, StepChartGrid, StepChartGridCell } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { Dialog } from './ui/Dialog';
import { useTextTarget } from './ui/TextTools';
import { isTabular, parseTabular, pasteIntoGrid } from '../domain/pasteRows';

const ALIGN_CLASS: Record<CellAlign, string> = { right: 'text-right', center: 'text-center', left: 'text-left' };

/**
 * A table written inside the manufacturing steps («کنترل دمای تقطیر حلال»), edited in place:
 * every cell as laid out in print. A click chooses a cell; Shift with a click, a drag or the
 * arrow keys chooses a block of cells. The toolbar acts on the chosen cells: rows and columns
 * inserted beside them or removed, cells merged or split, header (bold) and alignment. The
 * border between two columns is dragged on the ruler above the table to change their widths.
 */
export function StepTableEditor({
  chart,
  onChange,
  plain = false,
}: {
  chart: StepChart;
  onChange: (chart: StepChart) => void;
  /** A table on a page of its own (an extra form): without the step options (full width, text above and below) */
  plain?: boolean;
}) {
  const grid = chart.grid!;
  const setGrid = (next: StepChartGrid) => onChange({ ...chart, grid: next, rows: Math.max(1, next.rows.length - 1) });
  const cols = grid.widths.length;
  // The chosen block: the cell it started on and the cell it reaches, as grid positions
  const [anchor, setAnchor] = useState<{ row: number; col: number } | null>(null);
  const [reach, setReach] = useState<{ row: number; col: number } | null>(null);
  const dragging = useRef(false);
  const map = cellMap(grid);
  const ownerAt = (p: { row: number; col: number } | null) => (p ? map[p.row]?.[p.col] : undefined);
  const a = ownerAt(anchor);
  const b = ownerAt(reach) ?? a;
  const range: CellRange | null = a && b ? spanRange(grid, rangeOf(a.row, a.cell), rangeOf(b.row, b.cell)) : null;
  const inRange = (row: number, cell: StepChartGridCell) => !!range && row >= range.top && row <= range.bottom && cell.col >= range.left && cell.col + cell.span - 1 <= range.right;
  const single = range && a && range.top === a.row && range.left === a.cell.col && range.bottom === a.row + a.cell.rowSpan - 1 && range.right === a.cell.col + a.cell.span - 1 ? a : null;
  const choose = (row: number, col: number, extend: boolean) => {
    if (extend && anchor) setReach({ row, col });
    else {
      setAnchor({ row, col });
      setReach(null);
    }
  };
  // A change of the table's shape leaves the chosen cell at `at` (or nothing)
  const reshape = (next: StepChartGrid, at: { row: number; col: number } | null = null) => {
    setGrid(next);
    setAnchor(at);
    setReach(null);
  };
  useEffect(() => {
    const stop = () => (dragging.current = false);
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  const rowCount = grid.rows.length;
  const sel = range ? `${toPersianDigits((range.bottom - range.top + 1) * (range.right - range.left + 1))} خانه` : '';
  const none = 'ابتدا خانه‌ای از جدول را انتخاب کنید';
  const head = range ? isHead(grid, range) : false;
  const align = range ? alignOf(grid, range) : undefined;
  const tools: Array<
    | { group: string }
    | { label: string; icon: React.ComponentType<{ className?: string }>; run: () => void; off?: string; pressed?: boolean; danger?: boolean; text?: boolean }
  > = [
    { group: 'ردیف' },
    { label: 'درج بالا', text: true, icon: BetweenHorizontalStart, off: range ? undefined : none, run: () => range && reshape(insertRow(grid, range.top, 'above'), { row: range.top, col: range.left }) },
    { label: 'درج پایین', text: true, icon: BetweenHorizontalEnd, off: range ? undefined : none, run: () => range && reshape(insertRow(grid, range.bottom, 'below'), { row: range.bottom + 1, col: range.left }) },
    {
      label: 'حذف',
      text: true,
      danger: true,
      icon: Trash2,
      off: !range ? none : rowCount <= (range.bottom - range.top + 1) ? 'جدول دست‌کم یک ردیف دارد' : undefined,
      run: () => range && reshape(removeRows(grid, range)),
    },
    { group: 'ستون' },
    { label: 'درج راست', text: true, icon: BetweenVerticalEnd, off: range ? undefined : none, run: () => range && reshape(insertColumn(grid, range.right + 1, range.right), { row: range.top, col: range.right + 1 }) },
    { label: 'درج چپ', text: true, icon: BetweenVerticalStart, off: range ? undefined : none, run: () => range && reshape(insertColumn(grid, range.left, range.left), { row: range.top, col: range.left }) },
    {
      label: 'حذف',
      text: true,
      danger: true,
      icon: Trash2,
      off: !range ? none : cols <= (range.right - range.left + 1) ? 'جدول دست‌کم یک ستون دارد' : undefined,
      run: () => range && reshape(removeColumns(grid, range)),
    },
    { group: 'خانه‌ها' },
    {
      label: 'ادغام',
      text: true,
      icon: TableCellsMerge,
      off: !range ? 'دو یا چند خانهٔ کنار هم را انتخاب کنید (Shift+کلیک یا کشیدن)' : canMerge(grid, range) ? undefined : 'برای ادغام دست‌کم دو خانه انتخاب کنید',
      run: () => range && reshape(mergeRange(grid, range), { row: range.top, col: range.left }),
    },
    {
      label: 'جدا کردن',
      text: true,
      icon: TableCellsSplit,
      off: !single ? 'یک خانهٔ ادغام‌شده را انتخاب کنید' : single.cell.span === 1 && single.cell.rowSpan === 1 ? 'این خانه ادغام‌شده نیست' : undefined,
      run: () => single && reshape(splitCell(grid, single.row, single.cell.col), { row: single.row, col: single.cell.col + single.cell.span - 1 }),
    },
    { group: '' },
    { label: 'سرستون (پررنگ)', icon: Bold, off: range ? undefined : none, pressed: head, run: () => range && setGrid(toggleHead(grid, range)) },
    { label: 'تراز راست', icon: AlignRight, off: range ? undefined : none, pressed: align === 'right', run: () => range && setGrid(setAlign(grid, range, 'right')) },
    { label: 'تراز وسط', icon: AlignCenter, off: range ? undefined : none, pressed: align === 'center', run: () => range && setGrid(setAlign(grid, range, 'center')) },
    { label: 'تراز چپ', icon: AlignLeft, off: range ? undefined : none, pressed: align === 'left', run: () => range && setGrid(setAlign(grid, range, 'left')) },
  ];

  // The ruler: columns as printed (right to left), each border dragged to share two widths
  const rulerRef = useRef<HTMLDivElement>(null);
  const dragBorder = (left: number) => (e: React.PointerEvent<HTMLSpanElement>) => {
    const ruler = rulerRef.current;
    if (!ruler) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const total = ruler.getBoundingClientRect();
    // The left edge of column `left` stays where it is while its right edge follows the pointer
    const leftEdge = total.left + (grid.widths.slice(0, left).reduce((x, y) => x + y, 0) / 100) * total.width;
    let current = grid;
    const move = (ev: PointerEvent) => {
      current = moveColumnBorder(grid, left, ((ev.clientX - leftEdge) / total.width) * 100);
      setGrid(current);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  };
  const nudgeBorder = (left: number) => (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    setGrid(moveColumnBorder(grid, left, grid.widths[left] + step));
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-brand-200 bg-brand-50/40 p-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 font-bold text-brand-900">
          <Table2 className="w-3.5 h-3.5" />
          جدول
        </span>
        <span className="text-slate-600" aria-live="polite">
          {range ? `${sel} انتخاب شده` : 'روی یک خانه بزنید؛ برای چند خانه Shift+کلیک، کشیدن یا Shift+کلیدهای جهت'}
        </span>
      </div>
      <div role="toolbar" aria-label="ابزار جدول" className="flex flex-wrap items-center gap-y-1 rounded-lg border border-slate-200 bg-white p-1 text-xs">
        {tools.map((t, i) =>
          'group' in t ? (
            <span key={i} className={`flex items-center self-stretch ${i ? 'ms-1 ps-2 border-s border-slate-200' : ''}`}>
              {t.group && <span className="text-slate-600 me-1">{t.group}</span>}
            </span>
          ) : (
            <button
              key={i}
              type="button"
              // The cell being written keeps the caret
              onMouseDown={(e) => e.preventDefault()}
              onClick={t.off ? undefined : t.run}
              aria-disabled={t.off ? true : undefined}
              aria-pressed={t.pressed === undefined ? undefined : t.pressed}
              aria-label={t.text ? undefined : t.label}
              title={t.off ?? t.label}
              className={`inline-flex items-center gap-1 h-7 px-1.5 rounded-md border ${
                t.off
                  ? 'border-transparent text-slate-500 opacity-70 cursor-not-allowed'
                  : t.pressed
                    ? 'border-brand-300 bg-brand-50 text-brand-800'
                    : `border-transparent text-slate-800 hover:bg-slate-100 ${t.danger ? 'hover:text-red-700' : ''}`
              }`}
            >
              <t.icon className="w-3.5 h-3.5" aria-hidden="true" />
              {t.text && t.label}
            </button>
          )
        )}
        {!plain && (
          <label className="ms-auto inline-flex items-center gap-1 cursor-pointer select-none text-slate-700 ps-1">
            <input
              type="checkbox"
              checked={Boolean(grid.fullWidth)}
              onChange={(e) => setGrid({ ...grid, fullWidth: e.target.checked || undefined })}
            />
            تمام‌عرض (برچسب ردیف‌ها در ستون تجهیزات)
          </label>
        )}
      </div>
      {!plain && <NotesField label="متن بالای جدول" lines={chart.notesBefore} onChange={(notesBefore) => onChange({ ...chart, notesBefore })} />}
      <div className="overflow-x-auto">
        <div className="min-w-[28rem]">
          {/* Width of each column, right to left as printed; the borders between them are dragged */}
          <div ref={rulerRef} className="relative flex h-6 text-xs text-slate-600 select-none" dir="ltr">
            {grid.widths.map((w, i) => (
              <span key={i} className="relative grid place-items-center border-l border-dashed border-slate-300 first:border-l-0" style={{ width: `${w}%` }}>
                <span className="font-mono-num">{toPersianDigits(Math.round(w))}٪</span>
                {i < cols - 1 && (
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    aria-valuenow={Math.round(w)}
                    aria-valuemin={3}
                    aria-valuemax={Math.round(w + grid.widths[i + 1] - 3)}
                    aria-label={`مرز ستون‌ها؛ با کشیدن یا کلیدهای چپ و راست عرض را تغییر دهید`}
                    tabIndex={0}
                    onPointerDown={dragBorder(i)}
                    onKeyDown={nudgeBorder(i)}
                    className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-col-resize z-10 outline-none group focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
                  >
                    <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-1 rounded bg-slate-300 group-hover:bg-brand-600 group-focus-visible:bg-brand-600" />
                  </span>
                )}
              </span>
            ))}
          </div>
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              {[...grid.widths].reverse().map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <tbody>
              {grid.rows.map((row, r) => (
                <tr key={r} className="h-7">
                  {[...row]
                    .sort((x, y) => y.col - x.col)
                    .map((cell) => {
                      const chosen = inRange(r, cell);
                      return (
                        <td
                          key={cell.col}
                          colSpan={cell.span}
                          rowSpan={cell.rowSpan}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            dragging.current = true;
                            choose(r, cell.col, e.shiftKey);
                          }}
                          onPointerEnter={() => {
                            if (dragging.current && anchor) setReach({ row: r, col: cell.col });
                          }}
                          className={`border p-0 ${chosen ? 'border-brand-600 bg-brand-100 ring-1 ring-inset ring-brand-600' : 'border-slate-300 bg-white'}`}
                        >
                          <CellInput
                            value={cell.text}
                            onChange={(text) => setGrid(setCellText(grid, r, cell.col, text))}
                            onPasteRows={(rows) => reshape(pasteIntoGrid(grid, r, cell.col, rows), { row: r, col: cell.col })}
                            label={`خانهٔ ردیف ${toPersianDigits(r + 1)} جدول`}
                            onFocus={() => {
                              // Reached with Tab: that cell alone is chosen (a click chose already)
                              if (!dragging.current) choose(r, cell.col, false);
                            }}
                            onKeyDown={(e) => {
                              if (!e.shiftKey) return;
                              const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
                              if (!d) return;
                              e.preventDefault();
                              const from = reach ?? anchor ?? { row: r, col: cell.col };
                              if (!anchor) setAnchor({ row: r, col: cell.col });
                              const row2 = Math.min(Math.max(from.row + d[0], 0), rowCount - 1);
                              const col2 = Math.min(Math.max(from.col + d[1], 0), cols - 1);
                              setReach({ row: row2, col: col2 });
                            }}
                            className={`w-full h-full bg-transparent px-1 py-0.5 text-xs outline-none focus:bg-brand-50 ${cell.head ? 'font-bold' : ''} ${
                              ALIGN_CLASS[cell.align ?? (cell.head ? 'center' : 'right')]
                            }`}
                          />
                        </td>
                      );
                    })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {!plain && <NotesField label="متن زیر جدول" lines={chart.notesAfter} onChange={(notesAfter) => onChange({ ...chart, notesAfter })} />}
    </div>
  );
}

/** A cell of the table: it takes the editor's text toolbar like any text of the record */
function CellInput({
  value,
  onChange,
  label,
  onFocus,
  onPasteRows,
  ...rest
}: { value: string; onChange: (text: string) => void; label: string; onFocus: () => void; onPasteRows: (rows: string[][]) => void } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onFocus'
>) {
  const ref = useRef<HTMLInputElement>(null);
  const offer = useTextTarget(ref, value, onChange, label);
  return (
    <input
      ref={ref}
      dir="auto"
      value={value}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      onFocus={() => {
        offer();
        onFocus();
      }}
      // Cells copied from Excel are laid out over the table from this cell
      onPaste={(e) => {
        const text = e.clipboardData.getData('text/plain');
        if (!isTabular(text)) return;
        e.preventDefault();
        onPasteRows(parseTabular(text));
      }}
      {...rest}
    />
  );
}

/**
 * Paragraphs printed above or below a table, one per line. The typed text is kept while editing
 * (an empty line being written stays); the document gets the non-empty lines.
 */
function NotesField({ label, lines: value, onChange }: { label: string; lines: string[]; onChange: (lines: string[]) => void }) {
  const [text, setText] = useState(value.join('\n'));
  const ref = useRef<HTMLTextAreaElement>(null);
  const write = (next: string) => {
    setText(next);
    onChange(lines(next));
  };
  const offer = useTextTarget(ref, text, write, label);
  // Changed elsewhere (undo, another editor): show the document's lines
  useEffect(() => {
    setText((cur) => (lines(cur).join('\n') === value.join('\n') ? cur : value.join('\n')));
  }, [value]);
  return (
    <label className="block text-xs space-y-0.5">
      <span className="font-semibold text-slate-700">
        {label} <span className="font-normal text-slate-600">(هر سطر یک بند)</span>
      </span>
      <textarea
        ref={ref}
        rows={Math.max(1, Math.min(text.split('\n').length, 6))}
        dir="auto"
        value={text}
        onFocus={offer}
        onChange={(e) => write(e.target.value)}
        className="w-full resize-y border border-slate-300 rounded-lg px-2 py-1 text-xs leading-5 bg-white transition-colors focus:border-brand-600 focus:ring-1 focus:ring-brand-600 outline-none"
      />
    </label>
  );
}

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

/** Builds a new table from its title, row labels and column titles, inserted after a step */
export function InsertTableDialog({ onInsert, onClose }: { onInsert: (chart: StepChart) => void; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [rowLabels, setRowLabels] = useState('زمان\nدما');
  const [columns, setColumns] = useState('ساعت اول\nساعت دوم\nساعت سوم');
  const [fill, setFill] = useState('');
  const ready = lines(columns).length > 0 && lines(rowLabels).length > 0;
  return (
    <Dialog title="درج جدول در مراحل تولید" icon={Table2} onClose={onClose} width="max-w-lg">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          onInsert(buildStepTable({ title, rowLabels: lines(rowLabels), columns: lines(columns), fill }));
          onClose();
        }}
        className="p-5 space-y-3 text-sm leading-6"
      >
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">عنوان جدول (اختیاری)</span>
          <input id="table-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثلاً کنترل دمای تقطیر حلال" className="field" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">برچسب ردیف‌ها (هر خط یکی؛ اولی سرستون)</span>
            <textarea id="table-rows" rows={4} value={rowLabels} onChange={(e) => setRowLabels(e.target.value)} className="field h-24 py-1" />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">عنوان ستون‌ها (هر خط یکی، از راست به چپ)</span>
            <textarea id="table-columns" rows={4} value={columns} onChange={(e) => setColumns(e.target.value)} className="field h-24 py-1" />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">متن پیش‌فرض خانه‌ها (اختیاری)</span>
          <input value={fill} onChange={(e) => setFill(e.target.value)} placeholder="مثلاً Lit: یا °C" className="field" dir="ltr" />
        </label>
        <p className="text-slate-600">
          جدول در عرض کامل جدول مراحل چاپ می‌شود و برچسب ردیف‌ها در ستون تجهیزات می‌آیند؛ پس از درج، خانه‌ها، ردیف‌ها و ستون‌ها را
          می‌توانید ویرایش کنید.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            انصراف
          </button>
          <button type="submit" disabled={!ready} className="btn btn-primary">
            درج جدول
          </button>
        </div>
      </form>
    </Dialog>
  );
}
