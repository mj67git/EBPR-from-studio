/**
 * Editing the tables written inside the manufacturing steps (step charts with a Word grid): build
 * one from labels, edit its cells, add or remove rows and columns, and turn a misread step into a
 * section title. Columns are Word grid columns, 0 = leftmost; cells keep their spans.
 */
import type { CellAlign, ManufacturingStep, StepChart, StepChartGrid, StepChartGridCell } from '../types/bpr';

const clone = (grid: StepChartGrid): StepChartGrid => ({ ...grid, widths: [...grid.widths], rows: grid.rows.map((r) => r.map((c) => ({ ...c }))) });
const normalize = (widths: number[]) => {
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  return widths.map((w) => Math.round((w / total) * 10000) / 100);
};
const columnCount = (grid: StepChartGrid) => grid.widths.length;

/**
 * A table across the step table: an optional title row, a header row (the first row label over
 * the column titles) and one row per further label, its cells filled with `fill` («Lit:»).
 * Column titles are given right to left, as printed; the labels sit in the rightmost column.
 */
export function buildStepTable(input: { title: string; rowLabels: string[]; columns: string[]; fill?: string }): StepChart {
  const columns = input.columns.map((c) => c.trim()).filter(Boolean);
  const labels = input.rowLabels.map((c) => c.trim());
  const n = Math.max(1, columns.length);
  const labelCol = n;
  const rows: StepChartGridCell[][] = [];
  const title = input.title.trim();
  if (title) rows.push([{ col: 0, span: n + 1, rowSpan: 1, text: title, head: true }]);
  // Rightmost first: the first column title sits next to the labels
  const header = columns.map((text, i) => ({ col: labelCol - 1 - i, span: 1, rowSpan: 1, text, head: true }));
  rows.push([...header, { col: labelCol, span: 1, rowSpan: 1, text: labels[0] ?? '', head: true }]);
  for (const label of labels.slice(1)) {
    rows.push([
      ...columns.map((_, i) => ({ col: labelCol - 1 - i, span: 1, rowSpan: 1, text: input.fill?.trim() ?? '' })),
      { col: labelCol, span: 1, rowSpan: 1, text: label, head: true },
    ]);
  }
  const widths = normalize([...Array.from({ length: n }, () => 86 / n), 14]);
  return {
    title: title || labels[0] || 'جدول',
    notesBefore: [],
    columns: columns.length ? columns : ['—'],
    rows: Math.max(1, labels.length - 1),
    notesAfter: [],
    grid: { widths, rows, fullWidth: true },
  };
}

export function setCellText(grid: StepChartGrid, row: number, col: number, text: string): StepChartGrid {
  const next = clone(grid);
  const cell = next.rows[row]?.find((c) => c.col === col);
  if (cell) cell.text = text;
  return next;
}

/** A block of grid positions, both ends included; columns are Word grid columns (0 = leftmost) */
export interface CellRange {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

type Owner = { row: number; cell: StepChartGridCell };

/** The cell covering each grid position, with the row it starts on; a position nothing covers is empty */
export function cellMap(grid: StepChartGrid): Array<Array<Owner | undefined>> {
  const map: Array<Array<Owner | undefined>> = grid.rows.map(() => Array.from({ length: columnCount(grid) }, () => undefined));
  grid.rows.forEach((cells, r) => {
    for (const cell of cells)
      for (let dr = 0; dr < cell.rowSpan; dr++)
        for (let dc = 0; dc < cell.span; dc++) if (map[r + dr] && cell.col + dc < columnCount(grid)) map[r + dr][cell.col + dc] = { row: r, cell };
  });
  return map;
}

/** The range of one cell */
export const rangeOf = (row: number, cell: StepChartGridCell): CellRange => ({
  top: row,
  bottom: row + cell.rowSpan - 1,
  left: cell.col,
  right: cell.col + cell.span - 1,
});

/** The range spanned by two corners, grown until no merged cell is cut by its edge */
export function spanRange(grid: StepChartGrid, a: CellRange, b: CellRange = a): CellRange {
  const map = cellMap(grid);
  const r = { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) };
  for (let grown = true; grown; ) {
    grown = false;
    for (let row = r.top; row <= r.bottom; row++)
      for (let col = r.left; col <= r.right; col++) {
        const o = map[row]?.[col];
        if (!o) continue;
        const c = rangeOf(o.row, o.cell);
        if (c.top < r.top || c.bottom > r.bottom || c.left < r.left || c.right > r.right) {
          r.top = Math.min(r.top, c.top);
          r.bottom = Math.max(r.bottom, c.bottom);
          r.left = Math.min(r.left, c.left);
          r.right = Math.max(r.right, c.right);
          grown = true;
        }
      }
  }
  return r;
}

