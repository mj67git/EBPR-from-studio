import { describe, expect, it } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { BprProduct } from '../types/bpr';
import { applyTrackingPatch } from './batch';
import { applyReturnCheck } from './batchReturn';
import { decideQaReview, isQaReviewPending, needsReprocessIssue, qaReviewDays, qaReviewReasons, withOpenedQaReview } from './qaReview';

const inProduction = { ...INITIAL_SEED.batches.find((b) => b.status === 'IN_PROGRESS')! } as BprProduct;
const regulatory = { name: 'رئیس رگولاتوری', userId: 'u-reg', atIso: '2026-10-28T08:00:00.000Z' };
const manager = { name: 'مدیر QA', userId: 'u-manager' };
const input = { returnDateFa: '۱۴۰۵/۰۸/۰۶', visuallyChecked: true, deviation: null, yieldPercent: 98, yieldStatus: 'IN_RANGE' as const };

describe('QA review of deviations and out-of-range yields', () => {
  it('is opened by a deviation or a yield outside the range, not by a clean return', () => {
    expect(applyReturnCheck(inProduction, input, regulatory).qaReview).toBeUndefined();
    const deviation = applyReturnCheck(inProduction, { ...input, deviation: { formNo: 'D-1', reason: 'دما' } }, regulatory);
    expect(deviation.qaReview).toEqual({ status: 'PENDING', reasons: ['DEVIATION'], requestedAtIso: regulatory.atIso });
    expect(deviation.returnCheck?.byUserId).toBe('u-reg');
    const lowYield = applyReturnCheck(inProduction, { ...input, yieldPercent: 91, yieldStatus: 'BELOW' }, regulatory);
    expect(lowYield.qaReview?.reasons).toEqual(['YIELD']);
    expect(qaReviewReasons({ hasDeviation: true, yieldStatus: 'ABOVE' })).toEqual(['DEVIATION', 'YIELD']);
  });

  it('records the decision with its explanation; the person who recorded the return cannot decide', () => {
    const pending = applyReturnCheck(inProduction, { ...input, yieldPercent: 91, yieldStatus: 'BELOW' }, regulatory);
    const decided = decideQaReview(pending, { decision: 'REPROCESS', note: ' ری‌پروسس طبق روش ' }, manager, '2026-10-30T08:00:00.000Z');
    expect(decided.qaReview).toMatchObject({ status: 'REPROCESS', decidedBy: 'مدیر QA', decidedByUserId: 'u-manager', note: 'ری‌پروسس طبق روش' });
    expect(needsReprocessIssue(decided)).toBe(true);
    expect(qaReviewDays(decided.qaReview)).toBe(2);
    expect(() => decideQaReview(pending, { decision: 'ACCEPTED', note: ' ' }, manager)).toThrow('توضیح');
    expect(() => decideQaReview(pending, { decision: 'MAYBE' as never, note: 'x' }, manager)).toThrow('تصمیم');
    expect(() => decideQaReview(pending, { decision: 'ACCEPTED', note: 'x' }, { name: 'رئیس رگولاتوری', userId: 'u-reg' })).toThrow('تفکیک وظایف');
    expect(decideQaReview(pending, { decision: 'ACCEPTED', note: 'x' }, { name: 'admin', userId: 'u-reg' }, undefined, true).qaReview?.status).toBe('ACCEPTED');
    expect(() => decideQaReview(decided, { decision: 'ACCEPTED', note: 'x' }, manager)).toThrow('منتظر بررسی');
  });

  it('holds archiving until the decision', () => {
    const pending = applyReturnCheck(inProduction, { ...input, deviation: { formNo: 'D-1', reason: 'دما' } }, regulatory);
    expect(() => applyTrackingPatch(pending, { archiveDateFa: '۱۴۰۵/۰۸/۱۰' })).toThrow('تصمیم QA');
    const rejected = decideQaReview(pending, { decision: 'REJECTED', note: 'رد' }, manager);
    expect(applyTrackingPatch(rejected, { archiveDateFa: '۱۴۰۵/۰۸/۱۰' }).status).toBe('ARCHIVED');
  });

  it('opens or drops a review when the deviation is ticked in the reports, but not on archived batches', () => {
    const returned = applyReturnCheck(inProduction, input, regulatory);
    const ticked = applyTrackingPatch(returned, { hasDeviation: true });
    expect(isQaReviewPending(ticked)).toBe(true);
    expect(applyTrackingPatch(ticked, { hasDeviation: false }).qaReview).toBeUndefined();
    const archived = applyTrackingPatch(returned, { archiveDateFa: '۱۴۰۵/۰۸/۱۰' });
    expect(applyTrackingPatch(archived, { hasDeviation: true }).qaReview).toBeUndefined();
    // A decided review stays as it is
    const decided = decideQaReview(ticked, { decision: 'ACCEPTED', note: 'ok' }, manager);
    expect(withOpenedQaReview({ ...decided, hasDeviation: false }).qaReview?.status).toBe('ACCEPTED');
  });
});
