/**
 * What a draft changes in the version in force: rows added, changed and removed in its lists,
 * matched by their ids (a new version keeps the ids of the rows it copied). A draft imported from
 * Word has new ids throughout and cannot be compared row by row.
 */
import type { BprProduct } from '../types/bpr';

export interface ListChanges<T> {
  added: Set<string>;
  /** Changed rows, with the row as it was */
  changed: Map<string, T>;
  removed: T[];
}

export interface DraftChanges {
  /** False when no row of the draft is found in the version in force (an import from Word) */
  comparable: boolean;
  steps: ListChanges<BprProduct['manufacturingSteps'][number]>;
  bom: ListChanges<BprProduct['bomItems'][number]>;
  packaging: ListChanges<BprProduct['packagingMaterials'][number]>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function compare<T extends { id: string }>(before: T[], after: T[]): ListChanges<T> {
  const old = new Map(before.map((r) => [r.id, r]));
  const now = new Set(after.map((r) => r.id));
  const added = new Set<string>();
  const changed = new Map<string, T>();
  for (const r of after) {
    const was = old.get(r.id);
    if (!was) added.add(r.id);
    else if (!same(was, r)) changed.set(r.id, was);
  }
  return { added, changed, removed: before.filter((r) => !now.has(r.id)) };
}

export function draftChanges(base: BprProduct, draft: BprProduct): DraftChanges {
  const ids = (p: BprProduct) => [...p.manufacturingSteps, ...p.bomItems, ...p.packagingMaterials].map((r) => r.id);
  const baseIds = new Set(ids(base));
  const draftIds = ids(draft);
  return {
    comparable: baseIds.size === 0 || draftIds.length === 0 || draftIds.some((id) => baseIds.has(id)),
    steps: compare(base.manufacturingSteps, draft.manufacturingSteps),
    bom: compare(base.bomItems, draft.bomItems),
    packaging: compare(base.packagingMaterials, draft.packagingMaterials),
  };
}

export const changeCount = (c: ListChanges<unknown>) => c.added.size + c.changed.size + c.removed.length;
