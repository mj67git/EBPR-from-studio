/** Strict RTL route and access check for every default role at phone and desktop widths. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { ALL_ROLES, hasPermission } from '../src/domain/permissions';
import { accessOf } from '../src/domain/access';
import type { AppView } from '../src/components/AppHeader';

const base = process.env.A11Y_URL ?? 'http://127.0.0.1:3001';
const password = process.env.QA_CI_PASSWORD;
if (!password || !process.env.CHROMIUM_EXECUTABLE_PATH) throw new Error('Synthetic CI credentials and isolated Chromium are required.');
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const screens: Array<{ hash: string; view: AppView }> = [
  { hash: '#/', view: 'DASHBOARD' },
  { hash: '#/inbox', view: 'UNITS_PORTAL' },
  { hash: '#/batches', view: 'LINE_WORKSPACE' },
  { hash: '#/batches/list', view: 'BATCH_LIST' },
  { hash: '#/complaints', view: 'COMPLAINTS' },
  { hash: '#/changes', view: 'CHANGE_REQUESTS' },
  { hash: '#/reports/monitor', view: 'STATISTICS_DASHBOARD' },
  { hash: '#/reports/changes', view: 'STATISTICS_DASHBOARD' },
  { hash: '#/audit', view: 'AUDIT' },
  { hash: '#/users', view: 'USERS' },
  { hash: '#/settings', view: 'SETTINGS' },
  { hash: '#/import', view: 'IMPORT' },
];
type Violation = { id: string; impact: string; targets: string[][] };
const result = { pass: 0, fail: 0, skip: 0, pages: [] as Array<{ role: string; width: number; hash: string; expected: string; result: string; issue?: string; violations?: Violation[] }> };
const note = (role: string, width: number, hash: string, expected: string, ok: boolean, issue?: string, violations?: Violation[]) => {
  result[ok ? 'pass' : 'fail']++;
  result.pages.push({ role, width, hash, expected, result: ok ? 'PASS' : 'FAIL', ...(issue ? { issue } : {}), ...(violations?.length ? { violations } : {}) });
  if (!ok) console.error(`${role} ${width} ${hash}: ${issue}${violations?.length ? ` — ${violations.map((v) => `${v.id}: ${v.targets[0]?.join(' ')}`).join('; ')}` : ''}`);
};
mkdirSync('qa-artifacts', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  for (const role of ALL_ROLES) for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'fa-IR' });
    const page = await context.newPage();
    try {
      await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('input[autocomplete="username"]').fill(`ci_${role.toLowerCase()}`);
      await page.locator('input[type="password"]').fill(password);
      await page.keyboard.press('Enter');
      await page.locator('#main-content').waitFor({ timeout: 15000 });
      const access = accessOf((permission) => hasPermission([role], permission));
      for (const { hash, view } of screens) {
        const allowed = access.mayOpen(view);
        await page.evaluate((h) => { location.hash = h; }, hash);
        await page.waitForTimeout(650);
        // A newly loaded table may still be fading in; axe must inspect its settled colours.
        await page.evaluate(async () => {
          const animations = document.getAnimations().filter((animation) =>
            animation.playState === 'running' && animation.effect?.getComputedTiming().iterations !== Infinity);
          await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
        });
        const state = await page.evaluate(() => ({ hash: location.hash, rtl: document.documentElement.dir === 'rtl', main: !!document.querySelector('#main-content')?.textContent?.trim() }));
        const open = state.hash === hash || state.hash.startsWith(`${hash}?`) || (hash !== '#/' && state.hash.startsWith(`${hash}/`));
        // #/ is also the account's home address; for roles without a dashboard it must resolve
        // to their permitted home, not be treated as an attempt to open a forbidden dashboard.
        if (hash === '#/' && !allowed) {
          note(role, width, hash, 'HOME', state.main && state.rtl, state.main && state.rtl ? undefined : 'Home did not open in RTL');
          continue;
        }
        if (!allowed) {
          note(role, width, hash, 'DENIED', !open && state.rtl, open ? 'Forbidden page remained open' : state.rtl ? undefined : 'RTL missing');
          continue;
        }
        if (!open || !state.main || !state.rtl) {
          note(role, width, hash, 'VISIBLE', false, `Expected route failed: hash=${state.hash}, main=${state.main}, rtl=${state.rtl}`);
          continue;
        }
        await page.evaluate(axe);
        const violations = await page.evaluate(async () => {
          const a = (window as unknown as { axe: { run: (context: object, options: object) => Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> } }).axe;
          return (await a.run({ exclude: [['.bpr-specimen-watermark']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations
            .filter((v) => v.impact === 'serious' || v.impact === 'critical')
            .map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((node) => node.target) }));
        });
        note(role, width, hash, 'VISIBLE', violations.length === 0, violations.map((v) => v.id).join(', ') || undefined, violations);
      }
    } catch (error) {
      note(role, width, 'session', 'VISIBLE', false, String(error));
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  writeFileSync('qa-artifacts/rtl-role-matrix.json', JSON.stringify(result, null, 2));
}
console.log(`RTL role matrix: ${result.pass} pass, ${result.fail} fail, ${result.skip} skip`);
process.exit(result.fail ? 1 : 0);
