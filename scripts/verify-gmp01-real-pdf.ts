/** Real Chromium PDF regression check. Requires an isolated PostgreSQL server and poppler-utils. */
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { hashPassword } from '../server/auth/passwords';
import { closeBrowser } from '../server/pdf';
import { createRuntime } from '../server/runtime';
import { TestClient } from '../server/test/harness';

const adminUrl = process.env.TEST_DATABASE_URL;
const output = process.env.PDF_AUDIT_OUTPUT;
if (!adminUrl || !output) throw new Error('TEST_DATABASE_URL and PDF_AUDIT_OUTPUT are required');
if (process.env.NODE_ENV !== 'production') throw new Error('Run npm run build and set NODE_ENV=production for the real PDF renderer');
for (const command of ['pdftotext', 'pdfinfo']) {
  if (spawnSync(command, ['-v'], { encoding: 'utf8' }).error) throw new Error(`${command} is required (poppler-utils)`);
}

function pdfPages(file: string): string[] {
  const info = spawnSync('pdfinfo', [file], { encoding: 'utf8' });
  if (info.status !== 0 || !/^Pages:\s+\d+/m.test(info.stdout)) throw new Error(`Cannot inspect PDF: ${file}`);
  const extracted = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8' });
  if (extracted.status !== 0) throw new Error(`Cannot extract PDF text: ${file}; retain rendered pages for QA`);
  const pages = extracted.stdout.split('\f').filter((page) => page.trim());
  if (pages.length !== Number(info.stdout.match(/^Pages:\s+(\d+)/m)?.[1])) throw new Error(`Extracted page count differs: ${file}`);
  return pages.map((page) => page.replace(/\p{Cf}/gu, ''));
}

function pageContent(page: string): string {
  return page.split('\n')
    .filter((line) => !line.includes('CONTROLLED COPY') && !line.includes('REPRINT'))
    .map((line) => line.trim().replace(/\s+/g, ' ')).join('\n').trim();
}

function check(condition: unknown, label: string): void {
  if (!condition) throw new Error(`FAIL ${label}`);
  console.log(`PASS ${label}`);
}

const dbName = `ebpr_pdf_audit_${randomBytes(4).toString('hex')}`;
const dbUrl = new URL(adminUrl);
dbUrl.pathname = `/${dbName}`;
const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`CREATE DATABASE ${dbName}`);
await admin.end();

process.env.DATABASE_URL = dbUrl.toString();
process.env.DATABASE_URL_UNPOOLED = dbUrl.toString();
process.env.SEED_DEMO_DATA = 'true';
process.env.COOKIE_SECURE = 'false';
process.env.INITIAL_ADMIN_PASSWORD = 'Synthetic-PDF-Audit-Only-2026!';

let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
let server: Server | undefined;

function requireStatus<T extends { status: number; data: any }>(response: T, expected: number, step: string): T {
  if (response.status !== expected) {
    throw new Error(`${step}: HTTP ${response.status}: ${typeof response.data === 'object' && !(response.data instanceof ArrayBuffer) ? JSON.stringify(response.data) : ''}`);
  }
  return response;
}

