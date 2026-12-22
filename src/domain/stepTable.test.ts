import { describe, expect, it } from 'vitest';
import type { ManufacturingStep, StepChartGrid } from '../types/bpr';
import { sanitizeChart } from '../import/importPayload';
import {
  alignOf,
  buildStepTable,
  canMerge,
  canShareEquipmentAbove,
  cellMap,
  equipmentHead,
  insertColumn,
  insertRow,
  insertTableStep,
  isHead,
  mergeRange,
  moveColumnBorder,
  removeColumns,
  removeRow,
  removeRows,
  setAlign,
  setCellText,
  setEquipmentName,
  shareEquipmentAbove,
  sharesEquipmentAbove,
  spanRange,
  splitCell,
  splitEquipmentAbove,
  stepToSectionTitle,
  toggleHead,
} from './stepTable';

const thf = () =>
  buildStepTable({ title: 'کنترل دمای تقطیر حلال', rowLabels: ['زمان', 'دما', 'میزان مقطر'], columns: ['ساعت اول', 'ساعت دوم', 'ساعت سوم'], fill: 'Lit:' });
const texts = (grid: StepChartGrid) => grid.rows.map((r) => [...r].sort((a, b) => b.col - a.col).map((c) => c.text));
/** Every grid position is covered by exactly one cell */
const whole = (grid: StepChartGrid) => {
  const map = cellMap(grid);
  const count = new Map<unknown, number>();
  for (const row of map) for (const o of row) count.set(o?.cell, (count.get(o?.cell) ?? 0) + 1);
  return !count.has(undefined) && grid.rows.flat().every((c) => count.get(c) === c.span * c.rowSpan);
};

