import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { BatchIssueHeader, MasterBatchRecord, ProcessParameter } from '../types/bpr';
import { promptForParameter } from '../components/RecipeFields';
import { calculateBprPagination } from '../utils/pagination';
import { applyHeaderPatch } from './batch';
import { createNewProductMbr, issueBatchFromMbr, MbrWorkflowError, submitMbrForReview } from './mbr';
import {
  lacksFinalAdjustment,
  withDecimalPoint,
  defaultFormsFor,
  describeParameter,
  describeTolerance,
  formatAmount,
  normalizeBomItems,
  parseLocalizedNumber,
  resolveDescription,
  resolveForms,
  scaleRecipe,
  validateRecipe,
} from './recipe';

const codeine = (): MasterBatchRecord => JSON.parse(JSON.stringify(INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01')));

const header = (batchSizeNumeric: number): BatchIssueHeader => ({
  batchNo: 'COT5039000',
  batchSize: '',
  batchSizeNumeric,
  issueDateFa: '۱۴۰۵/۰۸/۰۴',
  issueDateEn: '26/10/2026',
  shamsiYear: '1405',
  previousProductNameAndBatch: '',
  requesterName: '',
  requesterRole: '',
  approverName: '',
  approverRole: '',
  requestRemarks: '',
});

describe('numbers', () => {
  it('parses Persian and Latin amounts', () => {
    expect(parseLocalizedNumber('۶۰۰')).toBe(600);
    expect(parseLocalizedNumber('۰/۰۵')).toBe(0.05);
    expect(parseLocalizedNumber('4.5')).toBe(4.5);
    expect(parseLocalizedNumber('1,200')).toBe(1200);
    expect(parseLocalizedNumber('حدود ۵')).toBeNull();
  });

  it('formats like the company forms', () => {
    expect(formatAmount(642.04, 1)).toBe('۶۴۲');
    expect(formatAmount(0.054, 2)).toBe('۰/۰۵');
    expect(formatAmount(8.56, 2)).toBe('۸/۵۶');
  });
});

describe('quantities and parameters', () => {
  it('derives structured quantities from legacy text, leaving shared-amount rows alone', () => {
    const items = normalizeBomItems(INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01')!.bomItems.map((b) => ({ ...b, quantity: undefined })));
    expect(items[0].quantity).toEqual({ value: 600, scaling: 'PROPORTIONAL', decimals: 0 });
    expect(items[1].amountGroupHidden).toBe(true);
    expect(items[1].quantity).toBeUndefined();
  });

  it('prints tolerance ranges', () => {
    expect(describeTolerance({ value: 600, scaling: 'PROPORTIONAL', decimals: 0, tolerance: { kind: 'PERCENT', value: 1 } })).toBe('۵۹۴ – ۶۰۶');
    expect(describeTolerance({ value: 8, scaling: 'FIXED', decimals: 2, tolerance: { kind: 'ABSOLUTE', value: 0.25 } })).toBe('۷/۷۵ – ۸/۲۵');
    expect(describeTolerance({ value: 8, scaling: 'FIXED', decimals: 2 })).toBeNull();
  });

  it('describes parameters', () => {
    const p = (x: Partial<ProcessParameter>): ProcessParameter => ({ label: 'T', unit: '°C', critical: false, scaling: 'FIXED', decimals: 1, ...x });
    expect(describeParameter(p({ min: 60, max: 66 }))).toBe('T = 60 – 66 °C');
    expect(describeParameter(p({ target: 63, min: 60, max: 66 }))).toBe('T = 63 °C (60 – 66)');
    expect(describeParameter(p({ max: 25 }))).toBe('T ≤ 25 °C');
    expect(describeParameter(p({ label: 'pH', unit: '', target: 8.7 }))).toBe('pH = 8.7');
  });
});

describe('scaling', () => {
  it('scales proportional amounts and parameters, keeps fixed ones, follows in reconciliation rows', () => {
    const mbr = codeine();
    mbr.bomItems[3] = { ...mbr.bomItems[3], quantity: { ...mbr.bomItems[3].quantity!, scaling: 'FIXED' } };
    mbr.reconciliationRows[0] = { ...mbr.reconciliationRows[0], materialName: mbr.bomItems[0].materialName, standardBomAmount: '۶۰۰' };
    const step = mbr.manufacturingSteps[1];
    step.measurements[0] = {
      ...step.measurements[0],
      parameter: { label: 'v', unit: 'lit', target: 2000, critical: true, scaling: 'PROPORTIONAL', decimals: 0 },
    };
    const scaled = scaleRecipe(mbr, 1.1);
    expect(scaled.bomItems[0].quantity!.value).toBe(660);
    expect(scaled.bomItems[0].standardAmount).toBe('۶۶۰');
    expect(scaled.bomItems[3].quantity!.value).toBe(mbr.bomItems[3].quantity!.value);
    expect(scaled.reconciliationRows[0].standardBomAmount).toBe('۶۶۰');
    expect(scaled.manufacturingSteps[1].measurements[0].finalAdjustment).toBe('v = 2200 lit');
    expect(scaleRecipe(mbr, 1)).toBe(mbr);
  });

  it('issues a batch with amounts computed for its size', () => {
    const mbr = codeine();
    const batch = issueBatchFromMbr(mbr, header(510), []);
    expect(batch.scaleFactor).toBe(1.5);
    expect(batch.batchSize).toBe('510 kg');
    expect(batch.bomItems[0].quantity!.value).toBe(900);
    expect(mbr.bomItems[0].quantity!.value).toBe(600);
    expect(issueBatchFromMbr(mbr, header(340), []).bomItems[0].standardAmount).toBe('۶۰۰');
  });

  it('recomputes amounts when the batch size is corrected before printing', () => {
    const batch = issueBatchFromMbr(codeine(), header(340), []);
    const corrected = applyHeaderPatch(batch, { batchSizeNumeric: 170 }, []);
    expect(corrected.batchSize).toBe('170 kg');
    expect(corrected.bomItems[0].quantity!.value).toBe(300);
    expect(corrected.scaleFactor).toBe(0.5);
  });
});

describe('validation', () => {
  it('accepts the seed catalog', () => {
    for (const mbr of INITIAL_SEED.mbrs) expect(validateRecipe(mbr)).toEqual([]);
  });

  it('blocks submission of an incomplete recipe', () => {
    const mbr = { ...codeine(), status: 'DRAFT' as const };
    mbr.bomItems[0] = { ...mbr.bomItems[0], quantity: undefined };
    mbr.manufacturingSteps[0].measurements[0].parameter = { label: 'T', unit: '°C', min: 70, max: 60, critical: true, scaling: 'FIXED', decimals: 0 };
    const problems = validateRecipe(mbr);
    expect(problems.some((p) => p.includes('ردیف ۱ BOM'))).toBe(true);
    expect(problems.some((p) => p.includes('حداقل از حداکثر'))).toBe(true);
    expect(() => submitMbrForReview([mbr], mbr.id, 'qa')).toThrow(MbrWorkflowError);
  });
});

describe('form sets', () => {
  it('keeps every form for records without a selection, and drops excluded forms with renumbered contents', () => {
    const batch = INITIAL_SEED.batches.find((b) => b.productType === 'INTERMEDIATE')!;
    const all = calculateBprPagination(batch);
    expect(resolveForms(batch)).toHaveLength(11);
    const reduced = calculateBprPagination({ ...batch, forms: defaultFormsFor('INTERMEDIATE') });
    // No packaging control or label pages, plus the release form records without a selection lack
    expect(reduced.totalPages).toBe(all.totalPages - 2 + 1);
    expect(reduced.pages.some((p) => p.pageType === 'LABEL_VERIFICATION')).toBe(false);
    expect(reduced.tocEntries.map((e) => e.codeEn)).toEqual(
      Array.from({ length: reduced.tocEntries.length }, (_, i) => `${i + 1}-1`)
    );
  });

  it('cannot drop the required BOM and steps forms', () => {
    expect(resolveForms({ forms: [] })).toEqual(['BOM', 'STEPS']);
  });

  it('gives new products the default forms of their type', () => {
    const template = { ...codeine(), productType: 'INTERMEDIATE' as const };
    const draft = createNewProductMbr(template, { code: 'X-01', nameFa: 'x', nameEn: 'x', unitId: 'PILOT' }, 'qa');
    expect(draft.forms).toEqual(defaultFormsFor('INTERMEDIATE'));
  });
});

describe('formatting regression', () => {
  it('keeps trailing zeros of whole numbers', () => {
    expect(formatAmount(660, 0)).toBe('۶۶۰');
    expect(formatAmount(2000, 2)).toBe('۲۰۰۰');
    expect(formatAmount(8.5, 2)).toBe('۸/۵');
  });
});

describe('parameter references in descriptions', () => {
  const step = (description: string) => ({
    id: 's',
    equipmentName: '',
    operationDescription: description,
    measurements: [
      {
        id: 'm',
        resultPrompt: 'v(R11)=  lit',
        finalAdjustment: '',
        parameter: { label: 'v(R11)', unit: 'lit', target: 2000, min: 1980, max: 2020, critical: true, scaling: 'PROPORTIONAL' as const, decimals: 0 },
      },
      {
        id: 'm2',
        resultPrompt: 'T=',
        finalAdjustment: '',
        parameter: { label: 'T', unit: '°C', min: 78, max: 82, critical: false, scaling: 'FIXED' as const, decimals: 0 },
      },
    ],
  });

  it('does not take ltr{…} / rtl{…} (text direction) for a parameter reference', () => {
    const s = step('pH را ltr{9.3-9.5} نگه دارید و rtl{T} را {T} بنویسید.');
    expect(resolveDescription(s)).toBe('pH را ltr{9.3-9.5} نگه دارید و rtl{T} را 78 تا 82 بنویسید.');
  });

  it('prints the parameter value in place of the reference, also after scaling', () => {
    const s = step('به مقدار {v(R11)} لیتر تولوئن شارژ و دما را در {T} درجه نگه دارید.');
    expect(resolveDescription(s)).toBe('به مقدار 2000 لیتر تولوئن شارژ و دما را در 78 تا 82 درجه نگه دارید.');
    const mbr = { ...codeine(), manufacturingSteps: [s] };
    expect(resolveDescription(scaleRecipe(mbr, 1.5).manufacturingSteps[0])).toContain('3000 لیتر');
  });

  it('reports references to parameters the step does not define', () => {
    const mbr = { ...codeine(), manufacturingSteps: [step('دمای {T(bed)} را کنترل کنید.')] };
    expect(validateRecipe(mbr).some((p) => p.includes('«T(bed)»'))).toBe(true);
    expect(resolveDescription(mbr.manufacturingSteps[0])).toBe('دمای {T(bed)} را کنترل کنید.');
  });
});

describe('results record and final adjustment rows correspond', () => {
  const withRows = (rows: { resultPrompt: string; finalAdjustment: string }[]) => {
    const mbr = codeine();
    mbr.manufacturingSteps = [
      { ...mbr.manufacturingSteps[0], operationDescription: 'چهار ماده را شارژ و میکس کنید.', measurements: rows.map((r, i) => ({ id: `r${i}`, ...r })) },
    ];
    return mbr;
  };

  it('flags a recorded value without a target, and accepts "-" as an explicit none', () => {
    const problems = validateRecipe(
      withRows([
        { resultPrompt: 'm(A)=       kg', finalAdjustment: 'm= 100 kg' },
        { resultPrompt: 'm(B)=       kg', finalAdjustment: '' },
        { resultPrompt: 'm(C)=       kg', finalAdjustment: '-' },
        { resultPrompt: '-', finalAdjustment: '' },
      ])
    );
    const gaps = problems.filter((p) => p.includes('تنظیم نهایی خالی است'));
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toContain('«m(B)»');
    expect(lacksFinalAdjustment({ id: 'x', resultPrompt: 'pH =', finalAdjustment: ' ' })).toBe(true);
  });

  it('builds the result prompt of a structured parameter from its name and unit', () => {
    const p: ProcessParameter = { label: 'm(D)', unit: 'kg', target: 25, critical: false, scaling: 'PROPORTIONAL', decimals: 0 };
    expect(promptForParameter(p)).toBe('m(D)=       kg');
    expect(promptForParameter({ ...p, label: ' ' })).toBe('');
  });
});

describe('standard amounts with a decimal point', () => {
  it('prints the slash of a decimal as a point, and leaves other text alone', () => {
    expect(withDecimalPoint('۱/۵')).toBe('۱.۵');
    expect(withDecimalPoint('۰/۰۵')).toBe('۰.۰۵');
    expect(withDecimalPoint('۵۹۴/۵ – ۶۰۶/۵')).toBe('۵۹۴.۵ – ۶۰۶.۵');
    expect(withDecimalPoint('12/5 kg')).toBe('12.5 kg');
    expect(withDecimalPoint('۶۰۰')).toBe('۶۰۰');
    expect(withDecimalPoint('طبق نیاز / حداکثر ۵')).toBe('طبق نیاز / حداکثر ۵');
  });
});
