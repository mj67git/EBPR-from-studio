import compression from 'compression';
import express from 'express';
import { reportRoutes } from './routes/reports';
import { getFormCodes } from './services/settings';
import { divisionGuard } from './auth/divisions';
import { authenticate, requireCsrfHeader, requirePasswordChanged, requirePermission } from './auth/middleware';
import { ServerConfig } from './config';
import { Db } from './db/pool';
import { errorHandler, HttpError } from './errors';
import { auditRoutes } from './routes/audit';
import { authRoutes } from './routes/auth';
import { catalogRoutes, PdfRenderer } from './routes/catalog';
import { issuanceRoutes } from './routes/issuance';
import { userRoutes } from './routes/users';
import { createCatalogService } from './services/catalog';
import { createChangeRequestService } from './services/changeRequests';
import { complaintRoutes } from './routes/complaints';
import { createComplaintService } from './services/complaints';
import { settingsRoutes } from './routes/settings';
import { savedViewsRoutes } from './routes/savedViews';
import { createIssuanceService } from './services/issuance';

/** Builds the API application; `server/index.ts` adds static hosting and starts listening. */
export function createApp(deps: { db: Db; config: ServerConfig; renderPdf: PdfRenderer }): express.Express {
  const { db, config } = deps;
  // A document without its own form codes (an MBR specimen, a batch issued before codes were kept) prints the current list
  const renderPdf: PdfRenderer = async (document, options) =>
    deps.renderPdf(document.formCodes ? document : { ...document, formCodes: await getFormCodes(db) }, options);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // Log early disconnects and slow requests (>= 500ms) using only a route family, never record IDs,
  // query strings, cookies or response bodies.
  const SLOW_REQUEST_MS = 500;
  app.use((req, res, next) => {
    const started = Date.now();
    const family = req.path.split('/').slice(0, 3).join('/');
    res.once('close', () => {
      const elapsedMs = Date.now() - started;
      if (!res.writableFinished) {
        console.warn('[http] response closed early', JSON.stringify({
          method: req.method, family, status: res.statusCode, elapsedMs,
        }));
        return;
      }
      if (elapsedMs >= SLOW_REQUEST_MS) {
        console.warn('[http] slow request', JSON.stringify({
          method: req.method, family, status: res.statusCode, elapsedMs,
        }));
      }
    });
    next();
  });

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      ...(!config.iframeCookies ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}),
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  // The catalog and the reports are large JSON (several MB after a few years); gzip cuts them about tenfold
  app.use('/api', compression());
  app.use('/api', express.json({ limit: '10mb' }));
  app.use('/api', requireCsrfHeader);
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/auth', authRoutes(db, config));

  // Everything below requires a signed-in user with a permanent password
  const protectedApi = express.Router();
  protectedApi.use(authenticate(db, config), requirePasswordChanged, divisionGuard(db));
  protectedApi.use('/users', requirePermission('users.manage'), userRoutes(db));
  protectedApi.use('/audit', requirePermission('audit.view'), auditRoutes(db));
  protectedApi.use('/settings', settingsRoutes(db));
  protectedApi.use('/saved-views/ledger', savedViewsRoutes(db, 'ledger'));
  protectedApi.use('/saved-views/monitor', savedViewsRoutes(db, 'monitor'));
  protectedApi.use('/', catalogRoutes(db, createCatalogService(db), createChangeRequestService(db), renderPdf));
  protectedApi.use('/', issuanceRoutes(db, createIssuanceService(db, renderPdf)));
  protectedApi.use('/', reportRoutes(db));
  protectedApi.use('/', complaintRoutes(createComplaintService(db)));
  app.use('/api', protectedApi);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'مسیر یافت نشد.', 'NOT_FOUND')));
  app.use(errorHandler);
  return app;
}
