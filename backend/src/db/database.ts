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
 * Thrown when an expected HTTP domain precondition fails (e.g. 400, 404, 409).
 */
export class HttpDomainError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "HttpDomainError";
    this.statusCode = statusCode;
  }
}

/**
 * Thrown when PostgreSQL is closed, unreachable, or fails an infrastructure operation (ADR 0004 -> 503).
 */
export class DatabaseUnavailableError extends Error {
  readonly statusCode = 503 as const;

  constructor(message = "PostgreSQL är inte tillgänglig.", cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "DatabaseUnavailableError";
  }
}

function rethrowMappedDatabaseError(err: unknown): never {
  if (
    err instanceof OptimisticLockConflictError ||
    err instanceof HttpDomainError ||
    err instanceof DatabaseUnavailableError ||
    (err && typeof err === "object" && "statusCode" in err && typeof (err as { statusCode?: unknown }).statusCode === "number")
  ) {
    throw err;
  }
  const pgCode =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  if (pgCode.startsWith("22") || pgCode.startsWith("23") || pgCode === "P0001") {
    throw err;
  }
  const msg = err instanceof Error ? err.message : String(err);
  throw new DatabaseUnavailableError(`Databasfel (PostgreSQL ej tillgänglig): ${msg}`, err);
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
    connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 15_000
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

  const assertOpen = () => {
    if (isClosed) {
      throw new DatabaseUnavailableError("Databasanslutningen är stängd.");
    }
  };

  return {
    dialect: "pg",
    async query<R extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<SqlQueryResult<R>> {
      assertOpen();
      try {
        const result = await pool.query<R>(text, params ? [...params] : undefined);
        return {
          rows: result.rows,
          rowCount: result.rowCount
        };
      } catch (err) {
        return rethrowMappedDatabaseError(err);
      }
    },
    async exec(sql: string): Promise<void> {
      assertOpen();
      try {
        await pool.query(sql);
      } catch (err) {
        return rethrowMappedDatabaseError(err);
      }
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      assertOpen();
      let client;
      try {
        client = await pool.connect();
      } catch (err) {
        return rethrowMappedDatabaseError(err);
      }
      const txExecutor: SqlExecutor = {
        async query<R extends Record<string, unknown> = Record<string, unknown>>(
          text: string,
          params?: readonly unknown[]
        ): Promise<SqlQueryResult<R>> {
          try {
            const result = await client.query<R>(text, params ? [...params] : undefined);
            return {
              rows: result.rows,
              rowCount: result.rowCount
            };
          } catch (err) {
            return rethrowMappedDatabaseError(err);
          }
        },
        async exec(sql: string): Promise<void> {
          try {
            await client.query(sql);
          } catch (err) {
            return rethrowMappedDatabaseError(err);
          }
        }
      };

      let callbackError: unknown = null;
      let threwInCallback = false;
      try {
        await client.query("BEGIN");
        let value!: T;
        try {
          value = await fn(txExecutor);
        } catch (cbErr) {
          threwInCallback = true;
          callbackError = cbErr;
          throw cbErr;
        }
        await client.query("COMMIT");
        return value;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackErr) {
          console.warn("[DB TRANSACTION] Rollback failed after error:", rollbackErr);
        }
        if (threwInCallback) {
          throw callbackError;
        }
        return rethrowMappedDatabaseError(err);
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

  const assertOpen = () => {
    if (isClosed) {
      throw new DatabaseUnavailableError("Databasanslutningen är stängd.");
    }
  };

  return {
    dialect: "pglite",
    async query<R extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<SqlQueryResult<R>> {
      assertOpen();
      try {
        const result = await instance.query<R>(text, params ? [...params] : undefined);
        return {
          rows: result.rows,
          rowCount: result.affectedRows ?? result.rows.length
        };
      } catch (err) {
        return rethrowMappedDatabaseError(err);
      }
    },
    async exec(sql: string): Promise<void> {
      assertOpen();
      try {
        await instance.exec(sql);
      } catch (err) {
        return rethrowMappedDatabaseError(err);
      }
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      assertOpen();
      let callbackError: unknown = null;
      let threwInCallback = false;
      try {
        return await instance.transaction(async (tx) => {
          const txExecutor: SqlExecutor = {
            async query<R extends Record<string, unknown> = Record<string, unknown>>(
              text: string,
              params?: readonly unknown[]
            ): Promise<SqlQueryResult<R>> {
              try {
                const result = await tx.query<R>(text, params ? [...params] : undefined);
                return {
                  rows: result.rows,
                  rowCount: result.affectedRows ?? result.rows.length
                };
              } catch (err) {
                return rethrowMappedDatabaseError(err);
              }
            },
            async exec(sql: string): Promise<void> {
              try {
                await tx.exec(sql);
              } catch (err) {
                return rethrowMappedDatabaseError(err);
              }
            }
          };
          try {
            return await fn(txExecutor);
          } catch (cbErr) {
            threwInCallback = true;
            callbackError = cbErr;
            throw cbErr;
          }
        });
      } catch (err) {
        if (threwInCallback) {
          throw callbackError;
        }
        return rethrowMappedDatabaseError(err);
      }
    },
    async close(): Promise<void> {
      if (isClosed) return;
      isClosed = true;
      await instance.close();
    }
  };
}

/**
 * Exposes an active transaction executor as a SqlDatabase so multi-repository operations
 * share the enclosing BEGIN ... COMMIT scope without opening nested transactions.
 */
export function bindTransactionAsDatabase(
  tx: SqlExecutor,
  dialect: SqlDatabase["dialect"]
): SqlDatabase {
  return {
    dialect,
    query: <R extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ) => tx.query<R>(text, params),
    exec: (sql: string) => tx.exec(sql),
    withTransaction: <T>(fn: (innerTx: SqlExecutor) => Promise<T>) => fn(tx),
    close: async () => {
      // No-op: lifecycle managed by the outer pool/database instance.
    }
  };
}
