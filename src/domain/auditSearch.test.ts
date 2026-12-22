import { describe, expect, it } from 'vitest';
import { auditRecordIds, auditTimeRange } from './auditSearch';

const records = {
  batches: [
    { id: 'b1', batchNo: 'TB1405' },
    { id: 'b2', batchNo: 'TB1406' },
  ],
  mbrs: [
    { id: 'm1', code: 'TAB-01', version: 1 },
    { id: 'm2', code: 'TAB-01', version: 2 },
  ],
  changeRequests: [{ id: 'c1', requestNo: 'CR-1405-001' }],
  complaints: [{ id: 'k1', complaintNo: 'CMP-1405-001' }],
};

describe('auditRecordIds', () => {
  it('finds a batch by its number in any case or digit script', () => {
    expect(auditRecordIds('tb۱۴۰۵', records)).toEqual(['b1']);
  });

  it('finds every version of an MBR code, or one version', () => {
    expect(auditRecordIds('TAB-01', records)).toEqual(['m1', 'm2']);
    expect(auditRecordIds('tab-01 v2', records)).toEqual(['m2']);
  });

  it('finds change requests and complaints by number', () => {
    expect(auditRecordIds('CR-1405-001', records)).toEqual(['c1']);
    expect(auditRecordIds(' cmp-۱۴۰۵-۰۰۱ ', records)).toEqual(['k1']);
  });

  it('needs the whole number, and returns nothing for an unknown or empty one', () => {
    expect(auditRecordIds('TB14', records)).toEqual([]);
    expect(auditRecordIds('', records)).toEqual([]);
  });
});

describe('auditTimeRange', () => {
  it('bounds the days in Tehran time', () => {
    // 1405/01/01 is 21 March 2026; Tehran midnight is 20:30 UTC the evening before
    expect(auditTimeRange('۱۴۰۵/۰۱/۰۱', '1405/01/01')).toEqual({
      from: '2026-03-20T20:30:00.000Z',
      to: '2026-03-21T20:30:00.000Z',
    });
  });

  it('leaves a missing or unreadable side open', () => {
    expect(auditTimeRange(undefined, '')).toEqual({ from: undefined, to: undefined });
    expect(auditTimeRange('1405/13/40').from).toBeUndefined();
  });
});
