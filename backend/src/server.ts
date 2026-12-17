import dotenv from "dotenv";
import { Server } from "http";
import { WebSocketServer } from "ws";
import { createAppBundle } from "./app";
import { createPgDatabase, type SqlDatabase } from "./db/database";
import { runPendingMigrations } from "./db/migrator";

const { setupWSConnection, docs: yjsDocs } = require("y-websocket/bin/utils");

export interface StartedServer {
  server: Server;
  wss: WebSocketServer;
  shutdown: (signal: string) => Promise<void>;
}

export interface StartServerOptions {
  port?: number;
  databaseUrl?: string;
  requireDatabase?: boolean;
  sqlDb?: SqlDatabase;
  migrationsDir?: string;
  runMigrations?: boolean;
}

export async function startServer(portOrOptions?: number | StartServerOptions): Promise<StartedServer> {
  const opts: StartServerOptions =
    typeof portOrOptions === "number" ? { port: portOrOptions } : (portOrOptions ?? {});
  if (opts.sqlDb === undefined && opts.databaseUrl === undefined) {
    dotenv.config();
  }

  const port = opts.port ?? (process.env.PORT || 8080);
  const databaseUrl = opts.databaseUrl ?? process.env.DATABASE_URL;
  const requireDatabase =
    opts.requireDatabase ?? (process.env.REQUIRE_DATABASE !== "false");

  let sqlDb = opts.sqlDb;
  let ownsSqlDb = false;

  if (!sqlDb && databaseUrl) {
    sqlDb = createPgDatabase({ connectionString: databaseUrl });
    ownsSqlDb = true;
  }

  if (requireDatabase && !sqlDb) {
    throw new Error(
      "Databasanslutning saknas: ange DATABASE_URL eller inaktivera REQUIRE_DATABASE för att starta servern (ADR 0004)."
    );
  }

  if (sqlDb && opts.runMigrations !== false) {
    try {
      await runPendingMigrations(sqlDb, { migrationsDir: opts.migrationsDir });
    } catch (err) {
      if (ownsSqlDb) {
        await sqlDb.close();
      }
      throw err;
    }
  }

  const bundle = createAppBundle({
    nodeEnv: process.env.NODE_ENV,
    enableFirestore: process.env.NODE_ENV === "production",
    firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID,
    neo4jUri: process.env.NEO4J_URI,
    neo4jUser: process.env.NEO4J_USER,
    neo4jPassword: process.env.NEO4J_PASSWORD,
    seedWorkflows: true,
    yjsDocsMap: yjsDocs,
    sqlDb,
    migrationsDir: opts.migrationsDir,
    requireDatabase
  });

  const server = await new Promise<Server>((resolve) => {
    const httpServer = bundle.app.listen(port, () => {
      console.log(`Server listening on port ${port}`);
      resolve(httpServer);
    });
  });

  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", (ws, req) => {
    setupWSConnection(ws, req, { gc: true });
  });

  server.on("upgrade", (request, socket, head) => {
    void (async () => {
      const url = new URL(request.url || "", `http://${request.headers.host || "localhost"}`);
      const pathname = url.pathname;

      if (pathname.startsWith("/ws/")) {
        const authHeader = request.headers.authorization;
        const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const queryToken = url.searchParams.get("token") || "";
        try {
          const session = await bundle.verifySessionToken(queryToken || bearerToken);
          if (!session) {
            console.warn("[WS AUTH FAIL] Rejected unauthenticated or revoked WebSocket upgrade.");
            socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
            socket.destroy();
            return;
          }
          wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit("connection", ws, request);
          });
        } catch (err: any) {
          const statusLine = err?.statusCode === 503 ? "HTTP/1.1 503 Service Unavailable" : "HTTP/1.1 500 Internal Server Error";
          socket.write(`${statusLine}\r\n\r\n`);
          socket.destroy();
        }
      } else {
        socket.destroy();
      }
    })();
  });

  let isShuttingDown = false;
  async function gracefulShutdown(signal: string): Promise<void> {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[SHUTDOWN] Received ${signal}. Draining HTTP, WebSocket and database connections...`);

    const forceExitTimer = setTimeout(() => {
      console.warn("[SHUTDOWN] Grace period elapsed; forcing process exit.");
      process.exit(0);
    }, 9_000);
    forceExitTimer.unref();

    for (const client of wss.clients) {
      try {
        client.close(1001, "Server restarting");
      } catch (wsErr) {
        console.warn("[SHUTDOWN] WebSocket client close warning:", wsErr);
      }
    }

    if (typeof server.closeAllConnections === "function") {
      server.closeAllConnections();
    }
    await new Promise<void>(resolve => wss.close(() => resolve()));
    for (const doc of yjsDocs.values()) {
      if (doc && typeof doc.destroy === "function") {
        doc.destroy();
      }
    }
    yjsDocs.clear();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await bundle.closeResources();
    clearTimeout(forceExitTimer);

    console.log("[SHUTDOWN] Clean shutdown complete.");
    if (signal === "SIGTERM" || signal === "SIGINT") {
      process.exit(0);
    }
  }

  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));

  return { server, wss, shutdown: gracefulShutdown };
}
