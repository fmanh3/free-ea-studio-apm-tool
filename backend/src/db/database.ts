import { Pool, type PoolConfig } from "pg";

export interface SqlQueryResult<R extends Record<string, unknown> = Record<string, unknown>> {
  rows: R[];
  rowCount: number | null;
}

export interface SqlExecutor {
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[]
  ): Promise<SqlQueryResult<R>>;
  exec(sql: string): Promise<void>;
}

export interface SqlDatabase extends SqlExecutor {
  readonly dialect: "pg" | "pglite";
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Thrown when an optimistic locking revision check fails during write.
 */
export class OptimisticLockConflictError extends Error {
  readonly statusCode = 409 as const;
  readonly entityType: string;
  readonly entityId: string;
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(
    entityType: string,
    entityId: string,
    expectedRevision: number,
    actualRevision: number | null
  ) {
    super(
      `Konflikt vid samtidig uppdatering av ${entityType} '${entityId}': förväntade revision ${expectedRevision}, aktuell är ${actualRevision ?? "saknas"}.`
    );
    this.name = "OptimisticLockConflictError";
    this.entityType = entityType;
    this.entityId = entityId;
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function toIsoTimestamp(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "string") {
    return value;
  }
  return String(value ?? "");
}

/**
 * Structural interface for in-process PGlite instances used in automated tests.
 * Keeps @electric-sql/pglite as a devDependency with zero runtime imports in production.
 */
export interface PGliteLike {
  query<T = Record<string, unknown>>(
    query: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(query: string): Promise<unknown>;
  transaction<T>(
    callback: (tx: {
      query<R = Record<string, unknown>>(
        query: string,
        params?: unknown[]
      ): Promise<{ rows: R[]; affectedRows?: number }>;
      exec(query: string): Promise<unknown>;
    }) => Promise<T>
  ): Promise<T>;
  close(): Promise<void>;
}

export interface CreatePgDatabaseOptions {
  connectionString: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  ssl?: PoolConfig["ssl"];
  searchPath?: string;
}

const VALID_PG_IDENTIFIER = /^[a-z_][a-z0-9_]*$/i;

function buildPgPoolConfig(options: CreatePgDatabaseOptions | string): PoolConfig {
  const opts = typeof options === "string" ? { connectionString: options } : options;
  const config: PoolConfig = {
    connectionString: opts.connectionString,
    max: opts.max ?? 10,
    idleTimeoutMillis: opts.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 5_000
  };
  if (opts.ssl !== undefined) {
    config.ssl = opts.ssl;
  }
  if (opts.searchPath !== undefined) {
    if (!VALID_PG_IDENTIFIER.test(opts.searchPath)) {
      throw new Error(`Ogiltigt PostgreSQL schema-namn: ${opts.searchPath}`);
    }
    config.options = `-c search_path=${opts.searchPath}`;
  }
  return config;
}

/**
 * Creates a PostgreSQL-backed SqlDatabase using node-postgres connection pooling.
 */
export function createPgDatabase(options: CreatePgDatabaseOptions | string): SqlDatabase {
  const pool = new Pool(buildPgPoolConfig(options));
  let isClosed = false;

  return {
    dialect: "pg",
    async query<R extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<SqlQueryResult<R>> {
      const result = await pool.query<R>(text, params ? [...params] : undefined);
      return {
        rows: result.rows,
        rowCount: result.rowCount
      };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const txExecutor: SqlExecutor = {
        async query<R extends Record<string, unknown> = Record<string, unknown>>(
          text: string,
          params?: readonly unknown[]
        ): Promise<SqlQueryResult<R>> {
          const result = await client.query<R>(text, params ? [...params] : undefined);
          return {
            rows: result.rows,
            rowCount: result.rowCount
          };
        },
        async exec(sql: string): Promise<void> {
          await client.query(sql);
        }
      };

      try {
        await client.query("BEGIN");
        const value = await fn(txExecutor);
        await client.query("COMMIT");
        return value;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackErr) {
          console.warn("[DB TRANSACTION] Rollback failed after error:", rollbackErr);
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      if (isClosed) return;
      isClosed = true;
      await pool.end();
    }
  };
}

/**
 * Wraps an in-process PGlite instance in the shared SqlDatabase contract for tests.
 */
export function createPgliteDatabase(instance: PGliteLike): SqlDatabase {
  let isClosed = false;

  return {
    dialect: "pglite",
    async query<R extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<SqlQueryResult<R>> {
      const result = await instance.query<R>(text, params ? [...params] : undefined);
      return {
        rows: result.rows,
        rowCount: result.affectedRows ?? result.rows.length
      };
    },
    async exec(sql: string): Promise<void> {
      await instance.exec(sql);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return instance.transaction(async (tx) => {
        const txExecutor: SqlExecutor = {
          async query<R extends Record<string, unknown> = Record<string, unknown>>(
            text: string,
            params?: readonly unknown[]
          ): Promise<SqlQueryResult<R>> {
            const result = await tx.query<R>(text, params ? [...params] : undefined);
            return {
              rows: result.rows,
              rowCount: result.affectedRows ?? result.rows.length
            };
          },
          async exec(sql: string): Promise<void> {
            await tx.exec(sql);
          }
        };
        return fn(txExecutor);
      });
    },
    async close(): Promise<void> {
      if (isClosed) return;
      isClosed = true;
      await instance.close();
    }
  };
}
