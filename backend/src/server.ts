import dotenv from "dotenv";
import { Server } from "http";
import { WebSocketServer } from "ws";
import { createAppBundle } from "./app";
import { createPgDatabase, type SqlDatabase } from "./db/database";
import { runPendingMigrations } from "./db/migrator";
import {
  createPgNotifyTransport,
  createYjsSyncBridge,
  type YjsNotifyTransport
} from "./db/yjsSyncBridge";
import { createYjsWsRoomManager } from "./db/yjsWsRoomManager";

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
  notifyTransport?: YjsNotifyTransport;
  listenerIdleMs?: number;
}

export async function startServer(portOrOptions?: number | StartServerOptions): Promise<StartedServer> {
  const opts: StartServerOptions =
    typeof portOrOptions === "number" ? { port: portOrOptions } : (portOrOptions ?? {});
  if (opts.sqlDb === undefined && opts.databaseUrl === undefined) {
    dotenv.config({ quiet: true });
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

  const notifyTransport: YjsNotifyTransport | undefined =
    opts.notifyTransport ??
    (sqlDb && sqlDb.dialect === "pg" && databaseUrl
      ? createPgNotifyTransport({ connectionString: databaseUrl, sqlDb })
      : undefined);

  const syncBridge = createYjsSyncBridge({
    sqlDb,
    transport: notifyTransport,
    listenerIdleMs: opts.listenerIdleMs
  });

  const roomManager = createYjsWsRoomManager({
    gc: true,
    onRoomInit: (roomKey, doc) => syncBridge.hydrateRoom(roomKey, doc),
    onLocalUpdate: (roomKey, update, _origin, encodeFullState) => {
      void syncBridge.recordAndPublishLocalUpdate(roomKey, update, encodeFullState);
    },
    onActiveConnectionsChanged: count => {
      syncBridge.onActiveConnectionsChanged(count);
    }
  });

  syncBridge.setOnRemoteUpdate((roomKey, update) => roomManager.applyRemoteUpdate(roomKey, update));

  const bundle = createAppBundle({
    nodeEnv: process.env.NODE_ENV,
    pushPageUpdate: (boardId, pageId, nodes, edges) =>
      roomManager.applyPageSnapshot(`${boardId}-${pageId}`, nodes, edges),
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
    roomManager.handleConnection(ws, req);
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
        } catch (err: unknown) {
          const statusCode =
            err && typeof err === "object" && "statusCode" in err
              ? (err as { statusCode?: unknown }).statusCode
              : undefined;
          const statusLine =
            statusCode === 503 ? "HTTP/1.1 503 Service Unavailable" : "HTTP/1.1 500 Internal Server Error";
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
    roomManager.close();
    await syncBridge.close();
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
