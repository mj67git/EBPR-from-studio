import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Loader2,
  ClipboardCheck,
  ClipboardList,
  FilePen,
  Hourglass,
  Inbox,
  MessageSquareWarning,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Stamp,
  Trash2,
  Factory,
} from 'lucide-react';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { daysSince, InboxItem, InboxSection, InboxSectionId, isOverdue, lateIn, orderInboxSections, overdueAfterOf, prioritizedInboxRows } from '../domain/inbox';
import { QualityAlertDays } from '../domain/qualityAlerts';
import { toPersianDigits } from '../utils/pagination';
import { usePaged } from '../hooks/usePaged';
import { Pager } from './ui/Pager';
import { PageHeader } from './ui/PageHeader';
import { EmptyState, SkeletonRows } from './ui/EmptyState';
import { SearchField } from './ui/SearchField';
import { Tabs } from './ui/Tabs';
import { BranchDisclosure } from './ui/branching-tree-nav';
import { matchesSearch, searchTerms } from '../utils/search';
import { ErrorNotice } from './ui/ErrorNotice';
import { scrollBehavior } from '../utils/motion';

/** Shared ease-out curve from docs/redesign/DESIGN.md (--ease-out-expo) */
const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

type InboxTab = 'ALL' | 'DECISIONS' | 'IN_PROGRESS' | 'WAITING';

/** Short names of the sections for the summary at the top (the cards below carry the full titles) */
const SECTION_SHORT: Record<InboxSectionId, string> = {
  APPROVE_MBR: 'تأیید MBR',
  APPROVE_REPRINT: 'تأیید چاپ مجدد',
  APPROVE_REPROCESS: 'تأیید ری‌پروسس',
  REVIEW_DEVIATION: 'بررسی انحراف',
  CLOSE_COMPLAINT: 'بستن شکایت',
  ISSUE_REPROCESS: 'صدور ری‌پروسس',
  COMPLAINT_FOLLOW_UP: 'شکایت باز',
  CHANGE_REQUEST_FOLLOW_UP: 'درخواست تغییر باز',
  PRINT: 'آمادهٔ چاپ',
  EDIT_DRAFT: 'پیش‌نویس‌ها',
  AWAITING_RETURN: 'منتظر برگشت',
  AWAITING_ARCHIVE: 'منتظر بایگانی',
  DESTRUCTION_DUE: 'سررسید امحا',
  WAITING_ON_OTHERS: 'منتظر دیگران',
};

/** Sections that wait on the user's own decision or signature, shown first in the summary */
const DECISIONS = new Set<InboxSectionId>(['APPROVE_MBR', 'APPROVE_REPRINT', 'APPROVE_REPROCESS', 'REVIEW_DEVIATION', 'CLOSE_COMPLAINT']);

const SECTION_ICONS: Record<InboxSectionId, React.ComponentType<{ className?: string }>> = {
  APPROVE_MBR: Stamp,
  APPROVE_REPRINT: ShieldCheck,
  APPROVE_REPROCESS: RotateCcw,
  REVIEW_DEVIATION: AlertTriangle,
  CLOSE_COMPLAINT: MessageSquareWarning,
  ISSUE_REPROCESS: RotateCcw,
  COMPLAINT_FOLLOW_UP: MessageSquareWarning,
  CHANGE_REQUEST_FOLLOW_UP: ClipboardList,
  PRINT: Printer,
  EDIT_DRAFT: FilePen,
  AWAITING_RETURN: ClipboardCheck,
  AWAITING_ARCHIVE: Archive,
  DESTRUCTION_DUE: CalendarClock,
  WAITING_ON_OTHERS: Hourglass,
};

const VISIBLE_ROWS = 5;
/** Rows per page once a section is expanded */
const EXPANDED_PAGE_SIZE = 20;

