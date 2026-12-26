import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { preloadViews } from '../lazyViews';
import { useAuth } from '../auth/AuthContext';
import { AppView } from '../components/AppHeader';
import { buildBatchTree, pathTo } from '../domain/batchTree';
import { baseProductOf, buildProductFamilies, lineFamilies, methodsByProduct as methodsOfProducts, motherOfPackaging as motherIn, newProductInput, otherLineMatches as otherLineFamilies, packagingByProduct as packagingOfProducts, productionUnitCards as productUnitCards, type ProductFamily } from '../domain/productFamilies';
import type { SearchSources } from '../domain/globalSearch';
import { routeHash } from '../domain/route';
import { accessOf } from '../domain/access';
import { pageSection, type SectionPage } from '../domain/sections';
import { goTo, initialPlace, openInWorkspace, openRecord, Place, RecordView, Records, Selection, withParams } from '../domain/navigation';
import { ReportParamsPatch } from '../domain/reportParams';
import { searchTerms } from '../utils/search';
import { complaintsOfBatch } from '../domain/complaint';
import { useWideScreen } from '../hooks/useWideScreen';
import { DEFAULT_QUALITY_ALERT_DAYS } from '../domain/qualityAlerts';
import { sopValidity } from '../domain/formCodes';
import { retentionOf } from '../domain/retention';
import { PRODUCTION_UNITS, unitsOf } from '../data/mockProducts';
import { buildMbrPreviewDocument, createBlankMbrTemplate } from '../domain/mbr';
import { applyPreviewEdits, editorTargetOf, editorTargetOfRef, EditorTarget } from '../domain/importDraft';
import { ChangeRequest } from '../domain/changeRequest';
import { reprocessMethodsFor } from '../domain/reprocess';
import { blendMethodsFor } from '../domain/blend';
import { recipeProblems } from '../domain/recipe';
import { buildInbox } from '../domain/inbox';
import { bypassesSegregation, divisionsOf } from '../domain/permissions';
import { useBatchIssuance } from '../hooks/useBatchIssuance';
import { useFittedPagination } from '../hooks/useFittedPagination';
import { useIssuanceData } from '../hooks/useIssuanceData';
import { useAddressSync } from '../hooks/useAddressSync';
import { documentActions } from '../workspace/documentActions';
import { Catalog, CatalogStore } from '../state/useCatalog';
import { BprProduct, Division, isLandscapePage, MasterBatchRecord, ProductionUnitId } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { scrollBehavior } from '../utils/motion';
import { changeScreen } from '../utils/screenTransition';
import { extraFormSources } from '../domain/extraForm';

type AppViewMode = AppView;

/** A record named by the old query-string links (?batchId= / ?mbrId=), if it still exists */
function selectionFromQuery(store: CatalogStore): Selection | null {
  const params = new URLSearchParams(window.location.search);
  const batchId = params.get('batchId');
  const mbrId = params.get('mbrId');
  if (batchId && store.batches.some((b) => b.id === batchId)) return { kind: 'BATCH', id: batchId };
  if (mbrId && store.mbrs.some((m) => m.id === mbrId)) return { kind: 'MBR', id: mbrId };
  return null;
}

const EMPTY_DOCUMENT: BprProduct = buildMbrPreviewDocument(createBlankMbrTemplate());
/** Recipe and form content of a batch whose full record is still loading */
const BLANK_CONTENT = {
  bomItems: [],
  manufacturingSteps: [],
  packagingMaterials: [],
  ipqcTests: [],
  reconciliationRows: [],
  finalPackContainers: [],
  digitalData: EMPTY_DOCUMENT.digitalData,
} satisfies Partial<BprProduct>;

/** Loads the catalog from the server, then shows the workspace */
type DerivedKind = 'REPROCESS' | 'BLEND';

/**
 * The batch-record workspace's state and what follows from it: where the user is (screen, record,
 * open dialog, filters, kept in the address), the open document and its pages, the products of
 * the line, the open dialogs and the actions on the open document. App.tsx and the workspace's
 * parts (LineWorkspace, WorkspaceDialogs) read it; nothing here renders.
 */
