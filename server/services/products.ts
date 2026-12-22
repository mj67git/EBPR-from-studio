import {
  approveMbr,
  createBlankMbrTemplate,
  createDraftVersion,
  createNewProductMbr,
  MbrWorkflowError,
  returnMbrToDraft,
  submitMbrForReview,
  updateDraftMbr,
} from '../../src/domain/mbr';
import {
  BprProduct,
  MasterBatchRecord,
  PelletRole,
  ProductionUnitId,
  ProductType,
  YieldReference,
} from '../../src/types/bpr';
import { PELLET_FORM_SETS } from '../../src/domain/recipe';
import { normalizeProductName, productNamedOnLine } from '../../src/domain/productName';
import { normalizeBomItems } from '../../src/domain/recipe';
import { PRODUCTION_UNITS } from '../../src/data/mockProducts';
import {
  sanitizeImportedBom,
  sanitizeImportedFixedPages,
  sanitizeImportedForms,
  sanitizeImportedIpqc,
  sanitizeImportedExtraForms,
  sanitizeImportedPackaging,
  sanitizeImportedPackContainers,
  sanitizeImportedReconciliation,
  sanitizeImportedSteps,
  sanitizeStepColumnWidths,
} from '../../src/import/importPayload';
import { Db, Queryable, withTransaction } from '../db/pool';
import { Actor, appendAudit } from '../repositories/audit';
import {
  ConcurrencyError,
  getBatch,
  getMbr,
  insertMbr,
  listMbrs,
  lockProductMbrs,
  NotFoundError,
  updateBatch,
  updateMbr,
} from '../repositories/catalog';
import { ChangeRequest } from '../../src/domain/changeRequest';
import {
  completeOnApproval,
  draftFieldsFor,
  linkDraft,
  requestForDraft,
  unlinkDiscardedDraft,
} from './changeRequests';
import { INITIAL_LOAD_REASON, isInitialLoadEnabled } from './settings';
import { SignatureRequest, signedChange } from './signatures';
import { asRef, changedOnly } from './catalogHelpers';

function requireReviewedVersion(mbr: MasterBatchRecord | undefined, expectedRowVersion: number): void {
  if (!mbr || mbr.rowVersion !== expectedRowVersion) {
    throw new ConcurrencyError('نسخهٔ بازبینی‌شده تغییر کرده است. سند را دوباره بازبینی کنید.');
  }
}

/** A yield reference from the editor: numbers or null, a short unit; nothing when all are empty */
function sanitizeYieldReference(raw: unknown): YieldReference | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const ref: YieldReference = {
    standardQuantity: num(r.standardQuantity),
    unit: typeof r.unit === 'string' ? r.unit.trim().slice(0, 20) : '',
    minPercent: num(r.minPercent),
    maxPercent: num(r.maxPercent),
  };
  return ref.standardQuantity === null && ref.minPercent === null && ref.maxPercent === null ? undefined : ref;
}

/** Fields of a draft MBR the editor may change; identity and workflow fields are not among them */
const DRAFT_EDITABLE_FIELDS = [
  'forms',
  'yieldReference',
  'pelletRole',
  'nameFa',
  'nameEn',
  'productType',
  'isMainProduct',
  'unitId',
  'sectionName',
  'defaultBatchSize',
  'defaultBatchSizeNumeric',
  'batchSizeUnit',
  'bomItems',
  'manufacturingSteps',
  'packagingMaterials',
  'ipqcTests',
  'reconciliationRows',
  'finalPackContainers',
  'extraForms',
  'stepColumnWidths',
] as const;

