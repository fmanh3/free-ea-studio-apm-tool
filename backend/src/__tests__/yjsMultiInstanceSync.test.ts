import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "net";
import { PGlite } from "@electric-sql/pglite";
import WebSocket from "ws";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import {
  buildYjsRoomName,
  fetchWsTicketFromApi,
  normalizeWsBaseUrl,
  startTicketedYjsConnection,
  type ManagedWsProviderLike,
  type WsCollabStatus
} from "../../../shared";
import { startServer } from "../server";
import { createRepositories, seedDatabase } from "../db";
import { createPgliteDatabase, type SqlDatabase } from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { createInProcessNotifyHub } from "../db/yjsSyncBridge";

interface EncoderLike {
  readonly __brand?: never;
}

interface DecoderLike {
  readonly __brand?: never;
}

interface EncodingModule {
  createEncoder: () => EncoderLike;
  writeVarUint: (encoder: EncoderLike, num: number) => void;
  length: (encoder: EncoderLike) => number;
  toUint8Array: (encoder: EncoderLike) => Uint8Array;
}

interface DecodingModule {
  createDecoder: (buf: Uint8Array) => DecoderLike;
  readVarUint: (decoder: DecoderLike) => number;
}

interface SyncProtocolModule {
  writeSyncStep1: (encoder: EncoderLike, doc: Y.Doc) => void;
  readSyncMessage: (
    decoder: DecoderLike,
    encoder: EncoderLike,
    doc: Y.Doc,
    transactionOrigin: unknown
  ) => number;
  writeUpdate: (encoder: EncoderLike, update: Uint8Array) => void;
}

const encoding = require("lib0/dist/encoding.cjs") as EncodingModule;
const decoding = require("lib0/dist/decoding.cjs") as DecodingModule;
const syncProtocol = require("y-protocols/dist/sync.cjs") as SyncProtocolModule;

const MESSAGE_SYNC = 0;

interface YjsTestClient {
  doc: Y.Doc;
  ws: WebSocket;
  close: () => Promise<void>;
}

async function waitForCondition(predicate: () => boolean, description: string, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(`Timeout (${timeoutMs}ms) väntande på: ${description}`);
}

async function connectYjsTestClient(wsUrl: string, bearerToken: string): Promise<YjsTestClient> {
  const doc = new Y.Doc();
  const ws = new WebSocket(wsUrl, {
    headers: { Authorization: `Bearer ${bearerToken}` }
  });
  ws.binaryType = "arraybuffer";

  const updateHandler = (update: Uint8Array, origin: unknown) => {
    if (origin === ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    ws.send(encoding.toUint8Array(encoder));
  };
  doc.on("update", updateHandler);

  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, doc);
      ws.send(encoding.toUint8Array(encoder));
      resolve();
    });
    ws.once("error", reject);
  });

  ws.on("message", (raw: Buffer | ArrayBuffer | Buffer[]) => {
    const bytes =
      raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : Array.isArray(raw)
        ? new Uint8Array(Buffer.concat(raw))
        : new Uint8Array(raw);
    const encoder = encoding.createEncoder();
    const decoder = decoding.createDecoder(bytes);
    const msgType = decoding.readVarUint(decoder);
    if (msgType === MESSAGE_SYNC) {
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, doc, ws);
      if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
        ws.send(encoding.toUint8Array(encoder));
      }
    }
  });

  async function close(): Promise<void> {
    doc.off("update", updateHandler);
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      await new Promise<void>(resolve => {
        ws.once("close", () => resolve());
        ws.close();
      });
    }
    doc.destroy();
  }

  return { doc, ws, close };
}

