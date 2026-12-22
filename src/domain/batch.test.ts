import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import { applyHeaderPatch, applyTrackingPatch, awaitsArchive } from './batch';
import { MbrWorkflowError } from './mbr';
import { BprProduct } from '../types/bpr';

const inProgress = INITIAL_SEED.batches.find((b) => b.status === 'IN_PROGRESS')!;
const archived = INITIAL_SEED.batches.find((b) => b.status === 'ARCHIVED')!;

describe('applyHeaderPatch', () => {
  it('ignores fields outside the header whitelist (recipe stays frozen)', () => {
    const next = applyHeaderPatch(
      inProgress,
      { batchSize: '350 kg', bomItems: [], status: 'ARCHIVED' },
      INITIAL_SEED.batches
    );
    expect(next.batchSize).toBe('350 kg');
    expect(next.bomItems).toBe(inProgress.bomItems);
    expect(next.status).toBe('IN_PROGRESS');
  });

  it('rejects duplicate batch numbers and edits after return', () => {
    expect(() => applyHeaderPatch(inProgress, { batchNo: archived.batchNo }, INITIAL_SEED.batches)).toThrow(
      MbrWorkflowError
    );
    expect(() => applyHeaderPatch(archived, { batchSize: '1 kg' }, INITIAL_SEED.batches)).toThrow(MbrWorkflowError);
  });
});

describe('applyTrackingPatch', () => {
  it('derives status from return and archive dates', () => {
    const returned = applyTrackingPatch(inProgress, { returnDateFa: '۱۴۰۵/۰۴/۰۱' });
    expect(returned.status).toBe('COMPLETED_RETURNED');
    const done = applyTrackingPatch(returned, { archiveDateFa: '۱۴۰۵/۰۴/۱۰' });
    expect(done.status).toBe('ARCHIVED');
    expect(applyTrackingPatch(done, { archiveDateFa: '', returnDateFa: '' }).status).toBe('IN_PROGRESS');
  });

  it('refuses archiving a batch that never returned', () => {
    expect(() => applyTrackingPatch(inProgress, { archiveDateFa: '۱۴۰۵/۰۴/۱۰', returnDateFa: '' })).toThrow(
      MbrWorkflowError
    );
  });
});

describe('awaitsArchive', () => {
  const base = { ...(JSON.parse(JSON.stringify(INITIAL_SEED)).batches[0] as BprProduct), status: 'COMPLETED_RETURNED' as const, returnDateFa: '۱۴۰۵/۰۸/۰۱', qaReview: undefined, destruction: undefined };
  it('is a returned record whose QA decision, if one was asked, is made and carried out', () => {
    expect(awaitsArchive(base)).toBe(true);
    expect(awaitsArchive({ ...base, qaReview: { status: 'ACCEPTED', reasons: [], requestedAtIso: '', decidedAtIso: '' } })).toBe(true);
    expect(awaitsArchive({ ...base, qaReview: { status: 'PENDING', reasons: [], requestedAtIso: '' } })).toBe(false);
    expect(awaitsArchive({ ...base, qaReview: { status: 'REPROCESS', reasons: [], requestedAtIso: '', decidedAtIso: '' } })).toBe(false);
    expect(awaitsArchive({ ...base, qaReview: { status: 'REPROCESS', reasons: [], requestedAtIso: '', decidedAtIso: '', reprocessBatchNo: 'X.1' } })).toBe(true);
    expect(awaitsArchive({ ...base, status: 'IN_PROGRESS' })).toBe(false);
    expect(awaitsArchive({ ...base, status: 'ARCHIVED', archiveDateFa: '۱۴۰۵/۰۸/۰۲' })).toBe(false);
  });
});
