import React from 'react';
import { ChevronDown, History } from 'lucide-react';
import type { TimelineEvent } from '../../domain/recordTimeline';
import { toPersianDigits } from '../../utils/pagination';

/**
 * A record's history as a vertical line of dated steps (`domain/recordTimeline`): a filled dot for
 * what happened, a hollow one for what is ahead, and a red ring with «دیرکرد» once that has passed
 * its date. Colour is never alone: planned and late steps also say so in words.
 */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="relative mr-1.5 border-r border-slate-200 space-y-3">
      {events.map((e, i) => (
        <li key={i} className="relative pr-4">
          <span
            aria-hidden="true"
            className={`absolute -right-[5px] top-1.5 w-2.5 h-2.5 rounded-full ${
              e.late ? 'bg-white ring-2 ring-red-600' : e.planned ? 'bg-white ring-1 ring-slate-400' : 'bg-brand-600'
            }`}
          />
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-mono-num text-xs text-slate-600">{e.dateFa}</span>
            <span className={`font-semibold ${e.planned ? 'text-slate-600' : 'text-slate-800'}`}>{e.label}</span>
            {e.planned && <span className={`chip ${e.late ? 'chip-danger' : 'chip-neutral'}`}>{e.late ? 'دیرکرد' : 'پیش رو'}</span>}
          </div>
          {(e.detail || e.by) && (
            <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
              {e.detail}
              {e.detail && e.by && ' — '}
              {e.by}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The history of a form's record, folded at its end: how many steps and how many are late */
export function RecordHistory({ events }: { events: TimelineEvent[] }) {
  if (events.length === 0) return null;
  const late = events.filter((e) => e.late).length;
  return (
    <details className="group rounded-lg border border-slate-200 bg-slate-50/60 p-3">
      <summary className="touch-hit cursor-pointer list-none flex flex-wrap items-center gap-2 font-semibold text-slate-700">
        <History className="w-4 h-4 text-slate-600" aria-hidden="true" />
        سوابق این رکورد
        <span className="text-xs font-normal text-slate-600">{toPersianDigits(events.length)} مرحله</span>
        {late > 0 && <span className="chip chip-danger">{toPersianDigits(late)} دیرکرد</span>}
        <ChevronDown className="w-4 h-4 mr-auto transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3">
        <Timeline events={events} />
      </div>
    </details>
  );
}
