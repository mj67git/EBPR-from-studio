import { isBlendBatchNo } from './blend';
import { createBlankRecipe } from './formDefaults';
import { defaultFormsFor, normalizeBomItems, scaleRecipe, validateRecipe } from './recipe';
import {
  BatchIssueHeader,
  BprProduct,
  MasterBatchRecord,
  MbrHistoryEntry,
  MbrRecipe,
  MbrStatus,
} from '../types/bpr';

/** Shape of records persisted before MBR/batch separation (storage key v2). */
export type LegacyBprProduct = Omit<BprProduct, 'productId' | 'mbrId' | 'mbrVersion'> &
  Partial<Pick<BprProduct, 'productId' | 'mbrId' | 'mbrVersion'>>;

export class MbrWorkflowError extends Error {}

/** Who performs a workflow action: a display name, or a logged-in user */
export type ActorRef = string | { name: string; userId: string };

export const actorName = (by: ActorRef) => (typeof by === 'string' ? by : by.name);
export const actorUserId = (by: ActorRef) => (typeof by === 'string' ? undefined : by.userId);

export const MBR_STATUS_LABELS_FA: Record<MbrStatus, string> = {
  DRAFT: 'پیش‌نویس',
  IN_REVIEW: 'در انتظار تأیید QA',
  EFFECTIVE: 'لازم‌الاجرا',
  SUPERSEDED: 'منسوخ',
};

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function historyEntry(
  action: MbrHistoryEntry['action'],
  by: ActorRef,
  note?: string
): MbrHistoryEntry {
  const entry: MbrHistoryEntry = { atIso: new Date().toISOString(), action, by: actorName(by) };
  const userId = actorUserId(by);
  if (userId) entry.byUserId = userId;
  if (note) entry.note = note;
  return entry;
}

export function createDefaultDigitalState(): BprProduct['digitalData'] {
  return {
    tocStatus: {},
    primaryWeighingChecks: {},
    lineClearanceChecks: {},
    secondaryWeighingChecks: {},
    prePackagingChecks: {},
    postPackagingChecks: {},
    deviationNotes: '',
    labelSampleText: '',
    producedAmount: '',
    standardExpectedAmount: '',
    efficiencyPercent: '',
    calculationNotes: '',
    finalDisposition: null,
    ipqcOverallResult: null,
    ipqcRemarks: '',
    labelsUsed: '',
    labelsWasted: '',
    labelsReturned: '',
    hologramCount: '',
    packagingPermitNo: '',
    packagingDate: '',
    packagingShift: '',
    packagingLocation: '',
    packagingType: '',
    totalBatchWeight: '',
    numberOfPackages: '',
    packagingRemarks: '',
  };
}

function pickRecipeFields(source: MbrRecipe): MbrRecipe {
  return {
    forms: source.forms,
    ...(source.pelletRole ? { pelletRole: source.pelletRole } : {}),
    ...(source.yieldReference ? { yieldReference: source.yieldReference } : {}),
    bomItems: source.bomItems,
    manufacturingSteps: source.manufacturingSteps,
    packagingMaterials: source.packagingMaterials,
    ipqcTests: source.ipqcTests,
    reconciliationRows: source.reconciliationRows,
    finalPackContainers: source.finalPackContainers,
    ...(source.extraForms?.length ? { extraForms: source.extraForms } : {}),
    ...(source.fixedPages && Object.keys(source.fixedPages).length > 0 ? { fixedPages: source.fixedPages } : {}),
    ...(source.stepColumnWidths ? { stepColumnWidths: source.stepColumnWidths } : {}),
  };
}

/** Shallow reference copy of recipe fields for immutable read/edit pipelines (avoids deep-cloning on every keystroke). */
export function recipeFields(source: MbrRecipe): MbrRecipe {
  return pickRecipeFields(source);
}

export function extractRecipe(source: MbrRecipe): MbrRecipe {
  return deepClone(pickRecipeFields(source));
}

/** Shared immutable empty digital state for read-only MBR previews so memoized A4 pages keep stable references. */
const PREVIEW_DIGITAL_DATA: BprProduct['digitalData'] = (() => {
  const base = createDefaultDigitalState();
  Object.freeze(base.tocStatus);
  Object.freeze(base.primaryWeighingChecks);
  Object.freeze(base.lineClearanceChecks);
  Object.freeze(base.secondaryWeighingChecks);
  Object.freeze(base.prePackagingChecks);
  Object.freeze(base.postPackagingChecks);
  return Object.freeze(base);
})();

