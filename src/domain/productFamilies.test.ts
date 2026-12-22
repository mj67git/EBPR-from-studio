import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { MasterBatchRecord } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import {
  buildProductFamilies,
  lineFamilies,
  methodsByProduct,
  motherOfPackaging,
  newProductInput,
  otherLineMatches,
  packagingByProduct,
  productionUnitCards,
} from './productFamilies';

const cot = INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01')!;
const mbr = (patch: Partial<MasterBatchRecord>): MasterBatchRecord => ({ ...cot, ...patch });
// A reprocess method of COT-01 on its line, and a pellet production record with its packaging
const reprocess = mbr({ id: 'm-rp', productId: 'p-rp', code: 'COT-RP01', nameFa: 'ری‌پروسس کدئین', reprocessOfProductId: cot.productId });
const pelletMade = mbr({ id: 'm-pp', productId: 'p-pp', code: 'PEL-01', nameFa: 'پلت آزمایشی', unitId: 'PELLET', pelletRole: 'PRODUCTION' });
const pelletPack = mbr({ id: 'm-pk', productId: 'p-pk', code: 'PEL-01P', nameFa: 'پلت آزمایشی', unitId: 'PELLET', pelletRole: 'PACKAGING' });
const mbrs = [...INITIAL_SEED.mbrs, reprocess, pelletMade, pelletPack];
const families = buildProductFamilies(mbrs, INITIAL_SEED.batches);
const methods = methodsByProduct(families);
const packaging = packagingByProduct(families);
const request = (documentName: string): ChangeRequest => ({ id: 'cr-1', documentName }) as ChangeRequest;

describe('product families', () => {
  it('groups the versions and batches of each product', () => {
    const f = families.find((x) => x.productId === cot.productId)!;
    expect(f.latest.code).toBe('COT-01');
    expect(f.effective?.id).toBe(cot.id);
    expect(f.batches.length).toBe(INITIAL_SEED.batches.filter((b) => b.productId === cot.productId).length);
  });

  it('lists a method and a packaging record inside the card of their product', () => {
    expect(methods.get(cot.productId)?.map((f) => f.latest.code)).toEqual(['COT-RP01']);
    expect(packaging.get('p-pp')?.productId).toBe('p-pk');
    expect(motherOfPackaging(packaging, 'p-pk')).toBe('p-pp');
    const onProd1 = lineFamilies(families, 'PROD_1', '', methods, packaging).map((f) => f.latest.code);
    expect(onProd1).toContain('COT-01');
    expect(onProd1).not.toContain('COT-RP01');
    const onPellet = lineFamilies(families, 'PELLET', '', methods, packaging).map((f) => f.productId);
    expect(onPellet).toContain('p-pp');
    expect(onPellet).not.toContain('p-pk');
  });

  it('finds a product by its method, or on another line when nothing on this one matches', () => {
    expect(lineFamilies(families, 'PROD_1', 'COT-RP01', methods, packaging).map((f) => f.latest.code)).toEqual(['COT-01']);
    expect(lineFamilies(families, 'PROD_2', 'COT-01', methods, packaging)).toEqual([]);
    expect(otherLineMatches(families, 'PROD_2', 'COT-01', 0).map((f) => f.latest.code)).toContain('COT-01');
    expect(otherLineMatches(families, 'PROD_2', 'COT-01', 1)).toEqual([]);
    expect(otherLineMatches(families, 'PROD_2', '', 0)).toEqual([]);
  });

  it('counts each line’s products and batches', () => {
    const prod1 = productionUnitCards(families).find((c) => c.unit.id === 'PROD_1')!;
    expect(prod1.totalProductsCount).toBe(families.filter((f) => f.latest.unitId === 'PROD_1').length);
    expect(prod1.totalBatchesCount).toBe(prod1.families.reduce((n, f) => n + f.batches.length, 0));
  });
});

describe('a new product on a create request', () => {
  it('numbers a product after the line’s products and names it from the request', () => {
    const onLine = families.filter((f) => f.latest.unitId === 'PROD_1').length;
    const input = newProductInput(request('بچ رکورد استامینوفن'), 'PROD_1', families, mbrs);
    expect(input).toMatchObject({ code: `PROD-0${onLine + 1}`, nameFa: 'استامینوفن', unitId: 'PROD_1', changeRequestId: 'cr-1' });
    expect(newProductInput(request(''), 'PROD_1', families, mbrs).nameFa).toMatch(/^محصول جدید/);
  });

  it('codes a reprocess or blending method on its product, on that product’s line', () => {
    expect(newProductInput(request(''), 'PROD_2', families, mbrs, `R:${cot.productId}`)).toMatchObject({
      code: 'COT-RP02',
      nameFa: `ری‌پروسس ${cot.nameFa}`,
      unitId: cot.unitId,
      reprocessOfProductId: cot.productId,
      templateMbrId: cot.id,
    });
    expect(newProductInput(request(''), 'PROD_2', families, mbrs, `B:${cot.productId}`)).toMatchObject({ code: 'COT-MX01', blendOfProductId: cot.productId });
  });
});
