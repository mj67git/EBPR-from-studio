import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { loadLocalEnv } from '../env';

describe('database configuration', () => {
  it('uses the pooled URL for the app and the direct URL for migrations (neon env pull)', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgres://u:p@ep-x-pooler.neon.tech/db?sslmode=require',
      DATABASE_URL_UNPOOLED: 'postgres://u:p@ep-x.neon.tech/db?sslmode=require',
    });
    expect(config.databaseUrl).toContain('-pooler');
    expect(config.migrationDatabaseUrl).not.toContain('-pooler');
  });

  it("accepts Vercel's Neon integration variables", () => {
    const config = loadConfig({ POSTGRES_URL: 'postgres://pooled', POSTGRES_URL_NON_POOLING: 'postgres://direct' });
    expect(config).toMatchObject({ databaseUrl: 'postgres://pooled', migrationDatabaseUrl: 'postgres://direct' });
  });

  it('migrates over the same URL when only one is given', () => {
    expect(loadConfig({ DATABASE_URL: 'postgres://local/ebpr' }).migrationDatabaseUrl).toBe('postgres://local/ebpr');
  });
});

describe('local env files', () => {
  const touched = ['BPR_TEST_A', 'BPR_TEST_B', 'BPR_TEST_C'];
  afterEach(() => touched.forEach((k) => delete process.env[k]));

  it('loads .env.local over .env, and never over variables already set', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bpr-env-'));
    writeFileSync(path.join(dir, '.env.local'), 'BPR_TEST_A=local\nBPR_TEST_B=local\n');
    writeFileSync(path.join(dir, '.env'), 'BPR_TEST_A=env\nBPR_TEST_C=env\n');
    process.env.BPR_TEST_B = 'shell';
    expect(loadLocalEnv(dir)).toEqual(['.env.local', '.env']);
    expect([process.env.BPR_TEST_A, process.env.BPR_TEST_B, process.env.BPR_TEST_C]).toEqual(['local', 'shell', 'env']);
  });
});