/** The cells inside a range, in reading order: top to bottom, right to left */
function cellsIn(grid: StepChartGrid, range: CellRange): Owner[] {
  const map = cellMap(grid);
  const seen = new Set<StepChartGridCell>();
  const out: Owner[] = [];
  for (let row = range.top; row <= range.bottom; row++)
    for (let col = range.right; col >= range.left; col--) {
      const o = map[row]?.[col];
      if (o && !seen.has(o.cell)) {
        seen.add(o.cell);
        out.push(o);
      }
    }
  return out;
}

const sortRow = (cells: StepChartGridCell[]) => cells.sort((a, b) => a.col - b.col);

/** Cells starting above `row` that still cover it */
const coveringFromAbove = (grid: StepChartGrid, row: number) =>
  grid.rows.slice(0, row).flatMap((cells, r) => cells.filter((c) => r + c.rowSpan - 1 >= row));

/** Whether a range holds more than one cell, so they can be merged */
export const canMerge = (grid: StepChartGrid, range: CellRange) => cellsIn(grid, spanRange(grid, range)).length > 1;

/**
 * Merges the cells of a range into its first cell (top, right): it covers the whole range and
 * keeps the texts of all, in reading order
 */
export function mergeRange(grid: StepChartGrid, range: CellRange): StepChartGrid {
  const r = spanRange(grid, range);
  const next = clone(grid);
  const owners = cellsIn(next, r);
  if (owners.length < 2) return grid;
  const [first, ...rest] = owners;
  const text = owners.map((o) => o.cell.text.trim()).filter(Boolean).join(' ');
  const gone = new Set(rest.map((o) => o.cell));
  next.rows = next.rows.map((cells) => cells.filter((c) => !gone.has(c)));
  Object.assign(first.cell, { col: r.left, span: r.right - r.left + 1, rowSpan: r.bottom - r.top + 1, text });
  // The first cell may not start on the range's first column: its row is put back in order
  sortRow(next.rows[first.row]);
  return next;
}

/** Splits a merged cell back into single cells; its text stays in the first (top, right) */
export function splitCell(grid: StepChartGrid, row: number, col: number): StepChartGrid {
  const next = clone(grid);
  const cell = next.rows[row]?.find((c) => c.col === col);
  if (!cell || (cell.span === 1 && cell.rowSpan === 1)) return grid;
  const first = col + cell.span - 1;
  for (let dr = 0; dr < cell.rowSpan; dr++)
    for (let c = col; c <= first; c++)
      if (dr || c !== first) next.rows[row + dr]?.push({ col: c, span: 1, rowSpan: 1, text: '', ...(cell.head ? { head: true } : {}), ...(cell.align ? { align: cell.align } : {}) });
  Object.assign(cell, { col: first, span: 1, rowSpan: 1 });
  next.rows.forEach(sortRow);
  return next;
}

/** Header (bold) on or off for the cells of a range: on unless all of them are already */
export function toggleHead(grid: StepChartGrid, range: CellRange): StepChartGrid {
  const next = clone(grid);
  const owners = cellsIn(next, range);
  const bold = !owners.every((o) => o.cell.head);
  for (const { cell } of owners) {
    if (bold) cell.head = true;
    else delete cell.head;
  }
  return next;
}

export const isHead = (grid: StepChartGrid, range: CellRange) => {
  const owners = cellsIn(grid, range);
  return owners.length > 0 && owners.every((o) => o.cell.head);
};

/** Alignment of the text of a range's cells; a cell without its own keeps the printed default */
export function setAlign(grid: StepChartGrid, range: CellRange, align: CellAlign): StepChartGrid {
  const next = clone(grid);
  for (const { cell } of cellsIn(next, range)) cell.align = align;
  return next;
}

export const alignOf = (grid: StepChartGrid, range: CellRange): CellAlign | undefined => {
  const aligns = new Set(cellsIn(grid, range).map((o) => o.cell.align));
  return aligns.size === 1 ? [...aligns][0] : undefined;
};

/**
 * A blank row above or below `row`, laid out like it: a merged cell running across the new
 * row's place grows by one row
 */
