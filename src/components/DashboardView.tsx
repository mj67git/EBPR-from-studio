import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FileText,
  Gauge,
  Layers,
  LayoutDashboard,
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
        <span className={`grid place-items-center w-7 h-7 rounded-lg shrink-0 ${t.circle}`} aria-hidden="true">
          <Icon className="w-4 h-4" />
        </span>
        <h3 className="text-xs sm:text-sm font-semibold text-slate-800">{label}</h3>
      </div>
      <p className="text-2xl sm:text-3xl font-bold font-mono-num leading-none text-brand-900">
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

const ROW_COUNT = { blue: 'bg-brand-50 text-brand-800', amber: 'bg-amber-50 text-amber-800', red: 'bg-red-50 text-red-700' } as const;

/** One line of «اقدامات مورد نیاز»: what waits, how many, and its list */
function ActionRow({ label, count, tone, href }: { label: string; count: string; tone: keyof typeof ROW_COUNT; href?: Href }) {
  const body = (
    <>
      <span className="flex-1 min-w-0 text-sm text-slate-800">{label}</span>
      <span className={`min-w-8 h-6 px-2 rounded-full text-xs font-bold font-mono-num inline-flex items-center justify-center ${ROW_COUNT[tone]}`}>{count}</span>
    </>
  );
  const box = 'flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2';
  return (
    <li>
      {href ? (
        <a href={href} className={`${box} hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600`}>
          {body}
        </a>
      ) : (
        <span className={box}>{body}</span>
      )}
    </li>
  );
}

