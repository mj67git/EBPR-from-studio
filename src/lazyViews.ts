/**
 * Screens loaded on first use rather than with the app: the dashboard, reports,
 * administration, Word import and the MBR editor. The inbox and the batch record page stay in
 * the main bundle. After the app has started, the rest are fetched in the background so that
 * opening them is still instant.
 */
import { lazy } from 'react';
import type { AppView } from './components/AppHeader';

const loaders = {
  audit: () => import('./components/AuditTrailView'),
  editor: () => import('./components/BprEditorDrawer'),
  statistics: () => import('./components/BprStatisticsDashboard'),
  changeDashboard: () => import('./components/ChangeDashboard'),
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
export const SettingsView = lazy(() => loaders.settings().then((m) => ({ default: m.SettingsView })));
export const ImportWordView = lazy(() => loaders.importWord().then((m) => ({ default: m.ImportWordView })));
export const BatchMonitorView = lazy(() => loaders.monitor().then((m) => ({ default: m.BatchMonitorView })));
export const DashboardView = lazy(() => loaders.dashboard().then((m) => ({ default: m.DashboardView })));
export const UsersAdminView = lazy(() => loaders.users().then((m) => ({ default: m.UsersAdminView })));

/** Filters lazy view prefetching to screens the signed-in user may actually open */
export interface PreloadScope {
  mayOpen?: (view: AppView) => boolean;
  canEditMbr?: boolean;
}

/** Fetches allowed lazy screens while the browser is idle, a moment after start */
export function preloadViews(scope: PreloadScope = {}): () => void {
  const { mayOpen, canEditMbr = true } = scope;
  const allow = (view: AppView) => !mayOpen || mayOpen(view);
  const selected: Array<() => Promise<unknown>> = [];
  if (allow('AUDIT')) selected.push(loaders.audit);
  if (allow('LINE_WORKSPACE') && canEditMbr) selected.push(loaders.editor);
  if (allow('BATCH_LIST')) selected.push(loaders.statistics);
  if (allow('STATISTICS_DASHBOARD')) {
    selected.push(loaders.changeDashboard, loaders.monitor);
  }
  if (allow('SETTINGS')) selected.push(loaders.settings);
  if (allow('IMPORT')) selected.push(loaders.importWord);
  if (allow('DASHBOARD')) selected.push(loaders.dashboard);
  if (allow('USERS')) selected.push(loaders.users);
  if (selected.length === 0) return () => undefined;

  const run = () => selected.forEach((load) => void load().catch(() => undefined));
  const timer = window.setTimeout(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5000 });
    else run();
  }, 1500);
  return () => window.clearTimeout(timer);
}
