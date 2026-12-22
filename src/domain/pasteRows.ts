/**
 * Rows copied from Excel (tab between cells, a line per row), as materials of the draft or as
 * the cells of a table inside the steps.
 */
import type { BomItem, StepChartGrid } from '../types/bpr';
import { parseLocalizedNumber, withQuantity } from './recipe';
import { cellMap, insertColumn, insertRow, setCellText } from './stepTable';

/** The cells of pasted text; a last empty line (Excel ends with one) is dropped */
export function parseTabular(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map((l) => l.split('\t').map((c) => c.trim()));
}

/** Whether pasted text holds more than one cell, so it is laid out over the table */
export const isTabular = (text: string) => /[\t\n]/.test(text.replace(/\r?\n$/, ''));

export interface PastedMaterial {
  item: BomItem;
  /** Why the row cannot be added as it is, if it cannot */
  problem?: string;
}

/** Materials from rows of «code · name · unit · standard amount» */
export function materialsFromRows(rows: string[][], newId: () => string): PastedMaterial[] {
  return rows
    .filter((r) => r.some(Boolean))
    .map(([code = '', name = '', unit = '', amount = '']) => {
      const base: BomItem = { id: newId(), materialCode: code, materialName: name, unit: unit || 'کیلوگرم', standardAmount: '', deliveredAmount: '', labNo: '', remarks: '' };
      const value = parseLocalizedNumber(amount);
      const decimals = /[./٫]([0-9۰-۹]+)$/.exec(amount)?.[1].length ?? 0;
      const item = value === null ? base : withQuantity(base, { value, scaling: 'PROPORTIONAL', decimals });
      const problem = !name ? 'نام ماده خالی است' : amount && value === null ? `مقدار «${amount}» عدد نیست` : undefined;
      return { item, problem };
    });
}

/**
 * The table with pasted rows written from the cell at `row` / `col` on: the first pasted column
 * goes in that cell and the next ones to its left, as in a right-to-left sheet. Rows and columns
 * are added when the table is too small; a merged cell takes the first value that falls in it.
 */
export function pasteIntoGrid(grid: StepChartGrid, row: number, col: number, rows: string[][]): StepChartGrid {
  let next = grid;
  const width = Math.max(...rows.map((r) => r.length));
  // Room below and to the left
  while (next.rows.length < row + rows.length) next = insertRow(next, next.rows.length - 1, 'below');
  let start = col;
  while (start - (width - 1) < 0) {
    next = insertColumn(next, 0, 0);
    start += 1;
  }
  const done = new Set<string>();
  rows.forEach((cells, r) =>
    cells.forEach((text, c) => {
      const owner = cellMap(next)[row + r]?.[start - c];
      const key = owner && `${owner.row}:${owner.cell.col}`;
      if (!owner || !key || done.has(key)) return;
      done.add(key);
      next = setCellText(next, owner.row, owner.cell.col, text);
    })
  );
  return next;
}
