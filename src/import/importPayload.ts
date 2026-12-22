/**
 * Shape check of an imported recipe as received by the server: rebuilds BOM rows and steps from
 * the known fields only, with length limits, so a request cannot store arbitrary data.
 */
import type {
  ExtraForm,
  BomItem,
  BomQuantity,
  FinalPackRow,
  FixedPagesConfig,
  FormId,
  IpqcTestRow,
  ManufacturingStep,
  MeasurementSubRow,
  PackagingMaterialRow,
  PrimaryWeighingItemConfig,
  ProcessParameter,
  ReconciliationRow,
  SignatureBoxConfig,
  StageReconciliationRowConfig,
  StepChart,
  StepChartGrid,
  StepChartGridCell,
  StepColumnWidths,
  StepColumnWidthsConfig,
  TableFormMetaOverride,
} from '../types/bpr';
import { FORM_DEFINITIONS } from '../domain/recipe';
import { pruneFixedPages } from '../domain/fixedPages';
import { normalizeStepColumnWidths, pruneStepColumnWidths } from '../domain/stepColumns';

export const IMPORT_LIMITS = { bomRows: 500, steps: 1000, measurementsPerStep: 30, text: 2000 };

export class ImportPayloadError extends Error {}

const text = (v: unknown, max = IMPORT_LIMITS.text) => (typeof v === 'string' ? v.slice(0, max) : '');
const optText = (v: unknown) => (typeof v === 'string' && v.trim() ? v.slice(0, IMPORT_LIMITS.text) : undefined);
const id = (v: unknown, prefix: string, i: number) =>
  typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : `${prefix}-${i}-${Math.random().toString(36).slice(2, 8)}`;

function quantity(v: unknown): BomQuantity | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const q = v as Record<string, unknown>;
  if (typeof q.value !== 'number' || !Number.isFinite(q.value) || q.value < 0) return undefined;
  const out: BomQuantity = {
    value: q.value,
    scaling: q.scaling === 'FIXED' ? 'FIXED' : 'PROPORTIONAL',
    decimals: decimals(q.decimals),
  };
  const t = (q.tolerance ?? null) as Record<string, unknown> | null;
  if (t && typeof t === 'object' && finite(t.value) && (t.value as number) >= 0) {
    out.tolerance = { kind: t.kind === 'ABSOLUTE' ? 'ABSOLUTE' : 'PERCENT', value: t.value as number };
  }
  return out;
}

const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const decimals = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 6 ? Math.floor(v) : 0);

/** A structured process parameter of a measurement row, set in the editor before saving */
function parameter(v: unknown): ProcessParameter | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const p = v as Record<string, unknown>;
  const out: ProcessParameter = {
    label: text(p.label, 100),
    unit: text(p.unit, 40),
    critical: p.critical === true,
    scaling: p.scaling === 'PROPORTIONAL' ? 'PROPORTIONAL' : 'FIXED',
    decimals: decimals(p.decimals),
  };
  for (const key of ['target', 'min', 'max'] as const) if (finite(p[key])) out[key] = p[key] as number;
  return out.label || out.target !== undefined || out.min !== undefined || out.max !== undefined ? out : undefined;
}

export function sanitizeImportedBom(input: unknown): BomItem[] {
  if (!Array.isArray(input)) throw new ImportPayloadError('ردیف‌های BOM ارسال نشده است.');
  if (input.length > IMPORT_LIMITS.bomRows) throw new ImportPayloadError('تعداد ردیف‌های BOM بیش از حد مجاز است.');
  return input.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const item: BomItem = {
      id: id(r.id, 'bom', i),
      materialCode: text(r.materialCode, 100),
      materialName: text(r.materialName),
      unit: text(r.unit, 100),
      standardAmount: text(r.standardAmount, 100),
      deliveredAmount: '',
      labNo: '',
      remarks: '',
    };
    const q = quantity(r.quantity);
    if (q) item.quantity = q;
    if (r.amountGroupHidden === true) item.amountGroupHidden = true;
    if (typeof r.amountGroupSpan === 'number' && r.amountGroupSpan > 1) item.amountGroupSpan = Math.min(Math.floor(r.amountGroupSpan), 50);
    return item;
  });
}