export function useWorkspace(catalog: Catalog, store: CatalogStore, shownDivision: Division | null = null) {
  const { user, can, logout } = useAuth();
  const { mbrs, batches } = store;
  // The production lines of the user's divisions (the role matrix), the server sending only their
  // records; for a user of both, those of the division chosen in the header (the store is narrowed
  // to them already, App.tsx)
  const visibleUnits = useMemo(
    () => (shownDivision ? unitsOf([shownDivision]) : user?.permissions ? unitsOf(divisionsOf(user.permissions)) : PRODUCTION_UNITS),
    [shownDivision, user?.permissions]
  );
  const [issueDialogMbrId, setIssueDialogMbrId] = useState<string | null>(null);
  const [signatureRequest, setSignatureRequest] = useState<{
    meaning: string;
    sign: (password: string) => Promise<unknown>;
  } | null>(null);
  const [isHeaderDialogOpen, setIsHeaderDialogOpen] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  /** Home page, screens, inbox and registers of this account (domain/access.ts) */
  const access = accessOf(can);
  const homeView: AppViewMode = access.home;
  /** Where the user is: screen, record shown, open register record, report tab, filters (domain/navigation.ts) */
  const [place, setPlaceState] = useState<Place>(() =>
    initialPlace(homeView, store.mbrs.length > 0 ? selectionFromQuery(store) : null)
  );
  const placeRef = useRef(place);
  placeRef.current = place;
  // A screen the user may not open (the role matrix) is never shown: the place stays as it is.
  // Moving to another screen plays the screen transition (utils/screenTransition.ts).
  const setPlace = useCallback(
    (change: Place | ((p: Place) => Place)) => {
      const apply = () =>
        setPlaceState((p) => {
          const next = typeof change === 'function' ? change(p) : change;
          return access.mayOpen(next.view) ? next : p;
        });
      const from = placeRef.current.view;
      const to = (typeof change === 'function' ? change(placeRef.current) : change).view;
      if (to === from || !access.mayOpen(to)) apply();
      else changeScreen(apply);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can]
  );
  const currentView = place.view;
  const selection = place.selection;
  /** The document toolbar; the compact sticky bar takes over once it has scrolled away */
  const toolbarRef = useRef<HTMLDivElement>(null);
  /**
   * Moves to another place. The Word import keeps its files and edits while the user is elsewhere
   * (it stays mounted once opened), so leaving it asks nothing; closing the tab still does.
   */
  const navigate = (change: (p: Place) => Place) => setPlace(change);
  /** The Word import was opened: it stays mounted, hidden on other pages */
  const [importOpened, setImportOpened] = useState(false);
  useEffect(() => {
    if (currentView === 'IMPORT') setImportOpened(true);
  }, [currentView]);
  const setCurrentView = (next: AppViewMode) => navigate((p) => goTo(p, next));
  const setSelection = (next: Selection | null) => setPlace((p) => ({ ...p, selection: next }));
  const setOpen = (view: RecordView) => (id: string | null) => setPlace((p) => ({ ...p, open: { ...p.open, [view]: id } }));
  /** Shows a batch or an MBR version in the workspace (not in the editor), from the top of the page */
  const showInWorkspace = (next: Selection) => {
    navigate((p) => openInWorkspace(p, next));
    setIsEditorOpen(false);
    window.scrollTo({ top: 0 });
  };
  /** Opens a complaint or change request over its register, from the top of the page */
  const showRecord = (view: RecordView, id: string) => {
    navigate((p) => openRecord(p, view, id));
    window.scrollTo({ top: 0 });
  };
  // Complaints register opened from a batch page shows that batch's complaints
  const [searchOpen, setSearchOpen] = useState(false);
  /** Complaint and change request whose dialog is open; part of the address */
  const { COMPLAINTS: openComplaintId, CHANGE_REQUESTS: openRequestId } = place.open;
  const setOpenComplaintId = setOpen('COMPLAINTS');
  const setOpenRequestId = setOpen('CHANGE_REQUESTS');
  const [sidebarSearch, setSidebarSearch] = useState<string>('');
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  /** Where the draft editor opens: the tab (and row) of what was clicked on a page; a new `seq` goes there again */
  const [editorFocus, setEditorFocus] = useState<(EditorTarget & { seq: number; focusInput?: boolean }) | undefined>(undefined);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  // Phones: the A4 preview fits the width (the page navigator with its zoom is not shown there)
  const [previewBoxWidth, setPreviewBoxWidth] = useState<number | null>(null);
  const previewBoxObserver = useRef<ResizeObserver | null>(null);
  /** Measures the width the preview has, from a marker at its top (the preview mounts with the workspace) */
  const previewBoxRef = useCallback((el: HTMLDivElement | null) => {
    previewBoxObserver.current?.disconnect();
    previewBoxObserver.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setPreviewBoxWidth(entry.contentRect.width));
    ro.observe(el);
    previewBoxObserver.current = ro;
  }, []);
  const [phoneFit, setPhoneFit] = useState(true);
  const wideScreen = useWideScreen();
  /** The step open in the draft editor, marked on the printed page */
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  /** Phones and narrow windows (below lg): the product list folds away while a record is open */
  const [productListOpen, setProductListOpen] = useState(false);
  // Choosing a record (or opening one from an address) folds the list again
  useEffect(() => setProductListOpen(false), [selection]);
  // Another record opened (from the product list, a version, the search, the inbox or the address):
  // it is shown from its first page, not at the place the previous one was scrolled to
  const selectionKey = selection ? `${selection.kind}:${selection.id}` : '';
  const shownKey = useRef(selectionKey);
  useEffect(() => {
    if (currentView === 'LINE_WORKSPACE' && selectionKey && selectionKey !== shownKey.current) window.scrollTo({ top: 0 });
    shownKey.current = selectionKey;
  }, [selectionKey, currentView]);
  const [showMbrHistory, setShowMbrHistory] = useState(false);
  const [reasonDialog, setReasonDialog] = useState<'NEW_VERSION' | 'RETURN_TO_DRAFT' | null>(null);
  const [isReprintDialogOpen, setIsReprintDialogOpen] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [isReturnCheckOpen, setIsReturnCheckOpen] = useState(false);
  const [isQaReviewOpen, setIsQaReviewOpen] = useState(false);
  const [retentionDialog, setRetentionDialog] = useState<'ARCHIVE' | 'EXPIRY' | 'DESTRUCTION' | null>(null);
  const [discardMbrId, setDiscardMbrId] = useState<string | null>(null);
  /** Production line a new product is being defined in (picking its create request) */
  const [newProductUnitId, setNewProductUnitId] = useState<ProductionUnitId | null>(null);
  /** New product dialog: request picked on the register page, and the product a reprocess ('R:id') or blending ('B:id') method is for */
  const [newProductRequestId, setNewProductRequestId] = useState<string | undefined>();
  const [newProductDerivedOf, setNewProductDerivedOf] = useState('');
  const reportsTab = place.reportsTab;
  /** Filters and sort of each screen, kept in its address (domain/reportParams.ts) */
  const listParamsOf = (view: AppView) => place.params[view] ?? {};
  const paramsOf = (view: AppView) => (patch: ReportParamsPatch) => setPlace((p) => withParams(p, view, patch));
  const sortParamOf = (view: AppView) => (value: string | null) => paramsOf(view)({ sort: value });
  const statusParamOf = (view: AppView) => (value: string | null) => paramsOf(view)({ status: value });
  /** Alert limits of the quality registers (administrator's setting) */
  const qualityAlertDays = catalog.store?.qualityAlertDays ?? DEFAULT_QUALITY_ALERT_DAYS;
  const reportParams = listParamsOf('STATISTICS_DASHBOARD');
  const onReportParams = useCallback((patch: ReportParamsPatch) => setPlace((p) => withParams(p, 'STATISTICS_DASHBOARD', patch)), []);
  const dashboardParams = listParamsOf('DASHBOARD');
  const onDashboardParams = useCallback((patch: ReportParamsPatch) => setPlace((p) => withParams(p, 'DASHBOARD', patch)), []);
  /** Parent batch a reprocess batch is being requested for */
  const [reprocessParentId, setReprocessParentId] = useState<string | null>(null);
  const [rejectReprocessId, setRejectReprocessId] = useState<string | null>(null);
  /** Administrator: product being moved to another production line */
  const [moveLineMbrId, setMoveLineMbrId] = useState<string | null>(null);
  const [renameMbrId, setRenameMbrId] = useState<string | null>(null);
  /** Administrator: product being deleted completely */
  /** Reprocess or blending method a batch is being issued from (parent picked in the dialog) */
  const [derivedIssueMbrId, setDerivedIssueMbrId] = useState<string | null>(null);
  /** Batch whose product a blended batch is being issued for */
  const [blendParentId, setBlendParentId] = useState<string | null>(null);
  /** Word import opened to load the reprocess or blending method of this product */
  const [importPreset, setImportPreset] = useState<{ reprocessOfProductId?: string; blendOfProductId?: string } | undefined>();
  /** Product whose reprocess or blending method is being requested (form F.07.00) */
  const [derivedRequestFor, setDerivedRequestFor] = useState<{ productId: string; kind: DerivedKind } | null>(null);
  useEffect(() => {
    if (currentView !== 'IMPORT') setImportPreset(undefined);
  }, [currentView]);

  // The open controlled copies (inbox, dashboard) and each batch's first print (hooks/useIssuanceData.ts)
  const { activeIssuances, issuancesError, loadActiveIssuances, prints } = useIssuanceData({
    watchActive: currentView === 'UNITS_PORTAL' || currentView === 'DASHBOARD',
    mbrs,
    batches,
    catalogLoads: catalog.loads,
  });
  const [inboxRefreshing, setInboxRefreshing] = useState(false);
  const shownBatchIds = useMemo(() => new Set(batches.map((b) => b.id)), [batches]);
  const inboxSections = useMemo(
    () =>
      buildInbox({
        mbrs,
        batches,
        // Copies of the batches shown (the server sends those of every line of the user's divisions)
        issuances: (activeIssuances ?? []).filter((i) => shownBatchIds.has(i.batchId)),
        complaints: store.complaints,
        changeRequests: store.changeRequests,
        userId: user?.id ?? '',
        roles: user?.roles,
        can,
        selfApproval: bypassesSegregation(user?.roles),
      }),
    [mbrs, batches, shownBatchIds, activeIssuances, store.complaints, store.changeRequests, user?.id, user?.roles, can]
  );
  const inboxCount = inboxSections
    .filter((sec) => sec.id !== 'WAITING_ON_OTHERS')
    .reduce((n, sec) => n + sec.items.length, 0);

  // The open record was removed (a reload, a deletion): back to choosing one, never to a batch
  // picked for the user. Nothing open and an old ?batchId= / ?mbrId= link: that record.
  useEffect(() => {
    if (mbrs.length === 0) return;
    if (!selection) {
      const fromQuery = selectionFromQuery(store);
      if (fromQuery) setSelection(fromQuery);
      return;
    }
    const exists = selection.kind === 'BATCH' ? batches.some((b) => b.id === selection.id) : mbrs.some((m) => m.id === selection.id);
    if (!exists) setSelection(null);
  }, [selection, mbrs, batches, store]);

  const activeBatch =
    selection?.kind === 'BATCH' ? batches.find((b) => b.id === selection.id) : undefined;
  // The catalog lists batches without their content; the open batch is loaded in full
  const loadBatch = catalog.loadBatch;
  useEffect(() => {
    if (activeBatch?.summary) void loadBatch(activeBatch.id).catch(() => undefined);
  }, [activeBatch?.id, activeBatch?.summary, loadBatch]);
  const activeMbr =
    selection?.kind === 'MBR'
      ? mbrs.find((m) => m.id === selection.id)
      : mbrs.find((m) => m.id === activeBatch?.mbrId);
  // The open document's content is still loading (a batch or an MBR version listed as a summary)
  const documentLoading = !!activeBatch?.summary || (selection?.kind === 'MBR' && !!activeMbr?.summary);

  // The document rendered and printed: the batch itself, or a SPECIMEN preview of the MBR.
  // With an empty catalog a blank specimen keeps the layout hooks valid.
  const currentFormCodes = catalog.store?.formCodes;
  // The administrator is warned before the SOP revision the records follow expires
  const sopNotice = (() => {
    const sop = catalog.store?.sopReference;
    if (!sop || !can('users.manage')) return undefined;
    const { daysLeft, warn } = sopValidity(sop, Math.floor(Date.now() / 86_400_000));
    if (!warn || daysLeft === null) return undefined;
    const settings = (
      <a href={routeHash({ view: 'SETTINGS', params: { tab: 'FORM_CODES' } })} className="underline underline-offset-2">
        تنظیمات سامانه
      </a>
    );
    return daysLeft < 0 ? (
      <>
        اعتبار روش اجرایی {sop.code} در {sop.validUntilFa} به پایان رسیده است؛ بازنگری روش اجرایی را پیگیری و کد فرم‌ها را در «{settings}» به‌روز کنید.
      </>
    ) : (
      <>
        {toPersianDigits(daysLeft)} روز تا پایان اعتبار روش اجرایی {sop.code} ({sop.validUntilFa}) مانده است؛ بازنگری را پیگیری و کد فرم‌ها را در «{settings}» به‌روز کنید.
      </>
    );
  })();
  const activeDocument: BprProduct = useMemo(() => {
    const doc = (() => {
      // While its content loads, the batch shows its header over an empty document
      if (activeBatch?.summary) return { ...EMPTY_DOCUMENT, ...activeBatch, ...BLANK_CONTENT };
      if (activeBatch) return activeBatch;
      const mbr = activeMbr ?? mbrs[0];
      if (!mbr) return EMPTY_DOCUMENT;
      // While its recipe loads, the version shows its header over an empty document
      return buildMbrPreviewDocument(mbr.summary ? { ...mbr, ...BLANK_CONTENT } : mbr);
    })();
    // An issued batch prints the codes it was issued with; anything else the current list
    return doc.formCodes || !currentFormCodes ? doc : { ...doc, formCodes: currentFormCodes };
  }, [activeBatch, activeMbr, mbrs, currentFormCodes]);

  /** The production line chosen while nothing is open; with a record open, its line */
  const [pickedLine, setPickedLine] = useState<ProductionUnitId | null>(null);
  const shownLine = selection ? activeDocument.unitId : pickedLine ?? activeDocument.unitId;
  // A line outside the user's divisions is never the one shown: the first of theirs instead
  const activeLineId: ProductionUnitId =
    visibleUnits.some((u) => u.id === shownLine) || !visibleUnits.length ? shownLine : visibleUnits[0].id;
  const activeLineInfo = useMemo(
    () => PRODUCTION_UNITS.find((u) => u.id === activeLineId) || PRODUCTION_UNITS[0],
    [activeLineId]
  );

  // Pagination measured against the real rendered pages (no silent clipping); debounced while typing in the draft editor
  const fitDebounceMs = isEditorOpen && selection?.kind === 'MBR' && activeMbr?.status === 'DRAFT' ? 350 : 0;
  const { pagination, fitStatus, probe } = useFittedPagination(activeDocument, { debounceMs: fitDebounceMs });
  /** Widest sheet of the record in CSS pixels (A4 portrait 794, landscape 1123); a narrower preview scales it to fit */
  const sheetWidth = pagination.pages.some((pg) => isLandscapePage(pg.pageType)) ? 1123 : 794;
  const narrowPreview = previewBoxWidth !== null && previewBoxWidth < 794;
  const effectiveZoom = narrowPreview && phoneFit ? Math.max(0.25, Math.floor((previewBoxWidth! / sheetWidth) * 100) / 100) : previewZoom;
  // Browser print / ad-hoc PDF only for SPECIMEN previews; batches print as controlled copies
  const canPrint =
    fitStatus.state === 'FITTED' && can('document.print') && mbrs.length > 0 && !!activeDocument.isSpecimen;

  // Products with their versions, batches, methods and packaging records (domain/productFamilies.ts)
  const productFamilies = useMemo(() => buildProductFamilies(mbrs, batches), [mbrs, batches]);
  // Summary of all 7 Production Units for the Entry Portal (صفحه ورود برنامه)
  const productionUnitCards = useMemo(() => productUnitCards(productFamilies, visibleUnits), [productFamilies, visibleUnits]);

  // What the app search covers
  const searchSources = useMemo<SearchSources>(
    () => ({
      batches,
      products: productFamilies.map((f) => f.latest),
      complaints: access.mayOpen('COMPLAINTS') ? catalog.store?.complaints : undefined,
      changeRequests: access.mayOpen('CHANGE_REQUESTS') ? catalog.store?.changeRequests : undefined,
      prints,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batches, productFamilies, catalog.store?.complaints, catalog.store?.changeRequests, prints, can]
  );

  // Screens loaded on first use are fetched in the background only if this user may open them
  useEffect(
    () =>
      preloadViews({
        mayOpen: access.mayOpen,
        canEditMbr: can('mbr.edit') || can('mbr.import'),
      }),
    [access.mayOpen, can]
  );

  // ---- Address of the screen (domain/navigation.ts turns the place into a route, route.ts into text) ----
  /** The records an address can name */
  const records = useMemo<Records>(
    () => ({ batches, mbrs, complaints: store.complaints, changeRequests: store.changeRequests }),
    [batches, mbrs, store.complaints, store.changeRequests]
  );
  /** Screens this account may open from an address (the rest are ignored) */
  const mayOpen = access.mayOpen;

  /** Opens a screen from the menu bar or the trail above a page's title */
  const openScreen = (view: AppView) => {
    setCurrentView(view);
    setOpenComplaintId(null);
    setOpenRequestId(null);
  };
  // The section of the screen shown and its other pages, above each page's title
  const section = pageSection(place, mayOpen);
  const sectionTrail = section && {
    section,
    onOpen: (page: SectionPage) =>
      page.reportsTab ? setPlace((p) => ({ ...goTo(p, 'STATISTICS_DASHBOARD', {}), reportsTab: page.reportsTab! })) : openScreen(page.view),
  };

  // The address bar and the screen in step, the tab's title, the new screen announced (hooks/useAddressSync.ts)
  const { screenAnnouncement, batchListOrigin } = useAddressSync({
    place,
    setPlace,
    records,
    homeView,
    mayOpen,
    // A record opened from an address is shown, not edited
    onRecordChange: () => setIsEditorOpen(false),
  });

  /** Reprocess / blending methods of each main product, shown inside its card */
  const methodsByProduct = useMemo(() => methodsOfProducts(productFamilies), [productFamilies]);
  // A pellet packaging record is listed inside its production record's card
  const packagingByProduct = useMemo(() => packagingOfProducts(productFamilies), [productFamilies]);
  const motherOfPackaging = useCallback((productId: string) => motherIn(packagingByProduct, productId), [packagingByProduct]);

  // Products belonging to the currently active Production Line (for Right Sidebar)
  const activeLineFamilies = useMemo(
    () => lineFamilies(productFamilies, activeLineId, sidebarSearch, methodsByProduct, packagingByProduct),
    [productFamilies, activeLineId, sidebarSearch, methodsByProduct, packagingByProduct]
  );
  // Nothing on this line: the products of the other lines that match
  const otherLineMatches = useMemo(
    () => otherLineFamilies(productFamilies, activeLineId, sidebarSearch, activeLineFamilies.length),
    [productFamilies, activeLineId, sidebarSearch, activeLineFamilies.length]
  );

  const selectFamily = (family: ProductFamily) => {
    setIsEditorOpen(false);
    if (family.batches[0]) {
      setSelection({ kind: 'BATCH', id: family.batches[0].id });
    } else {
      setSelection({ kind: 'MBR', id: (family.pending ?? family.latest).id });
    }
  };

  // Enter a production line (the inbox, the sidebar, the breadcrumb): its products are listed
  // and the user picks one; a batch is never opened for them (the address stays #/batches)
  const handleEnterProductionLine = (unitId: ProductionUnitId, family?: ProductFamily) => {
    setSidebarSearch('');
    setPickedLine(unitId);
    if (family) selectFamily(family);
    else setSelection(null);
    setCurrentView('LINE_WORKSPACE');
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  // Editor drawer edits the preview document; recipe and product fields go back into the draft
  const handleUpdateDraftMbr = (updater: (prev: BprProduct) => BprProduct) => {
    if (selection?.kind !== 'MBR') return;
    catalog.editDraft(selection.id, (draft) => applyPreviewEdits(draft, updater(buildMbrPreviewDocument(draft))));
  };

  // A new product (MBR v1 draft) is defined on an approved create request (form F.07.00)
  const handleCreateNewProductInLine = (unitId: ProductionUnitId = activeLineId, requestId?: string) => {
    setNewProductRequestId(requestId);
    setNewProductDerivedOf('');
    setNewProductUnitId(unitId);
  };

  const openDraft = (draft: MasterBatchRecord) => {
    setSelection({ kind: 'MBR', id: draft.id });
    setCurrentView('LINE_WORKSPACE');
    setIsEditorOpen(true);
    window.scrollTo({ top: 0 });
  };

  /** `derivedOf` 'R:<productId>' / 'B:<productId>': a reprocess / blending method of that product */
  const createProductOnRequest = async (request: ChangeRequest, lineId: ProductionUnitId, derivedOf = '') => {
    openDraft(await catalog.createProduct(newProductInput(request, lineId, productFamilies, mbrs, derivedOf)));
  };

  const openVersionOnRequest = async (productId: string, request: ChangeRequest) => {
    openDraft(await catalog.createDraftVersion(productId, request.id));
  };

  /** Production line named on a request ("تولید ۱"), else the active one */
  const unitOfRequest = (request: ChangeRequest): ProductionUnitId =>
    PRODUCTION_UNITS.find((u) => u.nameFa === request.requestingUnit.trim())?.id ?? activeLineId;

  const reprocessParent = reprocessParentId ? batches.find((b) => b.id === reprocessParentId) : undefined;
  const blendParent = blendParentId ? batches.find((b) => b.id === blendParentId) : undefined;
  const derivedIssueMbr = derivedIssueMbrId ? mbrs.find((m) => m.id === derivedIssueMbrId) : undefined;
  /** Effective methods of the same kind and product, the one it was opened from first */
  const derivedMethods = (method: MasterBatchRecord) => {
    const all = method.blendOfProductId
      ? blendMethodsFor(mbrs, method.blendOfProductId)
      : reprocessMethodsFor(mbrs, method.reprocessOfProductId ?? '');
    return [method, ...all.filter((m) => m.id !== method.id)];
  };

  const handleIssueBatch = async (header: Parameters<Catalog['issueBatch']>[1], choice?: { lotCount?: number }) => {
    if (!issueDialogMbrId) return;
    // Pellet production: the lots of the group are issued together; the first one opens
    const batch = choice?.lotCount
      ? (await catalog.issueLots(issueDialogMbrId, header, choice.lotCount))[0]
      : await catalog.issueBatch(issueDialogMbrId, header);
    openIssuedBatch(batch.id);
  };

  const openIssuedBatch = (batchId: string) => {
    setSelection({ kind: 'BATCH', id: batchId });
    setIssueDialogMbrId(null);
    setIsEditorOpen(false);
  };

  const handleJumpToPage = (pageNumber: number) => {
    document.getElementById(`bpr-page-${pageNumber}`)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  };

  /**
   * Print of the MBR specimen: the server makes the PDF (the controlled copies' engine, SPECIMEN
   * watermark, the fitted pages) and it opens in a new tab, whose PDF viewer prints and saves it.
   * Batches are printed only as controlled copies.
   */
  const handlePrint = async () => {
    if (isGeneratingPdf || !canPrint || !can('document.print') || !activeDocument.isSpecimen) return;
    // Opened by the click itself, so the browser does not block it; the PDF replaces this note
    const win = window.open('', '_blank');
    win?.document.write('<p style="font-family:system-ui,sans-serif;direction:rtl;padding:24px">در حال ساخت PDF نمونه…</p>');
    setIsGeneratingPdf(true);
    try {
      await catalog.openSpecimenPdf(activeDocument.mbrId, win);
    } catch {
      win?.close(); // the page-level notice says why
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const activeFamily = selection ? productFamilies.find((f) => f.productId === activeDocument.productId) : undefined;
  /** Card of the open document: the product itself, or the product of its method / packaging record */
  const activeCardId = activeFamily
    ? motherOfPackaging(activeFamily.productId) ?? (baseProductOf(activeFamily.latest) || activeFamily.productId)
    : undefined;
  const cardFamily = productFamilies.find((f) => f.productId === activeCardId);
  // One sidebar card is open at a time: the card of the open document opens by itself and the
  // others close; + opens another card the same way, − closes it
  const [openProducts, setOpenProducts] = useState<Set<string>>(() => new Set());
  /** The listed card of the open document (a method whose product is on another line is its own card) */
  const shownCardId =
    activeCardId && activeFamily && !activeLineFamilies.some((f) => f.productId === activeCardId) && activeLineFamilies.some((f) => f.productId === activeFamily.productId)
      ? activeFamily.productId
      : activeCardId;
  useEffect(() => {
    if (shownCardId) setOpenProducts((prev) => (prev.size === 1 && prev.has(shownCardId) ? prev : new Set([shownCardId])));
  }, [shownCardId]);
  // A search that narrows the line to one product opens that product, so its batches are in view
  useEffect(() => {
    if (!searchTerms(sidebarSearch).length || activeLineFamilies.length !== 1) return;
    const only = activeLineFamilies[0].productId;
    setOpenProducts((prev) => (prev.size === 1 && prev.has(only) ? prev : new Set([only])));
  }, [sidebarSearch, activeLineFamilies]);
  const toggleProductOpen = (productId: string) => setOpenProducts((prev) => (prev.has(productId) ? new Set() : new Set([productId])));
  /** Breadcrumb of the open batch: its lot group, lot, … as in the sidebar tree */
  const batchCrumbs = useMemo(() => {
    if (!activeBatch || !cardFamily) return [];
    const pack = packagingByProduct.get(cardFamily.productId);
    return pathTo(buildBatchTree(cardFamily.batches, pack?.batches), activeBatch.id);
  }, [activeBatch, cardFamily, packagingByProduct]);
  const isDraftSelected = selection?.kind === 'MBR' && activeMbr?.status === 'DRAFT' && can('mbr.edit');
  const editorBeside = wideScreen && isEditorOpen && isDraftSelected && !documentLoading;
  // The rows of the open step on the printed page are marked, and brought into view beside the editor
  useEffect(() => {
    const marked = document.querySelectorAll('.bpr-preview-zoom .editor-current');
    marked.forEach((el) => el.classList.remove('editor-current'));
    if (!editingStepId || !isEditorOpen) return;
    const rows = document.querySelectorAll<HTMLElement>(`.bpr-preview-zoom [data-edit-ref="step:${CSS.escape(editingStepId)}"]`);
    rows.forEach((el) => el.classList.add('editor-current'));
    if (editorBeside) rows[0]?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }, [editingStepId, isEditorOpen, editorBeside, pagination]);
  /** A click on a draft's page: the editor opens on the row clicked, or on the page's tab */
  const openEditorAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // Links and buttons on the page (the table of contents) keep their own action
    if (target.closest('a, button')) return;
    const pageEl = target.closest<HTMLElement>('.a4-page');
    const page = pageEl && pagination.pages.find((p) => p.pageNumber === Number(pageEl.dataset.pageNumber));
    if (!page) return;
    const ref = target.closest<HTMLElement>('[data-edit-ref]')?.dataset.editRef;
    const to = (ref && editorTargetOfRef(ref)) || editorTargetOf(page);
    setEditorFocus((cur) => ({ ...to, seq: (cur?.seq ?? 0) + 1, focusInput: true }));
    setIsEditorOpen(true);
    // The editor is above the pages: a row brings itself into view; a tab is brought here
    if (!to.rowId) requestAnimationFrame(() => document.getElementById('draft-editor')?.scrollIntoView({ block: 'start', behavior: scrollBehavior() }));
  };
  const issueDialogMbr = mbrs.find((m) => m.id === issueDialogMbrId);
  // MBR versions whose recipe the open version or an issue dialog reads (the catalog lists summaries)
  const reprocessMethods = reprocessParent ? reprocessMethodsFor(mbrs, reprocessParent.productId) : [];
  const derivedIssueMethods = derivedIssueMbr ? derivedMethods(derivedIssueMbr) : [];
  const loaded = (list: MasterBatchRecord[]) => list.every((m) => !m.summary);
  // The version in force of an open draft's product: the editor marks what the draft changes in it
  const draftBaseMbr =
    selection?.kind === 'MBR' && activeMbr?.status === 'DRAFT'
      ? mbrs.find((m) => m.productId === activeMbr.productId && m.status === 'EFFECTIVE')
      : undefined;
  const draftBaseline = useMemo(() => (draftBaseMbr && !draftBaseMbr.summary ? buildMbrPreviewDocument(draftBaseMbr) : undefined), [draftBaseMbr]);
  const mbrsToLoad = [
    ...(selection?.kind === 'MBR' && activeMbr ? [activeMbr] : []),
    ...(isEditorOpen && draftBaseMbr ? [draftBaseMbr] : []),
    ...(issueDialogMbr ? [issueDialogMbr] : []),
    ...reprocessMethods,
    ...derivedIssueMethods,
  ]
    .filter((m) => m.summary)
    .map((m) => m.id)
    .join(',');
  const loadMbr = catalog.loadMbr;
  useEffect(() => {
    for (const id of mbrsToLoad.split(',').filter(Boolean)) void loadMbr(id).catch(() => undefined);
  }, [mbrsToLoad, loadMbr]);
  /** Extra forms of the other products, to copy one into the open draft */
  const loadExtraFormSources = () => extraFormSources(mbrs, loadMbr, activeMbr?.productId);
  const discardTarget = mbrs.find((m) => m.id === discardMbrId && m.status === 'DRAFT');

  // Controlled copies of the open batch: they decide the batch's next action
  const issuance = useBatchIssuance(activeBatch, () => void catalog.reload());

  // Retention of the archived record (TEM-QA-SOP-022 note 10)
  const activeRetention = activeBatch ? retentionOf(activeBatch, Math.floor(Date.now() / 86_400_000)) : null;
  const activeComplaints = activeBatch ? complaintsOfBatch(catalog.store?.complaints ?? [], activeBatch.id) : [];
  // The toolbar's primary button and the «⋯» menu of the open document (workspace/documentActions.ts)
  const { batchActions, primaryAction, menuGroups: documentMenuGroups, pendingReprocess } = documentActions({
    batch: activeBatch,
    mbr: selection?.kind === 'MBR' ? activeMbr : undefined,
    mbrs,
    batches,
    issuance,
    fitted: fitStatus.state === 'FITTED' && !documentLoading,
    retention: activeRetention,
    user,
    can,
    draftSaving: !!activeMbr && catalog.isDraftPending(activeMbr.id),
    draftProblems: selection?.kind === 'MBR' && activeMbr?.status === 'DRAFT' && !documentLoading ? recipeProblems(activeMbr).length : 0,
    showMbrHistory,
    open: {
      sign: setSignatureRequest,
      returnCheck: () => setIsReturnCheckOpen(true),
      qaReview: () => setIsQaReviewOpen(true),
      reprocess: setReprocessParentId,
      rejectReprocess: setRejectReprocessId,
      blend: setBlendParentId,
      retention: setRetentionDialog,
      header: () => setIsHeaderDialogOpen(true),
      reconcile: () => setIsReconciling(true),
      reprint: () => setIsReprintDialogOpen(true),
      issue: setIssueDialogMbrId,
      derivedIssue: setDerivedIssueMbrId,
      version: (id) => showInWorkspace({ kind: 'MBR', id }),
      reason: setReasonDialog,
      discard: setDiscardMbrId,
      rename: setRenameMbrId,
      moveLine: setMoveLineMbrId,
      toggleHistory: () => setShowMbrHistory((v) => !v),
    },
    act: {
      approveReprocess: catalog.approveReprocess,
      submitMbr: async (reviewed, password) => {
        await catalog.submitMbr(reviewed, password);
        setIsEditorOpen(false);
      },
      approveMbr: catalog.approveMbr,
    },
  });


  return {
    catalog,
    store,
    user,
    can,
    logout,
    mbrs,
    batches,
    issueDialogMbrId,
    setIssueDialogMbrId,
    signatureRequest,
    setSignatureRequest,
    isHeaderDialogOpen,
    setIsHeaderDialogOpen,
    isChangingPassword,
    setIsChangingPassword,
    access,
    homeView,
    place,
    setPlace,
    currentView,
    selection,
    toolbarRef,
    navigate,
    importOpened,
    setImportOpened,
    setCurrentView,
    setSelection,
    setOpen,
    showInWorkspace,
    showRecord,
    searchOpen,
    setSearchOpen,
    openComplaintId,
    openRequestId,
    setOpenComplaintId,
    setOpenRequestId,
    sidebarSearch,
    setSidebarSearch,
    isEditorOpen,
    setIsEditorOpen,
    editorFocus,
    setEditorFocus,
    isGeneratingPdf,
    setIsGeneratingPdf,
    previewZoom,
    setPreviewZoom,
    previewBoxWidth,
    setPreviewBoxWidth,
    previewBoxObserver,
    previewBoxRef,
    phoneFit,
    setPhoneFit,
    wideScreen,
    editingStepId,
    setEditingStepId,
    productListOpen,
    setProductListOpen,
    showMbrHistory,
    setShowMbrHistory,
    reasonDialog,
    setReasonDialog,
    isReprintDialogOpen,
    setIsReprintDialogOpen,
    isReconciling,
    setIsReconciling,
    isReturnCheckOpen,
    setIsReturnCheckOpen,
    isQaReviewOpen,
    setIsQaReviewOpen,
    retentionDialog,
    setRetentionDialog,
    discardMbrId,
    setDiscardMbrId,
    newProductUnitId,
    setNewProductUnitId,
    newProductRequestId,
    setNewProductRequestId,
    newProductDerivedOf,
    setNewProductDerivedOf,
    reportsTab,
    listParamsOf,
    paramsOf,
    sortParamOf,
    statusParamOf,
    qualityAlertDays,
    reportParams,
    onReportParams,
    dashboardParams,
    onDashboardParams,
    reprocessParentId,
    setReprocessParentId,
    rejectReprocessId,
    setRejectReprocessId,
    moveLineMbrId,
    setMoveLineMbrId,
    renameMbrId,
    setRenameMbrId,
    derivedIssueMbrId,
    setDerivedIssueMbrId,
    blendParentId,
    setBlendParentId,
    importPreset,
    setImportPreset,
    derivedRequestFor,
    setDerivedRequestFor,
    activeIssuances,
    issuancesError,
    loadActiveIssuances,
    prints,
    inboxRefreshing,
    setInboxRefreshing,
    inboxSections,
    inboxCount,
    activeBatch,
    loadBatch,
    activeMbr,
    documentLoading,
    currentFormCodes,
    sopNotice,
    activeDocument,
    pickedLine,
    setPickedLine,
    activeLineId,
    activeLineInfo,
    pagination,
    fitStatus,
    probe,
    sheetWidth,
    narrowPreview,
    effectiveZoom,
    canPrint,
    productFamilies,
    productionUnitCards,
    visibleUnits,
    searchSources,
    records,
    mayOpen,
    openScreen,
    section,
    sectionTrail,
    screenAnnouncement, batchListOrigin,
    methodsByProduct,
    packagingByProduct,
    motherOfPackaging,
    activeLineFamilies,
    otherLineMatches,
    selectFamily,
    handleEnterProductionLine,
    handleUpdateDraftMbr,
    handleCreateNewProductInLine,
    openDraft,
    createProductOnRequest,
    openVersionOnRequest,
    unitOfRequest,
    reprocessParent,
    blendParent,
    derivedIssueMbr,
    derivedMethods,
    handleIssueBatch,
    openIssuedBatch,
    handleJumpToPage,
    handlePrint,
    activeFamily,
    activeCardId,
    cardFamily,
    openProducts,
    setOpenProducts,
    shownCardId,
    toggleProductOpen,
    batchCrumbs,
    isDraftSelected,
    editorBeside,
    openEditorAt,
    issueDialogMbr,
    reprocessMethods,
    derivedIssueMethods,
    loaded,
    draftBaseMbr,
    draftBaseline,
    mbrsToLoad,
    loadMbr,
    loadExtraFormSources,
    discardTarget,
    issuance,
    activeRetention,
    activeComplaints,
    batchActions,
    primaryAction,
    documentMenuGroups,
    pendingReprocess,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
