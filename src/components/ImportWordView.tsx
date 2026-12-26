import { extraFormSources } from '../domain/extraForm';
import React, { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ExternalLink, FilePen, FileUp, Info, Loader2, Upload, X, XCircle } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { isoFa } from '../domain/auditLabels';
import { PRODUCT_TYPES } from '../data/mockProducts';
import { ChangeRequest, usableRequests } from '../domain/changeRequest';
import type { ImportIssue, WordImportResult } from '../import/bprWordImport';
import { importReview, parseBatchSize, Review, ReviewItem, rowLevel } from '../import/importReview';
import type { BprProduct, MasterBatchRecord, MbrRecipe, PelletRole, ProductionUnitId, ProductType } from '../types/bpr';
import { buildMbrPreviewDocument } from '../domain/mbr';
import {
  applyPreviewEdits,
  EditorTarget,
  importEditCount,
  importPreviewMbr,
  initialImportRecipe,
  recipeOf,
} from '../domain/importDraft';
import { confirmDiscardThen, IMPORT_DISCARD_MESSAGE } from './ui/Dialog';
import { PageHeader } from './ui/PageHeader';
import { toPersianDigits } from '../utils/pagination';
import { normalizeProductName } from '../domain/productName';
import { ErrorNotice } from './ui/ErrorNotice';
import { persianDigitsOutsideQuotes } from '../utils/quotedDigits';
import { useVisibleUnits } from '../hooks/useVisibleUnits';

const ImportPageEditor = lazy(() => import('./ImportPageEditor').then((m) => ({ default: m.ImportPageEditor })));

interface ImportForm {
  nameFa: string;
  nameEn: string;
  code: string;
  productType: ProductType;
  batchSize: string;
  batchSizeUnit: string;
  target: 'NEW' | 'VERSION';
  unitId: ProductionUnitId;
  productId: string;
  /** Change request chosen for this file; the first usable one when unset */
  changeRequestId: string;
  /** New record is a reprocess method of this product ('' = a product) */
  reprocessOfProductId: string;
  /** New record is a blending method of this product ('' = not one) */
  blendOfProductId: string;
  /** Existing record loaded without a change request (initial load allowed by the administrator) */
  initialLoad: boolean;
  /** Pellet unit record: production (issued as lots) or packaging (blends lots) */
  pelletRole: '' | PelletRole;
}

/** "ری پروسه استخراج ..." → "استخراج ...": the product a reprocess record is for */
const REPROCESS_PREFIX = /^ری[\s\u200c]*پرو(?:سه|سس)\s+/;
/** "سیتاگلیپتین فسفات مخلوطی" → "سیتاگلیپتین فسفات": the product a blending record is for */
const BLEND_SUFFIX = /\s*\(?مخلوطی\)?$/;

/** Approved change requests the draft of a file can be opened on, for its target */
const requestsFor = (requests: ChangeRequest[], form: ImportForm) =>
  usableRequests(requests, form.target === 'NEW' ? { kind: 'NEW' } : { kind: 'VERSION', productId: form.productId });

const requestOf = (requests: ChangeRequest[], form: ImportForm) => {
  const usable = requestsFor(requests, form);
  return usable.find((r) => r.id === form.changeRequestId) ?? usable[0];
};

/** The draft can be saved: on a change request (or the initial load), with a name and a target */
function canSaveForm(form: ImportForm, requests: ChangeRequest[], initialLoadEnabled: boolean) {
  const initialLoad = initialLoadEnabled && form.initialLoad;
  return (initialLoad || !!requestOf(requests, form)) && !!form.nameFa.trim() && (form.target === 'VERSION' ? !!form.productId : !!form.code.trim());
}

interface ImportFile {
  key: string;
  name: string;
  status: 'reading' | 'ready' | 'failed' | 'saving' | 'saved';
  error?: string;
  sha256?: string;
  result?: WordImportResult;
  form?: ImportForm;
  /** The recipe as edited in the page editor, and as read from the file (to count the edits) */
  recipe?: MbrRecipe;
  baseRecipe?: MbrRecipe;
  /** The product fields as read from the file */
  baseForm?: ImportForm;
  saved?: MasterBatchRecord;
  /** Word warnings ticked off as checked against the document */
  checked?: string[];
  /** Drafts made from this same file before (by its fingerprint), newest first */
  earlier?: Array<{ atIso: string; by: string; code: string; version: number; fileName: string }>;
}

/** What is still to do in a file, from the draft as it is now (src/import/importReview.ts) */
function reviewOfFile(f: ImportFile, requests: ChangeRequest[], initialLoadEnabled: boolean): Review | null {
  if (!f.result || !f.form || !f.recipe) return null;
  const form = f.form;
  return importReview({
    issues: f.result.issues,
    readRowIds: { bom: f.result.bomItems.map((b) => b.id), step: f.result.steps.map((s) => s.id), extra: (f.result.extraForms ?? []).map((x) => x.id) },
    recipe: {
      ...f.recipe,
      ...(form.pelletRole ? { pelletRole: form.pelletRole } : {}),
      defaultBatchSizeNumeric: parseBatchSize(form.batchSize) ?? 0,
      blendOfProductId: form.blendOfProductId || undefined,
    },
    product: {
      nameFa: form.nameFa,
      batchSize: form.batchSize,
      target: form.target,
      code: form.code,
      productId: form.productId,
      hasRequest: (initialLoadEnabled && form.initialLoad) || !!requestOf(requests, form),
    },
    checked: f.checked ?? [],
  });
}

const HEADER_FIELDS = ['nameFa', 'nameEn', 'productType', 'batchSize', 'batchSizeUnit'] as const;

/** Fields of the parsed file changed before saving (document and product fields); none once saved */
const editsOf = (f: ImportFile) => {
  if (!f.recipe || !f.baseRecipe || !f.form || !f.baseForm || f.status === 'saved') return 0;
  const header = HEADER_FIELDS.filter((k) => f.form![k] !== f.baseForm![k]).length;
  return importEditCount(f.baseRecipe, f.recipe) + header;
};

const LEVEL_STYLE: Record<ImportIssue['level'], { row: string; chip: string; icon: React.ComponentType<{ className?: string }>; label: string }> = {
  error: { row: 'bg-red-50', chip: 'chip-danger', icon: XCircle, label: 'باید تکمیل شود' },
  warning: { row: 'bg-amber-50', chip: 'chip-warning', icon: AlertTriangle, label: 'بررسی شود' },
  info: { row: '', chip: 'chip-neutral', icon: Info, label: 'اصلاح خودکار' },
};

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Import of batch records written in Word: files are read in the browser, shown for review with
 * everything that needs a person highlighted, and saved as draft MBRs that then go through the
 * normal review and approval.
 */
