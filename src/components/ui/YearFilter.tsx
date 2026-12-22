import React from 'react';
import { toPersianDigits } from '../../utils/pagination';

/** Shamsi year of a report: all years first, then each year, newest first */
export function YearFilter({ years, value, onChange }: { years: Array<number | string>; value: string; onChange: (year: string) => void }) {
  const list = ['ALL', ...[...new Set(years.map(String))].sort((a, b) => Number(b) - Number(a))];
  return (
    <div className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg" role="group" aria-label="سال شمسی">
      {list.map((y) => (
        <button
          key={y}
          type="button"
          aria-pressed={value === y}
          onClick={() => onChange(y)}
          className={`h-8 px-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
            value === y ? 'bg-white text-brand-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {y === 'ALL' ? 'همهٔ سال‌ها' : toPersianDigits(y)}
        </button>
      ))}
    </div>
  );
}
