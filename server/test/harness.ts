import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createApp } from '../app';
import { hashPassword } from '../auth/passwords';
import { seedDemoCatalog } from '../bootstrap';
import { loadConfig } from '../config';
import { migrate } from '../db/migrate';
import { createPool, Db } from '../db/pool';
import { Role } from '../../src/domain/permissions';
import type { PdfRenderer } from '../routes/catalog';

/**
 * Integration tests need a PostgreSQL role allowed to create databases, e.g.
 * TEST_DATABASE_URL=postgres://ebpr:ebpr@127.0.0.1:5432/postgres
 * Each test file gets its own throwaway database.
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

export interface Harness {
  db: Db;
  baseUrl: string;
  pdfCalls: string[];
  /** Options of every render call (controlled copy, page ranges) */
  renderCalls: Array<{ batchNo: string; nameFa: string; mbrId: string; previousProductNameAndBatch: string; options?: import('../pdf').RenderOptions }>;
  /** Makes the next render throw (simulates a Chromium failure) */
  failNextRender(): void;
  createUser(username: string, roles: Role[], password?: string): Promise<{ id: string; password: string }>;
  close(): Promise<void>;
}

export async function startHarness(): Promise<Harness> {
  const dbName = `ebpr_test_${randomBytes(4).toString('hex')}`;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(TEST_DATABASE_URL!);
  url.pathname = `/${dbName}`;
  const db = createPool(url.toString());
  await migrate(db);
  await seedDemoCatalog(db);

  const pdfCalls: string[] = [];
  const renderCalls: Harness['renderCalls'] = [];
  let failNext = false;
  const renderPdf: PdfRenderer = async (document, options) => {
    if (failNext) {
      failNext = false;
      throw new Error('simulated renderer failure');
    }
    pdfCalls.push(document.isSpecimen ? `SPECIMEN:${document.mbrId}` : document.batchNo);
    renderCalls.push({ batchNo: document.batchNo, nameFa: document.nameFa, mbrId: document.mbrId, previousProductNameAndBatch: document.previousProductNameAndBatch, options });
    return { pdf: Buffer.from('%PDF-1.4 test'), totalPages: 3 };
  };
  const config = { ...loadConfig({ DATABASE_URL: url.toString() }), maxFailedLogins: 3 };
  const app = createApp({ db, config, renderPdf });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    db,
    baseUrl,
    pdfCalls,
    renderCalls,
    failNextRender: () => {
      failNext = true;
    },
    async createUser(username, roles, password = 'Passw0rd-test') {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO users (username, full_name, roles, password_hash, must_change_password)
         VALUES ($1, $2, $3, $4, false) RETURNING id`,
        [username, `کاربر ${username}`, roles, await hashPassword(password)]
      );
      return { id: rows[0].id, password };
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await db.end();
      const cleanup = new pg.Client({ connectionString: TEST_DATABASE_URL });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await cleanup.end();
    },
  };
}

/** Minimal API client keeping the session cookie, like a browser would */
export class TestClient {
  private cookie = '';
  constructor(private readonly baseUrl: string) {}

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bpr',
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
    return { status: res.status, data: data as any, headers: res.headers };
  }

  get = (path: string) => this.request('GET', path);
  post = (path: string, body?: unknown) => this.request('POST', path, body ?? {});
  put = (path: string, body: unknown) => this.request('PUT', path, body);
  patch = (path: string, body: unknown) => this.request('PATCH', path, body);

  async track(id: string, patch: Record<string, unknown>) {
    const path = `/api/batches/${id}`;
    const { data } = await this.get(path);
    return this.patch(path + '/tracking', { rowVersion: data.batch?.rowVersion ?? 1, patch });
  }

  /** Registers a change request (form F.07.00) approved by the QA manager and returns its id */
  async reviewMbr(id: string, action: 'submit' | 'approve', password: string) {
    const reviewed = await this.get(`/api/mbrs/${id}`);
    if (reviewed.status !== 200) throw new Error(`MBR unavailable for review: ${reviewed.status}`);
    return this.post(`/api/mbrs/${id}/${action}`, { password, rowVersion: reviewed.data.mbr.rowVersion });
  }

  async approvedRequest(requestType: 'CREATE' | 'CHANGE' | 'RENEW' | 'DELETE', productId?: string): Promise<string> {
    const res = await this.post('/api/change-requests', {
      fields: {
        formDate: '1405/08/04',
        requestType,
        requestingUnit: 'تولید ۱',
        productId,
        documentName: 'بچ رکورد آزمایشی',
        reason: 'آزمایش',
        requesterManager: 'مدیر تولید',
        qaDecision: 'APPROVED',
      },
    });
    if (res.status !== 201) throw new Error(`change request failed: ${res.status} ${JSON.stringify(res.data)}`);
    return res.data.changeRequest.id;
  }

  async login(username: string, password: string) {
    const res = await this.post('/api/auth/login', { username, password });
    if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.data)}`);
    return res;
  }
}
