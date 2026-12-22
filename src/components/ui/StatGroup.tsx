import React from 'react';
import { AlertTriangle } from 'lucide-react';

export interface StatItem {
  key: string;
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  /** A figure that needs attention: its note in the status colour, with an icon */
  tone?: 'warning' | 'danger' | 'ok';
  /** The list behind the figure (a link) */
  href?: string;
  /** Filters the page's list (a toggle button) */
  onClick?: () => void;
  pressed?: boolean;
}

const NOTE_TONE = { warning: 'text-amber-800 font-semibold', danger: 'text-red-800 font-semibold', ok: 'text-emerald-800' } as const;

/**
 * Related figures in one tile: a title for the topic, then its figures side by side, so a page shows
 * a few topics instead of a row of single numbers. With `lead`, the first figure is the topic's main
 * one, shown larger above the others. A figure may link to its list or filter the page.
 */
export function StatGroup({
  title,
  icon: Icon,
  items,
  lead = false,
  children,
  className = '',
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  items: StatItem[];
  lead?: boolean;
  /** Shown under the figures, e.g. a trend */
  children?: React.ReactNode;
  className?: string;
}) {
  const [first, ...rest] = items;
  const cell = (item: StatItem, big: boolean) => {
    const body = (
      <>
        <span className="block ui-caption text-slate-600">{item.label}</span>
        <span className={`block font-semibold font-mono-num leading-tight ${big ? 'text-2xl mt-0.5' : 'text-xl'} ${item.value === '۰' || item.value === 0 ? 'text-slate-500' : 'text-slate-900'}`}>{item.value}</span>
        {item.note && (
          <span className={`mt-0.5 flex items-start gap-1 text-xs leading-5 ${item.tone ? NOTE_TONE[item.tone] : 'text-slate-600'}`}>
            {(item.tone === 'warning' || item.tone === 'danger') && <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />}
            <span>{item.note}</span>
          </span>
        )}
      </>
    );
    const box = 'block min-w-0 rounded-lg p-2 -m-0.5 text-start';
    const interactive = 'cursor-pointer transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600';
    if (item.href) {
      return (
        <a key={item.key} href={item.href} className={`${box} ${interactive}`}>
          {body}
        </a>
      );
    }
    if (item.onClick) {
      return (
        <button
          key={item.key}
          type="button"
          onClick={item.onClick}
          aria-pressed={item.pressed}
          className={`${box} ${interactive} ${
            item.pressed ? 'bg-[color-mix(in_srgb,var(--color-brand-600)_8%,white)] ring-1 ring-[var(--color-brand-600)] hover:bg-[color-mix(in_srgb,var(--color-brand-600)_8%,white)]' : ''
          }`}
        >
          {body}
        </button>
      );
    }
    return (
      <div key={item.key} className={box}>
        {body}
      </div>
    );
  };
  const grid = 'grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-1';
  return (
    <section className={`rounded-xl border border-slate-200 bg-white px-3 py-3 shadow-[0_1px_2px_rgb(15_23_42/0.04)] ${className}`} aria-label={title}>
      <h2 className="flex items-center justify-between gap-2 px-1.5 text-xs font-bold text-slate-700">
        <span>{title}</span>
        {Icon && <Icon className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />}
      </h2>
      {lead && first ? (
        <div className="mt-1.5 space-y-1">
          {cell(first, true)}
          {rest.length > 0 && <div className={`${grid} border-t border-slate-100 pt-1.5`}>{rest.map((i) => cell(i, false))}</div>}
        </div>
      ) : (
        <div className={`mt-1.5 ${grid}`}>{items.map((i) => cell(i, false))}</div>
      )}
      {children && <div className="mt-2 px-1.5">{children}</div>}
    </section>
  );
}
