import React from 'react';
import { Inbox } from 'lucide-react';

/** What a list shows when it has nothing: what is missing and how it gets filled */
export function EmptyState({
  title,
  hint,
  icon: Icon = Inbox,
  action,
  compact = false,
}: {
  title: string;
  /** How the list gets filled */
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center gap-2 ${compact ? 'py-6' : 'py-12'} px-4`}>
      <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-slate-100 text-slate-600">
        <Icon className="w-5 h-5" />
      </span>
      <div className="text-sm font-bold text-slate-800">{title}</div>
      {hint && <p className="text-sm text-slate-600 max-w-md leading-relaxed">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** Placeholder rows while a list loads, shaped like the table they stand for */
export function SkeletonRows({ rows = 5, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="p-3 space-y-2.5" aria-busy="true" aria-label="در حال بارگذاری">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {Array.from({ length: columns }, (_, c) => (
            <div key={c} className="skeleton h-4" style={{ width: `${55 + ((r * 7 + c * 13) % 40)}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Placeholder metric tiles while figures load */
export function SkeletonTiles({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 space-y-2">
          <div className="skeleton h-3 w-20" />
          <div className="skeleton h-6 w-12" />
        </div>
      ))}
    </div>
  );
}
