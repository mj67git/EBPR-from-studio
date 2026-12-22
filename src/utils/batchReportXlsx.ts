/**
 * The batch list's Excel file: a summary sheet (the page's metrics and one row per production
 * line), then one sheet per production line with its batches of the selected year.
 */
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { awaitsPrint, type FirstPrints } from '../domain/issuance';
import { MONITOR_STAGE_FA } from '../domain/monitoring';
import { BatchStats, OVERDUE_IN_PRODUCTION_DAYS, shamsiDayNumber } from '../domain/reportStats';
import type { BprProduct, ProductionUnitInfo } from '../types/bpr';
import type { XlsxCell, XlsxWorkbook } from './xlsx';
import { YIELD_STATUS_FA } from '../domain/yield';

const isArchived = (b: BprProduct) => b.status === 'ARCHIVED' || !!b.archiveDateFa;
const isReturned = (b: BprProduct) => isArchived(b) || b.status === 'COMPLETED_RETURNED' || !!b.returnDateFa;

/** Days from issue to return, or to today while the batch is in production (from its first print, once known); none before it is printed */
function daysInProduction(b: BprProduct, todayDay: number, prints: FirstPrints | null): number | null {
  if (awaitsPrint(b, prints)) return null;
  const printed = !isReturned(b) ? prints?.get(b.id) : undefined;
  if (printed) return Math.max(0, todayDay - Math.floor(Date.parse(printed) / 86_400_000));
  const issued = shamsiDayNumber(b.issueDateFa);
  if (issued === null) return null;
  const end = isReturned(b) ? shamsiDayNumber(b.returnDateFa) : todayDay;
  return end === null ? null : Math.max(0, end - issued);
}

function statusCell(b: BprProduct, days: number | null, overdueDays: number, prints: FirstPrints | null): XlsxCell {
  if (b.destruction) return { v: 'امحاشده', s: 'muted' };
  if (isArchived(b)) return { v: 'بایگانی‌شده', s: 'muted' };
  if (isReturned(b)) return { v: 'برگشت‌داده‌شده', s: 'ok' };
  if (awaitsPrint(b, prints)) return { v: MONITOR_STAGE_FA.AWAITING_PRINT, s: 'text' };
  return days !== null && days > overdueDays ? { v: 'جاری در تولید (تأخیر)', s: 'warn' } : { v: 'جاری در تولید', s: 'text' };
}

/** Average of the recorded values, to one decimal; null when none */
const average = (values: Array<number | null | undefined>) => {
  const ok = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return ok.length ? Math.round((ok.reduce((n, v) => n + v, 0) / ok.length) * 10) / 10 : null;
};

const unitOfSize = (b: BprProduct) => /^[\d.,٫۰-۹\s]*(.*)$/.exec(b.batchSize ?? '')?.[1].trim() ?? '';

