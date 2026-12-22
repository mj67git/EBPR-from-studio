import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { BprProduct, ProductionUnitInfo } from '../types/bpr';
import { toEnglishDigits } from '../utils/shamsiDate';

/** Figures of the batch list (BprStatisticsDashboard): the year filter, the lines table and the substances table */

const isArchived = (b: BprProduct) => b.status === 'ARCHIVED' || !!b.archiveDateFa;
const isReprocessed = (b: BprProduct) => !!(b.isReprocessed || b.isReprocessBatch);

/**
 * Shamsi year of a batch in the batch list: its recorded year, else the year of its issue date;
 * a batch with neither (or an unreadable date) counts in the current year, so it is not hidden
 */
export function batchListYear(b: BprProduct, currentYear: number): string {
  if (b.shamsiYear) return b.shamsiYear;
  const yr = toEnglishDigits(b.issueDateFa ?? '').slice(0, 4);
  return /^\d{4}$/.test(yr) ? yr : String(currentYear);
}

/** Years of the year filter, newest first: the current year and the year of every batch */
export function batchListYears(batches: BprProduct[], currentYear: number): string[] {
  const years = new Set<string>([String(currentYear)]);
  for (const b of batches) years.add(batchListYear(b, currentYear));
  return Array.from(years).sort().reverse();
}

/** Batches of one year ('ALL' for every year), by the same year as the filter lists */
export function batchesOfYear(batches: BprProduct[], year: string, currentYear: number): BprProduct[] {
  if (year === 'ALL') return batches;
  return batches.filter((b) => batchListYear(b, currentYear) === year);
}

export interface LineSummary {
  unit: ProductionUnitInfo;
  batches: BprProduct[];
  /** Product names (nameFa) in the order their first batch appears */
  substances: string[];
  substanceCount: number;
  totalBatches: number;
  archivedCount: number;
  deviationCount: number;
  reprocessedCount: number;
}

/** One row per production line (`units`: the user's), in PRODUCTION_UNITS order */
export function lineSummaries(batches: BprProduct[], units: ProductionUnitInfo[] = PRODUCTION_UNITS): LineSummary[] {
  return units.map((unit) => {
    const unitBatches = batches.filter((p) => p.unitId === unit.id);
    const substances = Array.from(new Set(unitBatches.map((p) => p.nameFa)));
    return {
      unit,
      batches: unitBatches,
      substances,
      substanceCount: substances.length,
      totalBatches: unitBatches.length,
      archivedCount: unitBatches.filter(isArchived).length,
      deviationCount: unitBatches.filter((p) => p.hasDeviation).length,
      reprocessedCount: unitBatches.filter(isReprocessed).length,
    };
  });
}

export interface SubstanceRow {
  name: string;
  batches: BprProduct[];
  archived: number;
  deviations: number;
  reprocessed: number;
  /** First batch of the product in the list; its English name and batch size are shown */
  latest: BprProduct | undefined;
}

/** One row per product of a line, grouped by its Persian name */
export function substanceRows(line: LineSummary): SubstanceRow[] {
  return line.substances.map((name) => {
    const batches = line.batches.filter((b) => b.nameFa === name);
    return {
      name,
      batches,
      archived: batches.filter(isArchived).length,
      deviations: batches.filter((b) => b.hasDeviation).length,
      reprocessed: batches.filter(isReprocessed).length,
      latest: batches[0],
    };
  });
}
