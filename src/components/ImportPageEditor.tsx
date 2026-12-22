import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, FileText, Loader2, Minus, PencilLine, Plus } from 'lucide-react';
import type { BprProduct, FixedPageKey, RenderedBprPage } from '../types/bpr';
import type { ReviewItem } from '../import/importReview';
import { persianDigitsOutsideQuotes } from '../utils/quotedDigits';
import { editorTargetOf, editorTargetOfRef, EditorTarget } from '../domain/importDraft';
import { fixedKeyToPageType } from '../domain/fixedPages';

/** What the editor shows; `focusInput` moves the cursor into the row (not when paging through the strip) */
type EditorFocus = EditorTarget & { seq: number; focusInput?: boolean };
import { useFittedPagination } from '../hooks/useFittedPagination';
import { toPersianDigits } from '../utils/pagination';
import { scrollBehavior } from '../utils/motion';
import { BprEditorDrawer } from './BprEditorDrawer';
import { BprPageRenderer } from './BprPageRenderer';
import { useFocusInside } from './ui/Dialog';
import { SplitResizer, useEditorSplitRatio } from './ui/SplitResizer';
import { pageLabel, ZOOM_LEVELS } from './PageNavigator';
import { ScaledPages } from './ScaledPages';
import type { ExtraFormSource } from './ExtraFormsEditor';

const PAGE_PREFIX = 'import-page-';
const noop = () => undefined;

/**
 * Editing an imported Word document before it is saved: a strip of every page from the first to
 * the last, the pages at full size, and the editor of what the chosen page (or the row clicked on
 * it) shows. Changes appear on the pages as they are typed; nothing is saved until the user saves
 * the draft.
 */