export function batchReportWorkbook(input: {
  batches: BprProduct[];
  stats: BatchStats;
  /** Shamsi year, or 'ALL' */
  year: string;
  todayDay: number;
  /** Shamsi date of the report */
  todayFa: string;
  /** Alert limit set by the administrator (days in production) */
  overdueDays?: number;
  /** First print of each batch, to tell an issued batch from one in production; null while not known */
  prints?: FirstPrints | null;
  /** Customer complaints, counted against the batch they name */
  complaints?: ReadonlyArray<{ batchId?: string }>;
  /** The production lines of the user's divisions: the rows of the summary */
  units?: ProductionUnitInfo[];
}): XlsxWorkbook {
  const { batches, stats, year, todayDay, todayFa, overdueDays = OVERDUE_IN_PRODUCTION_DAYS, prints = null, complaints = [], units = PRODUCTION_UNITS } = input;
  const yearText = year === 'ALL' ? 'همه سال‌ها' : `سال ${year}`;
  // The basis: the batches issued in the year, followed to today (the dashboard counts the events of a period)
  const deviationNote = `${stats.deviationPercent}% از برگشتی‌ها${
    stats.deviationsInProduction > 0 ? `، ${stats.deviationsInProduction} روی بچ‌های در تولید (پس از برگشت شمرده می‌شود)` : ''
  }`;
  const subtitle = `بچ‌های صادرشده در ${yearText}، با وضعیت تا امروز، ${batches.length} بچ، تهیه‌شده در ${todayFa}`;
  const complaintsOf = new Map<string, number>();
  for (const c of complaints) if (c.batchId) complaintsOf.set(c.batchId, (complaintsOf.get(c.batchId) ?? 0) + 1);
  const byIssue = (a: BprProduct, b: BprProduct) =>
    (shamsiDayNumber(a.issueDateFa) ?? 0) - (shamsiDayNumber(b.issueDateFa) ?? 0) || a.batchNo.localeCompare(b.batchNo);
  const round = (n: number | null) => (n === null ? null : Math.round(n));

  const lines = units.map((u) => {
    const of = batches.filter((b) => b.unitId === u.id);
    return [
      u.nameFa,
      u.code,
      new Set(of.map((b) => b.productId)).size,
      of.length,
      of.filter(isReturned).length,
      of.filter(isArchived).length,
      of.filter((b) => b.hasDeviation).length,
      of.filter((b) => b.isReprocessed || b.isReprocessBatch).length,
      average(of.map((b) => b.yieldPercent)),
    ];
  });
  /** One sheet per line that issued batches */
  const lineSheets = PRODUCTION_UNITS.filter((u) => batches.some((b) => b.unitId === u.id)).map((u) => ({
    name: u.nameFa,
    title: `بچ‌های خط ${u.nameFa} (${u.code}) — TEMAD BPR`,
    subtitle,
    tables: [
      {
        columns: [
          { header: 'ردیف', width: 6, style: 'number' as const },
          { header: 'نام محصول', width: 28 },
          { header: 'نام انگلیسی', width: 28 },
          { header: 'حروف اختصاری', width: 11 },
          { header: 'شماره بچ', width: 15 },
          { header: 'سایز بچ', width: 10, style: 'number' as const },
          { header: 'واحد', width: 7 },
          { header: 'نسخهٔ MBR', width: 10 },
          { header: 'تاریخ صدور', width: 12 },
          { header: 'تاریخ برگشت از تولید', width: 14 },
          { header: 'تاریخ بایگانی', width: 12 },
          { header: 'انحراف', width: 8 },
          { header: 'شمارهٔ فرم انحراف', width: 16 },
          { header: 'راندمان (%)', width: 11, style: 'number' as const },
          { header: 'وضعیت راندمان', width: 18 },
          { header: 'وضعیت فعلی', width: 20 },
          { header: 'شکایات مرتبط', width: 11, style: 'number' as const },
        ],
        rows: batches
          .filter((b) => b.unitId === u.id)
          .sort(byIssue)
          .map((b, i): XlsxCell[] => [
            i + 1,
            b.nameFa,
            b.nameEn ?? '',
            /^[A-Za-z]+/.exec(b.batchNo.trim())?.[0].toUpperCase() ?? '',
            b.batchNo,
            Number.isFinite(b.batchSizeNumeric) && b.batchSizeNumeric > 0 ? b.batchSizeNumeric : null,
            unitOfSize(b),
            b.mbrVersion ? `v${b.mbrVersion}` : '',
            b.issueDateFa,
            b.returnDateFa,
            b.archiveDateFa,
            // A ticked box for a deviation, an empty one without
            b.hasDeviation ? { v: '☑', s: 'warn' } : '☐',
            b.hasDeviation ? b.deviationFormNo : '',
            b.yieldPercent ?? null,
            b.yieldStatus ? { v: YIELD_STATUS_FA[b.yieldStatus], s: b.yieldStatus === 'IN_RANGE' ? 'ok' : 'warn' } : '',
            statusCell(b, daysInProduction(b, todayDay, prints), overdueDays, prints),
            complaintsOf.get(b.id) ?? 0,
          ]),
      },
    ],
  }));

  return {
    title: `گزارش چرخه عمر بچ‌رکوردها — ${yearText}`,
    sheets: [
      {
        name: 'خلاصه',
        title: 'گزارش چرخه عمر بچ‌رکوردها — TEMAD BPR',
        subtitle,
        tables: [
          {
            heading: 'شاخص‌ها',
            columns: [
              { header: 'شاخص', width: 30, style: 'label' },
              { header: 'مقدار', width: 14, style: 'number' },
              { header: 'توضیح', width: 30 },
            ],
            rows: [
              ['بچ‌های صادرشده', stats.total, `${stats.products} محصول`],
              [MONITOR_STAGE_FA.AWAITING_PRINT, stats.awaitingPrint, 'نسخهٔ کنترل‌شده چاپ نشده'],
              ['در تولید', stats.inProduction, stats.overdue > 0 ? { v: `${stats.overdue} بچ بیش از ${overdueDays} روز`, s: 'warn' } : 'بدون تأخیر'],
              [
                'برگشت از تولید',
                stats.returned,
                stats.returnedUndated > 0
                  ? { v: `${stats.returnedPercent}% از بچ‌ها، ${stats.returnedUndated} بچ بدون تاریخ برگشت شمرده نشده`, s: 'warn' }
                  : `${stats.returnedPercent}% از بچ‌ها`,
              ],
              ['میانگین زمان برگشت (روز)', round(stats.avgDaysToReturn), 'از صدور تا برگشت'],
              ['بایگانی‌شده', stats.archived, `${stats.archivedPercent}% از بچ‌ها`],
              ['میانگین زمان بایگانی (روز)', round(stats.avgDaysToArchive), 'از برگشت تا بایگانی'],
              [
                'انحراف',
                stats.deviations,
                stats.deviations + stats.deviationsInProduction > 0 ? { v: deviationNote, s: 'warn' } : deviationNote,
              ],
              ['منتظر بررسی QA', stats.qaReviewPending, stats.qaReviewPending > 0 ? { v: 'انحراف / راندمان خارج از محدوده', s: 'warn' } : ''],
              ['میانگین زمان بررسی QA (روز)', stats.avgQaReviewDays, stats.qaRejected > 0 ? { v: `${stats.qaRejected} بچ رد شده`, s: 'warn' } : 'از تحویل تا تصمیم'],
              ['ری‌پروسس', stats.reprocessed, 'بچ مادر یا ری‌پروسس‌شده'],
              ['بچ مخلوطی', stats.blended, ''],
              [
                'میانگین راندمان (%)',
                stats.avgYieldPercent,
                stats.yieldOutOfRange > 0 ? { v: `${stats.yieldOutOfRange} بچ خارج از محدوده`, s: 'warn' } : `${stats.yieldRecorded} بچ ثبت‌شده`,
              ],
            ],
          },
          {
            heading: 'خطوط تولید',
            columns: [
              { header: 'خط تولید', width: 30, style: 'label' },
              { header: 'کد خط', width: 14 },
              { header: 'محصولات', width: 10, style: 'number' },
              { header: 'بچ‌ها', width: 12, style: 'number' },
              { header: 'برگشت‌داده‌شده', width: 14, style: 'number' },
              { header: 'بایگانی‌شده', width: 13, style: 'number' },
              { header: 'انحراف', width: 11, style: 'number' },
              { header: 'ری‌پروسس', width: 11, style: 'number' },
              { header: 'میانگین راندمان (%)', width: 14, style: 'number' },
            ],
            rows: lines,
          },
        ],
      },
      ...lineSheets,
    ],
  };
}
