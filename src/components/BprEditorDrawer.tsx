import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BetweenHorizontalEnd,
  ChevronLeft,
  ChevronUp,
  ClipboardPaste,
  Search,
  BetweenHorizontalStart,
  Copy,
  GripVertical,
  MoreHorizontal,
  Redo2,
  Undo2,
  AlertTriangle,
  CheckCircle2,
  ArrowDown,
  ArrowUp,
  FilePlus2,
  FlaskConical,
  Link2,
  Unlink,
  Info,
  Heading,
  NotebookPen,
  Plus,
  SplitSquareVertical,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { PRODUCT_TYPES } from '../data/mockProducts';
import {
  BomItem,
  BprPaginationResult,
  BprProduct,
  FixedPageKey,
  ManufacturingStep,
  ProductionUnitId,
  ProductType,
} from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { TextToolsProvider } from './ui/TextTools';
import { Menu, MenuGroup } from './ui/Menu';
import { notifySuccess } from './ui/Toast';
import { useRowDrag } from './ui/useRowDrag';
import { emptyHistory, recordChange, redoStep, undoStep } from '../domain/editHistory';
import { deepEqual } from '../domain/diff';
import { changeCount, draftChanges } from '../domain/draftChanges';
import { FindReplacePanel } from './FindReplacePanel';
import { PasteMaterialsDialog } from './PasteMaterialsDialog';
import { blankBomItem, blankPackagingRow, blankStep, copyBomItem, copyPackagingRow, copyStep, insertRowAt, moveRow, reconciliationFromBom, rowId, withMoreReconciliationRows } from '../domain/editorRows';
import { defaultFormsFor, recipeProblems, referenceValue, resolveDescription, resolveForms, type RecipeProblem } from '../domain/recipe';
import { plainText, richText } from '../utils/richText';
import { createDefaultFinalPackRows } from '../domain/formDefaults';
import { normalizeProductName } from '../domain/productName';
import { BomQuantityFields, FormsFields, MeasurementFields, NumberField } from './RecipeFields';
import { InsertTableDialog, StepTableEditor } from './StepTableEditor';
import { StepColumnRuler } from './StepColumnRuler';
import { ExtraFormsEditor, type ExtraFormSource } from './ExtraFormsEditor';
import { FixedPageEditor } from './FixedPageEditor';
import { countFixedPageChanges } from '../domain/fixedPages';
import {
  canShareEquipmentAbove,
  equipmentHead,
  insertTableStep,
  setEquipmentName,
  shareEquipmentAbove,
  sharesEquipmentAbove,
  splitEquipmentAbove,
  stepToSectionTitle,
} from '../domain/stepTable';
import {
  analyzeStepParamReferences,
  extractStepSections,
  filterManufacturingSteps,
} from '../domain/stepEditorHelpers';
import type { EditorTab } from '../domain/importDraft';
import { DirectionInput } from './ui/DirectionInput';
import { RichTextField } from './ui/RichTextField';
import { useVisibleUnits } from '../hooks/useVisibleUnits';
import { scrollBehavior } from '../utils/motion';

interface BprEditorDrawerProps {
  product: BprProduct;
  pagination: BprPaginationResult;
  onUpdateProduct: (updater: (prev: BprProduct) => BprProduct) => void;
  /** Absent: no close button (the editor is part of the page) */
  onClose?: () => void;
  /** 'bar' above the preview (draft editing), 'panel' in a side column (Word import) */
  layout?: 'bar' | 'panel';
  /** Replaces «ویرایش پیش‌نویس vN» */
  title?: string;
  /** Opens a tab at a row; a new `seq` repeats the same target */
  focus?: { tab: EditorTab; rowId?: string; fixedPage?: FixedPageKey; note?: string; seq: number; focusInput?: boolean };
  /** The version in force of the product, to mark what the draft changes in it */
  baseline?: BprProduct;
  /** Its name, e.g. «v1» */
  baselineLabel?: string;
  /** The step open in the editor, so the printed page beside it can mark it */
  onOpenStep?: (stepId: string | null) => void;
  /** The draft's save state, kept in sight while the editor scrolls on its own beside the page */
  saveStatus?: React.ReactNode;
  /** Why the production unit cannot be changed here (a new version stays on its product's line) */
  unitLockedReason?: string;
  /** Other records' extra forms, offered to copy one into this draft */
  loadExtraFormSources?: () => Promise<ExtraFormSource[]>;
  /** Enables structured editing of all fixed BPR pages (Word import pre-save editor only) */
  allowFixedPageEdit?: boolean;
  /** Notifies the host when the user picks a different fixed page in the selector */
  onSelectFixedPage?: (key: FixedPageKey) => void;
}

/** Where a dragged row will go: a line above the row (or below the last one) */
function DropLine({ end = false }: { end?: boolean }) {
  return (
    <span className={`pointer-events-none absolute inset-x-0 ${end ? '-bottom-px' : '-top-px'} z-10 h-0.5 bg-brand-600`} aria-hidden="true">
      <span className="absolute -start-1 -top-1 w-2.5 h-2.5 rounded-full bg-brand-600" />
    </span>
  );
}

const MENU_TRIGGER_CLASS = 'grid place-items-center w-7 h-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 cursor-pointer';
const GRIP_CLASS = 'grid place-items-center w-5 h-7 pointer-coarse:min-h-11 pointer-coarse:w-7 shrink-0 rounded text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-grab active:cursor-grabbing';

