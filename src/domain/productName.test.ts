import { describe, expect, it } from 'vitest';
import { normalizeProductName, productNamedOnLine, productNameKey } from './productName';

describe('normalizeProductName', () => {
  it('writes numbers in Latin digits with a space before the percent sign', () => {
    expect(normalizeProductName('پلت انتریک کوت امپرازول ۸.۵٪', 'Omeprazole Enteric Coated Pellets 8.5%')).toBe('پلت انتریک کوت امپرازول 8.5 %');
    expect(normalizeProductName('امپرازول پلت 8.5%')).toBe('امپرازول پلت 8.5 %');
    expect(normalizeProductName('شربت متادون ۵ میلی‌گرم بر میلی‌لیتر')).toBe('شربت متادون 5 میلی‌گرم بر میلی‌لیتر');
    expect(normalizeProductName('قرص ۰٫۵ میلی‌گرم')).toBe('قرص 0.5 میلی‌گرم');
  });

  it('turns a decimal typed in reverse into the number of the English name', () => {
    expect(normalizeProductName('امپرازول پلت 5/8%', 'Omeprazole Pellet 8.5%')).toBe('امپرازول پلت 8.5 %');
    expect(normalizeProductName('امپرازول پلت ۵/۸٪ (بسته بندی)', 'Omeprazole Pellet 8.5% (Packaging)')).toBe('امپرازول پلت 8.5 % (بسته بندی)');
    expect(normalizeProductName('امپرازول پلت 8/5 %', 'Omeprazole Pellet 8.5%')).toBe('امپرازول پلت 8.5 %');
  });

  it('leaves a fraction the English name does not confirm, and names without numbers', () => {
    expect(normalizeProductName('قرص ۱/۲ میلی گرم', 'Tablet 1 mg')).toBe('قرص 1/2 میلی گرم');
    expect(normalizeProductName('  کدئین   سنتز ', 'Codeine base')).toBe('کدئین سنتز');
  });
});

describe('one name per product on a line', () => {
  const m = (productId: string, nameFa: string, unitId = 'PROD_1', version = 1) => ({ productId, nameFa, unitId, version });
  const mbrs = [m('p1', 'کدئین سنتز'), m('p2', 'متادون', 'PROD_1', 1), m('p2', 'متادون هیدروکلراید', 'PROD_1', 2), m('p3', 'امپرازول پلت 8.5 %', 'PELLET')];

  it('compares names written differently the same way', () => {
    expect(productNameKey('كدئين  سنتز')).toBe(productNameKey('کدئین سنتز'));
    expect(productNameKey('امپرازول\u200cپلت ۸.۵٪')).toBe(productNameKey('امپرازول پلت 8.5 %'));
  });

  it('finds another product of the line with the name, by its latest version', () => {
    expect(productNamedOnLine(mbrs, { unitId: 'PROD_1', nameFa: 'كدئين سنتز' })?.productId).toBe('p1');
    expect(productNamedOnLine(mbrs, { unitId: 'PROD_1', nameFa: 'متادون هیدروکلراید' })?.productId).toBe('p2');
    // The old name of a renamed product is free; so is the same name on another line, and the product's own name
    expect(productNamedOnLine(mbrs, { unitId: 'PROD_1', nameFa: 'متادون' })).toBeUndefined();
    expect(productNamedOnLine(mbrs, { unitId: 'PROD_2', nameFa: 'کدئین سنتز' })).toBeUndefined();
    expect(productNamedOnLine(mbrs, { productId: 'p1', unitId: 'PROD_1', nameFa: 'کدئین سنتز' })).toBeUndefined();
  });
});
