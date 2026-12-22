import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { MasterBatchRecord } from '../types/bpr';
import { issueBatchFromMbr } from './mbr';
import { createPelletLots, lotNumbers, pairPelletProducts } from './pellet';
import { PELLET_FORM_SETS, formTitleFa, resolveForms, validateRecipe } from './recipe';

const base = INITIAL_SEED.mbrs.find((m) => m.status === 'EFFECTIVE')!;
const production: MasterBatchRecord = { ...base, id: 'mbr-opp', code: 'OPP-01', pelletRole: 'PRODUCTION', bomItems: [], forms: PELLET_FORM_SETS.PRODUCTION, defaultBatchSizeNumeric: 202.5 };
const packaging: MasterBatchRecord = { ...base, id: 'mbr-opp-p', code: 'OPP-02', pelletRole: 'PACKAGING', bomItems: [], forms: PELLET_FORM_SETS.PACKAGING, defaultBatchSizeNumeric: 820 };
const header = {
  batchNo: 'opp508134',
  batchSize: '',
  batchSizeNumeric: 202.5,
  issueDateFa: '۱۴۰۵/۰۸/۰۵',
  issueDateEn: '27/10/2026',
  shamsiYear: '1405',
  previousProductNameAndBatch: '',
  requesterName: '',
  requesterRole: '',
  approverName: '',
  approverRole: '',
  requestRemarks: '',
};

describe('pellet records', () => {
  it('issues a production record as numbered lots', () => {
    expect(lotNumbers('OPP508134', 4)).toEqual(['OPP5081341', 'OPP5081342', 'OPP5081343', 'OPP5081344']);
    const lots = createPelletLots({ mbr: production, header, lotCount: 4, existingBatches: [] });
    expect(lots.map((l) => [l.batchNo, l.lotGroupNo, l.lotIndex, l.lotCount, l.batchSize, l.pelletRole])).toEqual([
      ['OPP5081341', 'OPP508134', 1, 4, '202.5 kg', 'PRODUCTION'],
      ['OPP5081342', 'OPP508134', 2, 4, '202.5 kg', 'PRODUCTION'],
      ['OPP5081343', 'OPP508134', 3, 4, '202.5 kg', 'PRODUCTION'],
      ['OPP5081344', 'OPP508134', 4, 4, '202.5 kg', 'PRODUCTION'],
    ]);
    expect(() => createPelletLots({ mbr: production, header, lotCount: 4, existingBatches: [lots[2]] })).toThrow(/قبلاً صادر/);
    expect(() => createPelletLots({ mbr: production, header, lotCount: 10, existingBatches: [] })).toThrow(/تعداد لات/);
    expect(() => createPelletLots({ mbr: production, header: { ...header, batchNo: '1344' }, lotCount: 4, existingBatches: [] })).toThrow(/گروه لات/);
    expect(() => issueBatchFromMbr(production, header, [])).toThrow(/لات‌ها/);
  });

  it('sizes a packaging batch by the weights of its lots', () => {
    const lots = [
      { batchNo: 'opp5071301', weight: 203.8 },
      { batchNo: 'OPP5071302', weight: 203 },
      { batchNo: 'OPP5071303', weight: 204 },
      { batchNo: 'OPP5071304', weight: 203 },
    ];
    const batch = issueBatchFromMbr(packaging, { ...header, batchNo: 'OPP5080130', batchSizeNumeric: 0, mixedLots: lots }, []);
    expect(batch.batchSize).toBe('813.8 kg');
    expect(batch.mixedLots?.[0]).toEqual({ batchNo: 'OPP5071301', weight: 203.8 });
    expect(() => issueBatchFromMbr(packaging, { ...header, batchNo: 'X1', mixedLots: [] }, [])).toThrow(/لات‌های مخلوط/);
    expect(() => issueBatchFromMbr(packaging, { ...header, batchNo: 'X1', mixedLots: [{ batchNo: 'A1', weight: 0 }] }, [])).toThrow(/وزن لات/);
    expect(() => issueBatchFromMbr(packaging, { ...header, batchNo: 'X1', mixedLots: [lots[1], lots[1]] }, [])).toThrow(/دو بار/);
  });

  it('lays out pellet records like their Word forms, with a blank batch sheet', () => {
    expect(resolveForms(packaging)).toEqual(PELLET_FORM_SETS.PACKAGING);
    expect(resolveForms(production)).toEqual(PELLET_FORM_SETS.PRODUCTION);
    expect(formTitleFa('STEPS', packaging)).toBe('فرم مراحل بسته بندی');
    expect(formTitleFa('STEPS', production)).toBe('فرم مراحل تولید');
    expect(validateRecipe(production).some((p) => p.includes('BOM'))).toBe(false);
  });
});

describe('pairPelletProducts', () => {
  const p = (productId: string, pelletRole: 'PRODUCTION' | 'PACKAGING' | undefined, code: string, nameFa: string, unitId = 'PELLET') =>
    ({ productId, latest: { pelletRole, code, nameFa, unitId } }) as Parameters<typeof pairPelletProducts>[0][number];

  it('pairs a packaging record with its production record by name, else by code letters', () => {
    const pairs = pairPelletProducts([
      p('opp', 'PRODUCTION', 'OPP-01', 'امپرازول پلت 8.5 %'),
      p('opp-p', 'PACKAGING', 'OPK-01', 'امپرازول پلت 8.5 % (بسته بندی)'),
      p('lnp', 'PRODUCTION', 'LNP-01', 'لنسوپرازول پلت 8.5 %'),
      p('lnp-p', 'PACKAGING', 'LNP-02', 'بسته بندی لنسوپرازول'),
      p('esp', 'PACKAGING', 'ESP-02', 'اسومپرازول پلت (بسته بندی)'),
      p('cot', undefined, 'COT-01', 'کدئین فسفات', 'PROD_1'),
    ]);
    expect([...pairs]).toEqual([
      ['opp', 'opp-p'],
      ['lnp', 'lnp-p'],
    ]);
  });
});
