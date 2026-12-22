import type { BprProduct } from '../types/bpr';
import { awaitsArchive } from './batch';
import { isQaReviewPending } from './qaReview';

export type BatchListStatus = 'ALL' | 'IN_PROGRESS' | 'COMPLETED_RETURNED' | 'AWAITING_ARCHIVE' | 'ARCHIVED' | 'DEVIATION' | 'REPROCESSED' | 'BLENDED' | 'YIELD_OUT' | 'QA_PENDING';

/** Shared by the register and its server-side pagination, so counts and rows agree. */
export const BATCH_LIST_FILTERS: Array<{ id: BatchListStatus; label: string; tone: string; test: (p: BprProduct) => boolean }> = [
  { id: 'ALL', label: 'همه', tone: 'text-slate-900', test: () => true },
  { id: 'IN_PROGRESS', label: 'جاری', tone: 'text-brand-800', test: (p) => p.status === 'IN_PROGRESS' },
  { id: 'COMPLETED_RETURNED', label: 'برگشتی', tone: 'text-emerald-900', test: (p) => Boolean(p.returnDateFa) || p.status === 'COMPLETED_RETURNED' },
  { id: 'AWAITING_ARCHIVE', label: 'منتظر بایگانی', tone: 'text-amber-900', test: (p) => awaitsArchive(p) },
  { id: 'ARCHIVED', label: 'بایگانی', tone: 'text-emerald-800', test: (p) => Boolean(p.archiveDateFa) || p.status === 'ARCHIVED' },
  { id: 'DEVIATION', label: 'انحراف', tone: 'text-amber-900', test: (p) => p.hasDeviation },
  { id: 'REPROCESSED', label: 'ری‌پروسس', tone: 'text-brand-800', test: (p) => Boolean(p.isReprocessed || p.isReprocessBatch) },
  { id: 'BLENDED', label: 'مخلوطی', tone: 'text-brand-800', test: (p) => Boolean(p.isBlendBatch) },
  { id: 'YIELD_OUT', label: 'راندمان خارج از محدوده', tone: 'text-amber-900', test: (p) => p.yieldStatus === 'BELOW' || p.yieldStatus === 'ABOVE' },
  { id: 'QA_PENDING', label: 'منتظر بررسی QA', tone: 'text-amber-900', test: (p) => isQaReviewPending(p) },
];
