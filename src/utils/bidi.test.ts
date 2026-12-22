import { describe, expect, it } from 'vitest';
import { isolatePersianRuns } from './bidi';

describe('isolatePersianRuns', () => {
  it('isolates Persian subscripts inside Latin-led labels', () => {
    expect(isolatePersianRuns('Vآب= 2700 lit')).toBe('V⁨آب⁩= 2700 lit');
    expect(isolatePersianRuns('mاسید استیک= 30-35 kg')).toBe('m⁨اسید استیک⁩= 30-35 kg');
  });

  it('leaves Latin-only and Persian-led text unchanged', () => {
    expect(isolatePersianRuns('T = 85-90 °C')).toBe('T = 85-90 °C');
    expect(isolatePersianRuns('کاغذ فیلتر= ۱۰۰ عدد')).toBe('کاغذ فیلتر= ۱۰۰ عدد');
  });
});