export function insertRow(grid: StepChartGrid, row: number, where: 'above' | 'below'): StepChartGrid {
  const next = clone(grid);
  const map = cellMap(next);
  const fresh: StepChartGridCell[] = [];
  const seen = new Set<StepChartGridCell>();
  for (const o of map[row] ?? []) {
    if (!o || seen.has(o.cell)) continue;
    seen.add(o.cell);
    const grows = where === 'below' ? o.row + o.cell.rowSpan - 1 > row : o.row < row;
    if (grows) o.cell.rowSpan += 1;
    else fresh.push({ col: o.cell.col, span: o.cell.span, rowSpan: 1, text: '' });
  }
  next.rows.splice(where === 'below' ? row + 1 : row, 0, sortRow(fresh));
  return next;
}

/** Removes a row; merged cells over it shrink, and a cell merged downwards from it moves to the next row */
export function removeRow(grid: StepChartGrid, row: number): StepChartGrid {
  if (grid.rows.length <= 1) return grid;
  const next = clone(grid);
  for (const c of coveringFromAbove(next, row)) c.rowSpan -= 1;
  const moving = (next.rows[row] ?? []).filter((c) => c.rowSpan > 1).map((c) => ({ ...c, rowSpan: c.rowSpan - 1 }));
  next.rows.splice(row, 1);
  if (moving.length && next.rows[row]) next.rows[row] = sortRow([...next.rows[row], ...moving]);
  return next;
}

/** Removes the rows of a range, the last first; at least one row stays */
export function removeRows(grid: StepChartGrid, range: CellRange): StepChartGrid {
  let next = grid;
  for (let r = range.bottom; r >= range.top && next.rows.length > 1; r--) next = removeRow(next, r);
  return next;
}

/**
 * A blank grid column at `at` (0 = leftmost), as wide as column `like`: a merged cell running
 * across it, or a title across the whole table, grows by one column
 */
export function insertColumn(grid: StepChartGrid, at: number, like: number): StepChartGrid {
  const next = clone(grid);
  const cols = columnCount(next);
  for (const cells of next.rows)
    for (const c of cells) {
      if (c.col === 0 && c.span === cols) c.span += 1;
      else if (c.col >= at) c.col += 1;
      else if (c.col + c.span > at) c.span += 1;
    }
  const width = next.widths[Math.min(Math.max(like, 0), cols - 1)];
  next.widths = normalize([...next.widths.slice(0, at), width, ...next.widths.slice(at)]);
  const map = cellMap(next);
  next.rows.forEach((cells, r) => {
    if (!map[r][at]) {
      cells.push({ col: at, span: 1, rowSpan: 1, text: '' });
      sortRow(cells);
    }
  });
  return next;
}

/** Removes a grid column; a merged cell over it narrows, a single cell in it goes */
export function removeColumn(grid: StepChartGrid, at: number): StepChartGrid {
  if (columnCount(grid) <= 1) return grid;
  const next = clone(grid);
  next.rows = next.rows.map((cells) =>
    cells.flatMap((c) => {
      if (c.col === at && c.span === 1) return [];
      if (c.col <= at && c.col + c.span - 1 >= at) return [{ ...c, span: c.span - 1 }];
      return [c.col > at ? { ...c, col: c.col - 1 } : c];
    })
  );
  next.widths = normalize(next.widths.filter((_, i) => i !== at));
  return next;
}

/** Removes the columns of a range, the rightmost first; at least one column stays */
export function removeColumns(grid: StepChartGrid, range: CellRange): StepChartGrid {
  let next = grid;
  for (let c = range.right; c >= range.left && columnCount(next) > 1; c--) next = removeColumn(next, c);
  return next;
}

/**
 * Moves the border between grid columns `left` and `left + 1`: the left one gets `width`
 * percent, the right one the rest of their two widths, neither under 3%
 */
export function moveColumnBorder(grid: StepChartGrid, left: number, width: number): StepChartGrid {
  if (left < 0 || left + 1 >= columnCount(grid)) return grid;
  const next = clone(grid);
  const pair = next.widths[left] + next.widths[left + 1];
  const w = Math.round(Math.min(Math.max(width, 3), pair - 3) * 10) / 10;
  next.widths[left] = w;
  next.widths[left + 1] = Math.round((pair - w) * 10) / 10;
  return next;
}

// --- Equipment of the steps ----------------------------------------------------------------
// Consecutive steps with the same `equipmentGroupKey` share one equipment cell in print (one
// reactor for several operations). A table step has its own key and never joins.

const joins = (step: ManufacturingStep | undefined) => !!step && !step.chart;

