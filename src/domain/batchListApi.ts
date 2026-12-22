import type { BprProduct } from '../types/bpr';
import type { BatchListStatus } from './batchListFilters';

export interface BatchListLine {
  unitId: string;
  substanceCount: number;
  totalBatches: number;
  archivedCount: number;
  deviationCount: number;
  reprocessedCount: number;
}

export interface BatchListSubstance {
  name: string;
  nameEn: string;
  batchSize: string;
  total: number;
  archived: number;
  deviations: number;
  reprocessed: number;
}

export interface BatchListResponse {
  years: string[];
  lines: BatchListLine[];
  substances: BatchListSubstance[];
  quickMatches: Array<Pick<BprProduct, 'id' | 'batchNo' | 'unitId' | 'nameFa'>>;
  quickMatchCount: number;
  statusCounts: Record<BatchListStatus, number>;
  items: BprProduct[];
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
}
