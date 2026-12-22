import { describe, expect, it } from 'vitest';
import type { BomItem, ManufacturingStep } from '../types/bpr';
import { blankBomItem, blankStep, copyStep, dropIndex, insertRowAt, moveRow, reconciliationFromBom, withMoreReconciliationRows } from './editorRows';

describe('rows of the draft editor', () => {
  it('moves a row, and a drop on either side of itself leaves it in place', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveRow(list, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(moveRow(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    // Dragged from index 1 and dropped before index 1 or 2: no move
    expect(moveRow(list, 1, dropIndex(1, 1))).toEqual(list);
    expect(moveRow(list, 1, dropIndex(1, 2))).toEqual(list);
    // Dropped before index 4 (the end)
    expect(moveRow(list, 1, dropIndex(1, 4))).toEqual(['a', 'c', 'd', 'b']);
    expect(insertRowAt(list, 2, 'x')).toEqual(['a', 'b', 'x', 'c', 'd']);
  });

  it('copies a step under new ids, without the section it starts', () => {
    const step: ManufacturingStep = {
      ...blankStep('s1', 'راکتور شماره:'),
      operationDescription: 'شارژ {v(R11)}',
      sectionTitleFa: 'سنتز',
      equipmentGroupKey: 'eq-s0',
      measurements: [{ id: 'm1', resultPrompt: 'v(R11)=', finalAdjustment: 'v= 2000 lit' }],
    };
    const copy = copyStep(step, 's9');
    expect(copy).toMatchObject({ id: 's9', operationDescription: 'شارژ {v(R11)}', equipmentGroupKey: 'eq-s0', equipmentName: 'راکتور شماره:' });
    expect(copy.measurements[0].id).toBe('s9-m0');
    expect(copy.sectionTitleFa).toBeUndefined();
    // The original is untouched
    expect(step.measurements[0].id).toBe('m1');
  });
});

describe('rows of the batch reconciliation form', () => {
  const bom: BomItem[] = ['استون', 'کدئین', 'آب'].map((name, i) => ({ ...blankBomItem(`b${i}`), materialName: name, unit: 'kg', standardAmount: String(i + 1) }));
  const ids = () => {
    let n = 0;
    return () => `rec-${++n}`;
  };

  it('adds the materials not yet on the form, then blank rows, never a material twice', () => {
    const start = reconciliationFromBom(bom.slice(0, 1), ids());
    const next = withMoreReconciliationRows(start, bom, 4, ids());
    expect(next.map((r) => r.materialName)).toEqual(['استون', 'کدئین', 'آب', '', '']);
    const again = withMoreReconciliationRows(next, bom, 2, () => `x-${Math.random()}`);
    expect(again.slice(5).map((r) => r.materialName)).toEqual(['', '']);
  });

  it('rebuilds from the BOM under new ids, so syncing twice gives no repeated id', () => {
    const newId = ids();
    const first = reconciliationFromBom(bom, newId);
    const second = reconciliationFromBom(bom, newId);
    expect(new Set([...first, ...second].map((r) => r.id)).size).toBe(6);
    expect(first[1]).toMatchObject({ materialName: 'کدئین', unit: 'kg', standardBomAmount: '2' });
  });
});
