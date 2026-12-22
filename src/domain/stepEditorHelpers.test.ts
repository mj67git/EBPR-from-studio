import { describe, expect, it } from 'vitest';
import type { ManufacturingStep } from '../types/bpr';
import {
  analyzeStepParamReferences,
  clampSplitPct,
  DEFAULT_EDITOR_SPLIT_PCT,
  extractStepSections,
  filterManufacturingSteps,
  MAX_EDITOR_SPLIT_PCT,
  MIN_EDITOR_SPLIT_PCT,
} from './stepEditorHelpers';

const makeStep = (id: string, overrides: Partial<ManufacturingStep> = {}): ManufacturingStep => ({
  id,
  equipmentName: 'راکتور R11',
  operationDescription: 'شارژ حلال به مقدار {v(R11)} لیتر در دمای {T}',
  measurements: [
    {
      id: 'm1',
      resultPrompt: 'v(R11) = ........',
      finalAdjustment: '50 lit',
      parameter: { label: 'v(R11)', target: 50, unit: 'lit', scaling: 'PROPORTIONAL', decimals: 0, critical: false },
    },
    {
      id: 'm2',
      resultPrompt: 'T = ........',
      finalAdjustment: '60 - 65 °C',
      parameter: { label: 'T', min: 60, max: 65, unit: '°C', scaling: 'FIXED', decimals: 0, critical: false },
    },
    {
      id: 'm3',
      resultPrompt: 'pH = ........',
      finalAdjustment: '7',
      parameter: { label: 'pH', target: 7, unit: '', scaling: 'FIXED', decimals: 1, critical: false },
    },
  ],
  ...overrides,
});

describe('clampSplitPct', () => {
  it('clamps out-of-range values and falls back on non-finite input', () => {
    expect(clampSplitPct(10)).toBe(MIN_EDITOR_SPLIT_PCT);
    expect(clampSplitPct(90)).toBe(MAX_EDITOR_SPLIT_PCT);
    expect(clampSplitPct(48.34)).toBe(48.3);
    expect(clampSplitPct(Number.NaN)).toBe(DEFAULT_EDITOR_SPLIT_PCT);
  });
});

describe('analyzeStepParamReferences', () => {
  it('identifies used, unused, and broken parameter references', () => {
    const step = makeStep('s1', {
      operationDescription: 'حجم {v(R11)} و فشار {P_unknown} و دوباره {P_unknown}',
    });
    const res = analyzeStepParamReferences(step);
    expect(res.tokens).toEqual([
      { label: 'v(R11)', used: true, valueHint: '50 lit' },
      { label: 'T', used: false, valueHint: '60 تا 65 °C' },
      { label: 'pH', used: false, valueHint: '7' },
    ]);
    expect(res.broken).toEqual(['P_unknown']);
  });

  it('ignores subscript/superscript markup while catching real broken parameter labels', () => {
    const step = makeStep('s2', {
      operationDescription: 'افزودن H_{2}O به حجم {v(R11)} و دمای {T}',
    });
    const res = analyzeStepParamReferences(step);
    expect(res.broken).toEqual([]);
    expect(res.tokens.find((t) => t.label === 'v(R11)')?.used).toBe(true);
    expect(res.tokens.find((t) => t.label === 'T')?.used).toBe(true);
  });
});

describe('extractStepSections', () => {
  it('returns only steps with non-empty Persian section titles and preserves their index', () => {
    const steps = [
      makeStep('s1', { sectionTitleFa: 'سنتز مرحله اول', sectionTitleEn: 'Stage 1' }),
      makeStep('s2'),
      makeStep('s3', { sectionTitleFa: '   ' }),
      makeStep('s4', { sectionTitleFa: 'کریستالیزاسیون' }),
    ];
    expect(extractStepSections(steps)).toEqual([
      { idx: 0, stepId: 's1', titleFa: 'سنتز مرحله اول', titleEn: 'Stage 1' },
      { idx: 3, stepId: 's4', titleFa: 'کریستالیزاسیون', titleEn: undefined },
    ]);
  });
});

describe('filterManufacturingSteps', () => {
  const steps = [
    makeStep('s1', { equipmentName: 'راکتور R11', operationDescription: 'شارژ تولوئن' }),
    makeStep('s2', { equipmentName: 'فیلتر F02', operationDescription: 'صاف‌کردن محلول گرم' }),
    makeStep('s3', { equipmentName: 'خشک‌کن D01', operationDescription: 'خشک‌کردن در ۸۵ درجه' }),
  ];

  it('filters by Arabic/Persian normalized text and preserves real document indices', () => {
    expect(filterManufacturingSteps(steps, 'تولوئن', new Set(), false).map((e) => e.idx)).toEqual([0]);
    expect(filterManufacturingSteps(steps, 'فيلتر', new Set(), false).map((e) => e.idx)).toEqual([1]);
    expect(filterManufacturingSteps(steps, '85', new Set(), false).map((e) => e.idx)).toEqual([2]);
  });

  it('combines problem-only filter with query filter', () => {
    const problems = new Set([1, 2]);
    expect(filterManufacturingSteps(steps, '', problems, true).map((e) => e.idx)).toEqual([1, 2]);
    expect(filterManufacturingSteps(steps, 'خشک', problems, true).map((e) => e.idx)).toEqual([2]);
  });
});
