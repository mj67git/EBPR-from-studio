import { PRODUCTION_UNITS } from '../../src/data/mockProducts';
import { batchListYears, batchesOfYear, lineSummaries, substanceRows } from '../../src/domain/batchList';
import { BATCH_LIST_FILTERS, type BatchListStatus } from '../../src/domain/batchListFilters';
import type { BatchListResponse } from '../../src/domain/batchListApi';
import { getTodayJalaliParts } from '../../src/utils/shamsiDate';
import { matchesSearch, searchTerms } from '../../src/utils/search';
import { parseSort, sortRows } from '../../src/utils/tableSort';
import type { BprProduct } from '../../src/types/bpr';
import type { Queryable } from '../db/pool';

interface BatchListQuery {
  units: string[];
  year: string;
  line: string;
  product: string;
  status: BatchListStatus;
  search: string;
  sort: string;
  page: number;
  pageSize: number;
}

const META_FIELDS = [
  'id', 'unitId', 'nameFa', 'nameEn', 'batchNo', 'batchSize', 'shamsiYear', 'issueDateFa',
  'returnDateFa', 'archiveDateFa', 'status', 'hasDeviation', 'isReprocessed',
  'isReprocessBatch', 'isBlendBatch', 'yieldStatus', 'qaReview', 'destruction',
] as const;
const JSON_FIELDS = new Set(['hasDeviation', 'isReprocessed', 'isReprocessBatch', 'isBlendBatch', 'qaReview', 'destruction']);

const sortValues: Record<string, (b: BprProduct) => unknown> = {
  batch: (b) => b.batchNo,
  size: (b) => b.batchSize,
  issued: (b) => b.issueDateFa,
  returned: (b) => b.returnDateFa,
  archived: (b) => b.archiveDateFa,
  deviation: (b) => b.hasDeviation ? 1 : 0,
  reprocess: (b) => b.isReprocessed || b.isReprocessBatch ? 1 : 0,
};

/** Concurrent readers of the same division share one database scan; nothing is cached after it resolves. */
const pendingMetadata = new WeakMap<Queryable, Map<string, Promise<BprProduct[]>>>();

function metadata(db: Queryable, units: string[]): Promise<BprProduct[]> {
  let pending = pendingMetadata.get(db);
  if (!pending) {
    pending = new Map();
    pendingMetadata.set(db, pending);
  }
  const key = [...units].sort().join(',');
  const existing = pending.get(key);
  if (existing) return existing;
  const load = db.query<{ meta: BprProduct }>(
    `SELECT jsonb_build_object(${META_FIELDS.map((field) => `'${field}', ${field === 'id' ? 'id' : field === 'batchNo' ? 'batch_no' : field === 'status' ? 'status' : `summary${JSON_FIELDS.has(field) ? '->' : '->>'}'${field}'`}`).join(', ')}) AS meta
       FROM batches WHERE summary->>'unitId' = ANY($1)
       ORDER BY created_at DESC, id`,
    [units]
  ).then(({ rows }) => rows.map((row) => row.meta)).finally(() => pending!.delete(key));
  pending.set(key, load);
  return load;
}

/** Read only the fields used for facets and sorting; load complete summaries for one page. */
export async function batchListPage(db: Queryable, query: BatchListQuery): Promise<BatchListResponse> {
  const all = await metadata(db, query.units);
  const currentYear = getTodayJalaliParts().jy;
  const years = batchListYears(all, currentYear);
  const inYear = batchesOfYear(all, query.year, currentYear);
  const units = PRODUCTION_UNITS.filter((unit) => query.units.includes(unit.id));
  const lineGroups = lineSummaries(inYear, units);
  const lines = lineGroups.map((line) => ({
    unitId: line.unit.id,
    substanceCount: line.substanceCount,
    totalBatches: line.totalBatches,
    archivedCount: line.archivedCount,
    deviationCount: line.deviationCount,
    reprocessedCount: line.reprocessedCount,
  }));
  const line = lineGroups.find((item) => item.unit.id === query.line);
  const substances = line ? substanceRows(line).map((row) => ({
    name: row.name,
    nameEn: row.latest?.nameEn ?? '',
    batchSize: row.latest?.batchSize ?? '',
    total: row.batches.length,
    archived: row.archived,
    deviations: row.deviations,
    reprocessed: row.reprocessed,
  })) : [];
  const quick = searchTerms(query.search).length ? inYear.filter((b) => matchesSearch(query.search, [b.batchNo])) : [];
  const searched = inYear.filter((b) => b.unitId === query.line && b.nameFa === query.product && matchesSearch(query.search, [b.batchNo, b.nameFa]));
  const statusCounts = Object.fromEntries(BATCH_LIST_FILTERS.map((f) => [f.id, searched.filter(f.test).length])) as Record<BatchListStatus, number>;
  const filtered = searched.filter(BATCH_LIST_FILTERS.find((f) => f.id === query.status)!.test);
  const sort = parseSort(query.sort, Object.keys(sortValues));
  const sorted = sort ? sortRows(filtered, sortValues[sort.key], sort.dir) : filtered;
  const pageCount = Math.max(1, Math.ceil(sorted.length / query.pageSize));
  const page = Math.min(query.page, pageCount);
  const ids = sorted.slice((page - 1) * query.pageSize, page * query.pageSize).map((b) => b.id);
  const { rows: summaries } = ids.length ? await db.query<{ id: string; summary: BprProduct; row_version: number }>(
    'SELECT id, summary, row_version FROM batches WHERE id = ANY($1)', [ids]
  ) : { rows: [] };
  const byId = new Map(summaries.map((b) => [b.id, { ...b.summary, rowVersion: b.row_version, summary: true as const }]));
  return {
    years, lines, substances,
    quickMatches: quick.slice(0, 10).map(({ id, batchNo, unitId, nameFa }) => ({ id, batchNo, unitId, nameFa })),
    quickMatchCount: quick.length, statusCounts,
    items: ids.map((id) => byId.get(id)!).filter(Boolean), page, pageCount, total: filtered.length, pageSize: query.pageSize,
  };
}
