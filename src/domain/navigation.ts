/**
 * Where the user is, as one value: the screen, what is open on it, and the filters of every screen
 * (kept while the user is elsewhere, so coming back finds them). The value is turned into an
 * address and back here, and changed through a few intents, so App.tsx only shows what it says.
 * Records are held by their internal id; their numbers are looked up only to write or read an
 * address (route.ts turns a route into the text of the address).
 */
import type { AppView } from '../components/AppHeader';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import type { Complaint } from './complaint';
import type { ReportParams, ReportParamsPatch } from './reportParams';
import { mergeParams } from './reportParams';
import type { ReportsTab, Route } from './route';

/** What the workspace shows: an issued batch, or a version of a master batch record */
export type Selection = { kind: 'BATCH'; id: string } | { kind: 'MBR'; id: string };

/** The quality registers that open one record over their list */
export type RecordView = 'COMPLAINTS' | 'CHANGE_REQUESTS';

export interface Place {
  view: AppView;
  selection: Selection | null;
  /** The record open in each quality register (its id) */
  open: Record<RecordView, string | null>;
  reportsTab: ReportsTab;
  /** Filters and sort of each screen, kept in its address; the report tabs share one set */
  params: Partial<Record<AppView, ReportParams>>;
}

/** The records an address can name */
export interface Records {
  batches: Array<Pick<BprProduct, 'id' | 'batchNo'>>;
  mbrs: Array<Pick<MasterBatchRecord, 'id' | 'code' | 'version'>>;
  complaints: Array<Pick<Complaint, 'id' | 'complaintNo'>>;
  changeRequests: Array<Pick<ChangeRequest, 'id' | 'requestNo'>>;
}

export function initialPlace(view: AppView, selection: Selection | null): Place {
  return { view, selection, open: { COMPLAINTS: null, CHANGE_REQUESTS: null }, reportsTab: 'MONITOR', params: {} };
}

/** Screens without filters in their address */
const NO_PARAMS: AppView[] = ['LINE_WORKSPACE'];

/** The address of a place: the record shown, the open record, the report tab and the screen's filters */
export function placeRoute(place: Place, records: Records): Route {
  const { view, selection } = place;
  const params = place.params[view];
  switch (view) {
    case 'LINE_WORKSPACE': {
      if (selection?.kind === 'BATCH') return { view, batchNo: records.batches.find((b) => b.id === selection.id)?.batchNo };
      const m = selection?.kind === 'MBR' ? records.mbrs.find((x) => x.id === selection.id) : undefined;
      return m ? { view, mbr: { code: m.code, version: m.version } } : { view };
    }
    case 'UNITS_PORTAL':
      return { view, params };
    case 'COMPLAINTS':
      return { view, complaintNo: records.complaints.find((c) => c.id === place.open.COMPLAINTS)?.complaintNo, params };
    case 'CHANGE_REQUESTS':
      return { view, requestNo: records.changeRequests.find((r) => r.id === place.open.CHANGE_REQUESTS)?.requestNo, params };
    case 'STATISTICS_DASHBOARD':
      return { view, tab: place.reportsTab, params };
    default:
      return { view, params } as Route;
  }
}

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

/**
 * The place an address names, from the current one. A workspace address whose record is not
 * found keeps the record shown; a register address without a number closes the open record.
 * Whether the account may open the screen is App's question, asked before.
 */
export function placeFromRoute(place: Place, route: Route, records: Records): Place {
  const next: Place = { ...place, view: route.view };
  if (!NO_PARAMS.includes(route.view)) next.params = { ...place.params, [route.view]: ('params' in route && route.params) || {} };
  switch (route.view) {
    case 'LINE_WORKSPACE': {
      // The bare address (#/batches) shows nothing open: the user picks a product. An address
      // naming a record the catalog does not have keeps what is shown.
      if (!route.batchNo && !route.mbr) {
        next.selection = null;
        break;
      }
      const batch = route.batchNo ? records.batches.find((b) => same(b.batchNo, route.batchNo!)) : undefined;
      const mbr = route.mbr ? records.mbrs.find((m) => same(m.code, route.mbr!.code) && m.version === route.mbr!.version) : undefined;
      if (batch || mbr) next.selection = batch ? { kind: 'BATCH', id: batch.id } : { kind: 'MBR', id: mbr!.id };
      break;
    }
    case 'COMPLAINTS':
      next.open = { ...place.open, COMPLAINTS: route.complaintNo ? (records.complaints.find((c) => same(c.complaintNo, route.complaintNo!))?.id ?? null) : null };
      break;
    case 'CHANGE_REQUESTS':
      next.open = { ...place.open, CHANGE_REQUESTS: route.requestNo ? (records.changeRequests.find((r) => same(r.requestNo, route.requestNo!))?.id ?? null) : null };
      break;
    case 'STATISTICS_DASHBOARD':
      next.reportsTab = route.tab;
      break;
  }
  return next;
}

