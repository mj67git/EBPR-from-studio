export type ProductType = 'API' | 'INTERMEDIATE' | 'PELLET' | 'FINISHED_PRODUCT';

export type ProductionUnitId =
  | 'PROD_1'
  | 'PROD_2'
  | 'LVHV_1'
  | 'LVHV_2'
  | 'PILOT'
  | 'PELLET'
  | 'DISSOLUTION'
  | 'FINISH_1';

/** The two parts of the plant: active ingredients (API) and finished products (syrup) */
export type Division = 'API' | 'FINISHED';

export interface ProductionUnitInfo {
  id: ProductionUnitId;
  nameFa: string;
  nameEn: string;
  code: string;
  division: Division;
}

export interface ProductTypeInfo {
  id: ProductType;
  nameFa: string;
  nameEn: string;
}

/** How a quantity or parameter changes when the batch size differs from the MBR reference */
export type ScalingRule = 'PROPORTIONAL' | 'FIXED';

export interface Tolerance {
  kind: 'PERCENT' | 'ABSOLUTE';
  value: number;
}

/** Structured standard amount of a BOM row (in the row's unit) */
export interface BomQuantity {
  value: number;
  tolerance?: Tolerance;
  scaling: ScalingRule;
  /** Decimal places kept when the amount is scaled */
  decimals: number;
}

/** Structured process parameter of a measurement row (target and/or acceptable range) */
export interface ProcessParameter {
  /** e.g. "T", "pH", "v(R11)" */
  label: string;
  unit: string;
  target?: number;
  min?: number;
  max?: number;
  /** Critical process parameter (CPP) */
  critical: boolean;
  scaling: ScalingRule;
  decimals: number;
}

/** Forms (besides the cover and the request / contents page) a batch record can contain */
export type FormId =
  | 'MIXED_LOTS'
  | 'BOM'
  | 'PRIMARY_WEIGHING'
  | 'LINE_CLEARANCE'
  | 'STEPS'
  | 'DEVIATION'
  | 'PACKAGING_CONTROL'
  | 'IPQC'
  | 'LABEL'
  | 'EFFICIENCY'
  | 'STAGE_RECONCILIATION'
  | 'RECONCILIATION'
  | 'WEIGHING_PACKAGING'
  | 'RELEASE';

export interface BomItem {
  id: string;
  materialCode: string;
  materialName: string;
  unit: string;
  /** Printed standard amount; derived from `quantity` when that is set */
  standardAmount: string;
  quantity?: BomQuantity;
  /** Optional group key when standardAmount spans multiple alternative materials (like Morphine rows 1-3 in Codeine Synthesis) */
  amountGroupSpan?: number;
  amountGroupHidden?: boolean;
  deliveredAmount: string;
  labNo: string;
  remarks: string;
}

export interface MeasurementSubRow {
  id: string;
  resultPrompt: string; // e.g., "v(R11)=       lit"
  resultValue?: string; // Digital entry value
  /** Printed length of the blank for the hand-written value, in mm; unset: it takes the room the cell leaves */
  resultLineMm?: number;
  /** No blank printed for the value: the row is answered by ticking a box (Pass□) */
  noResultLine?: boolean;
  finalAdjustment: string; // e.g., "v=2000 lit"; derived from `parameter` when that is set
  finalValue?: string;
  parameter?: ProcessParameter;
}

