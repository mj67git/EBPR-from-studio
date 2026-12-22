import { describe, expect, it } from 'vitest';
import type { BprProduct } from '../types/bpr';
import { draftChanges, changeCount } from './draftChanges';
import { findInDraft, replaceInDraft } from './draftSearch';
import { materialsFromRows, parseTabular, pasteIntoGrid } from './pasteRows';
import { buildStepTable } from './stepTable';

const draft = (): BprProduct =>
  ({
    id: 'd',
    manufacturingSteps: [
      { id: 's1', equipmentName: 'راکتور شماره:', operationDescription: 'به مقدار {v(تولوئن)} لیتر تولوئن شارژ کنید', measurements: [{ id: 'm1', resultPrompt: 'v=', finalAdjustment: 'v= 200 lit' }] },
      { id: 's2', equipmentName: 'فیلتر', operationDescription: 'با تولوئن شستشو دهید', measurements: [], chart: buildStepTable({ title: 'حجم', rowLabels: ['زمان', 'حجم تولوئن'], columns: ['ساعت اول'] }) },
    ],
    bomItems: [
      { id: 'b1', materialCode: '111', materialName: 'تولوئن تازه', unit: 'کیلوگرم', standardAmount: '680', deliveredAmount: '', labNo: '', remarks: '' },
      { id: 'b2', materialCode: '112', materialName: 'كربن', unit: 'کیلوگرم', standardAmount: '8', deliveredAmount: '', labNo: '', remarks: '' },
    ],
    packagingMaterials: [],
  }) as unknown as BprProduct;

describe('find and replace across a draft', () => {
  it('finds a word in steps, tables and materials, never inside a parameter reference', () => {
    const hits = findInDraft(draft(), 'تولوئن');
    expect(hits.map((h) => h.where)).toEqual(['مراحل تولید · ۱', 'مراحل تولید · ۲', 'مراحل تولید · ۲', 'مواد اولیه · ۱']);
    // The reference {v(تولوئن)} in step 1 is not among them: one match there, the plain word
    expect(hits[0].text.slice(hits[0].start, hits[0].end)).toBe('تولوئن');
    expect(hits[0].start).toBeGreaterThan(hits[0].text.indexOf('}'));
    // An Arabic kaf typed for a Persian one still matches
    expect(findInDraft(draft(), 'کربن')).toHaveLength(1);
    expect(findInDraft(draft(), ' ')).toEqual([]);
  });

  it('replaces every match, or one, and keeps the references whole', () => {
    const all = replaceInDraft(draft(), 'تولوئن', 'تولوئن خشک');
    expect(all.count).toBe(4);
    expect(all.product.manufacturingSteps[0].operationDescription).toBe('به مقدار {v(تولوئن)} لیتر تولوئن خشک شارژ کنید');
    expect(all.product.bomItems[0].materialName).toBe('تولوئن خشک تازه');
    expect(all.product.manufacturingSteps[1].chart!.grid!.rows.flat().some((c) => c.text === 'حجم تولوئن خشک')).toBe(true);
    const first = findInDraft(draft(), 'تولوئن')[3];
    const one = replaceInDraft(draft(), 'تولوئن', 'X', first.id);
    expect(one.count).toBe(1);
    expect(one.product.bomItems[0].materialName).toBe('X تازه');
    expect(one.product.manufacturingSteps[1].operationDescription).toBe('با تولوئن شستشو دهید');
  });
});

describe('changes against the version in force', () => {
  it('finds rows added, changed and removed by their ids', () => {
    const base = draft();
    const next = draft();
    next.manufacturingSteps[0] = { ...next.manufacturingSteps[0], operationDescription: 'تغییر' };
    next.manufacturingSteps.push({ id: 's3', equipmentName: '', operationDescription: 'تازه', measurements: [] });
    next.bomItems = next.bomItems.filter((b) => b.id !== 'b2');
    const c = draftChanges(base, next);
    expect(c.comparable).toBe(true);
    expect([...c.steps.added]).toEqual(['s3']);
    expect(c.steps.changed.get('s1')?.operationDescription).toContain('شارژ');
    expect(c.bom.removed.map((b) => b.id)).toEqual(['b2']);
    expect(changeCount(c.steps)).toBe(2);
    // An import from Word: no row in common
    const imported = { ...draft(), manufacturingSteps: [], bomItems: [{ ...draft().bomItems[0], id: 'x' }] } as BprProduct;
    expect(draftChanges(base, imported).comparable).toBe(false);
  });
});

describe('rows pasted from Excel', () => {
  it('reads tab-separated rows into materials, and says what is wrong in a row', () => {
    const rows = parseTabular('1111810100\tآمونیاک\tکیلوگرم\t۱۰۰\r\n1111810206\tکربن\t\t8.5\n\tبدون مقدار\tلیتر\tزیاد\n');
    expect(rows).toHaveLength(3);
    let n = 0;
    const items = materialsFromRows(rows, () => `p${n++}`);
    expect(items[0].item).toMatchObject({ id: 'p0', materialCode: '1111810100', materialName: 'آمونیاک', quantity: { value: 100 } });
    expect(items[1].item).toMatchObject({ unit: 'کیلوگرم', quantity: { value: 8.5, decimals: 1 } });
    expect(items[2].problem).toContain('زیاد');
  });

  it('writes pasted cells over a table from the cell chosen, leftwards, adding what is missing', () => {
    const grid = buildStepTable({ title: '', rowLabels: ['زمان', 'دما'], columns: ['ساعت اول', 'ساعت دوم'] }).grid!;
    // From «ساعت اول» of the «دما» row (grid row 1, column 1): two rows of three values
    const pasted = pasteIntoGrid(grid, 1, 1, [
      ['50', '55', '60'],
      ['51', '56', '61'],
    ]);
    expect(pasted.rows).toHaveLength(3);
    expect(pasted.widths).toHaveLength(4);
    const text = (r: number, c: number) => pasted.rows[r].find((x) => x.col === c)?.text;
    // A column was added on the left, so «ساعت اول» is now grid column 2
    expect([text(1, 2), text(1, 1), text(1, 0)]).toEqual(['50', '55', '60']);
    expect([text(2, 2), text(2, 1), text(2, 0)]).toEqual(['51', '56', '61']);
  });
});