export function sanitizeImportedSteps(input: unknown): ManufacturingStep[] {
  if (!Array.isArray(input)) throw new ImportPayloadError('مراحل تولید ارسال نشده است.');
  if (input.length > IMPORT_LIMITS.steps) throw new ImportPayloadError('تعداد مراحل تولید بیش از حد مجاز است.');
  return input.map((raw, i) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(s.measurements) ? s.measurements.slice(0, IMPORT_LIMITS.measurementsPerStep) : [];
    const measurements: MeasurementSubRow[] = rows.map((m, j) => {
      const mm = (m ?? {}) as Record<string, unknown>;
      const row: MeasurementSubRow = { id: id(mm.id, `m${i}`, j), resultPrompt: text(mm.resultPrompt, 300), finalAdjustment: text(mm.finalAdjustment, 300) };
      const param = parameter(mm.parameter);
      if (param) row.parameter = param;
      // 2 to 60 mm in half-millimetre steps; anything else leaves the blank as it was
      if (finite(mm.resultLineMm) && (mm.resultLineMm as number) >= 2 && (mm.resultLineMm as number) <= 60) row.resultLineMm = Math.round((mm.resultLineMm as number) * 2) / 2;
      if (mm.noResultLine === true) row.noResultLine = true;
      return row;
    });
    const step: ManufacturingStep = {
      id: id(s.id, 'step', i),
      equipmentName: text(s.equipmentName, 300),
      operationDescription: text(s.operationDescription),
      measurements: measurements.length ? measurements : [{ id: `m${i}-0`, resultPrompt: '-', finalAdjustment: '-' }],
    };
    const group = optText(s.equipmentGroupKey);
    if (group) step.equipmentGroupKey = group.slice(0, 80);
    const fa = optText(s.sectionTitleFa);
    const en = optText(s.sectionTitleEn);
    if (fa) step.sectionTitleFa = fa;
    if (en) step.sectionTitleEn = en;
    if (s.forceNewPage === true) step.forceNewPage = true;
    if (s.critical === true) step.critical = true;
    if (s.includeTopSignOff === true) step.includeTopSignOff = true;
    if (s.remarksRow === true) step.remarksRow = true;
    const chart = sanitizeChart(s.chart);
    if (chart) step.chart = chart;
    return step;
  });
}

const textList = (v: unknown, maxItems: number, max = 300) =>
  Array.isArray(v) ? v.slice(0, maxItems).map((x) => text(x, max)).filter(Boolean) : [];

/** A blank control chart of a step (pellet drying / FBC charts) */
export function sanitizeChart(v: unknown): StepChart | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const c = v as Record<string, unknown>;
  const columns = textList(c.columns, 16, 200);
  if (columns.length === 0) return undefined;
  const rows = typeof c.rows === 'number' && Number.isFinite(c.rows) ? Math.min(Math.max(Math.floor(c.rows), 1), 40) : 1;
  const cellTexts = Array.isArray(c.cellTexts)
    ? c.cellTexts
        .slice(0, 40)
        .map((raw) => (raw ?? {}) as Record<string, unknown>)
        .filter((t) => Number.isInteger(t.row) && Number.isInteger(t.column))
        .map((t) => ({ row: t.row as number, column: t.column as number, text: text(t.text, 300) }))
        .filter((t) => t.row >= 0 && t.row < rows && t.column >= 0 && t.column < columns.length && t.text)
    : [];
  const grid = sanitizeGrid(c.grid);
  return {
    title: text(c.title, 300),
    notesBefore: textList(c.notesBefore, 6),
    columns,
    rows,
    notesAfter: textList(c.notesAfter, 6),
    ...(cellTexts.length ? { cellTexts } : {}),
    ...(grid ? { grid } : {}),
  };
}