/** The home page (an empty address): its screen, with the dashboard's default filters */
export const placeHome = (place: Place, home: AppView): Place => ({ ...place, view: home, params: { ...place.params, DASHBOARD: {} } });

export const SCREEN_TITLES: Record<Exclude<AppView, 'STATISTICS_DASHBOARD'>, string> = {
  DASHBOARD: 'داشبورد مدیریتی',
  UNITS_PORTAL: 'کارتابل',
  BATCH_LIST: 'فهرست بچ‌ها',
  LINE_WORKSPACE: 'میز کار بچ و MBR',
  CHANGE_REQUESTS: 'درخواست‌های تغییر',
  COMPLAINTS: 'شکایات مشتری',
  USERS: 'کاربران و نقش‌ها',
  SETTINGS: 'تنظیمات سامانه',
  AUDIT: 'سابقهٔ ممیزی',
  IMPORT: 'ورود بچ‌رکورد از Word',
};
export const REPORT_TITLES: Record<ReportsTab, string> = { MONITOR: 'پایش و نگهداری بچ‌رکوردها', CHANGES: 'تغییرات بچ‌رکوردها' };

/** The browser tab title of a place (WCAG 2.4.2): the record shown first, then the screen */
export function placeTitle(place: Place, records: Records): string {
  const { view, selection } = place;
  let parts: string[];
  if (view === 'STATISTICS_DASHBOARD') parts = [REPORT_TITLES[place.reportsTab]];
  else if (view === 'LINE_WORKSPACE') {
    const batch = selection?.kind === 'BATCH' ? records.batches.find((b) => b.id === selection.id) : undefined;
    const mbr = selection?.kind === 'MBR' ? records.mbrs.find((m) => m.id === selection.id) : undefined;
    parts = [batch ? `بچ ${batch.batchNo}` : mbr ? `MBR ${mbr.code} v${mbr.version}` : SCREEN_TITLES[view]];
  } else {
    const id = view === 'COMPLAINTS' || view === 'CHANGE_REQUESTS' ? place.open[view] : null;
    const number =
      view === 'COMPLAINTS'
        ? records.complaints.find((c) => c.id === id)?.complaintNo
        : view === 'CHANGE_REQUESTS'
          ? records.changeRequests.find((r) => r.id === id)?.requestNo
          : undefined;
    parts = number ? [number, SCREEN_TITLES[view]] : [SCREEN_TITLES[view]];
  }
  return [...parts, 'TEMAD BPR'].join(' · ');
}

// --- Intents ------------------------------------------------------------------------------

/** Shows a batch or an MBR version in the workspace */
export const openInWorkspace = (place: Place, selection: Selection): Place => ({ ...place, view: 'LINE_WORKSPACE', selection });

/** Opens a complaint or change request over its register */
export const openRecord = (place: Place, view: RecordView, id: string): Place => ({ ...place, view, open: { ...place.open, [view]: id } });

/** Goes to a screen; with filters, they replace the ones it had */
export const goTo = (place: Place, view: AppView, params?: ReportParams): Place =>
  params ? { ...place, view, params: { ...place.params, [view]: params } } : { ...place, view };

/** Changes some filters of a screen (a value sets a key, null or '' removes it) */
export const withParams = (place: Place, view: AppView, patch: ReportParamsPatch): Place => ({
  ...place,
  params: { ...place.params, [view]: mergeParams(place.params[view] ?? {}, patch) },
});
