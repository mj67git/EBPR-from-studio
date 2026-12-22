/**
 * Products as the workspace lists them: each product with its MBR versions and batches, its
 * reprocess / blending methods and pellet packaging record inside its card, the products of a
 * production line (filtered by the sidebar search), and the code and names a new product gets.
 */
import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { ChangeRequest } from './changeRequest';
import { getEffectiveMbr, getPendingMbr, getProductVersions } from './mbr';
import { pairPelletProducts } from './pellet';
import type { BprProduct, MasterBatchRecord, ProductionUnitId, ProductionUnitInfo } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';
import { matchesSearch, searchTerms } from '../utils/search';

export interface ProductFamily {
  productId: string;
  /** Newest version: its name and unit represent the product */
  latest: MasterBatchRecord;
  versions: MasterBatchRecord[];
  effective?: MasterBatchRecord;
  pending?: MasterBatchRecord;
  batches: BprProduct[];
}

export function buildProductFamilies(mbrs: MasterBatchRecord[], batches: BprProduct[]): ProductFamily[] {
  const productIds = Array.from(new Set(mbrs.map((m) => m.productId)));
  return productIds.map((productId) => {
    const versions = getProductVersions(mbrs, productId);
    return {
      productId,
      latest: versions[0],
      versions,
      effective: getEffectiveMbr(mbrs, productId),
      pending: getPendingMbr(mbrs, productId),
      batches: batches.filter((b) => b.productId === productId),
    };
  });
}

/** Product a reprocess / blending method belongs to ('' for a main product) */
export const baseProductOf = (m: MasterBatchRecord) => m.reprocessOfProductId ?? m.blendOfProductId ?? '';

/** Reprocess / blending methods of each main product, shown inside its card */
export function methodsByProduct(families: ProductFamily[]): Map<string, ProductFamily[]> {
  const map = new Map<string, ProductFamily[]>();
  for (const f of families) {
    const base = baseProductOf(f.latest);
    if (base) map.set(base, [...(map.get(base) ?? []), f]);
  }
  return map;
}

/** The pellet packaging record of each production record, listed inside its card */
export function packagingByProduct(families: ProductFamily[]): Map<string, ProductFamily> {
  const map = new Map<string, ProductFamily>();
  for (const [mother, pack] of pairPelletProducts(families)) {
    const f = families.find((x) => x.productId === pack);
    if (f) map.set(mother, f);
  }
  return map;
}

/** The production record a packaging record belongs to */
export const motherOfPackaging = (packaging: Map<string, ProductFamily>, productId: string) =>
  [...packaging].find(([, f]) => f.productId === productId)?.[0];

const familyMatches = (terms: string[], f: ProductFamily) =>
  matchesSearch(terms, [f.latest.nameFa, f.latest.nameEn, f.latest.code]) || f.batches.some((b) => matchesSearch(terms, [b.batchNo]));

/**
 * The products listed for a production line: a method or a packaging record whose product is on
 * the same line is listed inside that product's card, not on its own; a search keeps the products
 * that match by name, code or batch number, or whose method or packaging record does.
 */
export function lineFamilies(
  families: ProductFamily[],
  lineId: ProductionUnitId,
  search: string,
  methods: Map<string, ProductFamily[]>,
  packaging: Map<string, ProductFamily>
): ProductFamily[] {
  const terms = searchTerms(search);
  const onLine = (productId: string) => families.some((p) => p.productId === productId && p.latest.unitId === lineId);
  return families.filter((f) => {
    if (f.latest.unitId !== lineId) return false;
    const base = baseProductOf(f.latest);
    if (base && onLine(base)) return false;
    const mother = motherOfPackaging(packaging, f.productId);
    if (mother && onLine(mother)) return false;
    if (!terms.length) return true;
    const pack = packaging.get(f.productId);
    return familyMatches(terms, f) || (methods.get(f.productId) ?? []).some((m) => familyMatches(terms, m)) || (!!pack && familyMatches(terms, pack));
  });
}