export interface ManufacturingStep {
  id: string;
  equipmentName: string; // e.g. "راکتور شماره:"
  equipmentNoValue?: string; // Digital entry for equipment number
  equipmentGroupKey?: string; // Consecutive steps with same key merge equipment cell vertically
  startDate?: string;
  startTime?: string;
  endTime?: string;
  operationDescription: string;
  measurements: MeasurementSubRow[];
  operatorSignature?: string;
  /** Critical step: printed with a second ("checked by") signature */
  critical?: boolean;
  /** Optional section header that starts on this row (e.g. "روش اول تخلیص کدئین سنتز") */
  sectionTitleFa?: string;
  sectionTitleEn?: string;
  /** Force starting a new A4 page at this step */
  forceNewPage?: boolean;
  /** Optional top sign-off block before the table (as seen on Page 10 of Codeine Synthesis) */
  includeTopSignOff?: boolean;
  /** A blank control chart printed across the step table (pellet drying / FBC charts) */
  chart?: StepChart;
  /**
   * The notes row of the table («توضیحات Remarks:»): one row across the table with the label of
   * `operationDescription` and room to write, without equipment, date, results or signature
   */
  remarksRow?: boolean;
}

/**
 * Blank control chart inside the manufacturing steps (e.g. «کنترل خشک کن», «FBC Control Chart»):
 * a titled grid filled by hand, with the labels written above and below it in the Word form.
 */
export interface StepChart {
  title: string;
  /** Lines above the grid, e.g. «تاريخ (Date):», «زمان شروع عمليات (Start Time):» */
  notesBefore: string[];
  /** Column titles, right to left as printed */
  columns: string[];
  /** Rows of the grid, blank unless `cellTexts` writes in them */
  rows: number;
  /** Text printed in a grid cell, by 0-based row and index in `columns` */
  cellTexts?: Array<{ row: number; column: number; text: string }>;
  /**
   * The chart as laid out in the Word form, from the operator column up to the equipment column:
   * merged cells, the operator signature cells and column widths as in Word. Printed instead of
   * the fields above when present.
   */
  grid?: StepChartGrid;
  /** Lines below the grid, e.g. «توضیحات (Remarks):» */
  notesAfter: string[];
}

export interface StepChartGrid {
  /** Column widths in percent, Word grid columns left to right */
  widths: number[];
  /**
   * The grid covers the equipment column too: its row labels («زمان», «دما») sit where the
   * equipment is written (e.g. «کنترل دمای تقطیر حلال»). Otherwise it stops at the equipment column.
   */
  fullWidth?: boolean;
  rows: StepChartGridCell[][];
}

export interface StepChartGridCell {
  /** First Word grid column (0 = leftmost) and the number of columns covered */
  col: number;
  span: number;
  rowSpan: number;
  text: string;
  /** Title / header cell, printed bold */
  head?: boolean;
  /** Alignment of the text; unset: right, a header centred (as printed before it could be set) */
  align?: CellAlign;
}

export type CellAlign = 'right' | 'center' | 'left';

/**
 * Width percentages of the 6 logical columns of the Manufacturing Steps table (RTL order):
 * [Equipment, Date (split evenly into Start/End Time), Operation Description, Results Record,
 * Final Adjustment, Operator's Name & Signature]. Always sums to 100.
 */
export type StepColumnWidths = [number, number, number, number, number, number];

/**
 * Sparse per-MBR column width settings for the Manufacturing Steps table: an optional default
 * applied to every steps page and/or per-page overrides keyed by 1-based steps page index ("1", "2", ...).
 */
export interface StepColumnWidthsConfig {
  default?: StepColumnWidths;
  byPage?: Record<string, StepColumnWidths>;
}

/**
 * A form of the batch record outside the standard ones (فرم ضمیمه), e.g. «چک لیست شستشوی
 * راکتورها»: a table kept as laid out in the Word form (its title row and sign-off row included),
 * printed on its own A4 pages after a standard form, filled by hand.
 */
export interface ExtraForm {
  id: string;
  /** Its name in the table of contents and the editor */
  titleFa: string;
  /** The standard form it is printed after, or the end of the record */
  after: FormId | 'END';
  formCode?: string;
  /**
   * Rows at the top printed again on each page of a long form (title and column titles); the
   * run is widened so a merged cell is never cut
   */
  headerRows?: number;
  grid: StepChartGrid;
}

