import {
  BomItem,
  BomQuantity,
  FormId,
  ManufacturingStep,
  MbrRecipe,
  MeasurementSubRow,
  PelletRole,
  ProcessParameter,
  ProductType,
  ReconciliationRow,
} from '../types/bpr';
import { parseResultPrompt } from '../utils/resultPrompt';
import { yieldReferenceProblems } from './yield';

/** Local copy: utils/pagination imports this module, so importing from it would be circular */
const toPersianDigits = (value: string | number) =>
  String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

// --- Forms -------------------------------------------------------------------------

export const FORM_DEFINITIONS: Array<{ id: FormId; titleFa: string; required?: boolean }> = [
  { id: 'MIXED_LOTS', titleFa: 'مواد بسته بندی مصرفی و جدول اطلاعات بچ های مخلوطی محصول میانی' },
  { id: 'BOM', titleFa: 'فرم بچ شیت', required: true },
  { id: 'PRIMARY_WEIGHING', titleFa: 'چک لیست توزین اولیه' },
  { id: 'LINE_CLEARANCE', titleFa: 'چک لیست پاکسازی خطوط و انجام توزین ثانویه' },
  { id: 'STEPS', titleFa: 'فرم مراحل تولید', required: true },
  { id: 'DEVIATION', titleFa: 'الصاق فرم انحراف و فرم توقف تولید' },
  { id: 'PACKAGING_CONTROL', titleFa: 'کنترل بسته بندی' },
  { id: 'IPQC', titleFa: 'آزمایشات حین فرآیند' },
  { id: 'LABEL', titleFa: 'فرم تایید مندرجات لیبل' },
  { id: 'EFFICIENCY', titleFa: 'راندمان و وضعیت نهایی محصول' },
  { id: 'STAGE_RECONCILIATION', titleFa: 'فرم Batch Reconciliation مراحل مختلف تولید' },
  { id: 'RECONCILIATION', titleFa: 'فرم تطبیق بچ' },
  { id: 'WEIGHING_PACKAGING', titleFa: 'توزین و بسته بندی' },
  { id: 'RELEASE', titleFa: 'فرم آزادسازی محصول' },
];

/** Pellet-only forms: chosen by the pellet record type, not offered to the other units by default */
const PELLET_FORMS: FormId[] = ['MIXED_LOTS', 'STAGE_RECONCILIATION'];
const ALL_FORMS = FORM_DEFINITIONS.map((f) => f.id).filter((f) => !PELLET_FORMS.includes(f));
/** Forms that existed before form selection; later forms are not added to those records */
const LEGACY_FORMS: FormId[] = ALL_FORMS.filter((f) => f !== 'RELEASE');

/** Forms of the pellet unit's records, in the order of their Word forms */
export const PELLET_FORM_SETS: Record<PelletRole, FormId[]> = {
  PRODUCTION: ['BOM', 'PRIMARY_WEIGHING', 'LINE_CLEARANCE', 'STEPS', 'DEVIATION', 'IPQC', 'EFFICIENCY', 'RECONCILIATION'],
  PACKAGING: [
    'MIXED_LOTS',
    'BOM',
    'STEPS',
    'DEVIATION',
    'PACKAGING_CONTROL',
    'IPQC',
    'LABEL',
    'EFFICIENCY',
    'STAGE_RECONCILIATION',
    'RECONCILIATION',
    'WEIGHING_PACKAGING',
    'RELEASE',
  ],
};

/** Title of a form in a record: the steps of a pellet packaging record are packaging steps */
export const formTitleFa = (id: FormId, record: { pelletRole?: PelletRole }) =>
  id === 'STEPS' && record.pelletRole === 'PACKAGING'
    ? 'فرم مراحل بسته بندی'
    : FORM_DEFINITIONS.find((f) => f.id === id)!.titleFa;

/**
 * Suggested form set for a product type, applied when a product is defined or its type
 * changes. Intermediates stay inside the plant: no packaging control or label forms.
 */
export function defaultFormsFor(productType: ProductType): FormId[] {
  if (productType === 'INTERMEDIATE') {
    return ALL_FORMS.filter((f) => f !== 'PACKAGING_CONTROL' && f !== 'LABEL');
  }
  return [...ALL_FORMS];
}

/**
 * Forms of a record in print order; required forms are always included. Records created
 * before form selection existed (`forms` undefined) keep the forms of that time, so documents
 * already issued keep their page numbering.
 */
export function resolveForms(record: { forms?: FormId[] }): FormId[] {
  const chosen = new Set(record.forms ?? LEGACY_FORMS);
  return FORM_DEFINITIONS.filter((f) => f.required || chosen.has(f.id)).map((f) => f.id);
}