export function ImportPageEditor({
  fileName,
  document,
  baseline,
  baselineLabel,
  onUpdateProduct,
  editCount,
  request,
  onBack,
  saveAction,
  saved = false,
  review = [],
  unitLockedReason,
  loadExtraFormSources,
}: {
  fileName: string;
  /** Preview of the draft as it will be saved */
  document: BprProduct;
  /** Initial parsed Word document for diff markers inside the editor */
  baseline?: BprProduct;
  baselineLabel?: string;
  onUpdateProduct: (updater: (prev: BprProduct) => BprProduct) => void;
  /** Fields changed since the file was read */
  editCount: number;
  /** Editor target asked for from outside (an issue in the review list) */
  request?: EditorTarget & { seq: number };
  onBack: () => void;
  /** The save button with its state */
  saveAction: React.ReactNode;
  /** The draft was saved: further edits belong in the draft editor */
  saved?: boolean;
  /** What is still open in the file (importReview), to go through without leaving the pages */
  review?: ReviewItem[];
  /** Passed to the editor: why the production unit is fixed */
  unitLockedReason?: string;
  /** Passed to the editor: other records' extra forms, to copy one */
  loadExtraFormSources?: () => Promise<ExtraFormSource[]>;
}) {
  const { pagination, fitStatus, probe } = useFittedPagination(document, { debounceMs: 350 });
  const pages = pagination.pages;
  const [selected, setSelected] = useState(1);
  const [active, setActive] = useState(1);
  /** null: the page fits the width of its column */
  const [zoom, setZoom] = useState<number | null>(null);
  const [focus, setFocus] = useState<EditorFocus>(() => (request ? { ...request, focusInput: true } : { tab: 'META', seq: 0 }));
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  /** Phones show either the pages or the editor */
  const [phoneView, setPhoneView] = useState<'PAGE' | 'EDITOR'>('PAGE');
  const pagesRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const { splitPct, setSplitPct, resetSplitPct } = useEditorSplitRatio(44);
  const boxWidth = useWidth(pagesRef);
  // An A4 sheet is about 794 px wide; 16 px of gutter on each side
  const fitZoom = boxWidth ? Math.max(0.3, Math.min(1, Math.floor(((boxWidth - 32) / 794) * 100) / 100)) : 0.75;
  const shownZoom = zoom ?? fitZoom;

  /** A row or page clicked: its editor opens with the cursor in its first field */
  const open = (target: EditorTarget) => {
    setFocus((cur) => ({ ...target, seq: cur.seq + 1, focusInput: true }));
    setPhoneView('EDITOR');
  };

  // On phones the editor was hidden while a page was chosen: bring its row into view when shown
  useEffect(() => {
    if (phoneView === 'EDITOR' && window.matchMedia('(max-width: 767px)').matches) {
      setFocus((cur) => ({ ...cur, seq: cur.seq + 1 }));
    }
  }, [phoneView]);

  useEffect(() => {
    if (!request) return;
    setFocus((cur) => ({ ...request, seq: Math.max(cur.seq, request.seq) + 1, focusInput: true }));
    if (request.fixedPage) {
      const pt = fixedKeyToPageType(request.fixedPage);
      const target = pt ? pages.find((p) => p.pageType === pt) : undefined;
      if (target) {
        setSelected(target.pageNumber);
        requestAnimationFrame(() => scrollToPage(target.pageNumber));
      }
    }
  }, [request?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  // A modal: the keyboard stays inside (Tab goes round) and returns to what opened it.
  // Escape leaves the pages (their state is kept)
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusInside(dialogRef, dialogRef);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (reviewOpenRef.current) {
        setReviewOpen(false);
        return;
      }
      // A menu, a dialog or the find panel inside closes first
      if ((e.target as HTMLElement | null)?.closest('[role="menu"], [role="dialog"] [role="dialog"], [data-find-panel]')) return;
      e.preventDefault();
      onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pagesDataRef = useRef(pages);
  pagesDataRef.current = pages;

  /** Page lookup indexes so review counts and navigation are O(1) per item */
  const { rowToPage, pageTypeToPage } = useMemo(() => {
    const rMap = new Map<string, RenderedBprPage>();
    const ptMap = new Map<string, RenderedBprPage>();
    for (const p of pages) {
      if (!ptMap.has(p.pageType)) ptMap.set(p.pageType, p);
      if (p.bomChunk) {
        for (const b of p.bomChunk.items) rMap.set(b.id, p);
      }
      if (p.stepsChunk) {
        for (const st of p.stepsChunk.steps) rMap.set(st.id, p);
      }
    }
    return { rowToPage: rMap, pageTypeToPage: ptMap };
  }, [pages]);

  /** Page an open item's row (or fixed page) is printed on */
  const pageOfItem = useCallback(
    (item: ReviewItem): RenderedBprPage | undefined => {
      if (item.area === 'fixed' && item.fixedPageKey) {
        const pt = fixedKeyToPageType(item.fixedPageKey);
        return pt ? pageTypeToPage.get(pt) : pages[0];
      }
      return item.rowId ? rowToPage.get(item.rowId) : undefined;
    },
    [pageTypeToPage, rowToPage, pages]
  );

  const reviewByPage = useMemo(() => {
    const map = new Map<number, { count: number; hasError: boolean }>();
    for (const item of review) {
      const pg = pageOfItem(item);
      if (!pg) continue;
      const cur = map.get(pg.pageNumber) ?? { count: 0, hasError: false };
      cur.count += 1;
      if (item.level === 'error') cur.hasError = true;
      map.set(pg.pageNumber, cur);
    }
    return map;
  }, [review, pageOfItem]);

  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewOpenRef = useRef(false);
  const reviewWrapRef = useRef<HTMLDivElement>(null);
  reviewOpenRef.current = reviewOpen;
  const [reviewAt, setReviewAt] = useState(0);
  useEffect(() => {
    if (!reviewOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (reviewWrapRef.current && !reviewWrapRef.current.contains(e.target as Node)) setReviewOpen(false);
    };
    window.document.addEventListener('mousedown', onPointerDown);
    return () => window.document.removeEventListener('mousedown', onPointerDown);
  }, [reviewOpen]);
  /** Goes to an open item: its page in view, its row or fixed page open in the editor */
  const goToItem = (index: number) => {
    if (review.length === 0) return;
    const i = ((index % review.length) + review.length) % review.length;
    setReviewAt(i);
    const item = review[i];
    const page = pageOfItem(item);
    if (page) {
      setSelected(page.pageNumber);
      requestAnimationFrame(() => scrollToPage(page.pageNumber));
    }
    open(
      item.area === 'product'
        ? { tab: 'META' }
        : item.area === 'fixed'
          ? { tab: 'FIXED_PAGE', fixedPage: item.fixedPageKey ?? 'cover' }
          : { tab: item.area === 'bom' ? 'BOM' : item.area === 'extra' ? 'EXTRA' : 'STEPS', rowId: item.rowId }
    );
  };
  const reviewElsRef = useRef<Element[]>([]);
  const activeStepElsRef = useRef<HTMLElement[]>([]);

  // Rows with an open item are outlined on the pages (only re-run when review items or pages change)
  useEffect(() => {
    for (const el of reviewElsRef.current) el.removeAttribute('data-review');
    const next: Element[] = [];
    const root = pagesRef.current;
    if (root && review.length > 0) {
      for (const item of review) {
        if (!item.rowId) continue;
        const escaped = CSS.escape(item.rowId);
        root.querySelectorAll(`[data-edit-ref="bom:${escaped}"], [data-edit-ref="step:${escaped}"]`).forEach((el) => {
          if (el.getAttribute('data-review') !== 'error') el.setAttribute('data-review', item.level);
          next.push(el);
        });
      }
    }
    reviewElsRef.current = next;
  }, [review, pages]);

  // Two-way sync: opening a step in the editor highlights and scrolls its A4 row into view
  useEffect(() => {
    for (const el of activeStepElsRef.current) el.classList.remove('editor-current');
    const next: HTMLElement[] = [];
    const root = pagesRef.current;
    if (root && editingStepId && !saved) {
      const rows = root.querySelectorAll<HTMLElement>(`[data-edit-ref="step:${CSS.escape(editingStepId)}"]`);
      rows.forEach((el) => {
        el.classList.add('editor-current');
        next.push(el);
      });
      const first = rows[0];
      if (first) {
        const pg = Number(first.closest<HTMLElement>('.a4-page')?.dataset.pageNumber) || 0;
        if (pg) setSelected(pg);
        first.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
      }
    }
    activeStepElsRef.current = next;
  }, [editingStepId, pages, saved]);

  const scrollToPage = useCallback((n: number) => {
    const el = window.document.getElementById(`${PAGE_PREFIX}${n}`);
    el?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }, []);

  const selectPage = useCallback(
    (n: number, openEditor = true) => {
      const page = pagesDataRef.current.find((p) => p.pageNumber === n);
      if (!page) return;
      setSelected(n);
      setPhoneView('PAGE');
      requestAnimationFrame(() => scrollToPage(n));
      if (openEditor) setFocus((cur) => ({ ...editorTargetOf(page, true), seq: cur.seq + 1 }));
    },
    [scrollToPage]
  );

  const handleJumpToPage = useCallback((n: number) => selectPage(n, false), [selectPage]);

  const handleSelectFixedPage = useCallback(
    (key: FixedPageKey) => {
      const pt = fixedKeyToPageType(key);
      const target = pt ? pagesDataRef.current.find((p) => p.pageType === pt) : undefined;
      if (target) {
        setSelected(target.pageNumber);
        requestAnimationFrame(() => scrollToPage(target.pageNumber));
      }
    },
    [scrollToPage]
  );

  // The page in view is marked in the strip
  useEffect(() => {
    const root = pagesRef.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>('.a4-page'));
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (hit) setActive(Number((hit.target as HTMLElement).dataset.pageNumber) || 1);
      },
      { root, rootMargin: '-20% 0px -70% 0px' }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pages.length, phoneView]);

  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>(`[data-strip="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  // A click on a page opens the editor of the row clicked, or of the page
  const onPageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (window.matchMedia('(pointer: coarse)').matches && window.matchMedia('(max-width: 767px)').matches) return;
    const target = e.target as HTMLElement;
    const pageEl = target.closest<HTMLElement>('.a4-page');
    if (!pageEl) return;
    const n = Number(pageEl.dataset.pageNumber) || 1;
    setSelected(n);
    const ref = target.closest<HTMLElement>('[data-edit-ref]')?.dataset.editRef;
    const rowTarget = ref ? editorTargetOfRef(ref, true) : null;
    const page = pages.find((p) => p.pageNumber === n);
    if (rowTarget) open(rowTarget);
    else if (page) open(editorTargetOf(page, true));
  };

  const zoomOut = ZOOM_LEVELS.filter((z) => z < shownZoom - 0.001).at(-1);
  const zoomIn = ZOOM_LEVELS.find((z) => z > shownZoom + 0.001);
  const selectedPage = pages.find((p) => p.pageNumber === selected);

  /** Compact text page list (fast even for 50+ page records — no miniature A4 DOM trees) */
  const strip = useMemo(
    () =>
      pages.map((p) => {
        const isSelected = p.pageNumber === selected;
        const isActive = p.pageNumber === active;
        const label = pageLabel(p) || p.titleFa;
        const issue = reviewByPage.get(p.pageNumber);
        return (
          <button
            key={p.pageNumber}
            type="button"
            data-strip={p.pageNumber}
            onClick={() => selectPage(p.pageNumber)}
            aria-label={`صفحهٔ ${toPersianDigits(p.pageNumber)}: ${label}`}
            aria-current={isSelected ? 'page' : undefined}
            title={`صفحهٔ ${toPersianDigits(p.pageNumber)}: ${label}`}
            className={`group shrink-0 md:shrink md:w-full flex items-center gap-2 rounded-md px-2 py-1.5 pointer-coarse:min-h-11 text-start text-xs transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
              isSelected
                ? 'bg-brand-50 text-brand-900 font-bold ring-1 ring-inset ring-brand-200'
                : isActive
                  ? 'bg-slate-100 text-slate-900 font-medium'
                  : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span
              className={`w-6 h-6 rounded text-xs font-mono-num flex items-center justify-center shrink-0 ${
                isSelected
                  ? 'bg-brand-700 text-white font-bold'
                  : isActive
                    ? 'bg-slate-300 text-slate-900 font-semibold'
                    : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200'
              }`}
            >
              {toPersianDigits(p.pageNumber)}
            </span>
            <span data-strip-label className="truncate flex-1 max-w-32 md:max-w-none leading-5">
              {label}
            </span>
            {issue && (
              <span
                className={`chip shrink-0 px-1.5 py-0 text-xs leading-4 ${issue.hasError ? 'chip-danger' : 'chip-warning'}`}
                title={`${toPersianDigits(issue.count)} مورد باز در این صفحه`}
              >
                {toPersianDigits(issue.count)}
              </span>
            )}
          </button>
        );
      }),
    [pages, selected, active, reviewByPage, selectPage]
  );

  const renderedPages = useMemo(
    () =>
      pages.map((page) => (
        <BprPageRenderer
          key={page.pageNumber}
          product={document}
          page={page}
          tocEntries={pagination.tocEntries}
          digitalMode={false}
          onUpdateProduct={noop}
          onJumpToPage={handleJumpToPage}
          domIdPrefix={PAGE_PREFIX}
        />
      )),
    [pages, pagination.tocEntries, document, handleJumpToPage]
  );

  return (
    <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-40 bg-slate-100 flex flex-col outline-none" role="dialog" aria-modal="true" aria-label={`ویرایش صفحات ${fileName}`} dir="rtl">
      {/* Toolbar */}
      <header className="shrink-0 bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className="btn btn-ghost btn-sm pointer-coarse:min-h-11" title="بازگشت به مشخصات و موارد بررسی (Esc)">
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت
        </button>
        <div className="min-w-0 flex items-center gap-2">
          <FileText className="w-4 h-4 text-brand-800 shrink-0" aria-hidden="true" />
          <h2 className="section-title truncate" dir="ltr">
            {fileName}
          </h2>
        </div>
        <span className="chip chip-neutral">{toPersianDigits(pages.length)} صفحه</span>
        {fitStatus.state === 'MEASURING' && (
          <span className="chip chip-neutral" role="status">
            <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            صفحه‌بندی…
          </span>
        )}
        {fitStatus.state === 'UNFITTABLE' && (
          <span className="chip chip-danger">محتوای صفحهٔ {toPersianDigits(fitStatus.pageNumbers.join('، '))} در A4 جا نمی‌شود</span>
        )}
        <span className={`chip ${saved ? 'chip-success' : editCount > 0 ? 'chip-warning' : 'chip-neutral'}`} role="status">
          {saved ? 'پیش‌نویس ذخیره شد' : editCount > 0 ? `تغییرات ذخیره‌نشده: ${toPersianDigits(editCount)}` : 'بدون تغییر نسبت به فایل'}
        </span>
        {!saved && (
          // The open items of the file, gone through here without going back
          <div ref={reviewWrapRef} className="relative flex items-center gap-1">
            {review.length === 0 ? (
              <span className="chip chip-success">موردی باز نیست</span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setReviewOpen((v) => !v)}
                  aria-expanded={reviewOpen}
                  aria-haspopup="dialog"
                  className={`chip pointer-coarse:min-h-11 ${review.some((i) => i.level === 'error') ? 'chip-danger' : 'chip-warning'} cursor-pointer`}
                >
                  {toPersianDigits(review.length)} مورد باز
                </button>
                <button type="button" onClick={() => goToItem(reviewAt - 1)} className="btn btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-label="مورد قبلی" title="مورد قبلی">
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => goToItem(reviewAt + 1)} className="btn btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-label="مورد بعدی" title="مورد بعدی">
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
            {reviewOpen && review.length > 0 && (
              <ul role="dialog" aria-label="موارد باز برای بررسی" className="absolute top-full start-0 mt-1 z-50 w-[min(28rem,90vw)] max-h-80 overflow-y-auto card shadow-xl p-1 text-xs">
                {review.map((item, i) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => {
                        setReviewOpen(false);
                        goToItem(i);
                      }}
                      className={`w-full text-start flex items-start gap-2 rounded-md px-2 py-1.5 pointer-coarse:min-h-11 hover:bg-slate-50 cursor-pointer ${i === reviewAt ? 'bg-brand-50' : ''}`}
                    >
                      <span className={`chip shrink-0 ${item.level === 'error' ? 'chip-danger' : 'chip-warning'}`}>{item.level === 'error' ? 'باید تکمیل شود' : 'بررسی شود'}</span>
                      <span className="leading-5 text-slate-700">{persianDigitsOutsideQuotes(item.message)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-2">{saveAction}</div>
      </header>

      {/* Phones: pages or editor */}
      <div className="md:hidden shrink-0 bg-white border-b border-slate-200 px-3 py-1.5 flex gap-1" role="tablist" aria-label="نما">
        {(
          [
            ['PAGE', 'صفحه'],
            ['EDITOR', 'ویرایشگر'],
          ] as const
        ).map(([view, label]) => (
          <button
            key={view}
            type="button"
            role="tab"
            aria-selected={phoneView === view}
            onClick={() => setPhoneView(view)}
            className={`btn btn-sm pointer-coarse:min-h-11 flex-1 ${phoneView === view ? 'btn-primary' : 'btn-ghost'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        {/* Compact page list: a column on wide screens, a row on phones */}
        <nav
          ref={stripRef}
          aria-label="صفحات سند"
          className={`shrink-0 bg-white border-slate-200 md:w-52 md:border-s md:overflow-y-auto md:p-2 md:flex-col md:items-stretch
            overflow-x-auto gap-1 px-2 py-1.5 border-b md:border-b-0 ${phoneView === 'EDITOR' ? 'hidden md:flex' : 'flex'}`}
        >
          {strip}
        </nav>

        {/* Resizable split between A4 preview and editor panel */}
        <div ref={splitRef} className="flex-1 min-w-0 min-h-0 flex flex-col md:flex-row">
        {/* Pages */}
        <section
          className={`flex-1 min-w-0 min-h-0 flex-col ${phoneView === 'PAGE' ? 'flex' : 'hidden md:flex'}`}
          aria-label="پیش‌نمایش صفحات"
        >
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => selectPage(Math.max(1, selected - 1))}
                disabled={selected <= 1}
                className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label="صفحهٔ قبل"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-semibold text-slate-700">
                صفحهٔ {toPersianDigits(selected)} از {toPersianDigits(pages.length)}
                {selectedPage && <span className="text-slate-600 font-normal"> ({pageLabel(selectedPage) || selectedPage.titleFa})</span>}
              </span>
              <button
                type="button"
                onClick={() => selectPage(Math.min(pages.length, selected + 1))}
                disabled={selected >= pages.length}
                className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label="صفحهٔ بعد"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                onClick={() => zoomOut && setZoom(zoomOut)}
                disabled={!zoomOut}
                className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label="کوچک‌نمایی"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="font-mono-num w-10 text-center">{Math.round(shownZoom * 100).toLocaleString('fa-IR')}٪</span>
              <button
                type="button"
                onClick={() => zoomIn && setZoom(zoomIn)}
                disabled={!zoomIn}
                className="btn btn-sm btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label="بزرگ‌نمایی"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(null)}
                aria-pressed={zoom === null}
                className={`btn btn-sm pointer-coarse:min-h-11 px-2 ${zoom === null ? 'btn-secondary' : 'btn-ghost'}`}
                title="اندازهٔ صفحه به اندازهٔ عرض ستون"
              >
                هم‌عرض
              </button>
            </div>
            <span className="hidden 2xl:inline-flex items-center gap-1 text-slate-600">
              <PencilLine className="w-3.5 h-3.5" aria-hidden="true" />
              روی صفحه یا هر ردیف آن کلیک کنید تا ویرایشگرش باز شود.
            </span>
          </div>
          <div ref={pagesRef} className="flex-1 min-h-0 overflow-auto py-4">
            <ScaledPages className="bpr-preview-zoom import-editable" zoom={shownZoom} onClick={onPageClick}>
              {renderedPages}
            </ScaledPages>
          </div>
        </section>

        <SplitResizer
          containerRef={splitRef}
          editorSide="left"
          value={splitPct}
          onChange={setSplitPct}
          onReset={resetSplitPct}
          className="hidden md:block bg-slate-100"
        />

        {/* Editor of the chosen page */}
        <aside
          style={{ '--editor-w': `${splitPct}%` } as React.CSSProperties}
          className={`min-h-0 overflow-y-auto bg-white border-slate-200 md:w-[var(--editor-w)] md:shrink-0 ${
            phoneView === 'EDITOR' ? 'flex-1 md:flex-none' : 'hidden md:block'
          }`}
          aria-label="ویرایشگر"
        >
          {saved ? (
            <p className="m-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm leading-7 text-emerald-900">
              پیش‌نویس ذخیره شد. ویرایش‌های بعدی را در ویرایشگر پیش‌نویس انجام دهید (دکمهٔ «باز کردن پیش‌نویس» در بالای صفحه).
            </p>
          ) : (
            <BprEditorDrawer
              product={document}
              pagination={pagination}
              onUpdateProduct={onUpdateProduct}
              layout="panel"
              title={selectedPage ? `ویرایش صفحهٔ ${toPersianDigits(selected)}` : 'ویرایش پیش از ذخیره'}
              focus={focus}
              baseline={baseline}
              baselineLabel={baselineLabel}
              onOpenStep={setEditingStepId}
              unitLockedReason={unitLockedReason}
              loadExtraFormSources={loadExtraFormSources}
              allowFixedPageEdit
              onSelectFixedPage={handleSelectFixedPage}
            />
          )}
        </aside>
        </div>
      </div>
      {probe}
    </div>
  );
}

/** Width of an element, kept up to date; 0 while it is hidden */
function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