try {
  await mkdir(output, { recursive: true });
  runtime = await createRuntime();
  server = runtime.app.listen(0);
  await new Promise<void>((resolve) => server!.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const officer = new TestClient(baseUrl);
  const manager = new TestClient(baseUrl);
  const officerPassword = 'Synthetic-Officer-PDF-Only-2026!';
  const managerPassword = 'Synthetic-Manager-PDF-Only-2026!';
  for (const [username, password, roles] of [
    ['pdf.officer', officerPassword, ['QA_OFFICER']],
    ['pdf.manager', managerPassword, ['QA_MANAGER']],
  ] as const) {
    await runtime.db.query(
      `INSERT INTO users (username, full_name, roles, password_hash, must_change_password)
       VALUES ($1, $2, $3, $4, false)`,
      [username, username, roles, await hashPassword(password)]
    );
  }
  await officer.login('pdf.officer', officerPassword);
  await manager.login('pdf.manager', managerPassword);

  const oldMbr = requireStatus(await officer.get('/api/catalog'), 200, 'catalog').data.mbrs.find(
    (m: any) => m.code === 'COT-01' && m.status === 'EFFECTIVE'
  );
  if (!oldMbr) throw new Error('Synthetic COT-01 effective MBR not found');
  const header = (batchNo: string) => ({
    batchNo, batchSize: '340 kg', batchSizeNumeric: 340,
    issueDateFa: '۱۴۰۵/۰۸/۰۳', issueDateEn: '25/10/2026', shamsiYear: '1405',
    previousProductNameAndBatch: '', requesterName: '', requesterRole: '',
    approverName: '', approverRole: '', requestRemarks: '',
  });
  const oldBatchNo = 'COT5030201';
  const newBatchNo = 'COT5030202';
  const oldBatch = requireStatus(await officer.post(`/api/mbrs/${oldMbr.id}/batches`, {
    header: header(oldBatchNo),
  }), 201, 'issue old batch').data.batch;
  const original = requireStatus(await officer.post(`/api/batches/${oldBatch.id}/issuances/original`), 200, 'print original');
  await writeFile(path.join(output, 'old-original.pdf'), Buffer.from(original.data));

  const changeRequestId = await officer.approvedRequest('CHANGE', oldMbr.productId);
  const draft = requireStatus(await officer.post(`/api/products/${oldMbr.productId}/versions`, {
    changeRequestId,
  }), 201, 'create new MBR version').data.mbr;
  const requestedName = 'کدئین سنتز نام رسمی جدید آزمایشی';
  const edited = requireStatus(await officer.put(`/api/mbrs/${draft.id}`, {
    rowVersion: draft.rowVersion, changes: { nameFa: requestedName },
  }), 200, 'edit new MBR name').data.mbr;
  requireStatus(await officer.reviewMbr(edited.id, 'submit', officerPassword), 200, 'submit new MBR');
  requireStatus(await manager.reviewMbr(edited.id, 'approve', managerPassword), 200, 'independent QA approval');
  const newMbr = requireStatus(await officer.get(`/api/mbrs/${edited.id}`), 200, 'read approved MBR').data.mbr;

  const reprintRequest = requireStatus(await officer.post(`/api/batches/${oldBatch.id}/issuances/reprint-requests`, {
    reason: 'آزمون چاپ مجدد صفحات ۱ و ۲ پس از تغییر نام', pages: [1, 2],
  }), 201, 'request partial old-batch reprint').data.issuance;
  requireStatus(await manager.post(`/api/issuances/${reprintRequest.id}/approve`, {
    password: managerPassword,
  }), 200, 'independent reprint approval');
  const reprint = requireStatus(await officer.post(`/api/issuances/${reprintRequest.id}/print`), 200, 'print old-batch reprint');
  await writeFile(path.join(output, 'old-reprint-pages-1-2.pdf'), Buffer.from(reprint.data));

  const newBatch = requireStatus(await officer.post(`/api/mbrs/${newMbr.id}/batches`, {
    header: header(newBatchNo),
  }), 201, 'issue new batch').data.batch;
  const nextOriginal = requireStatus(await officer.post(`/api/batches/${newBatch.id}/issuances/original`), 200, 'print new batch');
  await writeFile(path.join(output, 'new-original.pdf'), Buffer.from(nextOriginal.data));

  const oldCopies = requireStatus(await officer.get(`/api/batches/${oldBatch.id}/issuances`), 200, 'old copies').data.issuances;
  const newCopies = requireStatus(await officer.get(`/api/batches/${newBatch.id}/issuances`), 200, 'new copies').data.issuances;
  const metadata = {
    codeSha: spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
    oldMbr: { id: oldMbr.id, version: oldMbr.version, nameFa: oldMbr.nameFa },
    newMbr: { id: newMbr.id, version: newMbr.version, nameFa: newMbr.nameFa, status: newMbr.status },
    oldBatch: { id: oldBatch.id, batchNo: oldBatch.batchNo, mbrId: oldBatch.mbrId, mbrVersion: oldBatch.mbrVersion },
    newBatch: { id: newBatch.id, batchNo: newBatch.batchNo, mbrId: newBatch.mbrId, mbrVersion: newBatch.mbrVersion },
    oldCopies: oldCopies.map((c: any) => ({ serial: c.serial, kind: c.kind, status: c.status, pages: c.pages, totalPages: c.totalPages })),
    newCopies: newCopies.map((c: any) => ({ serial: c.serial, kind: c.kind, status: c.status, pages: c.pages, totalPages: c.totalPages })),
    files: ['old-original.pdf', 'old-reprint-pages-1-2.pdf', 'new-original.pdf'],
  };
  await writeFile(path.join(output, 'metadata.json'), JSON.stringify(metadata, null, 2));
  const [oldPages, reprintPages, newPages] = metadata.files.map((file) => pdfPages(path.join(output, file)));
  check(oldPages.length === 17, 'old original has 17 pages');
  check(reprintPages.length === 2, 'reprint contains only requested pages');
  check(newPages.length === 17, 'new original has 17 pages');
  for (const [index, page] of reprintPages.entries()) {
    check(page.includes(oldMbr.nameFa) && !page.includes(requestedName), `old name on reprint page ${index + 1}`);
    check(page.includes(oldBatchNo) && !page.includes(newBatchNo), `old batch number on reprint page ${index + 1}`);
    check(page.includes(`MBR v${oldMbr.version}`) && !page.includes(`MBR v${newMbr.version}`), `old MBR on reprint page ${index + 1}`);
    check(page.includes(`Page ${index + 1}/17`), `requested page ${index + 1}`);
    check(pageContent(page) === pageContent(oldPages[index]), `historical content on page ${index + 1}`);
  }
  check(oldPages[0].includes(`CONTROLLED COPY ${oldBatchNo}-C01`), 'original serial');
  check(reprintPages[0].includes(`REPRINT ${oldBatchNo}-C02`), 'distinct reprint serial');
  check(newPages[0].includes(requestedName) && newPages[0].includes(`MBR v${newMbr.version}`) && newPages[0].includes(newBatchNo), 'new approved name and version');
  check(newMbr.status === 'EFFECTIVE' && newMbr.version > oldMbr.version, 'independently approved effective MBR');
} finally {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  await closeBrowser().catch(() => undefined);
  await runtime?.db.end().catch(() => undefined);
  const cleanup = new pg.Client({ connectionString: adminUrl });
  await cleanup.connect();
  await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await cleanup.end();
}
