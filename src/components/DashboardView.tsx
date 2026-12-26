import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FileText,
  Gauge,
  Layers,
  LayoutDashboard,
  ListTree,
  MessageSquareWarning,
  Printer,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Timer,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useReportExport } from '../hooks/useReportExport';
import { downloadXlsx } from '../utils/xlsx';
import { reportTablesWorkbook } from '../utils/reportTablesXlsx';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { AppView } from './AppHeader';
import type { ChangeRequest } from '../domain/changeRequest';
import type { QualityAlertDays } from '../domain/qualityAlerts';
import { Complaint, complaintsReceivedIn } from '../domain/complaint';
import { complaintsInScope, yieldProducts } from '../domain/scopeFigures';
import { useIssuances } from '../hooks/useIssuances';
import {
  attentionItems,
  AuditSummary,
  auditByMonth,
  batchesInScope,
  CHANGE_STATUS_GROUPS,
  changeFigures,
  complaintFigures,
  inboxFigures,
  lifecycleSteps,
  rangeIso,
  requestsOfLine,
  requestsRegisteredIn,
  retentionFigures,
  scopeProducts,
} from '../domain/dashboard';
import type { InboxSection } from '../domain/inbox';
import { firstPrints } from '../domain/issuance';
import { MONITOR_STAGE_FA, monitorRow, type MonitorStage } from '../domain/monitoring';
import { scrollBehavior } from '../utils/motion';
import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import {
  batchesIn,
  batchIssueYears,
  comparisonRange,
  elapsedMonths,
  issuedByLine,
  jalaliOfDay,
  lineIssueTotals,
  linesWithBatches,
  monthTotals,
  periodKpis,
  periodRange,
  printsByMonth,
  returnQualityByMonth,
  stageDaysByLine,
  topProducts,
  yieldTrend,
} from '../domain/reportSeries';
import { shamsiDayNumber } from '../domain/reportStats';
import { routeHash } from '../domain/route';
import type { BprProduct, MasterBatchRecord, ProductionUnitId } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { SHAMSI_MONTHS } from '../utils/shamsiDate';
import { BarList, ChartCard, type ChartForm, ChartToggle, ColumnChart, CRITICAL, DonutChart, hasTrend, LineChart, MUTED, SERIES_COLORS, StackedBars, STATUS_BLUES, STATUS_FILL, STEP_BLUES, YieldChart } from './charts/Charts';
import { foldParts } from '../domain/chartParts';
import { usePeriodFilter } from './PeriodFilter';
import { PageHeader } from './ui/PageHeader';
import { ErrorNotice } from './ui/ErrorNotice';
import { StatGroup } from './ui/StatGroup';
import { EmptyState } from './ui/EmptyState';
import { CountUp } from './ui/CountUp';
import { Menu } from './ui/Menu';
import { CollapsePanel, ViewPanel } from './ui/MotionPanel';
import { Tabs } from './ui/Tabs';
import { useVisibleUnits } from '../hooks/useVisibleUnits';

