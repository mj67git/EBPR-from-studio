/** One recorded difference between two versions of a document (for the audit trail). */
export interface FieldChange {
  path: string;
  before?: unknown;
  after?: unknown;
  /** Set for added / removed array items and for reordered arrays */
  kind?: 'added' | 'removed' | 'reordered';
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const hasIds = (arr: unknown[]): arr is Array<{ id: string }> =>
  arr.every((item) => isPlainObject(item) && typeof item.id === 'string');

/** JSON with the keys of every object in order: the database does not keep the order they were written in */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    isPlainObject(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x
  );

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/**
 * Field-level differences between two documents. Arrays of objects with `id` are matched by
 * id, so editing one BOM row records just that row's changed fields with old and new values.
 */
export function diffDocuments(before: unknown, after: unknown, path = '', limit = 300): FieldChange[] {
  const changes: FieldChange[] = [];
  const walk = (a: unknown, b: unknown, p: string) => {
    if (changes.length >= limit || same(a, b)) return;
    if (isPlainObject(a) && isPlainObject(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        walk(a[key], b[key], p ? `${p}.${key}` : key);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b) && hasIds(a) && hasIds(b)) {
      const beforeById = new Map(a.map((item) => [item.id, item]));
      const afterById = new Map(b.map((item) => [item.id, item]));
      for (const item of a) {
        if (!afterById.has(item.id)) changes.push({ path: `${p}[${item.id}]`, kind: 'removed', before: item });
      }
      for (const item of b) {
        const prev = beforeById.get(item.id);
        if (!prev) changes.push({ path: `${p}[${item.id}]`, kind: 'added', after: item });
        else walk(prev, item, `${p}[${item.id}]`);
      }
      const commonBefore = a.filter((x) => afterById.has(x.id)).map((x) => x.id);
      const commonAfter = b.filter((x) => beforeById.has(x.id)).map((x) => x.id);
      if (!same(commonBefore, commonAfter)) changes.push({ path: p, kind: 'reordered' });
      return;
    }
    changes.push({ path: p, before: a, after: b });
  };
  walk(before, after, path);
  return changes;
}
