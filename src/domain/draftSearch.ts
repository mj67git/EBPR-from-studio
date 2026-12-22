/**
 * Find and replace across a draft: every text the editor writes (step descriptions, equipment,
 * measurement texts, section titles, table cells and notes, materials, packaging materials). A
 * parameter reference such as {v(R11)} is never matched, so a replacement cannot break it.
 */
import type { BprProduct } from '../types/bpr';
import type { EditorTab } from './importDraft';

export interface DraftMatch {
  /** Stable for one search: the field and the place of the match in it */
  id: string;
  tab: EditorTab;
  rowId: string;
  /** Where it is, in words («مراحل تولید · ۲») */
  where: string;
  /** The field's text, and the match in it */
  text: string;
  start: number;
  end: number;
}

/** One text of the draft, read and written by path */
interface Slot {
  key: string;
  tab: EditorTab;
  rowId: string;
  where: string;
  get: (p: BprProduct) => string;
  set: (p: BprProduct, v: string) => BprProduct;
}

const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

function slots(p: BprProduct): Slot[] {
  const out: Slot[] = [];
  p.manufacturingSteps.forEach((s, i) => {
    const where = `مراحل تولید · ${fa(i + 1)}`;
    const step = (key: string, get: (x: typeof s) => string | undefined, put: (x: typeof s, v: string) => typeof s) =>
      out.push({
        key: `step:${s.id}:${key}`,
        tab: 'STEPS',
        rowId: s.id,
        where,
        get: (q) => get(q.manufacturingSteps.find((x) => x.id === s.id) ?? s) ?? '',
        set: (q, v) => ({ ...q, manufacturingSteps: q.manufacturingSteps.map((x) => (x.id === s.id ? put(x, v) : x)) }),
      });
    step('equipment', (x) => x.equipmentName, (x, v) => ({ ...x, equipmentName: v }));
    step('description', (x) => x.operationDescription, (x, v) => ({ ...x, operationDescription: v }));
    if (s.sectionTitleFa !== undefined) step('titleFa', (x) => x.sectionTitleFa, (x, v) => ({ ...x, sectionTitleFa: v }));
    if (s.sectionTitleEn !== undefined) step('titleEn', (x) => x.sectionTitleEn, (x, v) => ({ ...x, sectionTitleEn: v }));
    s.measurements.forEach((m) => {
      const meas = (k: 'resultPrompt' | 'finalAdjustment') =>
        step(
          `${m.id}:${k}`,
          (x) => x.measurements.find((y) => y.id === m.id)?.[k],
          (x, v) => ({ ...x, measurements: x.measurements.map((y) => (y.id === m.id ? { ...y, [k]: v } : y)) })
        );
      // A parameter writes its own texts; only free texts are searched
      if (!m.parameter) {
        meas('resultPrompt');
        meas('finalAdjustment');
      }
    });
    const grid = s.chart?.grid;
    if (s.chart) {
      const notes = (k: 'notesBefore' | 'notesAfter') =>
        s.chart![k].forEach((_, n) =>
          step(
            `${k}:${n}`,
            (x) => x.chart?.[k][n],
            (x, v) => ({ ...x, chart: { ...x.chart!, [k]: x.chart![k].map((l, j) => (j === n ? v : l)) } })
          )
        );
      notes('notesBefore');
      notes('notesAfter');
    }
    grid?.rows.forEach((cells, r) =>
      cells.forEach((c) =>
        step(
          `cell:${r}:${c.col}`,
          (x) => x.chart?.grid?.rows[r]?.find((y) => y.col === c.col)?.text,
          (x, v) => ({
            ...x,
            chart: {
              ...x.chart!,
              grid: { ...x.chart!.grid!, rows: x.chart!.grid!.rows.map((row, j) => (j === r ? row.map((y) => (y.col === c.col ? { ...y, text: v } : y)) : row)) },
            },
          })
        )
      )
    );
  });
  const list = <K extends 'bomItems' | 'packagingMaterials'>(name: K, tab: EditorTab, title: string, fields: string[]) =>
    (p[name] as unknown as Array<{ id: string } & Record<string, unknown>>).forEach((row, i) =>
      fields.forEach((f) =>
        out.push({
          key: `${name}:${row.id}:${f}`,
          tab,
          rowId: row.id,
          where: `${title} · ${fa(i + 1)}`,
          get: (q) => String((q[name] as unknown as Array<{ id: string } & Record<string, unknown>>).find((x) => x.id === row.id)?.[f] ?? ''),
          set: (q, v) => ({ ...q, [name]: (q[name] as unknown as Array<{ id: string } & Record<string, unknown>>).map((x) => (x.id === row.id ? { ...x, [f]: v } : x)) }),
        })
      )
    );
  list('bomItems', 'BOM', 'مواد اولیه', ['materialCode', 'materialName', 'unit']);
  list('packagingMaterials', 'MATERIALS', 'مواد بسته‌بندی', ['materialName', 'unit']);
  return out;
}

/** Ranges of a text no search may touch: parameter references (braces not opened by a mark) */
function protectedRanges(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const m of text.matchAll(/(?<![_^]|ltr|rtl)\{[^{}]+\}/g)) out.push([m.index!, m.index! + m[0].length]);
  return out;
}

/** Arabic yeh / kaf typed for Persian ones, and Latin case, do not hide a match */
const fold = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').toLowerCase();

function occurrences(text: string, query: string): Array<[number, number]> {
  const q = fold(query);
  if (!q) return [];
  const hay = fold(text);
  const guard = protectedRanges(text);
  const out: Array<[number, number]> = [];
  for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) {
    const end = i + q.length;
    if (!guard.some(([a, b]) => i < b && end > a)) out.push([i, end]);
  }
  return out;
}

export function findInDraft(p: BprProduct, query: string): DraftMatch[] {
  if (!query.trim()) return [];
  return slots(p).flatMap((s) => {
    const text = s.get(p);
    return occurrences(text, query).map(([start, end]) => ({ id: `${s.key}@${start}`, tab: s.tab, rowId: s.rowId, where: s.where, text, start, end }));
  });
}

/** The draft with the query replaced: every match, or the one with `only` as its id */
export function replaceInDraft(p: BprProduct, query: string, replacement: string, only?: string): { product: BprProduct; count: number } {
  let next = p;
  let count = 0;
  for (const s of slots(p)) {
    const text = s.get(p);
    const hits = occurrences(text, query).filter(([start]) => !only || only === `${s.key}@${start}`);
    if (!hits.length) continue;
    let out = '';
    let last = 0;
    for (const [a, b] of hits) {
      out += text.slice(last, a) + replacement;
      last = b;
    }
    next = s.set(next, out + text.slice(last));
    count += hits.length;
  }
  return { product: next, count };
}
