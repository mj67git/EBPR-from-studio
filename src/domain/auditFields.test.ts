import { describe, expect, it } from 'vitest';
import { auditFieldFa, auditValueFa } from './auditFields';

describe('field names in the audit trail', () => {
  it('names the fields of a record in Persian, and keeps what it does not know', () => {
    expect(auditFieldFa('CAPA', 'capaNo')).toBe('شمارهٔ CAPA');
    expect(auditFieldFa('COMPLAINT', 'capaDateFa')).toBe('تاریخ فرم CAPA');
    expect(auditFieldFa('CAPA', 'actions[act-1].status')).toBe('برنامهٔ اقدام (act-1): وضعیت انجام');
    expect(auditFieldFa('USER', 'roles')).toBe('نقش‌ها');
    expect(auditFieldFa('BATCH', 'archiveDateFa')).toBe('تاریخ بایگانی');
    expect(auditFieldFa('MBR', 'content.steps[s1].text')).toBe('content.steps[s1].text');
  });

  it('says the sources of a CAPA in words', () => {
    expect(auditValueFa('CAPA', 'sources', [{ kind: 'MARKET_COMPLAINT', ref: 'CMP-1405-024' }])).toBe('شکایت بازار (CMP-1405-024)');
    expect(auditValueFa('USER', 'roles', ['QA_MANAGER', 'IPQC'])).toBe('مدیر تضمین کیفیت، IPQC');
    expect(auditValueFa('USER', 'isActive', false)).toBe('خیر');
    expect(auditValueFa('BATCH', 'batchNo', 'COT5030106')).toBeNull();
    expect(auditValueFa('CAPA', 'eliminated', 'NO')).toBe('خیر');
    expect(auditValueFa('CAPA', 'status', 'IN_PROGRESS')).toBe('در حال انجام');
    expect(auditValueFa('COMPLAINT', 'meetingVerdict', 'ACCEPTED')).toBe('شکایت وارد است');
    expect(auditFieldFa('CAPA', 'capa')).toBe('مقادیر ثبت‌شده');
  });
});