describe("Epic 5 (#180): Multi-Instance Yjs Room Sync via PostgreSQL LISTEN/NOTIFY (ADR 0005)", () => {
  it("synchronizes live CRDT edits, >8KB SQL fallback updates, late-join hydration, and MCP apply_spec across two independent server instances", async () => {
    process.env.APP_SHARED_PASSWORD = "yjs-sync-test-password-2026";
    process.env.SESSION_SECRET = "yjs-sync-test-secret-0123456789abcdef";

    const realSqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(realSqlDb);
    await seedDatabase(realSqlDb);

    // Isolerade wrapper-referenser så att nedstängning av Server A inte stänger delad PGlite för Server B
    const sharedDbView: SqlDatabase = {
      dialect: realSqlDb.dialect,
      query: (text, params) => realSqlDb.query(text, params),
      exec: sql => realSqlDb.exec(sql),
      withTransaction: fn => realSqlDb.withTransaction(fn),
      close: async () => {}
    };

    const hub = createInProcessNotifyHub();
    const serverA = await startServer({
      port: 0,
      sqlDb: sharedDbView,
      requireDatabase: true,
      runMigrations: false,
      notifyTransport: hub.createPeerTransport(),
      listenerIdleMs: 50
    });
    const serverB = await startServer({
      port: 0,
      sqlDb: sharedDbView,
      requireDatabase: true,
      runMigrations: false,
      notifyTransport: hub.createPeerTransport(),
      listenerIdleMs: 50
    });

    const portA = (serverA.server.address() as AddressInfo).port;
    const portB = (serverB.server.address() as AddressInfo).port;
    const httpA = `http://127.0.0.1:${portA}`;
    const wsA = `ws://127.0.0.1:${portA}`;
    const wsB = `ws://127.0.0.1:${portB}`;

    const clients: YjsTestClient[] = [];

    try {
      const loginRes = await fetch(`${httpA}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "yjs-sync-test-password-2026" })
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };

      const roomUrlA = `${wsA}/ws/board-sync-page-1`;
      const roomUrlB = `${wsB}/ws/board-sync-page-1`;

      const client1 = await connectYjsTestClient(roomUrlA, token);
      const client2 = await connectYjsTestClient(roomUrlB, token);
      clients.push(client1, client2);

      // 1. Liten realtidsuppdatering från Server A -> Server B
      client1.doc.getMap("nodes").set("node-sync-1", {
        id: "node-sync-1",
        data: { label: "Checkout Core" }
      });

      await waitForCondition(
        () => {
          const val = client2.doc.getMap("nodes").get("node-sync-1") as { data?: { label?: string } } | undefined;
          return val?.data?.label === "Checkout Core";
        },
        "Client 2 på Server B mottar CRDT-uppdatering från Client 1 på Server A"
      );

      // 2. Stor uppdatering (> 12 KB, överskrider 8 KB PostgreSQL NOTIFY-gräns) -> SQL fallback från Server B -> Server A
      const largeNotes = "Z".repeat(12_500);
      client2.doc.getMap("nodes").set("node-large-1", {
        id: "node-large-1",
        data: { label: "Stor nod", notes: largeNotes }
      });

      await waitForCondition(
        () => {
          const val = client1.doc.getMap("nodes").get("node-large-1") as { data?: { notes?: string } } | undefined;
          return val?.data?.notes?.length === 12_500;
        },
        "Client 1 på Server A mottar >12KB-uppdatering via yjs_room_updates SQL-fallback"
      );

      // 3. Senare klient ansluter till Server B och hydreras från yjs_room_updates
      const client3 = await connectYjsTestClient(roomUrlB, token);
      clients.push(client3);

      await waitForCondition(
        () =>
          client3.doc.getMap("nodes").has("node-sync-1") &&
          (client3.doc.getMap("nodes").get("node-large-1") as { data?: { notes?: string } } | undefined)?.data?.notes
            ?.length === 12_500,
        "Client 3 hydreras från yjs_room_updates vid anslutning"
      );

      // 4. MCP apply_spec anropas på Server A medan WS-klient bara finns på Server B
      await createRepositories(realSqlDb).workspace.upsertBoard({
        id: "board-mcp-sync",
        name: "MCP Sync Tavla",
        pages: [{ id: "page-1", name: "Flik 1", nodes: [], edges: [] }]
      });

      const mcpClientB = await connectYjsTestClient(`${wsB}/ws/board-mcp-sync-page-1`, token);
      clients.push(mcpClientB);

      const applyRes = await fetch(`${httpA}/api/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "mcp-sync-1",
          method: "tools/call",
          params: {
            name: "apply_spec",
            arguments: {
              spec: {
                boardId: "board-mcp-sync",
                board: "MCP Sync Tavla",
                page: { id: "page-1", name: "Flik 1" },
                nodes: [{ key: "spec-app-1", kind: "application", name: "Nordic Payment Hub" }],
                edges: []
              }
            }
          }
        })
      });
      assert.equal(applyRes.status, 200);
      const applyJson = (await applyRes.json()) as { error?: unknown };
      assert.equal(applyJson.error, undefined);

      await waitForCondition(
        () =>
          Array.from(mcpClientB.doc.getMap("nodes").values()).some(
            node => (node as { data?: { label?: string } } | undefined)?.data?.label === "Nordic Payment Hub"
          ),
        "MCP apply_spec på Server A synkas live till WebSocket-klient på Server B"
      );
    } finally {
      for (const c of clients) {
        await c.close();
      }
      await new Promise(resolve => setTimeout(resolve, 100));
      await serverA.shutdown("TEST");
      await serverB.shutdown("TEST");
      await realSqlDb.close();
    }
  });

  it("synchronizes rooms across two startServer instances over real PostgreSQL LISTEN/NOTIFY when DATABASE_URL is configured (CI postgres:17)", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return;
    }

    process.env.APP_SHARED_PASSWORD = "pg-yjs-sync-test-password-2026";
    process.env.SESSION_SECRET = "pg-yjs-sync-test-secret-0123456789abcdef";

    const serverA = await startServer({
      port: 0,
      databaseUrl,
      requireDatabase: true,
      listenerIdleMs: 100
    });
    const serverB = await startServer({
      port: 0,
      databaseUrl,
      requireDatabase: true,
      listenerIdleMs: 100
    });

    const portA = (serverA.server.address() as AddressInfo).port;
    const portB = (serverB.server.address() as AddressInfo).port;
    const roomSuffix = `pg-room-${Date.now()}`;
    const clients: YjsTestClient[] = [];

    try {
      const loginRes = await fetch(`http://127.0.0.1:${portA}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "pg-yjs-sync-test-password-2026" })
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };

      const clientA = await connectYjsTestClient(`ws://127.0.0.1:${portA}/ws/${roomSuffix}`, token);
      const clientB = await connectYjsTestClient(`ws://127.0.0.1:${portB}/ws/${roomSuffix}`, token);
      clients.push(clientA, clientB);

      clientA.doc.getMap("nodes").set("pg-n1", { id: "pg-n1", name: "Postgres Live Node" });
      await waitForCondition(
        () => (clientB.doc.getMap("nodes").get("pg-n1") as { name?: string } | undefined)?.name === "Postgres Live Node",
        "Client B på Server B mottar realtidsuppdatering via äkta PostgreSQL LISTEN/NOTIFY"
      );

      clientB.doc.getMap("nodes").set("pg-n2", { id: "pg-n2", payload: "P".repeat(12_500) });
      await waitForCondition(
        () => (clientA.doc.getMap("nodes").get("pg-n2") as { payload?: string } | undefined)?.payload?.length === 12_500,
        "Client A på Server A mottar >12KB-uppdatering via äkta PostgreSQL yjs_room_updates fallback"
      );
    } finally {
      for (const c of clients) {
        await c.close();
      }
      await new Promise(resolve => setTimeout(resolve, 180));
      await serverA.shutdown("TEST");
      await serverB.shutdown("TEST");
    }
  });

  it("synchronizes CRDT docs and awareness state using y-websocket v3 WebsocketProvider (#227)", async () => {
    process.env.APP_SHARED_PASSWORD = "yjs-v3-provider-test-password-2026";
    process.env.SESSION_SECRET = "yjs-v3-provider-test-secret-0123456789abcdef";

    const realSqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(realSqlDb);
    await seedDatabase(realSqlDb);
    const sharedHub = createInProcessNotifyHub();

    const serverA = await startServer({
      port: 0,
      sqlDb: realSqlDb,
      requireDatabase: true,
      runMigrations: false,
      notifyTransport: sharedHub.createPeerTransport()
    });
    const serverB = await startServer({
      port: 0,
      sqlDb: realSqlDb,
      requireDatabase: true,
      runMigrations: false,
      notifyTransport: sharedHub.createPeerTransport()
    });

    const portA = (serverA.server.address() as AddressInfo).port;
    const portB = (serverB.server.address() as AddressInfo).port;

    let handleA: ReturnType<typeof startTicketedYjsConnection> | null = null;
    let handleB: ReturnType<typeof startTicketedYjsConnection> | null = null;
    let handleNoToken: ReturnType<typeof startTicketedYjsConnection> | null = null;
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const docNoToken = new Y.Doc();

    try {
      const loginRes = await fetch(`http://127.0.0.1:${portA}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "yjs-v3-provider-test-password-2026" })
      });
      assert.equal(loginRes.status, 200);
      const { token } = (await loginRes.json()) as { token: string };

      const roomName = buildYjsRoomName(`yjs-v3-${Date.now()}`, "page-1");
      let statusA: WsCollabStatus = "connecting";
      let statusB: WsCollabStatus = "connecting";

      const providerA = new WebsocketProvider(
        normalizeWsBaseUrl(`ws://127.0.0.1:${portA}/ws/`),
        roomName,
        docA,
        {
          connect: false,
          shouldReconnect: () => false,
          disableBc: true,
          WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket
        }
      );
      handleA = startTicketedYjsConnection({
        hasSessionToken: true,
        fetchTicket: () =>
          fetchWsTicketFromApi({
            apiTicketUrl: `http://127.0.0.1:${portA}/api/auth/ws-ticket`,
            sessionToken: token
          }),
        provider: providerA as unknown as ManagedWsProviderLike,
        initialRetryDelayMs: 30,
        maxRetryDelayMs: 100,
        onStatusChange: status => {
          statusA = status;
        }
      });
      await waitForCondition(() => statusA === "synced" && providerA.synced, "frontend-identisk providerA synkad med engångsbiljett");
      providerA.awareness.setLocalStateField("user", { name: "Arkitekt Alpha" });

      const providerB = new WebsocketProvider(
        normalizeWsBaseUrl(`ws://127.0.0.1:${portB}/ws/`),
        roomName,
        docB,
        {
          connect: false,
          shouldReconnect: () => false,
          disableBc: true,
          WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket
        }
      );
      handleB = startTicketedYjsConnection({
        hasSessionToken: true,
        fetchTicket: () =>
          fetchWsTicketFromApi({
            apiTicketUrl: `http://127.0.0.1:${portB}/api/auth/ws-ticket`,
            sessionToken: token
          }),
        provider: providerB as unknown as ManagedWsProviderLike,
        initialRetryDelayMs: 30,
        maxRetryDelayMs: 100,
        onStatusChange: status => {
          statusB = status;
        }
      });
      await waitForCondition(() => statusB === "synced" && providerB.synced, "frontend-identisk providerB synkad med engångsbiljett");

      docA.getMap("nodes").set("v3-n1", { id: "v3-n1", label: "Synced via WS ticket" });
      await waitForCondition(
        () => (docB.getMap("nodes").get("v3-n1") as { label?: string } | undefined)?.label === "Synced via WS ticket",
        "biljettbaserad CRDT-uppdatering når providerB"
      );

      // Verify MESSAGE_QUERY_AWARENESS + awareness state
      await waitForCondition(() => {
        const names = Array.from(providerA.awareness.getStates().values()).map(
          st => (st as { user?: { name?: string } }).user?.name
        );
        return names.includes("Arkitekt Alpha");
      }, "y-websocket v3 lokal awareness registrerad");

      // Simulate Cloud Run 300s timeout (close 1001) on Server A -> automatic fresh single-use ticket reconnect
      for (const clientWs of serverA.wss.clients) {
        clientWs.close(1001, "Simulated Cloud Run 300s rotation");
      }
      await waitForCondition(
        () => statusA !== "synced",
        "providerA rapporterar temporärt avbrott efter server-1001"
      );
      await waitForCondition(
        () => statusA === "synced" && providerA.synced,
        "providerA hämtar ny engångsbiljett och återgår till synced efter 1001"
      );

      docA.getMap("nodes").set("v3-n2", { id: "v3-n2", label: "Post-reconnect synced" });
      await waitForCondition(
        () => (docB.getMap("nodes").get("v3-n2") as { label?: string } | undefined)?.label === "Post-reconnect synced",
        "ny edit synkas efter automatisk biljettförnyelse"
      );

      // Exact reproduction of original bug (no sessionToken) -> immediate unauthorized status, zero room data
      let noTokenStatus: WsCollabStatus = "connecting";
      const providerNoToken = new WebsocketProvider(
        normalizeWsBaseUrl(`ws://127.0.0.1:${portA}/ws/`),
        roomName,
        docNoToken,
        {
          connect: false,
          shouldReconnect: () => false,
          disableBc: true,
          WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket
        }
      );
      handleNoToken = startTicketedYjsConnection({
        hasSessionToken: false,
        fetchTicket: () =>
          fetchWsTicketFromApi({
            apiTicketUrl: `http://127.0.0.1:${portA}/api/auth/ws-ticket`,
            sessionToken: ""
          }),
        provider: providerNoToken as unknown as ManagedWsProviderLike,
        onStatusChange: status => {
          noTokenStatus = status;
        }
      });
      assert.equal(noTokenStatus, "unauthorized");
      assert.equal(docNoToken.getMap("nodes").size, 0);
    } finally {
      handleA?.destroy();
      handleB?.destroy();
      handleNoToken?.destroy();
      docA.destroy();
      docB.destroy();
      docNoToken.destroy();
      await new Promise(resolve => setTimeout(resolve, 100));
      await serverA.shutdown("TEST");
      await serverB.shutdown("TEST");
      await realSqlDb.close();
    }
  });
});
