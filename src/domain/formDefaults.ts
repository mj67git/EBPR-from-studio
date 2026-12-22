import { FinalPackRow, IpqcTestRow, MbrRecipe, PackagingMaterialRow, ReconciliationRow } from '../types/bpr';

/** Blank rows printed on the fixed-layout forms (filled in by hand in production) */
export function createDefaultEmptyPackagingRows(count = 9): PackagingMaterialRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `pkg-mat-${i + 1}`,
    materialName: '',
    unit: '',
    labNo: '',
    requestedAmount: '',
    consumedAmount: '',
    signature: '',
  }));
}

export function createDefaultEmptyIpqcRows(count = 11): IpqcTestRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `ipqc-row-${i + 1}`,
    operationStage: '',
    testType: '',
    requestNo: '',
    results: '',
    analyzer: '',
    signature: '',
  }));
}

export function createDefaultReconciliationRows(count = 12): ReconciliationRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `rec-row-${i + 1}`,
    materialName: '',
    labNo: '',
    standardBomAmount: '',
    unit: '',
    receivedFromWarehouseA: '',
    actualConsumedB: '',
    excessRequestedE: '',
    wasteAmountC: '',
    returnableToWarehouseD: '',
    reconciliationResult: '',
    yieldPercent: '',
    remarks: '',
  }));
}

export function createDefaultFinalPackRows(count = 32): FinalPackRow[] {
  return Array.from({ length: count }, (_, i) => ({
    packNo: i + 1,
    grossWeight: '',
    tareWeight: '',
    netWeight: '',
    operator: '',
    departmentHead: '',
    reweight: '',
  }));
}

/** Recipe of a brand-new product when no existing MBR is used as a template */
export function createBlankRecipe(): MbrRecipe {
  return {
    bomItems: [],
    manufacturingSteps: [],
    packagingMaterials: createDefaultEmptyPackagingRows(9),
    ipqcTests: createDefaultEmptyIpqcRows(11),
    reconciliationRows: createDefaultReconciliationRows(12),
    finalPackContainers: createDefaultFinalPackRows(32),
  };
}