export const isMbrEditable = (mbr: MasterBatchRecord): boolean => mbr.status === 'DRAFT';

export function getProductVersions(
  mbrs: MasterBatchRecord[],
  productId: string
): MasterBatchRecord[] {
  return mbrs.filter((m) => m.productId === productId).sort((a, b) => b.version - a.version);
}

export function getEffectiveMbr(
  mbrs: MasterBatchRecord[],
  productId: string
): MasterBatchRecord | undefined {
  return mbrs.find((m) => m.productId === productId && m.status === 'EFFECTIVE');
}

export function getLatestMbr(
  mbrs: MasterBatchRecord[],
  productId: string
): MasterBatchRecord | undefined {
  return getProductVersions(mbrs, productId)[0];
}

/** Returns the open DRAFT or IN_REVIEW version of a product, if any. */
export function getPendingMbr(
  mbrs: MasterBatchRecord[],
  productId: string
): MasterBatchRecord | undefined {
  return mbrs.find(
    (m) => m.productId === productId && (m.status === 'DRAFT' || m.status === 'IN_REVIEW')
  );
}

/** Applies an edit to a DRAFT MBR. Throws for any other status. */
export function updateDraftMbr(
  mbr: MasterBatchRecord,
  updater: (prev: MasterBatchRecord) => MasterBatchRecord
): MasterBatchRecord {
  if (!isMbrEditable(mbr)) {
    throw new MbrWorkflowError(
      `نسخه ${mbr.version} در وضعیت «${MBR_STATUS_LABELS_FA[mbr.status]}» قابل ویرایش نیست.`
    );
  }
  const next = updater(mbr);
  // Identity and workflow fields are owned by the workflow functions below
  return {
    ...next,
    id: mbr.id,
    productId: mbr.productId,
    version: mbr.version,
    status: mbr.status,
    approvedBy: mbr.approvedBy,
    approvedAtIso: mbr.approvedAtIso,
    history: mbr.history,
  };
}

/** Opens a new DRAFT version copied from the latest version of the product. */
export function createDraftVersion(
  mbrs: MasterBatchRecord[],
  productId: string,
  changeReason: string,
  by: ActorRef
): MasterBatchRecord[] {
  if (getPendingMbr(mbrs, productId)) {
    throw new MbrWorkflowError('برای این محصول یک نسخه باز (پیش‌نویس یا در انتظار تأیید) وجود دارد.');
  }
  const latest = getLatestMbr(mbrs, productId);
  if (!latest) {
    throw new MbrWorkflowError('محصول یافت نشد.');
  }
  if (!changeReason.trim()) {
    throw new MbrWorkflowError('ثبت دلیل تغییر برای ایجاد نسخه جدید الزامی است.');
  }
  const draft: MasterBatchRecord = {
    ...deepClone(latest),
    // Revising a pre-phase-4 MBR turns its text amounts into structured quantities
    bomItems: normalizeBomItems(deepClone(latest.bomItems)),
    id: newId('mbr'),
    version: latest.version + 1,
    status: 'DRAFT',
    changeReason: changeReason.trim(),
    changeRequestId: undefined,
    changeRequestNo: undefined,
    approvedBy: undefined,
    approvedAtIso: undefined,
    history: [historyEntry('CREATED', by, `از نسخه ${latest.version}: ${changeReason.trim()}`)],
  };
  return [...mbrs, draft];
}

/** Template for a product that does not start from an existing MBR */
export function createBlankMbrTemplate(): MasterBatchRecord {
  return {
    ...createBlankRecipe(),
    id: '',
    productId: '',
    version: 0,
    status: 'DRAFT',
    code: '',
    nameFa: '',
    nameEn: '',
    productType: 'API',
    isMainProduct: true,
    unitId: 'PROD_1',
    sectionName: '',
    documentNo: 'TEM-QA-SOP-022',
    defaultBatchSize: '',
    defaultBatchSizeNumeric: 0,
    batchSizeUnit: 'kg',
    changeReason: '',
    history: [],
  };
}

/** Creates version 1 (DRAFT) of a brand-new product. */
export function createNewProductMbr(
  template: MasterBatchRecord,
  overrides: Pick<MasterBatchRecord, 'code' | 'nameFa' | 'nameEn' | 'unitId'>,
  by: ActorRef
): MasterBatchRecord {
  return {
    ...deepClone(template),
    ...overrides,
    forms: defaultFormsFor(template.productType),
    changeRequestId: undefined,
    changeRequestNo: undefined,
    rowVersion: undefined,
    id: newId('mbr'),
    productId: newId('product'),
    version: 1,
    status: 'DRAFT',
    changeReason: 'تعریف محصول جدید',
    approvedBy: undefined,
    approvedAtIso: undefined,
    history: [historyEntry('CREATED', by, 'تعریف محصول جدید')],
  };
}

