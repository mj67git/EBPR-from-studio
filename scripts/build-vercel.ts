/**
 * Builds the app for Vercel using the Build Output API (https://vercel.com/docs/build-output-api):
 *
 *   .vercel/output/static/          the Vite build (UI)
 *   .vercel/output/functions/api.func/
 *       index.mjs                   server bundled with esbuild (handles every /api/* request)
 *       node_modules/...            externals traced with @vercel/nft (playwright-core, Chromium)
 *       migrations/, dist/          SQL migrations, and the app files used to render PDFs
 *
 * Run by Vercel as the build command (vercel.json); also runnable locally: npm run build:vercel
 */
import { nodeFileTrace } from '@vercel/nft';
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

const root = process.cwd();
const out = path.join(root, '.vercel/output');
const funcDir = path.join(out, 'functions/api.func');

/** Not bundleable: ship as files (dynamic requires, binary Chromium archive) */
const EXTERNALS = ['playwright-core', '@sparticuz/chromium'];

async function main() {
  rmSync(out, { recursive: true, force: true });

  console.log('[vercel] building UI (vite)');
  execSync('npx vite build', { stdio: 'inherit' });
  cpSync(path.join(root, 'dist'), path.join(out, 'static'), { recursive: true });

  console.log('[vercel] bundling API function (esbuild)');
  mkdirSync(funcDir, { recursive: true });
  const entry = path.join(funcDir, 'index.mjs');
  await build({
    entryPoints: [path.join(root, 'server/vercel/handler.ts')],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: [...EXTERNALS, 'pg-native'],
    // CommonJS dependencies bundled into ESM still call require()
    banner: {
      js: "import { createRequire as __bprCreateRequire } from 'node:module'; const require = __bprCreateRequire(import.meta.url);",
    },
    logLevel: 'warning',
  });

  console.log('[vercel] tracing external dependencies (nft)');
  const { fileList } = await nodeFileTrace(
    EXTERNALS.map((name) => require.resolve(name, { paths: [root] })),
    { base: root }
  );
  for (const file of fileList) {
    if (!file.startsWith('node_modules/')) continue;
    cpSync(path.join(root, file), path.join(funcDir, file), { recursive: true, dereference: true });
  }
  // Ship the externals whole: Chromium reads its compressed binaries from bin/ at runtime and
  // playwright-core loads parts of itself lazily, which tracing can miss
  for (const name of EXTERNALS) {
    cpSync(path.join(root, 'node_modules', name), path.join(funcDir, 'node_modules', name), {
      recursive: true,
      dereference: true,
    });
  }

  cpSync(path.join(root, 'server/db/migrations'), path.join(funcDir, 'migrations'), { recursive: true });
  cpSync(path.join(root, 'dist'), path.join(funcDir, 'dist'), { recursive: true });
  writeFileSync(path.join(funcDir, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(
    path.join(funcDir, '.vc-config.json'),
    JSON.stringify(
      {
        runtime: 'nodejs22.x',
        handler: 'index.mjs',
        launcherType: 'Nodejs',
        // Express parses the body itself
        shouldAddHelpers: false,
        maxDuration: 60,
        memory: 2048,
      },
      null,
      2
    )
  );

  writeFileSync(
    path.join(out, 'config.json'),
    JSON.stringify(
      {
        version: 3,
        routes: [
          { src: '^/api/(.*)$', dest: '/api?__bpr_path=$1' },
          // Offline copies saved before the logo moved to /brand/ point at its old address
          { src: '^/assets/aistudio/IMG_2921_eae2a4de\\.png$', status: 301, headers: { Location: '/brand/temad-logo.png' } },
          { handle: 'filesystem' },
          { src: '^/(.*)$', dest: '/index.html' },
        ],
      },
      null,
      2
    )
  );
  console.log('[vercel] build output ready in .vercel/output');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
