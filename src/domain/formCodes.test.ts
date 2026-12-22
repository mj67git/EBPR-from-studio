import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct } from '../types/bpr';
import { calculateBprPagination } from '../utils/pagination';
import { shamsiDayNumber } from './reportStats';
import { DEFAULT_FORM_CODES, formCodeOf, overridesOf, sanitizeFormCodes, sanitizeSopReference, sopValidity } from './formCodes';

const batch = { ...INITIAL_SEED.batches[0], forms: undefined } as BprProduct;

describe('form codes', () => {
  it('prints the yield form under SOP-022, not SOP-055', () => {
    expect(DEFAULT_FORM_CODES.EFFICIENCY).toBe('TEM-QA-SOP-022/F.11.01');
    const codes = calculateBprPagination(batch).pages.map((p) => p.formCode);
    expect(codes).toContain('TEM-QA-SOP-022/F.11.01');
    expect(codes.some((c) => c.includes('SOP-055'))).toBe(false);
  });

  it('prints the codes a batch was issued with, else the defaults', () => {
    const issued = { ...batch, formCodes: { ...DEFAULT_FORM_CODES, BOM: 'TEM-QA-SOP-022/F.03.02' } };
    const { pages, tocEntries } = calculateBprPagination(issued);
    expect(pages.find((p) => p.pageType === 'BOM_SHEET')?.formCode).toBe('TEM-QA-SOP-022/F.03.02');
    expect(tocEntries.find((e) => e.titleFa === 'فرم بچ شیت')?.formCode).toBe('TEM-QA-SOP-022/F.03.02');
    expect(formCodeOf(batch, 'REQUEST')).toBe('TEM-QA-SOP-022/F.01.00');
    expect(formCodeOf({ formCodes: { REQUEST: '' } }, 'REQUEST')).toBe('TEM-QA-SOP-022/F.01.00');
  });

  it('keeps known keys with plausible codes and stores only the corrections', () => {
    const { codes, problems } = sanitizeFormCodes({ BOM: ' TEM-QA-SOP-022/F.03.05 ', STEPS: 'x', UNKNOWN: 'TEM-1', LABEL: '' });
    expect(codes).toEqual({ BOM: 'TEM-QA-SOP-022/F.03.05' });
    expect(problems).toHaveLength(1);
    expect(sanitizeFormCodes(null).problems).toHaveLength(1);
    expect(overridesOf({ ...DEFAULT_FORM_CODES, BOM: 'TEM-QA-SOP-022/F.03.05' })).toEqual({ BOM: 'TEM-QA-SOP-022/F.03.05' });
  });

  it('warns 90 days before the SOP revision expires', () => {
    const sop = { code: 'TEM-QA-SOP-022.01', validUntilFa: '۱۴۰۸/۰۴/۲۸' };
    const end = shamsiDayNumber(sop.validUntilFa)!;
    expect(sopValidity(sop, end - 91)).toEqual({ daysLeft: 91, warn: false });
    expect(sopValidity(sop, end - 90).warn).toBe(true);
    expect(sopValidity(sop, end + 1)).toEqual({ daysLeft: -1, warn: true });
    expect(sanitizeSopReference({ code: 'TEM-QA-SOP-022.02', validUntilFa: '1411/04/28' }).sop).toEqual({ code: 'TEM-QA-SOP-022.02', validUntilFa: '1411/04/28' });
    expect(sanitizeSopReference({ code: '', validUntilFa: 'x' }).problems).toHaveLength(2);
  });
});
