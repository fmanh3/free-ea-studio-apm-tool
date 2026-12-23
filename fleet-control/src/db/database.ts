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

export class FleetDatabaseError extends Error {
  readonly statusCode = 503 as const;

  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "FleetDatabaseError";
  }
}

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
}

export function createPgDatabase(options: CreatePgDatabaseOptions | string): SqlDatabase {
  const opts = typeof options === "string" ? { connectionString: options } : options;
  const pool = new Pool({
    connectionString: opts.connectionString,
    max: opts.max ?? 10,
    idleTimeoutMillis: opts.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 15_000,
    ...(opts.ssl !== undefined ? { ssl: opts.ssl } : {})
  });
  let isClosed = false;

  const assertOpen = () => {
    if (isClosed) {
      throw new FleetDatabaseError("Databasanslutningen är stängd.");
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
        return { rows: result.rows, rowCount: result.rowCount };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new FleetDatabaseError(`Databasfel (PostgreSQL): ${msg}`, err);
      }
    },
    async exec(sql: string): Promise<void> {
      assertOpen();
      try {
        await pool.query(sql);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new FleetDatabaseError(`Databasfel (PostgreSQL): ${msg}`, err);
      }
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      assertOpen();
      const client = await pool.connect();
      const txExecutor: SqlExecutor = {
        async query<R extends Record<string, unknown> = Record<string, unknown>>(
          text: string,
          params?: readonly unknown[]
        ): Promise<SqlQueryResult<R>> {
          const result = await client.query<R>(text, params ? [...params] : undefined);
          return { rows: result.rows, rowCount: result.rowCount };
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
        } catch {
          // Ignore rollback secondary errors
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

export function createPgliteDatabase(instance: PGliteLike): SqlDatabase {
  let isClosed = false;

  const assertOpen = () => {
    if (isClosed) {
      throw new FleetDatabaseError("Databasanslutningen är stängd.");
    }
  };

  return {
    dialect: "pglite",
    async query<R extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<SqlQueryResult<R>> {
      assertOpen();
      const result = await instance.query<R>(text, params ? [...params] : undefined);
      return {
        rows: result.rows,
        rowCount: result.affectedRows ?? result.rows.length
      };
    },
    async exec(sql: string): Promise<void> {
      assertOpen();
      await instance.exec(sql);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      assertOpen();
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

export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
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
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return String(value ?? "");
}
