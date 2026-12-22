/**
 * Addresses of the app's screens, kept in the URL hash so a link opens the same screen, the
 * browser's back and forward buttons move between screens, and a refresh stays where it was:
 *
 *   #/[?p=year&y=1405&line=…]  management dashboard, the home page (period and line in its filters)
 *   #/inbox                    inbox
 *   #/batch/COT5030906         a batch record
 *   #/mbr/COT-01/v3            a version of a master batch record
 *   #/batches                  batch records (whatever is selected)
 *   #/batches/list[?…]         list of batches by line and product (formerly #/reports/batches)
 *   #/changes[/CR-1405-001]    change requests, optionally with one open
 *   #/complaints[/CMP-1405-001] complaints, optionally with one open
 *   #/reports/monitor|changes[?line=…&year=…]   (filters: domain/reportParams.ts)
 *   #/reports[?…]              the former management report, now the dashboard: opens #/[?…]
 *   #/users  #/settings  #/audit  #/import
 *
 * The lists (change requests, complaints, users, audit) keep the column they are sorted by
 * as ?sort=key or ?sort=-key (utils/tableSort.ts), like the filters of the reports.
 */
import type { AppView } from '../components/AppHeader';
import type { ReportParams } from './reportParams';

export type ReportsTab = 'MONITOR' | 'CHANGES';

export type Route =
  | { view: 'DASHBOARD'; params?: ReportParams }
  | { view: 'UNITS_PORTAL'; params?: ReportParams }
  | { view: 'BATCH_LIST'; params?: ReportParams }
  | { view: 'LINE_WORKSPACE'; batchNo?: string; mbr?: { code: string; version: number } }
  | { view: 'CHANGE_REQUESTS'; requestNo?: string; params?: ReportParams }
  | { view: 'COMPLAINTS'; complaintNo?: string; params?: ReportParams }
  | { view: 'STATISTICS_DASHBOARD'; tab: ReportsTab; params?: ReportParams }
  | { view: Exclude<AppView, 'DASHBOARD' | 'UNITS_PORTAL' | 'BATCH_LIST' | 'LINE_WORKSPACE' | 'CHANGE_REQUESTS' | 'COMPLAINTS' | 'STATISTICS_DASHBOARD'>; params?: ReportParams };

/** Screens with a fixed one-word address */
const PLAIN: Partial<Record<AppView, string>> = {
  USERS: 'users',
  SETTINGS: 'settings',
  AUDIT: 'audit',
  IMPORT: 'import',
};

const TABS: Record<ReportsTab, string> = { MONITOR: 'monitor', CHANGES: 'changes' };

const seg = (s: string) => encodeURIComponent(s);
/** A path with its filters as a sorted query, so one view has one address */
const withQuery = (path: string, params?: ReportParams) => {
  const query = new URLSearchParams(Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b))).toString();
  return query ? `${path}?${query}` : path;
};

/** The hash of a screen, e.g. "#/batch/COT5030906" */
export function routeHash(route: Route): string {
  switch (route.view) {
    case 'DASHBOARD':
      return withQuery('#/', route.params);
    case 'UNITS_PORTAL':
      return withQuery('#/inbox', route.params);
    case 'BATCH_LIST':
      return withQuery('#/batches/list', route.params);
    case 'LINE_WORKSPACE':
      if (route.batchNo) return `#/batch/${seg(route.batchNo)}`;
      if (route.mbr) return `#/mbr/${seg(route.mbr.code)}/v${route.mbr.version}`;
      return '#/batches';
    case 'CHANGE_REQUESTS':
      return withQuery(route.requestNo ? `#/changes/${seg(route.requestNo)}` : '#/changes', route.params);
    case 'COMPLAINTS':
      return withQuery(route.complaintNo ? `#/complaints/${seg(route.complaintNo)}` : '#/complaints', route.params);
    case 'STATISTICS_DASHBOARD':
      return withQuery(`#/reports/${TABS[route.tab]}`, route.params);
    default:
      return withQuery(`#/${PLAIN[route.view]}`, route.params);
  }
}

/** The screen a hash names; null for an empty or unknown address */
export function parseRouteHash(hash: string): Route | null {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?', 2);
  if (!path && !query) return null;
  let parts: string[];
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const [head, a, b] = parts;
  const query_ = Object.fromEntries(new URLSearchParams(query));
  /** The query of a list screen, left out when empty */
  const withParams = <R extends Route>(route: R): R => (Object.keys(query_).length ? { ...route, params: query_ } : route);
  switch (head) {
    // The dashboard with its filters; a bare #/ is the home page, which depends on the account
    case undefined:
      return { view: 'DASHBOARD', params: query_ };
    case 'inbox':
      return withParams({ view: 'UNITS_PORTAL' });
    case 'batch':
      return a ? { view: 'LINE_WORKSPACE', batchNo: a } : null;
    case 'mbr': {
      const version = Number(/^v(\d+)$/.exec(b ?? '')?.[1]);
      return a && version > 0 ? { view: 'LINE_WORKSPACE', mbr: { code: a, version } } : null;
    }
    case 'batches':
      if (a === 'list') return withParams({ view: 'BATCH_LIST' });
      return { view: 'LINE_WORKSPACE' };
    case 'changes':
      return withParams(a ? { view: 'CHANGE_REQUESTS', requestNo: a } : { view: 'CHANGE_REQUESTS' });
    case 'complaints':
      return withParams(a ? { view: 'COMPLAINTS', complaintNo: a } : { view: 'COMPLAINTS' });
    case 'reports': {
      // The management report became the dashboard: an old link opens it with the same filters
      if (!a) return { view: 'DASHBOARD', params: query_ };
      // The batch list moved under the batch records
      if (a === 'batches') return withParams({ view: 'BATCH_LIST' });
      const tab = (Object.keys(TABS) as ReportsTab[]).find((t) => TABS[t] === a);
      if (!tab) return null;
      const params = Object.fromEntries(new URLSearchParams(query));
      return Object.keys(params).length ? { view: 'STATISTICS_DASHBOARD', tab, params } : { view: 'STATISTICS_DASHBOARD', tab };
    }
    default: {
      const view = (Object.keys(PLAIN) as AppView[]).find((v) => PLAIN[v] === head);
      return view ? withParams({ view } as Route) : null;
    }
  }
}