/** One sign-off box on a fixed form (title line + optional English subtitle + date/signature line) */
export interface SignatureBoxConfig {
  label: string;
  labelEn?: string;
  subLabel?: string;
}

export interface PrimaryWeighingItemConfig {
  text: string;
  hasProductionCheck: boolean;
}

export interface StageReconciliationRowConfig {
  label: string;
  sub?: string;
}

/** Optional overrides for fixed chrome (title, remarks, formulas, signatures, form code) on table forms */
export interface TableFormMetaOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  remarksLabel?: string;
  formula1?: string;
  formula2?: string;
  signatures?: SignatureBoxConfig[];
}

export interface FixedHeaderOverride {
  companyFa?: string;
  companyEn?: string;
  requestHeaderFa?: string;
  requestHeaderEn?: string;
}

export interface CoverPageOverride {
  mainTitleEn?: string;
  nameFaLabel?: string;
  nameEnLabel?: string;
  batchSizeLabel?: string;
  batchNoLabel?: string;
  issueDateLabel?: string;
  permissionTitleFa?: string;
  permissionTitleEn?: string;
  dateSignatureFa?: string;
  dateSignatureEn?: string;
}

export interface RequestAndTocOverride {
  requestFormCode?: string;
  checklistFormCode?: string;
  defaultRemarks?: string;
  requesterLabel?: string;
  approverLabel?: string;
  checklistTitleFa?: string;
  checklistTitleEn?: string;
  section1TitleFa?: string;
  section1TitleEn?: string;
  section2TitleFa?: string;
  section2TitleEn?: string;
  analysisDocs?: string[];
  signatures?: SignatureBoxConfig[];
}

export interface PrimaryWeighingOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  items?: PrimaryWeighingItemConfig[];
  remarksLabel?: string;
  signatures?: SignatureBoxConfig[];
}

export interface LineClearanceOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  defaultSectionName?: string;
  clearanceTitle?: string;
  clearanceItems?: string[];
  clearanceSignatures?: SignatureBoxConfig[];
  secondaryTitle?: string;
  secondaryItems?: Array<string | string[]>;
  secondarySignatures?: SignatureBoxConfig[];
}

export interface DeviationOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  instructionFa?: string;
  instructionEn?: string;
  signatures?: SignatureBoxConfig[];
}

export interface PackagingControlOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  preTitle?: string;
  preChecks?: string[];
  /** Supports {nameFa} and {batchNo} placeholders */
  permitText?: string;
  preSignerTitle?: string;
  preSignerSub?: string;
  postTitle?: string;
  postChecks?: string[];
  labelSummaryLine?: string;
  postSignerTitle?: string;
  postSignerSub?: string;
  signatures?: SignatureBoxConfig[];
}

export interface InProcessAnalysisOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  testResultLabel?: string;
  remarksLabel?: string;
  stampTitleFa?: string;
  stampTitleEn?: string;
  signatures?: SignatureBoxConfig[];
}

export interface LabelVerificationOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  areaTitleFa?: string;
  areaTitleEn?: string;
  signatures?: SignatureBoxConfig[];
}

export interface EfficiencyOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  amountUnit?: string;
  calculationsTitleFa?: string;
  calculationsTitleEn?: string;
  finalStatusTitleFa?: string;
  finalStatusTitleEn?: string;
  /** Supports {nameFa} and {batchNo} placeholders */
  dispositionIntro?: string;
  approvedText?: string;
  deliveryWeightLabel?: string;
  deliveryCountLabel?: string;
  deliveryCountUnit?: string;
  deliveryTypeLabel?: string;
  deliveryTypeUnit?: string;
  blendedText?: string;
  rejectedText?: string;
  holdText?: string;
  remarksLabel?: string;
  signatures?: SignatureBoxConfig[];
}

export interface StageReconciliationOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  paramHeader?: string;
  stageHeaders?: string[];
  rows?: StageReconciliationRowConfig[];
  remarksLabel?: string;
  signatures?: SignatureBoxConfig[];
}

