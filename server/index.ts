import compression from 'compression';
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { purgeExpiredSessions } from './auth/sessions';
import { loadConfig } from './config';
import { loadLocalEnv } from './env';
import { closeBrowser } from './pdf';
import { createRuntime, DIST_DIR } from './runtime';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const envFiles = loadLocalEnv();
  if (envFiles.length) console.log(`[server] environment from ${envFiles.join(', ')}`);

  const initialConfig = loadConfig();
  const app = express();
  app.disable('x-powered-by');

  // Offline copies saved before the logo moved to /brand/ point at its old address
  app.get('/assets/aistudio/IMG_2921_eae2a4de.png', (_req, res) => res.redirect(301, '/brand/temad-logo.png'));

  let apiApp: express.Express | null = null;
  let sessionSweep: NodeJS.Timeout | null = null;
  let dbClose: (() => Promise<void>) | null = null;

  // Start DB migrations/seeding in the background so `/` and Vite respond immediately
  const runtimePromise = createRuntime()
    .then(({ app: runtimeApp, db, config }) => {
      apiApp = runtimeApp;
      dbClose = () => db.end();
      sessionSweep = setInterval(() => {
        purgeExpiredSessions(db, config.session).catch((err) => console.error('[sessions] purge failed', err));
      }, 15 * 60_000);
      return runtimeApp;
    });

  // Route `/api/*` to the Express API app (waiting only if the initial DB bootstrap is still finishing)
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') && req.path !== '/api') return next();
    if (apiApp) return apiApp(req, res, next);
    runtimePromise.then((runtimeApp) => runtimeApp(req, res, next)).catch(next);
  });

  let viteServer: { close(): Promise<void> } | null = null;
  if (initialConfig.isProduction) {
    const assetsDir = path.join(DIST_DIR, 'assets');
    app.use(compression());
    app.use(express.static(DIST_DIR, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.startsWith(assetsDir + path.sep)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    const [{ createServer: createViteServer }, { default: react }, { default: tailwindcss }] = await Promise.all([
      import('vite'),
      import('@vitejs/plugin-react'),
      import('@tailwindcss/vite'),
    ]);
    const vite = await createViteServer({
      configFile: false,
      root: ROOT_DIR,
      cacheDir: path.join(os.tmpdir(), `temad-vite-cache-${process.getuid?.() ?? 0}`),
      plugins: [react(), tailwindcss()],
      resolve: {
        alias: {
          '@': ROOT_DIR,
        },
      },
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        allowedHosts: true,
        ws: process.env.DISABLE_HMR === 'true' ? false : undefined,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    viteServer = vite;
    // In middlewareMode without HMR, Vite 8's built-in /@vite/client still opens a WebSocket to port 24678
    // and throws an unhandled rejection. Serve a clean WebSocket-free shim providing the exact exports
    // needed by Vite's dev CSS loader and React modules.
    if (process.env.DISABLE_HMR === 'true') {
      const noHmrViteClient = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url + (url.includes('?') ? '&' : '?') + queryToInject;
}
export class ErrorOverlay extends (typeof HTMLElement === 'function' ? HTMLElement : class {}) {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript; charset=utf-8').send(noHmrViteClient);
      });
    }
    app.use(vite.middlewares);
  }

  const server = app.listen(initialConfig.port, '0.0.0.0', () => {
    console.log(`[server] listening on http://localhost:${initialConfig.port}`);
  });
  server.on('error', (err) => {
    console.error('[server] listen error:', err);
    process.exit(1);
  });
  // Node's short default idle timeout can close a reused connection between requests while a
  // client is starting another read. Keep it longer than the browser/Undici idle interval.
  server.keepAliveTimeout = 30_000;
  server.headersTimeout = Math.max(server.headersTimeout, server.keepAliveTimeout + 5_000);

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      if (sessionSweep) clearInterval(sessionSweep);
      server.close();
      Promise.allSettled([viteServer?.close(), closeBrowser(), dbClose?.()]).finally(() => process.exit(0));
    });
  }

  await runtimePromise;
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
