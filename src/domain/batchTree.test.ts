import { describe, expect, it } from 'vitest';
import type { BprProduct } from '../types/bpr';
import { buildBatchTree, pathTo, searchTree, visibleRows, type BatchTreeNode } from './batchTree';

const b = (batchNo: string, extra: Partial<BprProduct> = {}) => ({ id: batchNo, batchNo, ...extra }) as BprProduct;
const labels = (nodes: BatchTreeNode[]) => nodes.map((n) => n.label);

describe('buildBatchTree', () => {
  it('nests reprocess and blended batches under the batch they come from', () => {
    const roots = buildBatchTree([
      b('COT5030106.2', { isReprocessBatch: true, reprocessRootBatchNo: 'COT5030106', parentBatchNo: 'COT5030106.1' }),
      b('COT5030904', { isBlendBatch: true, blendSourceBatchNos: ['COT5030106', 'COT5030105'] }),
      b('COT5030106'),
      b('COT5030106.1', { isReprocessBatch: true, reprocessRootBatchNo: 'COT5030106', parentBatchNo: 'COT5030106' }),
      b('COT5030105'),
      b('COT4010101.1', { isReprocessBatch: true, reprocessRootBatchNo: 'COT4010101', parentOutsideSystem: true }),
      b('COT5030905', { isBlendBatch: true, blendSourceBatchNos: [] }),
    ]);
    expect(labels(roots)).toEqual(['COT5030106', 'COT5030105', 'COT4010101.1', 'COT5030905']);
    expect(labels(roots[0].children)).toEqual(['COT5030106.1', 'COT5030106.2', 'COT5030904']);
    expect(roots[1].children).toEqual([]);
  });

  it('shows a pellet production batch as its lot group, the lots below it and the packaging batches under each lot they blended', () => {
    const lot = (i: number) => b(`OPP508134${i}`, { lotGroupNo: 'OPP508134', lotIndex: i, lotCount: 3 });
    const pack = b('OPP508013', { mixedLots: [{ batchNo: 'OPP5081341', weight: 100 }, { batchNo: 'opp5081343', weight: 98 }] });
    const loose = b('OPP508014', { mixedLots: [{ batchNo: 'OPP4000001', weight: 50 }] });
    const roots = buildBatchTree(
      [lot(1), lot(3), lot(2), b('OPP5081343.1', { isReprocessBatch: true, reprocessRootBatchNo: 'OPP5081343' })],
      [pack, loose]
    );
    expect(labels(roots)).toEqual(['OPP508134', 'OPP508014']);
    expect(roots[0].kind).toBe('GROUP');
    expect(roots[0].batch).toBeUndefined();
    expect(labels(roots[0].children)).toEqual(['OPP5081341', 'OPP5081342', 'OPP5081343']);
    expect(roots[0].children[0].children).toMatchObject([{ label: 'OPP508013', kind: 'PACKAGING' }]);
    expect(labels(roots[0].children[2].children)).toEqual(['OPP5081343.1', 'OPP508013']);
    expect(roots[1].kind).toBe('PACKAGING');
    // The same packaging batch under two lots keeps distinct keys
    expect(roots[0].children[0].children[0].key).not.toBe(roots[0].children[2].children[1].key);
  });
});

describe('navigating the tree', () => {
  const lot = (i: number) => b(`OPP508134${i}`, { lotGroupNo: 'OPP508134', lotIndex: i });
  const roots = buildBatchTree([lot(1), lot(2)], [b('OPP508013', { mixedLots: [{ batchNo: 'OPP5081342', weight: 1 }] })]);

  it('lists only the rows of open branches, with their depth', () => {
    expect(visibleRows(roots, new Set()).map((r) => r.node.label)).toEqual(['OPP508134']);
    const open = new Set([roots[0].key, roots[0].children[1].key]);
    expect(visibleRows(roots, open).map((r) => [r.node.label, r.depth])).toEqual([
      ['OPP508134', 0],
      ['OPP5081341', 1],
      ['OPP5081342', 1],
      ['OPP508013', 2],
    ]);
  });

  it('finds the branch of a batch for the breadcrumb', () => {
    expect(labels(pathTo(roots, 'OPP508013'))).toEqual(['OPP508134', 'OPP5081342', 'OPP508013']);
    expect(pathTo(roots, 'missing')).toEqual([]);
  });

  it('opens the branches of the batches a search finds', () => {
    const { matches, open } = searchTree(roots, '8013');
    expect([...matches]).toEqual([roots[0].children[1].children[0].key]);
    expect([...open]).toEqual([roots[0].key, roots[0].children[1].key]);
    expect(searchTree(roots, ' ').matches.size).toBe(0);
  });
});