export function ImportWordView({
  mbrs,
  changeRequests,
  preset,
  initialLoadEnabled,
  defaultUnitId,
  onSave,
  onOpenDraft,
  onRegisterRequest,
  loadMbr,
  active,
}: {
  mbrs: MasterBatchRecord[];
  /** Loads a version listed as a summary in full (its recipe) */
  loadMbr: (mbrId: string) => Promise<MasterBatchRecord>;
  changeRequests: ChangeRequest[];
  /** Opened to load the reprocess method of this product (from a batch's reprocess) */
  preset?: { reprocessOfProductId?: string; blendOfProductId?: string };
  /** The administrator allows the initial load of existing records */
  initialLoadEnabled: boolean;
  /** Goes to the change request register */
  onRegisterRequest: () => void;
  defaultUnitId: ProductionUnitId;
  onSave: (payload: unknown) => Promise<MasterBatchRecord>;
  onOpenDraft: (mbr: MasterBatchRecord) => void;
  /** The page is shown (it stays mounted while another page is, so unsaved files are kept) */
  active: boolean;
}) {
  const [files, setFiles] = useState<ImportFile[]>([]);
  /** File whose pages are being edited, and the editor target asked for (an issue clicked) */
  const [editing, setEditing] = useState<{ key: string; request?: EditorTarget & { seq: number } } | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [readProgress, setReadProgress] = useState<{ done: number; total: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = files.find((f) => f.key === selectedKey) ?? files[0];

  // Latest version of each product, to offer "new version of an existing product"
  const products = useMemo(() => {
    const latest = new Map<string, MasterBatchRecord>();
    for (const m of mbrs) {
      const cur = latest.get(m.productId);
      if (!cur || m.version > cur.version) latest.set(m.productId, m);
    }
    return [...latest.values()].sort((a, b) => a.nameFa.localeCompare(b.nameFa, 'fa'));
  }, [mbrs]);

  const update = (key: string, patch: Partial<ImportFile>) =>
    setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  // Coming back to the page: a file already saved as a draft has done its job and leaves, with its
  // page editor, so the page is ready for the next document; files not saved yet stay
  useEffect(() => {
    if (!active) return;
    const done = new Set(files.filter((f) => f.status === 'saved').map((f) => f.key));
    if (!done.size) return;
    setFiles((prev) => prev.filter((f) => !done.has(f.key)));
    setEditing((cur) => (cur && done.has(cur.key) ? null : cur));
    setSelectedKey((cur) => (cur && done.has(cur) ? null : cur));
    // Only when the page is shown again: a file just saved stays while the user is on the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  /** The version a new draft version starts from: its forms and fixed-form rows carry over */
  const baseOf = (form: ImportForm) => (form.target === 'VERSION' ? products.find((m) => m.productId === form.productId) : undefined);
  /** The same, with its recipe: the catalog lists versions as summaries, so it is loaded first */
  const fullBaseOf = async (form: ImportForm) => {
    const base = baseOf(form);
    return base?.summary ? loadMbr(base.id) : base;
  };

  /**
   * The import form changed. Where the draft starts from (target, product, pellet role, blending)
   * shapes the recipe: it is rebuilt while nothing was edited; after edits only the pellet forms follow.
   */
  const changeForm = async (key: string, form: ImportForm) => {
    let base: MasterBatchRecord | undefined;
    try {
      base = await fullBaseOf(form);
    } catch (err) {
      update(key, { error: err instanceof Error ? err.message : 'بارگذاری نسخهٔ پایهٔ محصول ممکن نشد.' });
      return;
    }
    setFiles((prev) =>
      prev.map((f) => {
        if (f.key !== key || !f.result || !f.form || !f.recipe) return f.key === key ? { ...f, form, error: undefined } : f;
        const old = f.form;
        const shaped = old.target !== form.target || old.productId !== form.productId || old.pelletRole !== form.pelletRole || old.blendOfProductId !== form.blendOfProductId;
        if (!shaped) return { ...f, form, error: undefined };
        if (f.baseRecipe && importEditCount(f.baseRecipe, f.recipe) === 0) {
          const recipe = initialImportRecipe(f.result, form, base);
          return { ...f, form, recipe, baseRecipe: recipe, error: undefined };
        }
        if (old.pelletRole === form.pelletRole) return { ...f, form, error: undefined };
        const forms = form.pelletRole ? initialImportRecipe(f.result, form).forms : base?.forms;
        return { ...f, form, recipe: { ...f.recipe, forms }, error: undefined };
      })
    );
  };

  /** An edit in the page editor: product fields go to the form, the rest to the recipe */
  const editDocument = (key: string, updater: (prev: BprProduct) => BprProduct) =>
    setFiles((prev) =>
      prev.map((f) => {
        if (f.key !== key || !f.form || !f.recipe) return f;
        const mbr = importPreviewMbr(f.form, f.recipe, baseOf(f.form));
        const edited = applyPreviewEdits(mbr, updater(buildMbrPreviewDocument(mbr)));
        const size = parseBatchSize(f.form.batchSize) ?? 0;
        return {
          ...f,
          recipe: recipeOf(edited),
          form: {
            ...f.form,
            nameFa: edited.nameFa,
            nameEn: edited.nameEn,
            productType: edited.productType,
            unitId: f.form.target === 'NEW' ? edited.unitId : f.form.unitId,
            batchSize: edited.defaultBatchSizeNumeric !== size ? (edited.defaultBatchSizeNumeric ? String(edited.defaultBatchSizeNumeric) : '') : f.form.batchSize,
            batchSizeUnit: edited.batchSizeUnit,
          },
        };
      })
    );

  // A file read but not saved as a draft yet (edited or not) would have to be read and checked again
  const dirty = files.some((f) => f.status === 'ready' || f.status === 'saving');
  // Closing or reloading the tab before saving asks first; within the app the files stay (App keeps this page mounted)
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const removeFile = (f: ImportFile) => {
    confirmDiscardThen(
      editsOf(f) > 0,
      () => {
        setFiles((prev) => prev.filter((x) => x.key !== f.key));
        setSelectedKey((cur) => (cur === f.key ? null : cur));
        setEditing((cur) => (cur?.key === f.key ? null : cur));
      },
      IMPORT_DISCARD_MESSAGE,
      'حذف فایل'
    );
  };

  const initialForm = async (result: WordImportResult): Promise<ImportForm> => {
    const { normalizeLetters } = await import('../import/bprWordImport');
    const same = products.find((m) => normalizeLetters(m.nameFa) === normalizeLetters(result.product.nameFa));
    // A reprocess record ("ری پروسه ...") of a known product becomes a reprocess method of it
    const reprocessName = normalizeLetters(result.product.nameFa).replace(REPROCESS_PREFIX, '');
    const isMain = (m: MasterBatchRecord) => !m.reprocessOfProductId && !m.blendOfProductId;
    const presetOf = preset?.reprocessOfProductId ? products.find((m) => m.productId === preset.reprocessOfProductId) : undefined;
    const reprocessOf =
      (!same && reprocessName !== normalizeLetters(result.product.nameFa)
        ? products.find((m) => isMain(m) && normalizeLetters(m.nameFa) === reprocessName)
        : undefined) ?? (same && !isMain(same) ? undefined : presetOf);
    // A blending record ("... مخلوطی" / "(Mixed)") of a known product becomes a blending method of it
    const blendName = normalizeLetters(result.product.nameFa).replace(BLEND_SUFFIX, '');
    const presetBlendOf = preset?.blendOfProductId ? products.find((m) => m.productId === preset.blendOfProductId) : undefined;
    const blendOf = reprocessOf
      ? undefined
      : (!same && blendName !== normalizeLetters(result.product.nameFa)
          ? products.find((m) => isMain(m) && normalizeLetters(m.nameFa) === blendName)
          : undefined) ?? (same && !isMain(same) ? undefined : presetBlendOf);
    const derivedOf = reprocessOf ?? blendOf;
    const prefix = derivedOf ? derivedOf.code.split('-')[0] : result.product.batchPrefix || 'TEM';
    const infix = reprocessOf ? 'RP' : blendOf ? 'MX' : '';
    let n = 1;
    const codes = new Set(mbrs.map((m) => m.code.toUpperCase()));
    while (codes.has(`${prefix}-${infix}${String(n).padStart(2, '0')}`)) n++;
    return {
      nameFa: result.product.nameFa,
      nameEn:
        reprocessOf && result.product.nameEn
          ? `${result.product.nameEn} (Reprocess)`
          : blendOf && result.product.nameEn && !/\(mixed\)/i.test(result.product.nameEn)
            ? `${result.product.nameEn} (Mixed)`
            : result.product.nameEn,
      code: `${prefix}-${infix}${String(n).padStart(2, '0')}`,
      productType: (same ?? derivedOf)?.productType ?? (result.product.pelletRole ? 'PELLET' : 'API'),
      batchSize: result.product.batchSize ? String(result.product.batchSize) : '',
      batchSizeUnit: result.product.batchSizeUnit || 'kg',
      target: same && !((presetOf || presetBlendOf) && isMain(same)) ? 'VERSION' : 'NEW',
      unitId: (same ?? derivedOf)?.unitId ?? (result.product.pelletRole ? 'PELLET' : defaultUnitId),
      // A new version is of the product it was read as; otherwise one is chosen, never guessed
      productId: same?.productId ?? '',
      changeRequestId: '',
      reprocessOfProductId: reprocessOf?.productId ?? '',
      blendOfProductId: blendOf?.productId ?? '',
      initialLoad: initialLoadEnabled,
      pelletRole: result.product.pelletRole ?? same?.pelletRole ?? '',
    };
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const added = Array.from(list).map((file, i) => ({ file, key: `${Date.now()}-${i}-${file.name}` }));
    setFiles((prev) => [...prev, ...added.map(({ file, key }) => ({ key, name: file.name, status: 'reading' as const }))]);
    setSelectedKey((cur) => cur ?? added[0].key);
    setReadProgress({ done: 0, total: added.length });
    // The parser runs in a Web Worker (loaded only when this page is used)
    const { parseBprWordAsync } = await import('../import/parseWordAsync');
    // Fingerprints of the files already in the list, and of those read in this choice
    const seen = new Map(files.filter((f) => f.sha256).map((f) => [f.sha256!, f.name]));
    let done = 0;
    for (const { file, key } of added) {
      try {
        if (!/\.docx$/i.test(file.name)) throw new Error('فقط فایل‌های .docx پشتیبانی می‌شوند. فایل .doc را در Word با Save As به .docx تبدیل کنید.');
        const buffer = await file.arrayBuffer();
        const sha256 = await sha256Hex(buffer);
        // The same document twice would make two drafts of it
        const same = seen.get(sha256);
        if (same) throw new Error(`این فایل همان «${same}» است که در فهرست هست؛ فقط یک‌بار وارد می‌شود. این ردیف را از فهرست حذف کنید.`);
        seen.set(sha256, file.name);
        const result = await parseBprWordAsync(buffer);
        const form = await initialForm(result);
        const recipe = initialImportRecipe(result, form, await fullBaseOf(form));
        // Imported before? Only a notice: a file may be loaded again on purpose
        const earlier = await api<{ imports: NonNullable<ImportFile['earlier']> }>('GET', `/products/import/source/${sha256}`)
          .then((r) => r.imports)
          .catch(() => []);
        update(key, { status: 'ready', result, sha256, form, baseForm: form, recipe, baseRecipe: recipe, earlier });
      } catch (err) {
        update(key, { status: 'failed', error: err instanceof Error ? err.message : String(err) });
      } finally {
        done += 1;
        setReadProgress(done < added.length ? { done, total: added.length } : null);
      }
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const save = async (f: ImportFile) => {
    if (!f.result || !f.form || !f.sha256 || !f.recipe) return;
    update(f.key, { status: 'saving', error: undefined });
    const { form, result, recipe } = f;
    try {
      const mbr = await onSave({
        ...(form.initialLoad && initialLoadEnabled
          ? { initialLoad: true }
          : { changeRequestId: requestOf(changeRequests, form)?.id ?? '' }),
        target:
          form.target === 'NEW'
            ? {
                kind: 'NEW',
                unitId: form.unitId,
                reprocessOfProductId: form.reprocessOfProductId || undefined,
                blendOfProductId: form.blendOfProductId || undefined,
              }
            : { kind: 'VERSION', productId: form.productId },
        product: {
          code: form.code,
          nameFa: form.nameFa,
          nameEn: form.nameEn,
          productType: form.productType,
          defaultBatchSizeNumeric: parseBatchSize(form.batchSize) ?? 0,
          batchSizeUnit: form.batchSizeUnit,
          ...(form.pelletRole ? { pelletRole: form.pelletRole } : {}),
        },
        // The document as edited before saving
        bomItems: recipe.bomItems,
        manufacturingSteps: recipe.manufacturingSteps,
        packagingMaterials: recipe.packagingMaterials,
        ...(recipe.forms ? { forms: recipe.forms } : {}),
        ...(recipe.yieldReference ? { yieldReference: recipe.yieldReference } : {}),
        reconciliationRows: recipe.reconciliationRows,
        finalPackContainers: recipe.finalPackContainers,
        ipqcTests: recipe.ipqcTests,
        ...(recipe.extraForms?.length ? { extraForms: recipe.extraForms } : {}),
        ...(recipe.fixedPages ? { fixedPages: recipe.fixedPages } : {}),
        ...(recipe.stepColumnWidths ? { stepColumnWidths: recipe.stepColumnWidths } : {}),
        source: {
          fileName: f.name,
          sha256: f.sha256,
          // What was still open when it was saved (not what was found when it was read)
          issueCount: reviewOfFile(f, changeRequests, initialLoadEnabled)?.open.length ?? 0,
          editCount: editsOf(f),
        },
      });
      update(f.key, { status: 'saved', saved: mbr });
    } catch (err) {
      update(f.key, { status: 'ready', error: err instanceof ApiError || err instanceof Error ? err.message : String(err) });
    }
  };

  const editingFile = editing ? files.find((f) => f.key === editing.key) : undefined;
  const editingActive = Boolean(editingFile);
  const editingBase = editingFile?.form ? baseOf(editingFile.form) : undefined;
  const editingBaseBaseline = editingFile?.baseForm ? baseOf(editingFile.baseForm) : undefined;
  const editingDocument = useMemo(
    () => (editingFile?.form && editingFile.recipe ? buildMbrPreviewDocument(importPreviewMbr(editingFile.form, editingFile.recipe, editingBase)) : null),
    [editingFile?.form, editingFile?.recipe, editingBase]
  );
  const editingBaseline = useMemo(
    () =>
      editingFile?.baseForm && editingFile.baseRecipe
        ? buildMbrPreviewDocument(importPreviewMbr(editingFile.baseForm, editingFile.baseRecipe, editingBaseBaseline))
        : undefined,
    [editingFile?.baseForm, editingFile?.baseRecipe, editingBaseBaseline]
  );
  // Defer expensive deep-diff and review scans so typing in ImportPageEditor stays instantaneous
  const deferredEditingFile = useDeferredValue(editingFile);
  const editingEditCount = useMemo(
    () => (deferredEditingFile ? editsOf(deferredEditingFile) : 0),
    [deferredEditingFile]
  );
  const editingReview = useMemo(
    () => (deferredEditingFile ? reviewOfFile(deferredEditingFile, changeRequests, initialLoadEnabled) : null),
    [deferredEditingFile, changeRequests, initialLoadEnabled]
  );
  const deferredFiles = useDeferredValue(files);
  const shownFiles = editingActive ? deferredFiles : files;
  const shownSelected = shownFiles.find((f) => f.key === selectedKey) ?? shownFiles[0];
  // The full-screen ImportPageEditor covers the file list; skip recomputing list summaries while it is open
  const fileSummaries = useMemo(() => {
    const map = new Map<string, { error: number; warning: number; edits: number }>();
    if (editingActive) return map;
    for (const f of shownFiles) {
      const open = reviewOfFile(f, changeRequests, initialLoadEnabled)?.open;
      map.set(f.key, {
        error: open ? open.filter((i) => i.level === 'error').length : 0,
        warning: open ? open.filter((i) => i.level === 'warning').length : 0,
        edits: editsOf(f),
      });
    }
    return map;
  }, [editingActive, shownFiles, changeRequests, initialLoadEnabled]);
  const handleCloseEditor = useCallback(() => setEditing(null), []);
  const handleLoadExtraFormSources = useCallback(() => extraFormSources(mbrs, loadMbr), [mbrs, loadMbr]);
  const canSaveFile = (f: ImportFile) => !!f.form && canSaveForm(f.form, changeRequests, initialLoadEnabled);

  return (
    <div className="page">
      <PageHeader
        title="ورود بچ‌رکورد از Word"
        icon={FileUp}
        description="فایل Word در همین مرورگر خوانده می‌شود و خود فایل به سرور ارسال نمی‌شود. نتیجه به‌صورت پیش‌نویس MBR ذخیره می‌شود و پس از مقایسه با سند اصلی، مثل هر نسخه دیگری برای تأیید QA ارسال می‌شود."
        actions={
          <button type="button" onClick={() => inputRef.current?.click()} className="btn btn-primary pointer-coarse:min-h-11">
            <Upload className="w-4 h-4" aria-hidden="true" />
            انتخاب فایل‌های Word
          </button>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        multiple
        hidden
        onChange={(e) => void addFiles(e.target.files)}
      />

      {readProgress && readProgress.total > 1 && (
        <div role="status" className="card px-3 py-2 flex items-center gap-2 text-xs font-semibold text-brand-900 bg-brand-50 border-brand-200">
          <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-brand-800 shrink-0" aria-hidden="true" />
          در حال خواندن فایل‌ها: {toPersianDigits(readProgress.done)} از {toPersianDigits(readProgress.total)}…
        </div>
      )}

      {files.length === 0 ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragEnter={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={`card w-full p-10 flex flex-col items-center gap-2 text-center border-dashed border-2 transition-colors cursor-pointer ${
            isDragging ? 'border-brand-600 bg-brand-50/70' : 'hover:border-brand-200'
          }`}
        >
          <FileUp className={`w-8 h-8 ${isDragging ? 'text-brand-800' : 'text-slate-600'}`} aria-hidden="true" />
          <span className="section-title">فایل‌های .docx بچ‌رکورد را اینجا رها کنید یا انتخاب کنید</span>
          <span className="muted">چند فایل را می‌توانید با هم انتخاب کنید.</span>
        </button>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr] items-start">
          <ul className="card divide-y divide-slate-100 overflow-hidden lg:sticky lg:top-20">
            {shownFiles.map((f) => {
              const summary = fileSummaries.get(f.key);
              const counts = f.result ? { error: summary?.error ?? 0, warning: summary?.warning ?? 0 } : null;
              const fileEdits = summary?.edits ?? 0;
              return (
                <li key={f.key} className="relative">
                  <button
                    type="button"
                    onClick={() => setSelectedKey(f.key)}
                    aria-current={shownSelected?.key === f.key ? 'true' : undefined}
                    className={`w-full text-start px-3 py-2.5 pe-11 pointer-coarse:min-h-11 space-y-1 cursor-pointer ${shownSelected?.key === f.key ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
                  >
                    <div className="text-sm font-semibold text-slate-800 truncate" dir="ltr">
                      {f.name}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {f.status === 'reading' && <span className="chip chip-neutral">در حال خواندن…</span>}
                      {f.status === 'failed' && <span className="chip chip-danger">خوانده نشد</span>}
                      {f.status === 'saving' && <span className="chip chip-neutral">در حال ذخیره…</span>}
                      {f.status === 'saved' && <span className="chip chip-success">پیش‌نویس ساخته شد</span>}
                      {f.status === 'ready' && counts && (
                        <>
                          {counts.error > 0 && <span className="chip chip-danger">{toPersianDigits(counts.error)} تکمیل</span>}
                          {counts.warning > 0 && <span className="chip chip-warning">{toPersianDigits(counts.warning)} بررسی</span>}
                          {counts.error + counts.warning === 0 && <span className="chip chip-success">بدون مورد</span>}
                          {fileEdits > 0 && <span className="chip chip-warning">{toPersianDigits(fileEdits)} ویرایش ذخیره‌نشده</span>}
                        </>
                      )}
                    </div>
                  </button>
                  {f.status !== 'saving' && (
                    <button
                      type="button"
                      onClick={() => removeFile(f)}
                      className="absolute end-1.5 top-2 btn btn-ghost btn-icon h-8 w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      aria-label={`حذف ${f.name} از فهرست`}
                      title="حذف از فهرست"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
            {/* More files: dropped here or chosen */}
            <li>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragEnter={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void addFiles(e.dataTransfer.files);
                }}
                className={`w-full flex items-center justify-center gap-1.5 px-3 py-3 pointer-coarse:min-h-11 text-xs border-2 border-dashed transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-brand-600 bg-brand-50 text-brand-900 font-semibold'
                    : 'text-slate-600 border-transparent hover:border-brand-200 hover:text-brand-800'
                }`}
              >
                <FileUp className="w-4 h-4" aria-hidden="true" />
                فایل دیگری را اینجا رها کنید یا انتخاب کنید
              </button>
            </li>
          </ul>

          {shownSelected && (
            <FileDetail
              file={shownSelected}
              products={products}
              changeRequests={changeRequests}
              initialLoadEnabled={initialLoadEnabled}
              onRegisterRequest={onRegisterRequest}
              onChange={(form) => void changeForm(shownSelected.key, form)}
              onCheck={(key, on) => {
                const now = new Set(shownSelected.checked ?? []);
                if (on) now.add(key);
                else now.delete(key);
                update(shownSelected.key, { checked: [...now] });
              }}
              onSave={() => void save(shownSelected)}
              onOpenDraft={onOpenDraft}
              onEditPages={(request) => setEditing((cur) => ({ key: shownSelected.key, request: request && { ...request, seq: (cur?.request?.seq ?? 0) + 1 } }))}
            />
          )}
        </div>
      )}

      {editingFile?.form && editingFile.recipe && (
        <Suspense
          fallback={
            <div role="status" className="fixed inset-0 z-40 bg-slate-100/90 flex items-center justify-center gap-2 text-sm text-slate-700">
              <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none text-brand-800" aria-hidden="true" />
              در حال باز کردن ویرایشگر صفحات…
            </div>
          }
        >
          <ImportPageEditor
            fileName={editingFile.name}
            document={editingDocument!}
            baseline={editingBaseline}
            baselineLabel="فایل اصلی"
            onUpdateProduct={(updater) => editDocument(editingFile.key, updater)}
            editCount={editingEditCount}
            request={editing?.request}
            onBack={handleCloseEditor}
            saved={editingFile.status === 'saved'}
            review={editingReview?.open ?? []}
            unitLockedReason={editingFile.form.target === 'VERSION' ? 'نسخهٔ جدید در خط همان محصول می‌ماند؛ خط را با «انتقال به خط دیگر» در صفحهٔ محصول عوض کنید.' : undefined}
            loadExtraFormSources={handleLoadExtraFormSources}
            saveAction={
              editingFile.status === 'saved' && editingFile.saved ? (
                <button type="button" onClick={() => onOpenDraft(editingFile.saved!)} className="btn btn-primary btn-sm pointer-coarse:min-h-11">
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  باز کردن پیش‌نویس
                </button>
              ) : (
                <>
                  {editingFile.error && (
                    <span role="alert" className="text-xs font-semibold text-red-700 max-w-full sm:max-w-md whitespace-normal break-words">
                      {editingFile.error}
                    </span>
                  )}
                  {!canSaveFile(editingFile) && (
                    <span className="text-xs font-semibold text-red-700" role="status">
                      برای ذخیره (در صفحهٔ قبل): {editingReview?.saveBlockers.join('، ')}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void save(editingFile)}
                    disabled={!canSaveFile(editingFile) || editingFile.status === 'saving'}
                    className="btn btn-primary btn-sm pointer-coarse:min-h-11"
                  >
                    {editingFile.status === 'saving' ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileUp className="w-4 h-4" aria-hidden="true" />}
                    ذخیره به‌صورت پیش‌نویس
                  </button>
                </>
              )
            }
          />
        </Suspense>
      )}
    </div>
  );
}

function FileDetail({
  file,
  products,
  changeRequests,
  initialLoadEnabled,
  onRegisterRequest,
  onChange,
  onCheck,
  onSave,
  onOpenDraft,
  onEditPages,
}: {
  file: ImportFile;
  /** A Word warning ticked off (or back) as checked */
  onCheck: (key: string, checked: boolean) => void;
  products: MasterBatchRecord[];
  changeRequests: ChangeRequest[];
  initialLoadEnabled: boolean;
  onRegisterRequest: () => void;
  onChange: (form: ImportForm) => void;
  onSave: () => void;
  onOpenDraft: (mbr: MasterBatchRecord) => void;
  /** Opens the page editor, at the row of an issue when given */
  onEditPages: (target?: EditorTarget) => void;
}) {
  // The production lines of the user's divisions
  const visibleUnits = useVisibleUnits();
  const [showInfo, setShowInfo] = useState(false);
  const review = useMemo(() => reviewOfFile(file, changeRequests, initialLoadEnabled), [file, changeRequests, initialLoadEnabled]);
  const edits = useMemo(() => editsOf(file), [file]);
  if (file.status === 'reading') {
    return (
      <div role="status" className="card p-8 flex items-center justify-center gap-2 text-slate-600">
        <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> در حال خواندن {file.name}…
      </div>
    );
  }
  if (file.status === 'failed' || !file.result || !file.form || !file.recipe || !review) {
    return (
      <div className="card p-4 bg-red-50 border-red-200 text-sm space-y-2" role="alert">
        <p className="font-semibold text-red-800">{file.name} خوانده نشد: {file.error}</p>
        <ul className="list-disc ps-5 text-red-900 space-y-0.5 text-xs">
          <li>فایل باید .docx باشد؛ فایل .doc یا PDF را در Word باز کنید و با Save As به‌صورت «Word Document (.docx)» ذخیره کنید.</li>
          <li>فایل نباید رمز داشته باشد یا در Word باز و قفل باشد.</li>
          <li>پس از اصلاح، این ردیف را با ✕ از فهرست بردارید و فایل را دوباره انتخاب کنید.</li>
        </ul>
      </div>
    );
  }
  const { result, form, recipe } = file;
  const set = (patch: Partial<ImportForm>) => onChange({ ...form, ...patch });
  const actionable = review.open;
  const infos = result.issues.filter((i) => i.level === 'info');
  const locked = file.status === 'saved' || file.status === 'saving';
  const usable = requestsFor(changeRequests, form);
  const request = requestOf(changeRequests, form);
  const initialLoad = initialLoadEnabled && form.initialLoad;
  const canSave = canSaveForm(form, changeRequests, initialLoadEnabled);
  /** Where an item is fixed: a product field here, or its row in the page editor (rows keep their ids through edits) */
  const openItem = (item: ReviewItem) => {
    const field = item.key.startsWith('p:') ? document.getElementById(`import-${item.key.slice(2)}`) : null;
    if (field) {
      field.scrollIntoView({ block: 'center' });
      field.focus();
      return;
    }
    onEditPages(
      item.area === 'product'
        ? { tab: 'META' }
        : item.area === 'fixed'
          ? { tab: 'FIXED_PAGE', fixedPage: item.fixedPageKey ?? 'cover' }
          : { tab: item.area === 'bom' ? 'BOM' : item.area === 'extra' ? 'EXTRA' : 'STEPS', rowId: item.rowId }
    );
  };
  const input = 'field h-9';

  return (
    <div className="space-y-4 min-w-0">
      {/* Product and where the draft goes */}
      <section className="card p-4 space-y-3">
        <h2 className="section-title">مشخصات محصول</h2>
        <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-slate-600">نام فارسی</span>
            <input
              id="import-nameFa"
              aria-invalid={!form.nameFa.trim() || undefined}
              value={form.nameFa}
              onChange={(e) => set({ nameFa: e.target.value })}
              onBlur={() => set({ nameFa: normalizeProductName(form.nameFa, form.nameEn) })}
              className={input}
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-600">نام انگلیسی</span>
            <input dir="ltr" value={form.nameEn} onChange={(e) => set({ nameEn: e.target.value })} className={input} />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-600">نوع محصول</span>
            <select value={form.productType} onChange={(e) => set({ productType: e.target.value as ProductType })} className={input}>
              {PRODUCT_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nameFa}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-600">سایز بچ مرجع</span>
            <span className="flex gap-1.5">
              <input
                id="import-batchSize"
                dir="ltr"
                inputMode="decimal"
                aria-invalid={parseBatchSize(form.batchSize) === null || undefined}
                value={form.batchSize}
                onChange={(e) => set({ batchSize: e.target.value })}
                className={`${input} font-mono-num`}
              />
              <input dir="ltr" value={form.batchSizeUnit} onChange={(e) => set({ batchSizeUnit: e.target.value })} className={`${input} w-20 font-mono-num`} aria-label="واحد سایز بچ مرجع" />
            </span>
          </label>
        </fieldset>

        <fieldset disabled={locked} className="border-t border-slate-100 pt-3 space-y-2 text-xs">
          <label className="flex flex-wrap items-center gap-2 pointer-coarse:min-h-11">
            <input type="radio" checked={form.target === 'VERSION'} onChange={() => set({ target: 'VERSION' })} disabled={products.length === 0} />
            <span className="font-semibold">نسخه جدید از محصول موجود:</span>
            <select
              id="import-productId"
              value={form.productId}
              onChange={(e) => set({ productId: e.target.value, target: 'VERSION' })}
              className={`${input} w-full sm:w-auto sm:max-w-80`}
            >
              <option value="">— محصول را انتخاب کنید —</option>
              {products.map((m) => (
                <option key={m.productId} value={m.productId}>
                  {m.nameFa} ({m.code})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <input type="radio" checked={form.target === 'NEW'} onChange={() => set({ target: 'NEW' })} />
            <span className="font-semibold">محصول جدید با کد</span>
            <input id="import-code" dir="ltr" value={form.code} onChange={(e) => set({ code: e.target.value, target: 'NEW' })} className={`${input} w-32 font-mono-num`} aria-label="کد محصول جدید" />
            <span className="font-semibold">در خط</span>
            <select
              value={form.unitId}
              disabled={!!(form.reprocessOfProductId || form.blendOfProductId)}
              title={form.reprocessOfProductId || form.blendOfProductId ? 'خط محصول اصلی' : undefined}
              onChange={(e) => set({ unitId: e.target.value as ProductionUnitId, target: 'NEW' })}
              className={`${input} w-40`}
            >
              {visibleUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nameFa}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">بچ‌رکورد پلت:</span>
            <select
              value={form.pelletRole}
              onChange={(e) => set({ pelletRole: e.target.value as ImportForm['pelletRole'] })}
              className={`${input} max-w-96`}
            >
              <option value="">خیر (بچ‌رکورد عادی)</option>
              <option value="PRODUCTION">پروداکشن پلت — صدور به‌صورت لات (OPP5081341 … 1344)</option>
              <option value="PACKAGING">بسته‌بندی پلت — مخلوط لات‌ها، بچ سایز = جمع وزن لات‌ها</option>
            </select>
          </label>
          {form.target === 'NEW' && (
            <label className="flex flex-wrap items-center gap-2 ps-6">
              <span className="font-semibold">نوع:</span>
              <select
                value={form.reprocessOfProductId ? `R:${form.reprocessOfProductId}` : form.blendOfProductId ? `B:${form.blendOfProductId}` : ''}
                onChange={(e) => {
                  const [kind, id = ''] = e.target.value.split(':');
                  // A reprocess / blending method lives on its product's line
                  const base = id ? products.find((m) => m.productId === id) : undefined;
                  set({
                    reprocessOfProductId: kind === 'R' ? id : '',
                    blendOfProductId: kind === 'B' ? id : '',
                    ...(base ? { unitId: base.unitId } : {}),
                  });
                }}
                className={`${input} max-w-96`}
              >
                <option value="">محصول جدید (روش ساخت اصلی)</option>
                {products
                  .filter((m) => !m.reprocessOfProductId && !m.blendOfProductId)
                  .flatMap((m) => [
                    <option key={`R:${m.productId}`} value={`R:${m.productId}`}>
                      روش ری‌پروسس برای {m.code} — {m.nameFa}
                    </option>,
                    <option key={`B:${m.productId}`} value={`B:${m.productId}`}>
                      روش مخلوطی برای {m.code} — {m.nameFa}
                    </option>,
                  ])}
              </select>
            </label>
          )}
        </fieldset>

        <fieldset disabled={locked} className="border-t border-slate-100 pt-3 text-xs space-y-2">
          {initialLoadEnabled && (
            <label className="flex items-center gap-2 font-semibold text-amber-900">
              <input type="checkbox" checked={form.initialLoad} onChange={(e) => set({ initialLoad: e.target.checked })} />
              ورود اولیه سوابق موجود (بدون درخواست ایجاد / تغییر)
            </label>
          )}
          {!initialLoad && (
          <label className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">به استناد درخواست {form.target === 'NEW' ? 'ایجاد' : 'تغییر'} (فرم F.07.00):</span>
            {usable.length > 0 ? (
              <select
                value={request?.id ?? ''}
                onChange={(e) => set({ changeRequestId: e.target.value })}
                className={`${input} max-w-96`}
              >
                {usable.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.requestNo} — {products.find((m) => m.productId === (r.productId ?? r.createdProductId))?.nameFa ?? r.documentName}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-amber-800 font-semibold">
                درخواست تصویب‌شده‌ای برای {form.target === 'NEW' ? 'ایجاد محصول جدید' : 'این محصول'} ثبت نشده است.{' '}
                <button type="button" onClick={onRegisterRequest} className="underline text-brand-800">
                  ثبت در «درخواست‌های تغییر»
                </button>
              </span>
            )}
          </label>
          )}
        </fieldset>

        {file.error && <ErrorNotice>{file.error}</ErrorNotice>}
        {!!file.earlier?.length && file.status !== 'saved' && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950" role="note">
            این فایل پیش‌تر وارد شده است:{' '}
            {file.earlier.map((e, i) => (
              <React.Fragment key={`${e.code}-${e.version}-${e.atIso}`}>
                {i > 0 && ' — '}
                پیش‌نویس <span dir="ltr" className="font-mono-num font-semibold">{e.code}</span> نسخهٔ {toPersianDigits(e.version)}، {isoFa(e.atIso)}، {e.by}
              </React.Fragment>
            ))}
            . اگر همان سند است، به‌جای ورود دوباره همان پیش‌نویس را ادامه دهید.
          </p>
        )}

      </section>

      {/* What needs a person */}
      <section className="card p-4 space-y-2">
        <div className="flex items-center gap-2">
          <h2 className="section-title">موارد نیازمند بررسی</h2>
          <span className="chip chip-neutral">{toPersianDigits(actionable.length)}</span>
        </div>
        {actionable.length === 0 && <p className="muted">موردی باز نیست؛ هر مورد با اصلاحش از این فهرست می‌رود.</p>}
        <ul className="space-y-1.5 text-xs">
          {actionable.map((item) => {
            const style = LEVEL_STYLE[item.level];
            return (
              <li key={item.key} className="flex items-start gap-1">
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => openItem(item)}
                  className="flex-1 flex items-start gap-2 rounded-md px-1 py-1 pointer-coarse:min-h-11 text-start cursor-pointer hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent"
                  title={locked ? undefined : item.key.startsWith('p:') ? 'رفتن به همین خانه' : 'باز کردن ردیف در ویرایش صفحات'}
                >
                  <span className={`chip ${style.chip} shrink-0`}>
                    <style.icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {style.label}
                  </span>
                  <span className="text-slate-700 leading-6">{persianDigitsOutsideQuotes(item.message)}</span>
                </button>
                {item.checkable && !locked && (
                  <label className="shrink-0 inline-flex items-center gap-1 h-7 pointer-coarse:min-h-11 px-1.5 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={false}
                      aria-label={`بررسی شد: ${item.message.slice(0, 60)}`}
                      onChange={() => onCheck(item.key, true)}
                    />
                    بررسی شد
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        {review.checked.length > 0 && (
          <details className="border-t border-slate-100 pt-2 text-xs">
            <summary className="cursor-pointer text-slate-600 font-semibold">{toPersianDigits(review.checked.length)} مورد بررسی‌شده</summary>
            <ul className="mt-1 space-y-1">
              {review.checked.map((item) => (
                <li key={item.key} className="flex items-start gap-2 text-slate-600">
                  <label className="shrink-0 inline-flex items-center gap-1 pointer-coarse:min-h-11 cursor-pointer">
                    <input
                      type="checkbox"
                      checked
                      disabled={locked}
                      onChange={() => onCheck(item.key, false)}
                      aria-label={`برداشتن تیک بررسی: ${item.message.slice(0, 60)}`}
                    />
                  </label>
                  <span className="leading-6">{persianDigitsOutsideQuotes(item.message)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {infos.length > 0 && (
          <div className="border-t border-slate-100 pt-2">
            <button type="button" onClick={() => setShowInfo((v) => !v)} aria-expanded={showInfo} className="btn btn-sm btn-ghost pointer-coarse:min-h-11">
              <ChevronDown className={`w-4 h-4 transition-transform ${showInfo ? 'rotate-180' : ''}`} aria-hidden="true" />
              {toPersianDigits(infos.length)} اصلاح خودکار متن
            </button>
            {showInfo && (
              <ul className="mt-1 space-y-1 text-xs text-slate-600 ps-2">
                {infos.map((issue, i) => (
                  <li key={i}>{persianDigitsOutsideQuotes(issue.message)}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* BOM preview */}
      <section className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <h2 className="section-title">فرم بچ‌شیت (BOM)</h2>
          <span className="chip chip-neutral">{toPersianDigits(recipe.bomItems.length)} ردیف</span>
        </div>
        <div className="overflow-x-auto">
          <table className="table-ui text-xs">
            <thead>
              <tr>
                <th scope="col" className="w-10">ردیف</th>
                <th scope="col">کد کالا</th>
                <th scope="col">نام کالا</th>
                <th scope="col">واحد</th>
                <th scope="col">مقدار استاندارد</th>
              </tr>
            </thead>
            <tbody>
              {recipe.bomItems.map((b, i) => {
                const level = rowLevel(actionable, b.id);
                return (
                  <tr key={b.id} className={level ? LEVEL_STYLE[level].row : ''}>
                    <td className="font-mono-num text-slate-600">{toPersianDigits(i + 1)}</td>
                    <td className="font-mono-num" dir="ltr">
                      {b.materialCode}
                    </td>
                    <td className="font-semibold text-slate-800">{b.materialName}</td>
                    <td>{b.unit}</td>
                    <td className="font-mono-num">
                      {b.amountGroupHidden ? <span className="text-slate-600">مشترک با ردیف بالا</span> : b.standardAmount || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Steps preview */}
      <section className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <h2 className="section-title">روش ساخت</h2>
          <span className="chip chip-neutral">{toPersianDigits(recipe.manufacturingSteps.length)} مرحله</span>
          <span className="chip chip-neutral">
            {toPersianDigits(recipe.manufacturingSteps.reduce((n, s) => n + s.measurements.length, 0))} پارامتر
          </span>
        </div>
        {/* Phones: one card per step, with what each parameter still needs in view */}
        <ol className="md:hidden divide-y divide-slate-100 text-xs">
          {recipe.manufacturingSteps.map((s, i) => {
            const level = rowLevel(actionable, s.id);
            return (
              <li key={s.id} className={`p-3 space-y-1.5 ${level ? LEVEL_STYLE[level].row : ''}`}>
                {s.sectionTitleFa && (
                  <div className="font-bold text-brand-800">
                    {s.sectionTitleFa} {s.sectionTitleEn && <span className="font-normal" dir="ltr">{s.sectionTitleEn}</span>}
                  </div>
                )}
                <div className="flex items-baseline gap-2">
                  <span className="font-mono-num text-slate-600">{toPersianDigits(i + 1)}</span>
                  <span className="text-slate-600">{s.equipmentName}</span>
                  {s.forceNewPage && <span className="chip chip-neutral">صفحه جدید</span>}
                </div>
                <div className="text-slate-800 leading-6">{s.operationDescription}</div>
                {s.measurements.length > 0 && (
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-lg bg-slate-50 p-2">
                    <dt className="text-slate-600 font-semibold pb-0.5">ثبت نتایج</dt>
                    <dt className="text-slate-600 font-semibold pb-0.5">تنظیم نهایی</dt>
                    {s.measurements.map((m) => (
                      <React.Fragment key={m.id}>
                        <dd className="font-mono-num text-end" dir="ltr">{m.resultPrompt || '—'}</dd>
                        <dd className={`font-mono-num text-end ${m.resultPrompt && m.resultPrompt !== '-' && !m.finalAdjustment ? 'text-red-700 font-bold' : ''}`} dir="ltr">
                          {m.finalAdjustment || (m.resultPrompt && m.resultPrompt !== '-' ? 'خالی' : '—')}
                        </dd>
                      </React.Fragment>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ol>
        <div className="hidden md:block overflow-x-auto">
          <table className="table-ui text-xs">
            <thead>
              <tr>
                <th scope="col" className="w-12">ردیف</th>
                <th scope="col">تجهیز</th>
                <th scope="col">شرح عملیات</th>
                <th scope="col">ثبت نتایج</th>
                <th scope="col">تنظیم نهایی</th>
              </tr>
            </thead>
            <tbody>
              {recipe.manufacturingSteps.map((s, i) => {
                const level = rowLevel(actionable, s.id);
                return (
                  <React.Fragment key={s.id}>
                    {s.sectionTitleFa && (
                      <tr className="bg-brand-50">
                        <td colSpan={5} className="p-2 font-bold text-brand-800">
                          {s.sectionTitleFa} {s.sectionTitleEn && <span className="font-normal" dir="ltr">{s.sectionTitleEn}</span>}
                        </td>
                      </tr>
                    )}
                    <tr className={`align-top ${level ? LEVEL_STYLE[level].row : ''}`}>
                      <td className="p-2 font-mono-num text-slate-600">
                        {toPersianDigits(i + 1)}
                        {s.forceNewPage && <div className="text-xs text-slate-600">صفحه جدید</div>}
                      </td>
                      <td className="p-2 text-slate-600 whitespace-nowrap">{s.equipmentName}</td>
                      <td className="p-2 text-slate-800 leading-6 min-w-64">{s.operationDescription}</td>
                      <td className="p-2 font-mono-num" dir="ltr">
                        {s.measurements.map((m) => (
                          <div key={m.id}>{m.resultPrompt || '—'}</div>
                        ))}
                      </td>
                      <td className="p-2 font-mono-num" dir="ltr">
                        {s.measurements.map((m) => (
                          <div key={m.id} className={m.resultPrompt && m.resultPrompt !== '-' && !m.finalAdjustment ? 'text-red-700 font-bold' : ''}>
                            {m.finalAdjustment || (m.resultPrompt && m.resultPrompt !== '-' ? 'خالی' : '—')}
                          </div>
                        ))}
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {/* Save stays in sight at the bottom while the issues and the pages are read */}
      <div className="sticky bottom-16 md:bottom-0 z-10 card shadow-lg px-3 py-2.5 sm:px-4 sm:py-3 flex flex-wrap items-center gap-2">
        {file.status === 'saved' && file.saved ? (
          <>
            <span className="chip chip-success">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              پیش‌نویس {file.saved.code} نسخه {toPersianDigits(file.saved.version)} ساخته شد
            </span>
            <button type="button" onClick={() => onOpenDraft(file.saved!)} className="btn btn-primary pointer-coarse:min-h-11">
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              باز کردن پیش‌نویس
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => onEditPages()} disabled={locked} className="btn btn-secondary pointer-coarse:min-h-11">
              <FilePen className="w-4 h-4" aria-hidden="true" />
              ویرایش صفحات
            </button>
            <button type="button" onClick={onSave} disabled={!canSave || locked} className="btn btn-primary pointer-coarse:min-h-11">
              {file.status === 'saving' ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileUp className="w-4 h-4" aria-hidden="true" />}
              ذخیره به‌صورت پیش‌نویس
            </button>
            {edits > 0 && <span className="chip chip-warning">{toPersianDigits(edits)} ویرایش ذخیره‌نشده</span>}
            {actionable.length > 0 ? (
              <span className="chip chip-warning">{toPersianDigits(actionable.length)} مورد باز</span>
            ) : (
              <span className="chip chip-success">موردی باز نیست</span>
            )}
            {!canSave && !locked && (
              <span className="text-xs font-semibold text-red-700" role="status">
                برای ذخیره: {review.saveBlockers.join('، ')}
              </span>
            )}
            {canSave && (
              <span className="muted">
                {actionable.length > 0
                  ? 'پیش‌نویس با موارد باز هم ذخیره می‌شود؛ ارسال برای تأیید QA پس از تکمیل آن‌هاست.'
                  : 'صفحات را با سند اصلی مقایسه کنید.'}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
