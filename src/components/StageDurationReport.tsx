import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { useMemo, useRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { durationStages, outcomeLabels, stageDurationReport } from '../domain/stageDuration';
import { routeHash } from '../domain/route';
import { usePaged } from '../hooks/usePaged';
import type { BprProduct } from '../types/bpr';
import { EmptyState } from './ui/EmptyState';
import { Pager } from './ui/Pager';
import { CollapsePanel, ViewPanel } from './ui/MotionPanel';

const number = new Intl.NumberFormat('fa-IR');

export function StageDurationReport({ batches, scope, params, onParams, onOpenBatch }: {
  batches: BprProduct[];
  scope: string;
  params: ReportParams;
  onParams: (patch: ReportParamsPatch) => void;
  onOpenBatch: (id: string) => void;
}) {
  const reports = useMemo(() => durationStages.map(stage => stageDurationReport(batches, stage)), [batches]);
  const index = durationStages.findIndex(stage => stage.start === params.duration);
  const selected = index < 0 ? null : index;
  const lastSelectedRef = useRef<number | null>(selected);
  if (selected !== null) lastSelectedRef.current = selected;
  const shownSelected = selected ?? lastSelectedRef.current;
  const filter = Object.hasOwn(outcomeLabels, params.outcome) ? params.outcome as keyof typeof outcomeLabels : 'measured';
  const report = shownSelected === null ? undefined : reports[shownSelected];
  const rows = useMemo(() => report?.rows.filter(row => row.outcome === filter)
    .sort((a, b) => (b.days ?? 0) - (a.days ?? 0) || a.batch.batchNo.localeCompare(b.batch.batchNo)) ?? [], [report, filter]);
  const paged = usePaged(rows, 15, JSON.stringify([scope, shownSelected, filter]));

  return (
    <section className="card p-4 space-y-4" aria-label="گزارش مدت مراحل بچ">
      <div className="space-y-1">
        <h2 className="section-title">مدت مراحل بچ</h2>
        <p className="text-sm text-slate-600">{scope}، همهٔ تاریخ‌ها. میانه بر اساس روزهای تقویمی بچ‌هایی است که تاریخ شروع و پایان معتبر دارند.</p>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {durationStages.map((stage, idx) => {
          const { median, counts } = reports[idx];
          const active = selected === idx;
          return (
            <button
              key={stage.start}
              type="button"
              aria-expanded={active}
              className={`rounded-lg border p-3.5 text-start transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                active
                  ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600'
                  : 'border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300'
              }`}
              onClick={() => {
                onParams({ duration: active ? null : stage.start, outcome: null });
              }}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{stage.title}</span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none ${active ? 'rotate-180 text-brand-700' : ''}`}
                  aria-hidden="true"
                />
              </span>
              {median === null ? (
                <span className="block my-1.5 text-sm text-slate-600">دادهٔ کافی برای میانه وجود ندارد</span>
              ) : (
                <span className="block my-1.5 text-base font-semibold text-slate-900">
                  میانه <span className="font-mono-num">{number.format(median)}</span> روز
                </span>
              )}
              <span className="text-xs text-slate-600">
                {number.format(counts.measured)} بچ در محاسبه — {active ? 'بستن جزئیات' : 'مشاهدهٔ جزئیات'}
              </span>
            </button>
          );
        })}
      </div>

      <CollapsePanel open={selected !== null}>
        {report && shownSelected !== null && (
          <div className="space-y-3 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <h3 className="font-semibold text-slate-900">جزئیات {durationStages[shownSelected].title}</h3>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="فیلتر وضعیت تاریخ‌ها">
                {(Object.keys(outcomeLabels) as (keyof typeof outcomeLabels)[]).map(key => {
                  const active = filter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      className={`chip cursor-pointer ${active ? 'chip-info font-semibold ring-1 ring-brand-300' : 'chip-neutral hover:bg-slate-200/70'}`}
                      onClick={() => onParams({ outcome: key === 'measured' ? null : key })}
                    >
                      {outcomeLabels[key]} ({number.format(report.counts[key])})
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {rows.length === 0 ? (
                <ViewPanel key={`${shownSelected}-${filter}-empty`} panelKey={`${shownSelected}-${filter}-empty`}>
                  <EmptyState
                    compact
                    title="در این گروه بچی وجود ندارد"
                    hint="برای بررسی سایر بچ‌ها، یکی از فیلترهای بالا را انتخاب کنید."
                  />
                </ViewPanel>
              ) : (
                <ViewPanel key={`${shownSelected}-${filter}-rows`} panelKey={`${shownSelected}-${filter}-rows`}>
                  <ul className="md:hidden divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                    {paged.items.map(({ batch, start, end, days }) => (
                      <li key={batch.id} className="p-3 space-y-1.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href={routeHash({ view: 'LINE_WORKSPACE', batchNo: batch.batchNo })}
                            className="touch-hit font-mono-num font-bold text-brand-800 hover:underline"
                            onClick={e => {
                              if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                e.preventDefault();
                                onOpenBatch(batch.id);
                              }
                            }}
                          >
                            <bdi dir="ltr">{batch.batchNo}</bdi>
                          </a>
                          {days !== null ? (
                            <span className="chip chip-neutral font-mono-num">{number.format(days)} روز</span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </div>
                        <div className="text-slate-800 font-medium">{batch.nameFa}</div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                          <span>شروع: {start ? <span className="font-mono-num" dir="ltr">{start}</span> : 'ثبت نشده'}</span>
                          <span>پایان: {end ? <span className="font-mono-num" dir="ltr">{end}</span> : 'ثبت نشده'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                    <table className="table-ui">
                      <thead>
                        <tr>
                          <th scope="col" className="p-2.5">شماره بچ</th>
                          <th scope="col" className="p-2.5">محصول</th>
                          <th scope="col" className="p-2.5">تاریخ شروع</th>
                          <th scope="col" className="p-2.5">تاریخ پایان</th>
                          <th scope="col" className="p-2.5">مدت (روز)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paged.items.map(({ batch, start, end, days }) => (
                          <tr key={batch.id}>
                            <td className="p-2.5">
                              <a
                                href={routeHash({ view: 'LINE_WORKSPACE', batchNo: batch.batchNo })}
                                className="touch-hit font-mono-num font-bold text-brand-800 hover:underline"
                                onClick={e => {
                                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                    e.preventDefault();
                                    onOpenBatch(batch.id);
                                  }
                                }}
                              >
                                <bdi dir="ltr">{batch.batchNo}</bdi>
                              </a>
                            </td>
                            <td className="p-2.5 font-medium text-slate-800">{batch.nameFa}</td>
                            <td className="p-2.5 text-slate-700">
                              {start ? <span className="font-mono-num" dir="ltr">{start}</span> : <span className="text-slate-500">ثبت نشده</span>}
                            </td>
                            <td className="p-2.5 text-slate-700">
                              {end ? <span className="font-mono-num" dir="ltr">{end}</span> : <span className="text-slate-500">ثبت نشده</span>}
                            </td>
                            <td className="p-2.5 font-mono-num text-slate-800">
                              {days !== null ? number.format(days) : <span className="text-slate-500">—</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </ViewPanel>
              )}
            </AnimatePresence>
            <Pager {...paged} shown={paged.items.length} onPage={paged.setPage} />
          </div>
        )}
      </CollapsePanel>
    </section>
  );
}
