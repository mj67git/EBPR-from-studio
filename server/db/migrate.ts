import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Db, withTransaction } from './pool';

const DEFAULT_MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** Applies pending `migrations/NNN_*.sql` files in order, each in its own transaction. */
export async function migrate(db: Db): Promise<string[]> {
  // Bundled deployments (scripts/build-vercel.ts) ship the SQL files next to the bundle
  const migrationsDir = process.env.BPR_MIGRATIONS_DIR || DEFAULT_MIGRATIONS_DIR;
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name        text PRIMARY KEY,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )`);
  // Serialise concurrent server starts
  return withTransaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(7211001)');
    const applied = new Set(
      (await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name)
    );
    const pending = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql') && !applied.has(f))
      .sort();
    for (const file of pending) {
      await client.query(readFileSync(path.join(migrationsDir, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    }
    return pending;
  });
}
