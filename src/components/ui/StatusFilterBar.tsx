import React from 'react';

/**
 * The statuses of a list as one row of toggle buttons with their counts: choosing one filters the
 * list, choosing it again shows everything. Replaces a row of status tiles above a list.
 */
export function StatusFilterBar<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** Names the row for screen readers */
  label: string;
  options: Array<{ key: K; label: string; count: number; tone?: 'danger' }>;
  value: K | '';
  onChange: (key: K | '') => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2 lg:gap-y-1">
      {options.map((o) => {
        const pressed = value === o.key;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange(pressed ? '' : o.key)}
            className={`inline-flex items-center gap-2 h-9 pointer-coarse:h-11 rounded-full border px-3.5 text-sm font-semibold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-brand-600 ${
              pressed
                ? 'border-[var(--color-brand-600)] bg-[color-mix(in_srgb,var(--color-brand-600)_8%,white)] text-slate-900 ring-1 ring-[var(--color-brand-600)]'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            {o.label}
            <span className={`font-mono-num ${o.tone === 'danger' && o.count > 0 ? 'text-red-700' : 'text-slate-900'}`}>{o.count.toLocaleString('fa-IR')}</span>
          </button>
        );
      })}
    </div>
  );
}
