import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Blend, Layers, Package, RotateCcw } from 'lucide-react';
import { LayoutGroup } from 'framer-motion';
import { BranchChevron, BranchDisclosure, TreeSelection } from './ui/branching-tree-nav';
import { buildBatchTree, pathTo, searchTree, visibleRows, type BatchTreeNode } from '../domain/batchTree';
import { awaitsPrint, type FirstPrints } from '../domain/issuance';
import { isQaReviewPending } from '../domain/qaReview';
import { isReprocessPending } from '../domain/reprocess';
import { BprProduct } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';

/** Top rows shown before «نمایش همه» */
const RECENT_ROOTS = 6;
const EMPTY_PACKAGING: BprProduct[] = [];
/** Top rows added by each «بیشتر» */
const MORE_ROOTS = 20;

type StateTone = 'warning' | 'danger' | 'success' | 'neutral' | 'info';

/** Where a batch is in its lifecycle: a short label shown on its row, and the full description (`prints`: first print of each batch, null while not known) */
export function batchState(b: BprProduct, prints: FirstPrints | null): { label: string; short: string; tone: StateTone } {
  if (isReprocessPending(b)) return { label: 'در انتظار تأیید مدیر QA', short: 'منتظر تأیید', tone: 'warning' };
  if (isQaReviewPending(b)) return { label: 'منتظر بررسی انحراف / راندمان توسط QA', short: 'منتظر QA', tone: 'warning' };
  if (b.qaReview?.status === 'REJECTED') return { label: 'بچ رد شده توسط QA', short: 'رد شده', tone: 'danger' };
  if (b.destruction) return { label: `امحاشده (${b.destruction.dateFa})`, short: 'امحاشده', tone: 'neutral' };
  if (b.status === 'ARCHIVED') return { label: 'بایگانی‌شده', short: 'بایگانی', tone: 'neutral' };
  if (b.status === 'COMPLETED_RETURNED' || b.returnDateFa) return { label: 'تکمیل و برگشت‌داده‌شده', short: 'برگشت', tone: 'success' };
  if (awaitsPrint(b, prints)) return { label: 'صادرشده — نسخهٔ کنترل‌شده چاپ نشده', short: 'منتظر چاپ', tone: 'warning' };
  return { label: 'جاری در تولید', short: 'در تولید', tone: 'info' };
}

const STATE_TEXT: Record<StateTone, string> = {
  warning: 'text-amber-800',
  danger: 'text-red-700',
  success: 'text-emerald-700',
  neutral: 'text-slate-600',
  info: 'text-brand-700',
};

