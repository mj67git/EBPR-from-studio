import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Browser, chromium, LaunchOptions } from 'playwright-core';
import type { ControlledCopyInfo } from '../src/domain/issuance';
import type { BprProduct } from '../src/types/bpr';

export interface RenderOptions {
  /** Prints serial, QR codes and copy marking on every page */
  controlledCopy?: ControlledCopyInfo;
  /** Only these pages (partial reprint); page numbering stays that of the full document */
  pages?: number[];
}

/**
 * Where the renderer loads the app from: a running web server (Vite in development), or the
 * built `dist/` directory, served to Chromium in-process so no HTTP round-trip to ourselves
 * is needed (required on serverless hosts such as Vercel).
 */
export type AppSource = { baseUrl: string } | { distDir: string };

/** Origin used for in-process rendering from `dist/`; never resolved over the network */
const DIST_ORIGIN = 'http://bpr-render.internal';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

/** On serverless Linux hosts the bundled Chromium comes from @sparticuz/chromium */
const isServerless = () => !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

const PLAYWRIGHT_CANDIDATES: ReadonlyArray<{ prefix: string; relPaths: readonly string[] }> = [
  {
    prefix: 'chromium_headless_shell-',
    relPaths: [
      'chrome-headless-shell-linux64/chrome-headless-shell',
      'chrome-headless-shell-linux-arm64/chrome-headless-shell',
      'chrome-linux/headless_shell',
      'chrome-headless-shell-mac-arm64/chrome-headless-shell',
      'chrome-headless-shell-mac-x64/chrome-headless-shell',
    ],
  },
  {
    prefix: 'chromium-',
    relPaths: [
      'chrome-linux64/chrome',
      'chrome-linux/chrome',
    ],
  },
];

const SYSTEM_CHROMIUM_PATHS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
];

/**
 * Finds an installed Playwright or system Chromium binary when Playwright's pinned revision
 * does not match the browser revision pre-installed in PLAYWRIGHT_BROWSERS_PATH.
 */
function findInstalledChromium(): string | undefined {
  const dirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    '/ms-playwright',
  ].filter((d): d is string => !!d && d !== '0');

  for (const dir of new Set(dirs)) {
    for (const direct of [
      'chrome-headless-shell-linux64/chrome-headless-shell',
      'chrome-headless-shell-linux-arm64/chrome-headless-shell',
    ]) {
      const candidate = path.join(dir, direct);
      if (existsSync(candidate)) return candidate;
    }

    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }

    for (const { prefix, relPaths } of PLAYWRIGHT_CANDIDATES) {
      const matching = entries
        .filter((name) => name.startsWith(prefix))
        .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
      for (const name of matching) {
        for (const rel of relPaths) {
          const candidate = path.join(dir, name, rel);
          if (existsSync(candidate)) return candidate;
        }
      }
    }
  }

  return SYSTEM_CHROMIUM_PATHS.find((p) => existsSync(p));
}

function hasDefaultPlaywrightChromium(): boolean {
  try {
    const expected = chromium.executablePath();
    if (existsSync(expected)) return true;
    const match = expected.match(/chromium-(\d+)/);
    if (match) {
      const parent = path.dirname(path.dirname(path.dirname(expected)));
      const shellDir = path.join(parent, `chromium_headless_shell-${match[1]}`);
      if (existsSync(shellDir)) return true;
    }
  } catch {
    // Fall through to discovery
  }
  return false;
}

async function launchOptions(): Promise<LaunchOptions> {
  if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    return { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH };
  }
  if (isServerless()) {
    const { default: serverlessChromium } = await import('@sparticuz/chromium');
    return { executablePath: await serverlessChromium.executablePath(), args: serverlessChromium.args };
  }
  // Chromium installed with `npx playwright install chromium`
  if (hasDefaultPlaywrightChromium()) {
    return {};
  }
  const fallback = findInstalledChromium();
  return fallback ? { executablePath: fallback } : {};
}

export class DocumentDoesNotFitError extends Error {
  constructor(public readonly pageNumbers: number[]) {
    super(`Content overflows A4 page(s): ${pageNumbers.join(', ')}`);
  }
}

