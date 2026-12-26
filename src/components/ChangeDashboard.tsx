import React, { useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ClipboardList, FileSpreadsheet, FileClock, GitBranch, GitCompare } from 'lucide-react';
import { CHANGE_REQUEST_STATUS_FA, CHANGE_REQUEST_TYPES, ChangeRequest, ChangeRequestStatus } from '../domain/changeRequest';
import {
  changeYears,
  computeChangeStats,
  productChangeHistory,
  requestYear,
} from '../domain/changeStats';
import { MBR_STATUS_LABELS_FA } from '../domain/mbr';
import { MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { getTodayJalaliParts } from '../utils/shamsiDate';
import { StatGroup } from './ui/StatGroup';
import { BarList, ChartCard, ColumnChart, hasTrend, SERIES_COLORS } from './charts/Charts';
import { countByMonth } from '../domain/dashboard';
import { elapsedMonths, isoDay, periodRange } from '../domain/reportSeries';
import { routeHash } from '../domain/route';
import { downloadXlsx, XlsxCell } from '../utils/xlsx';
import { usePaged } from '../hooks/usePaged';
import { Pager } from './ui/Pager';
import { scrollBehavior } from '../utils/motion';
import { isoFa } from '../domain/auditLabels';
import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { PageHeader } from './ui/PageHeader';
import { YearFilter } from './ui/YearFilter';
import { useReportExport } from '../hooks/useReportExport';
import { ViewPanel } from './ui/MotionPanel';

const STATUS_CHIP: Record<ChangeRequestStatus, string> = {
  OPEN: 'chip-info',
  IN_PROGRESS: 'chip-warning',
  COMPLETED: 'chip-success',
  REJECTED: 'chip-danger',
  CANCELLED: 'chip-neutral',
};

const faDate = (iso?: string) => isoFa(iso);
const typeFa = (r: ChangeRequest) => CHANGE_REQUEST_TYPES.find((t) => t.id === r.requestType)?.titleFa.replace('درخواست ', '') ?? '';

/**
 * Batch record changes over a Shamsi year: change requests, how long they wait, the revisions
 * approved on them, and the full version history of any product.
 */
export function ChangeDashboard({
  params,
  onParams,
  requests,
  mbrs,
  onOpenRequests,
  onOpenMbr,
  overdueDays,
}: {
  /** Days an open request may wait before it is late (administrator's setting) */
  overdueDays: number;
  /** Filters kept in the address: the year and the product whose history is shown */
  params: ReportParams;
  onParams: (patch: ReportParamsPatch) => void;
  requests: ChangeRequest[];
  mbrs: MasterBatchRecord[];
  /** Goes to the change request register */
  onOpenRequests: () => void;
  onOpenMbr: (mbrId: string) => void;
}) {
  const years = useMemo(() => {
    const found = changeYears(requests, mbrs);
    const current = getTodayJalaliParts().jy;
    return found.includes(current) ? found : [current, ...found];
  }, [requests, mbrs]);
  const year: number | 'ALL' = params.year === 'ALL' ? 'ALL' : years.includes(Number(params.year)) ? Number(params.year) : years[0];
  const setYear = (y: string) => onParams({ year: y === String(years[0]) ? null : y });
  const stats = useMemo(() => computeChangeStats(requests, mbrs, year, Date.now(), overdueDays), [requests, mbrs, year, overdueDays]);
  // Requests registered in each month of the chosen year (up to this month)
  const trend = useMemo(() => {
    if (year === 'ALL') return null;
    const range = periodRange({ kind: 'YEAR', jy: year });
    const months = elapsedMonths(range.from, range.to, Math.floor(Date.now() / 86_400_000));
    return { labels: months.map((m) => m.label), values: countByMonth(requests, (r) => isoDay(r.registeredAtIso), months) };
  }, [requests, year]);

  const products = useMemo(() => {
    const latest = new Map<string, MasterBatchRecord>();
    for (const m of mbrs) if (!latest.has(m.productId) || latest.get(m.productId)!.version < m.version) latest.set(m.productId, m);
    return [...latest.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [mbrs]);
  const historyProductId = params.product ?? '';
  const setHistoryProductId = (id: string) => onParams({ product: id });
  const historyProduct = historyProductId || stats.topProducts[0]?.productId || products[0]?.productId || '';
  const history = useMemo(() => productChangeHistory(mbrs, requests, historyProduct), [mbrs, requests, historyProduct]);
  const pagedHistory = usePaged(history, 15, historyProduct);
  const productOf = (r: ChangeRequest) => products.find((p) => p.productId === (r.productId ?? r.createdProductId));

  const showHistory = (productId: string) => {
    setHistoryProductId(productId);
    document.getElementById('product-change-history')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  };

  // Excel file of the selected year's requests
  const exporter = useReportExport('CHANGES');
  const exportXlsx = () => {
    const rows = requests.filter((r) => year === 'ALL' || requestYear(r) === year);
    const statusCell = (r: ChangeRequest): XlsxCell => ({
      v: CHANGE_REQUEST_STATUS_FA[r.status],
      s: r.status === 'COMPLETED' ? 'ok' : r.status === 'REJECTED' || r.status === 'CANCELLED' ? 'muted' : r.status === 'IN_PROGRESS' ? 'warn' : 'text',
    });
    const yearText = year === 'ALL' ? 'همه سال‌ها' : `سال ${year}`;
    downloadXlsx(`TEMAD_BPR_Change_Requests_${year}.xlsx`, {
      title: `درخواست‌های ایجاد / تغییر بچ‌رکورد — ${yearText}`,
      sheets: [
        {
          name: 'درخواست‌ها',
          title: 'درخواست‌های ایجاد / تغییر بچ‌رکورد (TEM-QA-SOP-001/F.07.00) — TEMAD BPR',
          subtitle: `${yearText}، ${rows.length} درخواست، تهیه‌شده در ${new Date().toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' })}`,
          tables: [
            {
              columns: [
                { header: 'شماره', width: 15 },
                { header: 'تاریخ فرم', width: 12 },
                { header: 'نوع', width: 10 },
                { header: 'مدرک', width: 32, style: 'wrap' },
                { header: 'کد مدرک', width: 12 },
                { header: 'واحد', width: 12 },
                { header: 'دلیل', width: 44, style: 'wrap' },
                { header: 'وضعیت', width: 12 },
                { header: 'نسخه', width: 8, style: 'number' },
                { header: 'تاریخ ثبت', width: 12 },
                { header: 'تاریخ اجرا / بستن', width: 14 },
              ],
              rows: rows.map((r) => [
                r.requestNo,
                r.formDate,
                typeFa(r),
                r.documentName,
                r.documentCode,
                r.requestingUnit,
                r.reason,
                statusCell(r),
                r.mbrVersion ?? null,
                r.registeredAtIso ? faDate(r.registeredAtIso) : '',
                r.closedAtIso ? faDate(r.closedAtIso) : '',
              ]),
            },
          ],
        },
      ],
    });
  };

  const typeNote = CHANGE_REQUEST_TYPES.filter((t) => stats.byType[t.id] > 0)
    .map((t) => `${t.titleFa.replace('درخواست ', '')} ${toPersianDigits(stats.byType[t.id])}`)
    .join('، ');
  const openCount = stats.byStatus.OPEN + stats.byStatus.IN_PROGRESS;

  return (
    <div className="page">
      <PageHeader
        title="تغییرات بچ‌رکوردها"
        icon={GitCompare}
        description="درخواست‌های ایجاد / تغییر (فرم F.07.00) و نسخه‌هایی که به استناد آن‌ها تأیید شده‌اند"
        actions={
          <>
            <YearFilter years={years} value={String(year)} onChange={setYear} />
            <button
              type="button"
              onClick={() => exporter.run('XLSX', year === 'ALL' ? 'همهٔ سال‌ها' : `سال ${year}`, exportXlsx)}
              disabled={!!exporter.busy}
              className="btn btn-secondary" title="فایل اکسل (xlsx) فهرست درخواست‌های سال انتخاب‌شده">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              خروجی اکسل
            </button>
          </>
        }
      />
      {exporter.notice}

      <AnimatePresence mode="wait" initial={false}>
        <ViewPanel key={String(year)} panelKey={String(year)} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <StatGroup
              title="درخواست‌ها"
              icon={ClipboardList}
              items={[
                // What needs action first: the late ones; rejected and cancelled go to the note of the total
                {
                  key: 'overdue',
                  label: `دیرکرد (بیش از ${toPersianDigits(overdueDays)} روز)`,
                  value: toPersianDigits(stats.overdue),
                  note: stats.overdue > 0 ? 'درخواست باز دیرکرد' : 'همه در مهلت',
                  tone: stats.overdue > 0 ? 'warning' : 'ok',
                  href: stats.overdue > 0 ? routeHash({ view: 'CHANGE_REQUESTS', params: { status: 'OVERDUE' } }) : undefined,
                },
                { key: 'open', label: 'باز', value: toPersianDigits(openCount), note: `${toPersianDigits(stats.byStatus.IN_PROGRESS)} در حال اجرا` },
                {
                  key: 'total',
                  label: 'ثبت‌شده',
                  value: toPersianDigits(stats.total),
                  note: [typeNote || 'بدون درخواست', stats.byStatus.REJECTED + stats.byStatus.CANCELLED ? `${toPersianDigits(stats.byStatus.REJECTED)} رد، ${toPersianDigits(stats.byStatus.CANCELLED)} لغو` : '']
                    .filter(Boolean)
                    .join('؛ '),
                },
              ]}
            />
            <StatGroup
              title="اجرا و نسخه‌ها"
              icon={GitBranch}
              items={[
                { key: 'done', label: 'اجراشده', value: toPersianDigits(stats.byStatus.COMPLETED), note: 'نسخه تأیید شد یا درخواست بسته شد' },
                {
                  key: 'days',
                  label: 'میانگین زمان اجرا',
                  value: stats.avgDaysToComplete === null ? '—' : `${toPersianDigits(Math.round(stats.avgDaysToComplete))} روز`,
                  note: 'از ثبت درخواست تا تأیید نسخه',
                },
                { key: 'versions', label: 'نسخه‌های تأییدشده', value: toPersianDigits(stats.approvedChanges.length), note: 'بازنگری‌های لازم‌الاجرا شده' },
              ]}
            />
          </div>

          {trend && hasTrend(trend.values) && (
            <ChartCard
              title="ثبت درخواست در هر ماه"
              subtitle={`سال ${toPersianDigits(year)}، بر اساس تاریخ ثبت درخواست`}
              table={{ headers: ['ماه', 'ثبت‌شده'], rows: trend.labels.map((l, i) => [l, trend.values[i]]) }}
            >
              <ColumnChart categories={trend.labels} height={180} series={[{ key: 'r', label: 'درخواست', color: SERIES_COLORS[0], values: trend.values }]} />
            </ChartCard>
          )}

          <div className="grid gap-4 items-start lg:grid-cols-2">
            <section className="card p-4 space-y-3">
              <h3 className="section-title">درخواست‌ها به تفکیک واحد درخواست‌کننده</h3>
              {stats.byUnit.length === 0 && <p className="muted">درخواستی در این بازه ثبت نشده است.</p>}
              {/* One series, the same colour as every other ranked list */}
              <BarList items={stats.byUnit.map((u) => ({ key: u.unit, label: u.unit, value: u.count }))} />
            </section>

            <section className="card p-4 space-y-3">
              <h3 className="section-title">محصولات با بیشترین تغییر</h3>
              {stats.topProducts.length === 0 && <p className="muted">تغییری در این بازه ثبت نشده است.</p>}
              <ul className="divide-y divide-slate-100 text-xs">
                {stats.topProducts.map((p) => (
                  <li key={p.productId}>
                    <button type="button" onClick={() => showHistory(p.productId)} className="w-full flex items-center justify-between gap-2 py-2 px-2 rounded-lg text-start hover:bg-slate-50 transition-colors cursor-pointer">
                      <span>
                        <span className="font-medium">{p.nameFa}</span> <span className="text-slate-600 font-mono-num">{p.code}</span>
                      </span>
                      <span className="text-slate-600">
                        {toPersianDigits(p.revisions)} نسخه تأییدشده، {toPersianDigits(p.requests)} درخواست
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="section-title">درخواست‌های باز</h3>
              <button type="button" onClick={onOpenRequests} className="btn btn-sm btn-ghost text-brand-800">
                رفتن به درخواست‌های تغییر
              </button>
            </div>
            {stats.open.length === 0 ? (
              <p className="muted">درخواست بازی وجود ندارد.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-ui">
                  <thead>
                    <tr>
                      <th className="p-2 font-medium">شماره</th>
                      <th className="p-2 font-medium">نوع</th>
                      <th className="p-2 font-medium">مدرک / محصول</th>
                      <th className="p-2 font-medium">واحد</th>
                      <th className="p-2 font-medium">وضعیت</th>
                      <th className="p-2 font-medium">مدت باز بودن</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.open.map(({ request: r, ageDays }) => (
                      <tr key={r.id} className="border-t border-slate-100">
                        <td className="p-2 font-mono-num font-bold" dir="ltr">
                          {r.requestNo}
                        </td>
                        <td className="p-2">{typeFa(r)}</td>
                        <td className="p-2">
                          {r.documentName}
                          {productOf(r) && <div className="text-slate-600 font-mono-num">{productOf(r)!.code}</div>}
                        </td>
                        <td className="p-2">{r.requestingUnit}</td>
                        <td className="p-2">
                          <span className={`chip ${STATUS_CHIP[r.status]}`}>{CHANGE_REQUEST_STATUS_FA[r.status]}</span>
                        </td>
                        <td className={`p-2 font-semibold ${ageDays > overdueDays ? 'text-amber-700' : ''}`}>
                          {toPersianDigits(ageDays)} روز
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Nothing approved: one quiet line, as an empty chart */}
          <section className={stats.approvedChanges.length ? 'card p-4 space-y-3' : 'card px-4 py-2.5 flex flex-wrap items-baseline gap-x-3'}>
            <h3 className="section-title">تغییرات تأییدشده</h3>
            {stats.approvedChanges.length === 0 ? (
              <p className="text-xs text-slate-500">در این بازه نسخه جدیدی تأیید نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-ui">
                  <thead>
                    <tr>
                      <th className="p-2 font-medium">تاریخ تأیید</th>
                      <th className="p-2 font-medium">محصول</th>
                      <th className="p-2 font-medium">نسخه</th>
                      <th className="p-2 font-medium">درخواست</th>
                      <th className="p-2 font-medium">دلیل تغییر</th>
                      <th className="p-2 font-medium">تأییدکننده</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.approvedChanges.map(({ mbr, request }) => (
                      <tr
                        key={mbr.id}
                        onClick={() => showHistory(mbr.productId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            showHistory(mbr.productId);
                          }
                        }}
                        tabIndex={0}
                        aria-label={`سابقهٔ تغییرات ${mbr.nameFa}، نسخه ${toPersianDigits(mbr.version)}`}
                        className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="p-2">{faDate(mbr.approvedAtIso)}</td>
                        <td className="p-2">
                          <span className="font-semibold">{mbr.nameFa}</span> <span className="text-slate-600 font-mono-num">{mbr.code}</span>
                        </td>
                        <td className="p-2">نسخه {toPersianDigits(mbr.version)}</td>
                        <td className="p-2 font-mono-num" dir="ltr">
                          {request?.requestNo ?? mbr.changeRequestNo ?? '—'}
                        </td>
                        <td className="p-2 max-w-md">{request?.reason ?? mbr.changeReason}</td>
                        <td className="p-2">{mbr.approvedBy ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </ViewPanel>
      </AnimatePresence>

      <section id="product-change-history" className="card p-4 space-y-3 scroll-mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="section-title flex items-center gap-2">
            <FileClock className="w-4 h-4 text-brand-800" />
            سابقه تغییرات محصول
          </h3>
          <select
            value={historyProduct}
            onChange={(e) => setHistoryProductId(e.target.value)}
            className="field max-w-80"
            aria-label="محصول"
          >
            {products.map((p) => (
              <option key={p.productId} value={p.productId}>
                {p.code} — {p.nameFa}
              </option>
            ))}
          </select>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <ViewPanel key={`${historyProduct}-${pagedHistory.page}`} panelKey={`${historyProduct}-${pagedHistory.page}`}>
            <ol className="relative border-s border-slate-200 ms-2 space-y-4">
              {pagedHistory.items.map(({ mbr, request, createdAtIso }) => (
                <li key={mbr.id} className="ps-4 relative">
                  <span className="absolute -start-[6.5px] top-1.5 w-3 h-3 rounded-full bg-white border-2 border-brand-700" aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button type="button" onClick={() => onOpenMbr(mbr.id)} className="touch-hit font-bold text-brand-800 hover:underline cursor-pointer">
                      نسخه {toPersianDigits(mbr.version)}
                    </button>
                    <span className="chip chip-neutral">{MBR_STATUS_LABELS_FA[mbr.status]}</span>
                    {(request?.requestNo ?? mbr.changeRequestNo) && (
                      <span className="chip chip-info font-mono-num" dir="ltr">
                        {request?.requestNo ?? mbr.changeRequestNo}
                      </span>
                    )}
                    <span className="text-slate-600">
                      ایجاد {faDate(createdAtIso)}
                      {mbr.approvedAtIso && `، تأیید ${faDate(mbr.approvedAtIso)} توسط ${mbr.approvedBy ?? '—'}`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 mt-1 leading-6">
                    {request ? `${request.reason} (واحد ${request.requestingUnit}، فرم ${toPersianDigits(request.formDate)})` : mbr.changeReason || '—'}
                  </p>
                </li>
              ))}
            </ol>
          </ViewPanel>
        </AnimatePresence>
        <Pager
          page={pagedHistory.page}
          pageCount={pagedHistory.pageCount}
          start={pagedHistory.start}
          shown={pagedHistory.items.length}
          total={pagedHistory.total}
          onPage={pagedHistory.setPage}
        />
      </section>
    </div>
  );
}
