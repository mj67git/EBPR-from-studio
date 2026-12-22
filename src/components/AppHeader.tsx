import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Factory,
  FlaskConical,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  FileText,
  Inbox,
  KeyRound,
  LayoutDashboard,
  ListTree,
  LogOut,
  MessageSquareWarning,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  ScrollText,
  Search,
  Settings,
  User,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, MenuEntry, type MenuGroup } from './ui/Menu';
import { useWideScreen } from '../hooks/useWideScreen';
import type { ShownDivision } from '../hooks/useShownDivision';
import { DIVISION_LABELS_FA } from '../data/mockProducts';
import { jalaliOfDay } from '../domain/reportSeries';
import type { ReportsTab } from '../domain/route';
import { toPersianDigits } from '../utils/pagination';
import { changeScreen } from '../utils/screenTransition';
import { SHAMSI_MONTHS } from '../utils/shamsiDate';

export type AppView =
  | 'DASHBOARD'
  | 'UNITS_PORTAL'
  | 'BATCH_LIST'
  | 'LINE_WORKSPACE'
  | 'CHANGE_REQUESTS'
  | 'COMPLAINTS'
  | 'STATISTICS_DASHBOARD'
  | 'USERS'
  | 'SETTINGS'
  | 'AUDIT'
  | 'IMPORT';

interface NavItem {
  view: AppView;
  /** The tab of the reports screen the item opens */
  tab?: ReportsTab;
  label: string;
  /** Label under the icon on phones and in a group's trigger */
  short: string;
  icon: React.ComponentType<{ className?: string }>;
}

/** A top-level entry: one screen, or a group of screens opened from a dropdown */
type NavEntry = { kind: 'item'; item: NavItem } | { kind: 'group'; id: string; label: string; icon: NavItem['icon']; items: NavItem[] };

const DASHBOARD: NavItem = { view: 'DASHBOARD', label: 'داشبورد', short: 'داشبورد', icon: LayoutDashboard };
const INBOX: NavItem = { view: 'UNITS_PORTAL', label: 'کارتابل', short: 'کارتابل', icon: Inbox };
const BATCHES: NavItem = { view: 'LINE_WORKSPACE', label: 'بچ‌رکوردها', short: 'بچ‌ها', icon: FileText };
const BATCH_LIST: NavItem = { view: 'BATCH_LIST', label: 'فهرست بچ‌ها', short: 'فهرست', icon: ListTree };
/** The batch records screen inside the «بچ‌رکوردها» group, named apart from the group */
const BATCH_DESK: NavItem = { ...BATCHES, label: 'میز کار بچ و MBR' };
const CHANGES: NavItem = { view: 'CHANGE_REQUESTS', label: 'درخواست‌های تغییر', short: 'تغییرات', icon: ClipboardList };
const COMPLAINTS: NavItem = { view: 'COMPLAINTS', label: 'شکایات مشتری', short: 'شکایات', icon: MessageSquareWarning };
const REPORTS: NavItem = { view: 'STATISTICS_DASHBOARD', tab: 'MONITOR', label: 'پایش و نگهداری', short: 'گزارش‌ها', icon: BarChart3 };
const CHANGE_REPORT: NavItem = { view: 'STATISTICS_DASHBOARD', tab: 'CHANGES', label: 'تغییرات بچ‌رکوردها', short: 'تغییرات', icon: BarChart3 };
const AUDIT: NavItem = { view: 'AUDIT', label: 'سابقهٔ ممیزی', short: 'ممیزی', icon: ScrollText };
const USERS: NavItem = { view: 'USERS', label: 'کاربران', short: 'کاربران', icon: Users };
const SETTINGS: NavItem = { view: 'SETTINGS', label: 'تنظیمات سامانه', short: 'تنظیمات', icon: Settings };

/**
 * Main areas. Quality records and reports are grouped so the bar fits one line on a laptop. Only
 * the screens the user may open (the role matrix) are in it: a group of one screen is that screen,
 * a group of none is left out.
 */
