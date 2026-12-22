import { PGlite, types } from '@electric-sql/pglite';
import pg from 'pg';

export type QueryResultRow = pg.QueryResultRow;

export interface QueryResult<R extends QueryResultRow = any> {
  rows: R[];
  rowCount: number | null;
}

/** Anything that can run a query: the pool or a client inside a transaction */
export interface Queryable {
  query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
}

export interface DbClient extends Queryable {
  release(): void;
}

export interface Db extends Queryable {
  connect(): Promise<DbClient>;
  end(): Promise<void>;
}

/**
 * Wraps an embedded PGlite instance (PostgreSQL in WASM) behind the same `Db` interface as
 * `pg.Pool`. Serialises top-level queries and transactions through a queue so concurrent HTTP
 * requests cannot interleave on PGlite's single connection.
 */
function createPGlitePool(connectionString: string): Db {
  const target = connectionString.replace(/^pglite:\/\//, '');
  const dataDir = !target || target === 'memory' ? undefined : target;
  const pglite = new PGlite({
    dataDir,
    parsers: {
      // Match node-postgres (`pg`): return INT8/bigint values as strings
      [types.INT8]: (v) => v,
      // Match node-postgres (`pg`): return bytea values as Buffers
      [types.BYTEA]: (v) => Buffer.from(v.slice(2), 'hex'),
    },
  });

  let queue: Promise<void> = Promise.resolve();
  const acquire = (): Promise<() => void> => {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const wait = queue;
    queue = queue.then(() => next);
    return wait.then(() => release);
  };

  const runQuery = async <R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>> => {
    await pglite.waitReady;
    if (!values || values.length === 0) {
      // `exec` handles multi-statement SQL scripts (such as migration files) as well as single queries
      const results = await pglite.exec(text);
      const last = results[results.length - 1];
      return {
        rows: (last?.rows ?? []) as R[],
        rowCount: last ? (last.rows.length > 0 ? last.rows.length : (last.affectedRows ?? 0)) : 0,
      };
    }
    const res = await pglite.query<R>(text, values);
    return {
      rows: res.rows as R[],
      rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
    };
  };

  return {
    async query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>> {
      const release = await acquire();
      try {
        return await runQuery<R>(text, values);
      } finally {
        release();
      }
    },
    async connect(): Promise<DbClient> {
      const release = await acquire();
      let released = false;
      return {
        query: runQuery,
        release() {
          if (released) return;
          released = true;
          release();
        },
      };
    },
    async end(): Promise<void> {
      const release = await acquire();
      try {
        await pglite.close();
      } finally {
        release();
      }
    },
  };
}

export function createPool(connectionString: string, max = 10): Db {
  if (connectionString.startsWith('pglite://')) {
    return createPGlitePool(connectionString);
  }
  return new pg.Pool({ connectionString, max, connectionTimeoutMillis: 4000 });
}

/** Runs `work` in a transaction; rolls back on any thrown error. */
export async function withTransaction<T>(db: Db, work: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