export interface ProductReleaseOverride {
  titleFa?: string;
  titleEn?: string;
  formCode?: string;
  subHeading?: string;
  documents?: string[];
  /** Supports {batchNo} placeholder */
  deliveryParagraph?: string;
  /** Supports {batchNo} placeholder */
  defectClearanceParagraph?: string;
  signatures?: SignatureBoxConfig[];
}

/**
 * Sparse per-MBR overrides for the fixed pages (from Page 1 Cover to the final Product Release
 * page), extracted from Word when a form differs from the standard template or edited prior to
 * saving the import. Omitted when everything matches the standard templates.
 */
export interface FixedPagesConfig {
  header?: FixedHeaderOverride;
  cover?: CoverPageOverride;
  requestAndToc?: RequestAndTocOverride;
  primaryWeighing?: PrimaryWeighingOverride;
  lineClearance?: LineClearanceOverride;
  deviation?: DeviationOverride;
  packagingControl?: PackagingControlOverride;
  inProcessAnalysis?: InProcessAnalysisOverride;
  labelVerification?: LabelVerificationOverride;
  efficiency?: EfficiencyOverride;
  stageReconciliation?: StageReconciliationOverride;
  productRelease?: ProductReleaseOverride;
  bomMeta?: TableFormMetaOverride;
  reconciliationMeta?: TableFormMetaOverride;
  weighingPackagingMeta?: TableFormMetaOverride;
  mixedLotsMeta?: TableFormMetaOverride;
}

export type FixedPageKey = keyof FixedPagesConfig;

/**
 * Pellet unit records: a production record is issued as several lots (OPP5081341 … OPP5081344),
 * a packaging record blends lots whose weights add up to its batch size.
 */
export type PelletRole = 'PRODUCTION' | 'PACKAGING';

/** A lot blended into a pellet packaging batch, with its weight in kg */
export interface MixedLot {
  batchNo: string;
  weight: number;
}

export interface PackagingMaterialRow {
  id: string;
  materialName: string;
  unit: string;
  labNo: string;
  requestedAmount: string;
  consumedAmount: string;
  signature: string;
}

export interface IpqcTestRow {
  id: string;
  operationStage: string;
  testType: string;
  requestNo: string;
  results: string;
  analyzer: string;
  signature: string;
}

export interface ReconciliationRow {
  id: string;
  materialName: string;
  labNo: string;
  standardBomAmount: string;
  unit: string;
  receivedFromWarehouseA: string;
  actualConsumedB: string;
  excessRequestedE: string;
  wasteAmountC: string;
  returnableToWarehouseD: string;
  reconciliationResult: string;
  yieldPercent: string;
  remarks: string;
}

export interface FinalPackRow {
  packNo: number;
  grossWeight: string;
  tareWeight: string;
  netWeight: string;
  operator: string;
  departmentHead: string;
  reweight: string;
}

export interface ChecklistItemState {
  warehouse?: 'YES' | 'NO' | 'NA' | null;
  production?: 'YES' | 'NO' | 'NA' | null;
  ipqc?: 'YES' | 'NO' | 'NA' | null;
  status?: 'YES' | 'NO' | null;
}

/**
 * An issued Batch Production Record.
 *
 * Holds the batch header, lifecycle and execution data, plus a frozen snapshot of the
 * recipe (BOM, steps, form rows) copied from the Master Batch Record version it was
 * issued from. Recipe fields must never be edited on an issued batch: changes go through
 * a new MBR version (see `src/domain/mbr.ts`).
 */
/**
 * Yield reference of a product (TEM-QA-SOP-022 §7-2-10-1): the expected quantity of product at
 * the reference batch size and the allowed yield range. Shown to the user for a visual comparison
 * with the returned paper record; not printed.
 */
export interface YieldReference {
  /** Expected product quantity at the MBR reference size (on a batch: at its own size) */
  standardQuantity: number | null;
  unit: string;
  minPercent: number | null;
  maxPercent: number | null;
}

