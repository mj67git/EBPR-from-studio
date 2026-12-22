import { describe, expect, it } from 'vitest';
import type { BomItem, ManufacturingStep, MbrRecipe } from '../types/bpr';
import { importReview, parseBatchSize, ReviewInput, rowLevel } from './importReview';

const bom = (id: string, over: Partial<BomItem> = {}): BomItem => ({
  id,
  materialCode: '1',
  materialName: 'ماده',
  unit: 'kg',
  standardAmount: '10',
  quantity: { value: 10, scaling: 'FIXED', decimals: 0 },
  deliveredAmount: '',
  labNo: '',
  remarks: '',
  ...over,
});
const step = (id: string, over: Partial<ManufacturingStep> = {}): ManufacturingStep => ({
  id,
  equipmentName: 'راکتور',
  operationDescription: 'هم بزنید.',
  measurements: [{ id: `${id}-m`, resultPrompt: '-', finalAdjustment: '-' }],
  ...over,
});
const recipe = (over: Partial<MbrRecipe> = {}) =>
  ({ bomItems: [bom('b1'), bom('b2')], manufacturingSteps: [step('s1'), step('s2')], packagingMaterials: [], ipqcTests: [], reconciliationRows: [], finalPackContainers: [], ...over }) as MbrRecipe;
const input = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  issues: [],
  readRowIds: { bom: ['b1', 'b2'], step: ['s1', 's2'] },
  recipe: recipe(),
  product: { nameFa: 'کدئین', batchSize: '340', target: 'NEW', code: 'COT-01', productId: '', hasRequest: true },
  checked: [],
  ...over,
});

describe('review of a Word file before saving', () => {
  it('has nothing open when the product and the recipe are complete', () => {
    expect(importReview(input())).toEqual({ open: [], checked: [], saveBlockers: [] });
  });

  it('follows the draft as it is now: a fixed row leaves the list, a broken one joins it', () => {
    const broken = importReview(input({ recipe: recipe({ bomItems: [bom('b1'), bom('b2', { materialName: '' })] }) }));
    expect(broken.open).toMatchObject([{ level: 'error', area: 'bom', rowId: 'b2', checkable: false }]);
    expect(rowLevel(broken.open, 'b2')).toBe('error');
    expect(rowLevel(broken.open, 'b1')).toBeNull();
    // Rows moved or added after reading: the problem follows its row, by id
    const moved = importReview(input({ recipe: recipe({ bomItems: [bom('new'), bom('b2', { materialName: '' }), bom('b1')] }) }));
    expect(moved.open[0].rowId).toBe('b2');
  });

  it('says why the draft cannot be saved, and lists the product fields still empty', () => {
    const r = importReview(input({ product: { nameFa: ' ', batchSize: 'ده', target: 'VERSION', code: '', productId: '', hasRequest: false } }));
    expect(r.saveBlockers).toEqual(['درخواست تغییر تأییدشده را انتخاب کنید', 'نام فارسی محصول را وارد کنید', 'محصول موجود را انتخاب کنید']);
    expect(r.open.map((i) => i.key)).toEqual(['p:nameFa', 'p:productId', 'p:batchSize']);
  });

  it('keeps Word warnings until ticked, on the row they were read on; Word errors are the live checks', () => {
    const issues = [
      { level: 'warning' as const, area: 'step' as const, index: 1, message: 'عدد برعکس بود' },
      { level: 'error' as const, area: 'bom' as const, index: 0, message: 'نام ماده خالی است' },
      { level: 'info' as const, area: 'step' as const, index: 0, message: 'اصلاح خودکار' },
    ];
    const open = importReview(input({ issues }));
    expect(open.open).toEqual([{ key: 'w:0', level: 'warning', area: 'step', rowId: 's2', message: 'عدد برعکس بود', checkable: true }]);
    const ticked = importReview(input({ issues, checked: ['w:0'] }));
    expect(ticked.open).toEqual([]);
    expect(ticked.checked.map((i) => i.key)).toEqual(['w:0']);
  });

  it('reads a batch size typed with Persian digits or a Persian decimal point', () => {
    expect(parseBatchSize('۳۴۰')).toBe(340);
    expect(parseBatchSize('202٫5')).toBe(202.5);
    expect(parseBatchSize('1,200')).toBe(1200);
    expect(parseBatchSize('0')).toBeNull();
    expect(parseBatchSize('340 kg')).toBeNull();
  });
});
