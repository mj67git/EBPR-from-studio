import { describe, expect, it } from 'vitest';
import { auditDetailsText, auditWorkbook } from './auditXlsx';
import { buildXlsx } from './xlsx';

describe('audit trail workbook', () => {
  it('writes what changed as field: before ← after', () => {
    expect(auditDetailsText({ changes: [{ path: 'batchSize', before: '100 kg', after: '120 kg' }], reason: 'x' })).toBe('batchSize: 100 kg ← 120 kg | reason: x');
    expect(auditDetailsText({ changes: [{ path: 'steps', kind: 'reordered' }] })).toBe('steps: جابه‌جایی');
    expect(auditDetailsText(null)).toBe('');
  });

  it('lists the entries with the filters they were chosen by', () => {
    const book = auditWorkbook({
      entries: [{ id: '7', at: '2026-11-01T08:00:00Z', userId: 'u', username: 'qa', fullName: 'QA', action: 'LOGIN', entityType: 'USER', entityId: 'u', reason: null, details: null, ip: null }],
      filters: 'همهٔ رکوردها',
      preparedAt: '1405/08/11',
      truncated: true,
      actionFa: () => 'ورود',
      entityFa: () => 'کاربر',
      recordName: () => 'qa',
      timeFa: () => '1405/08/10 11:30',
    });
    expect(book.sheets[0].tables[0].rows[0]).toEqual(['7', '1405/08/10 11:30', 'QA', 'qa', 'ورود', 'کاربر', 'qa', '', '']);
    expect(book.sheets[0].subtitle).toContain('تنها جدیدترین‌ها');
    expect(buildXlsx(book).byteLength).toBeGreaterThan(1000);
  });
});
