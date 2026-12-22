/**
 * Screenshots of every main screen at the widths of the UI redesign (docs/redesign), for a
 * before/after comparison of each phase: one PNG per screen and width in SHOTS_DIR.
 *
 * Usage (app and API running):
 *   SHOTS_USER=… SHOTS_PASSWORD=… SHOTS_DIR=… npx tsx scripts/redesign-screens.ts
 *   [SHOTS_URL=http://127.0.0.1:3000] [SHOTS_WIDTHS=1920,1440,1366,1024,390] [SHOTS_ONLY=dashboard,inbox]
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.SHOTS_URL ?? 'http://127.0.0.1:3000';
const USER = process.env.SHOTS_USER;
const PASSWORD = process.env.SHOTS_PASSWORD;
const DIR = process.env.SHOTS_DIR;
if (!USER || !PASSWORD || !DIR) {
  console.error('SHOTS_USER, SHOTS_PASSWORD and SHOTS_DIR are required.');
  process.exit(2);
}
const WIDTHS = (process.env.SHOTS_WIDTHS ?? '1920,1440,1366,1024,390').split(',').map(Number);
const ONLY = process.env.SHOTS_ONLY?.split(',');

// A batch and an MBR of the demo catalogue (seedProducts) stand for the document pages
const SCREENS: Array<[string, string]> = [
  ['dashboard', '#/'],
  ['inbox', '#/inbox'],
  ['workspace', '#/batches'],
  ['batch', '#/batch/COT5030106'],
  ['mbr', '#/mbr/COT-01/v1'],
  ['batch-list', '#/batches/list'],
  ['complaints', '#/complaints'],
  ['changes', '#/changes'],
  ['monitor', '#/reports/monitor'],
  ['change-report', '#/reports/changes'],
  ['audit', '#/audit'],
  ['users', '#/users'],
  ['settings', '#/settings'],
  ['import', '#/import'],
];

(async () => {
  mkdirSync(DIR, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  for (const width of WIDTHS) {
    const page = await (await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } })).newPage();
    await page.goto(`${BASE}/#/`);
    await page.fill('input[autocomplete="username"]', USER);
    await page.fill('input[type="password"]', PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(4000);
    for (const [name, hash] of SCREENS) {
      if (ONLY && !ONLY.includes(name)) continue;
      await page.evaluate((h) => (location.hash = h), hash);
      await page.waitForTimeout(2500);
      const file = join(DIR, `${name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: width < 600 });
      console.log(file);
    }
    await page.context().close();
  }
  await browser.close();
})();
