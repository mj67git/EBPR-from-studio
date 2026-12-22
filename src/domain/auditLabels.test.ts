import { describe, expect, it } from 'vitest';
import { actorFa, auditActionFa, isoFa } from './auditLabels';

describe('audit labels', () => {
  it('labels audit actions and dates in Persian, Tehran time', () => {
    expect(auditActionFa('BATCH_QA_REVIEWED')).toBe('تصمیم QA دربارهٔ انحراف / راندمان');
    expect(auditActionFa('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(actorFa('System', 'system')).toBe('سامانه');
    expect(actorFa('مدیر QA', 'qa')).toBe('مدیر QA');
    expect(isoFa('2026-10-28T20:40:00.000Z', true)).toBe('۱۴۰۵/۰۸/۰۷ ۰۰:۱۰');
    expect(isoFa(null)).toBe('—');
  });
});