export function navEntries(mayOpen: (view: AppView) => boolean): NavEntry[] {
  const item = (i: NavItem): NavEntry[] => (mayOpen(i.view) ? [{ kind: 'item', item: i }] : []);
  const group = (id: string, label: string, icon: NavItem['icon'], items: NavItem[], alone: Partial<Record<AppView, NavItem>> = {}): NavEntry[] => {
    const open = items.filter((i) => mayOpen(i.view));
    if (open.length === 0) return [];
    if (open.length === 1) return [{ kind: 'item', item: alone[open[0].view] ?? open[0] }];
    return [{ kind: 'group', id, label, icon, items: open }];
  };
  return [
    ...item(DASHBOARD),
    ...item(INBOX),
    ...group('batches', 'بچ‌رکوردها', FileText, [BATCH_DESK, BATCH_LIST], { LINE_WORKSPACE: BATCHES }),
    ...group('quality', 'کیفیت', ClipboardList, [COMPLAINTS, CHANGES]),
    ...group('reports', 'گزارش‌ها', BarChart3, [REPORTS, CHANGE_REPORT, AUDIT]),
  ];
}

/** Application bar across the top: the brand, then search, date and time, and the user menu (with
    the administration and the account); the main areas are in the sidebar under it, or the bottom
    bar on phones */
export function AppHeader({
  currentView,
  inboxCount,
  onNavigate,
  reportsTab,
  userName,
  userRoles,
  canManageUsers,
  canManageSettings = false,
  canViewAudit,
  mayOpen,
  homeView = 'UNITS_PORTAL',
  onChangePassword,
  onLogout,
  onOpenSearch,
  division,
}: {
  currentView: AppView;
  /** Items waiting for the user; shown on the inbox tab */
  inboxCount?: number;
  /** A reports item names the tab it opens */
  onNavigate: (view: AppView, tab?: ReportsTab) => void;
  /** The tab of the reports screen shown, so its menu item is the active one */
  reportsTab?: ReportsTab;
  userName: string;
  userRoles: string;
  canManageUsers: boolean;
  /** System settings (initial load, stage alert days, form codes) */
  canManageSettings?: boolean;
  canViewAudit: boolean;
  /** The screens the user may open (domain/access.ts): the others are not in the bar */
  mayOpen: (view: AppView) => boolean;
  /** Where the brand at the start of the bar leads: the account's home page */
  homeView?: AppView;
  onChangePassword: () => void;
  onLogout: () => void;
  /** Opens the search across the app (also Ctrl+K) */
  onOpenSearch: () => void;
  /** The user's divisions and, for a user of both, the one shown (hooks/useShownDivision.ts) */
  division?: ShownDivision;
}) {
  const adminEntries: MenuEntry[] = [
    ...(canManageUsers
      ? [{ label: 'کاربران', icon: Users, onSelect: () => onNavigate('USERS'), active: currentView === 'USERS' }]
      : []),
    ...(canManageSettings
      ? [{ label: 'تنظیمات سامانه', icon: Settings, onSelect: () => onNavigate('SETTINGS'), active: currentView === 'SETTINGS' }]
      : []),
    ...(canViewAudit
      ? [{ label: 'سابقهٔ ممیزی', icon: ScrollText, onSelect: () => onNavigate('AUDIT'), active: currentView === 'AUDIT' }]
      : []),
  ];
  const accountEntries: MenuEntry[] = [
    { label: 'تغییر رمز عبور', icon: KeyRound, onSelect: onChangePassword },
    { label: 'خروج', icon: LogOut, onSelect: onLogout, danger: true },
  ];
  const entries = navEntries(mayOpen);
  const isCurrent = (i: NavItem) => i.view === currentView && (!i.tab || i.tab === reportsTab);

  return (
    <>
      <header className="no-print sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center gap-2 lg:gap-4">
        <button
          type="button"
          onClick={() => onNavigate(homeView)}
          className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          title="سامانه صدور و چاپ بچ‌رکورد تماد"
        >
          <img src="/brand/temad-logo.png" alt="" className="h-11 w-auto" />
          <span className={`text-right leading-tight ${division?.shown ? 'max-sm:sr-only' : ''}`}>
            <span className="block text-base font-extrabold text-brand-900">TEMAD BPR</span>
            <span className="block text-xs font-medium text-slate-600">صدور و چاپ بچ‌رکورد</span>
          </span>
        </button>

        {division && <DivisionSwitch division={division} />}

        {/* Search across the app: a wide bar in the middle of the header (an icon on phones) */}
        <div className="mr-auto md:mr-0 md:flex-1 flex justify-center min-w-0">
          <button
            type="button"
            onClick={onOpenSearch}
            className="btn btn-ghost btn-icon text-slate-700 md:w-full md:max-w-md md:h-11 md:px-4 md:justify-start md:gap-3 md:rounded-full md:border md:border-slate-200 md:bg-slate-50 md:hover:bg-white md:hover:border-slate-300 md:font-normal"
            title="جستجو در سامانه (Ctrl+K)"
            aria-keyshortcuts="Control+K"
          >
            <Search className="w-5 h-5 shrink-0 md:text-slate-500" aria-hidden="true" />
            {/* The name is the words on the button (WCAG 2.5.3): shown from tablets on, only read on phones */}
            <span className="sr-only md:not-sr-only text-sm text-slate-600">
              جستجو در سامانه
              <span aria-hidden="true">…</span>
            </span>
            <kbd className="kbd hidden md:inline-flex mr-auto h-6 px-2 rounded-full bg-white">Ctrl + K</kbd>
          </button>
        </div>

        <div className="flex items-center gap-1.5 lg:gap-4">
          {mayOpen('UNITS_PORTAL') && (
            // Notifications: what waits for the user, in the inbox
            <button
              type="button"
              onClick={() => onNavigate('UNITS_PORTAL')}
              className="btn btn-ghost btn-icon relative text-slate-700"
              aria-label={inboxCount ? `کارتابل، ${inboxCount.toLocaleString('fa-IR')} مورد منتظر اقدام شما` : 'کارتابل'}
              title="کارهای منتظر شما (کارتابل)"
            >
              <Bell className="w-5 h-5" aria-hidden="true" />
              {!!inboxCount && (
                // Keyed by the count: a new item in the inbox bumps it once (index.css, badge-bump)
                <span key={inboxCount} className="badge-bump absolute top-0.5 left-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white ui-caption font-bold flex items-center justify-center" aria-hidden="true">
                  {inboxCount.toLocaleString('fa-IR')}
                </span>
              )}
            </button>
          )}
          <HeaderClock />
          <span className="hidden lg:block w-px h-9 bg-slate-200" aria-hidden="true" />
          <UserMenu
            userName={userName}
            userRoles={userRoles}
            groups={[
              { title: 'مدیریت', entries: adminEntries },
              { entries: accountEntries },
            ]}
          />
        </div>
      </header>

      <BottomBar entries={entries} inboxCount={inboxCount} onNavigate={onNavigate} isCurrent={isCurrent} />
    </>
  );
}

