import { describe, expect, it } from 'vitest';
import { diffDocuments } from './diff';

describe('diffDocuments', () => {
  it('records changed scalar fields with old and new values', () => {
    expect(diffDocuments({ a: 1, b: 'x' }, { a: 2, b: 'x' })).toEqual([{ path: 'a', before: 1, after: 2 }]);
  });

  it('does not take the order of an object’s keys for a change (the database reorders them)', () => {
    const stored = { sources: [{ ref: 'CMP-1', kind: 'MARKET_COMPLAINT' }] };
    const sent = { sources: [{ kind: 'MARKET_COMPLAINT', ref: 'CMP-1' }] };
    expect(diffDocuments(stored, sent)).toEqual([]);
    expect(diffDocuments(stored, { sources: [{ kind: 'MARKET_COMPLAINT', ref: 'CMP-2' }] })).toEqual([
      { path: 'sources', before: stored.sources, after: [{ kind: 'MARKET_COMPLAINT', ref: 'CMP-2' }] },
    ]);
  });

  it('matches array items by id', () => {
    const before = { rows: [{ id: 'r1', amount: '10' }, { id: 'r2', amount: '5' }] };
    const after = { rows: [{ id: 'r1', amount: '12' }, { id: 'r3', amount: '1' }] };
    expect(diffDocuments(before, after)).toEqual([
      { path: 'rows[r2]', kind: 'removed', before: { id: 'r2', amount: '5' } },
      { path: 'rows[r1].amount', before: '10', after: '12' },
      { path: 'rows[r3]', kind: 'added', after: { id: 'r3', amount: '1' } },
    ]);
  });

  it('detects reordering', () => {
    const a = { rows: [{ id: 'x' }, { id: 'y' }] };
    const b = { rows: [{ id: 'y' }, { id: 'x' }] };
    expect(diffDocuments(a, b)).toEqual([{ path: 'rows', kind: 'reordered' }]);
  });
});