export interface ImportProductInput {
  target:
    | { kind: 'NEW'; unitId: ProductionUnitId; reprocessOfProductId?: string; blendOfProductId?: string }
    | { kind: 'VERSION'; productId: string };
  product: {
    code: string;
    nameFa: string;
    nameEn: string;
    productType: ProductType;
    defaultBatchSizeNumeric: number;
    batchSizeUnit: string;
    /** Pellet unit record type, which sets its forms */
    pelletRole?: PelletRole;
  };
  bomItems: unknown;
  manufacturingSteps: unknown;
  packagingMaterials?: unknown;
  /** Edited in the import page before saving: the forms and the rows of the fixed forms */
  forms?: unknown;
  yieldReference?: unknown;
  reconciliationRows?: unknown;
  finalPackContainers?: unknown;
  ipqcTests?: unknown;
  /** Forms outside the standard ones (فرم ضمیمه) */
  extraForms?: unknown;
  /** Sparse overrides for fixed pages edited prior to saving the Word import */
  fixedPages?: unknown;
  /** Custom column widths for the Manufacturing Steps table */
  stepColumnWidths?: unknown;
  /** `editCount`: changes the user made to the parsed file before saving */
  source: { fileName: string; sha256: string; issueCount: number; editCount?: number };
  /** Approved change request the draft is opened on; absent for an initial load */
  changeRequestId?: string;
  /** Existing record loaded while the administrator has the initial load on */
  initialLoad?: boolean;
}

/** A draft opened on a change request, with the request as it is now */
export interface OpenedDraft {
  mbr: MasterBatchRecord;
  changeRequest: ChangeRequest | null;
}

