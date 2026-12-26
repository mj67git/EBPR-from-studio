import { UsersPageHeader } from './components/UsersPageHeader';
import { TrackingSaveNotice } from './components/TrackingSaveNotice';
import React, { Suspense, useMemo } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { AuditTrailView, BatchMonitorView, BprStatisticsDashboard, ChangeDashboard, ImportWordView, DashboardView, SettingsView, UsersAdminView } from './lazyViews';
import { ChevronLeft, Factory, PackagePlus, Plus, FileUp } from 'lucide-react';
import { AppHeader, AppSidebar } from './components/AppHeader';
import { ChangeRequestsView } from './components/ChangeRequestsView';
import { ComplaintsView } from './components/ComplaintsView';
import { Tabs } from './components/ui/Tabs';
import { ViewPanel } from './components/ui/MotionPanel';
import { ErrorNotice } from './components/ui/ErrorNotice';
import { SkeletonRows, SkeletonTiles } from './components/ui/EmptyState';
import { GlobalSearch } from './components/GlobalSearch';
import { Toaster } from './components/ui/Toast';
import { ConfirmHost } from './components/ui/Dialog';
import { SectionTrailContext } from './components/ui/SectionTrail';
import { goTo } from './domain/navigation';
import { InboxView } from './components/InboxView';
import { DEFAULT_STAGE_ALERT_DAYS } from './domain/monitoring';
import { PRODUCTION_UNITS, unitsOf } from './data/mockProducts';
import { useAuth } from './auth/AuthContext';
import { recordsOfUnits } from './domain/divisionView';
import { useShownDivision, type ShownDivision } from './hooks/useShownDivision';
import { VisibleUnitsContext } from './hooks/useVisibleUnits';
import { isQaReviewPending } from './domain/qaReview';
import { awaitsPrint } from './domain/issuance';
import { bypassesSegregation, ROLE_LABELS_FA } from './domain/permissions';
import { Catalog, CatalogStore, useCatalog } from './state/useCatalog';
import { toPersianDigits } from './utils/pagination';
import type { BatchListPosition } from './components/BprStatisticsDashboard';
import { useWorkspace } from './workspace/useWorkspace';
import { LineWorkspace } from './workspace/LineWorkspace';
import { WorkspaceDialogs } from './workspace/WorkspaceDialogs';

export default function App() {
  const catalog = useCatalog();
  const { user } = useAuth();
  // A user of both divisions sees the one chosen in the header: the records of its lines
  const division = useShownDivision(user?.permissions);
  const shownStore = useMemo(
    () => (catalog.store && division.shown ? recordsOfUnits(catalog.store, unitsOf([division.shown]).map((u) => u.id)) : catalog.store),
    [catalog.store, division.shown]
  );
  if (catalog.loadError && !catalog.store) {
    return (
      <div className="min-h-[100dvh] bg-slate-100 flex items-center justify-center p-4" dir="rtl">
        <div className="w-full max-w-md">
          <ErrorNotice onRetry={() => void catalog.reload()}>{catalog.loadError}</ErrorNotice>
        </div>
      </div>
    );
  }
  if (!catalog.store || !shownStore) return <AppSkeleton />;
  return <BprWorkspace catalog={shownStore === catalog.store ? catalog : { ...catalog, store: shownStore }} store={shownStore} division={division} />;
}

/** A screen whose code is still loading: the shape of a page */
function ViewSkeleton({ users }: { users: boolean }) {
  const action = <span aria-hidden="true" className="skeleton h-9 w-27 rounded-lg" />;
  return (
    <div className="page" aria-busy="true" aria-label="در حال بارگذاری">
      {users ? <UsersPageHeader actions={action} /> : (
        <div aria-hidden="true" className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="w-full max-w-3xl space-y-2 sm:flex-1">
            <div className="skeleton h-4 w-28" />
            <div className="skeleton h-9 w-48" />
            <div className="skeleton h-4 w-80 max-w-full" />
          </div>
          {action}
        </div>
      )}
      <SkeletonTiles count={4} />
      <div className="card">
        <SkeletonRows rows={6} columns={4} />
      </div>
    </div>
  );
}

