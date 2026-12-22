import React from 'react';

export type StatTone = 'warning' | 'danger' | 'ok';

const FRAME: Record<StatTone | 'none', string> = {
  none: 'border-slate-200 bg-white',
  warning: 'border-amber-300 bg-amber-50/60',
  danger: 'border-red-300 bg-red-50/60',
  ok: 'border-emerald-200 bg-emerald-50/60',
};
const NOTE: Record<StatTone | 'none', string> = {
  none: 'text-slate-600',
  warning: 'text-amber-800 font-semibold',
  danger: 'text-red-800 font-semibold',
  ok: 'text-emerald-800',
};

/**
 * One figure: label, value and a short note. Used for every metric tile of the app (reports,
 * monitoring). A tile with `onClick` (or `pressed`) is a filter button.
 */
export function StatTile({
  label,
  value,
  note,
  icon: Icon,
  tone,
  noteTone,
  onClick,
  pressed,
  className = '',
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: StatTone;
  /** Colours only the note, for a figure worth noticing that needs no action now (the frame is
      kept for tiles that do, so one tile stands out) */
  noteTone?: StatTone;
  onClick?: () => void;
  /** Selected state of a filter tile */
  pressed?: boolean;
  className?: string;
}) {
  const t = tone ?? 'none';
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 ui-caption text-slate-600">
        <span>{label}</span>
        {Icon && <Icon className={`w-4 h-4 shrink-0 ${tone === 'warning' ? 'text-amber-600' : tone === 'danger' ? 'text-red-600' : 'text-slate-600'}`} />}
      </div>
      <div className="text-2xl font-extrabold text-slate-900 mt-1 leading-tight font-mono-num">{value}</div>
      {note && <div className={`text-xs mt-1 leading-5 ${NOTE[noteTone ?? t]}`}>{note}</div>}
    </>
  );
  const frame = `relative rounded-xl border px-3.5 py-3 text-right shadow-[0_1px_2px_rgb(15_23_42/0.04)] ${
    pressed
      ? 'border-[var(--color-brand-600)] bg-[color-mix(in_srgb,var(--color-brand-600)_7%,white)] ring-1 ring-[var(--color-brand-600)] shadow-[0_6px_20px_-8px_color-mix(in_srgb,var(--color-brand-600)_45%,transparent)]'
      : FRAME[t]
  } ${className}`;
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={pressed}
        className={`${frame} cursor-pointer transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-slate-300 hover:shadow-[0_8px_20px_-10px_rgb(15_23_42/0.25)] focus-visible:outline-2 focus-visible:outline-brand-600`}
      >
        {body}
      </button>
    );
  }
  return <div className={frame}>{body}</div>;
}
