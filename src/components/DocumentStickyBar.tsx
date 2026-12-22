import React, { useEffect, useState } from 'react';
import { ArrowUp, Loader2 } from 'lucide-react';
import { toPersianDigits } from '../utils/pagination';
import { scrollBehavior } from '../utils/motion';
import { useActivePage } from './PageNavigator';

export interface StickyAction {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  hint?: string;
  blockedReason?: string;
}

/**
 * A compact bar that takes over from the document toolbar once that has scrolled out of view
 * (a batch record is some 20 screens long): what is open, which page the reader is on with a
 * field to jump to another, the one next action, and a way back to the top. Screen only.
 */
export function DocumentStickyBar({
  watch,
  title,
  reference,
  pageCount,
  documentId,
  onJump,
  action,
}: {
  /** The full toolbar: the bar shows while this is above the viewport */
  watch: React.RefObject<HTMLElement | null>;
  title: string;
  /** The batch number or MBR code and version, left to right */
  reference: string;
  pageCount: number;
  documentId: string;
  onJump: (pageNumber: number) => void;
  action: StickyAction | null;
}) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = watch.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting && entry.boundingClientRect.bottom < 0), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [watch]);
  const page = useActivePage(pageCount, documentId);
  const [typed, setTyped] = useState('');
  const jump = () => {
    const n = Number(typed.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
    if (Number.isInteger(n) && n >= 1 && n <= pageCount) onJump(n);
    setTyped('');
  };
  if (!away) return null;
  return (
    <div className="no-print sticky top-16 z-20 flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm shadow-xs lg:px-6" role="region" aria-label="نوار سند">
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })}
        className="btn btn-sm btn-ghost btn-icon pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="بازگشت به بالای صفحه"
        title="بالای صفحه"
      >
        <ArrowUp className="w-4 h-4" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1 truncate">
        <span className="font-bold text-slate-900">{title}</span>
        <span className="mx-2 font-mono-num text-xs text-slate-600" dir="ltr">
          {reference}
        </span>
      </div>
      <form
        className="flex items-center gap-1.5 text-xs text-slate-600"
        onSubmit={(e) => {
          e.preventDefault();
          jump();
        }}
      >
        <label className="flex items-center gap-1.5">
          <span className="whitespace-nowrap">صفحهٔ</span>
          <input
            type="text"
            inputMode="numeric"
            value={typed}
            placeholder={toPersianDigits(page)}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => typed && jump()}
            className="field h-8 pointer-coarse:min-h-11 w-12 text-center font-mono-num"
            aria-label={`صفحهٔ فعلی ${toPersianDigits(page)} از ${toPersianDigits(pageCount)}؛ شمارهٔ صفحه را بنویسید تا به آن بروید`}
          />
        </label>
        <span className="whitespace-nowrap font-mono-num">از {toPersianDigits(pageCount)}</span>
      </form>
      {action && (
        <button type="button" onClick={action.onClick} disabled={action.disabled} title={action.blockedReason ?? action.hint} className="btn btn-sm btn-primary pointer-coarse:min-h-11">
          {action.busy ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <action.icon className="w-4 h-4" aria-hidden="true" />}
          <span className="max-sm:hidden">{action.label}</span>
        </button>
      )}
    </div>
  );
}