/** The Word layout of a chart: widths, rows of cells with spans, bounded */
function sanitizeGrid(v: unknown, maxRows = 60): StepChartGrid | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const g = v as Record<string, unknown>;
  if (!Array.isArray(g.widths) || !Array.isArray(g.rows)) return undefined;
  const widths = g.widths.slice(0, 30).map((w) => (typeof w === 'number' && Number.isFinite(w) && w >= 0 ? w : 0));
  if (widths.length === 0) return undefined;
  const cols = widths.length;
  const rowCount = Math.min(g.rows.length, maxRows);
  const rows: StepChartGridCell[][] = g.rows.slice(0, maxRows).map((row, r) =>
    (Array.isArray(row) ? row.slice(0, cols) : [])
      .map((raw) => (raw ?? {}) as Record<string, unknown>)
      .filter((c) => Number.isInteger(c.col) && Number.isInteger(c.span) && Number.isInteger(c.rowSpan))
      .map((c) => {
        const col = Math.min(Math.max(c.col as number, 0), cols - 1);
        const cell: StepChartGridCell = {
          col,
          span: Math.min(Math.max(c.span as number, 1), cols - col),
          rowSpan: Math.min(Math.max(c.rowSpan as number, 1), rowCount - r),
          text: text(c.text, 300),
        };
        if (c.head === true) cell.head = true;
        if (c.align === 'right' || c.align === 'center' || c.align === 'left') cell.align = c.align;
        return cell;
      })
  );
  return { widths, rows, ...(g.fullWidth === true ? { fullWidth: true } : {}) };
}

export function sanitizeImportedPackaging(input: unknown): PackagingMaterialRow[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return input.slice(0, 60).map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      id: id(r.id, 'pkg', i),
      materialName: text(r.materialName, 300),
      unit: text(r.unit, 100),
      labNo: '',
      requestedAmount: text(r.requestedAmount, 100),
      consumedAmount: '',
      signature: '',
    };
  });
}

// --- Rows of the fixed forms, edited before the import is saved ------------------------

const KNOWN_FORMS = new Set<string>(FORM_DEFINITIONS.map((f) => f.id));

/**
 * Extra forms (فرم ضمیمه): at most 20, each a titled table of at most 150 rows placed after a known
 * form or at the end; a form without a table is dropped. Used on import and on each draft save.
 */
export function sanitizeImportedExtraForms(input: unknown): ExtraForm[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return input.slice(0, 20).flatMap((raw, i): ExtraForm[] => {
    const f = (raw ?? {}) as Record<string, unknown>;
    const grid = sanitizeGrid(f.grid, 150);
    if (!grid || grid.rows.length === 0) return [];
    const after = f.after === 'END' || (typeof f.after === 'string' && KNOWN_FORMS.has(f.after)) ? (f.after as ExtraForm['after']) : 'END';
    const form: ExtraForm = { id: id(f.id, 'xf', i), titleFa: text(f.titleFa, 300), after, grid };
    const code = text(f.formCode, 100);
    if (code) form.formCode = code;
    if (Number.isInteger(f.headerRows) && (f.headerRows as number) > 0) form.headerRows = Math.min(f.headerRows as number, 20, grid.rows.length);
    return [form];
  });
}

/** Forms chosen for the record: known ids only, each once; nothing when none was sent */
export function sanitizeImportedForms(input: unknown): FormId[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return [...new Set(input.filter((f): f is FormId => typeof f === 'string' && KNOWN_FORMS.has(f)))];
}

/** Rows of a fixed form: every listed field as bounded text, at most `max` rows */
function textRows<T extends { id: string }>(input: unknown, max: number, prefix: string, fields: Array<Exclude<keyof T, 'id'>>): T[] | undefined {
  if (!Array.isArray(input)) return undefined;
  if (input.length > max) throw new ImportPayloadError('تعداد ردیف‌های فرم بیش از حد مجاز است.');
  return input.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const row = { id: id(r.id, prefix, i) } as Record<string, string>;
    for (const f of fields) row[f as string] = text(r[f as string], 300);
    return row as unknown as T;
  });
}

export const sanitizeImportedReconciliation = (input: unknown) =>
  textRows<ReconciliationRow>(input, 100, 'rec-row', [
    'materialName',
    'labNo',
    'standardBomAmount',
    'unit',
    'receivedFromWarehouseA',
    'actualConsumedB',
    'excessRequestedE',
    'wasteAmountC',
    'returnableToWarehouseD',
    'reconciliationResult',
    'yieldPercent',
    'remarks',
  ]);

export const sanitizeImportedIpqc = (input: unknown) =>
  textRows<IpqcTestRow>(input, 60, 'ipqc-row', ['operationStage', 'testType', 'requestNo', 'results', 'analyzer', 'signature']);