/** Final yield of a returned batch against the allowed range */
export type YieldStatus = 'IN_RANGE' | 'BELOW' | 'ABOVE';

/** Hand-over of the paper record from production, checked by eye (no page scanning) */
export interface BatchReturnCheck {
  returnDateFa: string;
  byName: string;
  byUserId?: string;
  atIso: string;
}

/** Decision of the QA manager / quality deputy on a deviation or an out-of-range yield */
export type QaReviewDecision = 'ACCEPTED' | 'REPROCESS' | 'REJECTED';
export type QaReviewReason = 'DEVIATION' | 'YIELD';

/** QA review of a returned batch with a deviation or an out-of-range yield (TEM-QA-SOP-022 §7-2-10, note 7) */
export interface BatchQaReview {
  status: 'PENDING' | QaReviewDecision;
  reasons: QaReviewReason[];
  requestedAtIso: string;
  decidedBy?: string;
  decidedByUserId?: string;
  decidedAtIso?: string;
  note?: string;
  /** Reprocess batch requested after a REPROCESS decision */
  reprocessBatchNo?: string;
}

/** Destruction of the retained paper record after expiry + 1 year (TEM-QA-SOP-022 note 10, TEM-QA-SOP-001) */
export interface BatchDestruction {
  dateFa: string;
  /** Number of the destruction minutes / form */
  reference: string;
  note?: string;
  byName: string;
  byUserId?: string;
  atIso: string;
}