/** Home page: what is waiting for the signed-in user, then browsing by production line */
export function InboxView({
  userName,
  sections,
  loading,
  onOpen,
  onRefresh,
  onDiscardDraft,
  stageAlertDays,
  qualityAlertDays,
  notice,
  loadError,
  refreshing = false,
  lineParam,
  onLineParam,
  sectionParam,
  children,
}: {
  userName: string;
  /** A section to show first (?section=…, from a row of the dashboard's inbox tile) */
  sectionParam?: string;
  /** The production line the list is narrowed to, kept in the address (?line=…) */
  lineParam?: string;
  onLineParam?: (line: string | null) => void;
  /** The open controlled copies could not be read: reprints, prints and returns may be missing */
  loadError?: string | null;
  refreshing?: boolean;
  /** Warning shown above the work lists (e.g. the SOP revision is about to expire) */
  notice?: React.ReactNode;
  /** Alert limit set by the administrator: copies in production longer than this are highlighted */
  stageAlertDays?: number;
  /** Alert limits of the quality registers set by the administrator */
  qualityAlertDays?: QualityAlertDays;
  sections: InboxSection[];
  loading: boolean;
  onOpen: (item: InboxItem, section: InboxSectionId) => void;
  onRefresh: () => void;
  /** Deletes a draft (after confirmation); shown on draft rows when the user may edit MBRs */
  onDiscardDraft?: (item: InboxItem) => void;
  /** Production line browser shown under the work lists */
  children: React.ReactNode;
}) {
  const actionable = sections.filter((s) => s.id !== 'WAITING_ON_OTHERS');
  const total = actionable.reduce((n, s) => n + s.items.length, 0);
  const totalLate = useMemo(
    () => actionable.reduce((n, s) => n + lateIn(s, stageAlertDays, qualityAlertDays), 0),
    [actionable, stageAlertDays, qualityAlertDays]
  );
  const waitingCount = sections.find((s) => s.id === 'WAITING_ON_OTHERS')?.items.length ?? 0;
  const prefersReducedMotion = useReducedMotion();
  const [query, setQuery] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [activeTab, setActiveTab] = useState<InboxTab>('ALL');
  const [waitingForcedOpen, setWaitingForcedOpen] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const line = lineParam ?? '';
  const setLine = (v: string) => onLineParam?.(v || null);
  const clearFilters = () => {
    setQuery('');
    setLine('');
    setOnlyOverdue(false);
  };
  const filtered = !!(query.trim() || line || onlyOverdue);
  // Only the lines that have work are offered in the filter
  const lines = useMemo(() => {
    const ids = new Set(sections.flatMap((s) => s.items.map((i) => i.unitId)));
    return PRODUCTION_UNITS.filter((u) => ids.has(u.id));
  }, [sections]);

  const tabCounts = useMemo(() => {
    let decisions = 0;
    let inProgress = 0;
    let waiting = 0;
    for (const s of sections) {
      if (s.id === 'WAITING_ON_OTHERS') waiting += s.items.length;
      else if (DECISIONS.has(s.id)) decisions += s.items.length;
      else inProgress += s.items.length;
    }
    return { all: decisions + inProgress + waiting, decisions, inProgress, waiting };
  }, [sections]);

  const tabItems = useMemo(() => {
    const items: Array<{ id: InboxTab; label: string; count?: number }> = [
      { id: 'ALL', label: 'همه', count: tabCounts.all },
    ];
    if (tabCounts.decisions > 0) items.push({ id: 'DECISIONS', label: 'تصمیم و امضا', count: tabCounts.decisions });
    if (tabCounts.inProgress > 0) items.push({ id: 'IN_PROGRESS', label: 'کارهای در جریان', count: tabCounts.inProgress });
    if (tabCounts.waiting > 0) items.push({ id: 'WAITING', label: 'منتظر دیگران', count: tabCounts.waiting });
    return items;
  }, [tabCounts]);

  // If the selected tab becomes empty after refresh/action, fall back smoothly to ALL
  useEffect(() => {
    if (activeTab !== 'ALL' && !tabItems.some((item) => item.id === activeTab)) {
      setActiveTab('ALL');
    }
  }, [activeTab, tabItems]);

  const tabScoped = useMemo(() => {
    if (activeTab === 'ALL') return sections;
    if (activeTab === 'DECISIONS') return sections.filter((s) => DECISIONS.has(s.id));
    if (activeTab === 'WAITING') return sections.filter((s) => s.id === 'WAITING_ON_OTHERS');
    return sections.filter((s) => !DECISIONS.has(s.id) && s.id !== 'WAITING_ON_OTHERS');
  }, [sections, activeTab]);

  const shown = useMemo(() => {
    if (!filtered) return tabScoped;
    const terms = searchTerms(query);
    return tabScoped
      .map((s) => {
        const overdueAfter = overdueAfterOf(s.id, stageAlertDays, qualityAlertDays);
        return {
          ...s,
          items: s.items.filter(
            (i) =>
              (!line || i.unitId === line) &&
              (!onlyOverdue || (s.id !== 'WAITING_ON_OTHERS' && isOverdue(i, overdueAfter))) &&
              matchesSearch(terms, [i.title, i.reference, i.detail, i.lotGroupNo, PRODUCTION_UNITS.find((u) => u.id === i.unitId)?.nameFa])
          ),
        };
      })
      .filter((s) => s.items.length > 0);
  }, [tabScoped, query, line, onlyOverdue, filtered, stageAlertDays, qualityAlertDays]);
  const ordered = useMemo(() => orderInboxSections(shown, stageAlertDays, qualityAlertDays), [shown, stageAlertDays, qualityAlertDays]);
  const shownActionableCount = shown.filter((s) => s.id !== 'WAITING_ON_OTHERS').reduce((n, s) => n + s.items.length, 0);
  const shownWaitingCount = shown.find((s) => s.id === 'WAITING_ON_OTHERS')?.items.length ?? 0;
  const allCount = total + waitingCount;

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const flashSection = useCallback((id: string) => {
    setHighlightedId(id);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId((prev) => (prev === id ? null : prev));
    }, 1400);
  }, []);

  const jumpToSection = useCallback((id: string) => {
    if (id === 'WAITING_ON_OTHERS') setWaitingForcedOpen(true);
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`inbox-${id}`);
      target?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      target?.focus({ preventScroll: true });
      flashSection(id);
    });
  }, [flashSection]);

  // Arriving from a row of the dashboard's inbox tile: ensure its tab is visible, then scroll & highlight
  useEffect(() => {
    if (!sectionParam || loading) return;
    setActiveTab('ALL');
    const timer = window.setTimeout(() => jumpToSection(sectionParam), 80);
    return () => window.clearTimeout(timer);
  }, [sectionParam, loading, jumpToSection]);

  const panelVariants = {
    initial: prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0, transition: { duration: prefersReducedMotion ? 0.15 : 0.24, ease: EASE_OUT_EXPO } },
    exit: prefersReducedMotion
      ? { opacity: 0, transition: { duration: 0.12, ease: 'easeOut' as const } }
      : { opacity: 0, y: -4, transition: { duration: 0.12, ease: 'easeIn' as const } },
  };

  return (
    <div className="page">
      <PageHeader
        title="کارتابل"
        icon={Inbox}
        description={
          <>
            {userName}،{' '}
            {loading
              ? 'در حال بارگذاری…'
              : total > 0
                ? `${toPersianDigits(total)} مورد منتظر اقدام شماست.${waitingCount ? ` ${toPersianDigits(waitingCount)} مورد منتظر دیگران است.` : ''}`
                : waitingCount > 0
                  ? `کاری منتظر اقدام شما نیست. ${toPersianDigits(waitingCount)} مورد منتظر دیگران است.`
                  : 'کاری منتظر اقدام شما نیست.'}
          </>
        }
        actions={
          <button type="button" onClick={onRefresh} className="btn btn-ghost btn-sm pointer-coarse:min-h-11" disabled={loading || refreshing} aria-busy={refreshing}>
            {refreshing ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCcw className="w-4 h-4" aria-hidden="true" />}
            {refreshing ? 'در حال به‌روزرسانی…' : 'به‌روزرسانی'}
          </button>
        }
      />

      {notice && (
        <div role="status" className="flex items-start gap-2 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {loadError && (
        <ErrorNotice onRetry={onRefresh}>
          نسخه‌های چاپی دریافت نشد؛ درخواست‌های چاپ مجدد، چاپ‌های تأییدشده و بچ‌های منتظر برگشت ممکن است در کارتابل نیامده باشند. ({loadError})
        </ErrorNotice>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {loading && sections.length === 0 ? (
          <motion.div
            key="inbox-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="card"
            role="status"
            aria-busy="true"
          >
            <span className="sr-only">در حال بارگذاری کارتابل…</span>
            <SkeletonRows rows={4} columns={3} />
          </motion.div>
        ) : !loadError && sections.length === 0 ? (
          <motion.div
            key="inbox-empty"
            variants={panelVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className="card p-8 flex flex-col items-center gap-2 text-center"
          >
            <CheckCircle2 className="w-8 h-8 text-emerald-600" aria-hidden="true" />
            <div className="section-title">همه‌چیز انجام شده است</div>
            <div className="muted">مورد جدیدی برای تأیید، چاپ یا پیگیری وجود ندارد.</div>
          </motion.div>
        ) : allCount > 0 ? (
          <motion.div
            key="inbox-content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="space-y-5"
          >
            {tabItems.length > 2 && (
              <div className="overflow-x-auto pb-0.5">
                <Tabs
                  label="دسته‌بندی کارتابل"
                  value={activeTab}
                  onChange={(tab) => setActiveTab(tab)}
                  items={tabItems}
                />
              </div>
            )}

            <div className="card flex flex-wrap items-center gap-2 p-3">
              <SearchField value={query} onChange={setQuery} placeholder="جستجو در کارتابل: محصول، شماره بچ یا شرح" className="flex-1 min-w-56" />
              {lines.length > 1 && (
                <select value={line} onChange={(e) => setLine(e.target.value)} className="field h-9 pointer-coarse:min-h-11 w-auto text-sm" aria-label="فیلتر خط تولید">
                  <option value="">همهٔ خطوط</option>
                  {lines.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nameFa}
                    </option>
                  ))}
                </select>
              )}
              {(totalLate > 0 || onlyOverdue) && (
                <button
                  type="button"
                  onClick={() => setOnlyOverdue((v) => !v)}
                  aria-pressed={onlyOverdue}
                  className={`btn btn-sm h-9 pointer-coarse:min-h-11 shrink-0 ${onlyOverdue ? 'border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100' : 'btn-secondary'}`}
                >
                  <Clock className={`w-3.5 h-3.5 transition-colors duration-150 ${onlyOverdue ? 'text-amber-700' : 'text-slate-600'}`} aria-hidden="true" />
                  فقط دیرکردها
                  <span className={`font-mono-num text-xs px-1.5 py-0.5 rounded-full transition-colors duration-150 ${onlyOverdue ? 'bg-amber-200/80 text-amber-950' : 'bg-amber-50 text-amber-800'}`}>
                    {toPersianDigits(totalLate)}
                  </span>
                </button>
              )}
              <AnimatePresence initial={false}>
                {filtered && (
                  <motion.div
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 6 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="muted text-xs" role="status" aria-live="polite">
                      {`${toPersianDigits(shownActionableCount)} از ${toPersianDigits(total)} مورد منتظر اقدام شما`}
                      {waitingCount > 0 && `؛ ${toPersianDigits(shownWaitingCount)} از ${toPersianDigits(waitingCount)} مورد منتظر دیگران`}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
                      onClick={clearFilters}
                    >
                      پاک کردن فیلترها
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                role="tabpanel"
                aria-label={tabItems.find((t) => t.id === activeTab)?.label ?? 'کارتابل'}
                variants={panelVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-5"
              >
                {!query.trim() && shown.length > 2 && (
                  <nav aria-label="بخش‌های کارتابل" className="card p-3 space-y-2">
                    {[
                      { label: 'منتظر تصمیم یا امضای شما', list: ordered.filter((s) => DECISIONS.has(s.id)) },
                      { label: 'کارهای در جریان', list: ordered.filter((s) => !DECISIONS.has(s.id)) },
                    ]
                      .filter((g) => g.list.length > 0)
                      .map((g) => (
                        <div key={g.label} className="sm:flex sm:items-center sm:gap-1.5">
                          <span className="block mb-1 sm:mb-0 text-xs font-semibold text-slate-600 sm:w-44 shrink-0">{g.label}</span>
                          <div className="relative flex flex-wrap items-center gap-1.5">
                            {g.list.map((s) => {
                              const Icon = SECTION_ICONS[s.id];
                              const late = s.id === 'WAITING_ON_OTHERS' ? 0 : lateIn(s, stageAlertDays, qualityAlertDays);
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  title={s.title}
                                  onClick={() => jumpToSection(s.id)}
                                  className="btn btn-secondary btn-sm pointer-coarse:min-h-11 max-w-full"
                                >
                                  <Icon className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                                  <span>{SECTION_SHORT[s.id]}</span>
                                  <span className="font-mono-num text-xs text-slate-600">{toPersianDigits(s.items.length)}</span>
                                  {late > 0 && (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-bold font-mono-num text-amber-900"
                                      aria-label={`${toPersianDigits(late)} مورد دارای دیرکرد`}
                                    >
                                      <Clock className="w-3 h-3" aria-hidden="true" />
                                      {toPersianDigits(late)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </nav>
                )}

                <AnimatePresence mode="wait" initial={false}>
                  {filtered && shown.length === 0 ? (
                    <motion.div
                      key="filtered-empty"
                      variants={panelVariants}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      className="card"
                    >
                      <EmptyState
                        title="موردی با این مشخصات در کارتابل نیست"
                        hint={onlyOverdue ? 'فیلتر «فقط دیرکردها» را بردارید یا جستجو را تغییر دهید.' : 'جستجو یا خط تولید را تغییر دهید.'}
                        icon={Search}
                        compact
                        action={<button type="button" className="btn btn-secondary btn-sm pointer-coarse:min-h-11" onClick={clearFilters}>پاک کردن فیلترها</button>}
                      />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="filtered-sections"
                      initial={false}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      className="space-y-5"
                    >
                      {ordered.map((s, idx) => (
                        <motion.div
                          key={s.id}
                          layout={prefersReducedMotion ? false : 'position'}
                          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0.15 : 0.24,
                            delay: prefersReducedMotion ? 0 : Math.min(idx, 5) * 0.03,
                            ease: EASE_OUT_EXPO,
                          }}
                        >
                          <InboxSectionCard
                            section={s}
                            filterKey={`${activeTab}|${query}|${line}|${onlyOverdue}`}
                            forceOpen={filtered || activeTab === 'WAITING' || (s.id === 'WAITING_ON_OTHERS' && waitingForcedOpen)}
                            highlighted={highlightedId === s.id}
                            onOpen={onOpen}
                            onDiscard={s.id === 'EDIT_DRAFT' ? onDiscardDraft : undefined}
                            stageAlertDays={stageAlertDays}
                            qualityAlertDays={qualityAlertDays}
                          />
                        </motion.div>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <LineBrowser>{children}</LineBrowser>
    </div>
  );
}

/** Browsing by production line: a way round the app, not work; it starts folded */
function LineBrowser({ children }: { children: React.ReactNode }) {
  const stored = 'inbox.lines';
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(stored) === 'open';
    } catch {
      return false;
    }
  });
  const bodyId = useId();
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(stored, o ? 'closed' : 'open');
      } catch {
        // the choice is only a convenience
      }
      return !o;
    });
  return (
    <section className="space-y-3 pt-2" aria-label="مرور بر اساس خط تولید">
      <h2 className="section-title">
        <button type="button" className="inline-flex items-center gap-2 min-h-11 cursor-pointer" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
          <Factory className="w-4 h-4 text-brand-800" aria-hidden="true" />
          مرور بر اساس خط تولید
          <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-700">
            {open ? 'بستن' : 'نمایش'}
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </span>
        </button>
      </h2>
      <BranchDisclosure open={open}>
        <div id={bodyId}>{children}</div>
      </BranchDisclosure>
    </section>
  );
}

function InboxSectionCard({
  section,
  filterKey,
  forceOpen = false,
  highlighted = false,
  onOpen,
  onDiscard,
  stageAlertDays,
  qualityAlertDays,
}: {
  section: InboxSection;
  filterKey: string;
  forceOpen?: boolean;
  highlighted?: boolean;
  stageAlertDays?: number;
  qualityAlertDays?: QualityAlertDays;
  onOpen: (item: InboxItem, section: InboxSectionId) => void;
  onDiscard?: (item: InboxItem) => void;
}) {
  const prefersReducedMotion = useReducedMotion();
  const muted = section.id === 'WAITING_ON_OTHERS';
  const isDecision = DECISIONS.has(section.id);
  const [sectionOpen, setSectionOpen] = useState(!muted);
  useEffect(() => {
    if (forceOpen) setSectionOpen(true);
  }, [forceOpen]);
  const [expanded, setExpanded] = useState(false);
  const Icon = SECTION_ICONS[section.id];
  const overdueAfter = overdueAfterOf(section.id, stageAlertDays, qualityAlertDays);
  const allRows = useMemo(() => prioritizedInboxRows(section.items, overdueAfter), [section.items, overdueAfter]);
  // Expanded, a long list is shown a page at a time
  const paged = usePaged(allRows, EXPANDED_PAGE_SIZE, `${filterKey}|${expanded}`);
  const rows = expanded ? paged.items : allRows.slice(0, VISIBLE_ROWS);
  const listId = useId();
  const lateCount = section.items.filter((i) => isOverdue(i, overdueAfter)).length;
  const bodyShown = !muted || sectionOpen;

  return (
    <section
      id={`inbox-${section.id}`}
      tabIndex={-1}
      aria-labelledby={`inbox-title-${section.id}`}
      className={`card overflow-hidden scroll-mt-20 transition-[box-shadow,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-brand-600 ${
        highlighted
          ? 'border-brand-400 ring-2 ring-brand-500/35 shadow-md'
          : isDecision
            ? 'border-brand-200/90'
            : ''
      }`}
    >
      <header
        className={`flex flex-wrap items-center gap-2 px-4 py-3 transition-colors duration-200 ${bodyShown ? 'border-b border-slate-100' : ''} ${
          isDecision ? 'bg-brand-50/40' : muted ? 'bg-slate-50/70' : ''
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${muted ? 'text-slate-600' : 'text-brand-800'}`} aria-hidden="true" />
        <h2 id={`inbox-title-${section.id}`} className="section-title min-w-0">
          {section.title}
        </h2>
        <span className="chip chip-neutral shrink-0">
          {allRows.length < section.items.length
            ? `${toPersianDigits(section.items.length)} مورد در ${toPersianDigits(allRows.length)} ردیف`
            : `${toPersianDigits(section.items.length)} مورد`}
        </span>
        {!muted && lateCount > 0 && (
          <span className="chip chip-warning shrink-0">
            <Clock className="w-3 h-3" aria-hidden="true" />
            {lateCount === section.items.length ? 'همه دارای دیرکرد' : `${toPersianDigits(lateCount)} مورد دارای دیرکرد`}
          </span>
        )}
        {muted && (
          <button
            type="button"
            onClick={() => setSectionOpen((v) => !v)}
            aria-expanded={sectionOpen}
            aria-controls={listId}
            className="btn btn-ghost btn-sm pointer-coarse:min-h-11 ms-auto text-xs font-semibold text-brand-700"
          >
            {sectionOpen ? 'بستن' : 'نمایش'}
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${sectionOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        )}
      </header>
      <AnimatePresence initial={false}>
      {bodyShown && (
        <motion.div
          key="section-body"
          initial={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.14 : 0.22, ease: EASE_OUT_EXPO }}
          style={{ overflow: 'clip' }}
        >
          <ul id={listId} className="divide-y divide-slate-100">
            {rows.map((row, rowIdx) => {
              const item = row[0];
              const waitingDays = row.map((lot) => daysSince(lot.sinceIso)).filter((value): value is number => value !== null);
              const days = waitingDays.length ? Math.max(...waitingDays) : null;
              const overdue = row.some((lot) => isOverdue(lot, overdueAfter));
              const unit = PRODUCTION_UNITS.find((u) => u.id === item.unitId);
              return (
                <motion.li
                  key={item.key}
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: prefersReducedMotion ? 0.12 : 0.18,
                    delay: prefersReducedMotion ? 0 : Math.min(rowIdx, 5) * 0.02,
                    ease: EASE_OUT_EXPO,
                  }}
                  // A single item opens from anywhere on its row (its button is the keyboard way); lots open from their own buttons
                  onClick={row.length > 1 ? undefined : () => onOpen(item, section.id)}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5 transition-colors duration-150 ${row.length > 1 ? '' : 'hover:bg-slate-50 cursor-pointer'}`}
                >
                  <div className="min-w-0 flex-1 sm:max-w-[38rem]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                      {row.length > 1 ? (
                        <span className="chip chip-neutral">
                          {toPersianDigits(row.length)} لات،
                          <span className="font-mono-num" dir="ltr">
                            {item.lotGroupNo}
                          </span>
                        </span>
                      ) : (
                        <span className="chip chip-neutral font-mono-num" dir="ltr">
                          {item.reference}
                        </span>
                      )}
                      {unit && <span className="text-xs font-medium text-slate-600">{unit.nameFa}</span>}
                    </div>
                    <div className="ui-caption text-slate-600 mt-0.5 line-clamp-2" title={item.detail}>
                      {item.detail}
                    </div>
                  </div>
                  {/* On a phone, how long and the action go on their own line under the text */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 max-sm:basis-full max-sm:justify-between">
                    {days !== null &&
                      (overdue ? (
                        // Late: the clock and the colour, and in words for a screen reader; the section heading counts them
                        <span
                          className="sm:min-w-20 inline-flex items-center gap-1 ui-caption font-semibold text-amber-800 whitespace-nowrap"
                          aria-label={`${row.length > 1 ? 'حداکثر ' : ''}${toPersianDigits(days)} روز منتظر؛ بیش از ${toPersianDigits(overdueAfter ?? 0)} روز مجاز`}
                        >
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {row.length > 1 && 'تا '}{toPersianDigits(days)} روز
                        </span>
                      ) : (
                        <span className="sm:min-w-20 ui-caption whitespace-nowrap text-slate-600">{days === 0 ? 'امروز' : `${row.length > 1 ? 'تا ' : ''}${toPersianDigits(days)} روز`}</span>
                      ))}
                    {row.length > 1 ? (
                      <div className="basis-full sm:basis-auto flex flex-wrap items-center gap-1.5" role="group" aria-label={`${section.action} لات‌های ${item.lotGroupNo}`}>
                        <span className="text-xs text-slate-600">{section.action}:</span>
                        {row.map((lot) => {
                          const lotLate = !muted && isOverdue(lot, overdueAfter);
                          const lotDays = daysSince(lot.sinceIso);
                          return (
                            <button
                              key={lot.key}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpen(lot, section.id);
                              }}
                              className={`btn btn-sm pointer-coarse:min-h-11 ${
                                lotLate
                                  ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  : muted
                                    ? 'btn-ghost'
                                    : 'btn-secondary'
                              }`}
                              title={`${section.action} ${lot.reference}${lotDays !== null ? ` (${toPersianDigits(lotDays)} روز)` : ''}`}
                              aria-label={`${section.action} لات ${toPersianDigits(lot.lotIndex ?? '')} (${lot.reference})${lotLate ? `، دارای دیرکرد` : ''}`}
                            >
                              {lotLate && <Clock className="w-3 h-3 text-amber-700" aria-hidden="true" />}
                              لات {toPersianDigits(lot.lotIndex ?? '')}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(item, section.id);
                        }}
                        aria-label={`${section.action} ${item.title} (${item.reference})`}
                        className={`btn btn-sm pointer-coarse:min-h-11 ${muted ? 'btn-ghost' : 'btn-secondary'}`}
                      >
                        {section.action}
                        <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    {onDiscard && (
                      <span className="inline-flex items-center ps-2 border-s border-slate-200">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDiscard(item);
                          }}
                          className="btn btn-sm btn-ghost btn-icon h-9 w-9 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-slate-600 hover:bg-red-50 hover:text-red-700 focus-visible:text-red-700"
                          title="حذف پیش‌نویس"
                          aria-label={`حذف پیش‌نویس ${item.title} (${item.reference})`}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </span>
                    )}
                  </div>
                </motion.li>
              );
            })}
          </ul>
          {expanded && (
            <Pager
              page={paged.page}
              pageCount={paged.pageCount}
              start={paged.start}
              shown={paged.items.length}
              total={paged.total}
              onPage={paged.setPage}
              className="px-4 py-2 border-t border-slate-100"
            />
          )}
          {allRows.length > VISIBLE_ROWS && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-controls={listId}
              className="w-full min-h-10 pointer-coarse:min-h-11 py-2 text-xs font-semibold text-brand-800 hover:bg-slate-50 border-t border-slate-100 transition-colors duration-150 cursor-pointer"
            >
              {expanded ? 'نمایش کمتر' : `نمایش همه (${toPersianDigits(allRows.length)} ردیف)`}
            </button>
          )}
        </motion.div>
      )}
      </AnimatePresence>
    </section>
  );
}