// --- Numbers -----------------------------------------------------------------------

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Parses "۶۰۰", "۰/۰۵", "4.5", "1,200" (Persian '/' or '٫' as decimal separator) */
export function parseLocalizedNumber(text: string | undefined | null): number | null {
  if (text === undefined || text === null) return null;
  const normalized = String(text)
    .trim()
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[,،٬\s]/g, '')
    .replace(/[/٫]/g, '.');
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  return Number(normalized);
}

function decimalsOf(text: string): number {
  const m = /[./٫]([0-9۰-۹]+)\s*$/.exec(text.trim());
  return m ? m[1].length : 0;
}

export function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/** Drops trailing zeros of the fraction only: "660" stays, "8.50" becomes "8.5", "2.00" becomes "2" */
function trimDecimals(fixed: string): string {
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}

/** Persian digits, '/' as decimal separator (as on the company's forms), trailing zeros dropped */
export function formatAmount(value: number, decimals: number): string {
  return toPersianDigits(trimDecimals(roundTo(value, decimals).toFixed(decimals))).replace('.', '/');
}

/**
 * An amount as printed in the standard column of the batch sheet: a decimal point («۱.۵») where the
 * stored text has the slash amounts were written with («۱/۵»)
 */
export const withDecimalPoint = (text: string) => text.replace(/([0-9۰-۹])\/(?=[0-9۰-۹])/g, '$1.');

/** Latin-digit format used inside Latin-script parameter lines ("T = 60 – 66 °C") */
function formatLatin(value: number, decimals: number): string {
  return trimDecimals(roundTo(value, decimals).toFixed(decimals));
}

// --- BOM quantities --------------------------------------------------------------------

export function toleranceRange(q: BomQuantity): { min: number; max: number } | null {
  if (!q.tolerance || q.tolerance.value <= 0) return null;
  const delta = q.tolerance.kind === 'PERCENT' ? (q.value * q.tolerance.value) / 100 : q.tolerance.value;
  return { min: roundTo(q.value - delta, q.decimals), max: roundTo(q.value + delta, q.decimals) };
}

/** Printed acceptable range under the standard amount, e.g. "۵۹۴ – ۶۰۶" */
export function describeTolerance(q: BomQuantity): string | null {
  const range = toleranceRange(q);
  return range ? `${formatAmount(range.min, q.decimals)} – ${formatAmount(range.max, q.decimals)}` : null;
}

/** Sets `quantity` from the legacy text amount where missing (rows sharing an amount excluded) */
export function normalizeBomItems(items: BomItem[]): BomItem[] {
  return items.map((item) => {
    if (item.quantity || item.amountGroupHidden) return item;
    const value = parseLocalizedNumber(item.standardAmount);
    if (value === null) return item;
    return {
      ...item,
      quantity: { value, scaling: 'PROPORTIONAL', decimals: Math.max(decimalsOf(item.standardAmount), value < 10 ? 2 : 0) },
    };
  });
}

/** Keeps the printed text in step with an edited quantity */
export function withQuantity(item: BomItem, quantity: BomQuantity | undefined): BomItem {
  return {
    ...item,
    quantity,
    standardAmount: quantity ? formatAmount(quantity.value, quantity.decimals) : item.standardAmount,
  };
}

// --- Process parameters -------------------------------------------------------------------

/** Printed target / range, e.g. "T = 60 – 66 °C", "pH = 8.7", "T ≤ 25 °C", "T = 63 °C (60 – 66)" */
export function describeParameter(p: ProcessParameter): string {
  const n = (v: number) => formatLatin(v, p.decimals);
  const unit = p.unit ? ` ${p.unit}` : '';
  const hasMin = p.min !== undefined;
  const hasMax = p.max !== undefined;
  if (p.target !== undefined) {
    const range = hasMin && hasMax ? ` (${n(p.min!)} – ${n(p.max!)})` : '';
    return `${p.label} = ${n(p.target)}${unit}${range}`;
  }
  if (hasMin && hasMax) return `${p.label} = ${n(p.min!)} – ${n(p.max!)}${unit}`;
  if (hasMin) return `${p.label} ≥ ${n(p.min!)}${unit}`;
  if (hasMax) return `${p.label} ≤ ${n(p.max!)}${unit}`;
  return p.label;
}

/** Printed lines of a parameter: target first, the acceptable range on its own line */
export function parameterLines(p: ProcessParameter): string[] {
  if (p.target !== undefined && p.min !== undefined && p.max !== undefined) {
    const n = (v: number) => formatLatin(v, p.decimals);
    return [`${p.label} = ${n(p.target)}${p.unit ? ` ${p.unit}` : ''}`, `(${n(p.min)} – ${n(p.max)})`];
  }
  return [describeParameter(p)];
}

