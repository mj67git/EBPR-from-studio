import React, { useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ReportPeriod } from '../domain/reportSeries';
import { mergeParams, periodFromParams, periodParams, ReportParams, ReportParamsPatch } from '../domain/reportParams';
import { EASE_OUT_EXPO } from './ui/MotionPanel';
import { toPersianDigits } from '../utils/pagination';
import { getTodayJalaliParts, SHAMSI_MONTHS } from '../utils/shamsiDate';
import { ShamsiDatePicker } from './ShamsiDatePicker';

/**
 * The report period, chosen as a Shamsi year, quarter, month or a from–to range. Returns the
 * period and its controls, laid out for the filter row of a report page. Given the page's
 * address filters, the period is kept there (domain/reportParams.ts); otherwise in the page.
 */
export function usePeriodFilter(
  years: number[],
  link?: { params: ReportParams; onParams: (patch: ReportParamsPatch) => void },
  /** `rolling`: offer the last twelve months, and open on them (the dashboard) */
  options: { rolling?: boolean } = {}
): { period: ReportPeriod; controls: React.ReactNode } {
  const today = getTodayJalaliParts();
  const pillId = useId();
  const reduced = useReducedMotion();
  const [own, setOwn] = useState<ReportParams>({});
  const params = link?.params ?? own;
  const fallback: ReportPeriod['kind'] = options.rolling ? 'LAST12' : 'YEAR';
  const period = periodFromParams(params, today, fallback);
  const setPeriod = (next: ReportPeriod) =>
    link ? link.onParams(periodParams(next, fallback)) : setOwn((p) => mergeParams(p, periodParams(next, fallback)));
  const { kind } = period;
  const jy = 'jy' in period ? period.jy : today.jy;
  const quarter = period.kind === 'QUARTER' ? period.quarter : (Math.max(1, Math.ceil(today.jm / 3)) as 1 | 2 | 3 | 4);
  const jm = period.kind === 'MONTH' ? period.jm : today.jm;
  const setKind = (k: ReportPeriod['kind']) =>
    setPeriod(
      k === 'LAST12'
        ? { kind: k, jy: today.jy, jm: today.jm }
        : k === 'YEAR'
          ? { kind: k, jy }
          : k === 'QUARTER'
            ? { kind: k, jy, quarter }
            : k === 'MONTH'
              ? { kind: k, jy, jm }
              : periodFromParams({ p: 'range' }, today)
    );
  const setJy = (y: number) => setPeriod(period.kind === 'RANGE' || period.kind === 'LAST12' ? period : { ...period, jy: y });
  const setQuarter = (q: 1 | 2 | 3 | 4) => setPeriod({ kind: 'QUARTER', jy, quarter: q });
  const setJm = (m: number) => setPeriod({ kind: 'MONTH', jy, jm: m });
  const fromFa = period.kind === 'RANGE' ? period.fromFa : '';
  const toFa = period.kind === 'RANGE' ? period.toFa : '';
  const setFromFa = (v: string) => setPeriod({ kind: 'RANGE', fromFa: v || `${today.jy}/01/01`, toFa });
  const setToFa = (v: string) => setPeriod({ kind: 'RANGE', fromFa, toFa: v || `${today.jy}/${today.jm}/${today.jd}` });

  const controls = (
    <>
      <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg" role="radiogroup" aria-label="نوع بازه">
        {(
          [
            ...(options.rolling ? ([['LAST12', '۱۲ ماه اخیر']] as const) : []),
            ['YEAR', 'سال'],
            ['QUARTER', 'فصل'],
            ['MONTH', 'ماه'],
            ['RANGE', 'بازهٔ دلخواه'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`relative h-9 px-3 pointer-coarse:min-w-11 pointer-coarse:min-h-11 rounded-lg text-sm font-semibold cursor-pointer transition-colors duration-150 ${kind === k ? 'text-brand-800' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {kind === k && (
              <motion.span
                layoutId={pillId}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 rounded-lg bg-white shadow-xs"
                aria-hidden="true"
              />
            )}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {kind !== 'LAST12' && (
          <motion.div
            key={kind}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: reduced ? 0.12 : 0.18, ease: EASE_OUT_EXPO } }}
            exit={{ opacity: 0, transition: { duration: 0.1, ease: 'easeIn' } }}
            className="flex flex-wrap items-end gap-2"
          >
            {kind !== 'RANGE' && (
              <label className="space-y-1">
                <span className="label">سال</span>
                <select value={jy} onChange={(e) => setJy(Number(e.target.value))} className="field h-9 pointer-coarse:min-h-11 w-24 text-sm">
                  {[...new Set([today.jy, ...years])]
                    .sort((a, b) => b - a)
                    .map((y) => (
                      <option key={y} value={y}>
                        {toPersianDigits(y)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {kind === 'QUARTER' && (
              <label className="space-y-1">
                <span className="label">فصل</span>
                <select value={quarter} onChange={(e) => setQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)} className="field h-9 pointer-coarse:min-h-11 w-28 text-sm">
                  {['بهار', 'تابستان', 'پاییز', 'زمستان'].map((q, i) => (
                    <option key={q} value={i + 1}>
                      {q}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'MONTH' && (
              <label className="space-y-1">
                <span className="label">ماه</span>
                <select value={jm} onChange={(e) => setJm(Number(e.target.value))} className="field h-9 pointer-coarse:min-h-11 w-32 text-sm">
                  {SHAMSI_MONTHS.map((m) => (
                    <option key={m.number} value={m.number}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'RANGE' && (
              <>
                <label className="space-y-1">
                  <span className="label">از</span>
                  <ShamsiDatePicker value={fromFa} onChange={(v) => setFromFa(v)} compact />
                </label>
                <label className="space-y-1">
                  <span className="label">تا</span>
                  <ShamsiDatePicker value={toFa} onChange={(v) => setToFa(v)} compact />
                </label>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
  return { period, controls };
}
