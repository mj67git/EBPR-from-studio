/**
 * Pure domain helpers for the BPR Manufacturing Steps editor and split workspace:
 * - Parameter reference extraction & broken-reference detection (`{label}`)
 * - Step list filtering (by text query and/or problem rows) preserving document indices
 * - Section outline extraction for quick jumping in long 100–200 step records
 * - Split-pane width clamping for the resizable editor / A4 preview divider
 */
import type { ManufacturingStep } from '../types/bpr';
import { descriptionReferences, referenceValue } from './recipe';

export const DEFAULT_EDITOR_SPLIT_PCT = 46;
export const MIN_EDITOR_SPLIT_PCT = 32;
export const MAX_EDITOR_SPLIT_PCT = 65;

export function clampSplitPct(pct: number): number {
  if (!Number.isFinite(pct)) return DEFAULT_EDITOR_SPLIT_PCT;
  return Math.round(Math.min(MAX_EDITOR_SPLIT_PCT, Math.max(MIN_EDITOR_SPLIT_PCT, pct)) * 10) / 10;
}

export interface StepParamToken {
  label: string;
  used: boolean;
  valueHint: string;
}

export interface StepParamReferenceAnalysis {
  /** Named parameters defined on the step, with whether each is referenced in the description */
  tokens: StepParamToken[];
  /** `{label}` references present in `operationDescription` that do not match any step parameter */
  broken: string[];
}

/**
 * Compares the `{label}` references written in a step's operation description against the
 * structured parameters defined on the same step (single source of truth via `descriptionReferences`).
 */
export function analyzeStepParamReferences(step: ManufacturingStep): StepParamReferenceAnalysis {
  const refs = descriptionReferences(step.operationDescription);
  const usedSet = new Set(refs);
  const definedSet = new Set<string>();
  const tokens: StepParamToken[] = [];

  for (const m of step.measurements) {
    const label = m.parameter?.label.trim();
    if (!label || definedSet.has(label)) continue;
    definedSet.add(label);
    const val = referenceValue(m.parameter!);
    const unit = m.parameter!.unit.trim();
    tokens.push({
      label,
      used: usedSet.has(label),
      valueHint: [val, unit].filter(Boolean).join(' '),
    });
  }

  const seenBroken = new Set<string>();
  const broken: string[] = [];
  for (const ref of refs) {
    if (!ref || definedSet.has(ref) || seenBroken.has(ref)) continue;
    seenBroken.add(ref);
    broken.push(ref);
  }

  return { tokens, broken };
}

export interface StepSectionHeading {
  idx: number;
  stepId: string;
  titleFa: string;
  titleEn?: string;
}

/** Extracts all named process sections in order for quick navigation in long step lists */
export function extractStepSections(steps: readonly ManufacturingStep[]): StepSectionHeading[] {
  const out: StepSectionHeading[] = [];
  for (let i = 0; i < steps.length; i++) {
    const titleFa = steps[i].sectionTitleFa?.trim();
    if (titleFa) {
      out.push({
        idx: i,
        stepId: steps[i].id,
        titleFa,
        titleEn: steps[i].sectionTitleEn?.trim() || undefined,
      });
    }
  }
  return out;
}

const normalizeSearch = (text: string): string =>
  text
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();

export interface FilteredStepEntry {
  step: ManufacturingStep;
  /** Original 0-based index inside `product.manufacturingSteps` */
  idx: number;
}

/**
 * Filters manufacturing steps by free-text query (matching step number, equipment, description,
 * section title, chart title, or parameter labels) and/or problem rows, preserving real indices.
 */
export function filterManufacturingSteps(
  steps: readonly ManufacturingStep[],
  query: string,
  problemStepIndexes: ReadonlySet<number>,
  onlyProblems: boolean
): FilteredStepEntry[] {
  const needle = normalizeSearch(query);
  const out: FilteredStepEntry[] = [];

  for (let idx = 0; idx < steps.length; idx++) {
    const step = steps[idx];
    if (onlyProblems && !problemStepIndexes.has(idx)) continue;
    if (needle) {
      const hayParts = [
        String(idx + 1),
        step.equipmentName,
        step.operationDescription,
        step.sectionTitleFa ?? '',
        step.sectionTitleEn ?? '',
        step.chart?.title ?? '',
        ...step.measurements.map((m) => `${m.resultPrompt} ${m.finalAdjustment} ${m.parameter?.label ?? ''}`),
      ];
      const hay = normalizeSearch(hayParts.join(' '));
      if (!hay.includes(needle)) continue;
    }
    out.push({ step, idx });
  }
  return out;
}
