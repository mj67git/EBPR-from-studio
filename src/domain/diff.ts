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

/**
 * Fast deep equality that ignores object key insertion order (the database does not keep it)
 * and short-circuits immediately on identical references — zero JSON stringification or sorting.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  const keysA = Object.keys(oa);
  let definedA = 0;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (oa[k] !== undefined) {
      definedA += 1;
      if (!deepEqual(oa[k], ob[k])) return false;
    }
  }
  let definedB = 0;
  const keysB = Object.keys(ob);
  for (let i = 0; i < keysB.length; i++) {
    if (ob[keysB[i]] !== undefined) definedB += 1;
  }
  return definedA === definedB;
}

const same = deepEqual;

/**
 * Field-level differences between two documents. Arrays of objects with `id` are matched by
 * id, so editing one BOM row records just that row's changed fields with old and new values.
 */
export function diffDocuments(before: unknown, after: unknown, path = '', limit = 300): FieldChange[] {
  const changes: FieldChange[] = [];
  const walk = (a: unknown, b: unknown, p: string) => {
    if (changes.length >= limit || a === b || same(a, b)) return;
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