function replaceMbr(mbrs: MasterBatchRecord[], updated: MasterBatchRecord): MasterBatchRecord[] {
  return mbrs.map((m) => (m.id === updated.id ? updated : m));
}

function requireMbr(mbrs: MasterBatchRecord[], mbrId: string): MasterBatchRecord {
  const mbr = mbrs.find((m) => m.id === mbrId);
  if (!mbr) throw new MbrWorkflowError('نسخه MBR یافت نشد.');
  return mbr;
}

export function submitMbrForReview(
  mbrs: MasterBatchRecord[],
  mbrId: string,
  by: ActorRef
): MasterBatchRecord[] {
  const mbr = requireMbr(mbrs, mbrId);
  if (mbr.status !== 'DRAFT') {
    throw new MbrWorkflowError('فقط نسخه پیش‌نویس قابل ارسال برای تأیید است.');
  }
  const problems = validateRecipe(mbr);
  if (problems.length > 0) {
    const shown = problems.slice(0, 5).join(' ');
    const more = problems.length > 5 ? ` (و ${problems.length - 5} مورد دیگر)` : '';
    throw new MbrWorkflowError(`نسخه کامل نیست: ${shown}${more}`);
  }
  return replaceMbr(mbrs, {
    ...mbr,
    status: 'IN_REVIEW',
    history: [...mbr.history, historyEntry('SUBMITTED', by)],
  });
}

export function returnMbrToDraft(
  mbrs: MasterBatchRecord[],
  mbrId: string,
  by: ActorRef,
  note: string
): MasterBatchRecord[] {
  const mbr = requireMbr(mbrs, mbrId);
  if (!note.trim()) {
    throw new MbrWorkflowError('ثبت دلیل برگشت الزامی است.');
  }
  if (mbr.status !== 'IN_REVIEW') {
    throw new MbrWorkflowError('فقط نسخه در انتظار تأیید قابل برگشت به پیش‌نویس است.');
  }
  return replaceMbr(mbrs, {
    ...mbr,
    status: 'DRAFT',
    history: [...mbr.history, historyEntry('RETURNED_TO_DRAFT', by, note)],
  });
}

/**
 * Approves an IN_REVIEW version and makes it EFFECTIVE; the previously effective version
 * of the same product becomes SUPERSEDED. Batches already issued keep their own snapshot.
 */
export function approveMbr(
  mbrs: MasterBatchRecord[],
  mbrId: string,
  approver: ActorRef,
  /** The system administrator may approve a version they submitted */
  allowSelfApproval = false
): MasterBatchRecord[] {
  const mbr = requireMbr(mbrs, mbrId);
  if (mbr.status !== 'IN_REVIEW') {
    throw new MbrWorkflowError('فقط نسخه در انتظار تأیید قابل تأیید نهایی است.');
  }
  const approverName = actorName(approver).trim();
  if (!approverName) {
    throw new MbrWorkflowError('نام تأییدکننده QA الزامی است.');
  }
  // Segregation of duties: the person who submitted a version cannot approve it
  const approverId = actorUserId(approver);
  const submission = [...mbr.history].reverse().find((h) => h.action === 'SUBMITTED');
  if (approverId && submission?.byUserId === approverId && !allowSelfApproval) {
    throw new MbrWorkflowError('ارسال‌کننده نسخه نمی‌تواند همان نسخه را تأیید کند (تفکیک وظایف).');
  }
  const nowIso = new Date().toISOString();
  return mbrs.map((m) => {
    if (m.id === mbr.id) {
      return {
        ...m,
        status: 'EFFECTIVE' as const,
        approvedBy: approverName,
        approvedAtIso: nowIso,
        history: [...m.history, historyEntry('APPROVED', approver)],
      };
    }
    if (m.productId === mbr.productId && m.status === 'EFFECTIVE') {
      return {
        ...m,
        status: 'SUPERSEDED' as const,
        history: [...m.history, historyEntry('SUPERSEDED', approver, `جایگزین با نسخه ${mbr.version}`)],
      };
    }
    return m;
  });
}

