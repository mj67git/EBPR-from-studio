import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import type { ChangeRequest } from './changeRequest';
import type { Complaint } from './complaint';

/**
 * The records of some production lines: what the app shows a user of both divisions (API and
 * finished products) who chose one of them in the header. Only what is shown is narrowed; the
 * user's permissions and the server do not change. Records not tied to a line belong where the
 * server puts them (server/auth/divisions.ts): a complaint goes with its batch's line, a change
 * request with its product's line or the line its requesting unit names, and either without a
 * line with the API division.
 */
export interface LineRecords {
  mbrs: MasterBatchRecord[];
  batches: BprProduct[];
  complaints: Complaint[];
  changeRequests: ChangeRequest[];
}

/** Lines of the API division, where every unlinked record belongs */
const API_UNITS = new Set(PRODUCTION_UNITS.filter((u) => u.division === 'API').map((u) => u.id as string));
const UNIT_ID_BY_NAME_FA = new Map(PRODUCTION_UNITS.map((u) => [u.nameFa, u.id as string]));

export function recordsOfUnits<T extends LineRecords>(records: T, unitIds: readonly string[]): T {
  const units = new Set(unitIds);
  const unlinkedShown = [...units].some((u) => API_UNITS.has(u));
  const mbrs = records.mbrs.filter((m) => units.has(m.unitId));
  const batches = records.batches.filter((b) => units.has(b.unitId));
  const batchUnit = new Map(records.batches.map((b) => [b.id, b.unitId as string]));
  const productUnit = new Map(records.mbrs.map((m) => [m.productId, m.unitId as string]));
  const shown = (unit: string | undefined) => (unit ? units.has(unit) : unlinkedShown);
  return {
    ...records,
    mbrs,
    batches,
    complaints: records.complaints.filter((c) => shown(c.batchId ? batchUnit.get(c.batchId) : undefined)),
    changeRequests: records.changeRequests.filter((r) => {
      const product = r.productId ?? r.createdProductId;
      const named = r.requestingUnit ? UNIT_ID_BY_NAME_FA.get(r.requestingUnit.trim()) : undefined;
      return shown((product && productUnit.get(product)) || named);
    }),
  };
}