// --- Parameter references in step descriptions ----------------------------------------------

/** `{label}` in an operation description refers to the step's parameter with that label */
// Not `_{…}` / `^{…}` (sub- and superscripts) nor `ltr{…}` / `rtl{…}` (text direction), see utils/richText
const PARAMETER_REFERENCE = /(?<![_^]|ltr|rtl)\{([^{}]+)\}/g;

/**
 * Value a reference prints: the target, else the range. Latin digits and a decimal point, as the
 * Final Adjustment column prints the same value («2», «3.9»), so it reads the same in the description
 */
export function referenceValue(p: ProcessParameter): string {
  const n = (v: number) => formatLatin(v, p.decimals);
  if (p.target !== undefined) return n(p.target);
  if (p.min !== undefined && p.max !== undefined) return `${n(p.min)} تا ${n(p.max)}`;
  if (p.min !== undefined) return `حداقل ${n(p.min)}`;
  if (p.max !== undefined) return `حداکثر ${n(p.max)}`;
  return '';
}

/** Labels referenced in a description, e.g. "به مقدار {v(R11)} لیتر" → ["v(R11)"] */
export function descriptionReferences(text: string): string[] {
  return [...text.matchAll(PARAMETER_REFERENCE)].map((m) => m[1].trim());
}

/**
 * Operation description as printed: each `{label}` is replaced by the value of the step's
 * parameter with that label, so text and parameter always agree (also after scaling).
 * Unknown references are left as written; validation reports them.
 */
export function resolveDescription(step: ManufacturingStep): string {
  const byLabel = new Map(
    step.measurements.filter((m) => m.parameter).map((m) => [m.parameter!.label.trim(), m.parameter!])
  );
  return step.operationDescription.replace(PARAMETER_REFERENCE, (whole, label: string) => {
    const p = byLabel.get(label.trim());
    return p ? referenceValue(p) || whole : whole;
  });
}

/**
 * A result the operator records needs its target in the Final Adjustment column on the same
 * row: true when the row asks for a value but gives no target (enter "-" when there is none).
 */
export function lacksFinalAdjustment(m: MeasurementSubRow): boolean {
  if (m.parameter) return false;
  return parseResultPrompt(m.resultPrompt) !== null && !m.finalAdjustment.trim();
}

export function parameterProblems(p: ProcessParameter): string[] {
  const problems: string[] = [];
  if (!p.label.trim()) problems.push('نام پارامتر خالی است');
  if (p.target === undefined && p.min === undefined && p.max === undefined) {
    problems.push(`برای «${p.label || 'پارامتر'}» مقدار هدف یا بازه تعیین نشده است`);
  }
  if (p.min !== undefined && p.max !== undefined && p.min > p.max) {
    problems.push(`در «${p.label}» حداقل از حداکثر بیشتر است`);
  }
  if (p.target !== undefined && ((p.min !== undefined && p.target < p.min) || (p.max !== undefined && p.target > p.max))) {
    problems.push(`در «${p.label}» مقدار هدف خارج از بازه مجاز است`);
  }
  return problems;
}

// --- Scaling --------------------------------------------------------------------------

const scaleValue = (v: number | undefined, factor: number, decimals: number) =>
  v === undefined ? undefined : roundTo(v * factor, decimals);

/**
 * Recipe for a batch size different from the MBR reference: proportional BOM amounts and
 * parameters are multiplied by `factor` (tolerances in percent scale with them; absolute
 * tolerances stay), fixed ones are kept. Reconciliation rows follow the BOM by material name.
 */
export function scaleRecipe<T extends MbrRecipe>(recipe: T, factor: number): T {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return recipe;

  const bomItems = recipe.bomItems.map((item) => {
    const q = item.quantity;
    if (!q || q.scaling !== 'PROPORTIONAL') return item;
    return withQuantity(item, { ...q, value: roundTo(q.value * factor, q.decimals) });
  });

  const manufacturingSteps = recipe.manufacturingSteps.map((step) => ({
    ...step,
    measurements: step.measurements.map((m) => {
      const p = m.parameter;
      if (!p || p.scaling !== 'PROPORTIONAL') return m;
      const scaled: ProcessParameter = {
        ...p,
        target: scaleValue(p.target, factor, p.decimals),
        min: scaleValue(p.min, factor, p.decimals),
        max: scaleValue(p.max, factor, p.decimals),
      };
      return { ...m, parameter: scaled, finalAdjustment: describeParameter(scaled) };
    }),
  }));

  const amountByMaterial = new Map(
    bomItems.filter((b) => b.quantity).map((b) => [b.materialName.trim(), b.standardAmount])
  );
  const reconciliationRows = recipe.reconciliationRows.map(
    (row): ReconciliationRow =>
      amountByMaterial.has(row.materialName.trim())
        ? { ...row, standardBomAmount: amountByMaterial.get(row.materialName.trim())! }
        : row
  );

  // The expected product quantity follows the batch size like the proportional amounts
  const ref = recipe.yieldReference;
  const yieldReference =
    ref && ref.standardQuantity !== null ? { ...ref, standardQuantity: roundTo(ref.standardQuantity * factor, 3) } : ref;

  return { ...recipe, bomItems, manufacturingSteps, reconciliationRows, ...(yieldReference ? { yieldReference } : {}) };
}