/** First load: the shape of the application bar and an inbox, while the catalog arrives */
function AppSkeleton() {
  return (
    <div className="min-h-[100dvh] bg-[var(--color-app)] flex flex-col" dir="rtl" aria-busy="true" aria-label="در حال بارگذاری اطلاعات">
      <div className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center gap-6">
        <div className="skeleton h-10 w-32" />
        <div className="skeleton h-8 w-8 rounded-full ms-auto" />
      </div>
      <div className="flex-1 flex min-w-0">
      <div className="hidden md:block w-[72px] xl:w-64 shrink-0 bg-brand-800" />
      <div className="page">
        <div className="skeleton h-6 w-40" />
        <div className="skeleton h-4 w-72" />
        <SkeletonTiles count={4} />
        <div className="card">
          <SkeletonRows rows={6} columns={4} />
        </div>
      </div>
      </div>
    </div>
  );
}

function BprWorkspace({ catalog, store, division }: { catalog: Catalog; store: CatalogStore; division: ShownDivision }) {
  const ws = useWorkspace(catalog, store, division.shown);
  const {
    user,
    can,
    logout,
    mbrs,
    batches,
    setIsChangingPassword,
    access,
    homeView,
    place,
    setPlace,
    currentView,
    importOpened,
    setCurrentView,
    setSelection,
    showInWorkspace,
    showRecord,
    searchOpen,
    setSearchOpen,
    openComplaintId,
    openRequestId,
    setOpenComplaintId,
    setOpenRequestId,
    setIsEditorOpen,
    setDiscardMbrId,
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
    setReprocessParentId,
    importPreset,
    activeIssuances,
    issuancesError,
    loadActiveIssuances,
    prints,
    inboxRefreshing,
    setInboxRefreshing,
    inboxSections,
    inboxCount,
    sopNotice,
    activeLineId,
    productFamilies,
    productionUnitCards,
    searchSources,
    records,
    openScreen,
    section,
    sectionTrail,
    screenAnnouncement,
    handleEnterProductionLine,
    handleCreateNewProductInLine,
    openVersionOnRequest,
    unitOfRequest,
    loaded,
    loadMbr,
    visibleUnits,
    mayOpen,
    editorBeside,
  } = ws;
  const ledger = React.useRef<{ key: string; scope: string; position: BatchListPosition } | null>(null);
  const pendingBatchHeadingFocus = React.useRef<string | null>(null);
  const ledgerScope = JSON.stringify([user?.id, division.shown]);
  const savedList = ledger.current?.scope === ledgerScope ? ledger.current : null;
  React.useLayoutEffect(() => {
    const id = pendingBatchHeadingFocus.current;
    if (!id || currentView === 'BATCH_LIST') return;
    if (currentView !== 'LINE_WORKSPACE' || ws.selection?.kind !== 'BATCH' || ws.selection.id !== id) {
      pendingBatchHeadingFocus.current = null;
      return;
    }
    if (ws.documentLoading || ws.activeBatch?.id !== id) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) {
      pendingBatchHeadingFocus.current = null;
      return;
    }
    document.querySelector<HTMLElement>('[data-batch-detail-heading]')?.focus({ preventScroll: true });
    pendingBatchHeadingFocus.current = null;
  }, [currentView, ws.selection, ws.activeBatch, ws.documentLoading]);
  const enteredList = React.useRef(false);
  if (currentView === 'BATCH_LIST') enteredList.current = true;
  React.useEffect(() => {
    if (currentView !== 'BATCH_LIST' && !catalog.allBatchesLoaded && (!catalog.initialListOnly || enteredList.current)) {
      void catalog.ensureAllBatches().catch(() => undefined);
    }
  }, [currentView, catalog.allBatchesLoaded, catalog.initialListOnly, catalog.ensureAllBatches]);
  if (currentView !== 'BATCH_LIST' && !catalog.allBatchesLoaded) {
    return catalog.loadError ? (
      <div className="min-h-[100dvh] flex items-center justify-center p-4" dir="rtl">
        <ErrorNotice onRetry={() => void catalog.ensureAllBatches()}>{catalog.loadError}</ErrorNotice>
      </div>
    ) : <AppSkeleton />;
  }
  return (
    <VisibleUnitsContext.Provider value={visibleUnits}>
    <MotionConfig reducedMotion="user">
    <div
      className="print-root-wrapper app-backdrop min-h-screen flex flex-col text-slate-900 pb-20 md:pb-0 print:pb-0"
      dir="rtl"
    >
      {/* First Tab stop: past the header and its menus, straight to the page */}
      <a
        href="#main-content"
        className="skip-link skip-link-fixed no-print"
        onClick={(e) => {
          // The address is the app's router, so the jump is made here, not by the hash
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        پرش به محتوای اصلی
      </a>
      <AppHeader
        currentView={currentView}
        inboxCount={catalog.allBatchesLoaded && activeIssuances && !issuancesError ? inboxCount : undefined}
        onNavigate={(view, tab) => (tab ? setPlace((p) => ({ ...goTo(p, 'STATISTICS_DASHBOARD', {}), reportsTab: tab })) : openScreen(view))}
        reportsTab={place.reportsTab}
        userName={user?.fullName ?? ''}
        userRoles={user?.roles.map((r) => ROLE_LABELS_FA[r]).join('، ') ?? ''}
        canManageUsers={can('users.manage')}
        canManageSettings={can('users.manage')}
        canViewAudit={can('audit.view')}
        mayOpen={mayOpen}
        homeView={homeView}
        onChangePassword={() => setIsChangingPassword(true)}
        onLogout={() => void logout()}
        onOpenSearch={() => { void catalog.ensureAllBatches().then(() => setSearchOpen(true)).catch(() => undefined); }}
        division={division}
      />
      <Toaster />
      <ConfirmHost />
      <p className="sr-only" role="status" aria-live="polite">
        {screenAnnouncement}
      </p>
      <GlobalSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        sources={searchSources}
        onSelect={(hit) => {
          if (hit.kind === 'BATCH' || hit.kind === 'PRODUCT') {
            setSelection({ kind: hit.kind === 'BATCH' ? 'BATCH' : 'MBR', id: hit.id });
            setIsEditorOpen(false);
            setCurrentView('LINE_WORKSPACE');
          } else {
            if (hit.kind === 'COMPLAINT') setOpenComplaintId(hit.id);
            else setOpenRequestId(hit.id);
            setCurrentView(hit.kind === 'COMPLAINT' ? 'COMPLAINTS' : 'CHANGE_REQUESTS');
          }
          window.scrollTo({ top: 0 });
        }}
      />

      {/* Under the header: the sidebar, and beside it the page */}
      <div className="flex-1 flex min-w-0 print:block">
      <AppSidebar
        currentView={currentView}
        reportsTab={place.reportsTab}
        inboxCount={catalog.allBatchesLoaded && activeIssuances && !issuancesError ? inboxCount : undefined}
        onNavigate={(view, tab) => (tab ? setPlace((p) => ({ ...goTo(p, 'STATISTICS_DASHBOARD', {}), reportsTab: tab })) : openScreen(view))}
        mayOpen={mayOpen}
        forceFolded={editorBeside}
      />
      {/* The page's own content: the skip link's target and the one main landmark */}
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col min-w-0 outline-none">
      <SectionTrailContext.Provider value={sectionTrail}>
      {catalog.trackingEdits.filter(edit => store.batches.some(batch => batch.id === edit.base.id)).map(edit => <TrackingSaveNotice key={edit.base.id} edit={edit} />)}
      {catalog.actionError && (
        <div className="no-print px-4 lg:px-6 pt-3">
          <ErrorNotice onDismiss={catalog.clearActionError}>{catalog.actionError}</ErrorNotice>
        </div>
      )}

      {/* Screens loaded on first use (lazyViews.ts) show the shape of a page meanwhile */}
      <Suspense fallback={<ViewSkeleton users={currentView === 'USERS'} />}>
      {currentView === 'DASHBOARD' && can('dashboard.view') && catalog.store && (
        <DashboardView
          notice={sopNotice}
          params={dashboardParams}
          onParams={onDashboardParams}
          batches={batches}
          mbrs={mbrs}
          complaints={store.complaints}
          changeRequests={store.changeRequests}
          inboxSections={inboxSections}
          inboxReady={activeIssuances !== null && !issuancesError}
          alertDays={catalog.store.stageAlertDays ?? DEFAULT_STAGE_ALERT_DAYS}
          qualityAlertDays={qualityAlertDays}
          canAudit={can('audit.view')}
          mayOpen={mayOpen}
          onOpenBatch={(batchId) => {
            showInWorkspace({ kind: 'BATCH', id: batchId });
          }}
        />
      )}
      {currentView === 'USERS' && can('users.manage') && (
        <UsersAdminView
          sortParam={listParamsOf('USERS').sort}
          onSortParam={sortParamOf('USERS')}
          roleParam={listParamsOf('USERS').role}
          stateParam={listParamsOf('USERS').state}
          onFilterParams={paramsOf('USERS')}
        />
      )}
      {currentView === 'SETTINGS' && can('users.manage') && (
        <SettingsView tabParam={listParamsOf('SETTINGS').tab} onTab={(t) => paramsOf('SETTINGS')({ tab: t })} onChanged={() => void catalog.reload()} />
      )}
      {importOpened && can('mbr.import') && (
        <div hidden={currentView !== 'IMPORT'}>
        <ImportWordView
          mbrs={mbrs}
          loadMbr={catalog.loadMbr}
          active={currentView === 'IMPORT'}
          changeRequests={catalog.store?.changeRequests ?? []}
          preset={importPreset}
          initialLoadEnabled={catalog.store?.initialLoadEnabled ?? false}
          onRegisterRequest={() => setCurrentView('CHANGE_REQUESTS')}
          defaultUnitId={activeLineId}
          onSave={catalog.importProduct}
          onOpenDraft={(mbr) => {
            setSelection({ kind: 'MBR', id: mbr.id });
            setIsEditorOpen(true);
            setCurrentView('LINE_WORKSPACE');
            window.scrollTo({ top: 0 });
          }}
        />
        </div>
      )}
      {currentView === 'AUDIT' && can('audit.view') && (
        <AuditTrailView
          sortParam={listParamsOf('AUDIT').sort}
          onSortParam={sortParamOf('AUDIT')}
          params={listParamsOf('AUDIT')}
          onParams={paramsOf('AUDIT')}
          records={{
            batches,
            mbrs,
            changeRequests: catalog.store?.changeRequests ?? [],
            complaints: catalog.store?.complaints ?? [],
          }}
        />
      )}
      {currentView === 'COMPLAINTS' && (
        <ComplaintsView
          complaints={catalog.store?.complaints ?? []}
          batches={batches}
          canManage={can('complaint.manage')}
          canClose={can('complaint.close')}
          currentUserId={user?.id}
          currentUserName={user?.fullName}
          allowSelfClose={bypassesSegregation(user?.roles)}
          onOpenBatch={(batchId) => showInWorkspace({ kind: 'BATCH', id: batchId })}
          overdueDays={qualityAlertDays.complaint}
          canAudit={can('audit.view')}
          batchFilter={listParamsOf('COMPLAINTS').batch}
          onClearBatchFilter={() => paramsOf('COMPLAINTS')({ batch: null })}
          onRegister={catalog.registerComplaint}
          onUpdate={catalog.updateComplaint}
          onCloseComplaint={catalog.closeComplaint}
          openId={openComplaintId}
          onOpenChange={setOpenComplaintId}
          sortParam={listParamsOf('COMPLAINTS').sort}
          onSortParam={sortParamOf('COMPLAINTS')}
          statusParam={listParamsOf('COMPLAINTS').status}
          onStatusParam={statusParamOf('COMPLAINTS')}
        />
      )}
      {currentView === 'CHANGE_REQUESTS' && (
        <ChangeRequestsView
          overdueDays={qualityAlertDays.changeRequest}
          canAudit={can('audit.view')}
          sortParam={listParamsOf('CHANGE_REQUESTS').sort}
          onSortParam={sortParamOf('CHANGE_REQUESTS')}
          statusParam={listParamsOf('CHANGE_REQUESTS').status}
          onStatusParam={statusParamOf('CHANGE_REQUESTS')}
          requests={catalog.store?.changeRequests ?? []}
          products={productFamilies.map((f) => f.latest)}
          canRegister={can('changeRequest.manage')}
          canOpenVersions={can('mbr.edit')}
          onRegister={catalog.registerChangeRequest}
          onUpdate={catalog.updateChangeRequest}
          onCloseRequest={catalog.closeChangeRequest}
          onOpenVersion={(request) => openVersionOnRequest(request.productId!, request)}
          onCreateProduct={async (request) => handleCreateNewProductInLine(unitOfRequest(request), request.id)}
          onImportWord={() => setCurrentView('IMPORT')}
          canImportWord={can('mbr.import')}
          openId={openRequestId}
          onOpenChange={setOpenRequestId}
          onOpenMbr={(mbrId) => {
            showInWorkspace({ kind: 'MBR', id: mbrId });
          }}
        />
      )}

      {/* =========================================================================
          VIEW 1: PRODUCTION UNITS ENTRY PORTAL (صفحه ورود برنامه شامل بخش‌های تولید)
         ========================================================================= */}
      {currentView === 'UNITS_PORTAL' && (
        <InboxView
          stageAlertDays={catalog.store?.stageAlertDays}
          qualityAlertDays={qualityAlertDays}
          lineParam={listParamsOf('UNITS_PORTAL').line}
          sectionParam={listParamsOf('UNITS_PORTAL').section}
          onLineParam={(v) => paramsOf('UNITS_PORTAL')({ line: v })}
          notice={sopNotice}
          userName={user?.fullName ?? ''}
          sections={inboxSections}
          loading={activeIssuances === null && !issuancesError}
          loadError={issuancesError}
          refreshing={inboxRefreshing}
          onDiscardDraft={can('mbr.edit') ? (item) => setDiscardMbrId(item.target.id) : undefined}
          onRefresh={() => {
            setInboxRefreshing(true);
            void Promise.allSettled([loadActiveIssuances(), catalog.reload()]).finally(() => setInboxRefreshing(false));
          }}
          onOpen={(item, section) => {
            if (item.target.kind === 'COMPLAINT') {
              showRecord('COMPLAINTS', item.target.id);
              return;
            }
            if (item.target.kind === 'CHANGE_REQUEST') {
              showRecord('CHANGE_REQUESTS', item.target.id);
              return;
            }
            setSelection({ kind: item.target.kind, id: item.target.id });
            setIsEditorOpen(section === 'EDIT_DRAFT' && can('mbr.edit'));
            setCurrentView('LINE_WORKSPACE');
            window.scrollTo({ top: 0 });
          }}
        >
          {/* Production lines at a glance: one row per line, opening its batch records */}
          <div className="card overflow-x-auto">
            <table className="table-ui">
              <thead>
                <tr>
                  <th scope="col">خط تولید</th>
                  <th scope="col">محصولات</th>
                  <th scope="col">بچ</th>
                  <th scope="col">در تولید</th>
                  <th scope="col">منتظر QA</th>
                  <th scope="col" className="w-8">
                    <span className="sr-only">باز کردن</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {productionUnitCards.map((card) => {
                  const lineBatches = batches.filter((b) => b.unitId === card.unit.id && !b.isSpecimen);
                  const inProduction = lineBatches.filter((b) => b.status === 'IN_PROGRESS' && !awaitsPrint(b, prints)).length;
                  const awaitingQa = lineBatches.filter((b) => isQaReviewPending(b)).length;
                  const names = card.families.map((f) => f.latest.nameFa);
                  return (
                    <tr
                      key={card.unit.id}
                      role="link"
                      tabIndex={0}
                      aria-label={`ورود به خط تولید ${card.unit.nameFa}`}
                      onClick={() => handleEnterProductionLine(card.unit.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleEnterProductionLine(card.unit.id);
                        }
                      }}
                      className="group hover:bg-slate-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-600"
                    >
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 font-bold text-slate-900">
                          <Factory className="w-4 h-4 text-brand-800" aria-hidden="true" />
                          {card.unit.nameFa}
                        </span>
                      </td>
                      <td className="text-slate-700 min-w-64">
                        {names.slice(0, 3).join('، ')}
                        {names.length > 3 && <span className="text-slate-600"> و {toPersianDigits(names.length - 3)} محصول دیگر</span>}
                        {names.length === 0 && <span className="text-slate-600">بدون محصول</span>}
                      </td>
                      <td className="font-mono-num">{toPersianDigits(card.totalBatchesCount)}</td>
                      <td className="font-mono-num">{toPersianDigits(inProduction)}</td>
                      <td className="font-mono-num">
                        {awaitingQa > 0 ? <span className="chip chip-warning">{toPersianDigits(awaitingQa)}</span> : toPersianDigits(0)}
                      </td>
                      <td className="text-slate-600 group-hover:text-brand-800">
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </InboxView>
      )}

      {/* =========================================================================
          VIEW 2: STATISTICAL & PHYSICAL ARCHIVE DASHBOARD
         ========================================================================= */}
      {currentView === 'STATISTICS_DASHBOARD' && (
        <div className="no-print w-full px-4 lg:px-8 pt-6 -mb-3">
          <Tabs
            label="نوع گزارش"
            value={reportsTab}
            onChange={(tab) => setPlace((p) => ({ ...goTo(p, 'STATISTICS_DASHBOARD', {}), reportsTab: tab }))}
            items={[
              { id: 'MONITOR', label: 'پایش و نگهداری' },
              { id: 'CHANGES', label: 'تغییرات بچ‌رکوردها' },
            ]}
          />
        </div>
      )}
      {currentView === 'STATISTICS_DASHBOARD' && (
        <AnimatePresence mode="wait" initial={false}>
          {reportsTab === 'MONITOR' ? (
            <ViewPanel key="MONITOR" panelKey="MONITOR">
              <BatchMonitorView
                onRefresh={catalog.reload}
                params={reportParams}
                onParams={onReportParams}
                batches={batches}
                prints={prints}
                alertDays={catalog.store?.stageAlertDays ?? DEFAULT_STAGE_ALERT_DAYS}
                canTrack={can('batch.track')}
                onOpenBatch={(batchId) => {
                  showInWorkspace({ kind: 'BATCH', id: batchId });
                }}
                onSetExpiry={(batchId, expiryDateFa) => catalog.updateBatchTracking(batchId, { expiryDateFa })}
              />
            </ViewPanel>
          ) : (
            <ViewPanel key="CHANGES" panelKey="CHANGES">
              <ChangeDashboard
                params={reportParams}
                onParams={onReportParams}
                requests={catalog.store?.changeRequests ?? []}
                mbrs={mbrs}
                onOpenRequests={() => setCurrentView('CHANGE_REQUESTS')}
                overdueDays={qualityAlertDays.changeRequest}
                onOpenMbr={(mbrId) => {
                  showInWorkspace({ kind: 'MBR', id: mbrId });
                }}
              />
            </ViewPanel>
          )}
        </AnimatePresence>
      )}
      {currentView === 'BATCH_LIST' && (
        <BprStatisticsDashboard
          params={listParamsOf('BATCH_LIST')}
          onParams={paramsOf('BATCH_LIST')}
          products={batches}
          refreshVersion={catalog.loads + catalog.trackingSaveVersion}
          onListItems={catalog.cacheBatchSummaries}
          prints={prints}
          complaints={catalog.store?.complaints ?? []}
          returnPosition={savedList && savedList.key === window.history.state?.batchListEntry ? savedList.position : undefined}
          onOpenBatch={position => {
            const sourceHash = window.location.hash;
            return catalog.ensureAllBatches().then(() => {
              if (window.location.hash !== sourceHash) return;
              const key = crypto.randomUUID();
              ledger.current = { key, scope: ledgerScope, position };
              window.history.replaceState({ ...window.history.state, batchListEntry: key }, '');
              pendingBatchHeadingFocus.current = position.batchId;
              showInWorkspace({ kind: 'BATCH', id: position.batchId });
            });
          }}
          onUpdateTracking={catalog.updateBatchTracking}
          onStartReprocess={
            can('batch.issue')
              ? (batchId) => { void catalog.ensureAllBatches().then(() => {
                  setSelection({ kind: 'BATCH', id: batchId });
                  setReprocessParentId(batchId);
                }).catch(() => undefined); }
              : undefined
          }
          canTrack={can('batch.track')}
          alertDays={catalog.store?.stageAlertDays}
        />
      )}

      </Suspense>

      {/* =========================================================================
          VIEW 3: SELECTED PRODUCTION LINE WORKSPACE
          Right Sidebar: Products of this Production Line
          Main Area: Edit BPR Structure & Print Blank Standard A4 Pages
         ========================================================================= */}
      {currentView === 'LINE_WORKSPACE' && savedList && savedList.key === ws.batchListOrigin && (
        <button className="btn btn-ghost self-start no-print mx-4" type="button" onClick={() => window.history.back()}>
          بازگشت به فهرست بچ‌ها
        </button>
      )}
      {currentView === 'LINE_WORKSPACE' && mbrs.length === 0 && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-10 text-sm text-slate-600">
          <PackagePlus className="w-8 h-8 text-slate-600" />
          <div className="font-bold">هنوز هیچ محصولی (MBR) در سامانه تعریف نشده است.</div>
          {can('mbr.import') || can('mbr.edit') ? (
            <div className="flex flex-wrap justify-center gap-2">
              {can('mbr.import') && (
                <button type="button" onClick={() => setCurrentView('IMPORT')} className="btn btn-primary">
                  <FileUp className="w-4 h-4" />
                  ورود بچ‌رکورد از Word
                </button>
              )}
              {can('mbr.edit') && (
                <button type="button" onClick={() => handleCreateNewProductInLine((visibleUnits[0] ?? PRODUCTION_UNITS[0]).id)} className="btn btn-secondary">
                  <Plus className="w-4 h-4" />
                  تعریف محصول
                </button>
              )}
            </div>
          ) : (
            <div className="text-xs">تعریف محصول توسط کارشناس تضمین کیفیت انجام می‌شود.</div>
          )}
        </div>
      )}

      {currentView === 'LINE_WORKSPACE' && mbrs.length > 0 && <LineWorkspace ws={ws} />}
      </SectionTrailContext.Provider>
      </main>
      </div>

      <WorkspaceDialogs ws={ws} />
    </div>
    </MotionConfig>
    </VisibleUnitsContext.Provider>
  );
}