const readOpen = (key: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/**
 * Batches of a product as a navigation tree: main batches (a pellet lot group with its lots), each
 * with its reprocess and blended batches, and under a lot the packaging batches that blended it.
 * Branches open with a disclosure button; the arrow keys move through it (WAI-ARIA tree pattern, RTL).
 */
export function BatchTree({
  productId,
  batches,
  packaging = EMPTY_PACKAGING,
  selectedId,
  search,
  prints,
  onSelect,
}: {
  productId: string;
  batches: BprProduct[];
  /** Pellet packaging batches of this product, placed under the lots they blended */
  packaging?: BprProduct[];
  selectedId?: string;
  /** Sidebar search: every batch that matches is shown and highlighted */
  search: string;
  /** First print of each batch, to tell an issued batch from one in production; null while not known */
  prints: FirstPrints | null;
  onSelect: (batchId: string) => void;
}) {
  const roots = useMemo(() => buildBatchTree(batches, packaging), [batches, packaging]);
  const layoutId = useId();
  const storageKey = `bpr.batchTree.${productId}`;
  const parents = useMemo(() => {
    const index = new Map<string, string | null>();
    function visit(nodes: BatchTreeNode[], parent: string | null) {
      for (const node of nodes) {
        index.set(node.key, parent);
        visit(node.children, node.key);
      }
    }
    visit(roots, null);
    return index;
  }, [roots]);
  // One deepest open branch determines the entire expanded path. Older saves
  // may list siblings, so restore the most recently opened surviving branch.
  const [openKey, setOpenKey] = useState<string | null>(() =>
    readOpen(storageKey).reverse().find(key => parents.has(key)) ?? null);
  const [searchOverride, setSearchOverride] = useState<{ term: string; key: string | null } | null>(null);
  const [rootLimit, setRootLimit] = useState(RECENT_ROOTS);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(openKey ? [openKey] : []));
    } catch {
      /* per-viewer convenience only */
    }
  }, [openKey, storageKey]);

  const selectedPath = useMemo(() => (selectedId ? pathTo(roots, selectedId) : []), [roots, selectedId]);
  const selectedKey = selectedPath.at(-1)?.key;
  const selectedParent = selectedPath.at(-2)?.key ?? null;
  useEffect(() => {
    if (selectedKey) {
      setOpenKey(current => current === selectedKey ? current : selectedParent);
      setSearchOverride(null);
    }
  }, [selectedKey, selectedParent]);

  const found = useMemo(() => searchTree(roots, search), [roots, search]);
  useEffect(() => setSearchOverride(null), [search]);
  const searching = found.matches.size > 0;
  const contains = (n: BatchTreeNode): boolean => found.matches.has(n.key) || n.children.some(contains);
  const selectedRoot = selectedPath[0];
  const shownRoots = roots.filter((r, i) => (searching ? contains(r) : i < rootLimit || r === selectedRoot));
  const hidden = searching ? 0 : roots.length - shownRoots.length;
  const firstMatch = found.matches.values().next().value;
  const searchMatch = selectedKey && found.matches.has(selectedKey) ? selectedKey : firstMatch;
  const expandedKey = searching
    ? searchOverride?.term === search ? searchOverride.key : parents.get(searchMatch!) ?? null
    : openKey;
  const effectiveOpen = new Set<string>();
  for (let key = expandedKey; key != null && parents.has(key); key = parents.get(key) ?? null) {
    effectiveOpen.add(key);
  }
  const rows = visibleRows(shownRoots, effectiveOpen);

  const toggle = (key: string, to = !effectiveOpen.has(key)) => {
    const next = to ? key : parents.get(key) ?? null;
    if (searching) setSearchOverride({ term: search, key: next });
    else setOpenKey(next);
  };
  const activate = (n: BatchTreeNode) => (n.batch ? onSelect(n.batch.id) : toggle(n.key));
  const focusRow = (key: string) => {
    setFocusKey(key);
    rowRefs.current.get(key)?.focus();
  };

  const tabStop = rows.find((r) => r.node.key === focusKey)?.node.key ?? rows.find((r) => r.node.batch?.id === selectedId)?.node.key ?? rows[0]?.node.key;

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const { node, depth } = rows[index];
    const isOpen = effectiveOpen.has(node.key);
    const parent = rows.slice(0, index).reverse().find((r) => r.depth === depth - 1);
    // Right-to-left: ← goes into a branch, → back out of it
    const handlers: Record<string, () => void> = {
      ArrowDown: () => rows[index + 1] && focusRow(rows[index + 1].node.key),
      ArrowUp: () => rows[index - 1] && focusRow(rows[index - 1].node.key),
      Home: () => focusRow(rows[0].node.key),
      End: () => focusRow(rows[rows.length - 1].node.key),
      ArrowLeft: () => {
        if (!node.children.length) return;
        if (!isOpen) toggle(node.key, true);
        else focusRow(node.children[0].key);
      },
      ArrowRight: () => {
        if (node.children.length && isOpen) toggle(node.key, false);
        else if (parent) focusRow(parent.node.key);
      },
      Enter: () => activate(node),
      ' ': () => activate(node),
    };
    const handler = handlers[e.key];
    if (handler) {
      e.preventDefault();
      handler();
    }
  };

  const icon = (n: BatchTreeNode) => {
    if (n.kind === 'GROUP') return <Layers className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />;
    if (n.kind === 'PACKAGING') return <Package className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />;
    if (n.batch?.isReprocessBatch) return <RotateCcw className="w-3 h-3 text-amber-700 shrink-0" aria-hidden="true" />;
    if (n.batch?.isBlendBatch) return <Blend className="w-3 h-3 text-brand-700 shrink-0" aria-hidden="true" />;
    return null;
  };

  const describe = (n: BatchTreeNode) => {
    if (n.kind === 'GROUP') return `گروه لات ${n.label} — ${toPersianDigits(n.children.length)} لات`;
    const b = n.batch!;
    const kind =
      n.kind === 'PACKAGING'
        ? 'بچ بسته‌بندی'
        : b.lotIndex
          ? `لات ${toPersianDigits(b.lotIndex)}`
          : b.isBlendBatch
            ? 'بچ مخلوطی'
            : b.isReprocessBatch
              ? b.parentOutsideSystem
                ? `ری‌پروسس بچ ${b.parentBatchNo} (صادرشده پیش از نرم‌افزار)`
                : 'بچ ری‌پروسس'
              : `MBR v${b.mbrVersion}`;
    return `${kind} — ${batchState(b, prints).label}`;
  };

  const rowIndices = new Map(rows.map(({ node }, index) => [node.key, index]));
  function renderNode(node: BatchTreeNode, depth: number, last: boolean): React.ReactNode {
    const index = rowIndices.get(node.key)!;
    const isOpen = effectiveOpen.has(node.key);
    const selected = !!node.batch && node.batch.id === selectedId;
    const match = found.matches.has(node.key);
    const state = node.batch ? batchState(node.batch, prints) : null;
    return (
      <div key={node.key} role="none" className="relative">
        {depth > 0 && (
          <span aria-hidden="true" style={{ insetInlineStart: depth * 14 - 7 }}
            className={`pointer-events-none absolute top-0 w-2 border-s border-slate-300 ${last ? 'h-4 lg:h-3.5 rounded-es border-b' : 'bottom-0'}`} />
        )}
        <div
          ref={(el) => {
            if (el) rowRefs.current.set(node.key, el);
            else rowRefs.current.delete(node.key);
          }}
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={node.children.length ? isOpen : undefined}
          aria-selected={selected}
          tabIndex={node.key === tabStop ? 0 : -1}
          onKeyDown={(e) => onKeyDown(e, index)}
          onFocus={() => setFocusKey(node.key)}
          onClick={() => activate(node)}
          title={describe(node)}
          style={{ paddingInlineStart: depth * 14 }}
          className={`relative isolate flex items-center gap-1.5 h-8 lg:h-7 rounded-lg cursor-pointer text-xs outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
            selected ? 'text-white' : match ? 'bg-amber-100 text-slate-900 ring-1 ring-inset ring-amber-300' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          {depth > 0 && !last && !selected && (
            <span aria-hidden="true" className="absolute top-0 h-4 lg:h-3.5 w-2 rounded-es border-s border-b border-slate-300" style={{ insetInlineStart: depth * 14 - 7 }} />
          )}
          {selected && <TreeSelection shared={node.key === selectedPath.at(-1)?.key} />}
          {node.children.length > 0 ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                focusRow(node.key);
                toggle(node.key);
              }}
              className={`touch-hit grid h-6 w-6 shrink-0 place-items-center rounded cursor-pointer [&>svg]:rounded [&>svg]:border [&>svg]:p-px ${
                selected ? '[&>svg]:border-white/60' : '[&>svg]:border-slate-400 [&>svg]:bg-white text-slate-600 hover:[&>svg]:border-brand-600'
              }`}
              aria-label={isOpen ? `بستن شاخهٔ ${node.label}` : `باز کردن شاخهٔ ${node.label}`}
            >
              <BranchChevron open={isOpen} />
            </button>
          ) : (
            <span className="w-6 shrink-0" />
          )}
          {icon(node)}
          <span className={`font-mono-num ${node.kind === 'GROUP' ? 'font-bold' : ''}`} dir="ltr">
            {node.label}
          </span>
          {node.kind === 'GROUP' && (
            <span className={`text-xs ${selected ? 'text-white/80' : 'text-slate-600'}`}>({toPersianDigits(node.children.length)} لات)</span>
          )}
          {node.kind === 'PACKAGING' && depth === 0 && <span className="text-xs text-slate-600">بسته‌بندی</span>}
          {node.children.length > 0 && !isOpen && node.children.some((c) => c.batch && isReprocessPending(c.batch)) && (
            <span className={`text-xs font-semibold ${selected ? 'text-white' : 'text-amber-800'}`} title="ری‌پروسس در انتظار تأیید">
              + ری‌پروسس
            </span>
          )}
          {state && (
            <span className={`ms-auto pe-2 text-xs font-medium whitespace-nowrap ${selected ? 'text-white/90' : STATE_TEXT[state.tone]}`}>
              {state.short}
            </span>
          )}
        </div>
        {node.children.length > 0 && (
          <BranchDisclosure open={isOpen}>
            <div role="group">
              {isOpen && node.children.map((child, i) => renderNode(child, depth + 1, i === node.children.length - 1))}
            </div>
          </BranchDisclosure>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-0.5">
      <LayoutGroup id={layoutId}>
        <div role="tree" aria-label="بچ‌های صادرشده" className="space-y-px">
          {shownRoots.map((node, i) => renderNode(node, 0, i === shownRoots.length - 1))}
        </div>
      </LayoutGroup>
      <div className="flex flex-wrap items-center gap-x-3">
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setRootLimit((n) => n + MORE_ROOTS)}
            className="touch-hit text-start text-xs text-brand-800 font-semibold cursor-pointer"
          >
            {toPersianDigits(Math.min(MORE_ROOTS, hidden))} مورد بیشتر (از {toPersianDigits(roots.length)})
          </button>
        )}
        {!searching && rootLimit > RECENT_ROOTS && roots.length > RECENT_ROOTS && (
          <button type="button" onClick={() => setRootLimit(RECENT_ROOTS)} className="touch-hit text-start text-xs text-slate-600 font-semibold cursor-pointer">
            نمایش کمتر
          </button>
        )}
      </div>
    </div>
  );
}
