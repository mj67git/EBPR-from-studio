import React, { useId } from 'react';
import { motion } from 'framer-motion';

/** Segmented tabs used at the top of a screen (reports) and inside dialogs */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  items: Array<{ id: T; label: string; icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>; count?: number }>;
  /** Accessible name of the tab list */
  label: string;
}) {
  const pill = useId();
  return (
    <div className="bg-slate-100 border border-slate-200 inline-flex flex-wrap items-center gap-1 p-1 rounded-xl" role="tablist" aria-label={label}>
      {items.map(({ id, label: text, icon: Icon, count }) => {
        const active = id === value;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(id)}
            className={`relative inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
              active ? 'text-brand-800' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {active && (
              <motion.span
                layoutId={pill}
                className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-slate-900/5"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                aria-hidden="true"
              />
            )}
            {Icon && <Icon className="relative w-4 h-4" aria-hidden="true" />}
            <span className="relative">{text}</span>
            {count !== undefined && count > 0 && (
              <span className="relative min-w-5 h-5 px-1 inline-flex items-center justify-center rounded-full bg-brand-800 text-white text-xs font-bold">
                {count.toLocaleString('fa-IR')}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
