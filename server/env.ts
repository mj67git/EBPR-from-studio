import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Loads `.env.local` then `.env` from the project root into process.env, as written by
 * `neon env pull` / `neon deploy`. Variables already set in the environment win, and
 * `.env.local` wins over `.env`. Hosted deployments set their variables directly.
 */
export function loadLocalEnv(dir = process.cwd()): string[] {
  const loaded: string[] = [];
  for (const name of ['.env.local', '.env']) {
    const file = path.join(dir, name);
    if (!existsSync(file)) continue;
    process.loadEnvFile(file);
    loaded.push(name);
  }
  return loaded;
}