/** Containers of the weighing and packaging form, numbered 1.. in order */
export function sanitizeImportedPackContainers(input: unknown): FinalPackRow[] | undefined {
  if (!Array.isArray(input)) return undefined;
  if (input.length > 500) throw new ImportPayloadError('تعداد ظروف فرم توزین و بسته‌بندی بیش از حد مجاز است.');
  return input.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      packNo: i + 1,
      grossWeight: text(r.grossWeight, 100),
      tareWeight: text(r.tareWeight, 100),
      netWeight: text(r.netWeight, 100),
      operator: text(r.operator, 100),
      departmentHead: text(r.departmentHead, 100),
      reweight: text(r.reweight, 100),
    };
  });
}

// --- Fixed-page overrides, edited in the Word import page before saving ---------------

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const boundedStr = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' ? v.slice(0, max) : undefined;

const boundedStrList = (v: unknown, maxItems: number, maxLen: number): string[] | undefined =>
  Array.isArray(v) ? v.slice(0, maxItems).filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, maxLen)) : undefined;

function sanitizeSignatures(v: unknown): SignatureBoxConfig[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 8).flatMap((raw): SignatureBoxConfig[] => {
    const r = asRecord(raw);
    if (!r) return [];
    const label = boundedStr(r.label, 200);
    if (label === undefined) return [];
    const box: SignatureBoxConfig = { label };
    const labelEn = boundedStr(r.labelEn, 200);
    if (labelEn) box.labelEn = labelEn;
    const subLabel = boundedStr(r.subLabel, 200);
    if (subLabel) box.subLabel = subLabel;
    return [box];
  });
}

function sanitizePrimaryWeighingItems(v: unknown): PrimaryWeighingItemConfig[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 40).flatMap((raw): PrimaryWeighingItemConfig[] => {
    const r = asRecord(raw);
    if (!r) return [];
    const itemText = boundedStr(r.text, 600);
    if (itemText === undefined) return [];
    return [{ text: itemText, hasProductionCheck: r.hasProductionCheck === true }];
  });
}

function sanitizeSecondaryItems(v: unknown): Array<string | string[]> | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 40).flatMap((raw): Array<string | string[]> => {
    if (typeof raw === 'string') return [raw.slice(0, 600)];
    if (Array.isArray(raw)) {
      const parts = raw.slice(0, 4).filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, 600));
      return parts.length ? [parts] : [];
    }
    return [];
  });
}

function sanitizeStageRows(v: unknown): StageReconciliationRowConfig[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 15).flatMap((raw): StageReconciliationRowConfig[] => {
    const r = asRecord(raw);
    if (!r) return [];
    const label = boundedStr(r.label, 200);
    if (label === undefined) return [];
    const sub = boundedStr(r.sub, 200);
    return [sub ? { label, sub } : { label }];
  });
}

function pickStrFields<T extends object>(
  raw: Record<string, unknown>,
  spec: Array<[keyof T & string, number]>
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, max] of spec) {
    const val = boundedStr(raw[key], max);
    if (val !== undefined) out[key] = val;
  }
  return out as Partial<T>;
}

function sanitizeTableFormMeta(v: unknown): TableFormMetaOverride | undefined {
  const r = asRecord(v);
  if (!r) return undefined;
  const out: TableFormMetaOverride = pickStrFields<TableFormMetaOverride>(r, [
    ['titleFa', 300],
    ['titleEn', 300],
    ['formCode', 80],
    ['remarksLabel', 200],
    ['formula1', 400],
    ['formula2', 400],
  ]);
  const signatures = sanitizeSignatures(r.signatures);
  if (signatures) out.signatures = signatures;
  return Object.keys(out).length ? out : undefined;
}

/**
 * Validates and bounds fixed-page overrides sent with a Word import, stripping unknown fields and
 * pruning any field that matches the standard template. Returns undefined when everything matches
 * the standard templates.
 */
