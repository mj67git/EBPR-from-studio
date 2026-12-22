import { describe, expect, it } from 'vitest';
import type { AppView } from '../components/AppHeader';
import { pageSection } from './sections';
import { initialPlace, type Place } from './navigation';

const all = () => true;
const placeOf = (view: AppView, extra: Partial<Place> = {}): Place => ({ ...initialPlace(view, null), ...extra });
const labels = (s: ReturnType<typeof pageSection>) => s?.pages.map((p) => `${p.current ? '*' : ''}${p.label}`);

describe('pageSection', () => {
  it('names the quality section and its two registers, the open one marked', () => {
    const s = pageSection(placeOf('COMPLAINTS'), all);
    expect(s?.label).toBe('کیفیت');
    expect(labels(s)).toEqual(['*شکایات مشتری', 'درخواست‌های تغییر']);
  });

  it('lists each report tab as its own page', () => {
    const s = pageSection(placeOf('STATISTICS_DASHBOARD', { reportsTab: 'CHANGES' }), all);
    expect(s?.label).toBe('گزارش‌ها');
    expect(labels(s)).toEqual(['پایش و نگهداری بچ‌رکوردها', '*تغییرات بچ‌رکوردها']);
    expect(s?.pages[0]).toMatchObject({ view: 'STATISTICS_DASHBOARD', reportsTab: 'MONITOR' });
  });

  it('leaves out the pages the account may not open', () => {
    const noImport = (v: AppView) => v !== 'IMPORT';
    expect(labels(pageSection(placeOf('BATCH_LIST'), noImport))).toEqual(['میز کار بچ و MBR', '*فهرست بچ‌ها']);
  });

  it('puts the Word import with the batch records, and the administrator pages together', () => {
    expect(pageSection(placeOf('IMPORT'), all)?.label).toBe('بچ‌رکوردها');
    expect(labels(pageSection(placeOf('IMPORT'), all))).toEqual(['میز کار بچ و MBR', 'فهرست بچ‌ها', '*ورود بچ‌رکورد از Word']);
    const s = pageSection(placeOf('AUDIT'), all);
    expect(s?.label).toBe('مدیریت');
    expect(labels(s)).toEqual(['کاربران و نقش‌ها', 'تنظیمات سامانه', '*سابقهٔ ممیزی']);
  });

  it('has no section for the top-level pages, nor for a section with only the page itself', () => {
    expect(pageSection(placeOf('DASHBOARD'), all)).toBeNull();
    expect(pageSection(placeOf('UNITS_PORTAL'), all)).toBeNull();
    // An auditor sees the audit trail but neither users nor settings
    expect(pageSection(placeOf('AUDIT'), (v) => v !== 'USERS' && v !== 'SETTINGS')).toBeNull();
  });
});
