import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { BprEditorDrawer } from '../lazyViews';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, List, CopyPlus, Factory, FileText, Loader2, Printer, RotateCcw, ScanLine, SlidersHorizontal, ChevronDown, Plus, History, MoreHorizontal, CalendarClock, ShieldCheck, FileUp, Blend, Package, Info, MessageSquareWarning, ScrollText } from 'lucide-react';
import { BprPageRenderer } from '../components/BprPageRenderer';
import { BranchChevron, BranchDisclosure } from '../components/ui/branching-tree-nav';
import { BatchTree } from '../components/BatchTree';
import { baseProductOf } from '../domain/productFamilies';
import { EmptyState } from '../components/ui/EmptyState';
import { SearchField } from '../components/ui/SearchField';
import { routeHash } from '../domain/route';
import { PageHeader } from '../components/ui/PageHeader';
import { Timeline } from '../components/ui/Timeline';
import { batchTimeline } from '../domain/recordTimeline';
import { goTo } from '../domain/navigation';
import { BatchOpenActions } from '../components/BatchOpenActions';
import { IssuancePanel } from '../components/IssuancePanel';
import { batchLifecycle, LifecycleStepper } from '../components/LifecycleStepper';
import { PageNavigator } from '../components/PageNavigator';
import { SplitResizer, useEditorSplitRatio } from '../components/ui/SplitResizer';
import { DocumentStickyBar } from '../components/DocumentStickyBar';
import { RETENTION_STATE_FA } from '../domain/retention';
import { YIELD_STATUS_FA } from '../domain/yield';
import { Menu } from '../components/ui/Menu';
import { DraftSaveStatus, MBR_STATUS_BADGE_CLASSES, MbrStatusRow } from '../components/MbrStatusRow';
import { PRODUCTION_UNITS, PRODUCT_TYPES } from '../data/mockProducts';
import { MBR_STATUS_LABELS_FA } from '../domain/mbr';
import { QA_REVIEW_STATE_FA, isQaReviewPending } from '../domain/qaReview';
import { isReprocessPending } from '../domain/reprocess';
import { awaitsArchive } from '../domain/batch';
import { awaitsPrint } from '../domain/issuance';
import { ProductionUnitId } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { scrollBehavior } from '../utils/motion';
import { isoFa } from '../domain/auditLabels';
import type { Workspace } from './useWorkspace';
import { useVisibleUnits } from '../hooks/useVisibleUnits';
import { ScaledPages } from '../components/ScaledPages';

/** Printed forms are blank (digitalMode off): the renderer never edits data */
const noopUpdate = () => undefined;