interface ClosedStepRowProps {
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
const ClosedStepRow = memo(function ClosedStepRow({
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

export const BprEditorDrawer: React.FC<BprEditorDrawerProps> = ({
  product,
  pagination,
  onUpdateProduct: commitProduct,
  onClose,
  layout = 'bar',
  title,
  focus,
  baseline,
  baselineLabel = 'نسخهٔ قبل',
  onOpenStep,
  saveStatus,
  unitLockedReason,
  loadExtraFormSources,
  allowFixedPageEdit = false,
  onSelectFixedPage,
}) => {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const [activeTab, setActiveTab] = useState<EditorTab>(focus?.tab ?? 'STEPS');
  const [selectedFixedPage, setSelectedFixedPage] = useState<FixedPageKey>(focus?.fixedPage ?? 'cover');
  const panel = layout === 'panel';
  const rootRef = useRef<HTMLDivElement>(null);
  // Undo / redo: every change keeps the draft it replaced; quick changes (typing) are one step,
  // a change to the rows (insert, delete, move, merge) a step of its own
  const history = useRef(emptyHistory<BprProduct>());
  const latest = useRef(product);
  latest.current = product;
  const [historyFlags, setHistoryFlags] = useState({ canUndo: false, canRedo: false });
  const syncHistoryFlags = () => {
    const canUndo = history.current.past.length > 0;
    const canRedo = history.current.future.length > 0;
    setHistoryFlags((prev) => (prev.canUndo === canUndo && prev.canRedo === canRedo ? prev : { canUndo, canRedo }));
  };
  useEffect(() => {
    history.current = emptyHistory();
    setHistoryFlags({ canUndo: false, canRedo: false });
  }, [product.id]);
  const change = (updater: (prev: BprProduct) => BprProduct, ownStep = false) => {
    history.current = recordChange(history.current, latest.current, Date.now(), ownStep);
    syncHistoryFlags();
    commitProduct(updater);
  };
  const onUpdateProduct = (updater: (prev: BprProduct) => BprProduct) => change(updater);
  /** A change that is a step of its own */
  const stepChange = (updater: (prev: BprProduct) => BprProduct) => change(updater, true);
  const travel = (to: typeof undoStep) => {
    const r = to(history.current, latest.current);
    if (!r) return;
    history.current = r.history;
    syncHistoryFlags();
    commitProduct(() => r.value);
  };
  const undo = () => travel(undoStep);
  const redo = () => travel(redoStep);
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redoRef = useRef(redo);
  redoRef.current = redo;

  // Global shortcuts while the editor is mounted, so Ctrl+Z / Ctrl+Y / Ctrl+F work even when focus is on the A4 preview
  useEffect(() => {
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      // Do not hijack shortcuts inside nested sub-dialogs (e.g. PasteMaterialsDialog, InsertTableDialog)
      const closestDialog = target?.closest('[role="dialog"]');
      if (closestDialog && !closestDialog.contains(rootRef.current)) return;
      const key = e.key.toLowerCase();
      if (key === 'f' && !e.shiftKey) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      // Inside text inputs or the Find/Replace panel, let the browser's native text undo work
      if (
        target?.closest('[data-find-panel]') ||
        (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))
      ) {
        return;
      }
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoRef.current();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener('keydown', onWindowKey);
    return () => window.removeEventListener('keydown', onWindowKey);
  }, []);
  /**
   * Deleted, with a way back. The message's «واگرد» takes back the deletion only while it is still
   * the last change; after other changes it says so, instead of undoing one of those.
   */
  const deleted = (what: string, updater: (prev: BprProduct) => BprProduct) => undoable(`${what} حذف شد`, updater);
  /** A change of its own, told in a message whose «واگرد» takes it back while it is the last change */
  const undoable = (message: string, updater: (prev: BprProduct) => BprProduct) => {
    const before = latest.current;
    stepChange(updater);
    notifySuccess(message, {
      label: 'واگرد',
      run: () => {
        const past = history.current.past;
        if (past[past.length - 1] === before) undo();
        else notifySuccess('پس از آن تغییر دیگری هم انجام شده؛ با دکمهٔ «واگرد» بالای ویرایشگر گام‌به‌گام برگردید.');
      },
    });
  };
  const moveSteps = useRowDrag(product.manufacturingSteps.length, (from, to) =>
    stepChange((prev) => ({ ...prev, manufacturingSteps: moveRow(prev.manufacturingSteps, from, to) }))
  );
  const moveBom = useRowDrag(product.bomItems.length, (from, to) => stepChange((prev) => ({ ...prev, bomItems: moveRow(prev.bomItems, from, to) })));
  const movePackaging = useRowDrag(product.packagingMaterials.length, (from, to) =>
    stepChange((prev) => ({ ...prev, packagingMaterials: moveRow(prev.packagingMaterials, from, to) }))
  );
  /** The step as the notes row of the table («توضیحات Remarks:»), or back to an ordinary step */
  const setRemarksRow = (id: string, on: boolean) =>
    onUpdateProduct((prev) => ({
      ...prev,
      manufacturingSteps: prev.manufacturingSteps.map((s) => {
        if (s.id !== id) return s;
        if (!on) {
          const { remarksRow: _drop, ...rest } = s;
          return rest;
        }
        // Its own row: out of the equipment cell it shared, if any
        return { ...s, remarksRow: true, equipmentName: '', equipmentGroupKey: `remarks-${s.id}` };
      }),
    }));
  const stepMenu = (step: ManufacturingStep, idx: number): MenuGroup[] => {
    const steps = product.manufacturingSteps;
    const insert = (at: number) => {
      const id = rowId('step');
      stepChange((prev) => ({ ...prev, manufacturingSteps: insertRowAt(prev.manufacturingSteps, at, blankStep(id, step.equipmentName)) }));
      openStep(id);
    };
    const move = (to: number) => stepChange((prev) => ({ ...prev, manufacturingSteps: moveRow(prev.manufacturingSteps, idx, to) }));
    return [
      {
        entries: [
          { label: 'درج مرحله در بالا', icon: BetweenHorizontalStart, onSelect: () => insert(idx) },
          { label: 'درج مرحله در پایین', icon: BetweenHorizontalEnd, onSelect: () => insert(idx + 1) },
          {
            label: 'تکثیر این مرحله',
            icon: Copy,
            onSelect: () => {
              const id = rowId('step');
              stepChange((prev) => ({ ...prev, manufacturingSteps: insertRowAt(prev.manufacturingSteps, idx + 1, copyStep(step, id)) }));
              openStep(id);
            },
          },
        ],
      },
      {
        entries: [
          { label: 'درج جدول بعد از این مرحله', icon: Table2, onSelect: () => setInsertTableAfter(idx) },
          ...(step.sectionTitleFa === undefined
            ? [
                {
                  label: 'افزودن عنوان سرفصل بالای آن',
                  icon: Heading,
                  onSelect: () =>
                    stepChange((prev) => ({ ...prev, manufacturingSteps: prev.manufacturingSteps.map((s) => (s.id === step.id ? { ...s, sectionTitleFa: '' } : s)) })),
                },
              ]
            : []),
          ...(!step.chart && !step.remarksRow
            ? [{ label: 'تبدیل به ردیف توضیحات سراسری', icon: NotebookPen, onSelect: () => setRemarksRow(step.id, true) }]
            : []),
          ...(!step.chart && idx < steps.length - 1
            ? [
                {
                  label: 'تبدیل به عنوان بخش (سرفصل مرحلهٔ بعد)',
                  icon: Heading,
                  onSelect: () => stepChange((prev) => ({ ...prev, manufacturingSteps: stepToSectionTitle(prev.manufacturingSteps, idx) })),
                },
              ]
            : []),
        ],
      },
      {
        entries: [
          { label: 'انتقال به بالا (Alt+↑)', icon: ArrowUp, disabled: idx === 0, onSelect: () => move(idx - 1) },
          { label: 'انتقال به پایین (Alt+↓)', icon: ArrowDown, disabled: idx === steps.length - 1, onSelect: () => move(idx + 1) },
        ],
      },
      {
        entries: [
          {
            label: 'حذف مرحله',
            icon: Trash2,
            danger: true,
            onSelect: () =>
              deleted(`مرحلهٔ ${toPersianDigits(idx + 1)}`, (prev) => ({ ...prev, manufacturingSteps: prev.manufacturingSteps.filter((s) => s.id !== step.id) })),
          },
        ],
      },
    ];
  };
  /** The menu of a row of a simple list (materials, packaging materials) */
  const listMenu = <T,>(rows: T[], idx: number, set: (fn: (rows: T[]) => T[], deleted?: string) => void, blank: () => T, copy: (row: T) => T, what: string): MenuGroup[] => [
    {
      entries: [
        { label: 'درج ردیف در بالا', icon: BetweenHorizontalStart, onSelect: () => set((r) => insertRowAt(r, idx, blank())) },
        { label: 'درج ردیف در پایین', icon: BetweenHorizontalEnd, onSelect: () => set((r) => insertRowAt(r, idx + 1, blank())) },
        { label: 'تکثیر این ردیف', icon: Copy, onSelect: () => set((r) => insertRowAt(r, idx + 1, copy(rows[idx]))) },
      ],
    },
    {
      entries: [
        { label: 'انتقال به بالا (Alt+↑)', icon: ArrowUp, disabled: idx === 0, onSelect: () => set((r) => moveRow(r, idx, idx - 1)) },
        { label: 'انتقال به پایین (Alt+↓)', icon: ArrowDown, disabled: idx === rows.length - 1, onSelect: () => set((r) => moveRow(r, idx, idx + 1)) },
      ],
    },
    { entries: [{ label: `حذف ${what}`, icon: Trash2, danger: true, onSelect: () => set((r) => r.filter((_, i) => i !== idx), `${what} ${toPersianDigits(idx + 1)}`) }] },
  ];
  const [findOpen, setFindOpen] = useState(false);
  const [stepQuery, setStepQuery] = useState('');
  const [onlyStepProblems, setOnlyStepProblems] = useState(false);
  const openStep = useCallback((id: string) => {
    setOpenStepId(id);
    setPendingRow({ id, focusInput: true, seq: Date.now() });
  }, []);
  const moveStepsRef = useRef(moveSteps);
  moveStepsRef.current = moveSteps;
  const stepMenuRef = useRef(stepMenu);
  stepMenuRef.current = stepMenu;
  const [pasteOpen, setPasteOpen] = useState(false);
  // Defer whole-recipe validation and diffing so typing inside a step stays instantaneous
  const deferredProduct = useDeferredValue(product);
  const problems = useMemo(
    () => recipeProblems({ ...deferredProduct, defaultBatchSizeNumeric: deferredProduct.batchSizeNumeric }),
    [deferredProduct]
  );
  const stepProblemIndexes = useMemo(() => {
    const set = new Set<number>();
    for (const p of problems) {
      if (p.area === 'step' && p.index !== undefined) set.add(p.index);
    }
    return set;
  }, [problems]);
  // Reset problem-only filter automatically once all step problems are resolved
  useEffect(() => {
    if (onlyStepProblems && stepProblemIndexes.size === 0) setOnlyStepProblems(false);
  }, [onlyStepProblems, stepProblemIndexes.size]);
  const stepSections = useMemo(
    () => extractStepSections(product.manufacturingSteps),
    [product.manufacturingSteps]
  );
  const stepFilterActive = stepQuery.trim().length > 0 || onlyStepProblems;
  const visibleSteps = useMemo(
    () => filterManufacturingSteps(product.manufacturingSteps, stepQuery, stepProblemIndexes, onlyStepProblems),
    [product.manufacturingSteps, stepQuery, stepProblemIndexes, onlyStepProblems]
  );
  // What the draft changes in the version in force, row by row
  const changes = useMemo(() => {
    const c = baseline ? draftChanges(baseline, deferredProduct) : null;
    return c?.comparable ? c : null;
  }, [baseline, deferredProduct]);
  const stepPages = useMemo(
    () => pagination.pages.filter((p) => p.pageType === 'MANUFACTURING_STEPS'),
    [pagination.pages]
  );
  const mark = (added: boolean, changed: boolean) =>
    added ? 'border-s-2 border-s-emerald-600 bg-emerald-50/30' : changed ? 'border-s-2 border-s-amber-500 bg-amber-50/35' : '';
  const markChip = (added: boolean, changed: boolean) =>
    added ? (
      <span className="chip chip-success shrink-0">تازه</span>
    ) : changed ? (
      <span className="chip chip-warning shrink-0">تغییر کرده</span>
    ) : null;
  const tabCount = (n: number) =>
    changes && n > 0 ? (
      <span className="ms-1 inline-grid min-w-[1.1rem] h-[1.1rem] place-items-center rounded-full bg-amber-100 px-1 ui-caption font-bold text-amber-900" title={`${toPersianDigits(n)} تغییر نسبت به ${baselineLabel}`}>
        {toPersianDigits(n)}
      </span>
    ) : null;
  const menuTrigger = MENU_TRIGGER_CLASS;
  const gripClass = GRIP_CLASS;
  // Go to the tab and row asked for: once the tab is shown, the row is scrolled into view and marked;
  // its first field takes the cursor when asked (a row clicked on a page, not paging through)
  const [pendingRow, setPendingRow] = useState<{ id: string; focusInput: boolean; seq: number } | null>(null);
  // One step is open with all its fields; the others are one line each
  const [openStepId, setOpenStepId] = useState<string | null>(null);
  const problemsRef = useRef<HTMLDetailsElement>(null);
  const changesRef = useRef<HTMLDetailsElement>(null);
  const focusTimerRef = useRef<number | null>(null);
  // Dismiss problems/changes popovers on outside click or Escape
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (problemsRef.current?.open && !problemsRef.current.contains(target)) {
        problemsRef.current.removeAttribute('open');
      }
      if (changesRef.current?.open && !changesRef.current.contains(target)) {
        changesRef.current.removeAttribute('open');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (problemsRef.current?.open) problemsRef.current.removeAttribute('open');
      if (changesRef.current?.open) changesRef.current.removeAttribute('open');
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  useEffect(() => () => {
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
  }, []);
  useEffect(() => {
    onOpenStep?.(openStepId);
  }, [openStepId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onOpenStep?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focus) return;
    setActiveTab(focus.tab);
    if (focus.fixedPage) setSelectedFixedPage(focus.fixedPage);
    setPendingRow(focus.rowId ? { id: focus.rowId, focusInput: !!focus.focusInput, seq: focus.seq } : null);
  }, [focus?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pendingRow) return;
    if (pendingRow.id !== openStepId && product.manufacturingSteps.some((s) => s.id === pendingRow.id)) {
      setOpenStepId(pendingRow.id);
      return;
    }
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(pendingRow.id)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    row.classList.add('editor-row-focus');
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      row.classList.remove('editor-row-focus');
      focusTimerRef.current = null;
    }, 1600);
    if (pendingRow.focusInput) (row.querySelector<HTMLElement>('textarea') ?? row.querySelector<HTMLElement>('input, select'))?.focus({ preventScroll: true });
    setPendingRow(null);
  }, [pendingRow, activeTab, openStepId]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasMaterialsForm = resolveForms(product).some((f) => f === 'PACKAGING_CONTROL' || f === 'MIXED_LOTS');
  const hasPackagingForm = resolveForms(product).includes('WEIGHING_PACKAGING');
  // Tabs as the ARIA pattern: one tab in the Tab order, arrow keys move between them (in reading order: right to left)
  const tabIds = React.useId();
  const tabOrder: EditorTab[] = [
    'META',
    'BOM',
    'STEPS',
    'RECONCILIATION',
    ...(hasPackagingForm ? (['PACKAGING'] as const) : []),
    ...(hasMaterialsForm ? (['MATERIALS'] as const) : []),
    'EXTRA',
    ...(allowFixedPageEdit ? (['FIXED_PAGE'] as const) : []),
  ];
  const fixedCustomizedCount = useMemo(
    () =>
      deferredProduct.fixedPages
        ? (Object.keys(deferredProduct.fixedPages) as FixedPageKey[]).filter(
            (k) => countFixedPageChanges(deferredProduct.fixedPages, k) > 0
          ).length
        : 0,
    [deferredProduct.fixedPages]
  );
  const openFixedSection = (key: FixedPageKey) => {
    setSelectedFixedPage(key);
    setActiveTab('FIXED_PAGE');
    onSelectFixedPage?.(key);
  };
  // Extra forms new, changed or removed since the version in force, by id (memoized on deferredProduct)
  const extraChanges = useMemo(() => {
    if (!baseline) return 0;
    const beforeList = baseline.extraForms ?? [];
    const nowList = deferredProduct.extraForms ?? [];
    if (beforeList === nowList) return 0;
    const before = new Map(beforeList.map((f) => [f.id, f]));
    const nowIds = new Set(nowList.map((f) => f.id));
    let count = 0;
    for (const f of nowList) {
      const prev = before.get(f.id);
      if (!prev || !deepEqual(prev, f)) count += 1;
    }
    for (const f of beforeList) {
      if (!nowIds.has(f.id)) count += 1;
    }
    return count;
  }, [baseline, deferredProduct.extraForms]);
  const tabName: Record<EditorTab, string> = {
    META: 'مشخصات محصول',
    BOM: `مواد اولیه (${toPersianDigits(product.bomItems.length)})`,
    STEPS: `مراحل تولید (${toPersianDigits(product.manufacturingSteps.length)})`,
    RECONCILIATION: `تطبیق بچ (${toPersianDigits(product.reconciliationRows.length)})`,
    PACKAGING: 'توزین و بسته‌بندی',
    MATERIALS: `مواد بسته‌بندی (${toPersianDigits(product.packagingMaterials.length)})`,
    EXTRA: `فرم‌های ضمیمه (${toPersianDigits((product.extraForms ?? []).length)})`,
    FIXED_PAGE:
      fixedCustomizedCount > 0
        ? `صفحات ثابت (${toPersianDigits(fixedCustomizedCount)} تغییر)`
        : 'صفحات ثابت',
  };
  const tabProps = (tab: EditorTab) => ({
    role: 'tab' as const,
    id: `${tabIds}-tab-${tab}`,
    'aria-selected': activeTab === tab,
    'aria-controls': `${tabIds}-panel`,
    tabIndex: activeTab === tab ? 0 : -1,
    onClick: () => setActiveTab(tab),
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      const at = tabOrder.indexOf(tab);
      const to = { ArrowLeft: at + 1, ArrowRight: at - 1, Home: 0, End: tabOrder.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = tabOrder[(to + tabOrder.length) % tabOrder.length];
      setActiveTab(next);
      document.getElementById(`${tabIds}-tab-${next}`)?.focus();
    },
  });
  // Materials and packaging as tables: every row on the same columns, under a header that stays in view
  const bomCols = 'grid min-w-[28rem] grid-cols-[1.25rem_1.75rem_6rem_minmax(0,1fr)_5rem_1.75rem] items-center gap-x-2 gap-y-1';
  const pkgCols = 'grid min-w-[28rem] grid-cols-[1.25rem_1.75rem_minmax(0,1fr)_5rem_7rem_1.75rem] items-center gap-x-2';
  // Beside the page the editor column scrolls, under the sticky text toolbar; otherwise the list scrolls in its own box
  const tableHead = `sticky ${panel ? 'top-[var(--text-tools-h,0px)]' : 'top-0'} z-[9] bg-slate-100 px-2 py-1.5 ui-caption font-semibold text-slate-600`;
  const listBox = panel ? 'overflow-x-auto border border-slate-200 rounded-lg divide-y divide-slate-200' : 'max-h-[max(24rem,calc(100vh-17rem))] overflow-auto border border-slate-200 rounded-lg divide-y divide-slate-200';
  /** Step a new table is being inserted after */
  const [insertTableAfter, setInsertTableAfter] = useState<number | null>(null);
  // Rows of the Weighing & Packaging form; an empty list prints the 32 default containers
  const packRows = product.finalPackContainers.length > 0 ? product.finalPackContainers.length : 32;
  const resizePackRows = (count: number) =>
    (count < packRows ? (u: (prev: BprProduct) => BprProduct) => deleted('ردیف آخر توزین و بسته‌بندی', u) : stepChange)((prev) => {
      const current = prev.finalPackContainers.length > 0 ? prev.finalPackContainers : createDefaultFinalPackRows(32);
      const next = Math.max(1, count);
      return {
        ...prev,
        finalPackContainers:
          next <= current.length ? current.slice(0, next) : [...current, ...createDefaultFinalPackRows(next).slice(current.length)],
      };
    });

  // A step added at the end: blank, as from the row menu (no sample text that could reach a printed record)
  const handleAddStep = (forceNewPage = false, withSection = false) => {
    const last = product.manufacturingSteps[product.manufacturingSteps.length - 1];
    const newStep: ManufacturingStep = {
      ...blankStep(rowId('step'), withSection ? '' : last?.equipmentName ?? ''),
      ...(forceNewPage ? { forceNewPage } : {}),
      // An empty section title opens its field, which is focused for typing
      ...(withSection ? { sectionTitleFa: '' } : {}),
    };
    stepChange((prev) => ({ ...prev, manufacturingSteps: [...prev.manufacturingSteps, newStep] }));
    openStep(newStep.id);
  };

  // A material added at the end: blank, as from the row menu
  const handleAddBomItem = () => {
    const newItem = blankBomItem(rowId('bom'));
    stepChange((prev) => ({ ...prev, bomItems: [...prev.bomItems, newItem] }));
    setPendingRow({ id: newItem.id, focusInput: true, seq: Date.now() });
  };

  // Insert a blank step right after `idx`, inheriting equipment, as its own undo step
  const handleInsertStepAfter = (idx: number) => {
    const current = product.manufacturingSteps[idx];
    const next = blankStep(rowId('step'), current?.equipmentName ?? '');
    stepChange((prev) => ({ ...prev, manufacturingSteps: insertRowAt(prev.manufacturingSteps, idx + 1, next) }));
    openStep(next.id);
  };

  return (
    <div ref={rootRef} className={panel ? 'bg-white no-print' : 'bg-white border-b border-slate-200 shadow-sm no-print'}>
      <div className={panel ? 'px-3 py-2.5' : 'px-4 lg:px-6 py-4'}>
        {/* Editor header: tabs, readiness for review, close */}
        <div className={`relative flex flex-wrap items-center justify-between ${panel ? 'gap-2 pb-2 mb-3' : 'gap-3 mb-4'} border-b border-slate-200`}>
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="section-title">
              {title ?? (
                <>
                  ویرایش پیش‌نویس <span className="font-mono-num" dir="ltr">v{product.mbrVersion}</span>
                </>
              )}
            </h2>
            {saveStatus}
          </div>
          <label className={`flex items-center gap-2 w-full min-w-0 ${panel ? '' : 'xl:hidden'}`}>
            <span className="text-xs text-slate-600 whitespace-nowrap">بخش پیش‌نویس</span>
            <select className="field min-w-0 flex-1 min-h-10" value={activeTab}
              onChange={(e) => setActiveTab(tabOrder.find((tab) => tab === e.target.value) ?? 'STEPS')}>
              {tabOrder.map((tab) => (
                <option key={tab} value={tab}>
                  {tab === 'PACKAGING' ? `${tabName.PACKAGING} (${toPersianDigits(packRows)})` : tabName[tab]}
                </option>
              ))}
            </select>
          </label>
          <div className={panel ? 'hidden' : 'hidden xl:flex flex-wrap items-center gap-1'} role="tablist" aria-label="بخش‌های پیش‌نویس">
            <button
              type="button"
              {...tabProps('META')}
              className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'META' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              {tabName.META}
              {activeTab === 'META' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
            </button>
            <button
              type="button"
              {...tabProps('BOM')}
              className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'BOM' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              {tabName.BOM}
              {changes && tabCount(changeCount(changes.bom))}
              {activeTab === 'BOM' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
            </button>
            <button
              type="button"
              {...tabProps('STEPS')}
              className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'STEPS' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              {tabName.STEPS}
              {changes && tabCount(changeCount(changes.steps))}
              {activeTab === 'STEPS' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
            </button>
            <button
              type="button"
              {...tabProps('RECONCILIATION')}
              className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'RECONCILIATION' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              {tabName.RECONCILIATION}
              {activeTab === 'RECONCILIATION' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
            </button>
            {hasPackagingForm && (
              <button
                type="button"
                {...tabProps('PACKAGING')}
                className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === 'PACKAGING' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                {tabName.PACKAGING} ({toPersianDigits(packRows)})
                {activeTab === 'PACKAGING' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
              </button>
            )}
            {hasMaterialsForm && (
              <button
                type="button"
                {...tabProps('MATERIALS')}
                className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === 'MATERIALS' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                {tabName.MATERIALS}
                {changes && tabCount(changeCount(changes.packaging))}
                {activeTab === 'MATERIALS' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
              </button>
            )}
            <button
              type="button"
              {...tabProps('EXTRA')}
              className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'EXTRA' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              {tabName.EXTRA}
              {extraChanges > 0 && tabCount(extraChanges)}
              {activeTab === 'EXTRA' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
            </button>
            {allowFixedPageEdit && (
              <button
                type="button"
                {...tabProps('FIXED_PAGE')}
                className={`relative h-10 px-3 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === 'FIXED_PAGE' ? 'text-brand-800' : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                {tabName.FIXED_PAGE}
                {activeTab === 'FIXED_PAGE' && <motion.span layoutId={`${tabIds}-underline`} transition={{ type: 'spring', stiffness: 480, damping: 38 }} className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand-800" />}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-1 min-w-0">
            {/* Problems that would block submitting this version for approval; each one leads to its row */}
            {(() => {
              if (problems.length === 0) {
                return (
                  <span className="chip chip-success">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    فرمول ساخت کامل است و قابل ارسال برای تأیید است.
                  </span>
                );
              }
              const goTo = (p: RecipeProblem) => {
                problemsRef.current?.removeAttribute('open');
                if (p.area === 'meta') return setActiveTab('META');
                const tab = p.area === 'bom' ? 'BOM' : 'STEPS';
                const rows = p.area === 'bom' ? product.bomItems : product.manufacturingSteps;
                setActiveTab(tab);
                const id = p.index === undefined ? undefined : rows[p.index]?.id;
                if (id) setPendingRow({ id, focusInput: true, seq: Date.now() });
              };
              const shown = problems.slice(0, 30);
              return (
                <details ref={problemsRef} className={`text-xs ${panel ? '' : 'relative'}`}>
                  <summary className="chip chip-warning cursor-pointer list-none">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    {toPersianDigits(problems.length)} مورد باید پیش از ارسال برای تأیید تکمیل شود
                  </summary>
                  <div
                    className={`absolute top-full mt-1 z-20 max-h-72 overflow-y-auto card shadow-lg p-1.5 text-slate-700 ${
                      // In the side panel the list takes the panel's width, so the page beside it never covers it
                      panel ? 'inset-x-0' : 'end-0 w-[min(24rem,calc(100vw-2rem))]'
                    }`}
                  >
                    <ul className="space-y-0.5">
                      {shown.map((p, i) => (
                        <li key={i}>
                          <button
                            type="button"
                            onClick={() => goTo(p)}
                            className="w-full min-h-7 flex items-start gap-2 rounded px-2 py-1 text-start leading-5 hover:bg-amber-50 focus-visible:bg-amber-50 cursor-pointer"
                          >
                            <span className="shrink-0 mt-0.5 rounded bg-slate-100 px-1.5 ui-caption text-slate-600">{p.area === 'bom' ? 'مواد اولیه' : p.area === 'step' ? 'مراحل' : 'مشخصات'}</span>
                            <span>{p.message}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {problems.length > shown.length && (
                      <p className="px-2 pt-1.5 text-slate-600">و {toPersianDigits(problems.length - shown.length)} مورد دیگر؛ با رفع این موارد، بقیه نمایش داده می‌شوند.</p>
                    )}
                  </div>
                </details>
              );
            })()}
            {changes && (
              <details ref={changesRef} className={`text-xs ${panel ? '' : 'relative'}`}>
                <summary className="cursor-pointer list-none flex flex-wrap items-center gap-1 text-slate-600">
                  نسبت به {baselineLabel}:
                  <span className="chip chip-warning">{toPersianDigits(changes.steps.changed.size + changes.bom.changed.size + changes.packaging.changed.size)} تغییر</span>
                  <span className="chip chip-success">{toPersianDigits(changes.steps.added.size + changes.bom.added.size + changes.packaging.added.size)} تازه</span>
                  <span className="chip chip-danger">{toPersianDigits(changes.steps.removed.length + changes.bom.removed.length + changes.packaging.removed.length)} حذف</span>
                </summary>
                <div
                  className={`absolute top-full mt-1 z-30 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg ${
                    panel ? 'inset-x-0' : 'end-0 w-[min(20rem,calc(100vw-2rem))]'
                  }`}
                >
                  <p className="font-semibold text-slate-700 mb-1">ردیف‌های حذف‌شده نسبت به {baselineLabel}</p>
                  <ul className="space-y-1 text-slate-700">
                    {changes.steps.removed.map((x) => (
                      <li key={x.id}>مرحله: {x.operationDescription || x.equipmentName || '—'}</li>
                    ))}
                    {changes.bom.removed.map((x) => (
                      <li key={x.id}>ماده اولیه: {x.materialName || x.materialCode}</li>
                    ))}
                    {changes.packaging.removed.map((x) => (
                      <li key={x.id}>مادهٔ بسته‌بندی: {x.materialName}</li>
                    ))}
                    {changes.steps.removed.length + changes.bom.removed.length + changes.packaging.removed.length === 0 && <li className="text-slate-600">ردیفی حذف نشده است.</li>}
                  </ul>
                </div>
              </details>
            )}
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setFindOpen((v) => !v)} aria-pressed={findOpen} className="btn btn-sm btn-ghost px-2" title="جستجو و جایگزینی در کل پیش‌نویس (Ctrl+F)">
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
                جستجو
              </button>
              <button
                type="button"
                onClick={undo}
                disabled={!historyFlags.canUndo}
                className="btn btn-sm btn-ghost px-2"
                title="واگرد آخرین تغییر (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                واگرد
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!historyFlags.canRedo}
                className="btn btn-sm btn-ghost px-2"
                title="ازنو: تغییری که واگرد شد دوباره انجام شود (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
                ازنو
              </button>
            </div>
            {onClose && (
              <button type="button" onClick={onClose} className="btn btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11" title="بستن ویرایشگر" aria-label="بستن ویرایشگر">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {findOpen && (
          <FindReplacePanel
            product={product}
            onClose={() => setFindOpen(false)}
            onGo={(m) => {
              setActiveTab(m.tab);
              setPendingRow({ id: m.rowId, focusInput: false, seq: Date.now() });
            }}
            onReplace={(next, count) => {
              stepChange(() => next);
              notifySuccess(`${toPersianDigits(count)} مورد جایگزین شد`, { label: 'واگرد', run: undo });
            }}
          />
        )}

        {focus?.note && activeTab === focus.tab && (
          <p className="mb-3 flex items-start gap-2 rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-xs leading-6 text-brand-900" role="note">
            <Info className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
            {focus.note}
          </p>
        )}

        {/* One text toolbar for every field of the editor, kept in view under the page header */}
        <TextToolsProvider compactUntilTextFocus toolbarClassName={`sticky z-10 mb-3 ${panel ? 'top-0' : 'top-[7.5rem]'}`}>
        <motion.div
          key={activeTab}
          role="tabpanel"
          id={`${tabIds}-panel`}
          aria-labelledby={`${tabIds}-tab-${activeTab}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
        {/* TAB 1: MANUFACTURING STEPS EDITOR */}
        {activeTab === 'STEPS' && (
          <div className="space-y-3">
            <StepColumnRuler
              config={product.stepColumnWidths}
              stepPages={stepPages}
              openStepId={openStepId}
              onChange={(stepColumnWidths, ownStep) =>
                change((prev) => ({ ...prev, stepColumnWidths }), Boolean(ownStep))
              }
            />
            {product.manufacturingSteps.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1.5 text-xs">
                <div className="relative flex-1 min-w-40">
                  <Search className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <input
                    type="text"
                    value={stepQuery}
                    onChange={(e) => setStepQuery(e.target.value)}
                    placeholder="فیلتر سریع مراحل (شماره، شرح، تجهیز، پارامتر)…"
                    aria-label="فیلتر سریع مراحل تولید"
                    className="field h-8 ps-8 pe-8 text-xs"
                  />
                  {stepQuery && (
                    <button
                      type="button"
                      onClick={() => setStepQuery('')}
                      aria-label="پاک کردن فیلتر مراحل"
                      className="absolute end-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {stepSections.length > 0 && (
                  <select
                    value=""
                    aria-label="پرش به سرفصل بخش"
                    onChange={(e) => {
                      const targetId = e.target.value;
                      if (!targetId) return;
                      if (stepFilterActive) {
                        setStepQuery('');
                        setOnlyStepProblems(false);
                      }
                      openStep(targetId);
                    }}
                    className="field h-8 py-0 text-xs bg-white max-w-52"
                  >
                    <option value="">پرش به سرفصل ({toPersianDigits(stepSections.length)})…</option>
                    {stepSections.map((sec) => (
                      <option key={sec.stepId} value={sec.stepId}>
                        مرحلهٔ {toPersianDigits(sec.idx + 1)} — {sec.titleFa.slice(0, 32)}
                      </option>
                    ))}
                  </select>
                )}
                {stepProblemIndexes.size > 0 && (
                  <button
                    type="button"
                    aria-pressed={onlyStepProblems}
                    onClick={() => setOnlyStepProblems((v) => !v)}
                    className={`btn btn-sm h-8 px-2 whitespace-nowrap ${
                      onlyStepProblems ? 'btn-primary' : 'btn-ghost text-amber-900 border border-amber-200 bg-amber-50/80 hover:bg-amber-100/80'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    مراحل دارای خطا ({toPersianDigits(stepProblemIndexes.size)})
                  </button>
                )}
                {stepFilterActive && (
                  <span className="text-xs text-slate-600 font-mono-num whitespace-nowrap">
                    نمایش {toPersianDigits(visibleSteps.length)} از {toPersianDigits(product.manufacturingSteps.length)}
                  </span>
                )}
              </div>
            )}
            <div className={listBox}>
              {product.manufacturingSteps.length === 0 && (
                <div className="px-4 py-8 text-center text-sm text-slate-600">
                  <p>هنوز مرحله‌ای برای روش ساخت تعریف نشده است.</p>
                  <button type="button" onClick={() => handleAddStep(false, false)} className="btn btn-sm btn-primary mt-3">
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    افزودن نخستین مرحله
                  </button>
                </div>
              )}
              {product.manufacturingSteps.length > 0 && visibleSteps.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-600 space-y-2">
                  <p>هیچ مرحله‌ای با این فیلتر پیدا نشد.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setStepQuery('');
                      setOnlyStepProblems(false);
                    }}
                    className="btn btn-sm btn-secondary"
                  >
                    نمایش همهٔ مراحل
                  </button>
                </div>
              )}
              {visibleSteps.map(({ step, idx }) => {
                const open = openStepId === step.id;
                const isAdded = Boolean(changes?.steps.added.has(step.id));
                const isChanged = Boolean(changes?.steps.changed.has(step.id));
                const hasProblem = stepProblemIndexes.has(idx);
                const isLast = idx === product.manufacturingSteps.length - 1;
                if (!open) {
                  return (
                    <ClosedStepRow
                      key={step.id}
                      step={step}
                      idx={idx}
                      sameEquipmentAbove={sharesEquipmentAbove(product.manufacturingSteps, idx)}
                      panel={panel}
                      added={isAdded}
                      changed={isChanged}
                      hasProblem={hasProblem}
                      dragEnabled={!stepFilterActive}
                      lineBefore={moveSteps.lineBefore(idx)}
                      lineEnd={isLast && moveSteps.lineBefore(idx + 1)}
                      onOpen={openStep}
                      moveStepsRef={moveStepsRef}
                      stepMenuRef={stepMenuRef}
                    />
                  );
                }
                const paramRefAnalysis = step.remarksRow || step.chart ? null : analyzeStepParamReferences(step);
                return (
                <React.Fragment key={step.id}>
                {step.sectionTitleFa?.trim() && (
                  // The sections of the record, as printed: the steps under a title read as one part
                  <div className="flex items-center gap-2 px-3 pt-3 pb-1 text-xs font-bold text-slate-600" aria-hidden="true">
                    <span>{step.sectionTitleFa}</span>
                    {step.sectionTitleEn && <span className="font-normal text-slate-500" dir="ltr">{step.sectionTitleEn}</span>}
                    <span className="h-px flex-1 bg-slate-100" />
                  </div>
                )}
                <div
                  data-row-id={step.id}
                  {...moveSteps.row(idx)}
                  className={`relative scroll-mt-28 flex gap-2 text-xs items-start p-2.5 bg-brand-50/60 ring-1 ring-inset ring-brand-200 ${panel ? 'flex-wrap' : ''}`}
                >
                  {moveSteps.lineBefore(idx) && <DropLine />}
                  {isLast && moveSteps.lineBefore(idx + 1) && <DropLine end />}
                  <span {...moveSteps.handle(idx)} className={gripClass} title="برای جابه‌جایی بکشید (یا Alt+↑ / Alt+↓ در ردیف)" aria-hidden="true">
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <div className="w-6 flex flex-col items-center gap-1.5 pt-1.5">
                    <span className="font-mono-num font-bold text-brand-800">{toPersianDigits(idx + 1)}</span>
                  </div>
                  {(isAdded || isChanged) && (
                    <span className="order-last pt-1">{markChip(isAdded, isChanged)}</span>
                  )}
                  <div className="flex-1 min-w-0 space-y-2">
                    {step.sectionTitleFa !== undefined && (
                      // The section (page) title printed above the steps table from this operation on
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-2 py-1.5">
                        <span className="font-bold text-brand-900 whitespace-nowrap">عنوان سرفصل بخش:</span>
                        <RichTextField
                          className="flex-1 min-w-48"
                          autoFocus={!step.sectionTitleFa}
                          value={step.sectionTitleFa}
                          placeholder="مثلاً: سنتز محصول میانی"
                          onChange={(sectionTitleFa) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) => (s.id === step.id ? { ...s, sectionTitleFa } : s)),
                            }))
                          }
                          ariaLabel={`عنوان سرفصل عملیات ${idx + 1}`}
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={step.sectionTitleEn ?? ''}
                          placeholder="(English title — optional)"
                          onChange={(e) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                s.id === step.id ? { ...s, sectionTitleEn: e.target.value || undefined } : s
                              ),
                            }))
                          }
                          className="flex-1 min-w-48 border border-brand-200 bg-white rounded px-2 py-0.5 text-xs focus:border-brand-600 outline-none"
                          aria-label={`عنوان انگلیسی سرفصل عملیات ${idx + 1}`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            deleted('عنوان سرفصل', (prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) => {
                                if (s.id !== step.id) return s;
                                const { sectionTitleFa: _fa, sectionTitleEn: _en, ...rest } = s;
                                return rest;
                              }),
                            }))
                          }
                          className="p-1 text-brand-800 hover:text-red-700 hover:bg-red-50 rounded"
                          title="حذف عنوان"
                          aria-label={`حذف عنوان سرفصل مرحلهٔ ${toPersianDigits(idx + 1)}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <div className={panel ? 'space-y-2' : 'grid grid-cols-12 gap-2'}>
                      {/* The notes row has no equipment cell: only its label, across the table */}
                      {!step.remarksRow && (
                      <div className={`${panel ? '' : 'col-span-3'} space-y-1`}>
                        {/* Consecutive steps on one piece of equipment share its cell in print */}
                        {sharesEquipmentAbove(product.manufacturingSteps, idx) ? (
                          <>
                            <div className="flex items-center gap-1.5 rounded border border-dashed border-brand-300 bg-brand-50 px-2 py-1 text-brand-900">
                              <Link2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                همان تجهیز مرحلهٔ {toPersianDigits(equipmentHead(product.manufacturingSteps, idx) + 1)}
                                {step.equipmentName && <span className="text-slate-600"> ({step.equipmentName})</span>}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => stepChange((prev) => ({ ...prev, manufacturingSteps: splitEquipmentAbove(prev.manufacturingSteps, idx) }))}
                              className="inline-flex items-center gap-1 text-brand-800 hover:underline"
                              title="این مرحله (و مراحل پس از آن در همین خانه) خانهٔ تجهیز جدا بگیرند"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              جدا کردن
                            </button>
                          </>
                        ) : (
                          <>
                            <input
                              type="text"
                              value={step.equipmentName}
                              placeholder="نام تجهیز (مثلاً راکتور شماره:)"
                              onChange={(e) =>
                                onUpdateProduct((prev) => ({
                                  ...prev,
                                  manufacturingSteps: setEquipmentName(prev.manufacturingSteps, idx, e.target.value),
                                }))
                              }
                              className="w-full border border-slate-300 rounded px-2 py-1 text-xs focus:border-brand-600 outline-none"
                              aria-label={`تجهیز عملیات ${idx + 1}`}
                            />
                            {canShareEquipmentAbove(product.manufacturingSteps, idx) && (
                              <button
                                type="button"
                                onClick={() => stepChange((prev) => ({ ...prev, manufacturingSteps: shareEquipmentAbove(prev.manufacturingSteps, idx) }))}
                                className="inline-flex items-center gap-1 text-slate-600 hover:text-brand-800 hover:underline"
                                title="در چاپ، خانهٔ تجهیز این مرحله با مرحلهٔ بالا یکی شود (یک تجهیز برای چند عملیات)"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                ادغام با مرحلهٔ بالا
                              </button>
                            )}
                          </>
                        )}
                      </div>
                      )}
                      <div className={panel || step.remarksRow ? (panel ? '' : 'col-span-12') : 'col-span-9'}>
                        <RichTextField
                          value={step.operationDescription}
                          placeholder={step.remarksRow ? 'برچسب ردیف (مثلاً توضیحات Remarks:)' : 'شرح عملیات…'}
                          onChange={(operationDescription) =>
                            onUpdateProduct((prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                s.id === step.id ? { ...s, operationDescription } : s
                              ),
                            }))
                          }
                          ariaLabel={`شرح عملیات ${idx + 1}`}
                          insertableTokens={paramRefAnalysis?.tokens}
                          brokenTokens={paramRefAnalysis?.broken}
                        />
                        {(() => {
                          const was = changes?.steps.changed.get(step.id);
                          return was && was.operationDescription !== step.operationDescription ? (
                            <p className="mt-1 text-slate-600 leading-5">
                              در {baselineLabel}: «<span className="line-through decoration-red-400">{was.operationDescription || '—'}</span>»
                            </p>
                          ) : null;
                        })()}
                      </div>
                    </div>

                    {(() => {
                      const resolved = resolveDescription(step);
                      if (resolved === step.operationDescription) return null;
                      return (
                        <div className="text-xs text-slate-600">
                          <span className="font-bold">متن چاپی: </span>
                          {resolved}
                        </div>
                      );
                    })()}

                    {step.remarksRow ? null : step.chart?.grid ? (
                      // A table inside the steps («کنترل دمای تقطیر حلال»): its cells instead of measurements
                      <StepTableEditor
                        chart={step.chart}
                        onChange={(chart) =>
                          onUpdateProduct((prev) => ({
                            ...prev,
                            manufacturingSteps: prev.manufacturingSteps.map((s) => (s.id === step.id ? { ...s, chart } : s)),
                          }))
                        }
                      />
                    ) : (
                      <MeasurementFields
                        measurements={step.measurements}
                        onRemove={(measurements, what) =>
                          deleted(what, (prev) => ({
                            ...prev,
                            manufacturingSteps: prev.manufacturingSteps.map((s) => (s.id === step.id ? { ...s, measurements } : s)),
                          }))
                        }
                        onChange={(measurements, ownStep) =>
                          change(
                            (prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                s.id === step.id ? { ...s, measurements } : s
                              ),
                            }),
                            Boolean(ownStep)
                          )
                        }
                      />
                    )}

                    {/* Settings a step seldom needs: a second signature, a new page */}
                    <details className="group text-xs text-slate-600" open={Boolean(step.critical || step.forceNewPage || step.remarksRow)}>
                      <summary className="cursor-pointer select-none list-none inline-flex items-center gap-1 font-medium text-slate-700">
                        <ChevronLeft className="w-3.5 h-3.5 transition-transform motion-reduce:transition-none group-open:-rotate-90" aria-hidden="true" />
                        تنظیمات بیشتر
                      </summary>
                    <div className="mt-2 flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(step.critical)}
                          onChange={(e) =>
                            stepChange((prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                s.id === step.id ? { ...s, critical: e.target.checked || undefined } : s
                              ),
                            }))
                          }
                          className="rounded border-slate-300 text-red-700"
                        />
                        <span className="text-slate-800">مرحلهٔ بحرانی (امضای انجام‌دهنده و تأییدکننده)</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(step.forceNewPage)}
                          onChange={(e) =>
                            stepChange((prev) => ({
                              ...prev,
                              manufacturingSteps: prev.manufacturingSteps.map((s) =>
                                s.id === step.id ? { ...s, forceNewPage: e.target.checked } : s
                              ),
                            }))
                          }
                          className="rounded border-slate-300 text-brand-700"
                        />
                        <span className="text-slate-800">شروع در صفحهٔ جدید A4</span>
                      </label>
                      {!step.chart && (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(step.remarksRow)}
                            onChange={(e) => setRemarksRow(step.id, e.target.checked)}
                            className="rounded border-slate-300 text-brand-700"
                          />
                          <span className="text-slate-800">ردیف توضیحات سراسری (بی تجهیز، تاریخ، نتایج و امضا)</span>
                        </label>
                      )}
                    </div>
                    </details>
                  </div>

                  {/* In the side panel the row actions sit above the fields, so the fields keep the width */}
                  <div className={`flex items-center gap-1 pt-0.5 ${panel ? 'order-first w-full justify-between border-b border-brand-200/70 pb-1.5' : ''}`}>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => idx > 0 && openStep(product.manufacturingSteps[idx - 1].id)}
                        className={`${menuTrigger} disabled:opacity-40 disabled:cursor-not-allowed`}
                        title="رفتن به مرحلهٔ قبلی"
                        aria-label="مرحلهٔ قبلی"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => !isLast && openStep(product.manufacturingSteps[idx + 1].id)}
                        className={`${menuTrigger} disabled:opacity-40 disabled:cursor-not-allowed`}
                        title="رفتن به مرحلهٔ بعدی"
                        aria-label="مرحلهٔ بعدی"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInsertStepAfter(idx)}
                        className={menuTrigger}
                        title="درج مرحلهٔ جدید زیر این ردیف"
                        aria-label={`درج مرحله زیر مرحلهٔ ${toPersianDigits(idx + 1)}`}
                      >
                        <BetweenHorizontalEnd className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setOpenStepId(null)} className={menuTrigger} title="بستن این مرحله" aria-label={`بستن مرحلهٔ ${toPersianDigits(idx + 1)}`}>
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <Menu
                        trigger={<MoreHorizontal className="w-4 h-4" />}
                        triggerClassName={menuTrigger}
                        triggerLabel={`کارهای مرحلهٔ ${toPersianDigits(idx + 1)}`}
                        align="left"
                        floating
                        width="w-72"
                        groups={() => stepMenu(step, idx)}
                      />
                    </div>
                  </div>
                </div>
                </React.Fragment>
                );
              })}
            </div>
            {/* Adding at the end; inserting above or below a step is in its «⋯» menu */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs">
              <button type="button" onClick={() => handleAddStep(false, false)} className="inline-flex items-center gap-1 font-semibold text-brand-800 hover:underline cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                افزودن مرحله در انتها
              </button>
              <button type="button" onClick={() => handleAddStep(true, true)} className="inline-flex items-center gap-1 text-slate-700 hover:text-brand-800 hover:underline cursor-pointer">
                <SplitSquareVertical className="w-3.5 h-3.5" />
                بخش تازه در صفحهٔ جدید
              </button>
              {/* Steps imported from Word before this rule kept a page break at every Word page */}
              {product.manufacturingSteps.some((st) => st.forceNewPage) && (
                <button
                  type="button"
                  onClick={() =>
                    undoable('تیک «شروع در صفحهٔ جدید» از همهٔ مراحل برداشته شد', (prev) => ({
                      ...prev,
                      manufacturingSteps: prev.manufacturingSteps.map(({ forceNewPage: _drop, ...st }) => st),
                    }))
                  }
                  className="inline-flex items-center gap-1 text-slate-700 hover:text-brand-800 hover:underline cursor-pointer"
                  title="تیک «شروع در صفحهٔ جدید A4» از همهٔ مراحل برداشته می‌شود تا صفحه‌ها تا ته پر شوند"
                >
                  برداشتن «صفحهٔ جدید» از {toPersianDigits(product.manufacturingSteps.filter((st) => st.forceNewPage).length)} مرحله
                </button>
              )}
              <span className="ms-auto text-slate-500">صفحه‌ها تا ته پر می‌شوند؛ فقط «شروع در صفحهٔ جدید» صفحه را می‌شکند</span>
            </div>
          </div>
        )}

