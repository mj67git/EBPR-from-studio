import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Replace, Search, X } from 'lucide-react';
import { DraftMatch, findInDraft, replaceInDraft } from '../domain/draftSearch';
import type { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';

const SHOWN = 60;

/**
 * Find and replace across the whole draft. Each match is listed with its place; a click takes
 * the editor to its row. «Replace all» is one change, undone at once; a parameter reference such
 * as {v(R11)} is never touched.
 */
export function FindReplacePanel({
  product,
  onReplace,
  onGo,
  onClose,
}: {
  product: BprProduct;
  /** The draft after a replacement, as one change of its own */
  onReplace: (next: BprProduct, count: number) => void;
  onGo: (match: DraftMatch) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  useEffect(() => findRef.current?.focus(), []);
  const matches = useMemo(() => findInDraft(product, query), [product, query]);
  const current = matches.find((m) => m.id === chosen) ?? matches[0];
  const replace = (only?: string) => {
    const r = replaceInDraft(product, query, replacement, only);
    if (r.count) onReplace(r.product, r.count);
  };
  return (
    <section
      className="mb-3 rounded-lg border border-slate-300 bg-white p-3 shadow-sm text-xs"
      aria-label="جستجو و جایگزینی در پیش‌نویس"
      data-find-panel
      onKeyDown={(e) => {
        // Closes only the panel, not what it sits in
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-end">
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">جستجو</span>
          <span className="relative block">
            <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <input
              ref={findRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setChosen(null);
              }}
              placeholder="مثلاً تولوئن"
              className="field h-8 ps-8 pe-2 text-xs"
            />
          </span>
        </label>
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">جایگزینی با</span>
          <input
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            className="field h-8 px-2 text-xs"
          />
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={!current} onClick={() => current && replace(current.id)} className="btn btn-sm btn-secondary">
            <Replace className="w-3.5 h-3.5" aria-hidden="true" />
            جایگزینی این مورد
          </button>
          <button type="button" disabled={matches.length === 0} onClick={() => replace()} className="btn btn-sm btn-primary">
            جایگزینی همه{matches.length ? ` (${toPersianDigits(matches.length)})` : ''}
          </button>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-label="بستن جستجو" title="بستن (Esc)">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-slate-600">ارجاع‌های پارامتری مانند <span className="font-mono-num" dir="ltr">{'{v(R11)}'}</span> در جایگزینی تغییر نمی‌کنند.</p>
      {query.trim() && (
        <div className="mt-2">
          <p className="text-slate-600 mb-1" aria-live="polite">
            {matches.length ? `${toPersianDigits(matches.length)} مورد پیدا شد؛ با کلیک روی هر مورد به ردیف آن می‌روید.` : 'چیزی پیدا نشد.'}
          </p>
          {matches.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded border border-slate-200 divide-y divide-slate-100">
              {matches.slice(0, SHOWN).map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setChosen(m.id);
                      onGo(m);
                    }}
                    aria-current={current?.id === m.id ? 'true' : undefined}
                    className={`w-full flex gap-3 px-2 py-1.5 text-start hover:bg-slate-50 ${current?.id === m.id ? 'bg-brand-50' : ''}`}
                  >
                    <span className="w-32 shrink-0 text-slate-600">{m.where}</span>
                    <span className="min-w-0 truncate" dir="auto">
                      {m.start > 30 ? '…' : ''}
                      {m.text.slice(Math.max(0, m.start - 30), m.start)}
                      <mark className="rounded bg-amber-200 px-0.5">{m.text.slice(m.start, m.end)}</mark>
                      {m.text.slice(m.end, m.end + 40)}
                      {m.end + 40 < m.text.length ? '…' : ''}
                    </span>
                  </button>
                </li>
              ))}
              {matches.length > SHOWN && <li className="px-2 py-1.5 text-slate-600">و {toPersianDigits(matches.length - SHOWN)} مورد دیگر</li>}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