// --- Validation ---------------------------------------------------------------------------

/** Problems that block submitting an MBR version for approval (Persian messages) */
/** A problem of a recipe and where it is: a BOM row, a step, or the product (META) */
export interface RecipeProblem {
  message: string;
  area: 'meta' | 'bom' | 'step';
  /** Row of the BOM or step it concerns */
  index?: number;
}

export function recipeProblems(
  recipe: MbrRecipe & { defaultBatchSizeNumeric?: number; blendOfProductId?: string }
): RecipeProblem[] {
  const problems: RecipeProblem[] = yieldReferenceProblems(recipe.yieldReference).map((message) => ({ message, area: 'meta' }));
  const add = (message: string, area: RecipeProblem['area'], index?: number) => problems.push({ message, area, index });
  // Blending methods and pellet records print a blank batch sheet, filled by hand
  if (recipe.bomItems.length === 0 && !recipe.blendOfProductId && !recipe.pelletRole) {
    add('فرمول ساخت (BOM) هیچ ردیفی ندارد.', 'bom');
  }
  recipe.bomItems.forEach((item, i) => {
    const row = `ردیف ${toPersianDigits(i + 1)} BOM`;
    if (!item.materialName.trim()) add(`${row}: نام ماده خالی است.`, 'bom', i);
    if (item.amountGroupHidden) return;
    if (!item.unit.trim()) add(`${row}: واحد تعیین نشده است.`, 'bom', i);
    if (!item.quantity || !(item.quantity.value > 0)) {
      add(`${row}: مقدار استاندارد عددی و مثبت نیست.`, 'bom', i);
    } else if (item.quantity.tolerance) {
      const t = item.quantity.tolerance;
      if (t.value < 0 || (t.kind === 'PERCENT' && t.value >= 100)) add(`${row}: تلورانس نامعتبر است.`, 'bom', i);
    }
  });
  if (recipe.manufacturingSteps.length === 0) add('مراحل تولید تعریف نشده است.', 'step');
  recipe.manufacturingSteps.forEach((step, i) => {
    step.measurements.forEach((m, j) => {
      if (lacksFinalAdjustment(m)) {
        const label = parseResultPrompt(m.resultPrompt)?.label.replace(/=$/, '') ?? '';
        add(
          `مرحله ${toPersianDigits(i + 1)}، پارامتر ${toPersianDigits(j + 1)} («${label}»): تنظیم نهایی خالی است؛ مقدار هدف را وارد کنید یا «-» بگذارید.`,
          'step',
          i
        );
      }
      if (m.parameter) {
        for (const p of parameterProblems(m.parameter)) add(`مرحله ${toPersianDigits(i + 1)}: ${p}.`, 'step', i);
      }
    });
    const labels = new Set(step.measurements.filter((m) => m.parameter).map((m) => m.parameter!.label.trim()));
    for (const ref of descriptionReferences(step.operationDescription)) {
      if (!labels.has(ref)) {
        add(`مرحله ${toPersianDigits(i + 1)}: در شرح عملیات به پارامتر «${ref}» ارجاع شده که در این مرحله تعریف نشده است.`, 'step', i);
      }
    }
  });
  const scalable =
    recipe.bomItems.some((b) => b.quantity?.scaling === 'PROPORTIONAL') ||
    recipe.manufacturingSteps.some((s) => s.measurements.some((m) => m.parameter?.scaling === 'PROPORTIONAL'));
  if (scalable && recipe.defaultBatchSizeNumeric !== undefined && !(recipe.defaultBatchSizeNumeric > 0)) {
    add('سایز بچ مرجع (عددی) برای محاسبه مقادیر متناسب تعیین نشده است.', 'meta');
  }
  return problems;
}

export function validateRecipe(
  recipe: MbrRecipe & { defaultBatchSizeNumeric?: number; blendOfProductId?: string }
): string[] {
  return recipeProblems(recipe).map((p) => p.message);
}
