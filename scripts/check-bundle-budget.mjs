import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const assetsDir = resolve('dist/assets');
const files = readdirSync(assetsDir);

const KIB = 1024;
const BUDGETS = {
  entryRawKiB: 500,
  entryGzipKiB: 145,
  cssRawKiB: 220,
  cssGzipKiB: 65,
  otherChunkRawKiB: 500,
};

// Large third-party lazy chunks loaded only on demand (scanned PDF QR verification).
const EXEMPT_CHUNKS = [/^pdf\.worker\.min-.*\.mjs$/, /^pdf-.*\.js$/];

const failures = [];
const rows = [];

function measure(name) {
  const buf = readFileSync(join(assetsDir, name));
  return {
    name,
    rawKiB: buf.byteLength / KIB,
    gzipKiB: gzipSync(buf, { level: 6 }).byteLength / KIB,
  };
}

const entryFile = files.find((f) => /^index-.*\.js$/.test(f));
if (!entryFile) {
  console.error('FAIL: dist/assets/index-*.js not found (run npm run build first)');
  process.exit(1);
}
const entry = measure(entryFile);
rows.push({
  label: `entry (${entry.name})`,
  rawKiB: entry.rawKiB,
  limitRaw: BUDGETS.entryRawKiB,
  gzipKiB: entry.gzipKiB,
  limitGzip: BUDGETS.entryGzipKiB,
});
if (entry.rawKiB > BUDGETS.entryRawKiB || entry.gzipKiB > BUDGETS.entryGzipKiB) {
  failures.push(`Entry bundle exceeded budget: ${entry.rawKiB.toFixed(1)} KiB raw / ${entry.gzipKiB.toFixed(1)} KiB gzip`);
}

const cssFile = files.find((f) => /^index-.*\.css$/.test(f));
if (cssFile) {
  const css = measure(cssFile);
  rows.push({
    label: `css (${css.name})`,
    rawKiB: css.rawKiB,
    limitRaw: BUDGETS.cssRawKiB,
    gzipKiB: css.gzipKiB,
    limitGzip: BUDGETS.cssGzipKiB,
  });
  if (css.rawKiB > BUDGETS.cssRawKiB || css.gzipKiB > BUDGETS.cssGzipKiB) {
    failures.push(`CSS bundle exceeded budget: ${css.rawKiB.toFixed(1)} KiB raw / ${css.gzipKiB.toFixed(1)} KiB gzip`);
  }
}

for (const f of files.filter((n) => /\.(js|mjs)$/.test(n) && n !== entryFile)) {
  if (EXEMPT_CHUNKS.some((re) => re.test(f))) continue;
  const m = measure(f);
  if (m.rawKiB > BUDGETS.otherChunkRawKiB) {
    failures.push(`Chunk ${f} exceeded ${BUDGETS.otherChunkRawKiB} KiB raw (${m.rawKiB.toFixed(1)} KiB)`);
    rows.push({ label: f, rawKiB: m.rawKiB, limitRaw: BUDGETS.otherChunkRawKiB, gzipKiB: m.gzipKiB });
  }
}

for (const r of rows) {
  const rawOk = r.rawKiB <= r.limitRaw;
  const gzOk = r.limitGzip === undefined || r.gzipKiB <= r.limitGzip;
  const status = rawOk && gzOk ? 'PASS' : 'FAIL';
  const gzText = r.limitGzip !== undefined ? ` | gzip ${r.gzipKiB.toFixed(1)} / ${r.limitGzip} KiB` : '';
  console.log(`${status} ${r.label}: raw ${r.rawKiB.toFixed(1)} / ${r.limitRaw} KiB${gzText}`);
}

if (failures.length) {
  console.error('\nBundle budget failures:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('PASS bundle-budget: all checked chunks within limits.');