function headerFromMbr(mbr: MasterBatchRecord) {
  return {
    productId: mbr.productId,
    mbrId: mbr.id,
    mbrVersion: mbr.version,
    code: mbr.code,
    nameFa: mbr.nameFa,
    nameEn: mbr.nameEn,
    productType: mbr.productType,
    isMainProduct: mbr.isMainProduct,
    unitId: mbr.unitId,
    sectionName: mbr.sectionName,
    documentNo: mbr.documentNo,
    batchSizeUnit: mbr.batchSizeUnit,
  };
}

/** Most lots one pellet packaging batch can blend (rows of its Word table) */
export const MAX_MIXED_LOTS = 20;

/**
 * Pellet packaging batch: the lots it blends (numbers trimmed and upper-cased, weights in kg)
 * set its batch size, which is their total weight.
 */
export function withMixedLots(header: BatchIssueHeader): BatchIssueHeader {
  const lots = (header.mixedLots ?? [])
    .map((l) => ({ batchNo: String(l.batchNo ?? '').trim().toUpperCase(), weight: Number(l.weight) }))
    .filter((l) => l.batchNo || l.weight);
  if (lots.length === 0) throw new MbrWorkflowError('لات‌های مخلوط‌شده در این بچ بسته‌بندی را وارد کنید.');
  if (lots.length > MAX_MIXED_LOTS) throw new MbrWorkflowError(`حداکثر ${MAX_MIXED_LOTS} لات در یک بچ بسته‌بندی ثبت می‌شود.`);
  for (const l of lots) {
    if (!l.batchNo) throw new MbrWorkflowError('شماره هر لات را وارد کنید.');
    if (!(l.weight > 0)) throw new MbrWorkflowError(`وزن لات ${l.batchNo} را وارد کنید.`);
  }
  if (new Set(lots.map((l) => l.batchNo)).size !== lots.length) throw new MbrWorkflowError('یک لات دو بار وارد شده است.');
  const total = Number(lots.reduce((sum, l) => sum + l.weight, 0).toFixed(3));
  return { ...header, mixedLots: lots, batchSizeNumeric: total };
}

/** Issues a new batch record whose recipe is a frozen copy of an EFFECTIVE MBR version. */
export function issueBatchFromMbr(
  mbr: MasterBatchRecord,
  header: BatchIssueHeader,
  existingBatches: BprProduct[],
  /** Set by reprocess / blend issuing (domain/reprocess.ts, domain/blend.ts), the only way to use their methods */
  asDerived = false
): BprProduct {
  if (mbr.status !== 'EFFECTIVE') {
    throw new MbrWorkflowError('صدور بچ فقط از نسخه لازم‌الاجرای MBR مجاز است.');
  }
  if (mbr.reprocessOfProductId && !asDerived) {
    throw new MbrWorkflowError('بچ این روش ری‌پروسس فقط از روی بچ مادر (صدور ری‌پروسس) صادر می‌شود.');
  }
  if (mbr.blendOfProductId && !asDerived) {
    throw new MbrWorkflowError('بچ مخلوطی فقط از روی بچ‌های محصول (دکمه «مخلوطی») صادر می‌شود.');
  }
  if (mbr.pelletRole === 'PRODUCTION' && !asDerived) {
    throw new MbrWorkflowError('بچ پروداکشن پلت به‌صورت لات‌ها صادر می‌شود (صدور لات‌ها).');
  }
  if (mbr.pelletRole === 'PACKAGING') header = withMixedLots(header);
  else if (header.mixedLots) {
    const { mixedLots: _unused, ...rest } = header;
    header = rest;
  }
  const batchNo = header.batchNo.trim();
  if (!batchNo) {
    throw new MbrWorkflowError('شماره بچ الزامی است.');
  }
  // 900–999 is the sequence of blended batches (they are issued as derived batches, domain/blend.ts)
  if (!asDerived && isBlendBatchNo(batchNo)) {
    throw new MbrWorkflowError(`شماره بچ ${batchNo} به ۹۰۰ تا ۹۹۹ ختم می‌شود؛ این شماره‌ها مال بچ مخلوطی است. برای بچ عادی شمارهٔ دنبالهٔ ۱۰۰ تا ۸۹۹ را وارد کنید.`);
  }
  if (existingBatches.some((b) => b.batchNo.trim().toUpperCase() === batchNo.toUpperCase())) {
    throw new MbrWorkflowError(`شماره بچ ${batchNo} قبلاً صادر شده است.`);
  }
  // Amounts are computed for this batch size from the MBR reference size
  const factor =
    header.batchSizeNumeric > 0 && mbr.defaultBatchSizeNumeric > 0
      ? header.batchSizeNumeric / mbr.defaultBatchSizeNumeric
      : 1;
  return {
    ...headerFromMbr(mbr),
    ...scaleRecipe(extractRecipe(mbr), factor),
    ...header,
    batchSize:
      header.batchSizeNumeric > 0 ? `${Number(header.batchSizeNumeric.toFixed(3))} ${mbr.batchSizeUnit}`.trim() : header.batchSize,
    scaleFactor: factor,
    id: newId('batch'),
    batchNo,
    permissionDateFa: header.issueDateFa,
    status: 'IN_PROGRESS',
    hasDeviation: false,
    isReprocessed: false,
    reprocessChildrenBatchNos: [],
    digitalData: createDefaultDigitalState(),
  };
}

