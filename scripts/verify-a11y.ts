/**
 * Accessibility smoke check: runs axe-core (WCAG 2.2 A/AA plus best practice) on the login screen,
 * every main screen (a batch and an MBR page among them) and the new-record dialogs of the quality
 * registers, in headless Chromium,
 * against a running app. Serious and critical findings fail the run; the rest are listed.
 * It also checks the keyboard basics axe cannot: the first Tab stop is the skip link, and a dialog
 * keeps the focus inside while open and gives it back to its button when closed.
 *
 * Usage (app and API running; screens the account may not open are skipped and named, so run it
 * once with a quality account and once with an administrator):
 *   A11Y_USER=… A11Y_PASSWORD=… npm run test:a11y   [A11Y_URL=http://127.0.0.1:3000]
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.A11Y_URL ?? 'http://127.0.0.1:3000';
const USER = process.env.A11Y_USER;
const PASSWORD = process.env.A11Y_PASSWORD;
if (!USER || !PASSWORD) {
  console.error('A11Y_USER and A11Y_PASSWORD are required.');
  process.exit(2);
}

const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// A batch and an MBR of the demo catalogue (seedProducts) stand for the document pages
const SCREENS = ['#/', '#/inbox', '#/batches', '#/batch/COT5030106', '#/mbr/COT-01/v1', '#/batches/list', '#/complaints', '#/changes', '#/reports/monitor', '#/reports/changes', '#/audit', '#/users', '#/settings', '#/import'];
const DIALOGS: Array<[string, string]> = [
  ['#/complaints', 'ثبت شکایت جدید'],
  ['#/changes', 'ثبت درخواست جدید'],
];

let failures = 0;
const fail = (message: string) => {
  failures++;
  console.log(`  ✗ ${message}`);
};

async function audit(page: Page, label: string) {
  await page.evaluate(axeSource);
  const result = await page.evaluate(() =>
    // The SPECIMEN watermark of an MBR's A4 pages is decoration (aria-hidden) of the printed form,
    // pale on purpose: it is not text to read
    (window as unknown as { axe: { run: (c: object, o: object) => Promise<{ violations: Array<{ id: string; impact: string; help: string; nodes: Array<{ target: string[] }> }> }> } }).axe.run({ exclude: [['.bpr-specimen-watermark']] }, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    })
  );
  const blocking = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  console.log(`${label}: ${blocking.length ? 'FAIL' : 'ok'}${result.violations.length > blocking.length ? ` (${result.violations.length - blocking.length} minor/moderate)` : ''}`);
  for (const v of result.violations) {
    const line = `${v.impact} ${v.id} ×${v.nodes.length} — ${v.help} — ${v.nodes[0]?.target.join(' ')}`;
    if (blocking.includes(v)) fail(line);
    else console.log(`  · ${line}`);
  }
}

const go = async (page: Page, hash: string) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(1800);
};
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.innerText?.trim() ?? '');

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {});
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(`${BASE}/#/`);
  await page.waitForSelector('input[autocomplete="username"]');
  await audit(page, 'login');
  await page.fill('input[autocomplete="username"]', USER);
  await page.fill('input[type="password"]', PASSWORD);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#main-content', { timeout: 15000 });

  for (const screen of SCREENS) {
    await go(page, screen);
    // A screen this account may not open sends it home: say so rather than check home again
    if (!(await page.evaluate((h) => location.hash === h || location.hash.startsWith(`${h}?`) || location.hash.startsWith(`${h}/`), screen))) {
      console.log(`${screen}: not open to ${USER}, skipped`);
      continue;
    }
    await audit(page, screen);
  }

  console.log('keyboard:');
  await go(page, '#/complaints');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  if ((await focused(page)) !== 'پرش به محتوای اصلی') fail(`first Tab stop is «${await focused(page)}», not the skip link`);
  for (const [screen, button] of DIALOGS) {
    await go(page, screen);
    await page.getByRole('button', { name: button, exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    await audit(page, `${screen} «${button}»`);
    let outside = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
      if (!(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))) outside++;
    }
    if (outside) fail(`${screen}: the focus left the dialog ${outside} times in 40 Tab presses`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    if ((await focused(page)) !== button) fail(`${screen}: after closing, the focus is on «${await focused(page)}», not «${button}»`);
  }

  await browser.close();
  console.log(failures ? `\n${failures} problem(s).` : '\nNo serious accessibility problems.');
  process.exit(failures ? 1 : 0);
})();