export interface BprProduct {
  id: string;
  /** Stable product identity shared by every MBR version of this product */
  productId: string;
  /** The exact MBR version this batch was issued from */
  mbrId: string;
  mbrVersion: number;
  /** Set on documents that are previews of an MBR (not issued batches); printed as SPECIMEN */
  isSpecimen?: boolean;
  /** Optimistic-concurrency token set by the server; send it back with updates */
  rowVersion?: number;
  code: string;
  nameFa: string;
  nameEn: string;
  productType: ProductType;
  isMainProduct: boolean; // اصلی vs حدواسط checkbox on Page 2
  unitId: ProductionUnitId;
  batchNo: string;
  batchSize: string;
  batchSizeNumeric: number;
  batchSizeUnit: string;
  issueDateEn: string; // e.g. "30/05/2026"
  issueDateFa: string; // e.g. "۱۴۰۵/۰۳/۰۹"
  permissionDateFa: string;
  documentNo: string;
  requesterName: string;
  requesterRole: string;
  approverName: string;
  approverRole: string;
  requestRemarks: string;
  previousProductNameAndBatch: string;
  sectionName: string;
  /** Batch Documentation Lifecycle & Statistics Tracking */
  shamsiYear: string; // e.g. "1405", "1404", "1403"
  status: 'IN_PROGRESS' | 'COMPLETED_RETURNED' | 'ARCHIVED';
  returnDateFa?: string; // تاریخ برگشت بچ‌رکورد تکمیل شده
  archiveDateFa?: string; // تاریخ بایگانی نهایی در آرشیو تضمین کیفیت
  hasDeviation: boolean; // وضعیت انحراف
  deviationDescription?: string; // شرح انحراف
  /** Number of the deviation report form (TEM-QA-SOP-013/F.01) */
  deviationFormNo?: string;
  /** Final yield (%) read from the returned paper record (form F.11), for the reports */
  yieldPercent?: number;
  yieldStatus?: YieldStatus;
  /** Recorded when the returned record was handed over and checked by eye */
  returnCheck?: BatchReturnCheck;
  /** Open or decided QA review of a deviation / out-of-range yield; archiving waits for it */
  qaReview?: BatchQaReview;
  /** Product expiry date (Shamsi); the record is retained until one year after it */
  expiryDateFa?: string;
  /** Recorded when the retained paper record was destroyed; the electronic record is kept */
  destruction?: BatchDestruction;
  /** Form codes the batch was issued with (TEM-QA-SOP-022 annexes); absent: the current list */
  formCodes?: Partial<Record<'REQUEST' | 'CHECKLIST' | FormId, string>>;
  yieldReference?: YieldReference;
  isReprocessed: boolean; // آیا این بچ نیاز به ری‌پروسس پیدا کرده است؟
  reprocessReason?: string; // علت ری‌پروسس
  isReprocessBatch?: boolean; // آیا خود این بچ یک بچ ری‌پروسس‌شده است؟
  parentBatchNo?: string; // شماره بچ اصلی/مادر
  reprocessChildrenBatchNos?: string[]; // لیست شماره بچ‌های ری‌پروسس مشتق‌شده
  /** Batch number the reprocess numbering hangs off (MOE5040702 for MOE5040702.1 and .2) */
  reprocessRootBatchNo?: string;
  /** The parent batch was issued before the software (on paper): only its number is known */
  parentOutsideSystem?: boolean;
  /** QA manager approval of a reprocess batch; it cannot be printed while pending */
  reprocessApproval?: ReprocessApproval;
  /** Blended batch (بچ مخلوطی): several batches of the product blended into one */
  isBlendBatch?: boolean;
  /** Batches recorded as blended into this one (traceability; the paper form is attached) */
  blendSourceBatchNos?: string[];
  /** Pellet production lot: the group number (OPP508134), this lot (1…n) and the number of lots */
  lotGroupNo?: string;
  lotIndex?: number;
  lotCount?: number;
  /** Pellet packaging batch: the lots blended into it; the batch size is their total weight */
  mixedLots?: MixedLot[];
  pelletRole?: PelletRole;
  /**
   * Set on batches of the catalog list: their recipe and form content (BOM, steps, forms' rows)
   * is left out and loaded when the batch is opened (GET /api/batches/:id)
   */
  summary?: true;
  bomItems: BomItem[];
  manufacturingSteps: ManufacturingStep[];
  packagingMaterials: PackagingMaterialRow[];
  ipqcTests: IpqcTestRow[];
  reconciliationRows: ReconciliationRow[];
  finalPackContainers: FinalPackRow[];
  /** Forms included in this record; undefined = the default set of the product type */
  forms?: FormId[];
  /** Forms outside the standard ones (فرم ضمیمه), in the order printed */
  extraForms?: ExtraForm[];
  /** Sparse overrides for the fixed pages of this record */
  fixedPages?: FixedPagesConfig;
  /** Custom column widths for the Manufacturing Steps table (product-wide and/or per steps page) */
  stepColumnWidths?: StepColumnWidthsConfig;
  /** Batch size / MBR reference size used to compute the amounts of this batch */
  scaleFactor?: number;
  /** Digital interactive fill states */
  digitalData: {
    tocStatus: Record<string, boolean>;
    primaryWeighingChecks: Record<number, ChecklistItemState>;
    lineClearanceChecks: Record<number, 'YES' | 'NO' | null>;
    /** By item number; the second question of a two-question item is keyed `'<n>-2'` */
    secondaryWeighingChecks: Record<number | string, 'YES' | 'NO' | null>;
    prePackagingChecks: Record<number, 'APPROVED' | 'REJECTED' | null>;
    postPackagingChecks: Record<number, 'APPROVED' | 'REJECTED' | null>;
    deviationNotes: string;
    labelSampleText: string;
    producedAmount: string;
    standardExpectedAmount: string;
    efficiencyPercent: string;
    calculationNotes: string;
    finalDisposition: 'APPROVED' | 'BLENDED' | 'REJECTED' | 'HOLD' | null;
    ipqcOverallResult: 'PASS' | 'REJECT' | null;
    ipqcRemarks: string;
    labelsUsed: string;
    labelsWasted: string;
    labelsReturned: string;
    hologramCount: string;
    packagingPermitNo: string;
    packagingDate: string;
    packagingShift: string;
    packagingLocation: string;
    packagingType: string;
    totalBatchWeight: string;
    numberOfPackages: string;
    packagingRemarks: string;
  };
}

