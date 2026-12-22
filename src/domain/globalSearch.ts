/**
 * Search across the whole app from the header: batch records, products, complaints and change
 * requests, by the numbers and names people type. Results are grouped by kind, best match first.
 */
import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { normalizeSearch, searchTerms, matchesSearch } from '../utils/search';
import { CHANGE_REQUEST_STATUS_FA, ChangeRequest } from './changeRequest';
import { COMPLAINT_STATUS_FA, Complaint } from './complaint';
import { awaitsPrint, type FirstPrints } from './issuance';
import { MBR_STATUS_LABELS_FA } from './mbr';

export type SearchKind = 'BATCH' | 'PRODUCT' | 'COMPLAINT' | 'CHANGE_REQUEST';

export interface SearchHit {
  kind: SearchKind;
  /** Record opened: batch id, MBR id (newest version), complaint id or request id */
  id: string;
  /** Number or name shown first */
  title: string;
  subtitle: string;
  /** Number written in Latin characters, shown left to right */
  ltr: boolean;
}

export interface SearchGroup {
  kind: SearchKind;
  titleFa: string;
  hits: SearchHit[];
  /** Matches before the cut to `perGroup` */
  total: number;
}

export interface SearchSources {
  batches: BprProduct[];
  /** Newest version of each product */
  products: MasterBatchRecord[];
  complaints?: Complaint[];
  changeRequests?: ChangeRequest[];
  /** First print of each batch, to tell an issued batch from one in production; null while not known */
  prints?: FirstPrints | null;
}

const GROUP_TITLES: Record<SearchKind, string> = {
  BATCH: 'بچ‌رکوردها',
  PRODUCT: 'محصولات (MBR)',
  COMPLAINT: 'شکایات مشتری',
  CHANGE_REQUEST: 'درخواست‌های تغییر',
};

const unitFa = (unitId: string) => PRODUCTION_UNITS.find((u) => u.id === unitId)?.nameFa ?? '';
const join = (...parts: Array<string | undefined>) => parts.filter(Boolean).join('، ');

/** 0 for the number typed in full, 1 for its start, 2 for any other match */
function rank(query: string, key: string): number {
  const k = normalizeSearch(key);
  return k === query ? 0 : k.startsWith(query) ? 1 : 2;
}

interface Candidate {
  hit: SearchHit;
  /** Values searched */
  values: unknown[];
  /** The record's own number, ranked against the whole query */
  key: string;
}

function group(kind: SearchKind, query: string, candidates: Candidate[], perGroup: number): SearchGroup | null {
  const terms = searchTerms(query);
  const whole = normalizeSearch(query);
  const found = candidates
    .filter((c) => matchesSearch(terms, c.values))
    .map((c, i) => ({ c, r: rank(whole, c.key), i }))
    .sort((a, b) => a.r - b.r || a.i - b.i);
  if (found.length === 0) return null;
  return { kind, titleFa: GROUP_TITLES[kind], hits: found.slice(0, perGroup).map((f) => f.c.hit), total: found.length };
}

/** Groups of matches in a fixed order; an empty query finds nothing */
export function searchEverything(query: string, sources: SearchSources, perGroup = 5): SearchGroup[] {
  if (searchTerms(query).length === 0) return [];
  const batchStatusFa = (b: BprProduct) =>
    b.status === 'ARCHIVED'
      ? 'بایگانی'
      : b.status === 'COMPLETED_RETURNED'
        ? 'برگشت از تولید'
        : awaitsPrint(b, sources.prints ?? null)
          ? 'منتظر چاپ'
          : 'در تولید';

  const groups = [
    group(
      'BATCH',
      query,
      sources.batches
        .filter((b) => !b.isSpecimen)
        .map((b) => ({
          key: b.batchNo,
          values: [b.batchNo, b.nameFa, b.nameEn, b.code],
          hit: { kind: 'BATCH' as const, id: b.id, title: b.batchNo, subtitle: join(b.nameFa, unitFa(b.unitId), batchStatusFa(b)), ltr: true },
        })),
      perGroup
    ),
    group(
      'PRODUCT',
      query,
      sources.products.map((m) => ({
        key: m.code,
        values: [m.code, m.nameFa, m.nameEn],
        hit: {
          kind: 'PRODUCT' as const,
          id: m.id,
          title: m.nameFa || m.code,
          subtitle: join(`${m.code} v${m.version}`, unitFa(m.unitId), MBR_STATUS_LABELS_FA[m.status]),
          ltr: false,
        },
      })),
      perGroup
    ),
    group(
      'COMPLAINT',
      query,
      (sources.complaints ?? []).map((c) => ({
        key: c.complaintNo,
        values: [c.complaintNo, c.complainant, c.batchNo, c.productName, c.customerLetterNo, c.internalFormNo, c.replyLetterNo],
        hit: {
          kind: 'COMPLAINT' as const,
          id: c.id,
          title: c.complaintNo,
          subtitle: join(c.complainant, c.productName, COMPLAINT_STATUS_FA[c.status]),
          ltr: true,
        },
      })),
      perGroup
    ),
    group(
      'CHANGE_REQUEST',
      query,
      (sources.changeRequests ?? []).map((r) => ({
        key: r.requestNo,
        values: [r.requestNo, r.documentName, r.documentCode, r.requestingUnit, r.reason],
        hit: {
          kind: 'CHANGE_REQUEST' as const,
          id: r.id,
          title: r.requestNo,
          subtitle: join(r.documentName, r.requestingUnit, CHANGE_REQUEST_STATUS_FA[r.status]),
          ltr: true,
        },
      })),
      perGroup
    ),
  ];
  return groups.filter((g): g is SearchGroup => g !== null);
}
