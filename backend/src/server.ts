import dotenv from "dotenv";
import { Server } from "http";
import { WebSocketServer } from "ws";
import { WS_CLOSE_FORBIDDEN, WS_CLOSE_SERVICE_UNAVAILABLE, WS_CLOSE_UNAUTHORIZED } from "../../shared";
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
  rootAdminEmails?: string | readonly string[];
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
    appEnv: process.env.APP_ENV,
    instanceId: process.env.INSTANCE_ID,
    releaseSha: process.env.APP_RELEASE_SHA,
    authBrokerUrl: process.env.AUTH_BROKER_URL,
    authBrokerPublicKey: process.env.AUTH_BROKER_PUBLIC_KEY,
    authBrokerIssuer: process.env.AUTH_BROKER_ISSUER,
    rootAdminEmails: opts.rootAdminEmails ?? process.env.ROOT_ADMIN_EMAILS,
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
  const wsCanWriteBySocket = new WeakMap<import("ws").WebSocket, boolean>();

  wss.on("connection", (ws, req) => {
    const canWrite = wsCanWriteBySocket.get(ws) ?? false;
    roomManager.handleConnection(ws, req, undefined, { canWrite });
  });

  server.on("upgrade", (request, socket, head) => {
    void (async () => {
      const url = new URL(request.url || "", `http://${request.headers.host || "localhost"}`);
      const pathname = url.pathname;

      if (pathname.startsWith("/ws/")) {
        const authHeader = request.headers.authorization;
        const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const queryTicket = url.searchParams.get("ticket") || "";
        try {
          const session = queryTicket
            ? await bundle.consumeWsTicket(queryTicket)
            : bearerToken
              ? await bundle.verifySessionToken(bearerToken)
              : null;
          if (!session) {
            console.warn("[WS AUTH FAIL] Rejected unauthenticated, expired or revoked WebSocket upgrade.");
            if (!socket.destroyed) {
              wss.handleUpgrade(request, socket, head, (ws) => {
                ws.close(WS_CLOSE_UNAUTHORIZED, "Unauthorized");
              });
            }
            return;
          }
          const wsAuthz = await bundle.resolveWsSessionAuthz(session);
          if (!wsAuthz.allowed) {
            console.warn("[WS AUTH FAIL] Rejected WebSocket upgrade due to disabled or uninvited user.");
            if (!socket.destroyed) {
              wss.handleUpgrade(request, socket, head, (ws) => {
                ws.close(WS_CLOSE_UNAUTHORIZED, "Unauthorized");
              });
            }
            return;
          }
          if (!wsAuthz.canReadStudio) {
            console.warn("[WS AUTHZ FAIL] Rejected WebSocket upgrade: missing studio.read permission.");
            if (!socket.destroyed) {
              wss.handleUpgrade(request, socket, head, (ws) => {
                ws.close(WS_CLOSE_FORBIDDEN, "Forbidden");
              });
            }
            return;
          }
          wss.handleUpgrade(request, socket, head, (ws) => {
            wsCanWriteBySocket.set(ws, wsAuthz.canWriteStudio);
            wss.emit("connection", ws, request);
          });
        } catch (err: unknown) {
          const statusCode =
            err && typeof err === "object" && "statusCode" in err
              ? (err as { statusCode?: unknown }).statusCode
              : undefined;
          const wsCloseCode = statusCode === 503 ? WS_CLOSE_SERVICE_UNAVAILABLE : 1011;
          const reason = statusCode === 503 ? "Service Unavailable" : "Internal Server Error";
          if (!socket.destroyed) {
            try {
              wss.handleUpgrade(request, socket, head, (ws) => {
                ws.close(wsCloseCode, reason);
              });
            } catch {
              socket.destroy();
            }
          }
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
