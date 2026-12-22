import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type express from 'express';
import { createApp } from './app';
import { ensureInitialAdmin, seedDemoCatalog } from './bootstrap';
import { loadConfig, ServerConfig } from './config';
import { migrate } from './db/migrate';
import { createPool, Db } from './db/pool';
import { AppSource, renderBprPdf } from './pdf';

export const DIST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

export interface ServerRuntime {
  app: express.Express;
  db: Db;
  config: ServerConfig;
}

/**
 * Migrations run over the direct connection (DATABASE_URL_UNPOOLED), closed again before serving.
 * If that URL is unusable (mistyped password, wrong host) they fall back to the application
 * connection: our migrations are single transactions, which a transaction-mode pooler supports,
 * and a misconfigured optional variable should not take the whole service down.
 */
async function runMigrations(db: Db, config: ServerConfig): Promise<string[]> {
  if (config.migrationDatabaseUrl === config.databaseUrl) return migrate(db);
  const direct = createPool(config.migrationDatabaseUrl, 1);
  try {
    return await migrate(direct);
  } catch (err) {
    console.warn(
      `[db] direct connection (DATABASE_URL_UNPOOLED) failed: ${(err as Error).message}. ` +
        'Running migrations over DATABASE_URL instead; check DATABASE_URL_UNPOOLED.'
    );
    return migrate(db);
  } finally {
    await direct.end().catch(() => undefined);
  }
}

function isUnreachableDbError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'errors' in err && Array.isArray((err as { errors: unknown[] }).errors)) {
    if ((err as { errors: unknown[] }).errors.some(isUnreachableDbError)) return true;
  }
  const code = (err as { code?: string; cause?: { code?: string } } | null)?.code
    ?? (err as { cause?: { code?: string } } | null)?.cause?.code;
  if (code && ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|timeout expired|connection timeout/i.test(msg);
}

/**
 * Prepares the database (migrations, first admin, optional demo catalog) and builds the API
 * app. Shared by the standalone server (server/index.ts) and the Vercel function (api/index.ts).
 */
export async function createRuntime(): Promise<ServerRuntime> {
  let config = loadConfig();
  if (config.isEmbeddedDb) {
    console.log(`[db] DATABASE_URL not set — using embedded PostgreSQL (${config.databaseUrl})`);
  }
  let db = createPool(config.databaseUrl, config.dbPoolMax);

  let applied: string[];
  try {
    applied = await runMigrations(db, config);
  } catch (err) {
    if (!config.isEmbeddedDb && !process.env.VERCEL && isUnreachableDbError(err)) {
      console.warn(
        `[db] Configured PostgreSQL is unreachable (${(err as Error).message}) — falling back to embedded PostgreSQL (pglite://memory)`
      );
      await db.end().catch(() => undefined);
      config = {
        ...config,
        databaseUrl: 'pglite://memory',
        migrationDatabaseUrl: 'pglite://memory',
        isEmbeddedDb: true,
        seedDemoData: true,
      };
      db = createPool(config.databaseUrl, config.dbPoolMax);
      applied = await runMigrations(db, config);
    } else {
      await db.end().catch(() => undefined);
      throw err;
    }
  }

  if (applied.length) console.log(`[db] applied migrations: ${applied.join(', ')}`);
  await ensureInitialAdmin(db, config.initialAdminPassword, { embeddedDemo: config.isEmbeddedDb });
  if (config.seedDemoData && (await seedDemoCatalog(db))) {
    console.log('[db] demo catalog loaded (SEED_DEMO_DATA)');
  }

  // Development renders from the Vite dev server; production from the built files on disk
  const source: AppSource = config.isProduction
    ? { distDir: process.env.BPR_DIST_DIR || DIST_DIR }
    : { baseUrl: config.appBaseUrl };
  const app = createApp({ db, config, renderPdf: (document, options) => renderBprPdf(source, document, options) });
  return { app, db, config };
}