/** Products and their MBR versions: create, import, edit, review, approve, move, rename, delete */
export function createProductService(db: Db) {
  /** Checks the product a new reprocess method is for: it exists and is not a method itself */
  const reprocessTarget = async (tx: Queryable, productId?: string): Promise<string | undefined> => {
    if (!productId) return undefined;
    const versions = (await listMbrs(tx)).filter((m) => m.productId === productId);
    if (versions.length === 0) throw new NotFoundError('محصول اصلی روش ری‌پروسس پیدا نشد.');
    if (versions.some((m) => m.reprocessOfProductId || m.blendOfProductId)) {
      throw new MbrWorkflowError('روش ری‌پروسس یا مخلوطی فقط برای محصول اصلی تعریف می‌شود، نه برای روش ری‌پروسس یا مخلوطی دیگر.');
    }
    return productId;
  };

  /** Production line of a product (its latest version) */
  const lineOf = async (tx: Queryable, productId: string): Promise<ProductionUnitId> => {
    const versions = (await listMbrs(tx)).filter((m) => m.productId === productId);
    return versions[versions.length - 1].unitId;
  };

  /** Two products of one line never share a Persian name: the batch list groups by it */
  const assertNameFree = (mbrs: MasterBatchRecord[], candidate: { productId?: string; unitId: ProductionUnitId; nameFa: string }) => {
    const other = productNamedOnLine(mbrs, candidate);
    if (!other) return;
    const line = PRODUCTION_UNITS.find((u) => u.id === candidate.unitId)?.nameFa ?? candidate.unitId;
    throw new MbrWorkflowError(`محصول «${other.nameFa}» (${other.code}) با همین نام در خط ${line} هست؛ نام دیگری انتخاب کنید.`);
  };

  return {
    async createProduct(
      actor: Actor,
      input: {
        templateMbrId: string;
        code: string;
        nameFa: string;
        nameEn: string;
        unitId: ProductionUnitId;
        changeRequestId: string;
        /** Defines a reprocess method of this product instead of a product */
        reprocessOfProductId?: string;
        /** Defines a blending method of this product instead of a product */
        blendOfProductId?: string;
      }
    ): Promise<OpenedDraft> {
      return withTransaction(db, async (tx) => {
        const request = await requestForDraft(tx, input.changeRequestId, { kind: 'NEW' });
        const reprocessOf = await reprocessTarget(tx, input.reprocessOfProductId);
        const blendOf = reprocessOf ? undefined : await reprocessTarget(tx, input.blendOfProductId);
        const template = input.templateMbrId ? await getMbr(tx, input.templateMbrId) : createBlankMbrTemplate();
        // A reprocess / blending method always lives on its product's line
        const baseOf = reprocessOf ?? blendOf;
        const unitId = baseOf ? await lineOf(tx, baseOf) : input.unitId;
        assertNameFree(await listMbrs(tx), { unitId, nameFa: input.nameFa });
        const draft = {
          ...createNewProductMbr(
            template,
            { code: input.code, nameFa: input.nameFa, nameEn: input.nameEn, unitId },
            asRef(actor)
          ),
          ...draftFieldsFor(request),
          ...(reprocessOf ? { reprocessOfProductId: reprocessOf } : {}),
          ...(blendOf ? { blendOfProductId: blendOf } : {}),
        };
        const saved = await insertMbr(tx, draft, actor.userId);
        await appendAudit(tx, actor, {
          action: 'MBR_CREATED',
          entityType: 'MBR',
          entityId: saved.id,
          reason: saved.changeReason,
          details: {
            productId: saved.productId,
            version: 1,
            code: saved.code,
            template: template.id || null,
            changeRequestNo: request.requestNo,
            reprocessOfProductId: reprocessOf ?? null,
            blendOfProductId: blendOf ?? null,
          },
        });
        return { mbr: saved, changeRequest: await linkDraft(tx, actor, request, saved) };
      });
    },

    /**
     * Creates a draft from a batch record imported from Word: version 1 of a new product, or a
     * new draft version of an existing one. The draft goes through review and approval like any
     * other; the source file's name and SHA-256 are kept in the audit trail.
     */
    async importProduct(actor: Actor, input: ImportProductInput): Promise<OpenedDraft> {
      const bomItems = normalizeBomItems(sanitizeImportedBom(input.bomItems));
      const manufacturingSteps = sanitizeImportedSteps(input.manufacturingSteps);
      const packagingMaterials = sanitizeImportedPackaging(input.packagingMaterials);
      const forms = sanitizeImportedForms(input.forms);
      const yieldReference = sanitizeYieldReference(input.yieldReference);
      const reconciliationRows = sanitizeImportedReconciliation(input.reconciliationRows);
      const finalPackContainers = sanitizeImportedPackContainers(input.finalPackContainers);
      const ipqcTests = sanitizeImportedIpqc(input.ipqcTests);
      const extraForms = sanitizeImportedExtraForms(input.extraForms);
      const fixedPages = sanitizeImportedFixedPages(input.fixedPages);
      const stepColumnWidths = sanitizeStepColumnWidths(input.stepColumnWidths);
      const editCount = Math.min(Math.max(Math.floor(input.source.editCount ?? 0), 0), 100000);
      const fileName = input.source.fileName.slice(0, 200);
      const reason = `ورود از فایل Word: ${fileName}`;
      return withTransaction(db, async (tx) => {
        let request: ChangeRequest | null = null;
        if (input.initialLoad) {
          if (!(await isInitialLoadEnabled(tx))) {
            throw new MbrWorkflowError('ورود اولیه سوابق موجود توسط مدیر سامانه غیرفعال شده است؛ درخواست ایجاد / تغییر را انتخاب کنید.');
          }
        } else {
          request = await requestForDraft(tx, input.changeRequestId ?? '', input.target.kind === 'VERSION' ? input.target : { kind: 'NEW' });
        }
        const reprocessOf = input.target.kind === 'NEW' ? await reprocessTarget(tx, input.target.reprocessOfProductId) : undefined;
        const blendOf =
          input.target.kind === 'NEW' && !reprocessOf ? await reprocessTarget(tx, input.target.blendOfProductId) : undefined;
        let draft: MasterBatchRecord;
        if (input.target.kind === 'VERSION') {
          const versions = await lockProductMbrs(tx, input.target.productId);
          if (versions.length === 0) throw new MbrWorkflowError('محصول انتخاب‌شده پیدا نشد.');
          const next = createDraftVersion(versions, input.target.productId, reason, asRef(actor));
          draft = next.find((m) => !versions.some((v) => v.id === m.id))!;
        } else {
          const taken = (await listMbrs(tx)).find((m) => m.code.trim().toUpperCase() === input.product.code.trim().toUpperCase());
          if (taken) {
            throw new MbrWorkflowError(`کد ${input.product.code} برای محصول «${taken.nameFa}» استفاده شده است؛ نسخه جدید آن را بسازید یا کد دیگری وارد کنید.`);
          }
          const template = { ...createBlankMbrTemplate(), productType: input.product.productType };
          const baseOf = reprocessOf ?? blendOf;
          const unitId = baseOf ? await lineOf(tx, baseOf) : input.target.unitId;
          draft = createNewProductMbr(
            template,
            { code: input.product.code.trim(), nameFa: input.product.nameFa, nameEn: input.product.nameEn, unitId },
            asRef(actor)
          );
        }
        const size = input.product.defaultBatchSizeNumeric;
        draft = {
          ...draft,
          nameFa: input.product.nameFa,
          nameEn: input.product.nameEn,
          productType: input.product.productType,
          defaultBatchSizeNumeric: size,
          batchSizeUnit: input.product.batchSizeUnit,
          defaultBatchSize: size > 0 ? `${size} ${input.product.batchSizeUnit}` : '',
          // A blending record's batch sheet is blank on paper: its empty rows are printed, not stored
          bomItems: blendOf ? bomItems.filter((i) => i.materialName.trim() || i.materialCode.trim()) : bomItems,
          manufacturingSteps,
          ...(packagingMaterials ? { packagingMaterials } : {}),
          // Pellet records: their own forms, in the order of the Word forms
          ...(input.product.pelletRole ? { pelletRole: input.product.pelletRole, forms: PELLET_FORM_SETS[input.product.pelletRole] } : {}),
          // Chosen in the import page; the pellet set above stays when none was sent
          ...(forms && forms.length ? { forms } : {}),
          ...(yieldReference ? { yieldReference } : {}),
          ...(reconciliationRows ? { reconciliationRows } : {}),
          ...(finalPackContainers ? { finalPackContainers } : {}),
          ...(ipqcTests ? { ipqcTests } : {}),
          ...(extraForms?.length ? { extraForms } : {}),
          ...(fixedPages ? { fixedPages } : {}),
          ...(stepColumnWidths ? { stepColumnWidths } : {}),
          ...(request ? draftFieldsFor(request) : { changeReason: INITIAL_LOAD_REASON, initialLoad: true }),
          ...(reprocessOf ? { reprocessOfProductId: reprocessOf } : {}),
          ...(blendOf ? { blendOfProductId: blendOf } : {}),
        };
        assertNameFree(await listMbrs(tx), draft);
        const saved = await insertMbr(tx, draft, actor.userId);
        await appendAudit(tx, actor, {
          action: 'MBR_IMPORTED',
          entityType: 'MBR',
          entityId: saved.id,
          reason: `${saved.changeReason} — ${reason}`,
          details: {
            productId: saved.productId,
            version: saved.version,
            code: saved.code,
            changeRequestNo: request?.requestNo ?? null,
            initialLoad: !request,
            mode: input.target.kind,
            fileName,
            sha256: input.source.sha256,
            bomRows: bomItems.length,
            steps: manufacturingSteps.length,
            openIssues: input.source.issueCount,
            editedBeforeSave: editCount,
          },
        });
        return { mbr: saved, changeRequest: request ? await linkDraft(tx, actor, request, saved) : null };
      });
    },

    async createDraftVersion(actor: Actor, productId: string, changeRequestId: string): Promise<OpenedDraft> {
      return withTransaction(db, async (tx) => {
        const versions = await lockProductMbrs(tx, productId);
        const request = await requestForDraft(tx, changeRequestId, { kind: 'VERSION', productId });
        const fields = draftFieldsFor(request);
        const next = createDraftVersion(versions, productId, fields.changeReason, asRef(actor));
        const draft = { ...next.find((m) => !versions.some((v) => v.id === m.id))!, ...fields };
        const saved = await insertMbr(tx, draft, actor.userId);
        await appendAudit(tx, actor, {
          action: 'MBR_VERSION_CREATED',
          entityType: 'MBR',
          entityId: saved.id,
          reason: fields.changeReason,
          details: { productId, version: saved.version, changeRequestNo: request.requestNo },
        });
        return { mbr: saved, changeRequest: await linkDraft(tx, actor, request, saved) };
      });
    },

    async updateDraft(
      actor: Actor,
      mbrId: string,
      expectedRowVersion: number,
      changes: Record<string, unknown>
    ): Promise<MasterBatchRecord> {
      return withTransaction(db, async (tx) => {
        const current = await getMbr(tx, mbrId, true);
        const edited = updateDraftMbr(current, (draft) => {
          const next = { ...draft } as Record<string, unknown>;
          for (const field of DRAFT_EDITABLE_FIELDS) {
            if (field in changes) next[field] = changes[field];
          }
          if ('yieldReference' in changes) next.yieldReference = sanitizeYieldReference(changes.yieldReference);
          if ('extraForms' in changes) next.extraForms = sanitizeImportedExtraForms(changes.extraForms) ?? [];
          if ('stepColumnWidths' in changes) {
            const widths = sanitizeStepColumnWidths(changes.stepColumnWidths);
            if (widths) next.stepColumnWidths = widths;
            else delete next.stepColumnWidths;
          }
          // Numbers in the Persian name are written one way (Latin digits, «8.5 %»)
          if (typeof next.nameFa === 'string') next.nameFa = normalizeProductName(next.nameFa, String(next.nameEn ?? ''));
          return next as unknown as MasterBatchRecord;
        });
        const diff = changedOnly(current, edited).filter((c) => c.path !== 'rowVersion');
        if (diff.length === 0) return current;
        const saved = await updateMbr(tx, edited, { expectedRowVersion });
        await appendAudit(tx, actor, {
          action: 'MBR_DRAFT_UPDATED',
          entityType: 'MBR',
          entityId: mbrId,
          details: { version: current.version, changes: diff },
        });
        return saved;
      });
    },

    async submit(actor: Actor, mbrId: string, password: unknown, expectedRowVersion: number): Promise<MasterBatchRecord> {
      const current = await getMbr(db, mbrId);
      requireReviewedVersion(current, expectedRowVersion);
      const request: SignatureRequest = {
        meaning: `ارسال MBR ${current.code} نسخه ${current.version} برای تأیید QA`,
        entityType: 'MBR',
        entityId: mbrId,
      };
      return signedChange(db, actor, password, request, {
        // The name and line of the draft before the password; the draft itself is checked in the transaction
        precheck: async () => assertNameFree(await listMbrs(db), current),
        change: async (tx, sign) => {
          const versions = await lockProductMbrs(tx, current.productId);
          requireReviewedVersion(versions.find((m) => m.id === mbrId), expectedRowVersion);
          const next = submitMbrForReview(versions, mbrId, asRef(actor)).find((m) => m.id === mbrId)!;
          const saved = await updateMbr(tx, next, { expectedRowVersion, submittedBy: actor.userId ?? undefined });
          await appendAudit(tx, actor, {
            action: 'MBR_SUBMITTED',
            entityType: 'MBR',
            entityId: mbrId,
            details: { version: saved.version, reviewedRowVersion: expectedRowVersion },
          });
          await sign(saved);
          return saved;
        },
      });
    },

    /**
     * Moves a product (every version and batch) to another production line, signed by the
     * administrator. A product's reprocess and blending methods move with it; a method itself can
     * only go to its product's line. The status of the versions does not change.
     */
    async moveProductToLine(
      actor: Actor,
      productId: string,
      input: { unitId: ProductionUnitId; reason: string; password: unknown }
    ): Promise<{ mbrs: MasterBatchRecord[]; batches: BprProduct[] }> {
      const reason = input.reason.trim();
      if (!reason) throw new MbrWorkflowError('ثبت دلیل انتقال الزامی است.');
      const target = PRODUCTION_UNITS.find((u) => u.id === input.unitId);
      if (!target) throw new MbrWorkflowError('خط تولید مقصد معتبر نیست.');
      const all = await listMbrs(db);
      const versions = all.filter((m) => m.productId === productId);
      if (versions.length === 0) throw new NotFoundError('محصول پیدا نشد.');
      const latest = versions[versions.length - 1];
      const from = PRODUCTION_UNITS.find((u) => u.id === latest.unitId);
      if (latest.unitId === target.id) throw new MbrWorkflowError(`${latest.code} هم‌اکنون در خط ${target.nameFa} است.`);
      const baseOf = latest.reprocessOfProductId ?? latest.blendOfProductId;
      if (baseOf) {
        const baseLine = await lineOf(db, baseOf);
        if (baseLine !== target.id) {
          const name = PRODUCTION_UNITS.find((u) => u.id === baseLine)?.nameFa ?? baseLine;
          throw new MbrWorkflowError(`روش ری‌پروسس / مخلوطی باید در خط محصول اصلی (${name}) باشد.`);
        }
      }
      // The product and, for a main product, its reprocess / blending methods
      const productIds = [
        productId,
        ...new Set(all.filter((m) => m.reprocessOfProductId === productId || m.blendOfProductId === productId).map((m) => m.productId)),
      ];
      // Each product that moves keeps its name, which must be free on the new line
      const staying = all.filter((m) => !productIds.includes(m.productId));
      for (const id of productIds) assertNameFree(staying, { unitId: target.id, nameFa: all.filter((m) => m.productId === id).at(-1)!.nameFa });
      const request: SignatureRequest = {
        meaning: `انتقال بچ‌رکورد ${latest.code} از ${from?.nameFa ?? latest.unitId} به ${target.nameFa}`,
        entityType: 'MBR',
        entityId: latest.id,
      };
      return signedChange(db, actor, input.password, request, {
        // No check of its own before the password: the product and the line were checked above
        precheck: () => undefined,
        change: async (tx, sign) => {
          const mbrs: MasterBatchRecord[] = [];
          for (const id of productIds) {
            for (const m of await lockProductMbrs(tx, id)) mbrs.push(await updateMbr(tx, { ...m, unitId: target.id }));
          }
          const { rows } = await tx.query<{ id: string }>(
            'SELECT id FROM batches WHERE product_id = ANY($1::text[]) FOR UPDATE',
            [productIds]
          );
          const batches: BprProduct[] = [];
          for (const { id } of rows) {
            const b = await getBatch(tx, id);
            batches.push(await updateBatch(tx, { ...b, unitId: target.id }));
          }
          await appendAudit(tx, actor, {
            action: 'PRODUCT_MOVED_TO_LINE',
            entityType: 'MBR',
            entityId: latest.id,
            reason,
            details: {
              productId,
              code: latest.code,
              from: latest.unitId,
              to: target.id,
              versions: mbrs.filter((m) => m.productId === productId).map((m) => m.version),
              methodsMoved: [...new Set(mbrs.filter((m) => m.productId !== productId).map((m) => m.code))],
              batches: batches.map((b) => b.batchNo),
            },
          });
          // Signed: the product as it was before the move; the new line is in the meaning and the audit entry
          await sign(latest);
          return { mbrs, batches };
        },
      });
    },

    /** Legacy endpoint: a name on an approved MBR or issued batch is controlled document content. */
    async renameProduct(
      _actor: Actor,
      _productId: string,
      _input: { nameFa: string; reason: string; password: unknown }
    ): Promise<{ mbrs: MasterBatchRecord[]; batches: BprProduct[] }> {
      throw new MbrWorkflowError('اصلاح رسمی نام باید با درخواست تغییر، نسخهٔ جدید MBR و تأیید QA انجام شود؛ محتوای نسخه‌ها و بچ‌های قبلی قابل بازنویسی نیست.');
    },

    async returnToDraft(actor: Actor, mbrId: string, note: string): Promise<MasterBatchRecord> {
      return withTransaction(db, async (tx) => {
        const current = await getMbr(tx, mbrId);
        const versions = await lockProductMbrs(tx, current.productId);
        const next = returnMbrToDraft(versions, mbrId, asRef(actor), note).find((m) => m.id === mbrId)!;
        const saved = await updateMbr(tx, next);
        await appendAudit(tx, actor, {
          action: 'MBR_RETURNED_TO_DRAFT',
          entityType: 'MBR',
          entityId: mbrId,
          reason: note,
          details: { version: saved.version },
        });
        return saved;
      });
    },

    /**
     * Discards a draft that was never approved. Only drafts can go (review, effective and
     * superseded versions are records); the reason and the full draft are kept in the audit trail.
     */
    async discardDraft(
      actor: Actor,
      mbrId: string,
      reason: string
    ): Promise<{ id: string; productId: string; changeRequest: ChangeRequest | null }> {
      if (!reason.trim()) throw new MbrWorkflowError('ثبت دلیل حذف پیش‌نویس الزامی است.');
      return withTransaction(db, async (tx) => {
        const current = await getMbr(tx, mbrId);
        await lockProductMbrs(tx, current.productId);
        const draft = await getMbr(tx, mbrId, true);
        if (draft.status !== 'DRAFT') {
          throw new MbrWorkflowError('فقط نسخه پیش‌نویس قابل حذف است؛ نسخه‌های ارسال‌شده یا تأییدشده جزو سوابق هستند.');
        }
        const changeRequest = await unlinkDiscardedDraft(tx, actor, mbrId);
        await tx.query('DELETE FROM mbrs WHERE id = $1', [mbrId]);
        await appendAudit(tx, actor, {
          action: 'MBR_DRAFT_DISCARDED',
          entityType: 'MBR',
          entityId: mbrId,
          reason: reason.trim(),
          details: { code: draft.code, version: draft.version, productId: draft.productId, draft },
        });
        return { id: mbrId, productId: draft.productId, changeRequest };
      });
    },

    async approve(
      actor: Actor,
      mbrId: string,
      password: unknown,
      expectedRowVersion: number
    ): Promise<{ mbrs: MasterBatchRecord[]; changeRequest: ChangeRequest | null }> {
      const current = await getMbr(db, mbrId);
      requireReviewedVersion(current, expectedRowVersion);
      const request: SignatureRequest = {
        meaning: `تأیید و لازم‌الاجرا کردن MBR ${current.code} نسخه ${current.version}`,
        entityType: 'MBR',
        entityId: mbrId,
      };
      return signedChange(db, actor, password, request, {
        // No check of its own before the password: the version is checked in the transaction, as before
        precheck: () => undefined,
        change: async (tx, sign) => {
          const versions = await lockProductMbrs(tx, current.productId);
          requireReviewedVersion(versions.find((m) => m.id === mbrId), expectedRowVersion);
          const { rows } = await tx.query<{ submitted_by: string | null }>('SELECT submitted_by FROM mbrs WHERE id = $1', [mbrId]);
          if (!actor.userId || !rows[0]?.submitted_by) {
            throw new MbrWorkflowError('هویت ارسال‌کنندهٔ این نسخه قابل احراز نیست؛ تأیید به تصمیم QA نیاز دارد.');
          }
          if (rows[0].submitted_by === actor.userId) {
            throw new MbrWorkflowError('ارسال‌کننده نسخه نمی‌تواند همان نسخه را تأیید کند (تفکیک وظایف).');
          }
          const next = approveMbr(versions, mbrId, asRef(actor));
          const previousEffective = versions.find((m) => m.status === 'EFFECTIVE');
          const nameChange = previousEffective && previousEffective.nameFa !== current.nameFa
            ? {
                fromMbrId: previousEffective.id,
                fromVersion: previousEffective.version,
                fromNameFa: previousEffective.nameFa,
                toMbrId: current.id,
                toVersion: current.version,
                toNameFa: current.nameFa,
                reason: current.changeReason,
                changeRequestId: current.changeRequestId ?? null,
                changeRequestNo: current.changeRequestNo ?? null,
              }
            : undefined;
          const changed: MasterBatchRecord[] = [];
          // Supersede the old effective version first: the unique index allows one EFFECTIVE row
          const ordered = [...next].sort((a, b) => (a.status === 'SUPERSEDED' ? -1 : b.status === 'SUPERSEDED' ? 1 : 0));
          for (const m of ordered) {
            const before = versions.find((v) => v.id === m.id)!;
            if (before.status === m.status) continue;
            changed.push(await updateMbr(tx, m, m.id === mbrId ? { expectedRowVersion, approvedBy: actor.userId ?? undefined } : {}));
            await appendAudit(tx, actor, {
              action: m.id === mbrId ? 'MBR_APPROVED' : 'MBR_SUPERSEDED',
              entityType: 'MBR',
              entityId: m.id,
              details: { version: m.version, from: before.status, to: m.status, ...(m.id === mbrId ? { reviewedRowVersion: expectedRowVersion, ...(nameChange ? { nameChange } : {}) } : {}) },
            });
          }
          const approved = next.find((m) => m.id === mbrId)!;
          await sign(changed.find((m) => m.id === mbrId)!);
          return { mbrs: changed, changeRequest: await completeOnApproval(tx, actor, approved) };
        },
      });
    },
  };
}