        {pasteOpen && (
          <PasteMaterialsDialog
            onClose={() => setPasteOpen(false)}
            onAdd={(items) => {
              stepChange((prev) => ({ ...prev, bomItems: [...prev.bomItems, ...items] }));
              notifySuccess(`${toPersianDigits(items.length)} ماده اولیه افزوده شد`, { label: 'واگرد', run: undo });
            }}
          />
        )}

        {insertTableAfter !== null && (
          <InsertTableDialog
            onInsert={(chart) =>
              stepChange((prev) => ({
                ...prev,
                manufacturingSteps: insertTableStep(
                  prev.manufacturingSteps,
                  insertTableAfter,
                  chart,
                  rowId('step')
                ),
              }))
            }
            onClose={() => setInsertTableAfter(null)}
          />
        )}

        {/* TAB 2: BOM (BATCH SHEET) EDITOR */}
        {activeTab === 'BOM' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddBomItem}
                  className="btn btn-sm btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن ردیف ماده اولیه (BOM)
                </button>
                <button type="button" onClick={() => setPasteOpen(true)} className="btn btn-sm btn-secondary" title="چند ردیف کپی‌شده از Excel را یک‌جا اضافه کنید">
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  چسباندن از Excel
                </button>
                {allowFixedPageEdit && (
                  <button
                    type="button"
                    onClick={() => openFixedSection('bomMeta')}
                    className="btn btn-sm btn-ghost"
                  >
                    عنوان و امضاهای بچ‌شیت
                  </button>
                )}
              </div>
              <span className="text-xs text-slate-600">
                هر صفحه فرم بچ‌شیت گنجایش ۲۴ ردیف ماده اولیه را دارد (ردیف ۲۵ به صورت خودکار به صفحه بعد می‌رود).
              </span>
            </div>

