import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { planFitAdjustment, preserveChunkLimits } from './pageFit';
import { calculateBprPagination, chunkLimitKey } from './pagination';

const doc = INITIAL_SEED.batches.find((b) => b.batchNo === 'COT5030106')!;
const { pages } = calculateBprPagination(doc);
const firstStepsPage = pages.find((p) => p.pageType === 'MANUFACTURING_STEPS')!;
const coverPage = pages.find((p) => p.pageType === 'COVER')!;

describe('planFitAdjustment', () => {
  it('reports FITTED when nothing overflows', () => {
    expect(planFitAdjustment(pages, [], {})).toEqual({ kind: 'FITTED' });
  });

  it('moves the last row of the first overflowing chunked page to the next page', () => {
    const plan = planFitAdjustment(pages, [firstStepsPage.pageNumber], {});
    expect(plan).toEqual({
      kind: 'ADJUST',
      limits: {
        [chunkLimitKey('STEPS', firstStepsPage.chunkStartIndex!)]: firstStepsPage.chunkItemCount! - 1,
      },
    });
  });

  it('moves as many rows as the measured overflow takes, in one step, leaving at least one', () => {
    const key = chunkLimitKey('STEPS', firstStepsPage.chunkStartIndex!);
    const plan = planFitAdjustment(pages, [firstStepsPage.pageNumber], {}, () => 3);
    expect(plan).toEqual({ kind: 'ADJUST', limits: { [key]: firstStepsPage.chunkItemCount! - 3 } });
    const all = planFitAdjustment(pages, [firstStepsPage.pageNumber], {}, () => 99);
    expect(all).toEqual({ kind: 'ADJUST', limits: { [key]: 1 } });
  });

  it('keeps previously learned limits', () => {
    const existing = { [chunkLimitKey('BOM', 0)]: 20 };
    const plan = planFitAdjustment(pages, [firstStepsPage.pageNumber], existing);
    expect(plan.kind === 'ADJUST' && plan.limits[chunkLimitKey('BOM', 0)]).toBe(20);
  });

  it('refuses to fit fixed pages instead of clipping them', () => {
    expect(planFitAdjustment(pages, [coverPage.pageNumber], {})).toEqual({
      kind: 'UNFITTABLE',
      pageNumbers: [coverPage.pageNumber],
    });
  });

  it('refuses a single row taller than a page', () => {
    const single = { ...firstStepsPage, chunkItemCount: 1 };
    expect(planFitAdjustment([single], [single.pageNumber], {}).kind).toBe('UNFITTABLE');
  });

  it('converges: repeatedly overflowing one page shrinks it to a single row, then stops', () => {
    let limits = {};
    for (let i = 0; i < 100; i++) {
      const paginated = calculateBprPagination(doc, { chunkLimits: limits });
      const target = paginated.pages.find((p) => p.pageType === 'MANUFACTURING_STEPS')!;
      const plan = planFitAdjustment(paginated.pages, [target.pageNumber], limits);
      if (plan.kind !== 'ADJUST') {
        expect(plan.kind).toBe('UNFITTABLE');
        expect(target.chunkItemCount).toBe(1);
        return;
      }
      limits = plan.limits;
    }
    throw new Error('did not converge');
  });
});

describe('preserveChunkLimits', () => {
  it('keeps prefix step limits strictly before the changed step and preserves untouched BOM limits', () => {
    const prevLimits = {
      [chunkLimitKey('BOM', 0)]: 18,
      [chunkLimitKey('STEPS', 0)]: 5,   // ends at 5 (< 10) -> kept
      [chunkLimitKey('STEPS', 5)]: 5,   // ends at 10 (=== 10, right before changed step) -> dropped so shrunk step can pull back up
      [chunkLimitKey('STEPS', 10)]: 4,  // contains step 10 -> dropped
      [chunkLimitKey('STEPS', 14)]: 4,  // after step 10 -> dropped
    };
    const nextDoc = {
      ...doc,
      manufacturingSteps: doc.manufacturingSteps.map((s, i) =>
        i === 10 ? { ...s, operationDescription: `${s.operationDescription} (ویرایش)` } : s
      ),
    };
    expect(preserveChunkLimits(doc, nextDoc, prevLimits)).toEqual({
      [chunkLimitKey('BOM', 0)]: 18,
      [chunkLimitKey('STEPS', 0)]: 5,
    });
  });

  it('clears step limits when stepColumnWidths change, while keeping BOM limits', () => {
    const prevLimits = {
      [chunkLimitKey('BOM', 0)]: 18,
      [chunkLimitKey('STEPS', 0)]: 5,
    };
    const nextDoc = {
      ...doc,
      stepColumnWidths: { default: [10, 12, 36, 14, 18, 10] as [number, number, number, number, number, number] },
    };
    expect(preserveChunkLimits(doc, nextDoc, prevLimits)).toEqual({
      [chunkLimitKey('BOM', 0)]: 18,
    });
  });

  it('clears all limits when global header fields or document id change', () => {
    const prevLimits = {
      [chunkLimitKey('BOM', 0)]: 18,
      [chunkLimitKey('STEPS', 0)]: 5,
    };
    expect(preserveChunkLimits(doc, { ...doc, nameFa: 'نام جدید' }, prevLimits)).toEqual({});
    expect(preserveChunkLimits(doc, { ...doc, id: 'other-doc' }, prevLimits)).toEqual({});
  });

  it('keeps all limits when no chunked arrays or headers changed', () => {
    const prevLimits = {
      [chunkLimitKey('BOM', 0)]: 18,
      [chunkLimitKey('STEPS', 0)]: 5,
    };
    const sameArrays = { ...doc };
    expect(preserveChunkLimits(doc, sameArrays, prevLimits)).toEqual(prevLimits);
  });
});

