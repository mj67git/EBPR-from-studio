/**
 * Batches of a product as a navigation tree for the sidebar:
 * - main batches at the top, each with the reprocess batches numbered on it (all levels: X.1,
 *   X.2, …) and the blended batches issued from it;
 * - a pellet production batch is a lot group (OPP508134) with its lots below it, and under each
 *   lot the packaging batches that blended it.
 * Reprocess batches of a batch issued before the software, blends whose source is not in the list
 * and packaging batches whose lots are not in the list stay at the top.
 */
import type { BprProduct } from '../types/bpr';
import { matchesSearch, searchTerms } from '../utils/search';

export interface BatchTreeNode {
  /** Unique per position: a packaging batch blending two lots appears under both */
  key: string;
  /** A lot group has no batch of its own */
  batch?: BprProduct;
  label: string;
  kind: 'GROUP' | 'BATCH' | 'PACKAGING';
  children: BatchTreeNode[];
}

const reprocessSuffix = (batchNo: string) => Number(/\.(\d+)$/.exec(batchNo)?.[1] ?? 0);
const upper = (s: string) => s.trim().toUpperCase();

/** Reprocess batches by their number (.1, .2, …), then blends */
const derivedOrder = (a: BprProduct, b: BprProduct) =>
  Number(!!a.isBlendBatch) - Number(!!b.isBlendBatch) ||
  reprocessSuffix(a.batchNo) - reprocessSuffix(b.batchNo) ||
  a.batchNo.localeCompare(b.batchNo);

export function buildBatchTree(batches: BprProduct[], packaging: BprProduct[] = []): BatchTreeNode[] {
  const isDerived = (b: BprProduct) => !!b.isReprocessBatch || !!b.isBlendBatch;
  const mains = batches.filter((b) => !isDerived(b));
  // Reprocess and blended batches of each main batch
  const derivedOf = new Map<string, BprProduct[]>();
  const known = new Set(mains.map((b) => upper(b.batchNo)));
  const top: BprProduct[] = [];
  for (const b of batches.filter(isDerived)) {
    const parentNo = b.isReprocessBatch ? b.reprocessRootBatchNo ?? b.parentBatchNo : b.blendSourceBatchNos?.[0];
    if (parentNo && known.has(upper(parentNo))) derivedOf.set(upper(parentNo), [...(derivedOf.get(upper(parentNo)) ?? []), b]);
    else top.push(b);
  }
  // Packaging batches under the lots they blended
  const packagingOf = new Map<string, BprProduct[]>();
  for (const p of packaging) {
    const lots = (p.mixedLots ?? []).map((l) => upper(l.batchNo)).filter((no) => known.has(no));
    if (lots.length === 0) top.push(p);
    for (const no of new Set(lots)) packagingOf.set(no, [...(packagingOf.get(no) ?? []), p]);
  }

  const node = (b: BprProduct, parentKey: string, kind: BatchTreeNode['kind'] = 'BATCH'): BatchTreeNode => {
    const key = `${parentKey}/${b.id}`;
    const no = upper(b.batchNo);
    return {
      key,
      batch: b,
      label: b.batchNo,
      kind,
      children:
        kind === 'PACKAGING'
          ? []
          : [
              ...(derivedOf.get(no) ?? []).sort(derivedOrder).map((d) => node(d, key)),
              ...(packagingOf.get(no) ?? []).map((p) => node(p, key, 'PACKAGING')),
            ],
    };
  };

  const roots: BatchTreeNode[] = [];
  const groups = new Map<string, BatchTreeNode>();
  for (const b of mains) {
    if (!b.lotGroupNo) {
      roots.push(node(b, ''));
      continue;
    }
    // A lot group takes the place of its first listed lot
    let group = groups.get(b.lotGroupNo);
    if (!group) {
      group = { key: `group:${b.lotGroupNo}`, label: b.lotGroupNo, kind: 'GROUP', children: [] };
      groups.set(b.lotGroupNo, group);
      roots.push(group);
    }
    group.children.push(node(b, group.key));
  }
  for (const g of groups.values()) g.children.sort((a, b) => (a.batch?.lotIndex ?? 0) - (b.batch?.lotIndex ?? 0));
  for (const b of top) roots.push(node(b, '', b.mixedLots ? 'PACKAGING' : 'BATCH'));
  return roots;
}

/** Rows shown when only the given branches are open, in display order, with their depth */
export function visibleRows(nodes: BatchTreeNode[], expanded: Set<string>, depth = 0): Array<{ node: BatchTreeNode; depth: number }> {
  return nodes.flatMap((n) => [{ node: n, depth }, ...(expanded.has(n.key) ? visibleRows(n.children, expanded, depth + 1) : [])]);
}

/** The branch leading to the first place a batch appears: its ancestors and the batch itself */
export function pathTo(nodes: BatchTreeNode[], batchId: string): BatchTreeNode[] {
  for (const n of nodes) {
    if (n.batch?.id === batchId) return [n];
    const sub = pathTo(n.children, batchId);
    if (sub.length) return [n, ...sub];
  }
  return [];
}

/** Batches whose number contains the search term, and the branches to open to show them */
export function searchTree(nodes: BatchTreeNode[], term: string): { matches: Set<string>; open: Set<string> } {
  const matches = new Set<string>();
  const open = new Set<string>();
  const terms = searchTerms(term);
  if (terms.length === 0) return { matches, open };
  const walk = (list: BatchTreeNode[], ancestors: string[]) => {
    for (const n of list) {
      if (matchesSearch(terms, [n.label])) {
        matches.add(n.key);
        ancestors.forEach((a) => open.add(a));
      }
      walk(n.children, [...ancestors, n.key]);
    }
  };
  walk(nodes, []);
  return { matches, open };
}