const RENDER_TIMEOUT_MS = 45_000;
/** Concurrent Chromium pages; each BPR render is CPU-bound */
const MAX_CONCURRENT_RENDERS = 2;

let browserPromise: Promise<Browser> | null = null;

function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = launchOptions()
      .then((options) => chromium.launch(options))
      .then((browser) => {
        browser.on('disconnected', () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

let activeRenders = 0;
const waiting: Array<() => void> = [];

async function withRenderSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  activeRenders += 1;
  try {
    return await task();
  } finally {
    activeRenders -= 1;
    waiting.shift()?.();
  }
}

type RenderStatus =
  | { state: 'READY'; totalPages: number }
  | { state: 'ERROR'; message: string; pageNumbers?: number[] };

/**
 * Renders a BPR document to a vector A4 PDF by loading the app's chrome-less `?render=pdf`
 * view in headless Chromium. The page runs the same measured pagination as the browser UI
 * and refuses (DocumentDoesNotFitError) to produce a PDF if any content would be clipped.
 */
export async function renderBprPdf(
  source: AppSource,
  document: BprProduct,
  options: RenderOptions = {}
): Promise<{ pdf: Buffer; totalPages: number }> {
  return withRenderSlot(async () => {
    // Serverless Chromium runs single-process and cannot open a page again once a context
    // has closed, so there each render gets its own browser; elsewhere one browser is reused
    const ownBrowser = isServerless() ? await chromium.launch(await launchOptions()) : null;
    const browser = ownBrowser ?? (await getBrowser());
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.addInitScript((payload) => {
        (window as unknown as { __BPR_RENDER_PAYLOAD__: unknown }).__BPR_RENDER_PAYLOAD__ = payload;
      }, { document, controlledCopy: options.controlledCopy });
      // Pages are measured in screen media (the off-screen probe is display:none in print);
      // .a4-page has identical fixed A4 geometry in both media, and page.pdf() prints with print CSS.
      let origin: string;
      if ('distDir' in source) {
        origin = DIST_ORIGIN;
        const root = path.resolve(source.distDir);
        await page.route(`${DIST_ORIGIN}/**`, async (route) => {
          const { pathname } = new URL(route.request().url());
          const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : decodeURIComponent(pathname)}`);
          if (!file.startsWith(root + path.sep)) return route.fulfill({ status: 404 });
          try {
            await route.fulfill({
              status: 200,
              body: await readFile(file),
              contentType: CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
            });
          } catch {
            await route.fulfill({ status: 404 });
          }
        });
      } else {
        origin = source.baseUrl;
      }
      await page.goto(new URL('/?render=pdf', origin).toString(), {
        waitUntil: 'load',
        timeout: RENDER_TIMEOUT_MS,
      });
      await page.waitForFunction(
        () => (window as unknown as { __BPR_RENDER_STATUS__?: unknown }).__BPR_RENDER_STATUS__,
        undefined,
        { timeout: RENDER_TIMEOUT_MS }
      );
      const status = (await page.evaluate(
        () => (window as unknown as { __BPR_RENDER_STATUS__: unknown }).__BPR_RENDER_STATUS__
      )) as RenderStatus;

      if (status.state === 'ERROR') {
        if (status.pageNumbers?.length) throw new DocumentDoesNotFitError(status.pageNumbers);
        throw new Error(status.message);
      }

      if (options.pages?.some((p) => p < 1 || p > status.totalPages)) {
        throw new Error(`Requested pages outside 1..${status.totalPages}`);
      }
      const pdf = await page.pdf({
        pageRanges: options.pages?.join(','),
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: '0', right: '0', bottom: '0', left: '0' },
        tagged: true,
      });
      return { pdf, totalPages: status.totalPages };
    } finally {
      await context.close().catch(() => undefined);
      await ownBrowser?.close().catch(() => undefined);
    }
  });
}

export async function closeBrowser(): Promise<void> {
  const pending = browserPromise;
  browserPromise = null;
  if (pending) await (await pending).close();
}
