import { SavedViews } from './SavedViews';
import React, { useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Activity, AlertTriangle, Archive, ChevronLeft, Factory, FileSpreadsheet, Loader2, Pencil, X } from 'lucide-react';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { FirstPrints } from '../domain/issuance';
import { isMonitorAlert, MONITOR_STAGE_FA, monitorBatches, MonitorRow, monitorRowOrder, MonitorStage, TIMED_STAGES } from '../domain/monitoring';
import { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { usePaged } from '../hooks/usePaged';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { ShamsiDatePicker } from './ShamsiDatePicker';
import { PageHeader } from './ui/PageHeader';
import { DocCode } from './ui/DocCode';
import { StatGroup, StatItem } from './ui/StatGroup';
import { Pager } from './ui/Pager';
import { SearchField } from './ui/SearchField';
import { SortColumn, SortSelect, SortTh, useTableSort } from './ui/SortableTable';
import { matchesSearch, searchTerms } from '../utils/search';
import { EmptyState } from './ui/EmptyState';
import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { routeHash } from '../domain/route';
import { downloadXlsx } from '../utils/xlsx';
import { monitorWorkbook } from '../utils/monitorXlsx';
import { useReportExport } from '../hooks/useReportExport';
import { useVisibleUnits } from '../hooks/useVisibleUnits';
import { StageDurationReport } from './StageDurationReport';
import { scrollBehavior } from '../utils/motion';
import { ViewPanel } from './ui/MotionPanel';

type Filter = 'ALERTS' | MonitorStage;

function stageChipClass(stage: MonitorStage, overdue: boolean): string {
  if (stage === 'DESTRUCTION_DUE') return 'chip-danger';
  if (overdue || stage === 'NO_EXPIRY') return 'chip-warning';
  if (stage === 'RETAINED' || stage === 'DESTROYED') return 'chip-neutral';
  return 'chip-info';
}

/**
 * Regulatory monitoring of issued and returned batch records (TEM-QA-SOP-022 note 9, note 10):
 * where every batch is, how long it has been there against the alert limit, and the retention
 * of archived records until destruction (expiry + one year).
 */
export function BatchMonitorView({
  params,
  onParams,
  onRefresh,
  batches,
  prints,
  alertDays,
  canTrack,
  onOpenBatch,
  onSetExpiry,
}: {
  /** Filters kept in the address: the stage shown and the production line */
  params: ReportParams;
  onRefresh: () => void;
  onParams: (patch: ReportParamsPatch) => void;
  batches: BprProduct[];
  /** First print of each batch, to tell an issued batch from one in production; null while not known */
  prints: FirstPrints | null;
  alertDays: number;
  canTrack: boolean;
  onOpenBatch: (batchId: string) => void;
  onSetExpiry: (batchId: string, expiryDateFa: string) => void;
}) {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const filter: Filter = params.stage && params.stage in MONITOR_STAGE_FA ? (params.stage as MonitorStage) : 'ALERTS';
  const setFilter = (f: Filter) => onParams({ stage: f === 'ALERTS' ? null : f });
  const line = PRODUCTION_UNITS.some((u) => u.id === params.line) ? params.line! : 'ALL';
  const [search, setSearch] = useState('');
  /** The batch whose expiry date is being changed (a recorded date shows as text until then) */
  const [editingExpiry, setEditingExpiry] = useState<string | null>(null);
  // Both layouts are rendered; the calendar opens only in the one on screen
  const narrow = useNarrowScreen();
  const lineBatches = useMemo(() => (line === 'ALL' ? batches : batches.filter((b) => b.unitId === line)), [batches, line]);
  // Exclude specimen batches consistently across both the monitoring table and the duration report
  const nonSpecimenBatches = useMemo(() => lineBatches.filter((b) => !b.isSpecimen), [lineBatches]);
  const rows = useMemo(
    () => monitorBatches(nonSpecimenBatches, Math.floor(Date.now() / 86_400_000), alertDays, prints),
    [nonSpecimenBatches, prints, alertDays]
  );

  // Single-pass summary counts for all stages and overdue alerts
  const stageSummary = useMemo(() => {
    const counts: Partial<Record<MonitorStage, number>> = {};
    const overdues: Partial<Record<MonitorStage, number>> = {};
    let alerts = 0;
    for (const r of rows) {
      counts[r.stage] = (counts[r.stage] ?? 0) + 1;
      if (r.overdue) overdues[r.stage] = (overdues[r.stage] ?? 0) + 1;
      if (isMonitorAlert(r)) alerts += 1;
    }
    return { counts, overdues, alerts };
  }, [rows]);
  const countOf = (stage: MonitorStage) => stageSummary.counts[stage] ?? 0;
  const overdueOf = (stage: MonitorStage) => stageSummary.overdues[stage] ?? 0;
  const alerts = stageSummary.alerts;

  const shown = useMemo(() => {
    const terms = searchTerms(search);
    return rows
      .filter((r) => (filter === 'ALERTS' ? isMonitorAlert(r) : r.stage === filter))
      .filter((r) => matchesSearch(terms, [r.batch.batchNo, r.batch.nameFa, r.batch.code]))
      .sort(monitorRowOrder);
  }, [rows, filter, search]);
  // Sortable columns (the sort is kept in the address with the report's filters)
  const columns: SortColumn<MonitorRow>[] = [
    { key: 'batch', label: 'شماره بچ', value: (r) => r.batch.batchNo },
    { key: 'product', label: 'محصول', value: (r) => r.batch.nameFa },
    { key: 'stage', label: 'مرحله', value: (r) => MONITOR_STAGE_FA[r.stage] },
    { key: 'days', label: 'مدت در مرحله', value: (r) => r.days },
    { key: 'issued', label: 'تاریخ‌ها (صدور)', value: (r) => r.batch.issueDateFa },
    { key: 'expiry', label: 'تاریخ انقضا', value: (r) => r.batch.expiryDateFa },
    { key: 'due', label: 'سررسید امحا', value: (r) => r.destructionDueFa },
  ];
  const { sort, sorted, onSort, setSortParam } = useTableSort(shown, columns, params.sort, (v) => onParams({ sort: v }));
  const paged = usePaged(sorted, narrow ? 10 : 25, `${filter}|${search}|${line}|${params.sort ?? ''}|${narrow}`);

  const exporter = useReportExport('MONITOR');
  const lineFa = line === 'ALL' ? 'همهٔ خطوط' : (PRODUCTION_UNITS.find((u) => u.id === line)?.nameFa ?? line);
  const listFa = filter === 'ALERTS' ? 'همهٔ هشدارها' : MONITOR_STAGE_FA[filter];
  const scope = `${lineFa}، ${listFa}${search.trim() ? `، جستجو: ${search.trim()}` : ''}`;
  const exportExcel = () => {
    const now = new Date();
    downloadXlsx(
      `monitoring_${now.toISOString().slice(0, 10)}.xlsx`,
      monitorWorkbook({
        all: rows,
        shown,
        scope,
        todayFa: now.toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' }),
      })
    );
  };

  /** What a batch shows, as table cells on a wide screen and as a card on a phone */
  const cellsOf = (r: MonitorRow, phone: boolean) => {
    const b = r.batch;
    const editableExpiry = canTrack && b.status !== 'IN_PROGRESS' && !b.destruction;
    return {
      /** Expiry and destruction mean something: a date to show, or an expiry to enter */
      retention: editableExpiry || !!b.expiryDateFa || !!r.destructionDueFa || !!b.destruction,
      product: (
        <>
          <div className="font-semibold text-slate-800">{b.nameFa}</div>
          <div className="text-slate-600 text-xs">{PRODUCTION_UNITS.find((u) => u.id === b.unitId)?.nameFa ?? b.unitId}</div>
        </>
      ),
      stageBadge: (
        <span className={`chip whitespace-normal h-auto min-h-6 py-0.5 leading-5 ${stageChipClass(r.stage, r.overdue)}`}>
          {MONITOR_STAGE_FA[r.stage]}
        </span>
      ),
      days:
        r.days === null ? (
          <span className="text-slate-500">—</span>
        ) : (
          <span className={r.overdue ? 'chip chip-warning' : 'text-slate-700 whitespace-nowrap'}>{toPersianDigits(r.days)} روز</span>
        ),
      // The issue date and the latest step after it, only the dates that are recorded
      dates: (() => {
        const shownDates = [
          ['صدور', b.issueDateFa],
          b.archiveDateFa ? ['بایگانی', b.archiveDateFa] : ['برگشت', b.returnDateFa],
        ].filter(([, d]) => d);
        return shownDates.length ? (
          <dl className="grid grid-cols-[auto_auto] justify-start gap-x-2 text-slate-600 leading-5">
            {shownDates.map(([label, d]) => (
              <React.Fragment key={label}>
                <dt>{label}</dt>
                <dd className="font-mono-num" dir="ltr">{d}</dd>
              </React.Fragment>
            ))}
          </dl>
        ) : (
          <span className="text-slate-500">—</span>
        );
      })(),
      // The batch number opens it; a field only where an expiry date is missing, or while one is changed
      batchNo: (
        <a
          href={routeHash({ view: 'LINE_WORKSPACE', batchNo: b.batchNo })}
          onClick={(e) => {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onOpenBatch(b.id);
          }}
          className="touch-hit font-mono-num font-bold text-brand-800 hover:underline"
          dir="ltr"
        >
          {b.batchNo}
        </a>
      ),
      expiry:
        editableExpiry && (!b.expiryDateFa || editingExpiry === b.id) ? (
          <ShamsiDatePicker
            value={b.expiryDateFa || ''}
            compact
            allowClear
            placeholder="ثبت تاریخ انقضا…"
            defaultOpen={editingExpiry === b.id && phone === narrow}
            onClose={editingExpiry === b.id ? () => setEditingExpiry(null) : undefined}
            onChange={(fa) => onSetExpiry(b.id, fa)}
          />
        ) : editableExpiry ? (
          <span className="inline-flex items-center gap-1">
            <span className="font-mono-num" dir="ltr">{b.expiryDateFa}</span>
            <button
              type="button"
              onClick={() => setEditingExpiry(b.id)}
              className="btn btn-sm btn-ghost btn-icon h-8 w-8"
              aria-label={`تغییر تاریخ انقضای بچ ${b.batchNo}`}
              title="تغییر تاریخ انقضا (ذخیرهٔ خودکار)"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </span>
        ) : (
          <span className="font-mono-num" dir="ltr">{b.expiryDateFa || '—'}</span>
        ),
      due: b.destruction ? (
        <span className="text-slate-600">
          امحا: <span className="font-mono-num" dir="ltr">{b.destruction.dateFa}</span>
        </span>
      ) : r.stage === 'DESTRUCTION_DUE' ? (
        <span className="chip chip-danger whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="font-mono-num" dir="ltr">{r.destructionDueFa ?? '—'}</span>
          <span className="sr-only"> (سررسید گذشته)</span>
        </span>
      ) : (
        <span className="font-mono-num" dir="ltr">{r.destructionDueFa ?? '—'}</span>
      ),
      // A batch waiting for its archive or its destruction has something to do here
      action:
        (r.stage === 'DESTRUCTION_DUE' || r.stage === 'AWAITING_ARCHIVE') && canTrack ? (
          <button
            type="button"
            onClick={() => onOpenBatch(b.id)}
            className="btn btn-sm btn-secondary w-full md:w-auto"
            aria-label={`${r.stage === 'AWAITING_ARCHIVE' ? 'ثبت بایگانی' : 'ثبت امحا'} بچ ${b.batchNo}`}
          >
            {r.stage === 'AWAITING_ARCHIVE' ? 'ثبت بایگانی' : 'ثبت امحا'}
            <ChevronLeft className="w-3 h-3" aria-hidden="true" />
          </button>
        ) : null,
    };
  };

  const stageItem = (stage: MonitorStage, note: string | undefined, tone?: 'warning' | 'danger'): StatItem => ({
    key: stage,
    label: MONITOR_STAGE_FA[stage],
    value: toPersianDigits(countOf(stage)),
    note,
    tone,
    onClick: () => setFilter(stage),
    pressed: filter === stage,
  });

  return (
    <div className="page">
      <PageHeader
        title="پایش و نگهداری بچ‌رکوردها"
        icon={Activity}
        actions={
          <>
            <select
              value={line}
              onChange={(e) => onParams({ line: e.target.value === 'ALL' ? null : e.target.value })}
              className="field h-9 w-full sm:w-44"
              aria-label="خط تولید"
            >
              <option value="ALL">همهٔ خطوط</option>
              {visibleUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nameFa}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => exporter.run('XLSX', scope, exportExcel)}
              disabled={!!exporter.busy}
              className="btn btn-secondary w-full sm:w-auto"
              title="فایل اکسل (xlsx): خلاصهٔ مراحل و بچ‌های فهرست فعلی"
            >
              {exporter.busy ? (
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              )}
              {exporter.busy ? 'در حال آماده‌سازی…' : 'خروجی اکسل'}
            </button>
          </>
        }
        description={
          <>
            بچی که بیش از {toPersianDigits(alertDays)} روز در یک مرحله بماند با هشدار نمایش داده می‌شود. بچ‌رکورد بایگانی‌شده تا یک سال پس از
            انقضای محصول نگهداری و سپس طبق <DocCode>TEM-QA-SOP-001</DocCode> امحا می‌شود. تغییر تاریخ انقضا در جدول به‌صورت خودکار ذخیره می‌شود.
          </>
        }
      />
      {exporter.notice}
      {prints === null && (
        <div role="status" className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900 flex items-center gap-2">
          <Loader2 className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span>در حال دریافت وضعیت چاپ اول بچ‌ها؛ تا تکمیل بارگذاری، بچ‌های صادرشده ممکن است موقتاً در مرحله «در تولید» نمایش داده شوند.</span>
        </div>
      )}
      <SavedViews screen="monitor" params={params} search={search} onSearch={setSearch} onParams={onParams} onRefresh={onRefresh} />
      {sorted.length > 0 && (
        <button
          type="button"
          className="btn btn-secondary md:hidden w-full"
          onClick={() => {
            const target = document.getElementById('monitor-alert-list');
            target?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
            target?.focus({ preventScroll: true });
          }}
        >
          مشاهدهٔ {toPersianDigits(sorted.length)} {filter === 'ALERTS' ? 'هشدار' : 'بچ در مرحله'}
        </button>
      )}

      {/* The stages in two grouped tiles: each figure filters the list below */}
      <div className="grid gap-3">
        <StatGroup
          title="در جریان"
          icon={Factory}
          items={TIMED_STAGES.map((stage) => {
            const total = countOf(stage);
            const late = overdueOf(stage);
            const note = late === total ? 'همهٔ بچ‌ها' : `${toPersianDigits(late)} بچ`;
            return stageItem(stage, late ? `${note} بیش از ${toPersianDigits(alertDays)} روز` : undefined, late > 0 ? 'warning' : undefined);
          })}
        />
        <StatGroup
          title="نگهداری"
          icon={Archive}
          items={[
            stageItem('RETAINED', 'تا سررسید امحا'),
            stageItem('NO_EXPIRY', countOf('NO_EXPIRY') > 0 ? 'تاریخ انقضا را ثبت کنید' : undefined, countOf('NO_EXPIRY') > 0 ? 'warning' : undefined),
            stageItem('DESTRUCTION_DUE', countOf('DESTRUCTION_DUE') > 0 ? 'سررسید گذشته، آمادهٔ امحا' : undefined, countOf('DESTRUCTION_DUE') > 0 ? 'danger' : undefined),
            stageItem('DESTROYED', 'سوابق الکترونیکی حفظ شده'),
          ]}
        />
      </div>

      <section id="monitor-alert-list" tabIndex={-1} className="card overflow-hidden scroll-mt-20" aria-label="فهرست پایش و هشدارها">
        <p className="sr-only" role="status" aria-live="polite">
          {toPersianDigits(sorted.length)} مورد در فهرست {listFa} ({lineFa}) نمایش داده می‌شود.
        </p>
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilter('ALERTS')}
              aria-pressed={filter === 'ALERTS'}
              className={`chip cursor-pointer ${filter === 'ALERTS' ? 'chip-warning ring-1 ring-amber-300 font-semibold' : 'chip-neutral hover:bg-slate-200/70'}`}
            >
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              همهٔ هشدارها ({toPersianDigits(alerts)})
            </button>
            {filter !== 'ALERTS' && (
              <button
                type="button"
                onClick={() => setFilter('ALERTS')}
                aria-label={`حذف فیلتر ${MONITOR_STAGE_FA[filter]} و بازگشت به همهٔ هشدارها`}
                className="chip chip-info cursor-pointer hover:bg-brand-100"
              >
                {MONITOR_STAGE_FA[filter]}
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <SearchField value={search} onChange={setSearch} placeholder="شماره بچ یا نام محصول…" className="w-full sm:w-64" />
          </div>
        </header>
        <AnimatePresence mode="wait" initial={false}>
          {paged.items.length === 0 ? (
            <ViewPanel
              key={`${filter}-${search.trim() ? 'no-match' : 'empty'}`}
              panelKey={`${filter}-${search.trim() ? 'no-match' : 'empty'}`}
            >
              {search.trim() ? (
                <EmptyState
                  compact
                  title={`بچی با «${search.trim()}» در این نما یافت نشد`}
                  hint={`جست‌وجو در «${listFa}» و «${lineFa}» انجام شد. عبارت را بررسی کنید یا محدودهٔ پایش را تغییر دهید.`}
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSearch('')}>
                        <X className="w-4 h-4" aria-hidden="true" />
                        پاک کردن جستجو
                      </button>
                      {filter !== 'ALERTS' && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilter('ALERTS')}>
                          همهٔ هشدارها
                        </button>
                      )}
                    </div>
                  }
                />
              ) : (
                <EmptyState
                  compact
                  title={filter === 'ALERTS' ? 'هشداری وجود ندارد' : 'بچی در این مرحله نیست'}
                  hint={line === 'ALL' ? 'کاشی دیگری را انتخاب کنید تا بچ‌های آن مرحله نمایش داده شود.' : 'کاشی یا خط تولید دیگری را انتخاب کنید.'}
                />
              )}
            </ViewPanel>
          ) : (
            <ViewPanel key={`${filter}-list`} panelKey={`${filter}-list`}>
              {/* Phones: one card per batch, everything in view without scrolling sideways */}
              <SortSelect columns={columns} sort={sort} onChange={setSortParam} className="md:hidden px-4 pt-3" />
              <ul className="md:hidden divide-y divide-slate-100 text-sm">
                {paged.items.map((r) => {
                  const c = cellsOf(r, true);
                  return (
                    <li key={r.batch.id} className="p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div>{c.batchNo}</div>
                          {c.product}
                        </div>
                        {c.days}
                      </div>
                      <div>{c.stageBadge}</div>
                      <div className="text-xs">{c.dates}</div>
                      {c.retention && (
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                          <div>
                            <div className="text-xs text-slate-600 mb-1">تاریخ انقضا</div>
                            {c.expiry}
                          </div>
                          <div>
                            <div className="text-xs text-slate-600 mb-1">سررسید امحا</div>
                            <div>{c.due}</div>
                          </div>
                        </div>
                      )}
                      {c.action && <div className="pt-1">{c.action}</div>}
                    </li>
                  );
                })}
              </ul>
              <div className="hidden md:block overflow-x-auto table-scroll">
                <table className="table-ui">
                  <thead>
                    <tr>
                      {columns.map((c) => (
                        <SortTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={onSort} className="p-3" />
                      ))}
                      <th scope="col" className="p-3">
                        <span className="sr-only">اقدام</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.items.map((r) => {
                      const c = cellsOf(r, false);
                      return (
                        <tr key={r.batch.id}>
                          <td className="p-3">{c.batchNo}</td>
                          <td className="p-3">{c.product}</td>
                          <td className="p-3">{c.stageBadge}</td>
                          <td className="p-3">{c.days}</td>
                          <td className="p-3">{c.dates}</td>
                          <td className="p-3">{c.expiry}</td>
                          <td className="p-3">{c.due}</td>
                          <td className="p-3 text-end">{c.action}</td>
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
          page={paged.page}
          pageCount={paged.pageCount}
          start={paged.start}
          shown={paged.items.length}
          total={paged.total}
          onPage={paged.setPage}
          className="px-4 py-3 border-t border-slate-100"
        />
      </section>
      <StageDurationReport params={params} onParams={onParams} batches={nonSpecimenBatches} scope={lineFa} onOpenBatch={onOpenBatch} />
    </div>
  );
}