/**
 * Nothing on the line matches: the products of the other lines that do (at most eight), so a known
 * product is found without guessing its line. Methods and packaging are listed as their own products.
 */
export function otherLineMatches(families: ProductFamily[], lineId: ProductionUnitId, search: string, shownOnLine: number): ProductFamily[] {
  const terms = searchTerms(search);
  if (!terms.length || shownOnLine > 0) return [];
  return families.filter((f) => f.latest.unitId !== lineId && familyMatches(terms, f)).slice(0, 8);
}

/** The production lines (`units`: the user's) with their products and how many batches they have, for the lines table */
export function productionUnitCards(families: ProductFamily[], units: ProductionUnitInfo[] = PRODUCTION_UNITS) {
  return units.map((unit) => {
    const onUnit = families.filter((f) => f.latest.unitId === unit.id);
    return {
      unit,
      families: onUnit,
      totalProductsCount: onUnit.length,
      totalBatchesCount: onUnit.reduce((sum, f) => sum + f.batches.length, 0),
    };
  });
}

/** What a new product defined on an approved create request is made of */
export interface NewProductInput {
  templateMbrId: string;
  code: string;
  nameFa: string;
  nameEn: string;
  unitId: ProductionUnitId;
  changeRequestId: string;
  reprocessOfProductId?: string;
  blendOfProductId?: string;
}

/**
 * The code, names, line and template of a product defined on a create request. `derivedOf`
 * 'R:<productId>' / 'B:<productId>' makes a reprocess / blending method of that product: its own
 * code (MOE-RP01, STP-MX01, ...) on the line of its product. Otherwise a new product of `lineId`,
 * numbered after the line's products and built on one of them.
 */
export function newProductInput(
  request: ChangeRequest,
  lineId: ProductionUnitId,
  families: ProductFamily[],
  mbrs: MasterBatchRecord[],
  derivedOf = ''
): NewProductInput {
  const [kind, ofId] = derivedOf.split(':');
  const nameFa = request.documentName.replace(/^بچ\s*رکورد\s+/, '').trim();
  const baseOf = ofId ? families.find((f) => f.productId === ofId)?.latest : undefined;
  if (baseOf) {
    const blend = kind === 'B';
    const prefix = baseOf.code.split('-')[0] || baseOf.code;
    const count = families.filter((f) => (blend ? f.latest.blendOfProductId : f.latest.reprocessOfProductId) === baseOf.productId).length + 1;
    return {
      templateMbrId: (getEffectiveMbr(mbrs, baseOf.productId) ?? baseOf).id,
      code: `${prefix}-${blend ? 'MX' : 'RP'}${String(count).padStart(2, '0')}`,
      nameFa: nameFa || (blend ? `${baseOf.nameFa} مخلوطی` : `ری‌پروسس ${baseOf.nameFa}`),
      nameEn: `${baseOf.nameEn} (${blend ? 'Mixed' : 'Reprocess'})`,
      unitId: baseOf.unitId,
      changeRequestId: request.id,
      ...(blend ? { blendOfProductId: baseOf.productId } : { reprocessOfProductId: baseOf.productId }),
    };
  }
  const unitInfo = PRODUCTION_UNITS.find((u) => u.id === lineId) ?? PRODUCTION_UNITS[0];
  const template = families.find((f) => f.latest.unitId === lineId)?.latest;
  const productNumber = families.filter((f) => f.latest.unitId === lineId).length + 1;
  const unitCodePrefix = unitInfo.code.split('-')[0] || 'TEM';
  return {
    templateMbrId: template?.id ?? '',
    code: `${unitCodePrefix}-0${productNumber}`,
    nameFa: nameFa || `محصول جدید ${unitInfo.nameFa} (${toPersianDigits(productNumber)})`,
    nameEn: `New ${unitInfo.nameEn} Product ${productNumber}`,
    unitId: lineId,
    changeRequestId: request.id,
  };
}
