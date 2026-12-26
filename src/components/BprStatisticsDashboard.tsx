import { SavedViews } from './SavedViews';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  FileSpreadsheet,
  FileText,
  ListTree,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { BprProduct, ProductionUnitId } from '../types/bpr';
import { mayReprocess } from '../domain/reprocess';
import { toPersianDigits } from '../utils/pagination';
import { BatchTrackingPatch } from '../domain/batch';
import type { FirstPrints } from '../domain/issuance';
import { computeBatchStats, OVERDUE_IN_PRODUCTION_DAYS } from '../domain/reportStats';
import { batchesOfYear } from '../domain/batchList';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { YIELD_STATUS_FA } from '../domain/yield';
import { isQaReviewPending, QA_REVIEW_STATE_FA } from '../domain/qaReview';
import { Pager } from './ui/Pager';
import { ViewPanel } from './ui/MotionPanel';
import type { BatchListResponse } from '../domain/batchListApi';
import { BATCH_LIST_FILTERS, type BatchListStatus } from '../domain/batchListFilters';
import { api } from '../api/client';
import { batchReportWorkbook } from '../utils/batchReportXlsx';
import { downloadXlsx } from '../utils/xlsx';
import { EmptyState } from './ui/EmptyState';
import { getTodayJalaliParts } from '../utils/shamsiDate';
import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { PageHeader } from './ui/PageHeader';
import { YearFilter } from './ui/YearFilter';
import { SearchField } from './ui/SearchField';
import { SortColumn, SortSelect, SortTh, useTableSort } from './ui/SortableTable';
import { searchTerms } from '../utils/search';
import { useReportExport } from '../hooks/useReportExport';
import { useVisibleUnits } from '../hooks/useVisibleUnits';
import { useNarrowScreen } from '../hooks/useNarrowScreen';

type StatusFilter = BatchListStatus;
const STATUS_FILTERS = BATCH_LIST_FILTERS;

const LEDGER_COLUMNS: SortColumn<BprProduct>[] = [
  { key: 'batch', label: 'شماره بچ / سری ساخت', value: (b) => b.batchNo },
  { key: 'size', label: 'سایز بچ', value: (b) => b.batchSize },
  { key: 'issued', label: 'تاریخ صدور', value: (b) => b.issueDateFa },
  { key: 'returned', label: 'تاریخ برگشت بچ‌رکورد', value: (b) => b.returnDateFa },
  { key: 'archived', label: 'تاریخ بایگانی در آرشیو', value: (b) => b.archiveDateFa },
  { key: 'deviation', label: 'انحراف فرآیندی', value: (b) => (b.hasDeviation ? 1 : 0) },
  { key: 'reprocess', label: 'وضعیت ری‌پروسس', value: (b) => (b.isReprocessed || b.isReprocessBatch ? 1 : 0) },
];

/** A count in a comparison table: a quiet dash for none, the warning colour where it needs a look */
const Count = ({ n, warn = false }: { n: number; warn?: boolean }) =>
  n > 0 ? <span className={`font-mono-num font-semibold ${warn ? 'text-amber-800' : 'text-slate-900'}`}>{toPersianDigits(n)}</span> : <span className="text-slate-500">—</span>;

/** The total is in the batch-count column; the bar shows the archived share. */
const PartOf = ({ part, whole }: { part: number; whole: number }) => {
  const pct = whole > 0 ? Math.round((part / whole) * 100) : 0;
  const label = `${toPersianDigits(part)} از ${toPersianDigits(whole)} بچ (${toPersianDigits(pct)}٪)`;
  return (
    <span className="inline-flex items-center gap-2" title={label} aria-label={label}>
      <span className="font-mono-num font-semibold text-slate-900 whitespace-nowrap" aria-hidden="true">
        {toPersianDigits(part)}
      </span>
      <span className="w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden" aria-hidden="true">
        <span
          className="block h-full rounded-full bg-brand-600 transition-[width] duration-200 motion-reduce:transition-none"
          style={{ width: whole ? `${(part / whole) * 100}%` : 0 }}
        />
      </span>
    </span>
  );
};

const th = 'px-4 py-2 text-start text-xs font-semibold text-slate-600';
const td = 'px-4 py-2.5';

export interface BatchListPosition {
  batchId: string;
  search: string;
  page: number;
  scrollY: number;
}

interface BprStatisticsDashboardProps {
  /** Filters kept in the address: year, line, product and quick filter */
  params: ReportParams;
  onParams: (patch: ReportParamsPatch) => void;
  products: BprProduct[];
  onOpenBatch: (position: BatchListPosition) => void | Promise<void>;
  returnPosition?: BatchListPosition;
  /** Saves lifecycle tracking fields (return / archive / deviation / reprocess flag) */
  onUpdateTracking: (batchId: string, patch: BatchTrackingPatch) => void;
  /** Opens the reprocess request of a batch (absent when the user may not issue batches) */
  onStartReprocess?: (batchId: string) => void;
  /** False for roles that may only view the dashboard */
  canTrack: boolean;
  /** Alert limit set by the administrator (days in production) */
  alertDays?: number;
  /** First print of each batch, to tell an issued batch from one in production; null while not known */
  prints: FirstPrints | null;
  /** Customer complaints: the Excel file counts those of each batch */
  complaints: ReadonlyArray<{ batchId?: string }>;
  refreshVersion: number;
  onListItems: (items: BprProduct[]) => void;
}

