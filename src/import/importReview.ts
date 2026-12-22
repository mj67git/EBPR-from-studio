import { recipeProblems } from '../domain/recipe';
import type { FixedPageKey, MbrRecipe } from '../types/bpr';
import type { ImportIssue } from './bprWordImport';

/**
 * What a person still has to do before a Word file becomes a draft, worked out from the draft as
 * it is now (not as it was read): the product fields, the recipe's own checks, and the warnings
 * Word reading left for a person to compare with the document, which are ticked off once checked.
 */
export interface ReviewItem {
  /** Stable for the file: `w:<n>` a Word warning, `p:<field>` a product field, `r:<n>` a recipe check */
  key: string;
  /** `error`: must be completed; `warning`: to check against the document */
  level: 'error' | 'warning';
  area: 'product' | 'bom' | 'step' | 'extra' | 'fixed';
  /** Row it concerns, by id (kept through edits), when it is one row */
  rowId?: string;
  /** Fixed page it concerns (when area === 'fixed') */
  fixedPageKey?: FixedPageKey;
  message: string;
  /** A Word warning, ticked off by a person; the others go away when fixed */
  checkable: boolean;
}

export interface ReviewInput {
  /** Issues found reading the file; their row indexes are of the rows as read */
  issues: ImportIssue[];
  /** Ids of the rows as read, to find a Word warning's row after rows were added or moved */
  readRowIds: { bom: string[]; step: string[]; extra?: string[] };
  recipe: MbrRecipe & { defaultBatchSizeNumeric?: number; blendOfProductId?: string };
  product: {
    nameFa: string;
    /** As typed */
    batchSize: string;
    target: 'NEW' | 'VERSION';
    code: string;
    productId: string;
    /** An approved change request is chosen, or the initial load is used */
    hasRequest: boolean;
  };
  /** Keys of the Word warnings already checked */
  checked: string[];
}

export interface Review {
  /** Still open: errors first, then warnings, in the order of the record */
  open: ReviewItem[];
  /** Word warnings ticked off as checked */
  checked: ReviewItem[];
  /** Why the draft cannot be saved yet (empty: it can) */
  saveBlockers: string[];
}

/** A batch size as typed: a positive number, Latin or Persian digits, «.» or «٫» or «/» as the point */
export function parseBatchSize(raw: string): number | null {
  const s = raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٫/]/g, '.')
    .replace(/[,٬\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

export function importReview(input: ReviewInput): Review {
  const { product, recipe } = input;
  const items: ReviewItem[] = [];
  const productError = (field: string, message: string) => items.push({ key: `p:${field}`, level: 'error', area: 'product', message, checkable: false });

  const saveBlockers: string[] = [];
  if (!product.hasRequest) saveBlockers.push('درخواست تغییر تأییدشده را انتخاب کنید');
  if (!product.nameFa.trim()) {
    saveBlockers.push('نام فارسی محصول را وارد کنید');
    productError('nameFa', 'نام فارسی محصول خالی است.');
  }
  if (product.target === 'NEW' && !product.code.trim()) {
    saveBlockers.push('کد محصول را وارد کنید');
    productError('code', 'کد محصول جدید وارد نشده است.');
  }
  if (product.target === 'VERSION' && !product.productId) {
    saveBlockers.push('محصول موجود را انتخاب کنید');
    productError('productId', 'محصولی که نسخهٔ جدیدش ساخته می‌شود انتخاب نشده است.');
  }
  if (parseBatchSize(product.batchSize) === null) productError('batchSize', 'سایز بچ مرجع عدد مثبت نیست؛ آن را به عدد وارد کنید.');

  // The recipe's own checks, on the rows as they are now
  recipeProblems(recipe).forEach((p, i) => {
    const rows = p.area === 'bom' ? recipe.bomItems : recipe.manufacturingSteps;
    items.push({
      key: `r:${i}`,
      level: 'error',
      area: p.area === 'meta' ? 'product' : p.area,
      rowId: p.index === undefined ? undefined : rows[p.index]?.id,
      message: p.message,
      checkable: false,
    });
  });

  // Word warnings stay until a person ticks them (their errors are the checks above, now live)
  const checkedKeys = new Set(input.checked);
  const warnings: ReviewItem[] = [];
  input.issues.forEach((issue, n) => {
    if (issue.level !== 'warning') return;
    const ids = issue.area === 'bom' ? input.readRowIds.bom : issue.area === 'step' ? input.readRowIds.step : issue.area === 'extra' ? input.readRowIds.extra ?? [] : [];
    warnings.push({
      key: `w:${n}`,
      level: 'warning',
      area: issue.area,
      rowId: issue.index === undefined ? undefined : ids[issue.index],
      ...(issue.fixedPageKey ? { fixedPageKey: issue.fixedPageKey } : {}),
      message: issue.message,
      checkable: true,
    });
  });
  return {
    open: [...items, ...warnings.filter((w) => !checkedKeys.has(w.key))],
    checked: warnings.filter((w) => checkedKeys.has(w.key)),
    saveBlockers,
  };
}

/** Worst open level of one row, for marking it */
export function rowLevel(open: ReviewItem[], rowId: string): ReviewItem['level'] | null {
  const own = open.filter((i) => i.rowId === rowId);
  if (own.some((i) => i.level === 'error')) return 'error';
  return own.length ? 'warning' : null;
}
