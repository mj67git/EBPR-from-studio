/**
 * The section a screen belongs to, for the trail above its title («کیفیت › شکایات مشتری»): the section's
 * name and its pages this account may open, the shown one marked. Opening the section lists its
 * pages, so a phone moves between the registers without the «بیشتر» menu. The sections follow
 * the menu bar; the Word import sits with the batch records and the administrator's pages
 * (in the user menu) form «مدیریت». Top-level pages, and a section of one page, have none.
 */
import type { AppView } from '../components/AppHeader';
import { REPORT_TITLES, SCREEN_TITLES, type Place } from './navigation';
import type { ReportsTab } from './route';

export interface SectionPage {
  label: string;
  view: AppView;
  /** The report tab, for the pages of the reports screen */
  reportsTab?: ReportsTab;
  current: boolean;
}

export interface PageSection {
  label: string;
  pages: SectionPage[];
}

type Page = { view: Exclude<AppView, 'STATISTICS_DASHBOARD'> } | { view: 'STATISTICS_DASHBOARD'; reportsTab: ReportsTab };

const SECTIONS: Array<{ label: string; pages: Page[] }> = [
  { label: 'بچ‌رکوردها', pages: [{ view: 'LINE_WORKSPACE' }, { view: 'BATCH_LIST' }, { view: 'IMPORT' }] },
  { label: 'کیفیت', pages: [{ view: 'COMPLAINTS' }, { view: 'CHANGE_REQUESTS' }] },
  {
    label: 'گزارش‌ها',
    pages: [
      { view: 'STATISTICS_DASHBOARD', reportsTab: 'MONITOR' },
      { view: 'STATISTICS_DASHBOARD', reportsTab: 'CHANGES' },
    ],
  },
  { label: 'مدیریت', pages: [{ view: 'USERS' }, { view: 'SETTINGS' }, { view: 'AUDIT' }] },
];

export function pageSection(place: Place, mayOpen: (view: AppView) => boolean): PageSection | null {
  const isShown = (p: Page) => p.view === place.view && (p.view !== 'STATISTICS_DASHBOARD' || p.reportsTab === place.reportsTab);
  const section = SECTIONS.find((s) => s.pages.some(isShown));
  if (!section) return null;
  const pages = section.pages
    .filter((p) => mayOpen(p.view))
    .map((p): SectionPage =>
      p.view === 'STATISTICS_DASHBOARD'
        ? { label: REPORT_TITLES[p.reportsTab], view: p.view, reportsTab: p.reportsTab, current: isShown(p) }
        : { label: SCREEN_TITLES[p.view], view: p.view, current: isShown(p) }
    );
  return pages.length > 1 ? { label: section.label, pages } : null;
}
