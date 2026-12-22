import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachDatabasePool } from '@vercel/functions';
import { createRuntime, ServerRuntime } from '../runtime';

/**
 * Vercel serverless function (bundled by scripts/build-vercel.ts). Every /api/* request is
 * routed here; the runtime (migrations, first admin, Express app) is created once per warm
 * instance.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
let runtime: Promise<ServerRuntime> | null = null;

function getRuntime(): Promise<ServerRuntime> {
  if (!runtime) {
    // Files copied next to the bundle by the build script
    process.env.BPR_MIGRATIONS_DIR ||= path.join(here, 'migrations');
    process.env.BPR_DIST_DIR ||= path.join(here, 'dist');
    runtime = createRuntime()
      .then((created) => {
        // Fluid compute: release idle pool clients before the instance is suspended
        attachDatabasePool(created.db);
        return created;
      })
      .catch((err) => {
        runtime = null;
        throw err;
      });
  }
  return runtime;
}

/** The route passes the original path as `__bpr_path`; restore it for Express routing */
function restoreOriginalUrl(req: IncomingMessage) {
  const url = new URL(req.url ?? '/', 'http://local');
  const original = url.searchParams.get('__bpr_path');
  if (original === null) return;
  url.searchParams.delete('__bpr_path');
  const query = url.searchParams.toString();
  req.url = `/api/${original}${query ? `?${query}` : ''}`;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  restoreOriginalUrl(req);
  try {
    const { app } = await getRuntime();
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('[vercel] startup failed:', err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({ error: 'سرویس به پایگاه داده دسترسی ندارد یا در حال راه‌اندازی است.', code: 'STARTUP' })
    );
  }
}