export function sanitizeImportedFixedPages(input: unknown): FixedPagesConfig | undefined {
  const root = asRecord(input);
  if (!root) return undefined;
  const out: FixedPagesConfig = {};

  const header = asRecord(root.header);
  if (header) {
    out.header = pickStrFields(header, [
      ['companyFa', 200],
      ['companyEn', 200],
      ['requestHeaderFa', 300],
      ['requestHeaderEn', 300],
    ]);
  }

  const cover = asRecord(root.cover);
  if (cover) {
    out.cover = pickStrFields(cover, [
      ['mainTitleEn', 200],
      ['nameFaLabel', 200],
      ['nameEnLabel', 200],
      ['batchSizeLabel', 200],
      ['batchNoLabel', 200],
      ['issueDateLabel', 200],
      ['permissionTitleFa', 300],
      ['permissionTitleEn', 300],
      ['dateSignatureFa', 200],
      ['dateSignatureEn', 200],
    ]);
  }

  const requestAndToc = asRecord(root.requestAndToc);
  if (requestAndToc) {
    const docs = boundedStrList(requestAndToc.analysisDocs, 20, 300);
    const signatures = sanitizeSignatures(requestAndToc.signatures);
    out.requestAndToc = {
      ...pickStrFields(requestAndToc, [
        ['requestFormCode', 80],
        ['checklistFormCode', 80],
        ['defaultRemarks', 500],
        ['requesterLabel', 200],
        ['approverLabel', 200],
        ['checklistTitleFa', 300],
        ['checklistTitleEn', 300],
        ['section1TitleFa', 300],
        ['section1TitleEn', 300],
        ['section2TitleFa', 300],
        ['section2TitleEn', 300],
      ]),
      ...(docs ? { analysisDocs: docs } : {}),
      ...(signatures ? { signatures } : {}),
    };
  }

  const primaryWeighing = asRecord(root.primaryWeighing);
  if (primaryWeighing) {
    const items = sanitizePrimaryWeighingItems(primaryWeighing.items);
    const signatures = sanitizeSignatures(primaryWeighing.signatures);
    out.primaryWeighing = {
      ...pickStrFields(primaryWeighing, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['remarksLabel', 200],
      ]),
      ...(items ? { items } : {}),
      ...(signatures ? { signatures } : {}),
    };
  }

  const lineClearance = asRecord(root.lineClearance);
  if (lineClearance) {
    const clearanceItems = boundedStrList(lineClearance.clearanceItems, 40, 600);
    const clearanceSignatures = sanitizeSignatures(lineClearance.clearanceSignatures);
    const secondaryItems = sanitizeSecondaryItems(lineClearance.secondaryItems);
    const secondarySignatures = sanitizeSignatures(lineClearance.secondarySignatures);
    out.lineClearance = {
      ...pickStrFields(lineClearance, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['defaultSectionName', 200],
        ['clearanceTitle', 300],
        ['secondaryTitle', 300],
      ]),
      ...(clearanceItems ? { clearanceItems } : {}),
      ...(clearanceSignatures ? { clearanceSignatures } : {}),
      ...(secondaryItems ? { secondaryItems } : {}),
      ...(secondarySignatures ? { secondarySignatures } : {}),
    };
  }

  const deviation = asRecord(root.deviation);
  if (deviation) {
    const signatures = sanitizeSignatures(deviation.signatures);
    out.deviation = {
      ...pickStrFields(deviation, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['instructionFa', 800],
        ['instructionEn', 800],
      ]),
      ...(signatures ? { signatures } : {}),
    };
  }

  const packagingControl = asRecord(root.packagingControl);
  if (packagingControl) {
    const preChecks = boundedStrList(packagingControl.preChecks, 40, 600);
    const postChecks = boundedStrList(packagingControl.postChecks, 40, 600);
    const signatures = sanitizeSignatures(packagingControl.signatures);
    out.packagingControl = {
      ...pickStrFields(packagingControl, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['preTitle', 300],
        ['permitText', 600],
        ['preSignerTitle', 200],
        ['preSignerSub', 200],
        ['postTitle', 300],
        ['labelSummaryLine', 500],
        ['postSignerTitle', 200],
        ['postSignerSub', 200],
      ]),
      ...(preChecks ? { preChecks } : {}),
      ...(postChecks ? { postChecks } : {}),
      ...(signatures ? { signatures } : {}),
    };
  }

  const inProcessAnalysis = asRecord(root.inProcessAnalysis);
  if (inProcessAnalysis) {
    const signatures = sanitizeSignatures(inProcessAnalysis.signatures);
    out.inProcessAnalysis = {
      ...pickStrFields(inProcessAnalysis, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['testResultLabel', 200],
        ['remarksLabel', 200],
        ['stampTitleFa', 200],
        ['stampTitleEn', 200],
      ]),
      ...(signatures ? { signatures } : {}),
    };
  }

  const labelVerification = asRecord(root.labelVerification);
  if (labelVerification) {
    const signatures = sanitizeSignatures(labelVerification.signatures);
    out.labelVerification = {
      ...pickStrFields(labelVerification, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['areaTitleFa', 300],
        ['areaTitleEn', 300],
      ]),
      ...(signatures ? { signatures } : {}),
    };
  }

  const efficiency = asRecord(root.efficiency);
  if (efficiency) {
    const signatures = sanitizeSignatures(efficiency.signatures);
    out.efficiency = {
      ...pickStrFields(efficiency, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['amountUnit', 80],
        ['calculationsTitleFa', 300],
        ['calculationsTitleEn', 300],
        ['finalStatusTitleFa', 300],
        ['finalStatusTitleEn', 300],
        ['dispositionIntro', 600],
        ['approvedText', 600],
        ['deliveryWeightLabel', 200],
        ['deliveryCountLabel', 200],
        ['deliveryCountUnit', 80],
        ['deliveryTypeLabel', 200],
        ['deliveryTypeUnit', 80],
        ['blendedText', 600],
        ['rejectedText', 600],
        ['holdText', 600],
        ['remarksLabel', 200],
      ]),
      ...(signatures ? { signatures } : {}),
    };
  }

  const stageReconciliation = asRecord(root.stageReconciliation);
  if (stageReconciliation) {
    const stageHeaders = boundedStrList(stageReconciliation.stageHeaders, 15, 200);
    const rows = sanitizeStageRows(stageReconciliation.rows);
    const signatures = sanitizeSignatures(stageReconciliation.signatures);
    out.stageReconciliation = {
      ...pickStrFields(stageReconciliation, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['paramHeader', 200],
        ['remarksLabel', 200],
      ]),
      ...(stageHeaders ? { stageHeaders } : {}),
      ...(rows ? { rows } : {}),
      ...(signatures ? { signatures } : {}),
    };
  }

  const productRelease = asRecord(root.productRelease);
  if (productRelease) {
    const documents = boundedStrList(productRelease.documents, 20, 400);
    const signatures = sanitizeSignatures(productRelease.signatures);
    out.productRelease = {
      ...pickStrFields(productRelease, [
        ['titleFa', 300],
        ['titleEn', 300],
        ['formCode', 80],
        ['subHeading', 300],
        ['deliveryParagraph', 800],
        ['defectClearanceParagraph', 800],
      ]),
      ...(documents ? { documents } : {}),
      ...(signatures ? { signatures } : {}),
    };
  }

  const bomMeta = sanitizeTableFormMeta(root.bomMeta);
  if (bomMeta) out.bomMeta = bomMeta;
  const reconciliationMeta = sanitizeTableFormMeta(root.reconciliationMeta);
  if (reconciliationMeta) out.reconciliationMeta = reconciliationMeta;
  const weighingPackagingMeta = sanitizeTableFormMeta(root.weighingPackagingMeta);
  if (weighingPackagingMeta) out.weighingPackagingMeta = weighingPackagingMeta;
  const mixedLotsMeta = sanitizeTableFormMeta(root.mixedLotsMeta);
  if (mixedLotsMeta) out.mixedLotsMeta = mixedLotsMeta;

  return pruneFixedPages(out);
}

function readSixWidths(v: unknown): StepColumnWidths | undefined {
  if (!Array.isArray(v) || v.length !== 6) return undefined;
  if (!v.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 100)) return undefined;
  return normalizeStepColumnWidths(v);
}

/**
 * Validates and normalizes custom Manufacturing Steps column widths (default and per-page overrides).
 * Returns undefined when empty or equal to standard defaults.
 */
export function sanitizeStepColumnWidths(input: unknown): StepColumnWidthsConfig | undefined {
  const root = asRecord(input);
  if (!root) return undefined;
  const def = readSixWidths(root.default);
  const rawPages = asRecord(root.byPage);
  const byPage: Record<string, StepColumnWidths> = {};
  if (rawPages) {
    for (const [k, v] of Object.entries(rawPages).slice(0, 60)) {
      if (!/^[1-9]\d{0,2}$/.test(k)) continue;
      const widths = readSixWidths(v);
      if (widths) byPage[k] = widths;
    }
  }
  return pruneStepColumnWidths({
    ...(def ? { default: def } : {}),
    ...(Object.keys(byPage).length ? { byPage } : {}),
  });
}
