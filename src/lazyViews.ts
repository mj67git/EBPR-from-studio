/**
 * Screens loaded on first use rather than with the app: the dashboard, reports,
 * administration, quality registers, Word import and the MBR editor. The inbox and the batch
 * record page stay in the main bundle. After the app has started, only the screens the user
 * may open are fetched in the background so that opening them is still instant.
 */
import { lazy } from 'react';
import type { AppView } from './components/AppHeader';

const loaders = {
  audit: () => import('./components/AuditTrailView'),
  editor: () => import('./components/BprEditorDrawer'),
  statistics: () => import('./components/BprStatisticsDashboard'),
  changeDashboard: () => import('./components/ChangeDashboard'),
  changeRequests: () => import('./components/ChangeRequestsView'),
  complaints: () => import('./components/ComplaintsView'),
  settings: () => import('./components/SettingsView'),
  importWord: () => import('./components/ImportWordView'),
  monitor: () => import('./components/BatchMonitorView'),
  dashboard: () => import('./components/DashboardView'),
  users: () => import('./components/UsersAdminView'),
};

export const AuditTrailView = lazy(() => loaders.audit().then((m) => ({ default: m.AuditTrailView })));
export const BprEditorDrawer = lazy(() => loaders.editor().then((m) => ({ default: m.BprEditorDrawer })));
export const BprStatisticsDashboard = lazy(() => loaders.statistics().then((m) => ({ default: m.BprStatisticsDashboard })));
export const ChangeDashboard = lazy(() => loaders.changeDashboard().then((m) => ({ default: m.ChangeDashboard })));
export const ChangeRequestsView = lazy(() => loaders.changeRequests().then((m) => ({ default: m.ChangeRequestsView })));
export const ComplaintsView = lazy(() => loaders.complaints().then((m) => ({ default: m.ComplaintsView })));
export const SettingsView = lazy(() => loaders.settings().then((m) => ({ default: m.SettingsView })));
export const ImportWordView = lazy(() => loaders.importWord().then((m) => ({ default: m.ImportWordView })));
export const BatchMonitorView = lazy(() => loaders.monitor().then((m) => ({ default: m.BatchMonitorView })));
export const DashboardView = lazy(() => loaders.dashboard().then((m) => ({ default: m.DashboardView })));
export const UsersAdminView = lazy(() => loaders.users().then((m) => ({ default: m.UsersAdminView })));

const PRELOAD_BY_VIEW: ReadonlyArray<{ view: AppView; load: () => Promise<unknown> }> = [
  { view: 'AUDIT', load: loaders.audit },
  { view: 'BATCH_LIST', load: loaders.statistics },
  { view: 'STATISTICS_DASHBOARD', load: loaders.monitor },
  { view: 'STATISTICS_DASHBOARD', load: loaders.changeDashboard },
  { view: 'CHANGE_REQUESTS', load: loaders.changeRequests },
  { view: 'COMPLAINTS', load: loaders.complaints },
  { view: 'SETTINGS', load: loaders.settings },
  { view: 'IMPORT', load: loaders.importWord },
  { view: 'DASHBOARD', load: loaders.dashboard },
  { view: 'USERS', load: loaders.users },
];

/** Fetches lazy screens permitted for the current account while the browser is idle */
export function preloadViews(mayOpen?: (view: AppView) => boolean, canEditMbr = false): () => void {
  const run = () => {
    const queue = PRELOAD_BY_VIEW
      .filter((entry) => !mayOpen || mayOpen(entry.view))
      .map((entry) => entry.load);
    if (!mayOpen || canEditMbr) queue.push(loaders.editor);
    queue.forEach((load) => void load().catch(() => undefined));
  };
  const timer = window.setTimeout(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5000 });
    else run();
  }, 1500);
  return () => window.clearTimeout(timer);
}
