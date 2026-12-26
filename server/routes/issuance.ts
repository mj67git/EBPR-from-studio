import express, { Router } from 'express';
import { visibleRecords } from '../auth/divisions';
import { requirePermission, route } from '../auth/middleware';
import { getBatch } from '../repositories/catalog';
import { Db } from '../db/pool';
import { badRequest } from '../errors';
import { IssuanceService, normalizeCodes } from '../services/issuance';

/** Controlled copies, reprints, page reconciliation and scanned documents of a batch */
export function issuanceRoutes(db: Db, issuance: IssuanceService): Router {
  const router = Router();

  const sendCopy = (res: express.Response, pdf: Buffer, serial: string, totalPages: number | null) => {
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdf.length),
        'Content-Disposition': `attachment; filename="TEMAD_BPR_${serial.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`,
        'X-BPR-Total-Pages': String(totalPages ?? ''),
        'Cache-Control': 'no-store',
      })
      .send(pdf);
  };

  router.get(
    '/batches/:id/issuances',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      res.json(await issuance.overview(req.params.id, req.actor!.userId));
    })
  );

  // Prints and reprints of every batch, for the report charts
  router.get(
    '/reports/issuances',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      const visible = await visibleRecords(db, req.scope!);
      const all = await issuance.allIssuances();
      res.json({ issuances: visible ? all.filter((i) => visible.batches.has(i.batchId)) : all });
    })
  );

  router.get(
    '/issuances/active',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      const visible = await visibleRecords(db, req.scope!);
      const active = await issuance.activeIssuances(req.actor!.userId ?? '');
      res.json({ issuances: visible ? active.filter((i) => visible.batches.has(i.batchId)) : active });
    })
  );

  router.post(
    '/batches/:id/issuances/original',
    requirePermission('document.print'),
    route(async (req, res) => {
      const { pdf, issuance: copy } = await issuance.printOriginal(req.actor!, req.params.id);
      sendCopy(res, pdf, copy.serial, copy.totalPages);
    })
  );

  router.post(
    '/batches/:id/issuances/reprint-requests',
    requirePermission('document.print'),
    route(async (req, res) => {
      const pages = req.body?.pages;
      if (pages !== null && pages !== undefined && !Array.isArray(pages)) throw badRequest('فهرست صفحات نامعتبر است.');
      const copy = await issuance.requestReprint(req.actor!, req.params.id, String(req.body?.reason ?? ''), pages ?? null);
      res.status(201).json({ issuance: copy });
    })
  );

  router.post(
    '/issuances/:id/approve',
    requirePermission('issuance.approve'),
    route(async (req, res) => {
      res.json({ issuance: await issuance.approveReprint(req.actor!, req.params.id, req.body?.password) });
    })
  );

  router.post(
    '/issuances/:id/reject',
    requirePermission('issuance.approve'),
    route(async (req, res) => {
      res.json({ issuance: await issuance.rejectReprint(req.actor!, req.params.id, String(req.body?.reason ?? '')) });
    })
  );

  router.post(
    '/issuances/:id/print',
    requirePermission('document.print'),
    route(async (req, res) => {
      const { pdf, issuance: copy } = await issuance.printReprint(req.actor!, req.params.id);
      sendCopy(res, pdf, copy.serial, copy.totalPages);
    })
  );

  router.post(
    '/issuances/:id/mark-failed',
    requirePermission('issuance.approve'),
    route(async (req, res) => {
      res.json({ issuance: await issuance.markPrintFailed(req.actor!, req.params.id, String(req.body?.reason ?? '')) });
    })
  );

  router.post(
    '/batches/:id/reconciliation/check',
    requirePermission('batch.track'),
    route(async (req, res) => {
      res.json({ report: await issuance.checkPages(req.params.id, normalizeCodes(req.body?.codes)) });
    })
  );

  // Hand-over of the paper record, checked by eye: date, deviation and final yield
  router.post(
    '/batches/:id/return',
    requirePermission('batch.track'),
    route(async (req, res) => {
      const b = req.body ?? {};
      const deviation =
        b.deviation && typeof b.deviation === 'object'
          ? { formNo: String(b.deviation.formNo ?? '').slice(0, 60), reason: String(b.deviation.reason ?? '').slice(0, 1000) }
          : null;
      const result = await issuance.recordReturn(req.actor!, req.params.id, {
        returnDateFa: String(b.returnDateFa ?? ''),
        visuallyChecked: b.visuallyChecked === true,
        deviation,
        yieldPercent: typeof b.yieldPercent === 'number' ? b.yieldPercent : Number.NaN,
        yieldStatus: b.yieldStatus,
        ...(typeof b.expiryDateFa === 'string' && b.expiryDateFa.trim() ? { expiryDateFa: b.expiryDateFa.slice(0, 20) } : {}),
        password: b.password,
      });
      res.json(result);
    })
  );

  router.post(
    '/batches/:id/reconciliation',
    requirePermission('batch.track'),
    route(async (req, res) => {
      const result = await issuance.reconcile(req.actor!, req.params.id, {
        codes: normalizeCodes(req.body?.codes),
        note: String(req.body?.note ?? ''),
        documentId: typeof req.body?.documentId === 'string' ? req.body.documentId : null,
        password: req.body?.password,
      });
      res.status(201).json(result);
    })
  );

  // Raw PDF upload (the scanned completed record); file name in X-File-Name (URI-encoded)
  router.post(
    '/batches/:id/documents',
    requirePermission('batch.track'),
    express.raw({ type: 'application/pdf', limit: '25mb' }),
    route(async (req, res) => {
      if (!Buffer.isBuffer(req.body)) throw badRequest('فایل PDF ارسال نشده است.');
      const fileName = decodeURIComponent(req.get('X-File-Name') ?? 'scan.pdf').slice(0, 200);
      const meta = await issuance.uploadDocument(req.actor!, req.params.id, {
        fileName,
        contentType: 'application/pdf',
        content: req.body,
        kind: 'COMPLETED_RECORD_SCAN',
      });
      res.status(201).json({ document: meta });
    })
  );

  router.get(
    '/batches/:id/documents/:documentId',
    requirePermission('catalog.view'),
    route(async (req, res) => {
      await getBatch(db, req.params.id);
      const doc = await issuance.getDocument(req.params.id, req.params.documentId);
      res
        .status(200)
        .set({
          'Content-Type': doc.contentType,
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
        })
        .send(doc.content);
    })
  );

  return router;
}