const fa = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? '—' : toPersianDigits(Number(n.toFixed(digits))));
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${fa(n, 1)}٪`);
/** Height of the small charts that sit under figures; the main charts keep the default */
const SECONDARY_HEIGHT = 160;
const lineName = (id: string) => PRODUCTION_UNITS.find((u) => u.id === id)?.nameFa ?? id;
const dayFa = (day: number) => {
  const j = jalaliOfDay(day);
  return toPersianDigits(`${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`);
};

/** Where a figure leads: a screen of the app, or none for an account that cannot open it */
type Href = string | undefined;

const KPI_TONES = {
  neutral: { circle: 'bg-slate-100 text-slate-600', link: 'text-brand-700 hover:text-brand-800' },
  blue: { circle: 'bg-brand-50 text-brand-600', link: 'text-brand-700 hover:text-brand-800' },
  amber: { circle: 'bg-amber-50 text-amber-700', link: 'text-amber-800 hover:text-amber-900' },
  green: { circle: 'bg-emerald-50 text-emerald-700', link: 'text-emerald-800 hover:text-emerald-900' },
  red: { circle: 'bg-red-50 text-red-700', link: 'text-red-700 hover:text-red-800' },
} as const;
type KpiTone = keyof typeof KPI_TONES;

/** A figure of today at the top of the dashboard: the number, what it counts, and where its list is */
function KpiCard({
  label,
  value,
  note,
  icon: Icon,
  tone,
  href,
  onOpen,
  linkLabel,
}: {
  label: string;
  value: React.ReactNode;
  note?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: KpiTone;
  /** Its list on another screen; none for an account that cannot open it */
  href?: Href;
  /** Or a place on this page */
  onOpen?: () => void;
  linkLabel: string;
}) {
  const t = KPI_TONES[tone];
  const link = `touch-hit no-print inline-flex items-center gap-1 text-sm font-semibold cursor-pointer ${t.link}`;
  return (
    <section className="card min-w-0 p-3 sm:p-4 flex flex-col gap-2" aria-label={label}>
      <div className="flex items-center gap-2">
        <span className={`grid place-items-center w-8 h-8 rounded-full shrink-0 ${t.circle}`} aria-hidden="true">
          <Icon className="w-4 h-4" />
        </span>
        <h3 className="text-xs sm:text-sm font-semibold text-slate-800">{label}</h3>
      </div>
      <p className="text-2xl font-bold font-mono-num leading-none text-brand-900">
        {typeof value === 'string' ? <CountUp name={label} text={value} /> : value}
      </p>
      {note && <p className="text-xs text-slate-600">{note}</p>}
      {href ? (
        <a href={href} className={`mt-auto ${link}`}>
          {linkLabel}
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </a>
      ) : onOpen ? (
        <button type="button" onClick={onOpen} className={`mt-auto self-start ${link}`}>
          {linkLabel}
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>
      ) : null}
    </section>
  );
}

const ROW_COUNT = { blue: 'text-brand-800 bg-brand-50', amber: 'text-amber-800 bg-amber-50', red: 'text-red-700 bg-red-50' } as const;

/** One line of «اقدامات مورد نیاز»: hairline-separated row with aligned tabular count */
function ActionRow({ label, count, tone, href }: { label: string; count: string; tone: keyof typeof ROW_COUNT; href?: Href }) {
  const body = (
    <>
      <span className="flex-1 min-w-0 text-sm text-slate-800 truncate">{label}</span>
      <span className={`min-w-7 h-6 px-2 rounded-md text-xs font-bold font-mono-num inline-flex items-center justify-center shrink-0 ${ROW_COUNT[tone]}`}>{count}</span>
    </>
  );
  const box = 'flex items-center gap-3 px-2 py-2.5 rounded-lg transition-colors';
  return (
    <li>
      {href ? (
        <a href={href} className={`${box} hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600`}>
          {body}
        </a>
      ) : (
        <span className={box}>{body}</span>
      )}
    </li>
  );
}

/** A figure of the period in «شاخص‌های کلیدی»: clean unboxed metric cell separated by hairlines */
function IndicatorTile({ icon: Icon, label, value, note, href }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; note?: string; href?: Href }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xl sm:text-2xl font-bold font-mono-num leading-none text-brand-900">{value}</span>
        <Icon className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
      </div>
      <div className="mt-1.5 text-xs font-semibold text-slate-700">{label}</div>
      {note && <div className="mt-0.5 text-xs text-slate-600 leading-5">{note}</div>}
    </>
  );
  const box = 'block h-full py-3 px-2.5 rounded-lg transition-colors';
  return href ? (
    <a href={href} className={`${box} hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600`}>
      {body}
    </a>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** A labelled figure inside a card */
const Figure = ({ label, value, tone, note }: { label: string; value: React.ReactNode; tone?: 'warning' | 'danger'; note?: string }) => (
  <div className="min-w-0">
    <div className="text-xs text-slate-600">{label}</div>
    <div className={`mt-0.5 text-xl font-bold font-mono-num leading-tight ${tone === 'warning' ? 'text-amber-800' : tone === 'danger' ? 'text-red-800' : 'text-slate-900'}`}>{value}</div>
    {note && <div className="mt-0.5 text-xs text-slate-600">{note}</div>}
  </div>
);

/** Batches behind a clicked mark (a month, a product): shows 5 rows first with expand toggle instead of a cramped scroll box */
function DrillList({
  title,
  batches,
  onOpen,
  onClose,
  hideProduct = false,
  compactHeader = false,
  maxRows = 5,
}: {
  title: string;
  batches: BprProduct[];
  onOpen?: (id: string) => void;
  onClose: () => void;
  /** Omits the redundant product column when the panel header already names the product */
  hideProduct?: boolean;
  /** Removes the nested outer border when embedded inside a master-detail card panel */
  compactHeader?: boolean;
  maxRows?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    setShowAll(false);
  }, [title]);
  const hasMore = batches.length > maxRows;
  const hiddenCount = hasMore ? batches.length - maxRows : 0;

  return (
    <div className={compactHeader ? 'space-y-2.5' : 'rounded-lg border border-slate-200 bg-slate-50/40'}>
      <div className={`flex items-center justify-between gap-2 ${compactHeader ? 'pb-2 border-b border-slate-100' : 'px-3 py-2 border-b border-slate-100'}`}>
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-slate-900 truncate">{title}</h4>
          <p className="text-xs text-slate-600 font-mono-num">{toPersianDigits(batches.length)} بچ صادرشده</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="no-print grid place-items-center w-8 h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-brand-600 cursor-pointer shrink-0"
          aria-label="بستن فهرست"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {batches.length === 0 ? (
        <EmptyState compact icon={FileText} title="بچ‌رکوردی یافت نشد" hint="برای این انتخاب بچی در این بازه ثبت نشده است." />
      ) : (
        <div className="space-y-2">
          <div className="overflow-x-auto">
            <table className="table-ui text-xs">
              <thead>
                <tr>
                  <th scope="col" className="text-start whitespace-nowrap">شماره بچ</th>
                  {!hideProduct && <th scope="col" className="text-start">محصول</th>}
                  <th scope="col" className="text-start whitespace-nowrap">خط تولید</th>
                  <th scope="col" className="text-start whitespace-nowrap">تاریخ صدور</th>
                  {onOpen && (
                    <th scope="col" className="text-end no-print">
                      <span className="sr-only">عملیات</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="bg-white">
                {batches.map((b, idx) => {
                  const hiddenOnScreen = hasMore && !showAll && idx >= maxRows;
                  return (
                    <tr key={b.id} className={hiddenOnScreen ? 'hidden print:table-row' : ''}>
                      <td className="font-mono-num font-medium whitespace-nowrap" dir="ltr">
                        {b.batchNo}
                      </td>
                      {!hideProduct && <td className="max-w-44 truncate" title={b.nameFa}>{b.nameFa}</td>}
                      <td className="text-slate-600 whitespace-nowrap">{lineName(b.unitId)}</td>
                      <td className="font-mono-num text-slate-600 whitespace-nowrap">{b.issueDateFa}</td>
                      {onOpen && (
                        <td className="text-end no-print whitespace-nowrap">
                          <button type="button" onClick={() => onOpen(b.id)} className="btn btn-sm btn-ghost whitespace-nowrap">
                            باز کردن
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasMore && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              aria-expanded={showAll}
              className={`no-print touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline cursor-pointer ${compactHeader ? 'px-1 py-1' : 'px-3 pb-2'}`}
            >
              {showAll ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
              {showAll ? 'نمایش کمتر' : `نمایش بیشتر (${toPersianDigits(hiddenCount)} بچ دیگر)`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Accessible mobile export menu backed by shared ui/Menu */
function ExportMenu({ busy, onExcel, onPrint }: { busy: boolean; onExcel: () => void; onPrint: () => void }) {
  return (
    <Menu
      wrapperClassName="sm:hidden no-print"
      align="left"
      width="w-48"
      triggerClassName="btn btn-secondary min-h-11"
      trigger={
        <>
          <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
          خروجی
          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
        </>
      }
      groups={[
        {
          entries: [
            { label: 'خروجی اکسل', icon: FileSpreadsheet, onSelect: onExcel, disabled: busy },
            { label: 'چاپ / PDF', icon: Printer, onSelect: onPrint, disabled: busy },
          ],
        },
      ]}
    />
  );
}

type Drill =
  | { chart: 'issued' | 'top'; title: string; batches: BprProduct[]; productId?: string }
  | { chart: 'requests'; groupId: string }
  | null;

const MoreLink = ({ href, children }: { href: Href; children: React.ReactNode }) =>
  href ? (
    <a href={href} className="no-print mt-auto pt-1 self-start touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline">
      {children}
      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
    </a>
  ) : null;

const SECTION_BADGE = {
  neutral: 'bg-slate-100 text-slate-700',
  ok: 'bg-emerald-50 text-emerald-800',
  warning: 'bg-amber-50 text-amber-800',
  danger: 'bg-red-50 text-red-800',
} as const;

/**
 * A part of the page: a quiet heading over its cards. A collapsible part starts folded, on any
 * screen, and its heading opens it; the viewer's choice is kept in this browser. Print always
 * shows it.
 */
function Section({
  title,
  scope,
  badge,
  collapsible = false,
  children,
}: {
  title: string;
  scope?: string;
  badge?: { text: string; tone: keyof typeof SECTION_BADGE };
  collapsible?: boolean;
  children: React.ReactNode;
}) {
  const stored = `dashboard.section.${title}`;
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(stored) === 'open';
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(stored, o ? 'closed' : 'open');
      } catch {
        // the choice is only a convenience
      }
      return !o;
    });
  const bodyId = useId();
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200/80 pb-2">
        <h2 className="text-base font-bold text-slate-900">
          {collapsible ? (
            <button type="button" className="inline-flex items-center gap-1.5 min-h-10 cursor-pointer" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
              {title}
              <span className="no-print inline-flex items-center gap-0.5 text-xs font-semibold text-brand-700">
                {open ? 'بستن' : 'نمایش'}
                <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
              </span>
            </button>
          ) : (
            title
          )}
        </h2>
        {badge && (!open || badge.tone === 'warning' || badge.tone === 'danger') && (
          <span className={`chip h-6 px-2 text-xs font-semibold ${SECTION_BADGE[badge.tone]}`}>{badge.text}</span>
        )}
        {scope && <span className="text-xs text-slate-600">{scope}</span>}
      </div>
      {collapsible ? (
        <CollapsePanel open={open} id={bodyId} printVisible className="space-y-4 pt-1">
          {children}
        </CollapsePanel>
      ) : (
        <div id={bodyId} className="space-y-3">
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * Management dashboard, the app's home page: today's figures with their monthly trend, the
 * lifecycle of the batch records, issuing by line, deviations and yield, customer complaints,
 * change requests, retention and destruction, the products made most, and the health of the
 * audit trail. The period (last twelve months unless chosen), the line and the product are kept in
 * the address. Every figure leads to the list behind it. It also holds the management report (taken as Excel or printed for the
 * management review): the comparison with the period before, printed copies, the yield trend of a
 * product, the time each stage takes, and the batches behind a month or a product.
 */
export function DashboardView({
  notice,
  params,
  onParams,
  batches: allBatches,
  mbrs,
  complaints: allComplaints,
  changeRequests,
  inboxSections,
  inboxReady,
  alertDays,
  qualityAlertDays,
  canAudit,
  mayOpen,
  onOpenBatch,
}: {
  /** A warning for the administrator (the SOP revision is about to expire), as on the inbox */
  notice?: React.ReactNode;
  params: ReportParams;
  onParams: (patch: ReportParamsPatch) => void;
  batches: BprProduct[];
  mbrs: MasterBatchRecord[];
  complaints: Complaint[];
  changeRequests: ChangeRequest[];
  inboxSections: InboxSection[];
  inboxReady: boolean;
  alertDays: number;
  /** Days an open complaint or change request may wait before it is late (administrator's setting) */
  qualityAlertDays: QualityAlertDays;
  canAudit: boolean;
  /** The screens the user may open: a figure leads only to those */
  mayOpen: (view: AppView) => boolean;
  onOpenBatch: (batchId: string) => void;
}) {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const today = Math.floor(Date.now() / 86_400_000);
  const line = (PRODUCTION_UNITS.some((u) => u.id === params.line) ? params.line : 'ALL') as ProductionUnitId | 'ALL';
  const product = params.product ?? 'ALL';
  const [drill, setDrill] = useState<Drill>(null);
  const [linesAs, setLinesAs] = useState<ChartForm>('bars');
  const [qualityTab, setQualityTab] = useState<'monthly' | 'yield'>('monthly');
  const [showAllProducts, setShowAllProducts] = useState(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  /** Phones: the filters are folded into one line until opened */
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** A filter change closes the list of batches under a chart */
  const setFilters = (patch: ReportParamsPatch) => {
    onParams(patch);
    setDrill(null);
  };
  // The year list adds the current year and sorts (PeriodFilter)
  const years = useMemo(() => batchIssueYears(allBatches), [allBatches]);
  const { period, controls } = usePeriodFilter(years, { params, onParams: setFilters }, { rolling: true });
  const range = periodRange(period);
  const prev = comparisonRange(period, today);
  const months = elapsedMonths(range.from, range.to, today);
  const labels = months.map((m) => m.label);

  // --- Where each figure leads ---
  const lineParam: ReportParams = line === 'ALL' ? {} : { line };
  const monitorHref = (stage: MonitorStage | null): Href =>
    mayOpen('STATISTICS_DASHBOARD') ? routeHash({ view: 'STATISTICS_DASHBOARD', tab: 'MONITOR', params: { ...(stage ? { stage } : {}), ...lineParam } }) : undefined;
  /** A register's list; with `late`, only the late records of it (its «دیرکرد» filter) */
  const listHref = (view: 'COMPLAINTS' | 'CHANGE_REQUESTS', late = false): Href =>
    mayOpen(view) ? routeHash({ view, params: late ? { status: 'OVERDUE' } : {} }) : undefined;
  const auditHref: Href = canAudit ? routeHash({ view: 'AUDIT' }) : undefined;
  const go = (href: Href) => {
    if (href) window.location.hash = href;
  };
  /** Where a lifecycle stage's batches are listed */
  const stepHref = (s: { id: string; stages: MonitorStage[] }) =>
    s.id === 'ARCHIVE' ? monitorHref('RETAINED') : s.id === 'DESTRUCTION' ? monitorHref(s.stages[0]) : monitorHref(s.stages[0]);

  // --- Figures ---
  const scoped = useMemo(() => batchesInScope(allBatches, line, product), [allBatches, line, product]);
  const products = useMemo(() => scopeProducts(allBatches, line), [allBatches, line]);
  const productName = products.find(([id]) => id === product)?.[1] ?? '';
  const byId = useMemo(() => new Map(scoped.map((b) => [b.id, b])), [scoped]);
  // A complaint belongs to a line and a product through its batch; one about a batch outside the system to none
  const filtered = line !== 'ALL' || product !== 'ALL';
  const { complaints, withoutBatch } = useMemo(() => complaintsInScope(allComplaints, filtered ? new Set(byId.keys()) : null), [allComplaints, byId, filtered]);
  const requests = useMemo(
    () => requestsOfLine(changeRequests, mbrs, line).filter((r) => product === 'ALL' || (r.productId ?? r.createdProductId) === product),
    [changeRequests, mbrs, line, product]
  );

  // Printed copies come from the server; until they arrive (or if they fail) their figures are not shown as zero
  const issuanceState = useIssuances();
  const loadIssuances = issuanceState.reload;
  const printsReady = issuanceState.list !== null;
  const scopedIssuances = useMemo(() => (issuanceState.list ?? []).filter((i) => byId.has(i.batchId)), [issuanceState.list, byId]);

  // A batch is issued until its controlled copy is printed and in production from then; not known until the copies arrive
  const firstPrinted = useMemo(() => (issuanceState.list ? firstPrints(issuanceState.list) : null), [issuanceState.list]);
  const steps = lifecycleSteps(scoped, range, today, alertDays, firstPrinted);
  const inPeriod = batchesIn(scoped, range.from, range.to);
  const lines = linesWithBatches(inPeriod, line);
  const issued = issuedByLine(inPeriod, months, lines);
  const issuedTotal = monthTotals(issued, lines, months.length);
  /** The period's issues per line, most first: the split the stacked columns used to carry in seven colours */
  const lineTotals = lineIssueTotals(issued, lines).map((r) => ({ key: r.line, label: lineName(r.line), value: r.value }));
  const lineParts = foldParts(lineTotals, 4);
  const quality = returnQualityByMonth(scoped, months);
  const kpi = periodKpis(scoped, scopedIssuances, range.from, range.to);
  const kpiPrevAll = periodKpis(scoped, scopedIssuances, prev.from, prev.to);
  // Before the first record there is nothing to compare with, not a rise from zero
  const prevEmpty = kpiPrevAll.issued === 0 && kpiPrevAll.returned === 0 && kpiPrevAll.originals + kpiPrevAll.reprints === 0;
  const formatDelta = (curr: number | null, prevVal: number | null, digits = 0, suffix = '') => {
    if (prevEmpty || curr === null || prevVal === null) return '';
    const diff = Number((curr - prevVal).toFixed(digits));
    if (diff === 0) return ' (بدون تغییر)';
    return ` (${diff > 0 ? '+' : '−'}${fa(Math.abs(diff), digits)}${suffix})`;
  };
  const before = (
    v: number | null,
    format: (n: number | null) => string = (n) => fa(n, 1),
    curr?: number | null,
    digits = 0,
    suffix = ''
  ) => (prevEmpty ? 'دورهٔ قبل بدون داده' : `دورهٔ قبل: ${format(v)}${curr !== undefined ? formatDelta(curr, v, digits, suffix) : ''}`);
  const prints = printsByMonth(scopedIssuances, months);
  const stage = stageDaysByLine(inPeriod, lines);
  const top = topProducts(inPeriod, 8);
  const yieldCandidates = useMemo(() => yieldProducts(scoped), [scoped]);
  const yieldId = yieldCandidates.some(([id]) => id === params.yp) ? params.yp! : yieldCandidates[0]?.[0] ?? '';
  const yieldName = yieldCandidates.find(([id]) => id === yieldId)?.[1].name ?? '';
  const trend = yieldId ? yieldTrend(scoped, yieldId) : { points: [], min: null, max: null };
  const trendPoints = trend.points.filter((p) => p.day >= range.from && p.day <= range.to);
  const hasQualityReturns = quality.returned.some((n) => n > 0);
  const totalReturned = quality.returned.reduce((a, b) => a + b, 0);
  const totalDeviations = quality.deviations.reduce((a, b) => a + b, 0);
  const totalYieldOuts = quality.yieldOuts.reduce((a, b) => a + b, 0);
  const avgProductYield = trendPoints.length ? trendPoints.reduce((a, p) => a + p.yieldPercent, 0) / trendPoints.length : null;
  const outOfRangeCount = trendPoints.filter((p) => p.outOfRange).length;
  const retention = retentionFigures(scoped, months, today);
  const complaint = complaintFigures(complaints, months, range, today, qualityAlertDays.complaint);
  const complaintsBefore = complaintFigures(complaints, [], prev, today, qualityAlertDays.complaint).total;
  // Without a batch a complaint belongs to no line or product: left out of a chosen one, and said so
  const withoutBatchInPeriod = complaintsReceivedIn(withoutBatch, range.from, range.to).length;
  const change = changeFigures(requests, mbrs, months, range, Date.now(), qualityAlertDays.changeRequest);
  const inbox = inboxFigures(inboxSections, months);
  const production = steps.find((s) => s.id === 'PRODUCTION')!;
  // Everything late today, at the top of the page; the issue and production steps wait for the printed copies
  const printDependent = (stage: (typeof steps)[number]['id']) => stage === 'ISSUE' || stage === 'PRODUCTION';
  const stageKnown = (stage: (typeof steps)[number]['id']) => printsReady || !printDependent(stage);
  const attention = attentionItems(
    steps.filter((st) => stageKnown(st.id)),
    { complaints: complaint.overdueNow, changes: change.overdueNow },
    { steps: alertDays, complaint: qualityAlertDays.complaint, change: qualityAlertDays.changeRequest }
  );
  const attentionHref = (key: (typeof attention)[number]['key']): Href =>
    key === 'COMPLAINTS'
      ? listHref('COMPLAINTS', true)
      : key === 'CHANGES'
        ? listHref('CHANGE_REQUESTS', true)
        : key === 'ARCHIVE'
          ? monitorHref('NO_EXPIRY')
          : key === 'DESTRUCTION'
            ? monitorHref('DESTRUCTION_DUE')
            : stepHref(steps.find((st) => st.id === key)!);
  /** The most crowded parts of the inbox */
  const inboxTop = inboxSections.filter((sec) => sec.id !== 'WAITING_ON_OTHERS' && sec.items.length > 0).sort((x, y) => y.items.length - x.items.length).slice(0, 3);
  /** The issue trend card: the last months of the period, oldest on the right to newest on the left (matches all other charts) */
  const [trendMonths, setTrendMonths] = useState(6);
  const trendFrom = trendMonths === 0 ? 0 : Math.max(0, months.length - trendMonths);
  const trendValues = issuedTotal.slice(trendFrom);
  const trendLabels = months.slice(trendFrom).map((m) => {
    const j = jalaliOfDay(m.from);
    return `${SHAMSI_MONTHS[j.jm - 1]?.name ?? ''} ${toPersianDigits(j.jy)}`;
  });
  /** The latest batches issued in the scope, with where each is today */
  const recent = useMemo(
    () =>
      scoped
        .filter((b) => !b.isSpecimen)
        .sort((x, y) => (shamsiDayNumber(y.issueDateFa) ?? 0) - (shamsiDayNumber(x.issueDateFa) ?? 0) || y.batchNo.localeCompare(x.batchNo))
        .slice(0, 5)
        .map((b) => monitorRow(b, today, alertDays, firstPrinted)),
    [scoped, today, alertDays, firstPrinted]
  );

  // --- Audit trail summary (server) ---
  const [audit, setAudit] = useState<{ data: AuditSummary | null; error: string | null }>({ data: null, error: null });
  const loadAudit = () => {
    if (!canAudit) return;
    setAudit({ data: null, error: null });
    const { from, to } = rangeIso(range);
    api<AuditSummary>('GET', `/reports/audit-summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then((data) => setAudit({ data, error: null }))
      .catch((e) => setAudit({ data: null, error: e instanceof Error ? e.message : 'خطا در دریافت' }));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadAudit, [canAudit, range.from, range.to]);
  const auditMonths = audit.data ? auditByMonth(audit.data.days, months) : months.map(() => 0);

  const scopeLine = `${line === 'ALL' ? 'همهٔ خطوط' : lineName(line)}${product !== 'ALL' ? `، ${productName}` : ''}`;
  const allLines = filtered ? 'همهٔ خطوط و محصولات (این بخش خط تولید ندارد)' : undefined;
  const lifecycleColors = [...STEP_BLUES, MUTED];
  // Status parts in the reference status fills (validated apart), each with an icon in the legend
  const RETENTION = [
    { key: 'RETAINED', label: 'در نگهداری', color: SERIES_COLORS[0], icon: undefined },
    { key: 'NO_EXPIRY', label: 'تاریخ انقضا ثبت نشده', color: STATUS_FILL.warning, icon: AlertTriangle },
    { key: 'DUE', label: 'سررسید امحا', color: STATUS_FILL.critical, icon: ShieldAlert },
    { key: 'DESTROYED', label: 'امحاشده', color: MUTED, icon: undefined },
  ] as const;

  const inMonth = (i: number, day: number | null) => day !== null && day >= months[i].from && day <= months[i].to;
  const drillMonth = (i: number) =>
    setDrill({ chart: 'issued', title: `${months[i].label}: بچ‌های صادرشده`, batches: inPeriod.filter((b) => inMonth(i, shamsiDayNumber(b.issueDateFa))) });
  const drillLine = (key: string) => {
    const part = key === 'OTHER' ? lineParts.find((p) => p.key === key) : lineTotals.find((p) => p.key === key);
    if (!part) return;
    const keys = new Set('otherKeys' in part ? part.otherKeys : [part.key]);
    const batches = inPeriod.filter((b) => {
      const day = shamsiDayNumber(b.issueDateFa);
      return keys.has(b.unitId) && day !== null && months.some((m) => day >= m.from && day <= m.to);
    });
    setDrill({ chart: 'issued', title: `صدور دوره، ${part.label}`, batches });
  };
  const requestGroup = drill?.chart === 'requests' ? CHANGE_STATUS_GROUPS.find((g) => g.id === drill.groupId) : undefined;
  const drillProduct = (id: string) =>
    setDrill({ chart: 'top', productId: id, title: top.find((t) => t.productId === id)?.name ?? '', batches: inPeriod.filter((b) => b.productId === id) });
  const selectedTopProductId = drill?.chart === 'top' ? (drill.productId ?? top.find((t) => t.name === drill.title)?.productId ?? null) : null;
  const selectedTopIndex = selectedTopProductId ? top.findIndex((t) => t.productId === selectedTopProductId) : -1;
  const drillFor = (chart: 'issued' | 'top') => (
    <AnimatePresence initial={false}>
      {drill?.chart === chart && (
        <ViewPanel panelKey={`${chart}-${drill.title}`}>
          <DrillList title={drill.title} batches={drill.batches} onOpen={mayOpen('LINE_WORKSPACE') ? onOpenBatch : undefined} onClose={() => setDrill(null)} />
        </ViewPanel>
      )}
    </AnimatePresence>
  );

  /** The table behind each chart of the management report: its table view, and its sheet in the Excel file */
  const T = {
    issued: {
      name: 'صدور بچ',
      title: 'صدور بچ به تفکیک ماه و خط تولید',
      headers: ['ماه', ...lines.map(lineName), 'جمع'],
      rows: months.map((m, i) => [m.label, ...lines.map((l) => issued[l][i]), issuedTotal[i]]),
      onRow: drillMonth,
    },
    prints: {
      name: 'چاپ نسخه',
      title: 'چاپ نسخهٔ کنترل‌شده: نسخهٔ اصلی و چاپ مجدد',
      headers: ['ماه', 'نسخهٔ اصلی', 'چاپ مجدد'],
      rows: months.map((m, i) => [m.label, prints.originals[i], prints.reprints[i]]),
    },
    quality: {
      name: 'کیفیت برگشتی',
      title: 'کیفیت بچ‌رکوردهای برگشتی',
      headers: ['ماه', 'برگشتی', 'انحراف', 'راندمان خارج از محدوده', 'انحراف (٪)', 'راندمان خارج از محدوده (٪)'],
      rows: months.map((m, i) => [m.label, quality.returned[i], quality.deviations[i], quality.yieldOuts[i], quality.deviation[i], quality.yieldOut[i]]),
    },
    yield: {
      name: 'روند راندمان',
      title: `روند راندمان نهایی${yieldName ? ` — ${yieldName}` : ''}`,
      headers: ['شماره بچ', 'تاریخ', 'راندمان (٪)', 'وضعیت'],
      rows: trendPoints.map((p) => [p.batchNo, dayFa(p.day), p.yieldPercent, p.outOfRange ? 'خارج از محدوده' : 'داخل محدوده']),
    },
    stage: {
      name: 'مدت مراحل',
      title: 'میانگین مدت مراحل (روز)',
      headers: ['خط تولید', 'صدور تا برگشت', 'برگشت تا بایگانی', 'بررسی QA'],
      rows: stage.map((st) => [lineName(st.line), st.toReturn, st.toArchive, st.qaReview]),
    },
    top: {
      name: 'محصولات پرتکرار',
      title: 'محصولات با بیشترین بچ در این دوره',
      headers: ['محصول', 'بچ', 'انحراف'],
      rows: top.map((t) => [t.name, t.batches, t.deviations]),
      onRow: (r: number) => drillProduct(top[r].productId),
    },
    retention: {
      name: 'نگهداری',
      title: 'نگهداری بچ‌رکوردهای بایگانی‌شده (وضعیت امروز)',
      headers: ['وضعیت', 'تعداد'],
      rows: RETENTION.map((r) => [r.label, retention.counts[r.key]]),
    },
  };

  const scopeLabel = `${range.label}، ${scopeLine}`;
  // Recorded in the audit trail under its former name: the file is still the management report
  const exporter = useReportExport('MANAGEMENT');
  const { user } = useAuth();
  const [printedAt, setPrintedAt] = useState<Date | null>(null);
  const exportExcel = () => {
    const stamp = (day: number) => {
      const j = jalaliOfDay(day);
      return `${j.jy}${String(j.jm).padStart(2, '0')}${String(j.jd).padStart(2, '0')}`;
    };
    const was = (v: number | null, format: (n: number | null) => string = (n) => fa(n, 1)) => `دورهٔ قبل: ${prevEmpty ? '—' : format(v)}`;
    downloadXlsx(
      `management-report_${stamp(range.from)}-${stamp(range.to)}.xlsx`,
      reportTablesWorkbook({
        title: 'گزارش مدیریتی بچ‌رکوردها',
        subtitle: `${scopeLabel}، مقایسه با ${prev.label}، تهیه‌شده در ${dayFa(today)}`,
        figures: [
          { label: 'بچ صادرشده', value: fa(kpi.issued), note: was(kpiPrevAll.issued) },
          { label: 'میانگین روز تا برگشت', value: fa(kpi.avgDaysToReturn, 1), note: was(kpiPrevAll.avgDaysToReturn) },
          { label: 'نرخ انحراف (از برگشتی‌ها)', value: pct(kpi.deviationRate), note: was(kpiPrevAll.deviationRate, pct) },
          { label: 'میانگین راندمان', value: pct(kpi.avgYield), note: was(kpiPrevAll.avgYield, pct) },
          { label: 'چاپ مجدد', value: fa(kpi.reprints), note: `نسخهٔ اصلی: ${fa(kpi.originals)}، ${was(kpiPrevAll.reprints)}` },
          { label: 'شکایت مشتری', value: fa(complaint.total), note: `${fa(complaint.valid)} وارد، ${fa(complaint.openNow)} باز (اکنون)، دورهٔ قبل: ${fa(complaintsBefore)}` },
          {
            label: 'نیازمند پیگیری (اکنون)',
            value: fa(production.alert + (steps.find((st) => st.id === 'QA')?.now ?? 0)),
            note: `${fa(production.alert)} بیش از ${fa(alertDays)} روز در تولید، ${fa(steps.find((st) => st.id === 'QA')?.now ?? 0)} منتظر QA`,
          },
        ],
        tables: [T.issued, T.prints, T.quality, T.yield, T.stage, T.top, T.retention],
      })
    );
  };
  const hasActiveFilters = line !== 'ALL' || product !== 'ALL' || period.kind !== 'LAST12';
  const resetFilters = () => setFilters({ line: null, product: null, yp: null, p: null, y: null, q: null, m: null, from: null, to: null });

  /** Prints the page as it is, on A4 with its own margins (index.css: print-report) */
  const printReport = () => {
    flushSync(() => setPrintedAt(new Date()));
    const root = document.documentElement;
    root.classList.add('print-report');
    window.addEventListener('afterprint', () => root.classList.remove('print-report'), { once: true });
    window.print();
  };

  return (
    <div className="page dashboard management-report space-y-4 sm:space-y-5 print:space-y-8">
      {/* On paper: when, by whom and for what the report was taken */}
      <div className="hidden print:flex flex-wrap justify-between gap-2 text-xs text-slate-700 border-b border-slate-300 pb-2">
        <span>TEMAD BPR، گزارش مدیریتی بچ‌رکوردها</span>
        <span>
          تهیه‌شده در {dayFa(Math.floor((printedAt ?? new Date()).getTime() / 86_400_000))} ساعت{' '}
          {(printedAt ?? new Date()).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
          {user ? ` توسط ${user.fullName}` : ''}
        </span>
      </div>
      <div className="dashboard-hero card space-y-2 sm:space-y-3 px-3 py-3 sm:px-5 sm:py-4 print:p-0">
        <PageHeader
          title="داشبورد مدیریتی"
          icon={LayoutDashboard}
          description={
            <>
              {range.label}، {scopeLine}، وضعیت‌ها تا امروز {dayFa(today)}
            </>
          }
          actions={
            <>
              <div className="hidden sm:flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => exporter.run('XLSX', scopeLabel, exportExcel)}
                  disabled={!!exporter.busy}
                  className="btn btn-secondary"
                  title="فایل اکسل (xlsx): شاخص‌ها و جدول هر نمودار در یک برگه"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  خروجی اکسل
                </button>
                <button
                  type="button"
                  onClick={() => exporter.run('PDF', scopeLabel, printReport)}
                  disabled={!!exporter.busy}
                  className="btn btn-secondary"
                  title="نسخهٔ چاپی یا PDF برای جلسهٔ بازنگری مدیریت"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  چاپ / PDF
                </button>
              </div>
              <ExportMenu
                busy={!!exporter.busy}
                onExcel={() => exporter.run('XLSX', scopeLabel, exportExcel)}
                onPrint={() => exporter.run('PDF', scopeLabel, printReport)}
              />
            </>
          }
        />
        {/* Filters are kept in the address and summarized in one line on phones. */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="sm:hidden no-print card w-full min-h-11 px-3 flex items-center gap-2 text-sm text-start cursor-pointer"
            aria-expanded={filtersOpen}
            aria-controls="dashboard-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            <SlidersHorizontal className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0 truncate">
              <span className="text-slate-600">فیلتر: </span>
              {range.label}، {scopeLine}
            </span>
            <ChevronDown className={`w-4 h-4 text-slate-600 shrink-0 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          <div
            id="dashboard-filters"
            className={`no-print w-full flex flex-wrap items-end gap-2 sm:gap-3 text-sm max-sm:p-3 max-sm:bg-white max-sm:border max-sm:border-slate-200 max-sm:rounded-xl ${filtersOpen ? '' : 'max-sm:hidden'}`}
          >
            <div className="flex flex-wrap items-end gap-2 [&_[role=radiogroup]]:flex-wrap">
              {controls}
            </div>
            <label className="space-y-1">
              <span className="label">خط تولید</span>
              <select
                value={line}
                onChange={(e) => setFilters({ line: e.target.value === 'ALL' ? null : e.target.value, product: null, yp: null })}
                className="field h-9 pointer-coarse:min-h-11 w-40 text-sm"
              >
                <option value="ALL">همهٔ خطوط</option>
                {visibleUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nameFa}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="label">محصول</span>
              <select
                value={product}
                onChange={(e) => setFilters({ product: e.target.value === 'ALL' ? null : e.target.value, yp: null })}
                className="field h-9 pointer-coarse:min-h-11 w-52 sm:w-56 text-sm"
              >
                <option value="ALL">همهٔ محصولات</option>
                {products.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="btn btn-ghost h-9 pointer-coarse:min-h-11 text-xs font-semibold text-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                پاک کردن فیلترها
              </button>
            )}
          </div>
        </div>
        {exporter.notice}
        {issuanceState.error && (
          <ErrorNotice className="no-print" onRetry={loadIssuances}>
            دادهٔ چاپ نسخه‌ها دریافت نشد. آمار وابسته به چاپ تا دریافت داده در دسترس نیست. ({issuanceState.error})
          </ErrorNotice>
        )}
        {notice && (
          <div role="status" className="no-print flex items-start gap-2 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Today at a glance: four figures, each leading to its list */}
      <section aria-labelledby="today-heading" className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
        <h2 id="today-heading" className="sr-only">خلاصهٔ امروز</h2>
        <KpiCard
          label="منتظر اقدام شما"
          value={inboxReady ? fa(inbox.count) : <span className="inline-block skeleton h-7 w-12 align-middle" aria-label="در حال دریافت" />}
          note={!inboxReady ? 'در حال دریافت شمار کارتابل…' : inbox.count ? `${fa(inboxSections.filter((sec) => sec.id !== 'WAITING_ON_OTHERS' && sec.items.length > 0).length)} بخش کارتابل` : 'کارتابل شما خالی است'}
          icon={Clock}
          tone={inboxReady && inbox.count > 0 ? 'amber' : 'neutral'}
          href={mayOpen('UNITS_PORTAL') ? routeHash({ view: 'UNITS_PORTAL' }) : undefined}
          linkLabel="مشاهدهٔ موارد"
        />
        <KpiCard
          label="نیازمند پیگیری"
          value={printsReady ? fa(attention.reduce((n, a) => n + a.count, 0)) : <span className="inline-block skeleton h-7 w-12 align-middle" aria-label="در حال دریافت" />}
          note={!printsReady ? 'در حال دریافت آمار چاپ و تولید…' : attention.length ? `${fa(attention.length)} نوع کار` : 'موردی برای پیگیری نیست'}
          icon={attention.length ? AlertCircle : printsReady ? CheckCircle2 : Clock}
          tone={attention.some((a) => a.tone === 'danger') ? 'red' : attention.length ? 'amber' : printsReady ? 'green' : 'neutral'}
          onOpen={() => {
            const target = document.getElementById('attention-title');
            target?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
            target?.focus({ preventScroll: true });
          }}
          linkLabel="مشاهدهٔ جزئیات"
        />
        <KpiCard
          label="بچ‌رکورد در چرخهٔ عمر"
          value={printsReady ? fa(steps.reduce((n, st) => n + st.now, 0)) : <span className="inline-block skeleton h-7 w-12 align-middle" aria-label="در حال دریافت" />}
          note="از صدور تا امحا، امروز"
          icon={Layers}
          tone="blue"
          href={monitorHref(null)}
          linkLabel="مشاهدهٔ همه"
        />
        <KpiCard
          label="بچ صادرشده در دوره"
          value={fa(kpi.issued)}
          note={`${range.label}، ${before(kpiPrevAll.issued, (n) => fa(n), kpi.issued, 0)}`}
          icon={FileText}
          tone="neutral"
          href={mayOpen('BATCH_LIST') ? routeHash({ view: 'BATCH_LIST' }) : undefined}
          linkLabel="مشاهدهٔ فهرست"
        />
      </section>

      {/* Primary row: ~1/3 prioritized actions + ~2/3 primary trend chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* What is late (each item leads to its list), then the busiest parts of the user's inbox */}
        <section aria-labelledby="attention-title" className="lg:col-span-4 card p-4 sm:p-5 flex flex-col gap-3">
          <h2 id="attention-title" tabIndex={-1} className="scroll-mt-20 flex items-center gap-2 text-base font-bold text-slate-900 outline-none">
            <Zap className={`w-5 h-5 ${attention.length ? 'text-amber-600' : 'text-slate-500'}`} aria-hidden="true" />
            اقدامات مورد نیاز
          </h2>
          {attention.length ? (
            <ul className="divide-y divide-slate-100 -mx-2">
              {attention.map((a) => (
                <ActionRow
                  key={a.key}
                  label={a.labelFa}
                  count={fa(a.count)}
                  tone={a.tone === 'danger' ? 'red' : 'amber'}
                  href={attentionHref(a.key)}
                />
              ))}
            </ul>
          ) : printsReady ? (
            <EmptyState compact icon={CheckCircle2} title="موردی برای پیگیری نیست" hint="همهٔ مراحل چاپ، تولید و بررسی در وضعیت عادی قرار دارند." />
          ) : null}
          {!printsReady && (
            <EmptyState compact icon={Clock} title="در حال دریافت وضعیت پیگیری" hint="وضعیت بچ‌های منتظر چاپ و در تولید پس از دریافت اطلاعات چاپ نمایش داده می‌شود." />
          )}
          {inboxReady && inboxTop.length > 0 && (
            <div className="space-y-1 border-t border-slate-100 pt-3">
              <h3 className="text-xs font-semibold text-slate-600">بیشترین کارهای کارتابل شما</h3>
              <ul className="divide-y divide-slate-100 -mx-2">
                {inboxTop.map((sec) => (
                  <ActionRow
                    key={sec.id}
                    label={sec.title}
                    count={fa(sec.items.length)}
                    tone="blue"
                    href={mayOpen('UNITS_PORTAL') ? routeHash({ view: 'UNITS_PORTAL', params: { section: sec.id } }) : undefined}
                  />
                ))}
              </ul>
            </div>
          )}
          {mayOpen('UNITS_PORTAL') && (
            <a href={routeHash({ view: 'UNITS_PORTAL' })} className="btn btn-primary w-full mt-auto no-print">
              مشاهدهٔ کارتابل
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </a>
          )}
        </section>

        <ChartCard
          headingLevel="h2"
          className="lg:col-span-8 min-w-0 h-full flex flex-col"
          title="روند صدور ماهانه"
          subtitle={`${trendFrom === 0 ? range.label : `${fa(trendMonths)} ماه آخر ${range.label}`}، جمع: ${fa(trendValues.reduce((n, v) => n + v, 0))} بچ (قدیمی‌ترین تا جدیدترین از راست به چپ)`}
          table={{ headers: ['ماه', 'بچ صادرشده'], rows: trendLabels.map((m, i) => [m, trendValues[i]]) }}
          actions={
            months.length > 3 && (
              <label className="no-print shrink-0">
                <span className="sr-only">بازهٔ نمودار</span>
                <select value={trendMonths} onChange={(e) => setTrendMonths(Number(e.target.value))} className="field h-9 pointer-coarse:min-h-11 w-auto rounded-lg pe-8 text-sm">
                  {[3, 6, 12]
                    .filter((n) => n < months.length)
                    .map((n) => (
                      <option key={n} value={n}>
                        {fa(n)} ماه اخیر
                      </option>
                    ))}
                  <option value={0}>کل دوره</option>
                </select>
              </label>
            )
          }
        >
          <LineChart
            area
            categories={trendLabels}
            height={250}
            emptyText="در این ماه‌ها بچی صادر نشده است."
            emptyHint="با صدور بچ‌رکورد جدید یا تغییر فیلتر دوره و خط تولید، روند اینجا رسم می‌شود."
            series={[{ key: 'issued', label: 'بچ صادرشده', color: SERIES_COLORS[0], values: trendValues }]}
            callout={trendValues.length ? { index: trendValues.length - 1, text: `${fa(trendValues[trendValues.length - 1])} بچ` } : undefined}
          />
        </ChartCard>
      </div>

      <ChartCard
        headingLevel="h2"
        title="چرخهٔ عمر بچ‌رکوردها"
        subtitle={`وضعیت امروز به تفکیک مرحله، با آمار ${range.label}`}
        table={{
          headers: ['مرحله', 'اکنون', 'در دوره', 'نیازمند پیگیری'],
          rows: steps.map((s) => [s.titleFa, stageKnown(s.id) ? s.now : null, s.inPeriod, stageKnown(s.id) && s.alert ? `${fa(s.alert)} ${s.alertFa}` : '—']),
        }}
      >
        <ol className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-y-4 gap-x-0 xl:gap-y-0 border-t border-slate-100 pt-3 xl:divide-x xl:divide-x-reverse xl:divide-slate-100">
          {steps.map((s, i) => {
            const href = stepHref(s);
            const content = (
              <>
                <span className="flex items-center justify-between gap-1.5 text-sm font-semibold text-slate-800">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: lifecycleColors[i] }} aria-hidden="true" />
                    <span className="truncate">{s.titleFa}</span>
                  </span>
                  {href && <ArrowLeft className="w-3.5 h-3.5 text-brand-600 shrink-0 no-print" aria-hidden="true" />}
                </span>
                <span className="block mt-2.5 text-2xl font-bold font-mono-num text-slate-900 leading-none">{stageKnown(s.id) ? fa(s.now) : '—'}</span>
                <span className="block mt-1 text-xs text-slate-600 leading-5">{s.nowFa}</span>
                <span className="block mt-2 text-xs text-slate-600">
                  {s.inPeriodFa ? (
                    <>
                      {s.inPeriodFa}: <span className="font-mono-num font-bold text-slate-900">{fa(s.inPeriod)}</span>
                    </>
                  ) : (
                    'خروج در مرحلهٔ برگشت'
                  )}
                </span>
                {stageKnown(s.id) && s.alert > 0 && (
                  <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {fa(s.alert)} {s.alertFa}
                  </span>
                )}
              </>
            );
            const box = 'block h-full px-3 py-2 rounded-lg transition-colors';
            return (
              <li key={s.id}>
                {href ? (
                  <a href={href} className={`${box} hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600`}>
                    {content}
                  </a>
                ) : (
                  <div className={box}>{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      </ChartCard>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* The outcome of the period: clean hairline-divided metrics instead of nested bordered cards */}
        <section aria-labelledby="indicators-title" className="lg:col-span-6 card p-4 sm:p-5 flex flex-col gap-3 h-full">
          <div>
            <h2 id="indicators-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
              <BarChart3 className="w-5 h-5 text-brand-600" aria-hidden="true" />
              شاخص‌های کلیدی
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {range.label}، {scopeLine}، مقایسه با {prev.label}
              {prev.partial ? ' (همین تعداد روز)' : ''}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 border-t border-slate-100 divide-y sm:divide-y-0 divide-slate-100">
            <div className="sm:border-b sm:border-e border-slate-100">
              <IndicatorTile icon={AlertTriangle} label="نرخ انحراف (از برگشتی‌ها)" value={pct(kpi.deviationRate)} note={before(kpiPrevAll.deviationRate, pct, kpi.deviationRate, 1, '٪')} />
            </div>
            {/* With no yield recorded the figure stays quiet and says why */}
            <div className="sm:border-b sm:border-e border-slate-100">
              <IndicatorTile
                icon={Gauge}
                label="میانگین راندمان"
                value={kpi.avgYield === null ? '—' : pct(kpi.avgYield)}
                note={kpi.avgYield === null ? 'راندمانی در این دوره ثبت نشده' : before(kpiPrevAll.avgYield, pct, kpi.avgYield, 1, '٪')}
              />
            </div>
            <div className="sm:border-b border-slate-100">
              <IndicatorTile icon={Undo2} label="بچ‌رکورد برگشتی" value={fa(kpi.returned)} note={before(kpiPrevAll.returned, (n) => fa(n), kpi.returned, 0)} />
            </div>
            <div className="sm:border-e border-slate-100">
              <IndicatorTile icon={Timer} label="میانگین روز تا برگشت" value={fa(kpi.avgDaysToReturn, 1)} note={before(kpiPrevAll.avgDaysToReturn, (n) => fa(n, 1), kpi.avgDaysToReturn, 1)} />
            </div>
            <div className="sm:border-e border-slate-100">
              <IndicatorTile icon={MessageSquareWarning} label="شکایت باز" value={fa(complaint.openNow)} note="وضعیت فعلی شکایات" href={listHref('COMPLAINTS')} />
            </div>
            <div>
              <IndicatorTile icon={ClipboardList} label="درخواست تغییر باز" value={fa(change.openNow)} note="وضعیت فعلی درخواست‌ها" href={listHref('CHANGE_REQUESTS')} />
            </div>
          </div>
          {(kpi.returnedUndated > 0 || kpi.deviationsInProduction > 0) && (
            <p className="flex items-start gap-1 text-xs font-semibold text-amber-800 mt-auto pt-1 border-t border-slate-100">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                {[
                  kpi.returnedUndated > 0 && `${fa(kpi.returnedUndated)} بچ‌رکورد برگشتی یا بایگانی بدون تاریخ برگشت (در هیچ عددی نیامده)`,
                  kpi.deviationsInProduction > 0 && `${fa(kpi.deviationsInProduction)} انحراف روی بچ‌های هنوز در تولید (پس از برگشت شمرده می‌شود)`,
                ]
                  .filter(Boolean)
                  .join('، ')}
              </span>
            </p>
          )}
        </section>

        {/* The latest batches issued: sleek compact two-line scannable rows */}
        <section aria-labelledby="recent-title" className="lg:col-span-6 card p-4 sm:p-5 flex flex-col gap-3 h-full min-w-0">
          <h2 id="recent-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
            <FileText className="w-5 h-5 text-brand-600" aria-hidden="true" />
            بچ‌های اخیر
          </h2>
          {recent.length ? (
            <><ul className="divide-y divide-slate-100 border-t border-slate-100 print:hidden" aria-label="فهرست بچ‌های اخیر">
              {recent.map(({ batch: b, stage: st, overdue }) => (
                <li key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <button type="button" className="touch-hit font-mono-num font-semibold text-sm text-brand-700 hover:underline cursor-pointer shrink-0" dir="ltr" onClick={() => onOpenBatch(b.id)}>
                        {b.batchNo}
                      </button>
                      <span className="text-xs text-slate-400" aria-hidden="true">·</span>
                      <span className="text-sm text-slate-800 truncate" title={b.nameFa}>{b.nameFa}</span>
                    </div>
                    <p className="text-xs text-slate-600 truncate">
                      {lineName(b.unitId)} <span className="mx-1 text-slate-300" aria-hidden="true">·</span> <span className="font-mono-num">{b.issueDateFa}</span>
                    </p>
                  </div>
                  <span className={`chip shrink-0 h-auto min-h-6 py-0.5 px-2 text-xs leading-5 ${overdue || st === 'DESTRUCTION_DUE' || st === 'NO_EXPIRY' ? 'chip-warning' : st === 'RETAINED' || st === 'DESTROYED' ? 'chip-neutral' : 'chip-info'}`}>
                    {MONITOR_STAGE_FA[st]}
                  </span>
                </li>
              ))}
            </ul>
            <div className="hidden print:block overflow-x-auto -mx-4">
              <table className="table-ui">
                <thead><tr><th scope="col">شماره بچ و تاریخ صدور</th><th scope="col">محصول و خط</th><th scope="col">وضعیت</th></tr></thead>
                <tbody>
                  {recent.map(({ batch: b, stage: st, overdue }) => (
                    <tr key={b.id}>
                      <td className="font-mono-num"><span dir="ltr" className="font-semibold text-brand-700">{b.batchNo}</span><span className="block text-xs text-slate-600">{b.issueDateFa}</span></td>
                      <td className="max-w-44"><span className="block truncate" title={b.nameFa}>{b.nameFa}</span><span className="block text-xs text-slate-600">{lineName(b.unitId)}</span></td>
                      <td><span className={`chip whitespace-normal h-auto min-h-6 py-0.5 leading-5 ${overdue || st === 'DESTRUCTION_DUE' || st === 'NO_EXPIRY' ? 'chip-warning' : st === 'RETAINED' || st === 'DESTROYED' ? 'chip-neutral' : 'chip-info'}`}>{MONITOR_STAGE_FA[st]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div></>
          ) : (
            <EmptyState compact icon={FileText} title="بچی صادر نشده است" hint="با صدور بچ‌رکورد جدید یا تغییر فیلتر خط و محصول، آخرین بچ‌ها اینجا نمایش داده می‌شوند." className="my-auto" />
          )}
          {mayOpen('BATCH_LIST') && (
            <a href={routeHash({ view: 'BATCH_LIST' })} className="touch-hit no-print mt-auto pt-1 self-start inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline">
              مشاهدهٔ بچ‌ها
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </section>
      </div>

      <Section
        title="بچ‌رکوردها"
        scope={scopeLine}
        badge={
          retention.counts.DUE > 0
            ? { text: `${fa(retention.counts.DUE)} سررسید امحا`, tone: 'danger' }
            : { text: `${fa(inPeriod.length)} بچ در دوره`, tone: 'neutral' }
        }
        collapsible
      >
        <ChartCard
          title="صدور ماهانه"
          empty={inPeriod.length ? undefined : 'در این دوره بچی صادر نشده است.'}
          emptyHint="با تغییر بازهٔ زمانی یا فیلتر خط و محصول، آمار دوره‌های دیگر نمایش داده می‌شود."
          emptyIcon={FileText}
          subtitle="تعداد بچ‌های صادرشده در هر ماه"
          hint="ستون ماه یا نام خط تولید را انتخاب کنید تا بچ‌های آن را ببینید"
          table={T.issued}
          footer={drillFor('issued')}
        >
          <div className={lineTotals.length > 1 ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start' : ''}>
            <div className={lineTotals.length > 1 ? 'lg:col-span-7 min-w-0' : ''}>
              <ColumnChart
                categories={labels}
                emptyText="در این دوره بچی صادر نشده است."
                emptyHint="با تغییر بازهٔ زمانی یا فیلتر خط و محصول، آمار دوره‌های دیگر نمایش داده می‌شود."
                series={[{ key: 'issued', label: 'بچ صادرشده', color: SERIES_COLORS[0], values: issuedTotal }]}
                selected={drill?.chart === 'issued' ? months.findIndex((m) => drill.title.startsWith(m.label)) : null}
                onSelect={drillMonth}
              />
            </div>
            {lineTotals.length > 1 && (
              <div className="lg:col-span-5 min-w-0 space-y-2.5 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0 lg:border-s lg:ps-5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-700">به تفکیک خط تولید (جمع دوره)</h4>
                  <ChartToggle value={linesAs} onChange={setLinesAs} />
                </div>
                <AnimatePresence mode="wait" initial={false}>
                  {linesAs === 'bars' ? (
                    <ViewPanel panelKey="lines-bars">
                      <BarList items={lineTotals} onSelect={drillLine} />
                    </ViewPanel>
                  ) : (
                    <ViewPanel panelKey="lines-donut">
                      <DonutChart
                        summaryTitle="صدور دوره به تفکیک خط تولید"
                        centerLabel="بچ صادرشده"
                        // Largest first in the validated colour order; small lines together as «سایر»
                        onSelect={drillLine}
                        segments={lineParts.map((p, i) => ({ ...p, color: p.key === 'OTHER' ? MUTED : SERIES_COLORS[i] }))}
                      />
                    </ViewPanel>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </ChartCard>

        {/* Screen: unified tabbed card combining monthly deviation/yield and final yield trend */}
        <ChartCard
          className="print:hidden"
          title="کیفیت و راندمان"
          empty={hasQualityReturns || yieldCandidates.length > 0 ? undefined : 'در این دوره بچ‌رکوردی برگشت نشده و راندمانی ثبت نشده است.'}
          emptyHint="انحراف و راندمان نهایی پس از ثبت برگشت بچ‌رکوردها محاسبه و اینجا نمایش داده می‌شوند."
          emptyIcon={Gauge}
          subtitle={
            qualityTab === 'monthly'
              ? 'بچ‌رکوردهای برگشتی هر ماه (خاکستری) و تعداد انحراف یا راندمان خارج از محدوده؛ نرخ دوره در «شاخص‌های کلیدی» است'
              : trend.min !== null && trend.max !== null
                ? `نوار سبز: محدودهٔ مجاز MBR (${fa(trend.min)}٪ تا ${fa(trend.max)}٪)؛ نقطهٔ قرمز: بچ خارج از محدوده`
                : 'برای این محصول محدودهٔ راندمان در MBR تعریف نشده است'
          }
          legend={
            qualityTab === 'monthly'
              ? hasQualityReturns
                ? [
                    { label: 'برگشتی', color: MUTED },
                    { label: 'انحراف', color: SERIES_COLORS[1] },
                    { label: 'راندمان خارج از محدوده', color: SERIES_COLORS[6] },
                  ]
                : undefined
              : trendPoints.length
                ? [
                    { label: 'داخل محدوده', color: SERIES_COLORS[0] },
                    { label: 'خارج از محدوده', color: CRITICAL },
                  ]
                : undefined
          }
          table={qualityTab === 'monthly' ? T.quality : T.yield}
          headerExtra={
            <div className="space-y-2.5 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs
                  label="نمای کیفیت و راندمان"
                  value={qualityTab}
                  onChange={setQualityTab}
                  items={[
                    { id: 'monthly', label: 'انحراف و راندمان ماهانه' },
                    { id: 'yield', label: 'روند راندمان نهایی' },
                  ]}
                />
                {qualityTab === 'yield' && yieldCandidates.length > 0 && (
                  <label className="flex items-center gap-2 text-xs">
                    <span className="text-slate-600 whitespace-nowrap">محصول:</span>
                    <select
                      value={yieldId}
                      onChange={(e) => onParams({ yp: e.target.value })}
                      className="field h-9 pointer-coarse:min-h-11 w-full sm:w-64 text-sm"
                    >
                      {yieldCandidates.map(([id, { name, n }]) => (
                        <option key={id} value={id}>
                          {name} ({fa(n)} بچ)
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                {qualityTab === 'monthly' ? (
                  hasQualityReturns ? (
                    <>
                      <span>برگشتی: <strong className="font-mono-num font-semibold text-slate-800">{fa(totalReturned)}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>انحراف: <strong className="font-mono-num font-semibold text-slate-800">{fa(totalDeviations)}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>خارج از محدوده: <strong className={`font-mono-num font-semibold ${totalYieldOuts > 0 ? 'text-red-700' : 'text-slate-800'}`}>{fa(totalYieldOuts)}</strong></span>
                    </>
                  ) : (
                    <span>در این دوره بچ‌رکوردی برگشت نشده است.</span>
                  )
                ) : trendPoints.length > 0 ? (
                  <>
                    <span>تعداد بچ: <strong className="font-mono-num font-semibold text-slate-800">{fa(trendPoints.length)}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>میانگین: <strong className="font-mono-num font-semibold text-slate-800">{pct(avgProductYield)}</strong></span>
                    {outOfRangeCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>خارج از محدوده: <strong className="font-mono-num font-semibold text-red-700">{fa(outOfRangeCount)}</strong></span>
                      </>
                    )}
                    {trend.min !== null && trend.max !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>محدودهٔ MBR: <strong className="font-mono-num font-semibold text-slate-800">{fa(trend.min)}٪ تا {fa(trend.max)}٪</strong></span>
                      </>
                    )}
                  </>
                ) : (
                  <span>در این دوره راندمانی برای نمایش ثبت نشده است.</span>
                )}
              </p>
            </div>
          }
        >
          <AnimatePresence mode="wait" initial={false}>
            {qualityTab === 'monthly' ? (
              <ViewPanel panelKey="quality-monthly">
                {hasQualityReturns ? (
                  <ColumnChart
                    categories={labels}
                    height={210}
                    emptyText="در این دوره بچ‌رکوردی برگشت نشده است."
                    series={[
                      { key: 'r', label: 'برگشتی', color: MUTED, values: quality.returned },
                      { key: 'd', label: 'انحراف', color: SERIES_COLORS[1], values: quality.deviations },
                      { key: 'y', label: 'راندمان خارج از محدوده', color: SERIES_COLORS[6], values: quality.yieldOuts },
                    ]}
                  />
                ) : (
                  <EmptyState
                    compact
                    icon={Undo2}
                    title="در این دوره بچ‌رکوردی برگشت نشده است"
                    hint={yieldCandidates.length > 0 ? 'برای مشاهدهٔ روند راندمان ثبت‌شده، تب «روند راندمان نهایی» را انتخاب کنید.' : 'پس از ثبت برگشت بچ‌رکوردها، آمار انحراف و راندمان اینجا نمایش داده می‌شود.'}
                    className="rounded-lg bg-slate-50/70"
                  />
                )}
              </ViewPanel>
            ) : (
              <ViewPanel panelKey={`quality-yield-${yieldId}`}>
                {trendPoints.length > 0 ? (
                  <YieldChart points={trendPoints} min={trend.min} max={trend.max} dayLabel={dayFa} />
                ) : (
                  <EmptyState
                    compact
                    icon={Gauge}
                    title="در این دوره راندمانی ثبت نشده است"
                    hint="راندمان نهایی هنگام ثبت برگشت بچ‌رکورد وارد می‌شود."
                    className="rounded-lg bg-slate-50/70"
                  />
                )}
              </ViewPanel>
            )}
          </AnimatePresence>
        </ChartCard>

        {/* Print A4: keep both charts fully rendered and visible */}
        <div className="hidden print:block space-y-4">
          <ChartCard
            title="انحراف و راندمان در هر ماه"
            empty={hasQualityReturns ? undefined : 'در این دوره بچ‌رکوردی برگشت نشده است.'}
            subtitle="بچ‌رکوردهای برگشتی هر ماه (خاکستری) و از آن‌ها چند انحراف یا راندمان خارج از محدوده داشته‌اند؛ نرخ دوره در «شاخص‌های کلیدی» است"
            legend={[
              { label: 'برگشتی', color: MUTED },
              { label: 'انحراف', color: SERIES_COLORS[1] },
              { label: 'راندمان خارج از محدوده', color: SERIES_COLORS[6] },
            ]}
            table={T.quality}
          >
            <ColumnChart
              categories={labels}
              height={200}
              emptyText="در این دوره بچ‌رکوردی برگشت نشده است."
              series={[
                { key: 'r', label: 'برگشتی', color: MUTED, values: quality.returned },
                { key: 'd', label: 'انحراف', color: SERIES_COLORS[1], values: quality.deviations },
                { key: 'y', label: 'راندمان خارج از محدوده', color: SERIES_COLORS[6], values: quality.yieldOuts },
              ]}
            />
          </ChartCard>
          <ChartCard
            title={`روند راندمان نهایی${yieldName ? ` — ${yieldName}` : ''}`}
            empty={yieldCandidates.length ? undefined : 'هنوز راندمانی ثبت نشده است.'}
            emptyHint="راندمان هنگام ثبت برگشت بچ‌رکورد وارد می‌شود."
            emptyIcon={Gauge}
            subtitle={
              trend.min !== null && trend.max !== null
                ? `نوار سبز: محدودهٔ مجاز MBR (${fa(trend.min)}٪ تا ${fa(trend.max)}٪)؛ نقطهٔ قرمز: بچ خارج از محدوده`
                : 'برای این محصول محدودهٔ راندمان در MBR تعریف نشده است'
            }
            legend={
              trendPoints.length
                ? [
                    { label: 'داخل محدوده', color: SERIES_COLORS[0] },
                    { label: 'خارج از محدوده', color: CRITICAL },
                  ]
                : undefined
            }
            table={T.yield}
          >
            {trendPoints.length > 0 ? (
              <YieldChart points={trendPoints} min={trend.min} max={trend.max} dayLabel={dayFa} />
            ) : (
              <EmptyState compact icon={Gauge} title="در این دوره راندمانی ثبت نشده است" hint="راندمان هنگام ثبت برگشت بچ‌رکورد وارد می‌شود." className="rounded-lg bg-slate-50/70" />
            )}
          </ChartCard>
        </div>

        {/* Pair: comparable height time/line charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <ChartCard
            className="lg:col-span-7 flex flex-col h-full"
            title="چاپ نسخهٔ کنترل‌شده"
            empty={printsReady && kpi.originals + kpi.reprints === 0 ? 'در این دوره نسخهٔ کنترل‌شده‌ای چاپ نشده است.' : undefined}
            emptyHint="آمار این بخش پس از چاپ نسخهٔ اصلی یا مجدد در خطوط تولید ثبت می‌شود."
            emptyIcon={FileText}
            subtitle={`نسخهٔ اصلی و چاپ مجدد، بر اساس تاریخ چاپ${printsReady ? `، چاپ مجدد در دوره: ${fa(kpi.reprints)}، ${before(kpiPrevAll.reprints, (n) => fa(n))}` : ''}`}
            legend={
              printsReady && hasTrend(prints.originals.map((n, i) => n + prints.reprints[i]))
                ? [
                    { label: 'نسخهٔ اصلی', color: SERIES_COLORS[0] },
                    { label: 'چاپ مجدد', color: SERIES_COLORS[1] },
                  ]
                : undefined
            }
            table={T.prints}
          >
            {printsReady ? (
              <>
                <div className="grid grid-cols-2 gap-4 border-y border-slate-100 py-2.5 divide-x divide-x-reverse divide-slate-100">
                  <Figure label="نسخهٔ اصلی در دوره" value={fa(kpi.originals)} />
                  <div className="ps-4">
                    <Figure label="چاپ مجدد در دوره" value={fa(kpi.reprints)} note={before(kpiPrevAll.reprints, (n) => fa(n), kpi.reprints, 0)} />
                  </div>
                </div>
                {hasTrend(prints.originals.map((n, i) => n + prints.reprints[i])) ? (
                  <ColumnChart
                    categories={labels}
                    height={200}
                    series={[
                      { key: 'o', label: 'نسخهٔ اصلی', color: SERIES_COLORS[0], values: prints.originals },
                      { key: 'r', label: 'چاپ مجدد', color: SERIES_COLORS[1], values: prints.reprints },
                    ]}
                  />
                ) : (
                  <EmptyState
                    compact
                    icon={BarChart3}
                    title="چاپ‌های این دوره در یک ماه ثبت شده‌اند"
                    hint="برای مقایسهٔ جزئیات، روی دکمهٔ «جدول» در بالای کارت بزنید."
                    className="rounded-lg bg-slate-50/70"
                  />
                )}
              </>
            ) : issuanceState.error ? (
              <p className="py-10 text-center text-sm text-red-800 bg-red-50 rounded-lg">دادهٔ چاپ دریافت نشد.</p>
            ) : (
              <div className="skeleton h-52 rounded-lg" aria-label="در حال دریافت" />
            )}
          </ChartCard>
          <ChartCard
            className="lg:col-span-5 flex flex-col h-full"
            title="میانگین مدت مراحل (روز)"
            empty={stage.length ? undefined : 'در این دوره بچی صادر نشده است.'}
            emptyHint="پس از صدور و برگشت بچ‌رکوردها، میانگین زمان هر مرحله برای هر خط محاسبه می‌شود."
            emptyIcon={Timer}
            subtitle="بچ‌های صادرشده در این دوره، به تفکیک خط تولید؛ طول نوار کل مسیر از صدور تا بایگانی است. بررسی QA میان برگشت و بایگانی انجام می‌شود و جدا نوشته شده است"
            legend={[
              { label: 'صدور تا برگشت', color: SERIES_COLORS[0] },
              { label: 'برگشت تا بایگانی', color: SERIES_COLORS[2] },
            ]}
            table={T.stage}
          >
            <StackedBars
              unit=" روز"
              emptyText="در این دوره بچی صادر نشده است."
              emptyHint="پس از صدور و برگشت بچ‌رکوردها، میانگین زمان هر مرحله محاسبه می‌شود."
              parts={[
                { label: 'صدور تا برگشت', color: SERIES_COLORS[0] },
                { label: 'برگشت تا بایگانی', color: SERIES_COLORS[2] },
              ]}
              items={stage.map((st) => ({
                key: st.line,
                label: lineName(st.line),
                values: [st.toReturn, st.toArchive],
                note: st.qaReview !== null ? `بررسی QA: ${fa(st.qaReview, 1)} روز` : undefined,
              }))}
            />
          </ChartCard>
        </div>

        {/* Full-width two-panel Master-Detail card: top products beside selected product's batches */}
        <ChartCard
          title="پرتولیدترین محصولات"
          empty={top.length ? undefined : 'در این دوره بچی صادر نشده است.'}
          emptyHint="با صدور بچ‌رکورد در دورهٔ انتخاب‌شده، فهرست پرتولیدترین محصولات اینجا نمایش داده می‌شود."
          emptyIcon={BarChart3}
          subtitle="بیشترین بچ صادرشده در این دوره، با تعداد بچ‌های دارای انحراف"
          hint="روی هر محصول بزنید تا بچ‌های آن در پنل کنار نمایش داده شود"
          table={T.top}
          maxRows={5}
          expanded={showAllProducts}
          onToggleExpanded={() => setShowAllProducts((v) => !v)}
          selectedRow={selectedTopIndex >= 0 ? selectedTopIndex : null}
          mainColClassName={drill?.chart === 'top' ? 'lg:col-span-6' : 'lg:col-span-6 print:col-span-12'}
          sideColClassName={drill?.chart === 'top' ? 'lg:col-span-6' : 'lg:col-span-6 print:hidden'}
          sidePanel={
            <AnimatePresence mode="wait" initial={false}>
              {drill?.chart === 'top' ? (
                <ViewPanel panelKey={`top-${drill.productId ?? drill.title}`}>
                  <DrillList
                    compactHeader
                    hideProduct
                    title={drill.title}
                    batches={drill.batches}
                    onOpen={mayOpen('LINE_WORKSPACE') ? onOpenBatch : undefined}
                    onClose={() => setDrill(null)}
                  />
                </ViewPanel>
              ) : (
                <ViewPanel panelKey="top-empty" className="print:hidden">
                  <EmptyState
                    compact
                    icon={ListTree}
                    title="محصولی انتخاب نشده است"
                    hint="روی یکی از محصولات سمت راست بزنید تا بچ‌رکوردهای صادرشدهٔ آن در این بخش نمایش داده شود."
                    className="min-h-44"
                  />
                </ViewPanel>
              )}
            </AnimatePresence>
          }
        >
          <BarList
            items={top.map((t) => ({ key: t.productId, label: t.name, value: t.batches, note: `${fa(t.deviations)} انحراف` }))}
            selectedKey={selectedTopProductId}
            maxItems={5}
            expanded={showAllProducts}
            onToggleExpanded={() => setShowAllProducts((v) => !v)}
            onSelect={drillProduct}
          />
        </ChartCard>

        {/* Full-width retention card: donut chart beside upcoming 90-day deadlines */}
        <ChartCard
          title="نگهداری و امحا"
          empty={Object.values(retention.counts).some((n) => n > 0) ? undefined : 'بچ‌رکورد بایگانی‌شده‌ای نیست.'}
          emptyHint="بچ‌رکوردها پس از اتمام بررسی تضمین کیفیت و ثبت بایگانی اینجا شمارش می‌شوند."
          emptyIcon={Layers}
          subtitle="بچ‌رکوردهای بایگانی‌شده بر اساس وضعیت امروز؛ سررسید امحا یک سال پس از انقضا است"
          table={T.retention}
          footer={<MoreLink href={monitorHref('DESTRUCTION_DUE')}>پایش نگهداری و امحا</MoreLink>}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
            <DonutChart
              summaryTitle="نگهداری بچ‌رکوردهای بایگانی‌شده"
              centerLabel="بایگانی‌شده"
              emptyText="بچ‌رکورد بایگانی‌شده‌ای نیست."
              emptyHint="پس از بایگانی بچ‌رکوردها، وضعیت نگهداری آن‌ها اینجا نمایش داده می‌شود."
              segments={RETENTION.map((r) => ({ key: r.key, label: r.label, value: retention.counts[r.key], color: r.color, icon: r.icon }))}
              onSelect={mayOpen('STATISTICS_DASHBOARD') ? (key) => go(monitorHref(key === 'DUE' ? 'DESTRUCTION_DUE' : (key as MonitorStage))) : undefined}
            />
            <div className="min-w-0 md:border-s md:border-slate-100 md:ps-5">
              <h4 className="text-xs font-bold text-slate-700 mb-2">سررسیدهای ۹۰ روز آینده</h4>
              {retention.upcoming.length ? (
                <div className="space-y-2">
                  <ul className="divide-y divide-slate-100 text-xs">
                    {retention.upcoming.map((u, idx) => {
                      const hiddenOnScreen = retention.upcoming.length > 5 && !showAllUpcoming && idx >= 5;
                      return (
                        <li key={u.batch.id} className={`${hiddenOnScreen ? 'hidden print:flex' : 'flex'} items-center justify-between gap-2 py-2 first:pt-0`}>
                          <span className="font-mono-num font-normal shrink-0" dir="ltr">
                            {u.batch.batchNo}
                          </span>
                          <span className="truncate text-slate-600">{u.batch.nameFa}</span>
                          <span className="font-mono-num text-slate-700 shrink-0">{fa(u.daysLeft)} روز</span>
                        </li>
                      );
                    })}
                  </ul>
                  {retention.upcoming.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllUpcoming((v) => !v)}
                      aria-expanded={showAllUpcoming}
                      className="no-print touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline cursor-pointer px-1 py-1"
                    >
                      {showAllUpcoming ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
                      {showAllUpcoming ? 'نمایش کمتر' : `نمایش بیشتر (${toPersianDigits(retention.upcoming.length - 5)} مورد دیگر)`}
                    </button>
                  )}
                </div>
              ) : (
                <EmptyState compact icon={CheckCircle2} title="سررسیدی در ۹۰ روز آینده نیست" hint="در سه‌ماههٔ پیش رو هیچ بچ‌رکوردی به موعد امحا نمی‌رسد." />
              )}
            </div>
          </div>
        </ChartCard>
      </Section>

      <Section
        title="کیفیت"
        badge={
          complaint.overdueNow + change.overdueNow > 0
            ? { text: `${fa(complaint.overdueNow + change.overdueNow)} دیرکرد باز`, tone: 'warning' }
            : { text: `${fa(complaint.total)} شکایت، ${fa(change.total)} درخواست`, tone: 'neutral' }
        }
        collapsible
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          <ChartCard
            className="flex flex-col h-full"
            title="شکایات مشتری"
            subtitle={`بر اساس تاریخ دریافت${line === 'ALL' ? '' : '، فقط شکایات بچ‌های همین خط'}`}
            table={{ headers: ['ماه', 'دریافت‌شده'], rows: months.map((m, i) => [m.label, complaint.received[i]]) }}
            footer={<MoreLink href={listHref('COMPLAINTS')}>فهرست شکایات</MoreLink>}
          >
            <div className="grid grid-cols-3 gap-3 border-y border-slate-100 py-2.5 divide-x divide-x-reverse divide-slate-100">
              <Figure label="دریافت در دوره" value={fa(complaint.total)} note={prevEmpty ? undefined : `دورهٔ قبل: ${fa(complaintsBefore)}${formatDelta(complaint.total, complaintsBefore, 0)}`} />
              <div className="ps-3">
                <Figure label="وارد (تأیید کمیته)" value={fa(complaint.valid)} />
              </div>
              <div className="ps-3">
                <Figure label="بسته‌شده" value={pct(complaint.closedShare)} />
              </div>
            </div>
            {withoutBatchInPeriod > 0 && (
              <p className="text-xs text-slate-600">{fa(withoutBatchInPeriod)} شکایت بدون بچ در این دوره، خارج از فیلتر خط و محصول (در عددهای بالا نیامده)</p>
            )}
            {complaint.closedShare !== null && (
              <div className="space-y-1" role="img" aria-label={`${fa(complaint.closed)} از ${fa(complaint.total)} شکایت دوره بسته شده است`}>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex" dir="rtl">
                  <div className="h-full rounded-full" style={{ width: `${complaint.closedShare}%`, background: SERIES_COLORS[0] }} />
                </div>
                <div className="text-xs text-slate-600">
                  {complaint.closed === complaint.total ? 'همهٔ شکایت‌های این دوره بسته شده‌اند' : `${fa(complaint.closed)} شکایت این دوره بسته شده است`}
                </div>
              </div>
            )}
            <ColumnChart
              categories={labels}
              height={SECONDARY_HEIGHT}
              emptyText="در این دوره شکایتی دریافت نشده است."
              emptyHint="شکایت‌های ثبت‌شده در بازهٔ انتخابی بر اساس تاریخ دریافت اینجا نمایش داده می‌شوند."
              series={[{ key: 'c', label: 'شکایت', color: SERIES_COLORS[0], values: complaint.received }]}
            />
            {complaint.areas.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <h4 className="text-xs font-bold text-slate-700 mb-1.5">زمینه‌های شکایت</h4>
                <BarList items={complaint.areas.map((a) => ({ key: a.id, label: a.titleFa, value: a.count }))} />
              </div>
            )}
          </ChartCard>

          <ChartCard
            className="flex flex-col h-full"
            title="درخواست‌های ایجاد / تغییر بچ‌رکورد"
            subtitle={`بر اساس تاریخ ثبت درخواست${line === 'ALL' ? '' : '، درخواست‌های محصولات همین خط'}`}
            table={{ headers: ['ماه', 'ثبت‌شده'], rows: months.map((m, i) => [m.label, change.registered[i]]) }}
            footer={<MoreLink href={listHref('CHANGE_REQUESTS')}>فهرست درخواست‌ها</MoreLink>}
          >
            <div className="grid grid-cols-3 gap-3 border-y border-slate-100 py-2.5 divide-x divide-x-reverse divide-slate-100">
              <Figure label="ثبت در دوره" value={fa(change.total)} />
              <div className="ps-3">
                <Figure label={`باز بیش از ${fa(qualityAlertDays.changeRequest)} روز`} value={fa(change.overdueNow)} tone={change.overdueNow ? 'warning' : undefined} />
              </div>
              <div className="ps-3">
                <Figure label="میانگین روز تا اجرا" value={fa(change.avgDaysToComplete, 1)} />
              </div>
            </div>
            <DonutChart
              summaryTitle="وضعیت درخواست‌های دوره"
              centerLabel="درخواست دوره"
              centerValue={null}
              size={hasTrend(change.registered) ? 148 : 176}
              emptyText="در این دوره درخواستی ثبت نشده است."
              emptyHint="درخواست‌های ایجاد یا تغییر ثبت‌شده در این دوره اینجا دسته‌بندی می‌شوند."
              onSelect={mayOpen('CHANGE_REQUESTS') ? (groupId) => setDrill({ chart: 'requests', groupId }) : undefined}
              segments={CHANGE_STATUS_GROUPS.map((g, i) => ({ key: g.id, label: g.titleFa, value: change.byStatus[i], color: i < 3 ? STATUS_BLUES[i] : MUTED }))}
            />
            {requestGroup && mayOpen('CHANGE_REQUESTS') && (
              <div className="no-print rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">درخواست‌های دوره، {requestGroup.titleFa}</h4>
                  <button
                    type="button"
                    className="grid place-items-center w-8 h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-brand-600 cursor-pointer"
                    aria-label="بستن فهرست"
                    onClick={() => setDrill(null)}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <ul className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                  {requestsRegisteredIn(requests, range).filter((r) => requestGroup.statuses.includes(r.status)).map((r) => (
                    <li key={r.id}>
                      <a className="flex items-center gap-2 py-2 text-sm text-brand-800 hover:underline" href={routeHash({ view: 'CHANGE_REQUESTS', requestNo: r.requestNo })}>
                        <span className="font-mono-num" dir="ltr">{r.requestNo}</span>{r.documentName}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {hasTrend(change.registered) ? (
              <ColumnChart categories={labels} height={SECONDARY_HEIGHT} series={[{ key: 'r', label: 'درخواست', color: SERIES_COLORS[0], values: change.registered }]} />
            ) : (
              change.total > 0 && <p className="text-xs text-slate-600">درخواست‌های این دوره همه در یک ماه ثبت شده‌اند؛ ماه آن در جدول آمده است.</p>
            )}
            {change.byType.length > 0 && (
              <p className="text-xs text-slate-600">
                {change.byType.map((t, i) => (
                  <span key={t.id}>
                    {i > 0 && '، '}
                    {t.titleFa} <span className="font-mono-num font-bold text-slate-900">{fa(t.count)}</span>
                  </span>
                ))}
              </p>
            )}
          </ChartCard>
        </div>
      </Section>

      {canAudit && (
        <Section
          title="سامانه"
          badge={
            audit.error
              ? { text: 'خطا در دریافت', tone: 'warning' }
              : !audit.data
                ? { text: 'در حال بررسی', tone: 'neutral' }
                : audit.data.chain.ok
                  ? { text: 'زنجیرهٔ ممیزی سالم', tone: 'ok' }
                  : { text: 'زنجیرهٔ ممیزی شکسته!', tone: 'danger' }
          }
          collapsible
        >
        <div className="grid grid-cols-1 gap-4">

          <ChartCard
            title="سلامت سابقهٔ ممیزی"
            subtitle={`یکپارچگی زنجیرهٔ هش همهٔ رویدادها، و رویدادهای ثبت‌شده در دوره${allLines ? `، ${allLines}` : ''}`}
            table={{ headers: ['ماه', 'رویداد'], rows: months.map((m, i) => [m.label, auditMonths[i]]) }}
            footer={<MoreLink href={auditHref}>سابقهٔ ممیزی</MoreLink>}
          >
            {audit.error ? (
              <ErrorNotice onRetry={loadAudit}>خلاصهٔ سابقهٔ ممیزی دریافت نشد. ({audit.error})</ErrorNotice>
            ) : !audit.data ? (
              <div className="skeleton h-64 rounded-lg" aria-label="در حال دریافت" />
            ) : (
              <>
                {audit.data.chain.ok ? (
                  <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-sm font-semibold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    زنجیرهٔ ممیزی سالم است: {fa(audit.data.chain.checked)} رویداد بررسی شد
                    <span className="font-normal text-emerald-800">
                      (بررسی کامل ساعت {new Date(audit.data.chain.checkedAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })})
                    </span>
                  </p>
                ) : (
                  <p className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50/60 px-3 py-2 text-sm font-semibold text-red-900">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" aria-hidden="true" />
                    زنجیرهٔ ممیزی در رویداد شمارهٔ {fa(Number(audit.data.chain.brokenAtId))} شکسته است؛ موضوع را فوراً بررسی کنید
                  </p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 border-y border-slate-100 py-3 sm:divide-x sm:divide-x-reverse sm:divide-slate-100">
                  <div className="sm:pe-4">
                    <Figure label="رویداد در دوره" value={fa(audit.data.total)} />
                  </div>
                  <div className="sm:px-4">
                    <Figure label="کاربر فعال" value={fa(audit.data.users)} />
                  </div>
                  <div className="sm:px-4">
                    <Figure label="امضای الکترونیکی" value={fa(audit.data.signatures)} />
                  </div>
                  <div className="sm:ps-4">
                    <Figure label="ورود ناموفق" value={fa(audit.data.failedLogins)} tone={audit.data.failedLogins ? 'warning' : undefined} />
                  </div>
                </div>
                {audit.data.lastAt && (
                  <p className="text-xs text-slate-600">
                    آخرین رویداد: {dayFa(Math.floor(Date.parse(audit.data.lastAt) / 86_400_000))} ساعت{' '}
                    {new Date(audit.data.lastAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </>
            )}
          </ChartCard>
        </div>
      </Section>
      )}
    </div>
  );
}
