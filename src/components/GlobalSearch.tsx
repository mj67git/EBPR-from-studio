import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, CornerDownLeft, FileText, MessageSquareWarning, Package, Search } from 'lucide-react';
import { searchEverything, SearchHit, SearchKind, SearchSources } from '../domain/globalSearch';
import { toPersianDigits } from '../utils/pagination';
import { SearchField } from './ui/SearchField';
import { EmptyState } from './ui/EmptyState';
import { Dialog } from './ui/Dialog';

const KIND_ICONS: Record<SearchKind, React.ComponentType<{ className?: string }>> = {
  BATCH: FileText,
  PRODUCT: Package,
  COMPLAINT: MessageSquareWarning,
  CHANGE_REQUEST: ClipboardList,
};

/** Whether a key press is typed into a field, so a shortcut must leave it alone */
const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * Search across the app, opened from the header or with Ctrl+K (or «/»): type a batch number,
 * product name or code, complaint or change request number, and open the record.
 */
export function GlobalSearch({
  open,
  onOpenChange,
  sources,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: SearchSources;
  onSelect: (hit: SearchHit) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!open && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === '/' && !open && !typingIn(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onOpenChange(true);

      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  // Opens empty each time
  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const groups = useMemo(() => searchEverything(query, sources), [query, sources]);
  const hits = useMemo(() => groups.flatMap((g) => g.hits), [groups]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const choose = (hit: SearchHit | undefined) => {
    if (!hit) return;
    onOpenChange(false);
    onSelect(hit);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (hits.length ? (i + 1) % hits.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (hits.length ? (i - 1 + hits.length) % hits.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(hits[active]);
    }
  };

  let index = -1;
  return (
    <Dialog
      title="جستجو در سامانه"
      icon={Search}
      onClose={() => onOpenChange(false)}
      width="max-w-xl"
      bodyClassName="flex min-h-0 flex-col"
      closeOnBackdrop
    >
      <div className="shrink-0 p-3 border-b border-slate-100">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="شماره بچ، نام یا کد محصول، شمارهٔ شکایت یا درخواست تغییر…"
          label="جستجو در سامانه"
          className="flex-1"
          autoFocus
          onKeyDown={onKeyDown}
          inputProps={{
            role: 'combobox',
            'aria-expanded': hits.length > 0,
            'aria-controls': 'global-search-results',
            'aria-activedescendant': hits.length ? `global-search-hit-${active}` : undefined,
            autoComplete: 'off',
          }}
        />
      </div>

      <div ref={listRef} id="global-search-results" role="listbox" aria-label="نتایج جستجو" className="min-h-0 overflow-y-auto">
        {!query.trim() && (
          <div className="px-4 py-6 text-sm text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-800">شماره یا نام را بنویسید؛ با Enter باز می‌شود.</p>
            <p>بچ‌رکوردها، محصولات (کد و نام MBR)، شکایات مشتری (شماره، شاکی، شمارهٔ نامه) و درخواست‌های تغییر.</p>
            <p>ارقام فارسی و انگلیسی یکسان جستجو می‌شوند.</p>
          </div>
        )}
        {query.trim() && hits.length === 0 && (
          <EmptyState title="موردی پیدا نشد" hint="شماره را کامل‌تر یا به شکل دیگری بنویسید." icon={Search} compact />
        )}
        {groups.map((g) => {
          const Icon = KIND_ICONS[g.kind];
          return (
            <div key={g.kind} role="group" aria-label={g.titleFa} className="py-1.5 border-b border-slate-100 last:border-b-0">
              <div className="flex items-center justify-between px-4 py-1 text-xs font-bold text-slate-600">
                <span>{g.titleFa}</span>
                {g.total > g.hits.length && (
                  <span className="font-normal">
                    {toPersianDigits(g.hits.length)} از {toPersianDigits(g.total)}؛ دقیق‌تر بنویسید
                  </span>
                )}
              </div>
              {g.hits.map((hit) => {
                index += 1;
                const i = index;
                const selected = i === active;
                return (
                  <div
                    key={`${hit.kind}-${hit.id}`}
                    id={`global-search-hit-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={selected}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(hit)}
                    className={`flex items-center gap-3 mx-1.5 px-2.5 py-2 rounded-lg cursor-pointer ${selected ? 'bg-brand-50' : ''}`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-brand-800' : 'text-slate-600'}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm font-bold text-slate-900 truncate ${hit.ltr ? 'font-mono-num' : ''}`} dir={hit.ltr ? 'ltr' : undefined} style={hit.ltr ? { textAlign: 'right' } : undefined}>
                        {hit.title}
                      </div>
                      <div className="text-xs text-slate-600 truncate">{hit.subtitle}</div>
                    </div>
                    {selected && <CornerDownLeft className="w-3.5 h-3.5 text-brand-700 shrink-0" aria-hidden="true" />}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="hidden sm:flex items-center gap-3 px-4 py-2 border-t border-slate-100 text-xs text-slate-600">
        <span>
          <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> انتخاب
        </span>
        <span>
          <kbd className="kbd">Enter</kbd> باز کردن
        </span>
        <span>
          <kbd className="kbd">Esc</kbd> بستن
        </span>
        <span className="ms-auto" dir="ltr">
          <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">K</kbd>
        </span>
      </div>
    </Dialog>
  );
}
