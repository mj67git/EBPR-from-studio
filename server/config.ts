import type { SessionConfig } from './auth/sessions';

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  /** Pooled connection for application queries (Neon: host with the -pooler suffix) */
  databaseUrl: string;
  /** Direct connection for schema migrations (session-level work does not belong on a pooler) */
  migrationDatabaseUrl: string;
  /** Connections per server instance; keep small on serverless hosts */
  dbPoolMax: number;
  /** Trust X-Forwarded-For from the hosting proxy (so the audit trail records client IPs) */
  trustProxy: boolean;
  /** Where headless Chromium loads the app from when rendering PDFs */
  appBaseUrl: string;
  session: SessionConfig;
  /** Send the session cookie only over HTTPS. Enable when the app is served via HTTPS. */
  cookieSecure: boolean;
  /** Login attempts before the account is locked, and the lock duration */
  maxFailedLogins: number;
  lockoutMinutes: number;
  initialAdminPassword?: string;
  seedDemoData: boolean;
  /** True when running on the embedded local PGlite PostgreSQL instance (no DATABASE_URL set) */
  isEmbeddedDb: boolean;
  /** True when served inside a cross-site HTTPS preview iframe (requires SameSite=None cookies) */
  iframeCookies: boolean;
}

const bool = (v: string | undefined, fallback: boolean) =>
  v === undefined || v === '' ? fallback : ['1', 'true', 'yes'].includes(v.toLowerCase());

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const onVercel = !!env.VERCEL;
  const isProduction = env.NODE_ENV === 'production' || onVercel;
  const port =
    !isProduction || env.APPLET_ID || env.DEFAULT_APP_PORT || env.NGINX_PORT
      ? Number(env.DEFAULT_APP_PORT) || 3000
      : Number(env.PORT) || 3000;
  // `neon env pull` writes DATABASE_URL (pooled) and DATABASE_URL_UNPOOLED (direct);
  // Vercel's Neon integration exposes them as POSTGRES_URL and POSTGRES_URL_NON_POOLING
  const configuredUrl = env.DATABASE_URL || env.POSTGRES_URL;
  const isEmbeddedDb = !configuredUrl && !onVercel;
  const databaseUrl = configuredUrl || (isEmbeddedDb ? `pglite://${env.PGLITE_DATA_DIR || 'memory'}` : '');
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set (e.g. postgres://user:pass@localhost:5432/ebpr).');
  }
  const migrationDatabaseUrl = env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING || databaseUrl;
  const iframeCookies = Boolean(env.APPLET_ID || env.APP_URL?.startsWith('https://'));
  return {
    port,
    isProduction,
    databaseUrl,
    migrationDatabaseUrl,
    dbPoolMax: Number(env.PG_POOL_MAX) || (onVercel ? 3 : 10),
    trustProxy: bool(env.TRUST_PROXY, onVercel || iframeCookies),
    appBaseUrl: env.APP_BASE_URL || `http://127.0.0.1:${port}`,
    session: {
      idleTimeoutMinutes: Number(env.SESSION_IDLE_MINUTES) || 30,
      maxLifetimeHours: Number(env.SESSION_MAX_HOURS) || 12,
    },
    // Vercel always serves over HTTPS
    cookieSecure: bool(env.COOKIE_SECURE, onVercel),
    maxFailedLogins: Number(env.MAX_FAILED_LOGINS) || 5,
    lockoutMinutes: Number(env.LOCKOUT_MINUTES) || 15,
    initialAdminPassword: env.INITIAL_ADMIN_PASSWORD || undefined,
    seedDemoData: bool(env.SEED_DEMO_DATA, !isProduction || isEmbeddedDb),
    isEmbeddedDb,
    iframeCookies,
  };
}
