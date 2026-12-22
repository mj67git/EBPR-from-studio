import { Router } from 'express';
import { PRODUCTION_UNITS } from '../../src/data/mockProducts';
import { MAX_BATCH_RANGE } from '../../src/domain/batchNumber';
import { buildMbrPreviewDocument, MAX_MIXED_LOTS } from '../../src/domain/mbr';
import { normalizeProductName } from '../../src/domain/productName';
import { BatchIssueHeader, ProductionUnitId, QaReviewDecision } from '../../src/types/bpr';
import { requirePermission, route } from '../auth/middleware';
import { visibleRecords } from '../auth/divisions';
import type { Permission } from '../../src/domain/permissions';
import { Db } from '../db/pool';
import { badRequest } from '../errors';
import { batchSummariesJson, getBatch, getMbr, listMbrSummaries } from '../repositories/catalog';
import { CatalogService } from '../services/catalog';
import { ChangeRequestService } from '../services/changeRequests';
import { listChangeRequests } from '../repositories/changeRequests';
import { listComplaints } from '../repositories/complaints';
import { listSignatures } from '../services/signatures';
import { RenderOptions } from '../pdf';
import { sendPdf } from './pdfResponse';
import type { BprProduct } from '../../src/types/bpr';
import { BATCH_LIST_FILTERS } from '../../src/domain/batchListFilters';
import { batchListPage } from '../repositories/batchList';
import { getTodayJalaliParts } from '../../src/utils/shamsiDate';

export type PdfRenderer = (
  document: BprProduct,
  options?: RenderOptions
) => Promise<{ pdf: Buffer; totalPages: number }>;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const reviewedVersion = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw badRequest('شماره بازبینی رکورد برای امضا الزامی است.');
  }
  return value;
};

const int = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n)) throw badRequest('شماره نسخه رکورد (rowVersion) ارسال نشده است.');
  return n;
};

/** Only batch-specific inputs may cross from the request into the issued record. */
function readIssueHeader(raw: unknown, needsBatchNo = true): BatchIssueHeader {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('مشخصات بچ ارسال نشده است.');
  const input = raw as Record<string, unknown>;
  const field = (key: keyof BatchIssueHeader) => {
    const value = input[key];
    if (typeof value !== 'string') throw badRequest(`فیلد مشخصات بچ معتبر نیست: ${key}`);
    return value;
  };
  const size = input.batchSizeNumeric;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
    throw badRequest('سایز عددی بچ معتبر نیست.');
  }
  const header: BatchIssueHeader = {
    batchNo: needsBatchNo ? field('batchNo') : '',
    batchSize: field('batchSize'),
    batchSizeNumeric: size,
    issueDateFa: field('issueDateFa'),
    issueDateEn: field('issueDateEn'),
    shamsiYear: field('shamsiYear'),
    previousProductNameAndBatch: field('previousProductNameAndBatch'),
    requesterName: field('requesterName'),
    requesterRole: field('requesterRole'),
    approverName: field('approverName'),
    approverRole: field('approverRole'),
    requestRemarks: field('requestRemarks'),
  };
  if (input.mixedLots !== undefined) {
    if (!Array.isArray(input.mixedLots) || input.mixedLots.length > MAX_MIXED_LOTS) throw badRequest('فهرست لات‌ها معتبر نیست.');
    header.mixedLots = input.mixedLots.map((lot: unknown) => {
      if (!lot || typeof lot !== 'object' || !('batchNo' in lot) || typeof lot.batchNo !== 'string' ||
          !('weight' in lot) || typeof lot.weight !== 'number' || !Number.isFinite(lot.weight)) {
        throw badRequest('مشخصات لات معتبر نیست.');
      }
      return { batchNo: lot.batchNo, weight: lot.weight };
    });
  }
  return header;
}

