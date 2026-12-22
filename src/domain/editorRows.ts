/**
 * The rows of a draft's lists (manufacturing steps, materials, packaging materials) as the editor
 * moves, inserts and duplicates them. A duplicated row gets new ids, so it is a row of its own.
 */
import type { BomItem, ManufacturingStep, PackagingMaterialRow, ReconciliationRow } from '../types/bpr';

/** The list with the row at `from` moved to index `to` (indexes of the list before the move) */
export function moveRow<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const next = [...list];
  const [row] = next.splice(from, 1);
  next.splice(Math.min(Math.max(to, 0), next.length), 0, row);
  return next;
}

/**
 * Where a row dragged from `from` and dropped before index `before` (0 … length, in the list as it
 * is) ends up, so that dropping it on either side of itself leaves it in place
 */
export const dropIndex = (from: number, before: number) => (before > from ? before - 1 : before);

export function insertRowAt<T>(list: T[], index: number, row: T): T[] {
  const at = Math.min(Math.max(index, 0), list.length);
  return [...list.slice(0, at), row, ...list.slice(at)];
}

/** A copy of a step under a new id; its parameters get new ids too, and a table its own key */
export function copyStep(step: ManufacturingStep, id: string): ManufacturingStep {
  const copy: ManufacturingStep = structuredClone(step);
  copy.id = id;
  copy.measurements = copy.measurements.map((m, i) => ({ ...m, id: `${id}-m${i}` }));
  if (copy.chart) copy.equipmentGroupKey = `table-${id}`;
  // A section title starts a section once: the copy goes on under it
  delete copy.sectionTitleFa;
  delete copy.sectionTitleEn;
  delete copy.forceNewPage;
  return copy;
}

export const copyBomItem = (item: BomItem, id: string): BomItem => ({ ...structuredClone(item), id });

export const copyPackagingRow = (row: PackagingMaterialRow, id: string): PackagingMaterialRow => ({ ...structuredClone(row), id });

/** A blank operation, for «insert a step above / below» */
export const blankStep = (id: string, equipmentName = ''): ManufacturingStep => ({
  id,
  equipmentName,
  operationDescription: '',
  measurements: [{ id: `${id}-m0`, resultPrompt: '-', finalAdjustment: '-' }],
});

export const blankBomItem = (id: string): BomItem => ({
  id,
  materialCode: '',
  materialName: '',
  unit: 'کیلوگرم',
  standardAmount: '',
  deliveredAmount: '',
  labNo: '',
  remarks: '',
});

export const blankPackagingRow = (id: string): PackagingMaterialRow => ({
  id,
  materialName: '',
  unit: '',
  labNo: '',
  requestedAmount: '',
  consumedAmount: '',
  signature: '',
});

/** A new id for a row of the editor */
export const rowId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const reconciliationRow = (id: string, from?: BomItem, withDelivered = false): ReconciliationRow => ({
  id,
  materialName: from?.materialName ?? '',
  labNo: withDelivered ? from?.labNo ?? '' : '',
  standardBomAmount: from?.standardAmount ?? '',
  unit: from?.unit ?? '',
  receivedFromWarehouseA: withDelivered ? from?.deliveredAmount ?? '' : '',
  actualConsumedB: '',
  excessRequestedE: '',
  wasteAmountC: '',
  returnableToWarehouseD: '',
  reconciliationResult: '',
  yieldPercent: '',
  remarks: '',
});

/**
 * `count` more rows on the batch reconciliation form: the materials of the BOM not yet on it go
 * first, by name; the rest are blank, to be written by hand
 */
export function withMoreReconciliationRows(rows: ReconciliationRow[], bom: BomItem[], count: number, newId: () => string): ReconciliationRow[] {
  const onForm = new Set(rows.map((r) => r.materialName.trim()).filter(Boolean));
  const missing = bom.filter((b) => b.materialName.trim() && !onForm.has(b.materialName.trim()));
  return [...rows, ...Array.from({ length: count }, (_, i) => reconciliationRow(newId(), missing[i]))];
}

/** The reconciliation form rebuilt from the BOM: one row per material, each under a new id */
export const reconciliationFromBom = (bom: BomItem[], newId: () => string): ReconciliationRow[] => bom.map((b) => reconciliationRow(newId(), b, true));