/**
 * The division shown, next to the brand: for a user of both divisions a switch between them (only
 * what is shown changes, not what the user may do); for a user of one, its name.
 */
function DivisionSwitch({ division }: { division: ShownDivision }) {
  const { divisions, shown, choose } = division;
  if (!shown) {
    if (divisions.length !== 1) return null;
    return <span className="chip chip-info hidden sm:inline-flex">{DIVISION_LABELS_FA[divisions[0]]}</span>;
  }
  const options = [
    { id: 'API' as const, label: 'API', icon: Factory },
    { id: 'FINISHED' as const, label: 'Finish', icon: FlaskConical },
  ];
  return (
    <div role="group" aria-label="بخش نمایش‌داده‌شده" className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-brand-50 border border-brand-100 p-1">
      {options.map(({ id, label, icon: Icon }) => {
        const on = shown === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => !on && changeScreen(() => choose(id))}
            aria-pressed={on}
            title={DIVISION_LABELS_FA[id]}
            className={`relative inline-flex items-center gap-1.5 h-9 px-3 sm:px-5 rounded-full text-sm font-semibold cursor-pointer transition-colors ${
              on ? 'text-white' : 'text-brand-900 hover:bg-white/70'
            }`}
          >
            {/* The chosen division's fill slides across */}
            {on && <motion.span layoutId="division-thumb" transition={SLIDE} className="absolute inset-0 rounded-full bg-brand-800 shadow-sm" aria-hidden="true" />}
            <Icon className="relative w-4 h-4 max-sm:hidden" aria-hidden="true" />
            <span className="relative" dir="ltr">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

const FOLDED_KEY = 'ebpr.sidebar.folded';
/** A state change in the bars: 220ms, quick to start and soft to settle (DESIGN.md, Motion) */
const SLIDE = { type: 'tween', duration: 0.22, ease: [0.16, 1, 0.3, 1] } as const;

/**
 * Tablets and up: the main areas in a navy sidebar on the right, under the header, with the administration screens
 * the user may open. Below xl, and while the draft editor sits beside the A4 page, it shows icons
 * only; from xl on the viewer can fold it to icons, and the choice stays in this browser.
 */
export function AppSidebar({
  currentView,
  reportsTab,
  inboxCount,
  onNavigate,
  mayOpen,
  forceFolded = false,
}: {
  currentView: AppView;
  reportsTab?: ReportsTab;
  inboxCount?: number;
  onNavigate: (view: AppView, tab?: ReportsTab) => void;
  mayOpen: (view: AppView) => boolean;
  /** Icons only, whatever the viewer chose: the draft editor needs the width */
  forceFolded?: boolean;
}) {
  const wide = useWideScreen();
  const [chosenFolded, setChosenFolded] = useState(() => {
    try {
      return localStorage.getItem(FOLDED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const canFold = wide && !forceFolded;
  const folded = !canFold || chosenFolded;
  const toggleFolded = () => {
    setChosenFolded((v) => {
      try {
        localStorage.setItem(FOLDED_KEY, v ? '0' : '1');
      } catch {
        // Not kept: the sidebar still folds for this visit
      }
      return !v;
    });
  };

  const admin = [USERS, SETTINGS].filter((i) => mayOpen(i.view));
  const entries: NavEntry[] = [
    ...navEntries(mayOpen),
    ...(admin.length === 1 ? [{ kind: 'item' as const, item: admin[0] }] : admin.length > 1 ? [{ kind: 'group' as const, id: 'admin', label: 'مدیریت', icon: Settings, items: admin }] : []),
  ];
  const isCurrent = (i: NavItem) => i.view === currentView && (!i.tab || i.tab === reportsTab);

  const currentGroup = entries.find(entry => entry.kind === 'group' && entry.items.some(isCurrent));
  const currentGroupId = currentGroup?.kind === 'group' ? currentGroup.id : null;
  const [openGroupId, setOpenGroupId] = useState<string | null>(currentGroupId);
  useEffect(() => {
    setOpenGroupId(currentGroupId);
  }, [currentView, reportsTab, currentGroupId]);

  const link = (item: NavItem, nested = false) => {
    const { view, tab, label, icon: Icon } = item;
    const active = isCurrent(item);
    const count = view === 'UNITS_PORTAL' && !!inboxCount ? inboxCount.toLocaleString('fa-IR') : null;
    return (
      <li key={`${view}-${tab ?? ''}`}>
        <button
          type="button"
          onClick={() => onNavigate(view, tab)}
          aria-current={active ? 'page' : undefined}
          aria-label={folded ? (count ? `${label}، ${count} مورد` : label) : undefined}
          title={folded ? label : undefined}
          className={`relative w-full flex items-center gap-3 h-10 rounded-lg ui-nav-item cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white ${
            folded ? 'justify-center px-0' : nested ? 'pr-9 pl-3' : 'px-3'
          } ${active ? 'text-white font-semibold' : 'text-brand-100 hover:bg-white/10 hover:text-white'}`}
        >
          {/* The active item's fill slides from the item left to the one opened */}
          {active && <motion.span layoutId="sidebar-active" transition={SLIDE} className="absolute inset-0 rounded-lg bg-brand-600" aria-hidden="true" />}
          <Icon className="relative w-[18px] h-[18px] shrink-0" />
          {!folded && <span className="label-in relative flex-1 min-w-0 truncate text-right">{label}</span>}
          {count &&
            (folded ? (
              <span className="absolute top-1 left-2.5 z-10 min-w-4 h-4 px-1 rounded-full bg-amber-400 text-brand-950 ui-caption font-bold flex items-center justify-center" aria-hidden="true">
                {count}
              </span>
            ) : (
              <span className="relative min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-brand-950 text-xs font-bold inline-flex items-center justify-center">{count}</span>
            ))}
        </button>
      </li>
    );
  };

  return (
    <aside
      className={`no-print hidden md:flex flex-col shrink-0 sticky top-16 h-[calc(100dvh-4rem)] bg-brand-800 text-brand-100 transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
        folded ? 'w-[72px]' : 'w-64'
      }`}
    >
      <nav aria-label="بخش‌های اصلی" className="flex-1 min-h-0 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {entries.map((entry) => {
            if (entry.kind === 'item') return link(entry.item);
            // Folded: the screens of a group one after another, the groups apart by a line
            if (folded)
              return (
                <li key={entry.id} className="pt-1 mt-1 border-t border-white/10">
                  <ul className="space-y-1" aria-label={entry.label}>
                    {entry.items.map((i) => link(i))}
                  </ul>
                </li>
              );
            const open = openGroupId === entry.id;
            const GroupIcon = entry.icon;
            const listId = `sidebar-group-${entry.id}`;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => setOpenGroupId(previous => previous === entry.id ? null : entry.id)}
                  aria-expanded={open}
                  aria-controls={listId}
                  className={`w-full flex items-center gap-3 h-10 px-3 rounded-lg ui-nav-item cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white hover:bg-white/10 hover:text-white ${
                    entry.items.some(isCurrent) ? 'text-white font-semibold' : 'text-brand-100'
                  }`}
                >
                  <GroupIcon className="w-[18px] h-[18px] shrink-0" />
                  <span className="flex-1 text-right">{entry.label}</span>
                  <ChevronDown className={`w-4 h-4 text-brand-200 transition-transform motion-reduce:transition-none ${open ? '' : 'rotate-90'}`} aria-hidden="true" />
                </button>
                {/* Opens and closes to its own height; clipped only while it moves, so focus rings show */}
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.ul
                      id={listId}
                      className="space-y-1 pt-1"
                      initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                      animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                      exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                      transition={SLIDE}
                    >
                      {entry.items.map((i) => link(i, true))}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      </nav>

      {canFold && (
        <button
          type="button"
          onClick={toggleFolded}
          aria-expanded={!folded}
          className={`h-12 shrink-0 flex items-center gap-3 border-t border-white/10 text-sm text-brand-200 hover:text-white hover:bg-white/5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white ${
            folded ? 'justify-center' : 'px-6'
          }`}
          title={folded ? 'باز کردن منو' : 'جمع کردن منو'}
        >
          {folded ? <PanelRightOpen className="w-[18px] h-[18px]" /> : <PanelRightClose className="w-[18px] h-[18px]" />}
          <span className={folded ? 'sr-only' : ''}>{folded ? 'باز کردن منو' : 'جمع کردن منو'}</span>
        </button>
      )}
    </aside>
  );
}

/**
 * Phones: the main areas as a bar at the bottom of the screen. Four direct entries (dashboard,
 * inbox, batches, complaints; without the dashboard, reports) and «بیشتر» for the rest.
 */
function BottomBar({
  entries,
  inboxCount,
  onNavigate,
  isCurrent,
}: {
  entries: NavEntry[];
  inboxCount?: number;
  onNavigate: (view: AppView, tab?: ReportsTab) => void;
  isCurrent: (item: NavItem) => boolean;
}) {
  const all = entries.flatMap((e) => (e.kind === 'item' ? [e.item] : e.items));
  const primaryViews: AppView[] = ['DASHBOARD', 'UNITS_PORTAL', 'LINE_WORKSPACE', 'COMPLAINTS', 'STATISTICS_DASHBOARD'];
  const primary = all.filter((i) => primaryViews.includes(i.view)).slice(0, 4);
  const more = all.filter((i) => !primary.includes(i));
  const cell = 'relative flex-1 h-full inline-flex flex-col items-center justify-center gap-1 ui-nav-item cursor-pointer';
  return (
    <nav
      className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 flex items-stretch h-16"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      aria-label="بخش‌های اصلی"
    >
      {primary.map((item) => {
        const { view, tab, short, label, icon: Icon } = item;
        const active = isCurrent(item);
        return (
          <button
            key={`${view}-${tab ?? ''}`}
            type="button"
            onClick={() => onNavigate(view, tab)}
            aria-current={active ? 'page' : undefined}
            className={`${cell} ${active ? 'text-brand-800' : 'text-slate-600'}`}
          >
            {/* The active area: a navy line along the top of its cell */}
            {active && <motion.span layoutId="bottombar-active" transition={SLIDE} className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-brand-800" />}
            <span className="relative inline-flex">
              <Icon className="w-5 h-5" aria-hidden="true" />
              {view === 'UNITS_PORTAL' && !!inboxCount && (
                <span aria-hidden="true" className="absolute -top-2 -left-3 min-w-4 h-4 px-1 rounded-full bg-brand-800 text-white text-xs font-bold flex items-center justify-center">
                  {inboxCount.toLocaleString('fa-IR')}
                </span>
              )}
            </span>
            {short}
            {(short !== label || (view === 'UNITS_PORTAL' && !!inboxCount)) && (
              <span className="sr-only">{short !== label ? `، ${label}` : ''}{view === 'UNITS_PORTAL' && inboxCount ? `، ${inboxCount.toLocaleString('fa-IR')} مورد منتظر اقدام شما` : ''}</span>
            )}
          </button>
        );
      })}
      {more.length > 0 && (
        <Menu
          triggerLabel="بیشتر"
          wrapperClassName="flex-1 h-full"
          placement="above"
          align="left"
          width="w-56"
          triggerClassName={`${cell} w-full ${more.some(isCurrent) ? 'text-brand-800' : 'text-slate-600'}`}
          trigger={
            <>
              <MoreHorizontal className="w-5 h-5" />
              بیشتر
            </>
          }
          groups={[{ entries: more.map((i) => ({ label: i.label, icon: i.icon, onSelect: () => onNavigate(i.view, i.tab), active: isCurrent(i) })) }]}
        />
      )}
    </nav>
  );
}

const WEEKDAYS_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];

/** Today's Shamsi date and the time in Tehran (UTC+3:30), refreshed every few seconds */
function HeaderClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  const tehran = new Date(now + 3.5 * 3_600_000);
  const day = Math.floor(tehran.getTime() / 86_400_000);
  const j = jalaliOfDay(day);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = toPersianDigits(`${pad(tehran.getUTCHours())}:${pad(tehran.getUTCMinutes())}`);
  const weekday = WEEKDAYS_FA[tehran.getUTCDay()];
  const month = SHAMSI_MONTHS[j.jm - 1]?.name ?? '';
  const shortDate = toPersianDigits(`${j.jy}/${pad(j.jm)}/${pad(j.jd)}`);
  const title = `${weekday} ${toPersianDigits(j.jd)} ${month} ${toPersianDigits(j.jy)}، ساعت ${time} (به وقت تهران)`;
  return (
    // The date with its calendar and the time under it; on narrow laptops the short date, not on phones
    <div className="max-sm:hidden flex items-center gap-2.5 whitespace-nowrap" title={title}>
      <CalendarDays className="hidden lg:block w-5 h-5 text-slate-500 shrink-0" aria-hidden="true" />
      <div className="flex flex-col leading-tight">
        <span className="hidden lg:block text-sm font-semibold text-slate-800">
          {weekday} {toPersianDigits(j.jd)} {month} {toPersianDigits(j.jy)}
        </span>
        <span className="lg:hidden text-xs font-mono-num text-slate-600">{shortDate}</span>
        <time className="text-sm font-bold font-mono-num text-slate-900 lg:font-medium lg:text-slate-600">{time}</time>
      </div>
    </div>
  );
}

function UserMenu({
  userName,
  userRoles,
  groups,
}: {
  userName: string;
  userRoles: string;
  groups: { title?: string; entries: MenuEntry[] }[];
}) {
  return (
    <Menu
      triggerClassName="flex items-center gap-2.5 h-12 pr-1 pl-2 rounded-xl hover:bg-slate-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      trigger={
        <>
          {/* The avatar is a picture, not text: the button is named by the name and role beside it
              (read on narrow screens too, WCAG 2.5.3), and announced as a menu */}
          <span className="w-10 h-10 rounded-full bg-brand-800 text-white flex items-center justify-center shrink-0" aria-hidden="true">
            <User className="w-5 h-5" />
          </span>
          <span className="text-right leading-tight sr-only xl:not-sr-only xl:block">
            <span className="block text-sm font-medium text-slate-900 max-w-44 truncate whitespace-nowrap">{userName}</span>
            <span className="block text-xs text-slate-600 max-w-44 truncate">{userRoles}</span>
          </span>
          <ChevronDown className="w-4 h-4 text-slate-500" />
        </>
      }
      header={
        <div className="xl:hidden px-3 py-2 border-b border-slate-100 mb-1.5">
          <div className="text-sm font-medium text-slate-900">{userName}</div>
          <div className="text-xs text-slate-600">{userRoles}</div>
        </div>
      }
      groups={groups}
    />
  );
}
