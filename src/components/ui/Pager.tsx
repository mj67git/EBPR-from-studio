import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toPersianDigits } from '../../utils/pagination';

/** Page numbers to offer: the first, the last and two around the current one, with gaps */
export function pageNumbers(page: number, pageCount: number): Array<number | 'gap'> {
  const wanted = new Set([1, pageCount, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pageCount));
  const sorted = [...wanted].sort((a, b) => a - b);
  return sorted.flatMap((n, i) => (i > 0 && n - sorted[i - 1] > 1 ? (['gap', n] as const) : [n]));
}

/** «نمایش ۲۶–۵۰ از ۳۱۲» with previous / next and page buttons; hidden for a single page */
export function Pager({
  page,
  pageCount,
  start,
  shown,
  total,
  onPage,
  className = '',
}: {
  page: number;
  pageCount: number;
  start: number;
  shown: number;
  total: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="صفحه‌بندی" className={`flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 ${className}`}>
      <span>
        نمایش {toPersianDigits(start + 1)}–{toPersianDigits(start + shown)} از {toPersianDigits(total)}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="صفحه قبل"
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
        {pageNumbers(page, pageCount).map((n, i) =>
          n === 'gap' ? (
            <span key={`gap-${i}`} className="px-1 text-slate-600">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              onClick={() => onPage(n)}
              aria-current={n === page ? 'page' : undefined}
              className={`h-7 min-w-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 px-2 rounded-lg text-xs font-semibold cursor-pointer ${
                n === page ? 'bg-brand-800 text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {toPersianDigits(n)}
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= pageCount}
          className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="صفحه بعد"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