export type BprPageType =
  | 'COVER'
  | 'REQUEST_AND_TOC'
  | 'MIXED_LOTS'
  | 'BOM_SHEET'
  | 'PRIMARY_WEIGHING'
  | 'LINE_CLEARANCE_SECONDARY_WEIGHING'
  | 'MANUFACTURING_STEPS'
  | 'DEVIATION_ATTACHMENT'
  | 'PACKAGING_CONTROL'
  | 'IN_PROCESS_ANALYSIS'
  | 'LABEL_VERIFICATION'
  | 'EFFICIENCY_AND_FINAL_STATUS'
  | 'STAGE_RECONCILIATION'
  | 'BATCH_RECONCILIATION'
  | 'WEIGHING_AND_PACKAGING'
  | 'PRODUCT_RELEASE'
  | 'EXTRA_FORM';

/** Forms printed on landscape A4 sheets (wide tables); every other page is portrait */
export const LANDSCAPE_PAGE_TYPES: readonly BprPageType[] = ['BATCH_RECONCILIATION'];
export const isLandscapePage = (pageType: BprPageType) => LANDSCAPE_PAGE_TYPES.includes(pageType);

export interface TocDocumentEntry {
  code: string; // e.g. "۱-۱", "۲-۱", ..., "۱۲-۱"
  codeEn: string; // "1-1" .. "12-1"
  titleFa: string;
  formCode: string;
  startPage: number;
  endPage: number;
  pageCount: number;
}

/** Multi-page forms whose rows are split across A4 pages */
export type ChunkSection = 'BOM' | 'STEPS' | 'RECONCILIATION' | 'PACKAGING' | `EXTRA:${string}`;

export interface RenderedBprPage {
  pageNumber: number;
  totalPages: number;
  pageType: BprPageType;
  formCode: string;
  titleFa: string;
  titleEn: string;
  tocCode?: string;
  /** Chunk metadata for multi-page forms */
  chunkSection?: ChunkSection;
  /** Index of the first row of this page within its section (key for fit limits) */
  chunkStartIndex?: number;
  /** Number of rows placed on this page */
  chunkItemCount?: number;
  chunkIndex?: number;
  totalChunks?: number;
  bomChunk?: {
    items: BomItem[];
    startIndex: number;
  };
  stepsChunk?: {
    steps: ManufacturingStep[];
    startIndex: number;
    sectionTitleFa?: string;
    sectionTitleEn?: string;
    includeTopSignOff?: boolean;
  };
  reconciliationChunk?: {
    rows: ReconciliationRow[];
    startIndex: number;
  };
  packagingChunk?: {
    rows: FinalPackRow[];
    startIndex: number;
  };
  /** An extra form's page: its header rows, then this page's blocks of rows */
  extraFormChunk?: {
    form: ExtraForm;
    /** Indexes in `form.grid.rows` printed on this page, header rows first */
    rowIndexes: number[];
    /** Index of the first block of the page (its `data-edit-ref`) */
    startBlock: number;
    /** Rows of the page that start a block, by printed index: the block's index */
    blockStarts: Record<number, number>;
  };
}

export interface BprPaginationResult {
  totalPages: number;
  pages: RenderedBprPage[];
  tocEntries: TocDocumentEntry[];
  summary: {
    bomPages: number;
    manufacturingStepPages: number;
    reconciliationPages: number;
    packagingPages: number;
  };
}

