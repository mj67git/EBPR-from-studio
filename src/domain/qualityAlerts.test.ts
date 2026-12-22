import { describe, expect, it } from 'vitest';
import { DEFAULT_QUALITY_ALERT_DAYS, normalizeQualityAlertDays } from './qualityAlerts';

describe('alert limits of the quality registers', () => {
  it('takes whole days from 1 to 365 for each register', () => {
    expect(normalizeQualityAlertDays({ complaint: 45, changeRequest: '20' })).toEqual({ complaint: 45, changeRequest: 20 });
    expect(normalizeQualityAlertDays({ complaint: 0, changeRequest: 20 })).toBeNull();
    expect(normalizeQualityAlertDays({ complaint: 30 })).toBeNull();
    expect(normalizeQualityAlertDays('x')).toBeNull();
  });

  it('defaults to a month for complaints and requests', () => {
    expect(DEFAULT_QUALITY_ALERT_DAYS).toEqual({ complaint: 30, changeRequest: 30 });
  });
});