/** The steps of the equipment cell that step `index` is in, as indexes */
function equipmentRun(steps: ManufacturingStep[], index: number): number[] {
  const key = steps[index]?.equipmentGroupKey;
  if (!key) return [index];
  let first = index;
  while (first > 0 && steps[first - 1].equipmentGroupKey === key) first--;
  let last = index;
  while (last + 1 < steps.length && steps[last + 1].equipmentGroupKey === key) last++;
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Whether step `index` is printed in the equipment cell of the step above */
export const sharesEquipmentAbove = (steps: ManufacturingStep[], index: number) =>
  index > 0 && joins(steps[index]) && !!steps[index].equipmentGroupKey && steps[index - 1].equipmentGroupKey === steps[index].equipmentGroupKey;

/** Whether step `index` can join the equipment cell of the step above */
export const canShareEquipmentAbove = (steps: ManufacturingStep[], index: number) =>
  index > 0 && joins(steps[index]) && joins(steps[index - 1]) && !sharesEquipmentAbove(steps, index);

/** The first step of the equipment cell step `index` is in (its number is shown on the steps below) */
export const equipmentHead = (steps: ManufacturingStep[], index: number) => equipmentRun(steps, index)[0];

/**
 * Step `index`, and the steps already sharing its equipment cell below it, join the equipment
 * cell of the step above; they take its equipment name, so they keep it if they are split off
 */
export function shareEquipmentAbove(steps: ManufacturingStep[], index: number): ManufacturingStep[] {
  if (!canShareEquipmentAbove(steps, index)) return steps;
  const above = steps[index - 1];
  const key = above.equipmentGroupKey ?? `eq-${above.id}`;
  const own = steps[index].equipmentGroupKey ? equipmentRun(steps, index) : [index];
  const moving = new Set(own.filter((i) => i >= index));
  return steps.map((s, i) =>
    i === index - 1 && !s.equipmentGroupKey
      ? { ...s, equipmentGroupKey: key }
      : moving.has(i)
        ? { ...s, equipmentGroupKey: key, equipmentName: above.equipmentName }
        : s
  );
}

/** Cuts the equipment cell above step `index`: it and the steps below it in the cell get one of their own */
export function splitEquipmentAbove(steps: ManufacturingStep[], index: number): ManufacturingStep[] {
  if (!sharesEquipmentAbove(steps, index)) return steps;
  const below = new Set(equipmentRun(steps, index).filter((i) => i >= index));
  const key = below.size > 1 ? `eq-${steps[index].id}` : undefined;
  const above = equipmentRun(steps, index).filter((i) => i < index);
  return steps.map((s, i) => {
    if (below.has(i)) {
      const { equipmentGroupKey: _old, ...rest } = s;
      return key ? { ...rest, equipmentGroupKey: key } : rest;
    }
    // A step left alone above keeps no key
    if (above.length === 1 && i === above[0]) {
      const { equipmentGroupKey: _old, ...rest } = s;
      return rest;
    }
    return s;
  });
}

/** The equipment name of step `index`, written for every step of its equipment cell */
export function setEquipmentName(steps: ManufacturingStep[], index: number, name: string): ManufacturingStep[] {
  const run = new Set(equipmentRun(steps, index));
  return steps.map((s, i) => (run.has(i) ? { ...s, equipmentName: name } : s));
}

/** A step misread as an operation that is really a section title: the next step starts the section */
export function stepToSectionTitle(steps: ManufacturingStep[], index: number): ManufacturingStep[] {
  const step = steps[index];
  const following = steps[index + 1];
  if (!step || !following) return steps;
  const text = (step.operationDescription || step.equipmentName).trim();
  const m = /^(.*?)\s*\(([^)]*)\)?\s*$/.exec(text);
  const titled: ManufacturingStep = {
    ...following,
    sectionTitleFa: (m?.[1] || text).trim(),
    ...(m?.[2] ? { sectionTitleEn: `(${m[2].trim()})` } : {}),
  };
  return [...steps.slice(0, index), titled, ...steps.slice(index + 2)];
}

/** A table step inserted after `index` */
export function insertTableStep(steps: ManufacturingStep[], index: number, chart: StepChart, id: string): ManufacturingStep[] {
  const step: ManufacturingStep = {
    id,
    equipmentName: '',
    equipmentGroupKey: `table-${id}`,
    operationDescription: chart.title,
    measurements: [{ id: `${id}-m`, resultPrompt: '-', finalAdjustment: '-' }],
    chart,
  };
  return [...steps.slice(0, index + 1), step, ...steps.slice(index + 1)];
}