/** A figure of the period in «شاخص‌های کلیدی» */
function IndicatorTile({ icon: Icon, label, value, note, href }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; note?: string; href?: Href }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xl font-bold font-mono-num leading-tight text-brand-900">{value}</span>
        <Icon className="w-5 h-5 shrink-0 text-brand-600" aria-hidden="true" />
      </div>
      <div className="ui-caption font-semibold text-slate-700">{label}</div>
      {note && <div className="text-xs text-slate-600">{note}</div>}
    </>
  );
  const box = 'block h-full rounded-lg border border-slate-200 bg-slate-50/60 p-3';
  return href ? (
    <a href={href} className={`${box} card-lift hover:border-slate-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-brand-600`}>
      {body}
    </a>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** A labelled figure inside a card */
const Figure = ({ label, value, tone, note }: { label: string; value: React.ReactNode; tone?: 'warning' | 'danger'; note?: string }) => (
  <div className="min-w-0">
    <div className="ui-caption text-slate-600">{label}</div>
    <div className={`text-xl font-bold font-mono-num leading-tight ${tone === 'warning' ? 'text-amber-800' : tone === 'danger' ? 'text-red-800' : 'text-slate-900'}`}>{value}</div>
    {note && <div className="text-xs text-slate-600">{note}</div>}
  </div>
);

/** Batches behind a clicked mark (a month, a product) */
function DrillList({ title, batches, onOpen, onClose }: { title: string; batches: BprProduct[]; onOpen?: (id: string) => void; onClose: () => void }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-bold text-slate-700">
        <span>
          {title} — {toPersianDigits(batches.length)} بچ
        </span>
        <button
          type="button"
          onClick={onClose}
          className="grid place-items-center w-8 h-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11 rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-brand-600 cursor-pointer"
          aria-label="بستن فهرست"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div className="max-h-56 overflow-y-auto">
        <table className="table-ui text-xs">
          <thead className="sticky top-0 z-10">
            <tr>
              <th scope="col" className="text-start">شماره بچ</th>
              <th scope="col" className="text-start">محصول</th>
              <th scope="col" className="text-start">خط تولید</th>
              <th scope="col" className="text-start">تاریخ صدور</th>
              {onOpen && (
                <th scope="col" className="text-end">
                  <span className="sr-only">عملیات</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="bg-white">
            {batches.map((b) => (
              <tr key={b.id}>
                <td className="font-mono-num" dir="ltr">
                  {b.batchNo}
                </td>
                <td>{b.nameFa}</td>
                <td className="text-slate-600">{lineName(b.unitId)}</td>
                <td className="font-mono-num text-slate-600">{b.issueDateFa}</td>
                {onOpen && (
                  <td className="text-end">
                    <button type="button" onClick={() => onOpen(b.id)} className="btn btn-sm btn-ghost">
                      باز کردن
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Accessible mobile export menu with outside-click and Escape key dismissal */
function ExportMenu({ busy, onExcel, onPrint }: { busy: boolean; onExcel: () => void; onPrint: () => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [open]);
  return (
    <div ref={wrapRef} className="relative sm:hidden no-print">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="menu"
        className="btn btn-secondary min-h-11"
      >
        <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
        خروجی
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute end-0 top-full z-20 mt-1.5 min-w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onExcel();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-3 min-h-11 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            خروجی اکسل
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onPrint();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-3 min-h-11 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
            چاپ / PDF
          </button>
        </div>
      )}
    </div>
  );
}

type Drill =
  | { chart: 'issued' | 'top'; title: string; batches: BprProduct[] }
  | { chart: 'requests'; groupId: string }
  | null;

const MoreLink = ({ href, children }: { href: Href; children: React.ReactNode }) =>
  href ? (
    <a href={href} className="no-print touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 hover:underline">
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
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold text-slate-900">
          {collapsible ? (
            <button type="button" className="inline-flex items-center gap-1.5 min-h-11 cursor-pointer" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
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
      <div id={bodyId} className={`space-y-3 ${collapsible && !open ? 'hidden print:block' : ''}`}>
        {children}
      </div>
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
  const drillProduct = (id: string) => setDrill({ chart: 'top', title: top.find((t) => t.productId === id)?.name ?? '', batches: inPeriod.filter((b) => b.productId === id) });
  const drillFor = (chart: 'issued' | 'top') =>
    drill?.chart === chart ? <DrillList title={drill.title} batches={drill.batches} onOpen={mayOpen('LINE_WORKSPACE') ? onOpenBatch : undefined} onClose={() => setDrill(null)} /> : null;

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
    <div className="page dashboard management-report space-y-3 sm:space-y-5 print:space-y-8">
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

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,6fr)] gap-4 items-stretch">
        {/* What is late (each item leads to its list), then the busiest parts of the user's inbox */}
        <section aria-labelledby="attention-title" className="card p-4 sm:p-5 flex flex-col gap-3">
          <h2 id="attention-title" tabIndex={-1} className="scroll-mt-20 flex items-center gap-2 text-base font-bold text-slate-900 outline-none">
            <Zap className={`w-5 h-5 ${attention.length ? 'text-amber-600' : 'text-slate-600'}`} aria-hidden="true" />
            اقدامات مورد نیاز
          </h2>
          {attention.length ? (
            <ul className="space-y-1.5">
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
            <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              موردی برای پیگیری نیست
            </p>
          ) : null}
          {!printsReady && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700" role="status">
              وضعیت پیگیری بچ‌های منتظر چاپ و در تولید هنوز مشخص نیست.
            </p>
          )}
          {inboxReady && inboxTop.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-100 pt-3">
              <h3 className="text-xs font-semibold text-slate-600">بیشترین کارهای کارتابل شما</h3>
              <ul className="space-y-1.5">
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
          className="min-w-0"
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
        <ol className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-3">
          {steps.map((s, i) => {
            const href = stepHref(s);
            const content = (
              <>
                <span className="absolute inset-x-0 top-0 h-1 rounded-t-lg" style={{ background: lifecycleColors[i] }} aria-hidden="true" />
                <span className="flex items-center justify-between gap-1.5 text-sm font-semibold text-slate-800">
                  {s.titleFa}
                  {href && <ArrowLeft className="w-3.5 h-3.5 text-brand-600 shrink-0 no-print" aria-hidden="true" />}
                </span>
                <span className="block mt-2 text-2xl font-bold font-mono-num text-slate-900 leading-none">{stageKnown(s.id) ? fa(s.now) : '—'}</span>
                <span className="block mt-1 text-xs text-slate-600 leading-5">{s.nowFa}</span>
                <span className="block mt-2 text-xs text-slate-600">
                  {s.inPeriodFa ? (
                    <>
                      {s.inPeriodFa}: <span className="font-mono-num font-bold text-slate-900">{fa(s.inPeriod)}</span>
                    </>
                  ) : (
                    'خروج در مرحلهٔ برگشت ثبت می‌شود'
                  )}
                </span>
                {stageKnown(s.id) && s.alert > 0 && (
                  <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {fa(s.alert)} {s.alertFa}
                  </span>
                )}
              </>
            );
            const box = 'relative block h-full rounded-lg border border-slate-200 bg-slate-50/50 p-3 pt-4';
            return (
              <li key={s.id}>
                {href ? (
                  <a href={href} className={`${box} hover:border-slate-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-brand-600`}>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* The outcome of the period: quality of the records returned and how long they took, and the open registers */}
        <section aria-labelledby="indicators-title" className="card p-4 flex flex-col gap-3 h-full">
          <div>
            <h2 id="indicators-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
              <BarChart3 className="w-5 h-5 text-brand-600" aria-hidden="true" />
              شاخص‌های کلیدی
            </h2>
            <p className="text-xs text-slate-600">
              {range.label}، {scopeLine}، مقایسه با {prev.label}
              {prev.partial ? ' (همین تعداد روز)' : ''}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <IndicatorTile icon={AlertTriangle} label="نرخ انحراف (از برگشتی‌ها)" value={pct(kpi.deviationRate)} note={before(kpiPrevAll.deviationRate, pct, kpi.deviationRate, 1, '٪')} />
            {/* With no yield recorded the figure stays quiet and says why */}
            <IndicatorTile
              icon={Gauge}
              label="میانگین راندمان"
              value={kpi.avgYield === null ? '—' : pct(kpi.avgYield)}
              note={kpi.avgYield === null ? 'راندمانی در این دوره ثبت نشده' : before(kpiPrevAll.avgYield, pct, kpi.avgYield, 1, '٪')}
            />
            <IndicatorTile icon={Undo2} label="بچ‌رکورد برگشتی" value={fa(kpi.returned)} note={before(kpiPrevAll.returned, (n) => fa(n), kpi.returned, 0)} />
            <IndicatorTile icon={Timer} label="میانگین روز تا برگشت" value={fa(kpi.avgDaysToReturn, 1)} note={before(kpiPrevAll.avgDaysToReturn, (n) => fa(n, 1), kpi.avgDaysToReturn, 1)} />
            <IndicatorTile icon={MessageSquareWarning} label="شکایت باز" value={fa(complaint.openNow)} note="وضعیت فعلی شکایات" href={listHref('COMPLAINTS')} />
            <IndicatorTile icon={ClipboardList} label="درخواست تغییر باز" value={fa(change.openNow)} note="وضعیت فعلی درخواست‌ها" href={listHref('CHANGE_REQUESTS')} />
          </div>
          {(kpi.returnedUndated > 0 || kpi.deviationsInProduction > 0) && (
            <p className="flex items-start gap-1 text-xs font-semibold text-amber-800 mt-auto">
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

        {/* The latest batches issued, with where each is today */}
        <section aria-labelledby="recent-title" className="card p-4 flex flex-col gap-3 h-full min-w-0">
          <h2 id="recent-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
            <FileText className="w-5 h-5 text-brand-600" aria-hidden="true" />
            بچ‌های اخیر
          </h2>
          {recent.length ? (
            <><ul className="divide-y divide-slate-100 print:hidden" aria-label="فهرست بچ‌های اخیر">
              {recent.map(({ batch: b, stage: st, overdue }) => (
                <li key={b.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <button type="button" className="touch-hit font-mono-num font-semibold text-sm text-brand-700 hover:underline cursor-pointer" dir="ltr" onClick={() => onOpenBatch(b.id)}>
                      {b.batchNo}
                    </button>
                    <span className={`chip max-w-full h-auto min-h-6 py-0.5 px-2 text-xs leading-5 text-center ${overdue || st === 'DESTRUCTION_DUE' || st === 'NO_EXPIRY' ? 'chip-warning' : st === 'RETAINED' || st === 'DESTROYED' ? 'chip-neutral' : 'chip-info'}`}>
                      {MONITOR_STAGE_FA[st]}
                    </span>
                  </div>
                  <p className="min-w-0 text-sm text-slate-800 truncate" title={b.nameFa}>{b.nameFa}</p>
                  <p className="flex flex-wrap justify-between gap-x-3 text-xs text-slate-600">
                    <span>{lineName(b.unitId)}</span>
                    <span className="font-mono-num">{b.issueDateFa}</span>
                  </p>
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
            <p className="text-sm text-slate-600">بچی صادر نشده است.</p>
          )}
          {mayOpen('BATCH_LIST') && (
            <a href={routeHash({ view: 'BATCH_LIST' })} className="touch-hit no-print mt-auto self-start inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-800">
              مشاهدهٔ بچ‌ها
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <ChartCard
            className="lg:col-span-7"
            title="صدور ماهانه"
            empty={inPeriod.length ? undefined : 'در این دوره بچی صادر نشده است.'}
            subtitle="تعداد بچ‌های صادرشده در هر ماه"
            hint="ستون ماه یا نام خط تولید را انتخاب کنید تا بچ‌های آن را ببینید"
            table={T.issued}
            footer={drillFor('issued')}
          >
            <ColumnChart
              categories={labels}
              emptyText="در این دوره بچی صادر نشده است."
              series={[{ key: 'issued', label: 'بچ صادرشده', color: SERIES_COLORS[0], values: issuedTotal }]}
              selected={drill?.chart === 'issued' ? months.findIndex((m) => drill.title.startsWith(m.label)) : null}
              onSelect={drillMonth}
            />
            {lineTotals.length > 1 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-700">به تفکیک خط تولید (جمع دوره)</h4>
                  <ChartToggle value={linesAs} onChange={setLinesAs} />
                </div>
                {linesAs === 'bars' ? (
                  <BarList items={lineTotals} onSelect={drillLine} />
                ) : (
                  <DonutChart
                    summaryTitle="صدور دوره به تفکیک خط تولید"
                    centerLabel="بچ صادرشده"
                    // Largest first in the validated colour order; small lines together as «سایر»
                    onSelect={drillLine}
                    segments={lineParts.map((p, i) => ({ ...p, color: p.key === 'OTHER' ? MUTED : SERIES_COLORS[i] }))}
                  />
                )}
              </div>
            )}
          </ChartCard>
          <ChartCard
            className="lg:col-span-5"
            title="انحراف و راندمان در هر ماه"
            empty={quality.returned.some((n) => n > 0) ? undefined : 'در این دوره بچ‌رکوردی برگشت نشده است.'}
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
        </div>

        <ChartCard
          title="روند راندمان نهایی"
          empty={yieldCandidates.length ? undefined : 'هنوز راندمانی ثبت نشده است؛ راندمان هنگام ثبت برگشت بچ‌رکورد وارد می‌شود.'}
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
          {yieldCandidates.length > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <span className="text-slate-600">محصول:</span>
              <select value={yieldId} onChange={(e) => onParams({ yp: e.target.value })} className="field h-9 pointer-coarse:min-h-11 w-64 text-sm">
                {yieldCandidates.map(([id, { name, n }]) => (
                  <option key={id} value={id}>
                    {name} ({fa(n)} بچ)
                  </option>
                ))}
              </select>
            </label>
          )}
          {trendPoints.length > 0 ? (
            <YieldChart points={trendPoints} min={trend.min} max={trend.max} dayLabel={dayFa} />
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">در این دوره راندمانی ثبت نشده است؛ راندمان هنگام ثبت برگشت بچ‌رکورد وارد می‌شود.</p>
          )}
        </ChartCard>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard
            title="چاپ نسخهٔ کنترل‌شده"
            empty={printsReady && kpi.originals + kpi.reprints === 0 ? 'در این دوره نسخهٔ کنترل‌شده‌ای چاپ نشده است.' : undefined}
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
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 px-3 py-2">
                  <Figure label="نسخهٔ اصلی در دوره" value={fa(kpi.originals)} />
                  <Figure label="چاپ مجدد در دوره" value={fa(kpi.reprints)} note={before(kpiPrevAll.reprints, (n) => fa(n), kpi.reprints, 0)} />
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
                  <p className="text-xs text-slate-600">
                    چاپ‌های این دوره همه در یک ماه بوده است؛ ماه آن در جدول آمده است.
                  </p>
                )}
              </>
            ) : issuanceState.error ? (
              <p className="py-10 text-center text-sm text-red-800 bg-red-50 rounded-lg">دادهٔ چاپ دریافت نشد.</p>
            ) : (
              <div className="skeleton h-52 rounded-lg" aria-label="در حال دریافت" />
            )}
          </ChartCard>
          <ChartCard
            title="میانگین مدت مراحل (روز)"
            empty={stage.length ? undefined : 'در این دوره بچی صادر نشده است.'}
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <ChartCard
            className="lg:col-span-7"
            title="پرتولیدترین محصولات"
            empty={top.length ? undefined : 'در این دوره بچی صادر نشده است.'}
            subtitle="بیشترین بچ صادرشده در این دوره، با تعداد بچ‌های دارای انحراف"
            hint="روی هر محصول بزنید تا بچ‌های آن بیاید"
            table={T.top}
            footer={drillFor('top')}
          >
            <BarList
              items={top.map((t) => ({ key: t.productId, label: t.name, value: t.batches, note: `${fa(t.deviations)} انحراف` }))}
              onSelect={drillProduct}
            />
          </ChartCard>
          <ChartCard
            className="lg:col-span-5"
            title="نگهداری و امحا"
            empty={Object.values(retention.counts).some((n) => n > 0) ? undefined : 'بچ‌رکورد بایگانی‌شده‌ای نیست.'}
            subtitle="بچ‌رکوردهای بایگانی‌شده بر اساس وضعیت امروز؛ سررسید امحا یک سال پس از انقضا است"
            table={T.retention}
            footer={<MoreLink href={monitorHref('DESTRUCTION_DUE')}>پایش نگهداری و امحا</MoreLink>}
          >
            <DonutChart
              summaryTitle="نگهداری بچ‌رکوردهای بایگانی‌شده"
              centerLabel="بایگانی‌شده"
              emptyText="بچ‌رکورد بایگانی‌شده‌ای نیست."
              segments={RETENTION.map((r) => ({ key: r.key, label: r.label, value: retention.counts[r.key], color: r.color, icon: r.icon }))}
              onSelect={mayOpen('STATISTICS_DASHBOARD') ? (key) => go(monitorHref(key === 'DUE' ? 'DESTRUCTION_DUE' : (key as MonitorStage))) : undefined}
            />
            <div>
              <h4 className="text-xs font-bold text-slate-700 mb-1.5">سررسیدهای ۹۰ روز آینده</h4>
              {retention.upcoming.length ? (
                <ul className="divide-y divide-slate-100 text-xs">
                  {retention.upcoming.slice(0, 5).map((u) => (
                    <li key={u.batch.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="font-mono-num font-normal" dir="ltr">
                        {u.batch.batchNo}
                      </span>
                      <span className="truncate text-slate-600">{u.batch.nameFa}</span>
                      <span className="font-mono-num text-slate-700 shrink-0">{fa(u.daysLeft)} روز</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-600">سررسیدی در ۹۰ روز آینده نیست.</p>
              )}
            </div>
          </ChartCard>
        </div>
      </Section>

      <Section
        title="کیفیت"
        badge={
          complaint.overdueNow + change.overdueNow > 0
            ? { text: `${fa(complaint.overdueNow + change.overdueNow)} دیرکرد باز`, tone: 'warning' }
            : { text: `${fa(complaint.total)} شکایت · ${fa(change.total)} درخواست`, tone: 'neutral' }
        }
        collapsible
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard
            title="شکایات مشتری"
            subtitle={`بر اساس تاریخ دریافت${line === 'ALL' ? '' : '، فقط شکایات بچ‌های همین خط'}`}
            table={{ headers: ['ماه', 'دریافت‌شده'], rows: months.map((m, i) => [m.label, complaint.received[i]]) }}
            footer={<MoreLink href={listHref('COMPLAINTS')}>فهرست شکایات</MoreLink>}
          >
            <div className="grid grid-cols-3 gap-3 rounded-lg bg-slate-50 px-3 py-2">
              <Figure label="دریافت در دوره" value={fa(complaint.total)} note={prevEmpty ? undefined : `دورهٔ قبل: ${fa(complaintsBefore)}${formatDelta(complaint.total, complaintsBefore, 0)}`} />
              <Figure label="وارد (تأیید کمیته)" value={fa(complaint.valid)} />
              <Figure label="بسته‌شده" value={pct(complaint.closedShare)} />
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
            <ColumnChart categories={labels} height={SECONDARY_HEIGHT} emptyText="در این دوره شکایتی دریافت نشده است." series={[{ key: 'c', label: 'شکایت', color: SERIES_COLORS[0], values: complaint.received }]} />
            {complaint.areas.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-slate-700 mb-1.5">زمینه‌های شکایت</h4>
                <BarList items={complaint.areas.map((a) => ({ key: a.id, label: a.titleFa, value: a.count }))} />
              </div>
            )}
          </ChartCard>


          <ChartCard
            title="درخواست‌های ایجاد / تغییر بچ‌رکورد"
            subtitle={`بر اساس تاریخ ثبت درخواست${line === 'ALL' ? '' : '، درخواست‌های محصولات همین خط'}`}
            table={{ headers: ['ماه', 'ثبت‌شده'], rows: months.map((m, i) => [m.label, change.registered[i]]) }}
            footer={<MoreLink href={listHref('CHANGE_REQUESTS')}>فهرست درخواست‌ها</MoreLink>}
          >
            <div className="grid grid-cols-3 gap-3 rounded-lg bg-slate-50 px-3 py-2">
              <Figure label="ثبت در دوره" value={fa(change.total)} />
              <Figure label={`باز بیش از ${fa(qualityAlertDays.changeRequest)} روز`} value={fa(change.overdueNow)} tone={change.overdueNow ? 'warning' : undefined} />
              <Figure label="میانگین روز تا اجرا" value={fa(change.avgDaysToComplete, 1)} />
            </div>
            <DonutChart
              summaryTitle="وضعیت درخواست‌های دوره"
              centerLabel="درخواست دوره"
              centerValue={null}
              size={hasTrend(change.registered) ? 148 : 176}
              emptyText="در این دوره درخواستی ثبت نشده است."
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
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-slate-50 px-3 py-2">
                  <Figure label="رویداد در دوره" value={fa(audit.data.total)} />
                  <Figure label="کاربر فعال" value={fa(audit.data.users)} />
                  <Figure label="امضای الکترونیکی" value={fa(audit.data.signatures)} />
                  <Figure label="ورود ناموفق" value={fa(audit.data.failedLogins)} tone={audit.data.failedLogins ? 'warning' : undefined} />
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
