import React, { memo, useEffect, useRef, useState } from 'react';
import { Minus, PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { isLandscapePage, type BprProduct, type RenderedBprPage, type TocDocumentEntry } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { BprPageRenderer } from './BprPageRenderer';

/** Width of a thumbnail in px; the A4 page (210mm ≈ 794px) is scaled down to it */
const THUMB_WIDTH = 112;
const A4_WIDTH_PX = 793.7;
const THUMB_SCALE = THUMB_WIDTH / A4_WIDTH_PX;
const THUMB_HEIGHT = Math.round(THUMB_WIDTH * (297 / 210));
/** Landscape pages keep the thumbnail width: the 297mm side is scaled to it */
const LANDSCAPE_SCALE = THUMB_WIDTH / (A4_WIDTH_PX * (297 / 210));
const LANDSCAPE_HEIGHT = Math.round(THUMB_WIDTH * (210 / 297));

export const ZOOM_LEVELS = [0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3] as const;

const noop = () => undefined;
const EXPANDED_KEY = 'bpr.pageThumbnails';

/** Short label of a page for the navigator */
export function pageLabel(p: RenderedBprPage): string {
  if (p.pageNumber === 1) return 'جلد';
  if (p.pageNumber === 2) return 'چک‌لیست مدارک';
  if (p.pageType === 'BOM_SHEET') return 'بچ‌شیت';
  if (p.pageType === 'MANUFACTURING_STEPS') return `مراحل تولید ${toPersianDigits(p.chunkIndex)}`;
  if (p.extraFormChunk) {
    const title = p.extraFormChunk.form.titleFa.trim() || 'فرم ضمیمه';
    const short = title.length > 28 ? `${title.slice(0, 27)}…` : title;
    return p.totalChunks && p.totalChunks > 1 ? `${short} ${toPersianDigits(p.chunkIndex)}` : short;
  }
  return p.tocCode ? `فرم ${toPersianDigits(p.tocCode)}` : '';
}

/** One scaled-down page; memoised so scrolling (active page changes) does not re-render pages */
export const Thumbnail = memo(function Thumbnail({
  product,
  page,
  tocEntries,
}: {
  product: BprProduct;
  page: RenderedBprPage;
  tocEntries: TocDocumentEntry[];
}) {
  const landscape = isLandscapePage(page.pageType);
  return (
    <div
      className="bpr-thumb relative overflow-hidden bg-white"
      style={{ width: THUMB_WIDTH, height: landscape ? LANDSCAPE_HEIGHT : THUMB_HEIGHT }}
      aria-hidden="true"
      inert
    >
      <div className="absolute top-0 left-0 origin-top-left pointer-events-none" style={{ transform: `scale(${landscape ? LANDSCAPE_SCALE : THUMB_SCALE})` }}>
        <BprPageRenderer
          product={product}
          page={page}
          tocEntries={tocEntries}
          digitalMode={false}
          onUpdateProduct={noop}
          domIdPrefix="bpr-thumb-"
        />
      </div>
    </div>
  );
});

/**
 * Compact page list for the document preview: shows where the reader is, jumps to a page on
 * click without rendering heavy miniature A4 DOM trees, and holds the zoom control. Screen only.
 */
export function PageNavigator({
  product,
  pages,
  tocEntries: _tocEntries,
  onJump,
  zoom,
  onZoom,
}: {
  product: BprProduct;
  pages: RenderedBprPage[];
  tocEntries: TocDocumentEntry[];
  onJump: (pageNumber: number) => void;
  zoom: number;
  onZoom: (zoom: number) => void;
}) {
  const activePage = useActivePage(pages.length, product.id);
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the active thumbnail in view while the document scrolls
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-thumb="${activePage}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activePage]);

  // The page may be fitted to the width (e.g. 59%): the buttons go to the next level from there
  const zoomOut = [...ZOOM_LEVELS].reverse().find((z) => z < zoom - 0.04);
  const zoomIn = ZOOM_LEVELS.find((z) => z > zoom + 0.04);
  // Thumbnails are opened on demand (and remembered), so the document gets the width by default
  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem(EXPANDED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleExpanded = () =>
    setExpanded((v) => {
      try {
        localStorage.setItem(EXPANDED_KEY, v ? '0' : '1');
      } catch {
        // Not remembered when storage is unavailable
      }
      return !v;
    });

  const zoomButtons = (
    <>
      <button
        type="button"
        onClick={() => zoomOut && onZoom(zoomOut)}
        disabled={!zoomOut}
        className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="کوچک‌نمایی"
      >
        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onZoom(1)}
        aria-label={`بزرگ‌نمایی ${Math.round(zoom * 100).toLocaleString('fa-IR')} درصد؛ بازنشانی به ۱۰۰ درصد`}
        className="inline-flex min-h-7 min-w-9 px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 items-center justify-center rounded text-xs font-semibold text-slate-600 font-mono-num cursor-pointer hover:bg-slate-100"
        title="بازنشانی به اندازهٔ واقعی"
      >
        {Math.round(zoom * 100).toLocaleString('fa-IR')}٪
      </button>
      <button
        type="button"
        onClick={() => zoomIn && onZoom(zoomIn)}
        disabled={!zoomIn}
        className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="بزرگ‌نمایی"
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </>
  );

  if (!expanded) {
    return (
      <nav
        className="no-print hidden md:flex flex-col items-center gap-2 w-12 shrink-0 border-e border-slate-200 bg-white sticky top-16 h-[calc(100vh-4rem)] py-2"
        aria-label="صفحات سند"
      >
        <button
          type="button"
          onClick={toggleExpanded}
          className="btn btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="نمایش فهرست صفحات"
          title="نمایش فهرست صفحات"
        >
          <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="text-xs font-semibold text-slate-600 font-mono-num text-center leading-5" title="صفحهٔ جاری">
          {toPersianDigits(activePage)}
          <br />
          از {toPersianDigits(pages.length)}
        </span>
        <div className="flex flex-col items-center gap-1 border-t border-slate-100 pt-2">{zoomButtons}</div>
      </nav>
    );
  }

  return (
    <nav
      className="no-print hidden md:flex flex-col w-48 shrink-0 border-e border-slate-200 bg-white sticky top-16 h-[calc(100vh-4rem)]"
      aria-label="صفحات سند"
    >
      <div className="flex items-center justify-between gap-1 px-2 py-2 border-b border-slate-100">
        <button
          type="button"
          onClick={toggleExpanded}
          className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="بستن فهرست صفحات"
          title="بستن فهرست صفحات"
        >
          <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-1">{zoomButtons}</div>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-1">
        {pages.map((p) => {
          const active = p.pageNumber === activePage;
          const label = pageLabel(p) || p.titleFa;
          return (
            <button
              key={p.pageNumber}
              type="button"
              data-thumb={p.pageNumber}
              onClick={() => onJump(p.pageNumber)}
              aria-current={active ? 'page' : undefined}
              aria-label={`صفحهٔ ${toPersianDigits(p.pageNumber)}: ${label}`}
              title={`صفحهٔ ${toPersianDigits(p.pageNumber)}: ${label}`}
              className={`group w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                active
                  ? 'bg-brand-50 text-brand-900 font-bold ring-1 ring-inset ring-brand-200'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span
                className={`w-6 h-6 rounded text-xs font-mono-num flex items-center justify-center shrink-0 ${
                  active
                    ? 'bg-brand-700 text-white font-bold'
                    : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200'
                }`}
              >
                {toPersianDigits(p.pageNumber)}
              </span>
              <span className="truncate flex-1 leading-5">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Page currently crossing the upper part of the viewport */
/** The page under the reader's eye (the one crossing the upper third of the window), 1-based */
export function useActivePage(pageCount: number, documentId: string): number {
  const [active, setActive] = useState(1);
  useEffect(() => {
    setActive(1);
    const els = Array.from({ length: pageCount }, (_, i) => document.getElementById(`bpr-page-${i + 1}`)).filter(
      (el): el is HTMLElement => !!el
    );
    if (els.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActive(Number((hit.target as HTMLElement).dataset.pageNumber) || 1);
      },
      { rootMargin: '-30% 0px -65% 0px' }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pageCount, documentId]);
  return active;
}
