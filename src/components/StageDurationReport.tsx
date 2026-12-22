import type { ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { useMemo } from 'react';
import { durationStages, outcomeLabels, stageDurationReport } from '../domain/stageDuration';
import { routeHash } from '../domain/route';
import { usePaged } from '../hooks/usePaged';
import type { BprProduct } from '../types/bpr';
import { Pager } from './ui/Pager';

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
  const filter = Object.hasOwn(outcomeLabels, params.outcome) ? params.outcome as keyof typeof outcomeLabels : 'measured';
  const report = selected === null ? undefined : reports[selected];
  const rows = useMemo(() => report?.rows.filter(row => row.outcome === filter)
    .sort((a, b) => (b.days ?? 0) - (a.days ?? 0) || a.batch.batchNo.localeCompare(b.batch.batchNo)) ?? [], [report, filter]);
  const paged = usePaged(rows, 15, JSON.stringify([scope, selected, filter]));
  return <section className="card p-4 space-y-3" aria-label="گزارش مدت مراحل بچ">
    <h2 className="font-bold">مدت مراحل بچ</h2>
    <p className="text-sm text-slate-600">{scope} · همهٔ تاریخ‌ها. میانه بر اساس روزهای تقویمی بچ‌هایی است که تاریخ شروع و پایان معتبر دارند.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {durationStages.map((stage, index) => {
        const { median, counts } = reports[index];
        return <button key={stage.start} type="button" aria-expanded={selected === index}
          className="rounded-lg border p-3 text-start hover:bg-slate-50" onClick={() => {
            onParams({ duration: selected === index ? null : stage.start, outcome: null });
          }}>
          <span className="block font-semibold">{stage.title}</span>
          <span className="block my-1">{median === null ? 'دادهٔ کافی برای میانه وجود ندارد' : 'میانه ' + number.format(median) + ' روز'}</span>
          <span className="text-sm text-slate-600">{number.format(counts.measured)} بچ در محاسبه · مشاهدهٔ جزئیات</span>
        </button>;
      })}
    </div>
    {report && selected !== null && <div className="space-y-2">
      <h3 className="font-semibold">جزئیات {durationStages[selected].title}</h3>
      <div className="flex flex-wrap gap-2">{(Object.keys(outcomeLabels) as (keyof typeof outcomeLabels)[]).map(key =>
        <button key={key} type="button" aria-pressed={filter === key} className={filter === key ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-ghost'}
          onClick={() => onParams({ outcome: key === 'measured' ? null : key })}>{outcomeLabels[key]} ({number.format(report.counts[key])})</button>)}</div>
      {rows.length === 0 ? <p className="text-sm text-slate-600">در این گروه بچی وجود ندارد.</p> :
        <ul className="divide-y">{paged.items.map(({ batch, start, end, days }) =>
          <li key={batch.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div><a href={routeHash({ view: 'LINE_WORKSPACE', batchNo: batch.batchNo })} className="touch-hit font-bold text-brand-800 underline"
              onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onOpenBatch(batch.id); } }}><bdi>{batch.batchNo}</bdi></a> · {batch.nameFa}</div>
            <span>شروع {start || 'ثبت نشده'} · پایان {end || 'ثبت نشده'}{days !== null && ' · ' + number.format(days) + ' روز'}</span>
          </li>)}</ul>}
      <Pager {...paged} shown={paged.items.length} onPage={paged.setPage} />
    </div>}
  </section>;
}
