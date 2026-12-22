import { describe, expect, it } from 'vitest';
import { changeRequestFieldErrors, sanitizeChangeRequestFields, changeRequestNextStep } from './changeRequest';

const input = (overrides: Record<string, unknown> = {}) => ({
  formDate: '1405/08/01',
  requestType: 'CHANGE',
  requestingUnit: 'تولید',
  productId: 'p-1',
  documentName: 'بچ رکورد نمونه',
  documentCode: 'TAB-01',
  reason: 'به‌روزرسانی روش',
  ...overrides,
});

describe('change request field errors', () => {
  it('lists every problem at once, in the order of the form', () => {
    const errors = changeRequestFieldErrors(input({ requestingUnit: '', productId: '', documentName: ' ', reason: '' }));
    expect(Object.keys(errors)).toEqual(['requestingUnit', 'productId', 'documentName', 'reason']);
  });

  it('needs no product for a new product', () => {
    expect(changeRequestFieldErrors(input({ requestType: 'CREATE', productId: undefined }))).toEqual({});
  });

  it('rejects an unreadable date and an unknown type', () => {
    expect(Object.keys(changeRequestFieldErrors(input({ formDate: '1405/13/01', requestType: 'X' })))).toEqual(['formDate', 'requestType']);
  });

  it('makes the sanitizer throw the first problem', () => {
    expect(() => sanitizeChangeRequestFields(input({ requestingUnit: '', reason: '' }))).toThrow(/واحد درخواست‌کننده/);
    expect(sanitizeChangeRequestFields(input()).productId).toBe('p-1');
    expect(sanitizeChangeRequestFields(input({ requestType: 'CREATE' })).productId).toBeUndefined();
  });
});

describe('next step of a change request', () => {
  const r = (status: string, qaDecision: string, requestType: string, mbrVersion?: number) =>
    changeRequestNextStep({ status, qaDecision, requestType, mbrVersion } as never)?.id ?? null;
  it('waits for the QA decision, then the version or product, then its approval', () => {
    expect(r('OPEN', 'PENDING', 'CHANGE')).toBe('DECIDE');
    expect(r('OPEN', 'MEETING', 'CHANGE')).toBe('DECIDE');
    expect(r('OPEN', 'APPROVED', 'CHANGE')).toBe('OPEN_VERSION');
    expect(r('OPEN', 'APPROVED', 'CREATE')).toBe('CREATE_PRODUCT');
    expect(r('OPEN', 'APPROVED', 'RENEW')).toBe('RECORD_DONE');
    expect(r('IN_PROGRESS', 'APPROVED', 'CHANGE', 3)).toBe('APPROVE_VERSION');
    expect(changeRequestNextStep({ status: 'IN_PROGRESS', qaDecision: 'APPROVED', requestType: 'CHANGE', mbrVersion: 3 })!.titleFa).toBe('تکمیل و تأیید نسخهٔ ۳');
  });
  it('has nothing left once closed', () => {
    for (const st of ['COMPLETED', 'REJECTED', 'CANCELLED']) expect(r(st, 'APPROVED', 'CHANGE')).toBeNull();
  });
});