export function catalogRoutes(
  db: Db,
  catalog: CatalogService,
  changeRequests: ChangeRequestService,
  renderPdf: PdfRenderer
): Router {
  const router = Router();

  router.get(
    '/catalog',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      // MBR versions and batches without their recipe content; each is loaded in full when it is opened.
      // Only the lines of the user's divisions (server/auth/divisions.ts)
      const scope = req.scope!;
      const units = scope.all ? undefined : scope.units;
      const [mbrs, batches, allRequests, allComplaints, visible] = await Promise.all([
        listMbrSummaries(db, units),
        req.query.batches === 'none' ? Promise.resolve('[]') : batchSummariesJson(db, units),
        listChangeRequests(db),
        listComplaints(db),
        visibleRecords(db, scope),
      ]);
      // Each register only to whoever may see it (the role matrix), and of the user's lines
      const can = (p: Permission) => !!req.permissions?.includes(p);
      const requests = !can('changeRequests.view') ? [] : visible ? allRequests.filter((r) => visible.requests.has(r.id)) : allRequests;
      const complaints = !can('complaints.view') ? [] : visible ? allComplaints.filter((c) => visible.complaints.has(c.id)) : allComplaints;
      // The batches arrive as JSON text from the database and go out as they are
      res
        .type('json')
        .send(`{"mbrs":${JSON.stringify(mbrs)},"batches":${batches},"changeRequests":${JSON.stringify(requests)},"complaints":${JSON.stringify(complaints)}}`);
    })
  );

  router.get(
    '/batch-list',
    requirePermission('batchList.view'),
    route(async (req, res) => {
      const field = (name: string) => typeof req.query[name] === 'string' ? String(req.query[name]) : '';
      const requestedUnits = field('units').split(',').filter(Boolean);
      const permitted = req.scope!.all ? PRODUCTION_UNITS.map((unit) => unit.id as string) : req.scope!.units;
      const units = requestedUnits.length ? requestedUnits.filter((unit) => permitted.includes(unit)) : permitted;
      const status = BATCH_LIST_FILTERS.find((item) => item.id === field('status'))?.id ?? 'ALL';
      const positive = (name: string, fallback: number, maximum: number) => {
        const value = Number(field(name));
        return Number.isSafeInteger(value) && value > 0 ? Math.min(value, maximum) : fallback;
      };
      res.json(await batchListPage(db, {
        units,
        year: field('year') || String(getTodayJalaliParts().jy),
        line: field('line'),
        product: field('product'),
        status,
        search: field('search').slice(0, 100),
        sort: field('sort'),
        page: positive('page', 1, 100000),
        pageSize: positive('pageSize', 25, 100),
      }));
    })
  );

  router.get(
    '/mbrs/:id',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      res.json({ mbr: await getMbr(db, req.params.id) });
    })
  );

  router.get(
    '/batches/:id',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      res.json({ batch: await getBatch(db, req.params.id) });
    })
  );

  router.get(
    '/signatures',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      const rows = await listSignatures(db, str(req.query.entityType), str(req.query.entityId));
      res.json({
        signatures: rows.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          meaning: r.meaning,
          signedAt: r.signed_at.toISOString(),
          contentHash: r.content_hash,
        })),
      });
    })
  );

  // --- Change requests (form F.07.00) -----------------------------------------------
  router.post(
    '/change-requests',
    requirePermission('changeRequest.manage'),
    route(async (req, res) => {
      res.status(201).json({ changeRequest: await changeRequests.register(req.actor!, req.body?.fields) });
    })
  );

  router.put(
    '/change-requests/:id',
    requirePermission('changeRequest.manage'),
    route(async (req, res) => {
      const changeRequest = await changeRequests.update(req.actor!, req.params.id, int(req.body?.rowVersion), req.body?.fields);
      res.json({ changeRequest });
    })
  );

  router.post(
    '/change-requests/:id/close',
    requirePermission('changeRequest.manage'),
    route(async (req, res) => {
      const outcome = req.body?.outcome;
      if (outcome !== 'COMPLETED' && outcome !== 'CANCELLED') throw badRequest('نتیجه بستن درخواست مشخص نیست.');
      res.json({ changeRequest: await changeRequests.close(req.actor!, req.params.id, outcome, str(req.body?.note)) });
    })
  );

  // --- Master Batch Records ---------------------------------------------------
  router.post(
    '/products',
    requirePermission('mbr.edit'),
    route(async (req, res) => {
      const b = req.body ?? {};
      if (!str(b.nameFa).trim() || !str(b.code).trim()) throw badRequest('کد و نام محصول الزامی است.');
      if (!str(b.changeRequestId)) throw badRequest('درخواست ایجاد بچ‌رکورد (فرم F.07.00) را انتخاب کنید.');
      const opened = await catalog.createProduct(req.actor!, {
        templateMbrId: str(b.templateMbrId),
        code: str(b.code).trim(),
        nameFa: normalizeProductName(str(b.nameFa), str(b.nameEn)),
        nameEn: str(b.nameEn).trim(),
        unitId: b.unitId,
        changeRequestId: str(b.changeRequestId),
        reprocessOfProductId: str(b.reprocessOfProductId) || undefined,
        blendOfProductId: str(b.blendOfProductId) || undefined,
      });
      res.status(201).json(opened);
    })
  );

  /** A Word file already imported (by its SHA-256): the drafts made from it, newest first, from the audit trail */
  router.get(
    '/products/import/source/:sha256',
    requirePermission('mbr.import'),
    route(async (req, res) => {
      const sha = String(req.params.sha256 ?? '');
      if (!/^[0-9a-f]{64}$/.test(sha)) throw badRequest('اثر انگشت فایل نامعتبر است.');
      const scope = req.scope!;
      const units = scope.all ? PRODUCTION_UNITS.map((unit) => unit.id as string) : scope.units;
      const { rows } = await db.query<{ at: Date; full_name: string; code: string; version: number; file_name: string }>(
        `SELECT a.at, a.full_name, a.details->>'code' AS code, (a.details->>'version')::int AS version, a.details->>'fileName' AS file_name
           FROM audit_log a JOIN mbrs m ON m.id = a.entity_id
          WHERE a.action = 'MBR_IMPORTED' AND a.entity_type = 'MBR' AND a.details->>'sha256' = $1
            AND m.content->>'unitId' = ANY($2)
          ORDER BY a.id DESC LIMIT 5`,
        [sha, units]
      );
      res.json({ imports: rows.map((r) => ({ atIso: r.at.toISOString(), by: r.full_name, code: r.code, version: r.version, fileName: r.file_name })) });
    })
  );

  router.post(
    '/products/import',
    requirePermission('mbr.import'),
    route(async (req, res) => {
      const b = req.body ?? {};
      const target = b.target ?? {};
      const product = b.product ?? {};
      const source = b.source ?? {};
      if (target.kind !== 'NEW' && target.kind !== 'VERSION') throw badRequest('مقصد ورود (محصول جدید یا نسخه جدید) مشخص نیست.');
      if (target.kind === 'VERSION' && !str(target.productId)) throw badRequest('محصول مقصد مشخص نیست.');
      if (target.kind === 'NEW' && !PRODUCTION_UNITS.some((u) => u.id === target.unitId)) throw badRequest('خط تولید مشخص نیست.');
      if (!str(product.nameFa).trim()) throw badRequest('نام فارسی محصول الزامی است.');
      if (target.kind === 'NEW' && !str(product.code).trim()) throw badRequest('کد محصول الزامی است.');
      if (!['API', 'INTERMEDIATE', 'PELLET', 'FINISHED_PRODUCT'].includes(product.productType)) {
        throw badRequest('نوع محصول نامعتبر است.');
      }
      if (!str(source.fileName) || !/^[0-9a-f]{64}$/.test(str(source.sha256))) throw badRequest('مشخصات فایل منبع نامعتبر است.');
      if (!str(b.changeRequestId) && b.initialLoad !== true) {
        throw badRequest('درخواست ایجاد / تغییر بچ‌رکورد (فرم F.07.00) را انتخاب کنید.');
      }
      const size = Number(product.defaultBatchSizeNumeric);
      const opened = await catalog.importProduct(req.actor!, {
        target:
          target.kind === 'NEW'
            ? {
                kind: 'NEW',
                unitId: target.unitId,
                reprocessOfProductId: str(target.reprocessOfProductId) || undefined,
                blendOfProductId: str(target.blendOfProductId) || undefined,
              }
            : { kind: 'VERSION', productId: str(target.productId) },
        product: {
          code: str(product.code).trim().slice(0, 40),
          nameFa: normalizeProductName(str(product.nameFa), str(product.nameEn)).slice(0, 200),
          nameEn: str(product.nameEn).trim().slice(0, 200),
          productType: product.productType,
          defaultBatchSizeNumeric: Number.isFinite(size) && size > 0 ? size : 0,
          batchSizeUnit: str(product.batchSizeUnit).trim().slice(0, 20) || 'kg',
          ...(product.pelletRole === 'PRODUCTION' || product.pelletRole === 'PACKAGING' ? { pelletRole: product.pelletRole } : {}),
        },
        bomItems: b.bomItems,
        manufacturingSteps: b.manufacturingSteps,
        packagingMaterials: b.packagingMaterials,
        forms: b.forms,
        yieldReference: b.yieldReference,
        reconciliationRows: b.reconciliationRows,
        finalPackContainers: b.finalPackContainers,
        ipqcTests: b.ipqcTests,
        extraForms: b.extraForms,
        fixedPages: b.fixedPages,
        stepColumnWidths: b.stepColumnWidths,
        source: {
          fileName: str(source.fileName),
          sha256: str(source.sha256),
          issueCount: int(source.issueCount) || 0,
          editCount: Number.isInteger(source.editCount) && source.editCount > 0 ? source.editCount : 0,
        },
        changeRequestId: str(b.changeRequestId) || undefined,
        initialLoad: b.initialLoad === true,
      });
      res.status(201).json(opened);
    })
  );

  router.post(
    '/products/:productId/versions',
    requirePermission('mbr.edit'),
    route(async (req, res) => {
      const requestId = str(req.body?.changeRequestId);
      if (!requestId) throw badRequest('درخواست تغییر بچ‌رکورد (فرم F.07.00) را انتخاب کنید.');
      res.status(201).json(await catalog.createDraftVersion(req.actor!, req.params.productId, requestId));
    })
  );

  router.put(
    '/mbrs/:id',
    requirePermission('mbr.edit'),
    route(async (req, res) => {
      const changes = req.body?.changes;
      if (!changes || typeof changes !== 'object') throw badRequest('تغییرات ارسال نشده است.');
      const mbr = await catalog.updateDraft(req.actor!, req.params.id, int(req.body?.rowVersion), changes);
      res.json({ mbr });
    })
  );

  router.post(
    '/mbrs/:id/submit',
    requirePermission('mbr.edit'),
    route(async (req, res) => {
      res.json({ mbr: await catalog.submit(req.actor!, req.params.id, req.body?.password, reviewedVersion(req.body?.rowVersion)) });
    })
  );

  router.delete(
    '/mbrs/:id',
    requirePermission('mbr.edit'),
    route(async (req, res) => {
      res.json(await catalog.discardDraft(req.actor!, req.params.id, str(req.body?.reason)));
    })
  );

  router.post(
    '/mbrs/:id/return',
    requirePermission('mbr.approve'),
    route(async (req, res) => {
      res.json({ mbr: await catalog.returnToDraft(req.actor!, req.params.id, str(req.body?.note)) });
    })
  );

  router.post(
    '/mbrs/:id/approve',
    requirePermission('mbr.approve'),
    route(async (req, res) => {
      res.json(await catalog.approve(req.actor!, req.params.id, req.body?.password, reviewedVersion(req.body?.rowVersion)));
    })
  );

  router.post(
    '/mbrs/:id/batches',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const header = readIssueHeader(req.body?.header);
      res.status(201).json({ batch: await catalog.issueBatch(req.actor!, req.params.id, header) });
    })
  );

  router.post(
    '/mbrs/:id/batches/range',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const { requestId, firstBatchNo, lastBatchNo, previousBatches } = req.body ?? {};
      if (requestId !== undefined && (typeof requestId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId))) {
        throw badRequest('شناسهٔ درخواست صدور معتبر نیست.');
      }
      if (typeof firstBatchNo !== 'string' || typeof lastBatchNo !== 'string') throw badRequest('ابتدا و انتهای بازه را وارد کنید.');
      if (!Array.isArray(previousBatches) || previousBatches.length > MAX_BATCH_RANGE || previousBatches.some((value) => typeof value !== 'string')) {
        throw badRequest('فهرست بچ‌های قبلی معتبر نیست.');
      }
      const header = readIssueHeader(req.body?.header, false);
      res.status(201).json({ batches: await catalog.issueBatchRange(req.actor!, req.params.id, header, { requestId, firstBatchNo, lastBatchNo, previousBatches }) });
    })
  );

  // Pellet production: issues the lots of a lot group (header.batchNo is the group number)
  router.post(
    '/mbrs/:id/lots',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const header = readIssueHeader(req.body?.header);
      res.status(201).json({ batches: await catalog.issueLots(req.actor!, req.params.id, header, Number(req.body?.lotCount)) });
    })
  );

  // --- Batches ------------------------------------------------------------------
  router.patch(
    '/batches/:id/header',
    requirePermission('batch.edit'),
    route(async (req, res) => {
      const batch = await catalog.updateBatchHeader(
        req.actor!,
        req.params.id,
        int(req.body?.rowVersion),
        req.body?.patch ?? {},
        str(req.body?.reason)
      );
      res.json({ batch });
    })
  );

  router.patch(
    '/batches/:id/tracking',
    requirePermission('batch.track'),
    route(async (req, res) => {
      res.json({ batch: await catalog.updateBatchTracking(req.actor!, req.params.id, req.body?.patch ?? {}, int(req.body?.rowVersion)) });
    })
  );

  router.post(
    '/batches/:id/reprocess',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const b = req.body ?? {};
      if (!str(b.methodMbrId)) throw badRequest('روش ری‌پروسس را انتخاب کنید.');
      const header = readIssueHeader(b.header, false);
      res.status(201).json(
        await catalog.createReprocess(req.actor!, req.params.id, { methodMbrId: str(b.methodMbrId), reason: str(b.reason), header })
      );
    })
  );

  // Administrator: moves a product (versions, batches, its reprocess / blending methods) to another line
  router.post(
    '/products/:productId/move',
    requirePermission('users.manage'),
    route(async (req, res) => {
      const b = req.body ?? {};
      res.json(
        await catalog.moveProductToLine(req.actor!, req.params.productId, {
          unitId: str(b.unitId) as ProductionUnitId,
          reason: str(b.reason),
          password: b.password,
        })
      );
    })
  );

  // Legacy direct rename is refused; a controlled name change uses a new MBR version.
  router.post(
    '/products/:productId/rename',
    requirePermission('users.manage'),
    route(async (req, res) => {
      const b = req.body ?? {};
      res.json(
        await catalog.renameProduct(req.actor!, req.params.productId, {
          nameFa: str(b.nameFa).slice(0, 200),
          reason: str(b.reason),
          password: b.password,
        })
      );
    })
  );

  // Reprocess started from the method: the parent is picked or typed (a batch issued before the software)
  router.post(
    '/reprocess',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const b = req.body ?? {};
      if (!str(b.methodMbrId)) throw badRequest('روش ری‌پروسس را انتخاب کنید.');
      if (!str(b.parentBatchNo).trim()) throw badRequest('شماره بچ مادر را وارد کنید.');
      const header = readIssueHeader(b.header, false);
      res.status(201).json(
        await catalog.createReprocessByNo(req.actor!, {
          methodMbrId: str(b.methodMbrId),
          parentBatchNo: str(b.parentBatchNo).slice(0, 60),
          reason: str(b.reason),
          header,
        })
      );
    })
  );

  router.post(
    '/mbrs/:id/blend',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const b = req.body ?? {};
      const header = readIssueHeader(b.header);
      const sources = Array.isArray(b.sourceBatchNos) ? b.sourceBatchNos.filter((n: unknown) => typeof n === 'string') : [];
      res.status(201).json({
        batch: await catalog.createBlend(req.actor!, null, { methodMbrId: req.params.id, header, sourceBatchNos: sources }),
      });
    })
  );

  router.post(
    '/batches/:id/blend',
    requirePermission('batch.issue'),
    route(async (req, res) => {
      const b = req.body ?? {};
      if (!str(b.methodMbrId)) throw badRequest('روش مخلوطی را انتخاب کنید.');
      const header = readIssueHeader(b.header);
      const sources = Array.isArray(b.sourceBatchNos) ? b.sourceBatchNos.filter((n: unknown) => typeof n === 'string') : [];
      res.status(201).json({
        batch: await catalog.createBlend(req.actor!, req.params.id, { methodMbrId: str(b.methodMbrId), header, sourceBatchNos: sources }),
      });
    })
  );

  router.post(
    '/batches/:id/reprocess/approve',
    requirePermission('mbr.approve'),
    route(async (req, res) => {
      res.json({ batch: await catalog.approveReprocess(req.actor!, req.params.id, req.body?.password) });
    })
  );

  // Destruction of an archived record after its retention (e-signed)
  router.post(
    '/batches/:id/destruction',
    requirePermission('batch.track'),
    route(async (req, res) => {
      const b = req.body ?? {};
      res.json({
        batch: await catalog.recordDestruction(req.actor!, req.params.id, {
          dateFa: str(b.dateFa),
          reference: str(b.reference).slice(0, 80),
          note: str(b.note).slice(0, 1000),
          password: b.password,
        }),
      });
    })
  );

  // QA decision on a deviation or an out-of-range yield (e-signed)
  router.post(
    '/batches/:id/qa-review',
    requirePermission('deviation.review'),
    route(async (req, res) => {
      const b = req.body ?? {};
      res.json({
        batch: await catalog.reviewDeviation(req.actor!, req.params.id, {
          decision: str(b.decision) as QaReviewDecision,
          note: str(b.note),
          password: b.password,
        }),
      });
    })
  );

  router.post(
    '/batches/:id/reprocess/reject',
    requirePermission('mbr.approve'),
    route(async (req, res) => {
      res.json(await catalog.rejectReprocess(req.actor!, req.params.id, str(req.body?.reason)));
    })
  );

  // --- PDF: always rendered from the stored record, never from client-supplied content -----
  // Issued batches print only as controlled copies (routes/issuance.ts); here only MBR specimens.
  router.post(
    '/mbrs/:id/pdf',
    requirePermission('document.print'),
    route(async (req, res) => {
      const mbr = await getMbr(db, req.params.id);
      const label = `${mbr.code}_MBR-v${mbr.version}_SPECIMEN`;
      const pages = await sendPdf(res, (signal) => renderPdf(buildMbrPreviewDocument(mbr), { signal }), label);
      if (pages !== null) {
        await catalog.recordPrint(req.actor!, { type: 'MBR', id: mbr.id, label }, pages);
      }
    })
  );

  return router;
}