describe('tables inside the manufacturing steps', () => {
  it('builds a titled table with its labels in the equipment column', () => {
    const chart = thf();
    expect(chart.grid!.fullWidth).toBe(true);
    expect(chart.grid!.widths).toHaveLength(4);
    expect(texts(chart.grid!)).toEqual([
      ['کنترل دمای تقطیر حلال'],
      ['زمان', 'ساعت اول', 'ساعت دوم', 'ساعت سوم'],
      ['دما', 'Lit:', 'Lit:', 'Lit:'],
      ['میزان مقطر', 'Lit:', 'Lit:', 'Lit:'],
    ]);
    expect(chart.grid!.rows[0][0]).toMatchObject({ col: 0, span: 4, head: true });
    // It survives the server's sanitising, the full-width flag included
    expect(sanitizeChart(chart)?.grid).toEqual(chart.grid);
  });

  it('edits cells, bold rows and rows, keeping merged cells consistent', () => {
    let grid = setCellText(thf().grid!, 2, 0, '');
    expect(texts(grid)[2]).toEqual(['دما', 'Lit:', 'Lit:', '']);
    grid = toggleHead(grid, { top: 2, bottom: 2, left: 0, right: 3 });
    expect(grid.rows[2].every((c) => c.head)).toBe(true);
    grid = insertRow(grid, 3, 'below');
    expect(grid.rows).toHaveLength(5);
    expect(grid.rows[4].map((c) => c.col)).toEqual([0, 1, 2, 3]);
    expect(removeRow(grid, 4).rows).toHaveLength(4);

    // A label merged over two rows grows when a row is added inside it, and shrinks back
    const merged: StepChartGrid = {
      widths: [50, 50],
      rows: [
        [{ col: 0, span: 1, rowSpan: 1, text: 'مرحله اول' }, { col: 1, span: 1, rowSpan: 2, text: 'زمان افزایش آب' }],
        [{ col: 0, span: 1, rowSpan: 1, text: 'ساعت:' }],
      ],
    };
    const grown = insertRow(merged, 0, 'below');
    expect(grown.rows[0][1].rowSpan).toBe(3);
    expect(grown.rows[1]).toEqual([{ col: 0, span: 1, rowSpan: 1, text: '' }]);
    expect(removeRow(grown, 1)).toEqual(merged);
    // Removing the row the merged cell starts on moves it down
    expect(removeRow(merged, 0).rows[0].find((c) => c.col === 1)).toMatchObject({ rowSpan: 1, text: 'زمان افزایش آب' });
  });

  it('adds a row above or below any row, and removes the rows chosen', () => {
    const grid = thf().grid!;
    const above = insertRow(grid, 2, 'above');
    expect(texts(above)[2]).toEqual(['', '', '', '']);
    expect(texts(above)[3][0]).toBe('دما');
    expect(whole(above)).toBe(true);
    // A cell merged over rows 1-2 grows when a row goes in above row 2, not above row 1
    const merged = mergeRange(grid, { top: 1, bottom: 2, left: 3, right: 3 });
    expect(insertRow(merged, 2, 'above').rows[1].find((c) => c.col === 3)?.rowSpan).toBe(3);
    expect(insertRow(merged, 1, 'above').rows[2].find((c) => c.col === 3)?.rowSpan).toBe(2);
    expect(removeRows(grid, { top: 2, bottom: 3, left: 0, right: 0 }).rows).toHaveLength(2);
    expect(removeRows(grid, { top: 0, bottom: 3, left: 0, right: 0 }).rows).toHaveLength(1);
  });

  it('adds a column on either side of any column; a title across the table stretches with it', () => {
    const grid = thf().grid!;
    // Right of «ساعت اول» (grid column 2) is grid index 3, before the labels
    const right = insertColumn(grid, 3, 2);
    expect(right.widths).toHaveLength(5);
    expect(right.rows[0][0]).toMatchObject({ col: 0, span: 5 });
    expect(texts(right)[1]).toEqual(['زمان', '', 'ساعت اول', 'ساعت دوم', 'ساعت سوم']);
    expect(whole(right)).toBe(true);
    const left = insertColumn(grid, 0, 0);
    expect(texts(left)[1]).toEqual(['زمان', 'ساعت اول', 'ساعت دوم', 'ساعت سوم', '']);
    expect(left.widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
    // Removing it brings the table back; a merged cell over a removed column narrows
    expect(texts(removeColumns(right, { top: 0, bottom: 0, left: 3, right: 3 }))).toEqual(texts(grid));
    const wide = mergeRange(grid, { top: 2, bottom: 2, left: 1, right: 2 });
    const narrowed = removeColumns(wide, { top: 2, bottom: 2, left: 2, right: 2 });
    expect(narrowed.rows[2].find((c) => c.text === 'Lit: Lit:')).toMatchObject({ col: 1, span: 1 });
    expect(whole(narrowed)).toBe(true);
  });

  it('merges a range of cells into its first one and splits it back', () => {
    const grid = thf().grid!;
    // «ساعت اول» and «ساعت دوم» of the «دما» row (grid columns 2 and 1)
    const range = { top: 2, bottom: 2, left: 1, right: 2 };
    expect(canMerge(grid, range)).toBe(true);
    expect(canMerge(grid, { top: 0, bottom: 0, left: 1, right: 1 })).toBe(false);
    const merged = mergeRange(setCellText(grid, 2, 1, '60'), range);
    expect(merged.rows[2].find((c) => c.col === 1)).toMatchObject({ span: 2, rowSpan: 1, text: 'Lit: 60' });
    expect(texts(merged)[2]).toEqual(['دما', 'Lit: 60', 'Lit:']);
    expect(whole(merged)).toBe(true);
    // Two rows of a column
    const tall = mergeRange(grid, { top: 2, bottom: 3, left: 0, right: 0 });
    expect(tall.rows[2].find((c) => c.col === 0)).toMatchObject({ rowSpan: 2 });
    expect(tall.rows[3].map((c) => c.col).sort()).toEqual([1, 2, 3]);
    expect(whole(tall)).toBe(true);
    // A range that cuts a merged cell grows to take all of it
    expect(spanRange(tall, { top: 3, bottom: 3, left: 0, right: 1 })).toEqual({ top: 2, bottom: 3, left: 0, right: 1 });
    // Split: single cells again, the text in the first
    const split = splitCell(merged, 2, 1);
    expect(texts(split)[2]).toEqual(['دما', 'Lit: 60', '', 'Lit:']);
    expect(whole(split)).toBe(true);
    expect(splitCell(tall, 2, 0).rows[3].map((c) => c.col)).toEqual([0, 1, 2, 3]);
  });

  it('sets header and alignment for the cells of a range, and moves a column border', () => {
    const grid = thf().grid!;
    const range = { top: 2, bottom: 3, left: 0, right: 1 };
    expect(isHead(grid, range)).toBe(false);
    expect(isHead(toggleHead(grid, range), range)).toBe(true);
    const centred = setAlign(grid, range, 'center');
    expect(alignOf(centred, range)).toBe('center');
    expect(alignOf(centred, { top: 2, bottom: 2, left: 0, right: 2 })).toBeUndefined();
    const moved = moveColumnBorder(grid, 0, 40);
    expect(moved.widths[0]).toBe(40);
    expect(moved.widths[0] + moved.widths[1]).toBeCloseTo(grid.widths[0] + grid.widths[1], 1);
    expect(moveColumnBorder(grid, 0, 0).widths[0]).toBe(3);
    // The alignment survives the server's sanitising
    expect(sanitizeChart({ ...thf(), grid: centred })?.grid?.rows[2].find((c) => c.col === 0)?.align).toBe('center');
  });

  it('shares the equipment cell of the step above, and cuts it again', () => {
    const step = (id: string, equipmentName: string, chart = false): ManufacturingStep => ({
      id,
      equipmentName,
      operationDescription: id,
      measurements: [],
      ...(chart ? { chart: thf(), equipmentGroupKey: `table-${id}` } : {}),
    });
    let steps = [step('a', 'راکتور شماره:'), step('b', ''), step('c', 'x'), step('d', 'سانتریفیوژ شماره:'), step('t', '', true)];
    expect(canShareEquipmentAbove(steps, 0)).toBe(false);
    steps = shareEquipmentAbove(steps, 1);
    steps = shareEquipmentAbove(steps, 2);
    expect(steps.slice(0, 3).map((s) => s.equipmentGroupKey)).toEqual(['eq-a', 'eq-a', 'eq-a']);
    expect(steps[2].equipmentName).toBe('راکتور شماره:');
    expect(sharesEquipmentAbove(steps, 2)).toBe(true);
    expect(sharesEquipmentAbove(steps, 3)).toBe(false);
    expect(equipmentHead(steps, 2)).toBe(0);
    // A table step never joins, nor does a step below it
    expect(canShareEquipmentAbove(steps, 4)).toBe(false);
    // Renaming the equipment renames it for the whole cell
    expect(setEquipmentName(steps, 1, 'راکتور R11').slice(0, 4).map((s) => s.equipmentName)).toEqual(['راکتور R11', 'راکتور R11', 'راکتور R11', 'سانتریفیوژ شماره:']);
    // Cut above b: b and c share a cell of their own, a is alone again
    const cut = splitEquipmentAbove(steps, 1);
    expect(cut.slice(0, 3).map((s) => s.equipmentGroupKey)).toEqual([undefined, 'eq-b', 'eq-b']);
    // Cut above c: a and b stay together, c is alone
    expect(splitEquipmentAbove(steps, 2).slice(0, 3).map((s) => s.equipmentGroupKey)).toEqual(['eq-a', 'eq-a', undefined]);
    // A cell joining from below brings the steps that share it
    const joined = shareEquipmentAbove(cut, 1);
    expect(joined.slice(0, 3).map((s) => s.equipmentGroupKey)).toEqual(['eq-a', 'eq-a', 'eq-a']);
  });

  it('turns a misread step into the next step’s section title, and inserts a table after a step', () => {
    const step = (id: string, operationDescription: string): ManufacturingStep => ({ id, equipmentName: '', operationDescription, measurements: [] });
    const steps = [step('a', 'A'), step('b', 'سنتز محصول نهایی (Final Product Synthesis)'), step('c', 'C')];
    const fixed = stepToSectionTitle(steps, 1);
    expect(fixed.map((s) => s.id)).toEqual(['a', 'c']);
    expect(fixed[1]).toMatchObject({ sectionTitleFa: 'سنتز محصول نهایی', sectionTitleEn: '(Final Product Synthesis)' });
    const withTable = insertTableStep(steps, 0, thf(), 't1');
    expect(withTable.map((s) => s.id)).toEqual(['a', 't1', 'b', 'c']);
    expect(withTable[1]).toMatchObject({ operationDescription: 'کنترل دمای تقطیر حلال', equipmentGroupKey: 'table-t1' });
  });
});