/** Accessible chip-triggered popover with Escape and outside-click dismissal */
function ChipPopover({
  trigger,
  title,
  panelClassName,
  fullWidthOnMobile = false,
  children,
}: {
  trigger: React.ReactNode;
  title?: string;
  panelClassName: string;
  fullWidthOnMobile?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${fullWidthOnMobile && open ? 'max-sm:basis-full' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={title}
        onClick={() => setOpen((v) => !v)}
        className="chip chip-neutral cursor-pointer"
      >
        {trigger}
      </button>
      {open && (
        <div role="dialog" aria-label={title} className={`mt-1 z-20 card ${panelClassName}`}>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * The batch-record workspace: the products of the line with their batch tree, the open document's
 * toolbar, lifecycle, controlled copies and history, the draft editor and the A4 pages.
 */
export function LineWorkspace({ ws }: { ws: Workspace }) {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const {
    catalog,
    can,
    batches,
    setIssueDialogMbrId,
    place,
    selection,
    toolbarRef,
    navigate,
    setCurrentView,
    setSelection,
    sidebarSearch,
    setSidebarSearch,
    isEditorOpen,
    setIsEditorOpen,
    editorFocus,
    isGeneratingPdf,
    setPreviewZoom,
    previewBoxRef,
    phoneFit,
    setPhoneFit,
    setEditingStepId,
    productListOpen,
    setProductListOpen,
    showMbrHistory,
    setDerivedIssueMbrId,
    prints,
    activeBatch,
    activeMbr,
    documentLoading,
    activeDocument,
    activeLineId,
    activeLineInfo,
    pagination,
    fitStatus,
    probe,
    narrowPreview,
    effectiveZoom,
    canPrint,
    productFamilies,
    section,
    methodsByProduct,
    packagingByProduct,
    motherOfPackaging,
    activeLineFamilies,
    otherLineMatches,
    selectFamily,
    handleEnterProductionLine,
    handleUpdateDraftMbr,
    handleCreateNewProductInLine,
    handleJumpToPage,
    handlePrint,
    activeFamily,
    cardFamily,
    openProducts,
    setOpenProducts,
    toggleProductOpen,
    batchCrumbs,
    isDraftSelected,
    editorBeside,
    openEditorAt,
    loaded,
    draftBaseMbr,
    draftBaseline,
    issuance,
    setIsReconciling,
    activeRetention,
    activeComplaints,
    primaryAction,
    documentMenuGroups,
    pendingReprocess,
    loadExtraFormSources,
  } = ws;
  const [compactPane, setCompactPane] = useState<'editor' | 'preview'>('editor');
  const splitRef = useRef<HTMLDivElement>(null);
  const { splitPct, setSplitPct, resetSplitPct } = useEditorSplitRatio(46);
  const renderedPages = useMemo(
    () =>
      pagination.pages.map((page) => (
        <BprPageRenderer
          key={`${activeDocument.id}-page-${page.pageNumber}`}
          product={activeDocument}
          page={page}
          tocEntries={pagination.tocEntries}
          digitalMode={false}
          onUpdateProduct={noopUpdate}
          onJumpToPage={handleJumpToPage}
        />
      )),
    [activeDocument, pagination.pages, pagination.tocEntries, handleJumpToPage]
  );
  const [productsFolded, setProductsFolded] = useState(() => {
    try { return localStorage.getItem('workspace.products.folded') === 'true'; }
    catch { return false; }
  });
  const toggleProducts = () => {
    const next = !productsFolded;
    setProductsFolded(next);
    try { localStorage.setItem('workspace.products.folded', String(next)); }
    catch { /* The toggle still works when storage is unavailable. */ }
  };
  const toggleLabel = productsFolded ? 'باز کردن فهرست محصولات' : 'جمع‌کردن فهرست محصولات';
  const compactEditing = isEditorOpen && isDraftSelected && !documentLoading && !editorBeside;
  useEffect(() => setCompactPane('editor'), [activeDocument.id, isEditorOpen]);

  const jumpToPage = (pageNumber: number) => {
    if (compactEditing && compactPane === 'editor') {
      setCompactPane('preview');
      requestAnimationFrame(() => handleJumpToPage(pageNumber));
    } else {
      handleJumpToPage(pageNumber);
    }
  };

  return (
        <div className="print-workspace-wrapper relative flex-1 flex flex-col lg:flex-row">
          {/* Keyboard: straight to the document's actions, past the product list (first tab stop of the workspace) */}
          {selection && (
            <a
              href="#document-toolbar"
              className="skip-link no-print"
              onClick={(e) => {
                // The address is the app's router, so the jump is made here, not by the hash
                e.preventDefault();
                const toolbar = document.getElementById('document-toolbar');
                toolbar?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
                toolbar?.focus({ preventScroll: true });
              }}
            >
              پرش به اقدامات سند
            </a>
          )}
          {/* Below lg the product list sits above the record: folded while a record is open, one tap away */}
          {selection && (
            <button
              type="button"
              onClick={() => setProductListOpen((v) => !v)}
              aria-expanded={productListOpen}
              aria-controls="product-list"
              className="no-print lg:hidden flex items-center gap-2 w-full px-4 py-3 bg-white border-b border-slate-200 text-sm font-semibold text-slate-800 cursor-pointer"
            >
              <Factory className="w-4 h-4 text-slate-600" aria-hidden="true" />
              <span className="truncate">
                {activeLineInfo.nameFa}، {productListOpen ? 'بستن فهرست محصولات' : 'فهرست محصولات'}
              </span>
              <ChevronDown className={`w-4 h-4 text-slate-600 ms-auto transition-transform ${productListOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          )}
          {/* Right Sidebar (in RTL): Products of Selected Production Line */}
          <aside
            aria-label="محصولات و بچ‌های خط"
            className={`no-print relative w-full bg-white border-s border-slate-200 flex-col shrink-0 lg:sticky lg:top-16 lg:self-start lg:h-[calc(100dvh-4rem)] ${productsFolded ? 'lg:w-10' : 'lg:w-80 xl:w-88'} ${editorBeside ? 'hidden' : productListOpen || !selection ? 'flex' : 'hidden lg:flex'}`}
          >
            <button type="button" onClick={toggleProducts} aria-expanded={!productsFolded}
              aria-controls="product-list" aria-label={toggleLabel} title={toggleLabel}
              className="btn btn-ghost absolute top-3 end-0 z-10 hidden w-10 flex-col gap-0 px-0 lg:flex">
              {productsFolded ? <><List className="size-4" aria-hidden="true" /><ChevronLeft className="size-3" aria-hidden="true" /></> : <ChevronRight className="size-4" aria-hidden="true" />}
            </button>
            <div id="product-list" className={`flex min-h-0 flex-col ${productsFolded ? 'lg:hidden' : ''}`}>
            {/* Production line, search and new product */}
            <div className="shrink-0 p-3 border-b border-slate-200 space-y-2.5">
              <div className="flex items-center gap-2 lg:pe-7">
                <label className="relative flex-1">
                  <span className="sr-only">خط تولید</span>
                  <Factory className="w-4 h-4 text-slate-600 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <select
                    value={activeLineId}
                    onChange={(e) => handleEnterProductionLine(e.target.value as ProductionUnitId)}
                    className="field ps-9 font-semibold cursor-pointer appearance-none"
                  >
                    {visibleUnits.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.nameFa}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-600 absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                </label>
                <button
                  type="button"
                  onClick={() => void catalog.reload()}
                  className="btn btn-ghost btn-icon"
                  title="به‌روزرسانی اطلاعات از سرور"
                  aria-label="به‌روزرسانی"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <SearchField value={sidebarSearch} onChange={setSidebarSearch} placeholder="جستجوی محصول یا شماره بچ" />

              <div className="flex items-center justify-between">
                <span className="muted">{toPersianDigits(activeLineFamilies.length)} محصول</span>
                {can('mbr.import') && (
                  <button
                    type="button"
                    onClick={() => setCurrentView('IMPORT')}
                    className="btn btn-sm btn-ghost text-brand-800 ms-auto"
                    title="ساخت پیش‌نویس MBR از فایل Word بچ‌رکورد"
                  >
                    <FileUp className="w-4 h-4" aria-hidden="true" />
                    ورود از Word
                  </button>
                )}
                {can('mbr.edit') && (
                  <button
                    type="button"
                    onClick={() => handleCreateNewProductInLine()}
                    className="btn btn-sm btn-ghost text-brand-800"
                    title="افزودن محصول جدید به این خط تولید"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    محصول جدید
                  </button>
                )}
              </div>
            </div>

            {/* Products List of Selected Production Line */}
            <div className="divide-y divide-slate-200 lg:overflow-y-auto">
              {activeLineFamilies.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-slate-600">
                    محصولی با این عبارت در بخش {activeLineInfo.nameFa} یافت نشد.
                  </p>
                  {otherLineMatches.length > 0 && (
                    <div className="text-start space-y-1.5 pt-2">
                      <p className="text-xs font-semibold text-slate-700">در خطوط دیگر:</p>
                      <ul className="space-y-1">
                        {otherLineMatches.map((f) => (
                          <li key={f.productId}>
                            <button
                              type="button"
                              onClick={() => handleEnterProductionLine(f.latest.unitId as ProductionUnitId, f)}
                              className="w-full text-start rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 cursor-pointer"
                            >
                              <span className="block font-semibold text-slate-800">{f.latest.nameFa}</span>
                              <span className="block text-xs text-slate-600">
                                <span className="font-mono-num" dir="ltr">
                                  {f.latest.code}
                                </span>
                                ، {PRODUCTION_UNITS.find((u) => u.id === f.latest.unitId)?.nameFa ?? f.latest.unitId}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                activeLineFamilies.map((family) => {
                  const isFamilyActive =
                    activeFamily?.productId === family.productId ||
                    (!!activeFamily && baseProductOf(activeFamily.latest) === family.productId) ||
                    (!!activeFamily && motherOfPackaging(activeFamily.productId) === family.productId);
                  const isOpen = openProducts.has(family.productId);
                  const methods = methodsByProduct.get(family.productId) ?? [];
                  const packagingFamily = packagingByProduct.get(family.productId);
                  const typeInfo = PRODUCT_TYPES.find((t) => t.id === family.latest.productType);
                  const pendingCount = [...family.batches, ...(packagingFamily?.batches ?? [])].filter(
                    (b) => isQaReviewPending(b) || isReprocessPending(b) || awaitsPrint(b, prints)
                  ).length;

                  return (
                    <div
                      key={family.productId}
                      className={`px-3 py-2.5 lg:py-2 transition-colors ${
                        isFamilyActive
                          ? 'bg-brand-50/70 ring-1 ring-inset ring-brand-200/80'
                          : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        {/* The product: a button, so it is chosen with the keyboard as with the mouse */}
                        <button
                          type="button"
                          onClick={() => {
                            if (!isFamilyActive) selectFamily(family);
                            // Its versions and batches come into view; the other cards close
                            setOpenProducts(new Set([family.productId]));
                          }}
                          aria-current={isFamilyActive ? 'true' : undefined}
                          className="flex-1 min-w-0 text-start cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                        >
                          <span className={`block text-sm font-semibold ${isFamilyActive ? 'text-brand-900' : 'text-slate-900'}`}>
                            {family.latest.nameFa}
                          </span>
                          <span className="flex flex-wrap items-center justify-end gap-1.5 text-xs text-slate-600 mt-0.5" dir="ltr">
                            <span className="font-mono-num font-bold text-slate-800">{family.latest.code}</span>
                            <span>{family.latest.nameEn}</span>
                          </span>
                          {family.latest.reprocessOfProductId && (
                            <span className="chip chip-warning mt-1 w-fit">
                              روش ری‌پروسس{' '}
                              {productFamilies.find((f) => f.productId === family.latest.reprocessOfProductId)?.latest.code ?? ''}
                            </span>
                          )}
                          {family.latest.blendOfProductId && (
                            <span className="chip chip-info mt-1 w-fit">
                              روش مخلوطی{' '}
                              {productFamilies.find((f) => f.productId === family.latest.blendOfProductId)?.latest.code ?? ''}
                            </span>
                          )}
                          <span className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 mt-2">
                            <span>{typeInfo?.nameFa}،</span>
                            <span className="text-slate-600">
                              {toPersianDigits(family.batches.length + (packagingFamily?.batches.length ?? 0))} بچ صادرشده{!family.effective && '،'}
                            </span>
                            {!family.effective && <span className="font-bold text-amber-800">بدون نسخه لازم‌الاجرا</span>}
                          </span>
                          {!isOpen && pendingCount > 0 && (
                            <span className="chip chip-warning mt-1.5 w-fit">
                              {toPersianDigits(pendingCount)} منتظر اقدام
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleProductOpen(family.productId)}
                          className={`touch-hit grid place-items-center w-6 h-6 shrink-0 rounded-lg border cursor-pointer ${
                            isOpen ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-300 bg-white text-slate-600 hover:border-brand-600'
                          }`}
                          aria-expanded={isOpen}
                          aria-label={isOpen ? 'بستن نسخه‌ها و بچ‌ها' : 'نمایش نسخه‌ها و بچ‌های صادرشده'}
                          title={isOpen ? 'بستن نسخه‌ها و بچ‌ها' : 'نمایش نسخه‌ها و بچ‌های صادرشده'}
                        >
                          <BranchChevron open={isOpen} />
                        </button>
                      </div>


                      {/* MBR versions and issued batches of the selected product */}
                      <BranchDisclosure open={isOpen}>
                        {isOpen && <div className="mt-2 pt-2 border-t border-brand-200/70 space-y-2">
                          <div className="space-y-1">
                            <span className="block text-xs font-semibold text-slate-600">نسخه‌های MBR</span>
                            <div className="flex flex-wrap gap-1">
                              {family.versions.map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setSelection({ kind: 'MBR', id: m.id });
                                    setIsEditorOpen(false);
                                  }}
                                  className={`chip cursor-pointer ${MBR_STATUS_BADGE_CLASSES[m.status]} ${
                                    selection?.kind === 'MBR' && selection.id === m.id
                                      ? 'ring-2 ring-brand-600 ring-offset-1'
                                      : ''
                                  }`}
                                  title={m.changeReason}
                                >
                                  v{toPersianDigits(m.version)}، {MBR_STATUS_LABELS_FA[m.status]}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-xs text-slate-700">
                              <span className="font-semibold text-slate-600">بچ‌ها</span>
                              {/* Only someone who may issue batches sees the button; as in the document's action bar */}
                              {!can('batch.issue') ? null : family.latest.reprocessOfProductId || family.latest.blendOfProductId ? (
                                <button
                                  type="button"
                                  disabled={!family.effective}
                                  onClick={() => family.effective && setDerivedIssueMbrId(family.effective.id)}
                                  className="btn btn-sm btn-ghost px-2 text-xs text-brand-800"
                                  title={
                                    family.effective
                                      ? family.latest.blendOfProductId
                                        ? 'شماره و سایز طبق فرم تولید'
                                        : 'بچ مادر از فهرست بچ‌ها یا با شماره دستی (بچ پیش از نرم‌افزار)'
                                      : 'برای صدور بچ ابتدا یک نسخه MBR باید تأیید شود'
                                  }
                                >
                                  {family.latest.blendOfProductId ? <Blend className="w-3.5 h-3.5" aria-hidden="true" /> : <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                                  {family.latest.blendOfProductId ? 'صدور بچ مخلوطی' : 'صدور بچ ری‌پروسس'}
                                </button>
                              ) : (
                              <button
                                type="button"
                                disabled={!family.effective}
                                onClick={() =>
                                  family.effective && setIssueDialogMbrId(family.effective.id)
                                }
                                className="btn btn-sm btn-ghost px-2 text-xs text-brand-800"
                                title={
                                  family.effective
                                    ? `صدور از MBR v${family.effective.version}`
                                    : 'برای صدور بچ ابتدا یک نسخه MBR باید تأیید شود'
                                }
                              >
                                <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>صدور بچ جدید</span>
                              </button>
                              )}
                            </div>
                            <div className="space-y-1">
                              {family.batches.length === 0 && (
                                <span className="text-xs text-slate-600">
                                  {family.latest.reprocessOfProductId || family.latest.blendOfProductId
                                    ? `بچ‌های صادرشده از این روش زیر محصول ${
                                        productFamilies.find(
                                          (f) => f.productId === (family.latest.reprocessOfProductId ?? family.latest.blendOfProductId)
                                        )?.latest.code ?? 'اصلی'
                                      } نمایش داده می‌شوند.`
                                    : 'هنوز بچی صادر نشده است.'}
                                </span>
                              )}
                              <BatchTree
                                productId={family.productId}
                                batches={family.batches}
                                packaging={packagingFamily?.batches}
                                selectedId={selection?.kind === 'BATCH' ? selection.id : undefined}
                                search={sidebarSearch}
                                prints={prints}
                                onSelect={(id) => {
                                  setProductListOpen(false);
                                  setSelection({ kind: 'BATCH', id });
                                  setIsEditorOpen(false);
                                }}
                              />
                            </div>
                          </div>

                          {/* Pellet packaging record of this production record: its batches are in the tree above */}
                          {packagingFamily && (
                            <div className="pt-2 border-t border-slate-100 space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-600">بچ‌رکورد بسته‌بندی</span>
                                <button
                                  type="button"
                                  disabled={!packagingFamily.effective || !can('batch.issue')}
                                  onClick={() => packagingFamily.effective && setIssueDialogMbrId(packagingFamily.effective.id)}
                                  className="btn btn-sm btn-ghost px-2 text-xs text-brand-800"
                                  title={
                                    packagingFamily.effective
                                      ? 'لات‌های مخلوط و وزن آنها؛ سایز بچ جمع وزن لات‌هاست'
                                      : 'برای صدور بچ ابتدا یک نسخه MBR بسته‌بندی باید تأیید شود'
                                  }
                                >
                                  <Package className="w-3.5 h-3.5" aria-hidden="true" />
                                  صدور بچ بسته‌بندی
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="chip chip-neutral font-mono-num" title={packagingFamily.latest.nameFa} dir="ltr">
                                  <Package className="w-3 h-3" aria-hidden="true" />
                                  {packagingFamily.latest.code}
                                </span>
                                {packagingFamily.versions.map((v) => (
                                  <button
                                    key={v.id}
                                    type="button"
                                    onClick={() => {
                                      setSelection({ kind: 'MBR', id: v.id });
                                      setIsEditorOpen(false);
                                    }}
                                    className={`chip cursor-pointer ${MBR_STATUS_BADGE_CLASSES[v.status]} ${
                                      selection?.kind === 'MBR' && selection.id === v.id ? 'ring-2 ring-brand-600 ring-offset-1' : ''
                                    }`}
                                    title={`${packagingFamily.latest.nameFa} — ${v.changeReason}`}
                                  >
                                    v{toPersianDigits(v.version)}، {MBR_STATUS_LABELS_FA[v.status]}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Reprocess / blending methods of this product */}
                          {methods.length > 0 && (
                            <div className="pt-2 border-t border-slate-100 space-y-1">
                              <span className="block text-xs font-semibold text-slate-600">روش‌های ری‌پروسس / مخلوطی</span>
                              {methods.map((m) => {
                                const isBlend = !!m.latest.blendOfProductId;
                                return (
                                  <div key={m.productId} className="flex flex-wrap items-center gap-1">
                                    <span
                                      className={`chip ${isBlend ? 'chip-blend' : 'chip-reprocess'} font-mono-num`}
                                      title={m.latest.nameFa}
                                      dir="ltr"
                                    >
                                      {isBlend ? <Blend className="w-3 h-3" aria-hidden="true" /> : <RotateCcw className="w-3 h-3" aria-hidden="true" />}
                                      {m.latest.code}
                                    </span>
                                    {m.versions.map((v) => (
                                      <button
                                        key={v.id}
                                        type="button"
                                        onClick={() => {
                                          setSelection({ kind: 'MBR', id: v.id });
                                          setIsEditorOpen(false);
                                        }}
                                        className={`chip cursor-pointer ${MBR_STATUS_BADGE_CLASSES[v.status]} ${
                                          selection?.kind === 'MBR' && selection.id === v.id ? 'ring-2 ring-brand-600 ring-offset-1' : ''
                                        }`}
                                        title={`${m.latest.nameFa} — ${v.changeReason}`}
                                      >
                                        v{toPersianDigits(v.version)}، {MBR_STATUS_LABELS_FA[v.status]}
                                      </button>
                                    ))}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>}
                      </BranchDisclosure>
                    </div>
                  );
                })
              )}
            </div>
            </div>
          </aside>

          {/* Main Workspace: QA Batch Preparation Bar + Editor + Blank Paper A4 Preview */}
          <div className="workspace-main flex-1 flex flex-col min-w-0">
            {/* Nothing open: the line's products, to pick one; the document hooks keep running on a placeholder */}
            {!selection && (
              <div className="no-print flex-1 px-4 py-8 lg:px-8">
                <div className="mx-auto max-w-3xl space-y-4">
                  <PageHeader
                    title="میز کار بچ و MBR"
                    icon={FileText}
                    description={`محصولی از ${activeLineInfo.nameFa} را انتخاب کنید، یا در فهرست کنار صفحه شمارهٔ بچ را جستجو کنید.`}
                  />
                  {activeLineFamilies.length === 0 ? (
                    <EmptyState compact title="در این خط تولید محصولی تعریف نشده است" hint="خط دیگری را از فهرست انتخاب کنید." />
                  ) : (
                    <ul className="grid gap-3 sm:grid-cols-2">
                      {activeLineFamilies.map((family) => (
                        <li key={family.productId}>
                          <button
                            type="button"
                            onClick={() => selectFamily(family)}
                            className="card w-full p-4 text-start cursor-pointer hover:border-brand-300 focus-visible:outline-2 focus-visible:outline-brand-600"
                          >
                            <span className="block text-sm font-semibold text-slate-900">{family.latest.nameFa}</span>
                            <span className="mt-0.5 flex flex-wrap items-center justify-end gap-1.5 text-xs text-slate-600" dir="ltr">
                              <span className="font-mono-num font-bold text-slate-800">{family.latest.code}</span>
                              <span>{family.latest.nameEn}</span>
                            </span>
                            <span className="mt-2 block text-xs text-slate-600">
                              {family.batches.length > 0
                                ? `${toPersianDigits(family.batches.length)} بچ صادرشده، آخرین: ${family.batches[0].batchNo}`
                                : family.effective
                                  ? 'بدون بچ صادرشده'
                                  : 'بدون نسخهٔ لازم‌الاجرا'}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
            {selection && (
            <>
            {/* Document toolbar: what is open, where it is in its lifecycle, and the one next action */}
            <div ref={toolbarRef} id="document-toolbar" tabIndex={-1} className="no-print bg-white border-b border-slate-200 px-4 lg:px-6 py-4 space-y-3 outline-none scroll-mt-16">
              {cardFamily && (
                <nav aria-label="مسیر سند" className="-mb-1.5">
                  <ol className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
                    {(
                      [
                        { label: activeLineInfo.nameFa, onClick: () => handleEnterProductionLine(activeLineInfo.id) },
                        {
                          label: cardFamily.latest.nameFa,
                          onClick: () => {
                            setIsEditorOpen(false);
                            setSelection({ kind: 'MBR', id: (cardFamily.effective ?? cardFamily.latest).id });
                          },
                        },
                        ...(activeFamily && activeFamily.productId !== cardFamily.productId
                          ? [
                              {
                                label: activeFamily.latest.pelletRole === 'PACKAGING' ? `بسته‌بندی ${activeFamily.latest.code}` : activeFamily.latest.code,
                                ltr: activeFamily.latest.pelletRole !== 'PACKAGING',
                                onClick: () => {
                                  setIsEditorOpen(false);
                                  setSelection({ kind: 'MBR', id: (activeFamily.effective ?? activeFamily.latest).id });
                                },
                              },
                            ]
                          : []),
                        ...(selection?.kind === 'MBR' && activeMbr
                          ? [{ label: `MBR v${activeMbr.version}`, ltr: true }]
                          : batchCrumbs.slice(0, -1).map((n) => ({
                              label: n.label,
                              ltr: true,
                              onClick: n.batch
                                ? () => {
                                    setIsEditorOpen(false);
                                    setSelection({ kind: 'BATCH', id: n.batch!.id });
                                  }
                                : () => {
                                    const first = n.children[0]?.batch;
                                    if (first) setSelection({ kind: 'BATCH', id: first.id });
                                  },
                            }))),
                      ] as Array<{ label: string; ltr?: boolean; onClick?: () => void }>
                    ).map((c, i, all) => {
                      const last = selection?.kind === 'MBR' && i === all.length - 1;
                      return (
                        <li key={i} className="flex items-center gap-1">
                          {i > 0 && <ChevronLeft className="w-3 h-3 text-slate-600" aria-hidden="true" />}
                          {last || !c.onClick ? (
                            <span className={`${last ? 'font-semibold text-slate-800' : ''} ${c.ltr ? 'font-mono-num' : ''}`} dir={c.ltr ? 'ltr' : undefined} aria-current={last ? 'page' : undefined}>
                              {c.label}
                            </span>
                          ) : (
                            <button type="button" onClick={c.onClick} className={`touch-hit hover:text-brand-800 hover:underline cursor-pointer ${c.ltr ? 'font-mono-num' : ''}`} dir={c.ltr ? 'ltr' : undefined}>
                              {c.label}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </nav>
              )}
              <div className={isDraftSelected ? 'flex flex-col items-start gap-3' : 'flex flex-wrap items-center justify-between gap-3'}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
                  <h1
                    className="page-title break-words outline-none"
                    tabIndex={activeBatch ? -1 : undefined}
                    data-batch-detail-heading={activeBatch?.id}
                  >{activeDocument.nameFa}</h1>
                  {activeDocument.isSpecimen ? (
                    <span className="chip chip-neutral" title="پیش‌نمایش با واترمارک SPECIMEN؛ قابل استفاده در تولید نیست">
                      <span className="font-mono-num" dir="ltr">
                        {activeMbr?.code} · MBR v{activeDocument.mbrVersion}
                      </span>
                    </span>
                  ) : (
                    <span className="chip chip-info" title={`صادرشده از MBR v${activeDocument.mbrVersion}؛ فرمول ساخت قفل است`}>
                      بچ
                      <span className="ui-code font-mono-num" dir="ltr">{activeDocument.batchNo}</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 lg:gap-y-1 max-sm:w-full">
                  {isDraftSelected && (
                    <button
                      type="button"
                      onClick={() => setIsEditorOpen((prev) => !prev)}
                      className={`btn ${isEditorOpen ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                      {isEditorOpen ? 'بستن ویرایشگر' : 'ویرایش پیش‌نویس'}
                    </button>
                  )}
                  {can('document.print') && activeDocument.isSpecimen && (
                    <button
                      type="button"
                      onClick={() => void handlePrint()}
                      disabled={!canPrint || isGeneratingPdf}
                      className="btn btn-secondary"
                      title="PDF نمونهٔ MBR با واترمارک SPECIMEN در تب جدید باز می‌شود؛ از همان‌جا چاپ یا ذخیره کنید"
                    >
                      {isGeneratingPdf ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Printer className="w-4 h-4" aria-hidden="true" />}
                      چاپ نمونه
                    </button>
                  )}
                  {primaryAction?.blockedReason && (
                    <span id="primary-action-blocked" className="text-xs text-amber-800">
                      {primaryAction.blockedReason}
                    </span>
                  )}
                  {activeBatch &&
                    awaitsArchive(activeBatch) &&
                    can('batch.track') &&
                    issuance.loaded &&
                    issuance.issued.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsReconciling(true)}
                        className="btn btn-secondary"
                      >
                        <ScanLine className="w-4 h-4" aria-hidden="true" />
                        تطبیق نسخه‌های باز
                      </button>
                    )}
                  {primaryAction && (
                    <button
                      type="button"
                      onClick={primaryAction.onClick}
                      disabled={primaryAction.disabled}
                      title={primaryAction.hint}
                      aria-describedby={primaryAction.blockedReason ? 'primary-action-blocked' : undefined}
                      className="btn btn-primary"
                    >
                      {primaryAction.busy ? (
                        <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      ) : (
                        <primaryAction.icon className="w-4 h-4" aria-hidden="true" />
                      )}
                      {primaryAction.label}
                    </button>
                  )}
                  <Menu
                    wrapperClassName="max-sm:ms-auto"
                    triggerLabel="اقدامات بیشتر"
                    triggerClassName="btn btn-ghost"
                    trigger={<><MoreHorizontal className="w-4 h-4" aria-hidden="true" />اقدامات بیشتر</>}
                    groups={documentMenuGroups}
                  />
                </div>
              </div>

              {/* Facts of the document: always the same slots, in the same order; the link and the note after them sit outside the list */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 lg:gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <dl className="grid flex-auto grid-cols-2 gap-x-4 gap-y-2 lg:gap-y-1 lg:flex lg:flex-wrap lg:gap-x-6">
                {(
                  [
                    ...(activeBatch
                      ? ([
                          ['تاریخ صدور', activeBatch.issueDateFa, false],
                          ['سایز بچ', activeBatch.batchSize, true],
                          ['بچ قبلی', activeBatch.previousProductNameAndBatch, false],
                        ] as const)
                      : []),
                    ['صفحات', `${toPersianDigits(pagination.totalPages)} صفحه A4`, false],
                  ] as ReadonlyArray<readonly [string, string | undefined, boolean]>
                ).map(([label, value, ltr]) => (
                  <div key={label} className="min-w-0 space-y-0.5">
                    <dt className="text-xs text-slate-600">{label}</dt>
                    <dd className="font-semibold text-slate-900 flex items-center gap-1" dir={ltr ? 'ltr' : undefined}>
                      {value || '—'}
                      {label === 'صفحات' && fitStatus.state === 'FITTED' && !documentLoading && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-label="صفحه‌بندی با اندازه‌گیری واقعی؛ بدون سرریز محتوا" />
                      )}
                      {label === 'صفحات' && fitStatus.state === 'MEASURING' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-label="در حال اندازه‌گیری صفحه‌بندی" />
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => document.getElementById('bpr-preview')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })}
                    className="touch-hit inline-flex items-center gap-1 text-xs font-semibold text-brand-800 hover:underline cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    رفتن به سند
                  </button>
                </div>
                {activeBatch && issuance.loaded && !issuance.original && issuance.inProduction && (
                  <div className="flex items-center">
                    <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                      <Info className="w-3.5 h-3.5" aria-hidden="true" />
                      پیش‌نمایش؛ نسخهٔ تحویلی به تولید فقط با چاپ کنترل‌شده تهیه می‌شود
                    </span>
                  </div>
                )}
              </div>

              {fitStatus.state === 'UNFITTABLE' && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-800 rounded-lg px-3 py-2 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  محتوای صفحه {toPersianDigits(fitStatus.pageNumbers.join('، '))} در کادر A4 جا نمی‌شود و چاپ مسدود
                  است. متن ردیف یا عنوان را کوتاه کنید.
                </div>
              )}

              {selection?.kind === 'MBR' && activeMbr && (
                <MbrStatusRow
                  mbr={activeMbr}
                  draftSaveState={catalog.draftSaveState}
                  onRetrySave={catalog.retryDraftSave}
                  onResolveConflict={catalog.resolveDraftConflict}
                  showHistory={showMbrHistory}
                  auditHref={can('audit.view') ? routeHash({ view: 'AUDIT', params: { record: `${activeMbr.code} v${activeMbr.version}` } }) : undefined}
                />
              )}

              {activeBatch && (
                <div className="space-y-2.5">
                  <LifecycleStepper stretch steps={batchLifecycle(activeBatch, issuance.loaded ? issuance.copies : null)} />
                  <BatchOpenActions key={activeBatch.id} actions={documentLoading ? [] : ws.batchActions}
                    complaints={ws.mayOpen('COMPLAINTS') ? activeComplaints : []}
                    onComplaint={id => ws.showRecord('COMPLAINTS', id)}
                    loading={documentLoading || !issuance.loaded}
                    loadError={!issuance.loaded && !!issuance.error} onRetry={() => void issuance.load()} />
                  {/* Status of the batch: lots, hand-over, deviation, QA decision, complaints, retention, yield; one row, fixed order */}
                  <div className="flex flex-wrap items-center gap-2 text-xs empty:hidden">
                  {/* Pellet lot, packaging and blend details as chips that open on click, so the document stays in view */}
                  {activeBatch.lotGroupNo && (
                    <span className="chip chip-neutral">
                      لات {toPersianDigits(activeBatch.lotIndex ?? 0)} از {toPersianDigits(activeBatch.lotCount ?? 0)}،
                      <span dir="ltr" className="font-mono-num font-bold">
                        {activeBatch.lotGroupNo}
                      </span>
                    </span>
                  )}
                  {activeBatch.mixedLots && activeBatch.mixedLots.length > 0 && (
                    <ChipPopover
                      title="لات‌های مخلوط‌شده در این بچ بسته‌بندی"
                      panelClassName="absolute start-0 top-full shadow-lg p-2 min-w-56"
                      trigger={
                        <>
                          <Package className="w-3.5 h-3.5" aria-hidden="true" />
                          {toPersianDigits(activeBatch.mixedLots.length)} لات مخلوط، <span className="font-mono-num font-bold">{activeBatch.batchSize}</span>
                          <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        </>
                      }
                    >
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-600">
                            <th scope="col" className="pb-1 pe-4 text-start font-semibold">شماره بچ / لات</th>
                            <th scope="col" className="pb-1 text-end font-semibold">وزن</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeBatch.mixedLots.map((l) => (
                            <tr key={l.batchNo}>
                              <td className="py-0.5 pe-4 font-mono-num" dir="ltr">
                                {l.batchNo}
                              </td>
                              <td className="py-0.5 font-mono-num text-end" dir="ltr">
                                {l.weight} kg
                              </td>
                            </tr>
                          ))}
                          <tr className="border-t border-slate-200 font-bold">
                            <td className="pt-1 pe-4">جمع</td>
                            <td className="pt-1 font-mono-num text-end" dir="ltr">
                              {activeBatch.batchSize}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </ChipPopover>
                  )}
                  {activeBatch.isBlendBatch && (
                    <ChipPopover
                      title="جزئیات بچ مخلوطی"
                      panelClassName="absolute start-0 top-full shadow-lg p-2.5 w-72 space-y-1.5 text-slate-700"
                      trigger={
                        <>
                          <Blend className="w-3.5 h-3.5" aria-hidden="true" />
                          بچ مخلوطی
                          {activeBatch.blendSourceBatchNos?.length ? ` از ${toPersianDigits(activeBatch.blendSourceBatchNos.length)} بچ` : ''}
                          <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        </>
                      }
                    >
                      {activeBatch.blendSourceBatchNos?.length ? (
                        <div dir="ltr" className="font-mono-num font-bold text-start">
                          {activeBatch.blendSourceBatchNos.join(' · ')}
                        </div>
                      ) : null}
                      <p>برگه بچ شیت خالی چاپ می‌شود؛ فرم تولید (فهرست بچ‌ها) پیوست بچ‌رکورد چاپی است.</p>
                    </ChipPopover>
                  )}
                  {/* Recorded at the hand-over of the paper record (TEM-QA-SOP-022) */}
                  {activeBatch.returnCheck && (
                    <span className="chip chip-success" title={`ثبت: ${activeBatch.returnCheck.byName}`}>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      تطبیق چشمی، {activeBatch.returnCheck.returnDateFa}
                    </span>
                  )}
                  {activeBatch.hasDeviation && (
                    <span className="chip chip-warning" title={activeBatch.deviationDescription}>
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      انحراف
                      {activeBatch.deviationFormNo && (
                        <span className="font-mono-num" dir="ltr">
                          {activeBatch.deviationFormNo}
                        </span>
                      )}
                    </span>
                  )}
                  {activeBatch.qaReview && (
                    <span
                      className={`chip ${
                        activeBatch.qaReview.status === 'ACCEPTED'
                          ? 'chip-success'
                          : activeBatch.qaReview.status === 'REJECTED'
                            ? 'chip-danger'
                            : 'chip-warning'
                      }`}
                      title={
                        activeBatch.qaReview.decidedBy
                          ? `${activeBatch.qaReview.decidedBy}، ${isoFa(activeBatch.qaReview.decidedAtIso)} — ${activeBatch.qaReview.note ?? ''}`
                          : 'تا تصمیم مدیر تضمین کیفیت یا معاونت کیفیت، بچ بایگانی نمی‌شود'
                      }
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {QA_REVIEW_STATE_FA[activeBatch.qaReview.status]}
                      {activeBatch.qaReview.reprocessBatchNo && (
                        <span className="font-mono-num" dir="ltr">
                          → {activeBatch.qaReview.reprocessBatchNo}
                        </span>
                      )}
                    </span>
                  )}
                  {activeComplaints.length > 0 && ws.mayOpen('COMPLAINTS') && (
                    <button
                      type="button"
                      className="chip chip-warning cursor-pointer"
                      title="شکایات مشتری این بچ"
                      onClick={() => {
                        navigate((p) => goTo(p, 'COMPLAINTS', { batch: activeBatch.batchNo }));
                        window.scrollTo({ top: 0 });
                      }}
                    >
                      <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden="true" />
                      شکایت ({toPersianDigits(activeComplaints.length)})
                    </button>
                  )}
                  {/* The batch from issue to destruction, from its own dates (domain/recordTimeline); on a phone it opens in the row, full width */}
                  <ChipPopover
                    fullWidthOnMobile
                    title="مراحل این بچ از صدور تا امحا"
                    panelClassName="sm:absolute start-0 top-full sm:shadow-lg p-3 sm:w-80 max-h-[60vh] overflow-y-auto text-sm"
                    trigger={
                      <>
                        <History className="w-3.5 h-3.5" aria-hidden="true" />
                        سوابق بچ
                        <ChevronDown className="w-3 h-3" aria-hidden="true" />
                      </>
                    }
                  >
                    <Timeline events={batchTimeline(activeBatch, issuance.loaded ? issuance.copies : [], Math.floor(Date.now() / 86_400_000))} />
                  </ChipPopover>
                  {can('audit.view') && (
                    <a href={routeHash({ view: 'AUDIT', params: { record: activeBatch.batchNo } })} className="chip chip-neutral hover:bg-slate-200" title="همهٔ رویدادهای ثبت‌شده برای این بچ">
                      <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />
                      سابقهٔ ممیزی
                    </a>
                  )}
                  {activeRetention && (activeBatch.expiryDateFa || activeRetention.state !== 'NOT_ARCHIVED') && (
                    <span
                      className={`chip ${
                        activeRetention.state === 'DUE' ? 'chip-danger' : activeRetention.state === 'NO_EXPIRY' ? 'chip-warning' : 'chip-neutral'
                      }`}
                      title={
                        activeBatch.destruction
                          ? `صورتجلسه ${activeBatch.destruction.reference}، ${activeBatch.destruction.byName}${activeBatch.destruction.note ? ` — ${activeBatch.destruction.note}` : ''}`
                          : 'بچ‌رکورد بایگانی‌شده تا یک سال پس از انقضای محصول نگهداری می‌شود (TEM-QA-SOP-022)'
                      }
                    >
                      <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                      {activeBatch.destruction
                        ? `امحاشده، ${activeBatch.destruction.dateFa}`
                        : activeBatch.expiryDateFa
                          ? `انقضا ${activeBatch.expiryDateFa}، ${activeRetention.state === 'DUE' ? 'سررسید امحا' : 'امحا'} ${activeRetention.dueDateFa}`
                          : RETENTION_STATE_FA[activeRetention.state]}
                    </span>
                  )}
                  {activeBatch.yieldPercent !== undefined && (
                    <span className={`chip ${activeBatch.yieldStatus && activeBatch.yieldStatus !== 'IN_RANGE' ? 'chip-warning' : 'chip-neutral'}`}>
                      راندمان <span className="font-mono-num font-bold">{toPersianDigits(activeBatch.yieldPercent)}٪</span>
                      {activeBatch.yieldStatus && `، ${YIELD_STATUS_FA[activeBatch.yieldStatus]}`}
                    </span>
                  )}
                  </div>
                </div>
              )}

              {activeBatch?.isReprocessBatch && (
                <div
                  className={`text-xs px-3 py-2 rounded-lg border ${
                    pendingReprocess ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <span className="font-bold">بچ ری‌پروسس</span> از بچ مادر{' '}
                  <span className="font-mono-num font-bold">{activeBatch.parentBatchNo}</span>
                  {activeBatch.parentOutsideSystem && ' (صادرشده پیش از نرم‌افزار)'} — علت: {activeBatch.reprocessReason || '—'}
                  {activeBatch.reprocessApproval &&
                    (pendingReprocess
                      ? ` — در انتظار تأیید مدیر تضمین کیفیت (درخواست: ${activeBatch.reprocessApproval.requestedBy}). تا تأیید قابل چاپ نیست.`
                      : ` — تأیید: ${activeBatch.reprocessApproval.approvedBy ?? '—'}`)}
                </div>
              )}
              {activeBatch && !pendingReprocess && (
                <IssuancePanel
                  key={activeBatch.id}
                  issuance={issuance}
                  batchId={activeBatch.id}
                  canRender={fitStatus.state === 'FITTED' && !documentLoading}
                  settled={activeBatch.status === 'ARCHIVED' || !!activeBatch.destruction}
                  highlightOpen={awaitsArchive(activeBatch)}
                  onReconcile={() => setIsReconciling(true)}
                />
              )}
            </div>

            <DocumentStickyBar
              watch={toolbarRef}
              title={activeDocument.nameFa}
              reference={activeBatch ? activeBatch.batchNo : `${activeDocument.code} · MBR v${activeDocument.mbrVersion}`}
              pageCount={pagination.totalPages}
              documentId={activeDocument.id}
              onJump={jumpToPage}
              action={primaryAction}
            />

            {/* On a wide screen the draft editor sits beside the printed page, which shows each change as it is made */}
            {compactEditing && (
              <div className="no-print sticky top-16 z-[21] flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-2" role="group" aria-label="نمای پیش‌نویس">
                <button type="button" className={`btn flex-1 ${compactPane === 'editor' ? 'btn-primary' : 'btn-secondary'}`}
                  aria-controls="draft-editor" aria-pressed={compactPane === 'editor'} onClick={() => setCompactPane('editor')}>
                  ویرایش
                </button>
                <button type="button" className={`btn flex-1 ${compactPane === 'preview' ? 'btn-primary' : 'btn-secondary'}`}
                  aria-controls="bpr-preview" aria-pressed={compactPane === 'preview'} onClick={() => setCompactPane('preview')}>
                  پیش‌نمایش سند
                </button>
              </div>
            )}
            <div ref={splitRef} className={editorBeside ? 'flex flex-1 min-h-0 items-start' : 'contents'}>
            {/* Collapsible Interactive BOM & Manufacturing Steps Editor */}
            {/* The editor opens on the draft's loaded recipe, never on a summary */}
            {isEditorOpen && isDraftSelected && !documentLoading && (
              <div
                id="draft-editor"
                style={editorBeside ? { width: `${splitPct}%` } : undefined}
                className={
                  editorBeside
                    ? 'scroll-mt-16 sticky top-16 z-[25] shrink-0 h-[calc(100vh-4rem)] overflow-y-auto [scrollbar-gutter:stable] bg-white'
                    : compactEditing && compactPane === 'preview' ? 'hidden' : 'scroll-mt-44 max-xl:[&_[role=toolbar]]:top-44'
                }
              >
              <Suspense fallback={null}>
                <BprEditorDrawer
                  product={activeDocument}
                  pagination={pagination}
                  onUpdateProduct={handleUpdateDraftMbr}
                  onClose={() => setIsEditorOpen(false)}
                  focus={editorFocus}
                  baseline={draftBaseline}
                  baselineLabel={draftBaseMbr ? `v${draftBaseMbr.version}` : undefined}
                  layout={editorBeside ? 'panel' : 'bar'}
                  onOpenStep={setEditingStepId}
                  saveStatus={<DraftSaveStatus state={catalog.draftSaveState} onRetry={catalog.retryDraftSave} />}
                  loadExtraFormSources={loadExtraFormSources}
                />
              </Suspense>
              </div>
            )}
            {editorBeside && isEditorOpen && isDraftSelected && !documentLoading && (
              <SplitResizer
                containerRef={splitRef}
                editorSide="right"
                value={splitPct}
                onChange={setSplitPct}
                onReset={resetSplitPct}
                className="no-print sticky top-16 h-[calc(100vh-4rem)] bg-slate-100/70"
              />
            )}

            {/* A4 preview (blank print-ready forms, digitalMode off) with the page navigator */}
            <section id="bpr-preview" className={`bpr-preview-area flex-1 min-h-0 scroll-mt-28 lg:scroll-mt-16 ${editorBeside ? 'min-w-0' : ''} ${compactEditing && compactPane === 'editor' ? 'hidden' : 'flex'}`} aria-label="پیش‌نمایش سند">
              {/* Focusable so the keyboard can scroll it (WCAG 2.1.1); named by the section */}
              <div tabIndex={0} className="print-container flex-1 min-w-0 overflow-x-auto py-8 px-4 bg-slate-200/70 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600">
                {activeDocument.isSpecimen && !documentLoading && (
                  <p className="no-print mx-auto mb-4 flex w-fit max-w-full items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    نسخهٔ نمونه — غیرقابل استفاده در تولید
                  </p>
                )}
                {narrowPreview && (
                  <div className="no-print md:hidden flex items-center justify-center gap-2 mb-3 text-xs" role="group" aria-label="اندازهٔ پیش‌نمایش">
                    <button type="button" aria-pressed={phoneFit} onClick={() => setPhoneFit(true)} className={`btn btn-sm ${phoneFit ? 'btn-primary' : 'btn-secondary'}`}>
                      هم‌عرض صفحه
                    </button>
                    <button type="button" aria-pressed={!phoneFit} onClick={() => setPhoneFit(false)} className={`btn btn-sm ${!phoneFit ? 'btn-primary' : 'btn-secondary'}`}>
                      اندازهٔ واقعی
                    </button>
                  </div>
                )}
                <div ref={previewBoxRef} aria-hidden="true" className="h-0" />
                {documentLoading && (
                  <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-24 text-sm text-slate-600">
                    <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none text-brand-800" aria-hidden="true" />
                    {activeBatch ? `در حال بارگذاری بچ ${activeBatch.batchNo}…` : `در حال بارگذاری MBR ${activeMbr?.code ?? ''} v${activeMbr?.version ?? ''}…`}
                  </div>
                )}
                {/* A draft's page opens its editor at what was clicked: the row (BOM, step) or the page's tab, as in the Word import */}
                <ScaledPages
                  className={`bpr-preview-zoom ${isDraftSelected ? 'import-editable' : ''}`}
                  zoom={effectiveZoom}
                  hidden={documentLoading}
                  onClick={isDraftSelected && !documentLoading ? (e) => {
                    if (!editorBeside && typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) return;
                    const target = e.target as HTMLElement;
                    if (!target.closest('.a4-page') || target.closest('a, button')) return;
                    setCompactPane('editor');
                    openEditorAt(e);
                  } : undefined}
                >
                  {renderedPages}
                </ScaledPages>
              </div>
              <PageNavigator
                product={activeDocument}
                pages={pagination.pages}
                tocEntries={pagination.tocEntries}
                onJump={jumpToPage}
                // The size the page is shown at, fitted or chosen; choosing one ends the fitting
                zoom={effectiveZoom}
                onZoom={(z) => {
                  setPhoneFit(false);
                  setPreviewZoom(z);
                }}
              />
            </section>
            </div>
            {probe}
            </>
            )}
          </div>
        </div>
  );
}