/** Builds a printable preview of any MBR version, marked as SPECIMEN (not for production). */
export function buildMbrPreviewDocument(mbr: MasterBatchRecord): BprProduct {
  return {
    ...headerFromMbr(mbr),
    ...recipeFields(mbr),
    id: `preview-${mbr.id}`,
    isSpecimen: true,
    batchNo: 'SPECIMEN',
    batchSize: mbr.defaultBatchSize,
    batchSizeNumeric: mbr.defaultBatchSizeNumeric,
    issueDateEn: '',
    issueDateFa: '',
    permissionDateFa: '',
    shamsiYear: '',
    requesterName: '',
    requesterRole: '',
    approverName: '',
    approverRole: '',
    requestRemarks: '',
    previousProductNameAndBatch: '',
    status: 'IN_PROGRESS',
    hasDeviation: false,
    isReprocessed: false,
    // Reprocess and blending methods print like their batches: marked on the cover
    ...(mbr.reprocessOfProductId ? { isReprocessBatch: true } : {}),
    ...(mbr.blendOfProductId ? { isBlendBatch: true } : {}),
    digitalData: PREVIEW_DIGITAL_DATA,
  };
}

/**
 * Converts pre-MBR records into MBR v1 (EFFECTIVE) per product plus batches linked to it.
 * Products are grouped by production unit + product code. Every batch keeps its own recipe
 * snapshot, so no executed data is lost even if batches of one product had diverged.
 */
export function migrateLegacyProducts(legacy: LegacyBprProduct[]): {
  mbrs: MasterBatchRecord[];
  batches: BprProduct[];
} {
  const groups = new Map<string, LegacyBprProduct[]>();
  for (const record of legacy) {
    const key = `${record.unitId}|${record.code}`;
    const list = groups.get(key) ?? [];
    list.push(record);
    groups.set(key, list);
  }

  const mbrs: MasterBatchRecord[] = [];
  const batches: BprProduct[] = [];
  const migratedAt = new Date().toISOString();

  for (const [key, records] of groups) {
    const representative = records.find((r) => !r.isReprocessBatch) ?? records[0];
    const productId = representative.productId ?? `product-${key.replace(/[^a-zA-Z0-9]/g, '-')}`;
    const mbrId = representative.mbrId ?? `mbr-${productId}-v1`;
    const recipe = extractRecipe(representative);
    mbrs.push({
      ...recipe,
      bomItems: normalizeBomItems(recipe.bomItems),
      id: mbrId,
      productId,
      version: 1,
      status: 'EFFECTIVE',
      code: representative.code,
      nameFa: representative.nameFa,
      nameEn: representative.nameEn,
      productType: representative.productType,
      isMainProduct: representative.isMainProduct,
      unitId: representative.unitId,
      sectionName: representative.sectionName,
      documentNo: representative.documentNo,
      defaultBatchSize: representative.batchSize,
      defaultBatchSizeNumeric: representative.batchSizeNumeric,
      batchSizeUnit: representative.batchSizeUnit,
      changeReason: 'انتقال از ساختار قبلی (بدون نسخه‌بندی)',
      approvedBy: 'Migration',
      approvedAtIso: migratedAt,
      history: [historyEntry('APPROVED', 'Migration', 'انتقال خودکار از داده‌های نسخه قبلی سامانه')],
    });
    for (const record of records) {
      batches.push({ ...record, bomItems: normalizeBomItems(record.bomItems), productId, mbrId, mbrVersion: 1 });
    }
  }

  // Preserve the original ordering of batches (newest first)
  const order = new Map(legacy.map((r, idx) => [r.id, idx]));
  batches.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return { mbrs, batches };
}