/** Fields copied from the MBR into each issued batch and frozen there. */
export interface MbrRecipe {
  forms?: FormId[];
  /** Expected product quantity and allowed yield range; for the user's comparison, not printed */
  yieldReference?: YieldReference;
  /** Pellet unit record type; changes how batches are issued and printed */
  pelletRole?: PelletRole;
  bomItems: BomItem[];
  manufacturingSteps: ManufacturingStep[];
  packagingMaterials: PackagingMaterialRow[];
  ipqcTests: IpqcTestRow[];
  reconciliationRows: ReconciliationRow[];
  finalPackContainers: FinalPackRow[];
  /** Forms outside the standard ones (فرم ضمیمه) */
  extraForms?: ExtraForm[];
  /** Sparse overrides for the fixed pages of this record */
  fixedPages?: FixedPagesConfig;
  /** Custom column widths for the Manufacturing Steps table (product-wide and/or per steps page) */
  stepColumnWidths?: StepColumnWidthsConfig;
}

/**
 * Master Batch Record lifecycle (ISA-88 master recipe / EU GMP Ch.4 controlled document):
 * DRAFT -> IN_REVIEW -> EFFECTIVE -> SUPERSEDED. Only DRAFT is editable and only
 * EFFECTIVE can issue batches. At most one EFFECTIVE version exists per product.
 */
export type MbrStatus = 'DRAFT' | 'IN_REVIEW' | 'EFFECTIVE' | 'SUPERSEDED';

export interface MbrHistoryEntry {
  atIso: string;
  action: 'CREATED' | 'SUBMITTED' | 'RETURNED_TO_DRAFT' | 'APPROVED' | 'SUPERSEDED';
  /** Display name of the person (or 'Migration' / 'System') */
  by: string;
  /** Authenticated user id, when the action was taken by a logged-in user */
  byUserId?: string;
  note?: string;
}

export interface MasterBatchRecord extends MbrRecipe {
  /** Listed without its recipe content (the catalog); loaded in full when the version is opened */
  summary?: true;
  /** Unique per version */
  id: string;
  /** Shared by all versions of the same product */
  productId: string;
  version: number;
  status: MbrStatus;
  code: string;
  nameFa: string;
  nameEn: string;
  productType: ProductType;
  isMainProduct: boolean;
  unitId: ProductionUnitId;
  sectionName: string;
  documentNo: string;
  /** Default batch size proposed when issuing a batch from this version */
  defaultBatchSize: string;
  defaultBatchSizeNumeric: number;
  batchSizeUnit: string;
  changeReason: string;
  /** Loaded from an existing record during the initial load, without a change request */
  initialLoad?: boolean;
  /** Set on reprocess methods: the product whose batches this recipe reprocesses */
  reprocessOfProductId?: string;
  /** Set on blending methods: the product whose batches this recipe blends (بچ مخلوطی) */
  blendOfProductId?: string;
  /** Change request (form F.07.00) this version was opened on */
  changeRequestId?: string;
  changeRequestNo?: string;
  approvedBy?: string;
  approvedAtIso?: string;
  history: MbrHistoryEntry[];
  /** Optimistic-concurrency token set by the server; send it back with updates */
  rowVersion?: number;
}

export interface ReprocessApproval {
  status: 'PENDING' | 'APPROVED';
  requestedBy: string;
  requestedByUserId?: string;
  requestedAtIso: string;
  approvedBy?: string;
  approvedAtIso?: string;
}

/** Batch-specific values entered by QA when issuing a batch from an effective MBR. */
export interface BatchIssueHeader {
  batchNo: string;
  batchSize: string;
  batchSizeNumeric: number;
  issueDateFa: string;
  issueDateEn: string;
  shamsiYear: string;
  previousProductNameAndBatch: string;
  requesterName: string;
  requesterRole: string;
  approverName: string;
  approverRole: string;
  requestRemarks: string;
  /** Pellet packaging: lots blended into the batch (the batch size is their total) */
  mixedLots?: MixedLot[];
}

export interface BatchRangeIssue {
  requestId?: string;
  firstBatchNo: string;
  lastBatchNo: string;
  /** One reviewed value per batch, in sequence order. */
  previousBatches: string[];
}