            <div className={listBox} role="group" aria-label="جدول مواد اولیه">
              <div className={`${bomCols} ${tableHead}`} aria-hidden="true">
                <span />
                <span className="text-center">ردیف</span>
                <span>کد کالا</span>
                <span>نام ماده</span>
                <span className="text-center">واحد</span>
                <span />
                <span className="col-start-3 col-span-3 font-normal">زیر هر ماده: مقدار ± تلورانس، رفتار در سایز دیگر</span>
              </div>
              {product.bomItems.length === 0 && (
                <div className="px-4 py-8 text-center text-sm text-slate-600">
                  {(product as { blendOfProductId?: string }).blendOfProductId || product.pelletRole ? (
                    <p>فرم بچ‌شیت این سند خالی چاپ می‌شود و در تولید با دست پر می‌شود؛ ردیف مواد اولیه لازم نیست.</p>
                  ) : (
                    <p>هنوز ماده‌ای در فرمول ساخت (BOM) نیست.</p>
                  )}
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={handleAddBomItem} className="btn btn-sm btn-primary">
                      <Plus className="w-3.5 h-3.5" />
                      افزودن ماده اولیه
                    </button>
                    <button type="button" onClick={() => setPasteOpen(true)} className="btn btn-sm btn-secondary">
                      چسباندن از Excel
                    </button>
                  </div>
                </div>
              )}
              {product.bomItems.map((item, idx) => (
                <div
                  key={item.id}
                  data-row-id={item.id}
                  {...moveBom.row(idx)}
                  className={`calm-row relative px-2 py-1 ${bomCols} text-xs bg-white ${changes ? mark(changes.bom.added.has(item.id), changes.bom.changed.has(item.id)) : ''}`}
                >
                  {moveBom.lineBefore(idx) && <DropLine />}
                  {idx === product.bomItems.length - 1 && moveBom.lineBefore(idx + 1) && <DropLine end />}
                  <span {...moveBom.handle(idx)} className={gripClass} title="برای جابه‌جایی بکشید (یا Alt+↑ / Alt+↓ در ردیف)" aria-hidden="true">
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-mono-num font-bold text-slate-600 text-center">
                    {toPersianDigits(idx + 1)}
                  </span>
                  <input
                    type="text"
                    value={item.materialCode}
                    placeholder="کد کالا"
                    onChange={(e) =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        bomItems: prev.bomItems.map((b) =>
                          b.id === item.id ? { ...b, materialCode: e.target.value } : b
                        ),
                      }))
                    }
                    className="w-full min-w-0 border border-slate-300 rounded px-2 py-1 font-mono-num text-xs"
                    aria-label={`کد کالای ردیف ${idx + 1}`}
                  />
                  <DirectionInput
                    value={item.materialName}
                    placeholder="نام ماده اولیه / ملزومات"
                    onChange={(next) =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        bomItems: prev.bomItems.map((b) => (b.id === item.id ? { ...b, materialName: next } : b)),
                      }))
                    }
                    className="w-full min-w-0"
                    scripts
                    ariaLabel={`نام ماده ردیف ${idx + 1}`}
                  />
                  <DirectionInput
                    value={item.unit}
                    placeholder="واحد"
                    onChange={(next) =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        bomItems: prev.bomItems.map((b) => (b.id === item.id ? { ...b, unit: next } : b)),
                      }))
                    }
                    className="w-full min-w-0"
                    inputClassName="text-center"
                    ariaLabel={`واحد ردیف ${idx + 1}`}
                  />
                  {/* The amount on a second line, under the code and name */}
                  <div className="row-start-2 col-start-3 col-span-3">
                  <BomQuantityFields
                    item={item}
                    onChange={(next) =>
                      onUpdateProduct((prev) => ({
                        ...prev,
                        bomItems: prev.bomItems.map((b) => (b.id === item.id ? next : b)),
                      }))
                    }
                  />
                  </div>
                  <Menu
                    trigger={<MoreHorizontal className="w-4 h-4" />}
                    triggerClassName={menuTrigger}
                    triggerLabel={`کارهای ردیف ${toPersianDigits(idx + 1)}`}
                    align="left"
                    floating
                    groups={listMenu(
                      product.bomItems,
                      idx,
                      (fn, gone) => {
                        const run = (prev: BprProduct) => ({ ...prev, bomItems: fn(prev.bomItems) });
                        if (gone) deleted(gone, run);
                        else stepChange(run);
                      },
                      () => blankBomItem(rowId('bom')),
                      (row) => copyBomItem(row, rowId('bom')),
                      'ماده اولیه'
                    )}
                  />
                  {changes && (changes.bom.added.has(item.id) || changes.bom.changed.has(item.id)) && (
                    // Under the row, so the row keeps its fields on one line
                    <span className="col-span-full ps-14 flex items-center gap-2 text-slate-600">
                      {markChip(changes.bom.added.has(item.id), changes.bom.changed.has(item.id))}
                      {(() => {
                        const was = changes.bom.changed.get(item.id);
                        return was ? (
                          <span>
                            در {baselineLabel}: {was.materialName}، <span className="font-mono-num">{was.standardAmount || '—'}</span> {was.unit}
                          </span>
                        ) : null;
                      })()}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: BATCH RECONCILIATION ROWS */}
        {activeTab === 'RECONCILIATION' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    undoable('۶ ردیف به فرم تطبیق بچ افزوده شد', (prev) => ({
                      ...prev,
                      reconciliationRows: withMoreReconciliationRows(prev.reconciliationRows, prev.bomItems, 6, () => rowId('rec')),
                    }))
                  }
                  className="btn btn-sm btn-primary"
                  title="افزودن ۶ ردیف به فرم تطبیق بچ (بیش از ۲۴ ردیف، ۲ صفحه‌ای می‌شود)"
                >
                  <FilePlus2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  افزودن ۶ ردیف
                </button>
                <button
                  type="button"
                  onClick={() =>
                    undoable(
                      product.reconciliationRows.length
                        ? `${toPersianDigits(product.reconciliationRows.length)} ردیف فرم تطبیق بچ با ${toPersianDigits(product.bomItems.length)} قلم BOM جایگزین شد`
                        : `${toPersianDigits(product.bomItems.length)} ردیف از BOM به فرم تطبیق بچ افزوده شد`,
                      (prev) => ({ ...prev, reconciliationRows: reconciliationFromBom(prev.bomItems, () => rowId('rec')) })
                    )
                  }
                  className="btn btn-sm btn-secondary"
                  title="جایگزینی ردیف‌های تطبیق بچ با اقلام BOM"
                >
                  <FlaskConical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  همگام‌سازی با BOM ({toPersianDigits(product.bomItems.length)} قلم)
                </button>
                {allowFixedPageEdit && (
                  <button
                    type="button"
                    onClick={() => openFixedSection('reconciliationMeta')}
                    className="btn btn-sm btn-ghost"
                  >
                    عنوان، فرمول و امضاها
                  </button>
                )}
              </div>
              <span className="text-xs text-slate-600">
                تعداد ردیف فعلی فرم تطبیق بچ: {toPersianDigits(product.reconciliationRows.length)} ردیف ({toPersianDigits(pagination.summary.reconciliationPages)} صفحه)
              </span>
            </div>
          </div>
        )}

        {/* TAB 5: WEIGHING & PACKAGING CONTAINERS */}
        {activeTab === 'PACKAGING' && hasPackagingForm && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => resizePackRows(packRows + 1)} className="btn btn-sm btn-primary">
                <Plus className="w-3.5 h-3.5" />
                افزودن ۱ ردیف
              </button>
              <button type="button" onClick={() => resizePackRows(packRows + 16)} className="btn btn-sm btn-secondary">
                <Plus className="w-3.5 h-3.5" />
                افزودن ۱۶ ردیف (نیم صفحه)
              </button>
              <button type="button" onClick={() => resizePackRows(packRows + 32)} className="btn btn-sm btn-secondary">
                <FilePlus2 className="w-3.5 h-3.5" />
                افزودن یک صفحه (۳۲ ظرف)
              </button>
              <button type="button" onClick={() => resizePackRows(packRows - 1)} disabled={packRows <= 1} className="btn btn-sm btn-ghost text-red-600">
                <Trash2 className="w-3.5 h-3.5" />
                حذف آخرین ردیف
              </button>
              {allowFixedPageEdit && (
                <button
                  type="button"
                  onClick={() => openFixedSection('weighingPackagingMeta')}
                  className="btn btn-sm btn-ghost"
                >
                  عنوان و امضاها
                </button>
              )}
            </div>
            <span className="text-xs text-slate-600">
              تعداد ظرف‌های فرم توزین و بسته‌بندی: {toPersianDigits(packRows)} ردیف ({toPersianDigits(pagination.summary.packagingPages)} صفحه، هر صفحه ۳۲ ظرف)
            </span>
          </div>
        )}

        {/* Packaging materials printed on the packaging control / mixed lots forms */}
        {activeTab === 'MATERIALS' && hasMaterialsForm && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    stepChange((prev) => ({
                      ...prev,
                      packagingMaterials: [
                        ...prev.packagingMaterials,
                        blankPackagingRow(rowId('pkg')),
                      ],
                    }))
                  }
                  className="btn btn-sm btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  افزودن ردیف ماده بسته‌بندی
                </button>
                {allowFixedPageEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      openFixedSection(
                        resolveForms(product).includes('MIXED_LOTS') ? 'mixedLotsMeta' : 'packagingControl'
                      )
                    }
                    className="btn btn-sm btn-ghost"
                  >
                    بخش‌های ثابت و امضاهای این صفحه
                  </button>
                )}
              </div>
              <span className="text-xs text-slate-600">شماره آنالیز و مقدار مصرفی در تولید نوشته می‌شود.</span>
            </div>
            <div className={listBox} role="group" aria-label="جدول مواد بسته‌بندی">
              {product.packagingMaterials.length > 0 && (
                <div className={`${pkgCols} ${tableHead}`} aria-hidden="true">
                  <span />
                  <span className="text-center">ردیف</span>
                  <span>نام ماده بسته‌بندی</span>
                  <span className="text-center">واحد</span>
                  <span>مقدار درخواستی</span>
                  <span />
                </div>
              )}
              {product.packagingMaterials.map((row, idx) => {
                const set = (patch: Partial<typeof row>) =>
                  onUpdateProduct((prev) => ({
                    ...prev,
                    packagingMaterials: prev.packagingMaterials.map((r) => (r.id === row.id ? { ...r, ...patch } : r)),
                  }));
                return (
                  <div
                    key={row.id}
                    data-row-id={row.id}
                    {...movePackaging.row(idx)}
                    className={`calm-row relative px-2 py-1 ${pkgCols} text-xs bg-white ${changes ? mark(changes.packaging.added.has(row.id), changes.packaging.changed.has(row.id)) : ''}`}
                  >
                    {movePackaging.lineBefore(idx) && <DropLine />}
                    {idx === product.packagingMaterials.length - 1 && movePackaging.lineBefore(idx + 1) && <DropLine end />}
                    <span {...movePackaging.handle(idx)} className={gripClass} title="برای جابه‌جایی بکشید (یا Alt+↑ / Alt+↓ در ردیف)" aria-hidden="true">
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-mono-num font-bold text-slate-600 text-center">{toPersianDigits(idx + 1)}</span>
                    <DirectionInput
                      value={row.materialName}
                      placeholder="نام ماده بسته‌بندی"
                      onChange={(next) => set({ materialName: next })}
                      className="w-full min-w-0"
                      scripts
                      ariaLabel={`نام ماده بسته‌بندی ردیف ${idx + 1}`}
                    />
                    <DirectionInput
                      value={row.unit}
                      placeholder="واحد"
                      onChange={(next) => set({ unit: next })}
                      className="w-full min-w-0"
                      inputClassName="text-center"
                      ariaLabel={`واحد ردیف ${idx + 1}`}
                    />
                    <input
                      value={row.requestedAmount}
                      placeholder="مقدار درخواستی"
                      onChange={(e) => set({ requestedAmount: e.target.value })}
                      className="w-full min-w-0 border border-slate-300 rounded px-2 py-1 text-xs font-mono-num"
                      aria-label={`مقدار درخواستی ردیف ${idx + 1}`}
                    />
                    <Menu
                      trigger={<MoreHorizontal className="w-4 h-4" />}
                      triggerClassName={menuTrigger}
                      triggerLabel={`کارهای ردیف ${toPersianDigits(idx + 1)}`}
                      align="left"
                      floating
                      groups={listMenu(
                        product.packagingMaterials,
                        idx,
                        (fn, gone) => {
                          const run = (prev: BprProduct) => ({ ...prev, packagingMaterials: fn(prev.packagingMaterials) });
                          if (gone) deleted(gone, run);
                          else stepChange(run);
                        },
                        () => blankPackagingRow(rowId('pkg')),
                        (r) => copyPackagingRow(r, rowId('pkg')),
                        'ردیف'
                      )}
                    />
                    {changes && (changes.packaging.added.has(row.id) || changes.packaging.changed.has(row.id)) && (
                      <span className="col-span-full ps-14">{markChip(changes.packaging.added.has(row.id), changes.packaging.changed.has(row.id))}</span>
                    )}
                  </div>
                );
              })}
              {product.packagingMaterials.length === 0 && <p className="p-3 text-xs text-slate-600">ردیفی نیست؛ فرم با سطرهای خالی چاپ می‌شود.</p>}
            </div>
          </div>
        )}

        {/* EXTRA FORMS (فرم ضمیمه) */}
        {activeTab === 'EXTRA' && (
          <ExtraFormsEditor
            product={product}
            onChange={onUpdateProduct}
            onStep={stepChange}
            onDelete={deleted}
            focusFormId={focus?.tab === 'EXTRA' ? focus.rowId : undefined}
            loadSources={loadExtraFormSources}
          />
        )}

        {/* FIXED PAGES (صفحات ثابت — فقط در ویرایش پیش از ذخیره ورود از Word) */}
        {allowFixedPageEdit && activeTab === 'FIXED_PAGE' && (
          <FixedPageEditor
            product={product}
            selectedKey={selectedFixedPage}
            onSelectKey={(k) => {
              setSelectedFixedPage(k);
              onSelectFixedPage?.(k);
            }}
            onChange={onUpdateProduct}
            onStep={stepChange}
            onUndoable={undoable}
          />
        )}

        {/* TAB 4: METADATA & GMP HEADER EDITOR */}
        {activeTab === 'META' && (
          <div className={`grid grid-cols-1 ${panel ? 'sm:grid-cols-2' : 'md:grid-cols-4'} gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs`}>
            <div>
              <label htmlFor="meta-name-fa" className="block font-semibold text-slate-700 mb-1">نام فارسی محصول:</label>
              <input
                id="meta-name-fa"
                type="text"
                value={product.nameFa}
                onChange={(e) =>
                  onUpdateProduct((prev) => ({ ...prev, nameFa: e.target.value }))
                }
                onBlur={() =>
                  onUpdateProduct((prev) => {
                    const nameFa = normalizeProductName(prev.nameFa, prev.nameEn);
                    return nameFa === prev.nameFa ? prev : { ...prev, nameFa };
                  })
                }
                title="اعداد با رقم لاتین و فاصله پیش از ٪ نوشته می‌شوند (مثلاً 8.5 %)"
                className="field h-9 text-xs"
              />
            </div>
            <div>
              <label htmlFor="meta-name-en" className="block font-semibold text-slate-700 mb-1">
                نام انگلیسی محصول (Product Name):
              </label>
              <input
                id="meta-name-en"
                type="text"
                dir="ltr"
                value={product.nameEn}
                onChange={(e) =>
                  onUpdateProduct((prev) => ({ ...prev, nameEn: e.target.value }))
                }
                className="field h-9 text-xs"
              />
            </div>
            <div>
              <label htmlFor="meta-batch-size" className="block font-semibold text-slate-700 mb-1">
                سایز بچ مرجع فرمول (Reference Batch Size):
              </label>
              <div className="flex gap-1.5" dir="ltr">
                <NumberField
                  value={product.batchSizeNumeric || undefined}
                  ariaLabel="سایز بچ مرجع فرمول"
                  onChange={(value, text) => {
                    if (value === undefined) {
                      if (text.trim() !== '') return;
                      onUpdateProduct((prev) => ({ ...prev, batchSizeNumeric: 0, batchSize: '' }));
                      return;
                    }
                    onUpdateProduct((prev) => ({
                      ...prev,
                      batchSizeNumeric: value,
                      batchSize: `${value} ${prev.batchSizeUnit}`.trim(),
                    }));
                  }}
                  className="field h-9 !text-left text-sm"
                />
                <input
                  id="meta-batch-size"
                  aria-label="واحد سایز بچ"
                  value={product.batchSizeUnit}
                  onChange={(e) =>
                    onUpdateProduct((prev) => ({
                      ...prev,
                      batchSizeUnit: e.target.value,
                      batchSize: `${prev.batchSizeNumeric} ${e.target.value}`.trim(),
                    }))
                  }
                  className="field h-9 w-16 px-2 font-mono-num text-center text-xs"
                />
              </div>
              <p className="text-xs text-slate-600 mt-1">
                مقادیر «متناسب» هنگام صدور بچ با سایز دیگر بر این اساس محاسبه می‌شوند.
              </p>
            </div>
            <div>
              <label htmlFor="meta-unit" className="block font-semibold text-slate-700 mb-1">واحد تولیدی:</label>
              <select
                id="meta-unit"
                value={product.unitId}
                disabled={!!unitLockedReason}
                aria-describedby={unitLockedReason ? 'editor-unit-locked' : undefined}
                onChange={(e) =>
                  onUpdateProduct((prev) => ({
                    ...prev,
                    unitId: e.target.value as ProductionUnitId,
                  }))
                }
                className="field h-9 text-xs"
              >
                {visibleUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameFa} ({u.code})
                  </option>
                ))}
              </select>
              {unitLockedReason && (
                <p id="editor-unit-locked" className="mt-1 text-xs text-slate-600">
                  {unitLockedReason}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="meta-type" className="block font-semibold text-slate-700 mb-1">نوع محصول:</label>
              <select
                id="meta-type"
                value={product.productType}
                onChange={(e) => {
                  const type = e.target.value as ProductType;
                  const name = PRODUCT_TYPES.find((t) => t.id === type)?.nameFa ?? type;
                  // The forms follow the type: said, with a way back, as the chosen forms are replaced
                  undoable(`نوع محصول «${name}» شد و فرم‌های بچ‌رکورد به فرم‌های همین نوع برگشت`, (prev) => ({
                    ...prev,
                    productType: type,
                    isMainProduct: type !== 'INTERMEDIATE',
                    forms: defaultFormsFor(type),
                  }));
                }}
                className="field h-9 text-xs"
              >
                {PRODUCT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nameFa}
                  </option>
                ))}
              </select>
            </div>
            {/* Yield reference: shown when the returned record is checked, not printed */}
            <fieldset className={`${panel ? 'sm:col-span-2' : 'md:col-span-4 md:grid-cols-4'} border-t border-slate-200 pt-3 grid grid-cols-2 gap-3`}>
              <legend className="col-span-full font-semibold text-slate-700 mb-1">
                مرجع راندمان <span className="font-normal text-slate-600">(برای مقایسهٔ چشمی هنگام تحویل بچ‌رکورد؛ روی بچ‌رکورد چاپ نمی‌شود)</span>
              </legend>
              {(
                [
                  ['standardQuantity', `مقدار استاندارد محصول (در سایز ${product.batchSize || 'مرجع'})`],
                  ['unit', 'واحد'],
                  ['minPercent', 'حداقل راندمان مجاز (%)'],
                  ['maxPercent', 'حداکثر راندمان مجاز (%)'],
                ] as const
              ).map(([key, label]) => {
                const ref = product.yieldReference;
                const value = key === 'unit' ? ref?.unit ?? product.batchSizeUnit : ref?.[key] ?? '';
                return (
                  <label key={key} className="block">
                    <span className="block font-semibold text-slate-700 mb-1">{label}</span>
                    {key === 'unit' ? (
                      <input
                        id={`yield-${key}`}
                        type="text"
                        value={value}
                        dir="ltr"
                        onChange={(e) =>
                          onUpdateProduct((prev) => {
                            const current = prev.yieldReference ?? { standardQuantity: null, unit: prev.batchSizeUnit, minPercent: null, maxPercent: null };
                            return { ...prev, yieldReference: { ...current, unit: e.target.value } };
                          })
                        }
                        className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 font-mono-num"
                      />
                    ) : (
                      // Persian digits and «/» or «٫» are taken, as in every number of the editor
                      <NumberField
                        value={typeof value === 'number' ? value : undefined}
                        ariaLabel={label}
                        onChange={(parsed, text) => {
                          if (parsed === undefined && text.trim() !== '') return;
                          onUpdateProduct((prev) => {
                            const current = prev.yieldReference ?? { standardQuantity: null, unit: prev.batchSizeUnit, minPercent: null, maxPercent: null };
                            return { ...prev, yieldReference: { ...current, [key]: parsed ?? null } };
                          });
                        }}
                        className="w-full !text-left px-2.5 py-1.5 text-sm"
                      />
                    )}
                  </label>
                );
              })}
            </fieldset>
            <div className={`${panel ? 'sm:col-span-2' : 'md:col-span-4'} border-t border-slate-200 pt-3`}>
              <FormsFields
                forms={product.forms}
                productType={product.productType}
                onChange={(forms) => onUpdateProduct((prev) => ({ ...prev, forms }))}
              />
            </div>
          </div>
        )}
        </motion.div>
        </TextToolsProvider>
      </div>
    </div>
  );
};