export const BprStatisticsDashboard: React.FC<BprStatisticsDashboardProps> = ({
  params,
  onParams,
  products,
  onOpenBatch, returnPosition,
  onUpdateTracking,
  onStartReprocess,
  canTrack,
  alertDays = OVERDUE_IN_PRODUCTION_DAYS,
  prints,
  complaints,
  refreshVersion,
  onListItems,
}) => {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const narrowScreen = useNarrowScreen();
  // Year, line and product are kept in the address, so the back button steps up one level
  const thisYear = String(getTodayJalaliParts().jy);
  const selectedYear = params.year ?? thisYear;
  const setSelectedYear = (y: string) => onParams({ year: y === thisYear ? null : y });
  const selectedUnitId = (PRODUCTION_UNITS.some((u) => u.id === params.line) ? params.line : null) as ProductionUnitId | null;
  const setSelectedUnitId = (id: ProductionUnitId | null) => onParams({ line: id, product: null, status: null });
  const selectedSubstanceName = selectedUnitId ? (params.product ?? null) : null;
  const setSelectedSubstanceName = (name: string | null) => onParams({ product: name, status: null });
  // Search within the batch list
  const restore = useRef(returnPosition);
  const [dashboardSearch, setDashboardSearch] = useState(restore.current?.search ?? '');
  const [debouncedSearch, setDebouncedSearch] = useState(restore.current?.search ?? '');
  const [showQuickResults, setShowQuickResults] = useState(true);
  const quickSearchRef = useRef<HTMLInputElement>(null);
  const quickSearchBoxRef = useRef<HTMLElement>(null);
  const pendingQuickFocus = useRef<{ id: string; unitId: string; nameFa: string } | null>(null);
  // Quick status filter
  // The one row open for editing; the ledger is read-only otherwise, so a report is not changed by a stray click
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const statusFilter: StatusFilter = STATUS_FILTERS.find((f) => f.id === params.status)?.id ?? 'ALL';
  const setStatusFilter = (f: StatusFilter) => onParams({ status: f === 'ALL' ? null : f });

  useEffect(() => {
    if (!dashboardSearch) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedSearch(dashboardSearch), 250);
    return () => window.clearTimeout(timer);
  }, [dashboardSearch]);

  useEffect(() => {
    if (!showQuickResults || !searchTerms(dashboardSearch).length) return;
    const onPointerDown = (e: MouseEvent) => {
      if (quickSearchBoxRef.current && !quickSearchBoxRef.current.contains(e.target as Node)) setShowQuickResults(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQuickResults(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showQuickResults, dashboardSearch]);

  useEffect(() => {
    if (!editingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editingId]);

  const [loadedList, setLoadedList] = useState<{ key: string; data: BatchListResponse } | null>(null);
  const [knownYears, setKnownYears] = useState<string[]>([thisYear]);
  const [listError, setListError] = useState('');
  const [page, setPage] = useState(restore.current?.page ?? 1);
  const [reloadList, setReloadList] = useState(0);
  const pageSize = narrowScreen ? 10 : 25;
  const unitKey = visibleUnits.map((unit) => unit.id).join(',');
  const listKey = JSON.stringify([unitKey, selectedYear, selectedUnitId, selectedSubstanceName, statusFilter, debouncedSearch, params.sort, page, pageSize, refreshVersion, reloadList]);
  const list = loadedList?.key === listKey ? loadedList.data : null;
  const isSearching = dashboardSearch !== debouncedSearch;
  const resetKey = `${selectedYear}|${selectedUnitId}|${selectedSubstanceName}|${debouncedSearch}|${statusFilter}|${params.sort}|${pageSize}|${unitKey}`;
  const previousResetKey = useRef(resetKey);
  useEffect(() => {
    if (previousResetKey.current !== resetKey) {
      setPage(1);
      setEditingId(null);
    }
    previousResetKey.current = resetKey;
  }, [resetKey]);
  useEffect(() => {
    setEditingId(null);
  }, [page]);
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({
      units: unitKey, year: selectedYear, line: selectedUnitId ?? '', product: selectedSubstanceName ?? '',
      status: statusFilter, search: debouncedSearch, sort: params.sort ?? '', page: String(page), pageSize: String(pageSize),
    });
    api<BatchListResponse>('GET', `/batch-list?${query}`).then((result) => {
      if (!active) return;
      setLoadedList({ key: listKey, data: result });
      if (result.years?.length) setKnownYears(result.years.map(String));
      setListError('');
      onListItems(result.items);
    }).catch((error: unknown) => { if (active) setListError(error instanceof Error ? error.message : 'بارگذاری فهرست ممکن نشد.'); });
    return () => { active = false; };
  // The callback only caches page rows; changing its identity does not require another read.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);
  const availableYears = list?.years ?? knownYears;
  const quickMatches = list?.quickMatches ?? [];
  const unitSummaries = visibleUnits.map((unit) => ({
    unit, ...(list?.lines.find((line) => line.unitId === unit.id) ?? {
      substanceCount: 0, totalBatches: 0, archivedCount: 0, deviationCount: 0, reprocessedCount: 0,
    }),
  }));
  const activeUnitSummary = selectedUnitId ? unitSummaries.find((u) => u.unit.id === selectedUnitId) ?? null : null;
  const productById = useMemo(() => new Map(products.map((batch) => [batch.id, batch])), [products]);
  const substanceBatches = (list?.items ?? []).map((item) => productById.get(item.id) ?? item);
  const ledgerSort = useTableSort([], LEDGER_COLUMNS, params.sort, (v) => onParams({ sort: v }));
  const pagedBatches = {
    items: substanceBatches, page: list?.page ?? page, pageCount: list?.pageCount ?? 1,
    start: ((list?.page ?? page) - 1) * pageSize, total: list?.total ?? 0, setPage,
  };
  // Selecting a quick result filters the ledger first. Focus only after that response renders;
  // a later pointer or keyboard action means the user has chosen another destination.
  useLayoutEffect(() => {
    if (showQuickResults || !pendingQuickFocus.current) return;
    const cancel = () => { pendingQuickFocus.current = null; };
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    return () => {
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
    };
  }, [showQuickResults]);
  useLayoutEffect(() => {
    const pending = pendingQuickFocus.current;
    if (!pending || !list || selectedUnitId !== pending.unitId || selectedSubstanceName !== pending.nameFa) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected && active !== quickSearchRef.current) {
      pendingQuickFocus.current = null;
      return;
    }
    const open = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-open-batch]'))
      .find(button => button.dataset.openBatch === pending.id && button.getClientRects().length && !button.disabled);
    (open ?? quickSearchRef.current)?.focus({ preventScroll: true });
    open?.scrollIntoView({ block: 'nearest' });
    pendingQuickFocus.current = null;
  }, [list, selectedUnitId, selectedSubstanceName]);
  useLayoutEffect(() => {
    const position = restore.current;
    if (!position) return;
    const open = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-open-batch]'))
      .find(button => button.dataset.openBatch === position.batchId && button.getClientRects().length);
    if (!open) return;
    let active = true;
    const restoreScroll = () => {
      if (!active || document.activeElement !== open) return;
      window.scrollTo({ top: position.scrollY, behavior: 'instant' });
      const box = open.getBoundingClientRect();
      if (box.bottom < 0 || box.top >= innerHeight) open.scrollIntoView({ block: 'center' });
    };
    open.focus({ preventScroll: true });
    restoreScroll();
    restore.current = undefined;
    // The browser can adjust scroll anchors while taking the new view-transition snapshot.
    const transition = document.activeViewTransition;
    if (transition) void transition.finished.then(restoreScroll);
    const frame = requestAnimationFrame(restoreScroll);
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [list]);

  // Update a specific batch's tracking fields; the status follows from the dates (src/domain/batch.ts)
  const handleUpdateBatchField = (
    batchId: string,
    field: keyof BatchTrackingPatch,
    value: BatchTrackingPatch[keyof BatchTrackingPatch],
    extraUpdates?: BatchTrackingPatch
  ) => {
    if (!canTrack) return;
    onUpdateTracking(batchId, { [field]: value, ...(extraUpdates || {}) });
  };

  /** What a batch shows, as table cells on a wide screen and as a card on a phone */
  const ledgerCells = (batch: BprProduct, idx: number) => {
    const editing = canTrack && editingId === batch.id;
    return {
      editing,
      no: toPersianDigits(pagedBatches.start + idx + 1),
      batchNo: (
        <>
          <div className="font-mono-num font-bold text-slate-900 text-sm" dir="ltr">
            {batch.batchNo}
          </div>
          {batch.isReprocessBatch && (
            <span className="chip chip-neutral mt-1">
              ری‌پروسس بچ مادر: <span dir="ltr" className="font-mono-num">{batch.parentBatchNo}</span>
            </span>
          )}
          {batch.reprocessChildrenBatchNos && batch.reprocessChildrenBatchNos.length > 0 && (
            <div className="text-xs text-slate-600 mt-1">
              تولید بچ ری‌پروسس: <span dir="ltr" className="font-mono-num">{batch.reprocessChildrenBatchNos.join(', ')}</span>
            </div>
          )}
          {batch.isBlendBatch && (
            <span className="chip chip-neutral mt-1">
              مخلوطی{batch.blendSourceBatchNos?.length ? <>: <span dir="ltr" className="font-mono-num">{batch.blendSourceBatchNos.join(', ')}</span></> : ''}
            </span>
          )}
        </>
      ),
      size: batch.batchSize,
      issue: (
        <>
          <div className="font-mono-num text-slate-900">{batch.issueDateFa || '—'}</div>
          {batch.issueDateEn && (
            <div className="text-xs text-slate-600 font-mono-num mt-1" dir="ltr" title="تاریخ میلادی صفحه اول">
              {batch.issueDateEn}
            </div>
          )}
        </>
      ),
      ret: (
        <>
          {!editing ? (
            <span className="font-mono-num">{batch.returnDateFa || '—'}</span>
          ) : (
          <ShamsiDatePicker
            value={batch.returnDateFa || ''}
            compact
            allowClear
            placeholder="انتخاب تاریخ برگشت…"
            onChange={(shamsiStr) =>
              handleUpdateBatchField(batch.id, 'returnDateFa', shamsiStr)
            }
          />
          )}
        </>
      ),
      archive: (
        <>
          {/* Archiving waits for the QA decision on a deviation / out-of-range yield */}
          {!batch.archiveDateFa && isQaReviewPending(batch) ? (
            <span className="chip chip-warning" title="تا تصمیم مدیر تضمین کیفیت یا معاونت کیفیت، بچ بایگانی نمی‌شود">
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              منتظر بررسی QA
            </span>
          ) : !editing ? (
            <span className="font-mono-num">{batch.archiveDateFa || '—'}</span>
          ) : (
            <ShamsiDatePicker
              value={batch.archiveDateFa || ''}
              compact
              allowClear
              accentColor="teal"
              placeholder="انتخاب تاریخ بایگانی…"
              onChange={(shamsiStr) =>
                handleUpdateBatchField(batch.id, 'archiveDateFa', shamsiStr)
              }
            />
          )}
        </>
      ),
      deviation: (
        <>
          {editing ? (
            <label className="inline-flex items-center gap-1.5 pointer-coarse:min-h-11 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={batch.hasDeviation}
                onChange={(e) => handleUpdateBatchField(batch.id, 'hasDeviation', e.target.checked)}
                className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 w-4 h-4"
              />
              <span className={`font-semibold ${batch.hasDeviation ? 'text-amber-800' : 'text-slate-600'}`}>
                {batch.hasDeviation ? 'دارای انحراف' : 'بدون انحراف'}
              </span>
            </label>
          ) : (
            <span className={`font-semibold ${batch.hasDeviation ? 'text-amber-800' : 'text-slate-600'}`}>
              {batch.hasDeviation ? 'دارای انحراف' : 'بدون انحراف'}
            </span>
          )}

          {batch.hasDeviation &&
            (editing ? (
              <input
                type="text"
                maxLength={300}
                value={batch.deviationDescription || ''}
                placeholder="شماره گزارش انحراف یا شرح…"
                aria-label={`شرح انحراف بچ ${batch.batchNo}`}
                onChange={(e) => handleUpdateBatchField(batch.id, 'deviationDescription', e.target.value)}
                className="field w-full mt-1 h-8 text-xs"
              />
            ) : (
              batch.deviationDescription && <div className="mt-1 text-xs text-slate-700">{batch.deviationDescription}</div>
            ))}
          {batch.deviationFormNo && (
            <div className="mt-1 text-xs text-amber-900">
              فرم انحراف: <span className="font-mono-num" dir="ltr">{batch.deviationFormNo}</span>
            </div>
          )}
          {/* Final yield and QA review grouped distinctly under the deviation line */}
          {(batch.yieldPercent !== undefined || batch.qaReview) && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-100 space-y-1">
              {batch.yieldPercent !== undefined && (
                <div className={`text-xs ${batch.yieldStatus && batch.yieldStatus !== 'IN_RANGE' ? 'text-amber-900 font-semibold' : 'text-slate-600'}`}>
                  راندمان {toPersianDigits(batch.yieldPercent)}٪{batch.yieldStatus ? `، ${YIELD_STATUS_FA[batch.yieldStatus]}` : ''}
                </div>
              )}
              {batch.qaReview && (
                <div
                  className={`text-xs font-semibold ${
                    batch.qaReview.status === 'ACCEPTED' ? 'text-emerald-800' : batch.qaReview.status === 'REJECTED' ? 'text-red-700' : 'text-amber-900'
                  }`}
                  title={batch.qaReview.note}
                >
                  تصمیم QA: {QA_REVIEW_STATE_FA[batch.qaReview.status]}
                  {batch.qaReview.decidedBy && <span className="block font-normal text-slate-600">{batch.qaReview.decidedBy}</span>}
                </div>
              )}
            </div>
          )}
        </>
      ),
      reprocess: (
        <>
          <div className="space-y-1.5">
            <span className={`font-bold ${batch.isReprocessed || batch.isReprocessBatch ? 'text-slate-900' : 'text-slate-600'}`}>
              {batch.isReprocessBatch ? 'بچ ری‌پروسس' : batch.isReprocessed ? 'ری‌پروسس شده' : 'عادی'}
            </span>
            {onStartReprocess && batch.reprocessApproval?.status !== 'PENDING' && mayReprocess(batch) && (
              <div>
                <button
                  type="button"
                  onClick={() => onStartReprocess(batch.id)}
                  aria-label={`صدور بچ ری‌پروسس برای ${batch.batchNo}`}
                  className="btn btn-sm btn-secondary pointer-coarse:min-h-11"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  صدور بچ ری‌پروسس
                </button>
              </div>
            )}
          </div>
        </>
      ),
      actions: (
        <>
          <div className="flex flex-col items-stretch justify-center gap-1.5">
            {canTrack && (
              <button
                type="button"
                onClick={() => setEditingId(editing ? null : batch.id)}
                className={`btn btn-sm pointer-coarse:min-h-11 ${editing ? 'btn-primary' : 'btn-ghost'}`}
                aria-pressed={editing}
                aria-label={editing ? `بستن ویرایش بچ ${batch.batchNo} (تغییرات ذخیره شده‌اند)` : `ویرایش تاریخ برگشت، بایگانی و انحراف بچ ${batch.batchNo}`}
              >
                {editing ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                {editing ? 'بستن ویرایش' : 'ویرایش'}
              </button>
            )}
            {editing && <span className="text-xs text-slate-600 text-center">ذخیرهٔ خودکار</span>}
            <button
              type="button"
              data-open-batch={batch.id}
              aria-label={`باز کردن بچ ${batch.batchNo}`}
              aria-busy={openingId === batch.id}
              onClick={() => {
                setOpeningId(batch.id);
                void Promise.resolve(onOpenBatch({ batchId: batch.id, search: dashboardSearch, page: pagedBatches.page, scrollY: window.scrollY }))
                  .catch((error: unknown) => setListError(error instanceof Error ? error.message : 'باز کردن بچ ممکن نشد.'))
                  .finally(() => setOpeningId(null));
              }}
              disabled={openingId !== null}
              className="btn btn-sm btn-secondary pointer-coarse:min-h-11"
              title="باز کردن بچ: پیش‌نمایش، چاپ کنترل‌شده و برگشت"
            >
              {openingId === batch.id ? <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileText className="w-3.5 h-3.5" aria-hidden="true" />}
              {openingId === batch.id ? 'در حال باز کردن…' : 'باز کردن'}
            </button>
          </div>
        </>
      ),
    };
  };

  // Excel file of the selected year: summary sheet and one sheet per production line
  const exporter = useReportExport('BATCHES');
  const handleExportXlsx = async () => {
    // Export is an explicit action; fetch every row only when the user requests it.
    const data = await api<{ batches: BprProduct[] }>('GET', '/catalog');
    const yearFilteredProducts = batchesOfYear(data.batches.filter((b) => visibleUnits.some((u) => u.id === b.unitId)), selectedYear, getTodayJalaliParts().jy);
    const stats = computeBatchStats(yearFilteredProducts, Math.floor(Date.now() / 86_400_000), alertDays, prints);
    const now = new Date();
    downloadXlsx(
      `TEMAD_BPR_Batches_${selectedYear}.xlsx`,
      batchReportWorkbook({
        batches: yearFilteredProducts,
        stats,
        year: selectedYear,
        todayDay: Math.floor(now.getTime() / 86_400_000),
        todayFa: now.toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' }),
        overdueDays: alertDays,
        prints,
        complaints,
        units: visibleUnits,
      })
    );
  };

  return (
    <div className="page" dir="rtl">
      <PageHeader
        title="فهرست بچ‌ها"
        icon={ListTree}
        description="بچ‌ها به تفکیک خط تولید و محصول، با وضعیت صدور، برگشت، بایگانی، انحراف و ری‌پروسس؛ شاخص‌های دوره در داشبورد است"
        actions={
          <>
          <YearFilter years={availableYears} value={selectedYear} onChange={setSelectedYear} />
          <button
            type="button"
            onClick={() => exporter.run('XLSX', selectedYear === 'ALL' ? 'همهٔ سال‌ها' : `سال ${selectedYear}`, handleExportXlsx)}
            disabled={!!exporter.busy}
            className="btn btn-secondary pointer-coarse:min-h-11"
            title="خروجی شامل همهٔ خطوط مجاز شما در سال انتخاب‌شده است (خلاصه + یک برگه برای هر خط)"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            خروجی اکسل
          </button>
          </>
        }
      />
      {exporter.notice}
      {listError && (
        <p role="alert" className="card p-3 flex flex-wrap items-center gap-2 text-sm text-red-800 border-red-200 bg-red-50">
          <span>{listError}</span>
          <button type="button" className="btn btn-sm btn-secondary pointer-coarse:min-h-11" onClick={() => setReloadList((n) => n + 1)}>تلاش دوباره</button>
        </p>
      )}
      <SavedViews screen="ledger" params={params} search={dashboardSearch} onSearch={(search) => { setDashboardSearch(search); setDebouncedSearch(search); setShowQuickResults(true); }} onParams={onParams} onRefresh={() => setReloadList((n) => n + 1)} />
      <section ref={quickSearchBoxRef} className="relative card p-3 space-y-2" aria-label="جستجوی سریع بچ">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="batch-list-quick-search" className="text-sm font-semibold text-slate-900">جستجوی سریع شماره بچ</label>
          <span className="ui-caption text-slate-600">در {selectedYear === 'ALL' ? 'همهٔ سال‌ها' : `سال ${toPersianDigits(selectedYear)}`} و خطوط مجاز شما</span>
        </div>
        <SearchField
          value={dashboardSearch}
          inputRef={quickSearchRef}
          onChange={(search) => { setDashboardSearch(search); setShowQuickResults(true); }}
          placeholder="شماره بچ را وارد کنید…"
          label="جستجوی شماره بچ در همهٔ خطوط و محصولات"
          className="w-full"
          inputProps={{ id: 'batch-list-quick-search' }}
        />
        {showQuickResults && searchTerms(dashboardSearch).length > 0 && (
          <div className="sm:absolute sm:inset-x-3 sm:top-full sm:mt-1 z-20 rounded-lg border border-slate-200 bg-white sm:shadow-lg overflow-hidden" aria-live="polite">
            <p className="px-3 py-2 ui-caption text-slate-600 bg-slate-50 border-b border-slate-200">
              {isSearching || !list ? 'در حال جستجو…' : list.quickMatchCount ? `${toPersianDigits(list.quickMatchCount)} بچ یافت شد؛ برای دیدن فهرست محصول، یکی را انتخاب کنید.` : 'بچی با این شماره در سال انتخاب‌شده یافت نشد.'}
            </p>
            {!isSearching && quickMatches.length > 0 && (
              <ul className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                {quickMatches.slice(0, 10).map(batch => (
                  <li key={batch.id}>
                    <button
                      type="button"
                      onClick={() => {
                        pendingQuickFocus.current = { id: batch.id, unitId: batch.unitId, nameFa: batch.nameFa };
                        onParams({ line: batch.unitId, product: batch.nameFa, status: null });
                        setShowQuickResults(false);
                      }}
                      className="w-full min-h-11 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-start hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600 cursor-pointer"
                    >
                      <span className="font-mono-num font-semibold text-slate-900" dir="ltr">{batch.batchNo}</span>
                      <span className="text-xs text-slate-600">{PRODUCTION_UNITS.find(unit => unit.id === batch.unitId)?.nameFa}، {batch.nameFa}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!isSearching && (list?.quickMatchCount ?? 0) > 10 && <p className="px-3 py-2 ui-caption text-slate-600">۱۰ نتیجهٔ نخست نمایش داده شده است؛ شماره را دقیق‌تر وارد کنید.</p>}
          </div>
        )}
      </section>

      {/* Main Hierarchy: Level 1 (Production Lines) -> Level 2 (Substances) -> Level 3 (Batches) */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {/* Navigation Breadcrumb inside Hierarchy */}
        <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="مسیر فهرست بچ‌ها" className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            {selectedUnitId && (
              <button
                type="button"
                onClick={() => (selectedSubstanceName ? setSelectedSubstanceName(null) : setSelectedUnitId(null))}
                className="md:hidden btn btn-sm btn-ghost px-2 pointer-coarse:min-h-11 text-slate-700"
                aria-label={selectedSubstanceName ? 'بازگشت به فهرست مواد خط' : 'بازگشت به خطوط تولید'}
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUnitId(null);
                    setSelectedSubstanceName(null);
                  }}
                  aria-current={!selectedUnitId ? 'page' : undefined}
                  className={`touch-hit pointer-coarse:min-h-11 hover:text-brand-800 transition-colors cursor-pointer ${
                    !selectedUnitId ? 'text-brand-800 font-bold' : 'text-slate-600'
                  }`}
                >
                  خطوط تولید ({toPersianDigits(visibleUnits.length)} خط)
                </button>
              </li>

              {selectedUnitId && (
                <li className="flex items-center gap-2">
                  <ChevronLeft className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setSelectedSubstanceName(null)}
                    aria-current={!selectedSubstanceName ? 'page' : undefined}
                    className={`touch-hit pointer-coarse:min-h-11 hover:text-brand-800 transition-colors cursor-pointer ${
                      !selectedSubstanceName ? 'text-brand-800 font-bold' : 'text-slate-600'
                    }`}
                  >
                    {PRODUCTION_UNITS.find((u) => u.id === selectedUnitId)?.nameFa} ({toPersianDigits(activeUnitSummary?.substanceCount || 0)} ماده در حال تولید)
                  </button>
                </li>
              )}

              {selectedSubstanceName && (
                <li className="flex items-center gap-2">
                  <ChevronLeft className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  <span aria-current="page" className="chip chip-neutral font-bold text-slate-900">
                    {selectedSubstanceName}
                  </span>
                </li>
              )}
            </ol>
          </nav>

          <div className="text-xs text-slate-600">
            گزارش سال شمسی: <strong className="font-mono-num text-slate-900">{selectedYear === 'ALL' ? 'همه سال‌ها' : toPersianDigits(selectedYear)}</strong>
          </div>
        </div>

        {/* =========================================================================
            LEVEL 1: PRODUCTION LINES OVERVIEW
           ========================================================================= */}
        {!selectedUnitId && (
          // One row per line, so the lines compare down each column; a row opens the line's products
          <div aria-busy={!list}>
            {!list && (
              <div role="status" className="px-5 py-3 flex items-center gap-2 text-xs text-slate-600 bg-slate-50/50 border-b border-slate-100">
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none text-brand-800" aria-hidden="true" />
                در حال بارگذاری آمار خطوط تولید…
              </div>
            )}
            <ul className="md:hidden divide-y divide-slate-200" aria-label="خطوط تولید">
              {unitSummaries.map(item => (
                <li key={item.unit.id}>
                  <button type="button" onClick={() => setSelectedUnitId(item.unit.id)} className="w-full p-3 text-start space-y-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600 cursor-pointer">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block font-semibold text-slate-900">{item.unit.nameFa}</span>
                        <span className="block text-xs text-slate-600 text-end" dir="ltr" lang="en">{item.unit.nameEn}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 text-xs text-slate-600"><span dir="ltr" className="font-mono-num">{item.unit.code}</span><ChevronLeft className="w-4 h-4 text-slate-500" aria-hidden="true" /></span>
                    </span>
                    <span className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                      <span>مواد در حال ساخت: {list ? <Count n={item.substanceCount} /> : '…'}</span>
                      <span>بچ صادرشده: {list ? <Count n={item.totalBatches} /> : '…'}</span>
                      <span>بایگانی‌شده: {list ? <Count n={item.archivedCount} /> : '…'}</span>
                      <span>انحراف: {list ? <Count n={item.deviationCount} warn /> : '…'}</span>
                      <span>ری‌پروسس: {list ? <Count n={item.reprocessedCount} warn /> : '…'}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto">
            <table className="table-ui">
              <thead>
                <tr>
                  <th scope="col" className={th}>خط تولید</th>
                  <th scope="col" className={`${th} max-md:hidden`}>مواد در حال ساخت</th>
                  <th scope="col" className={th}>بچ صادرشده</th>
                  <th scope="col" className={`${th} max-md:hidden`}>بایگانی‌شده</th>
                  <th scope="col" className={th}>انحراف</th>
                  <th scope="col" className={th}>ری‌پروسس</th>
                  <th scope="col" className="w-8 max-md:hidden" aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {unitSummaries.map((item) => (
                  <tr
                    key={item.unit.id}
                    onClick={() => {
                      setSelectedUnitId(item.unit.id);
                      setSelectedSubstanceName(null);
                    }}
                    className="cursor-pointer hover:bg-slate-50 focus-within:bg-brand-50/60"
                  >
                    <td className={td}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedUnitId(item.unit.id);
                          setSelectedSubstanceName(null);
                        }}
                        className="grid w-full grid-cols-1 items-baseline gap-x-3 gap-y-0.5 text-start md:grid-cols-[minmax(4rem,max-content)_1fr] cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-brand-600"
                      >
                        <bdi dir="auto" className="whitespace-nowrap font-semibold text-slate-900">{item.unit.nameFa}</bdi>
                        <span dir="ltr" className="max-md:hidden justify-self-start chip chip-neutral font-mono-num whitespace-nowrap">{item.unit.code}</span>
                        <span className="col-span-full min-w-0 wrap-anywhere text-end text-xs text-slate-600" dir="ltr" lang="en">
                          {item.unit.nameEn}
                        </span>
                      </button>
                    </td>
                    <td className={`${td} max-md:hidden`}>
                      {list ? <Count n={item.substanceCount} /> : <span className="text-slate-500">…</span>}
                    </td>
                    <td className={td}>
                      {list ? <Count n={item.totalBatches} /> : <span className="text-slate-500">…</span>}
                    </td>
                    <td className={`${td} max-md:hidden`}>
                      {list ? <PartOf part={item.archivedCount} whole={item.totalBatches} /> : <span className="text-slate-500">…</span>}
                    </td>
                    <td className={td}>
                      {list ? <Count n={item.deviationCount} warn /> : <span className="text-slate-500">…</span>}
                    </td>
                    <td className={td}>
                      {list ? <Count n={item.reprocessedCount} warn /> : <span className="text-slate-500">…</span>}
                    </td>
                    <td className="pe-3 text-slate-500 max-md:hidden" aria-hidden="true">
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {/* =========================================================================
            LEVEL 2: SUBSTANCES / MATERIALS IN SELECTED PRODUCTION LINE
           ========================================================================= */}
        {selectedUnitId && !selectedSubstanceName && (
          <div className="p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">مواد و محصولات فعال در {activeUnitSummary?.unit.nameFa}</h3>
              <p className="ui-caption text-slate-600 mt-0.5">برای ثبت تاریخ برگشت و بایگانی، ماده را انتخاب کنید.</p>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden" aria-busy={!list}>
              {!list ? (
                <div className="p-6 flex items-center gap-2 text-sm text-slate-600" role="status">
                  <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-brand-800" aria-hidden="true" />
                  در حال بارگذاری مواد و محصولات…
                </div>
              ) : (list.substances ?? []).length === 0 ? (
                <EmptyState
                  compact
                  title="در این سال ماده‌ای برای این خط ثبت نشده است"
                  hint={`سال: ${selectedYear === 'ALL' ? 'همهٔ سال‌ها' : toPersianDigits(selectedYear)}؛ خط: ${activeUnitSummary?.unit.nameFa}.`}
                  action={selectedYear !== 'ALL' ? (
                    <button type="button" className="btn btn-sm btn-secondary pointer-coarse:min-h-11" onClick={() => setSelectedYear('ALL')}>نمایش همهٔ سال‌ها</button>
                  ) : undefined}
                />
              ) : (
                <>
                  <ul className="md:hidden divide-y divide-slate-200" aria-label="مواد و محصولات خط تولید">
                    {activeUnitSummary && (list.substances ?? []).map(row => (
                      <li key={row.name}>
                        <button type="button" onClick={() => setSelectedSubstanceName(row.name)} className="w-full p-3 text-start space-y-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600 cursor-pointer">
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block font-semibold text-slate-900">{row.name}</span>
                              {row.nameEn && <span className="block text-xs text-slate-600 text-end" dir="ltr" lang="en">{row.nameEn}</span>}
                            </span>
                            <ChevronLeft className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                          </span>
                          <span className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                            <span>بچ‌رکورد: <Count n={row.total} /></span>
                            <span>بایگانی‌شده: <Count n={row.archived} /></span>
                            <span>انحراف: <Count n={row.deviations} warn /></span>
                            <span>ری‌پروسس: <Count n={row.reprocessed} warn /></span>
                            {row.batchSize && <span className="col-span-2">سایز استاندارد: <span className="font-mono-num text-slate-900" dir="ltr">{row.batchSize}</span></span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="hidden md:block overflow-x-auto">
                  <table className="table-ui">
                    <thead>
                      <tr>
                        <th scope="col" className={th}>ماده</th>
                        <th scope="col" className={th}>بچ‌رکورد</th>
                        <th scope="col" className={`${th} max-md:hidden`}>سایز بچ استاندارد</th>
                        <th scope="col" className={`${th} max-md:hidden`}>بایگانی‌شده</th>
                        <th scope="col" className={th}>انحراف</th>
                        <th scope="col" className={th}>ری‌پروسس</th>
                        <th scope="col" className="w-8 max-md:hidden" aria-hidden="true" />
                      </tr>
                    </thead>
                    <tbody>
                      {activeUnitSummary && (list.substances ?? []).map((row) => {
                        const { name: substanceName, total: subTotal, archived: subArchived, deviations: subDeviations, reprocessed: subReprocess } = row;
                        return (
                          <tr key={substanceName} onClick={() => setSelectedSubstanceName(substanceName)} className="cursor-pointer hover:bg-slate-50 focus-within:bg-brand-50/60">
                            <td className={td}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedSubstanceName(substanceName);
                                }}
                                className="text-start cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-brand-600"
                              >
                                <span className="font-semibold text-slate-900">{substanceName}</span>
                                <span className="block text-xs text-slate-600 text-end" dir="ltr">
                                  {row.nameEn}
                                </span>
                              </button>
                            </td>
                            <td className={td}>
                              <Count n={subTotal} />
                            </td>
                            <td className={`${td} max-md:hidden font-mono-num`} dir="ltr">
                              {row.batchSize}
                            </td>
                            <td className={`${td} max-md:hidden`}>
                              <PartOf part={subArchived} whole={subTotal} />
                            </td>
                            <td className={td}>
                              <Count n={subDeviations} warn />
                            </td>
                            <td className={td}>
                              <Count n={subReprocess} warn />
                            </td>
                            <td className="pe-3 text-slate-500 max-md:hidden" aria-hidden="true">
                              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* =========================================================================
            LEVEL 3: BATCH LEDGER FOR SELECTED SUBSTANCE (WITH RETURN/ARCHIVE EDITING & REPROCESS TRIGGER)
           ========================================================================= */}
        {selectedUnitId && selectedSubstanceName && (
          <div className="p-5 space-y-4">
            {/* Header of Level 3 */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    بچ‌رکوردهای ماده: {selectedSubstanceName}
                  </h3>
                  <span className="chip chip-info font-bold">
                    {activeUnitSummary?.unit.nameFa}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  {canTrack
                    ? 'برای ثبت تاریخ برگشت، بایگانی یا انحراف، «ویرایش» همان ردیف را بزنید؛ تغییرات بلافاصله ذخیره می‌شوند. تاریخ صدور از صدور کنترل‌شده می‌آید.'
                    : 'تاریخ‌های صدور، برگشت و بایگانی، انحراف و ری‌پروسس هر بچ'}
                </p>
              </div>

              {/* Status Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg ui-caption" role="group" aria-label="فیلتر وضعیت">
                  {STATUS_FILTERS.map((f) => {
                    const n = list?.statusCounts[f.id] ?? 0;
                    if (n === 0 && f.id !== 'ALL' && f.id !== statusFilter) return null;
                    const active = statusFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStatusFilter(f.id)}
                        className={`relative h-7 pointer-coarse:min-h-11 px-2.5 rounded font-semibold transition-colors cursor-pointer ${
                          active ? f.tone : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="batch-status-filter-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            aria-hidden="true"
                            className="absolute inset-0 rounded bg-white shadow-xs"
                          />
                        )}
                        <span className="relative z-10">
                          {f.label} <span className="font-mono-num">({toPersianDigits(n)})</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            {(dashboardSearch || statusFilter !== 'ALL') && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600" aria-label="فیلترهای فعال">
                <span>فیلترهای فعال:</span>
                {dashboardSearch && <span className="chip chip-neutral">جستجو: <bdi dir="auto">{dashboardSearch}</bdi></span>}
                {statusFilter !== 'ALL' && <span className="chip chip-neutral">وضعیت: {STATUS_FILTERS.find(f => f.id === statusFilter)?.label}</span>}
                <button type="button" className="btn btn-sm btn-ghost pointer-coarse:min-h-11" onClick={() => { setDashboardSearch(''); setDebouncedSearch(''); setStatusFilter('ALL'); }}>پاک‌کردن فیلترها</button>
              </div>
            )}

            {/* Batch list: one card per batch on a phone, a table on a wider screen */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                {!list ? (
                  <ViewPanel key="loading" panelKey="loading" className="p-6 text-sm text-slate-600" role="status">
                    در حال بارگذاری فهرست بچ‌ها…
                  </ViewPanel>
                ) : substanceBatches.length === 0 ? (
                  <ViewPanel key={`${statusFilter}-empty`} panelKey={`${statusFilter}-empty`}>
                    <EmptyState
                      compact
                      title="بچ‌رکوردی با این فیلترها یافت نشد"
                      hint={`سال: ${selectedYear === 'ALL' ? 'همهٔ سال‌ها' : toPersianDigits(selectedYear)}؛ خط: ${activeUnitSummary?.unit.nameFa}؛ محصول: ${selectedSubstanceName}${dashboardSearch ? `؛ جستجو: ${dashboardSearch}` : ''}${statusFilter !== 'ALL' ? `؛ وضعیت: ${STATUS_FILTERS.find(f => f.id === statusFilter)?.label}` : ''}.`}
                      action={dashboardSearch || statusFilter !== 'ALL' ? (
                        <button type="button" className="btn btn-sm btn-secondary pointer-coarse:min-h-11" onClick={() => { setDashboardSearch(''); setDebouncedSearch(''); setStatusFilter('ALL'); }}>پاک‌کردن فیلترها</button>
                      ) : selectedYear !== 'ALL' ? (
                        <button type="button" className="btn btn-sm btn-secondary pointer-coarse:min-h-11" onClick={() => setSelectedYear('ALL')}>نمایش همهٔ سال‌ها</button>
                      ) : undefined}
                    />
                  </ViewPanel>
                ) : (
                  <ViewPanel key={`${statusFilter}-list`} panelKey={`${statusFilter}-list`}>
                    <SortSelect columns={LEDGER_COLUMNS} sort={ledgerSort.sort} onChange={ledgerSort.setSortParam} className="md:hidden px-4 pt-3" />
                    <ul className="md:hidden divide-y divide-slate-200 text-sm">
                      {pagedBatches.items.map((batch, idx) => {
                        const c = ledgerCells(batch, idx);
                        return (
                          <li key={batch.id} className={`p-3 space-y-2.5 ${c.editing ? 'bg-amber-50/50 outline outline-2 -outline-offset-2 outline-amber-300' : ''}`}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">{c.batchNo}</div>
                              <span className="font-mono-num text-slate-600 shrink-0">{c.size}</span>
                            </div>
                            <dl className="grid grid-cols-3 gap-2">
                              <div>
                                <dt className="text-slate-600 mb-0.5">صدور</dt>
                                <dd>{c.issue}</dd>
                              </div>
                              <div>
                                <dt className="text-slate-600 mb-0.5">برگشت</dt>
                                <dd>{c.ret}</dd>
                              </div>
                              <div>
                                <dt className="text-slate-600 mb-0.5">بایگانی</dt>
                                <dd>{c.archive}</dd>
                              </div>
                            </dl>
                            <div>{c.deviation}</div>
                            <div>{c.reprocess}</div>
                            <div>{c.actions}</div>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="hidden md:block overflow-x-auto table-scroll">
                      <table className="table-ui border-collapse">
                        <thead>
                          <tr>
                            <th scope="col" className="p-2.5 w-10 text-center">ردیف</th>
                            {LEDGER_COLUMNS.map((c, i) => (
                              <SortTh
                                key={c.key}
                                label={c.label}
                                sortKey={c.key}
                                sort={ledgerSort.sort}
                                onSort={ledgerSort.onSort}
                                // Compact flexible widths reduce horizontal scroll beside the sidebar
                                className={`p-2.5 whitespace-normal [&_button]:whitespace-normal [&_button]:text-start ${['min-w-32', 'min-w-20', 'min-w-24', 'min-w-32', 'min-w-32', 'min-w-32', 'min-w-32'][i]}`}
                              />
                            ))}
                            <th scope="col" className="sticky end-0 z-10 bg-slate-50 border-s border-slate-200 p-2.5 w-28 text-center">عملیات</th>
                          </tr>
                        </thead>
                        <tbody className="bg-white">
                          {pagedBatches.items.map((batch, idx) => {
                            const c = ledgerCells(batch, idx);
                            return (
                              <tr key={batch.id} className={`group transition-colors ${c.editing ? 'bg-amber-50/50 outline outline-2 -outline-offset-2 outline-amber-300' : 'hover:bg-slate-50'}`}>
                                <td className="p-2.5 text-center font-mono-num text-slate-600 font-semibold">{c.no}</td>
                                <td className="p-2.5">{c.batchNo}</td>
                                <td className="p-2.5 font-mono-num">{c.size}</td>
                                <td className="p-2.5">{c.issue}</td>
                                <td className="p-2.5">{c.ret}</td>
                                <td className="p-2.5">{c.archive}</td>
                                <td className="p-2.5">{c.deviation}</td>
                                <td className="p-2.5">{c.reprocess}</td>
                                <td className={`sticky end-0 border-s border-slate-200 p-2.5 text-center transition-colors ${c.editing ? 'bg-amber-50' : 'bg-white group-hover:bg-slate-50'}`}>{c.actions}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </ViewPanel>
                )}
              </AnimatePresence>
              <Pager
                page={pagedBatches.page}
                pageCount={pagedBatches.pageCount}
                start={pagedBatches.start}
                shown={pagedBatches.items.length}
                total={pagedBatches.total}
                onPage={pagedBatches.setPage}
                className="px-3 py-2 border-t border-slate-100"
              />
            </div>
          </div>
        )}
      </div>

    </div>
  );
};
