import type { IncomingMessage } from "http";
import type WebSocket from "ws";
import * as Y from "yjs";
import type { CanvasEdgeRecord, CanvasNodeRecord } from "../types/coreTypes";

interface EncoderLike {
  readonly __encoderBrand?: never;
}

interface DecoderLike {
  readonly __decoderBrand?: never;
}

interface EncodingModule {
  createEncoder: () => EncoderLike;
  writeVarUint: (encoder: EncoderLike, num: number) => void;
  writeVarUint8Array: (encoder: EncoderLike, buf: Uint8Array) => void;
  length: (encoder: EncoderLike) => number;
  toUint8Array: (encoder: EncoderLike) => Uint8Array;
}

interface DecodingModule {
  createDecoder: (buf: Uint8Array) => DecoderLike;
  readVarUint: (decoder: DecoderLike) => number;
  readVarUint8Array: (decoder: DecoderLike) => Uint8Array;
}

interface SyncProtocolModule {
  messageYjsSyncStep1: number;
  writeSyncStep1: (encoder: EncoderLike, doc: Y.Doc) => void;
  readSyncStep1: (decoder: DecoderLike, encoder: EncoderLike, doc: Y.Doc) => void;
  readSyncMessage: (
    decoder: DecoderLike,
    encoder: EncoderLike,
    doc: Y.Doc,
    transactionOrigin: unknown
  ) => number;
  writeUpdate: (encoder: EncoderLike, update: Uint8Array) => void;
}

interface AwarenessChangeEvent {
  added: number[];
  updated: number[];
  removed: number[];
}

interface AwarenessInstance {
  setLocalState: (state: null | Record<string, unknown>) => void;
  getStates: () => Map<number, Record<string, unknown>>;
  on: (
    event: "update",
    handler: (changes: AwarenessChangeEvent, origin: unknown) => void
  ) => void;
  destroy: () => void;
}

interface AwarenessProtocolModule {
  Awareness: new (doc: Y.Doc) => AwarenessInstance;
  encodeAwarenessUpdate: (awareness: AwarenessInstance, clients: number[]) => Uint8Array;
  applyAwarenessUpdate: (awareness: AwarenessInstance, update: Uint8Array, origin: unknown) => void;
  removeAwarenessStates: (awareness: AwarenessInstance, clients: number[], origin: unknown) => void;
}

const encoding = require("lib0/dist/encoding.cjs") as EncodingModule;
const decoding = require("lib0/dist/decoding.cjs") as DecodingModule;
const syncProtocol = require("y-protocols/dist/sync.cjs") as SyncProtocolModule;
const awarenessProtocol = require("y-protocols/dist/awareness.cjs") as AwarenessProtocolModule;

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;
const WS_CONNECTING = 0;
const WS_OPEN = 1;
const PING_INTERVAL_MS = 30_000;

export const REMOTE_SYNC_ORIGIN = Symbol("yjs-remote-sync");
export const INITIAL_REPLAY_ORIGIN = Symbol("yjs-initial-replay");

interface ManagedYDoc {
  roomKey: string;
  doc: Y.Doc;
  awareness: AwarenessInstance;
  conns: Map<WebSocket, Set<number>>;
  initPromise: Promise<void>;
}

export interface YjsWsRoomManagerOptions {
  gc?: boolean;
  onRoomInit?: (roomKey: string, doc: Y.Doc) => Promise<void>;
  onLocalUpdate?: (
    roomKey: string,
    update: Uint8Array,
    origin: unknown,
    encodeFullState: () => Uint8Array
  ) => void;
  onActiveConnectionsChanged?: (activeConnections: number) => void;
}

export interface YjsConnectionOptions {
  canWrite?: boolean;
}

export interface YjsWsRoomManager {
  readonly docs: Map<string, Y.Doc>;
  handleConnection: (
    ws: WebSocket,
    req: IncomingMessage,
    overrideRoomKey?: string,
    connOptions?: YjsConnectionOptions
  ) => void;
  applyRemoteUpdate: (roomKey: string, update: Uint8Array) => Promise<void>;
  applyPageSnapshot: (
    roomKey: string,
    nodes: CanvasNodeRecord[],
    edges: CanvasEdgeRecord[]
  ) => Promise<void>;
  getActiveConnectionsCount: () => number;
  close: () => void;
}

export function normalizeYjsRoomKey(rawPathOrKey: string): string {
  const qIdx = rawPathOrKey.indexOf("?");
  let cleaned = (qIdx >= 0 ? rawPathOrKey.slice(0, qIdx) : rawPathOrKey).trim();
  while (cleaned.startsWith("/")) {
    cleaned = cleaned.slice(1);
  }
  while (cleaned.endsWith("/")) {
    cleaned = cleaned.slice(0, -1);
  }
  if (cleaned.startsWith("ws/")) {
    cleaned = cleaned.slice(3);
  }
  return cleaned || "default";
}

/**
 * Instans-isolerad Yjs WebSocket-rumshanterare (ersätter y-websocket/bin/utils globala singleton).
 * Stödjer hydrering vid rumstart, loop-fri fjärrsynk via LISTEN/NOTIFY och ren timerstädning.
 */
export function createYjsWsRoomManager(options: YjsWsRoomManagerOptions = {}): YjsWsRoomManager {
  const gc = options.gc ?? true;
  const managedRooms = new Map<string, ManagedYDoc>();
  const rawDocsView = new Map<string, Y.Doc>();
  const pingIntervals = new Set<ReturnType<typeof setInterval>>();
  let activeConnectionsCount = 0;
  let closed = false;

  function sendBytes(room: ManagedYDoc, conn: WebSocket, payload: Uint8Array): void {
    if (conn.readyState !== WS_CONNECTING && conn.readyState !== WS_OPEN) {
      closeConnection(room, conn);
      return;
    }
    try {
      conn.send(payload, err => {
        if (err != null) {
          closeConnection(room, conn);
        }
      });
    } catch {
      closeConnection(room, conn);
    }
  }

  function closeConnection(room: ManagedYDoc, conn: WebSocket): void {
    if (room.conns.has(conn)) {
      const controlledIds = room.conns.get(conn);
      room.conns.delete(conn);
      activeConnectionsCount = Math.max(0, activeConnectionsCount - 1);
      if (controlledIds && controlledIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(room.awareness, Array.from(controlledIds), null);
      }
      options.onActiveConnectionsChanged?.(activeConnectionsCount);
    }
    try {
      if (conn.readyState === WS_CONNECTING || conn.readyState === WS_OPEN) {
        conn.close();
      }
    } catch {
      // Anslutning redan stängd
    }
  }

  function handleProtocolMessage(
    room: ManagedYDoc,
    conn: WebSocket,
    rawMessage: Uint8Array,
    canWrite: boolean
  ): void {
    try {
      const encoder = encoding.createEncoder();
      const decoder = decoding.createDecoder(rawMessage);
      const messageType = decoding.readVarUint(decoder);

      if (messageType === MESSAGE_SYNC) {
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        if (canWrite) {
          syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn);
        } else {
          // Skrivskyddade anslutningar (enbart studio.read) får be om serverns tillstånd (SyncStep1),
          // men inkommande SyncStep2 och Update ignoreras utan att mutera room.doc (ADR 0028).
          const syncSubtype = decoding.readVarUint(decoder);
          if (syncSubtype === syncProtocol.messageYjsSyncStep1) {
            syncProtocol.readSyncStep1(decoder, encoder, room.doc);
          }
        }
        if (encoding.length(encoder) > 1) {
          sendBytes(room, conn, encoding.toUint8Array(encoder));
        }
      } else if (messageType === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          room.awareness,
          decoding.readVarUint8Array(decoder),
          conn
        );
      } else if (messageType === MESSAGE_QUERY_AWARENESS) {
        const awarenessEncoder = encoding.createEncoder();
        encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          awarenessEncoder,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(room.awareness.getStates().keys()))
        );
        sendBytes(room, conn, encoding.toUint8Array(awarenessEncoder));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[YJS ROOM] Message decode/apply error in room '${room.roomKey}': ${msg}`);
    }
  }

  function getOrCreateManagedRoom(rawKey: string): ManagedYDoc {
    const roomKey = normalizeYjsRoomKey(rawKey);
    const existing = managedRooms.get(roomKey);
    if (existing) {
      return existing;
    }

    const doc = new Y.Doc({ gc });
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalState(null);

    const room: ManagedYDoc = {
      roomKey,
      doc,
      awareness,
      conns: new Map(),
      initPromise: Promise.resolve()
    };

    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === INITIAL_REPLAY_ORIGIN) {
        return;
      }

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const msg = encoding.toUint8Array(encoder);
      room.conns.forEach((_ids, conn) => {
        sendBytes(room, conn, msg);
      });

      if (origin !== REMOTE_SYNC_ORIGIN) {
        options.onLocalUpdate?.(roomKey, update, origin, () => Y.encodeStateAsUpdate(doc));
      }
    });

    awareness.on("update", ({ added, updated, removed }, origin) => {
      const changedClients = added.concat(updated, removed);
      if (origin && typeof origin === "object" && room.conns.has(origin as WebSocket)) {
        const controlledIds = room.conns.get(origin as WebSocket);
        if (controlledIds) {
          added.forEach(clientId => controlledIds.add(clientId));
          removed.forEach(clientId => controlledIds.delete(clientId));
        }
      }

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
      );
      const buff = encoding.toUint8Array(encoder);
      room.conns.forEach((_ids, conn) => {
        sendBytes(room, conn, buff);
      });
    });

    if (options.onRoomInit) {
      room.initPromise = options.onRoomInit(roomKey, doc).catch(err => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[YJS ROOM] Room init warning for '${roomKey}': ${msg}`);
      });
    }

    managedRooms.set(roomKey, room);
    rawDocsView.set(roomKey, doc);
    return room;
  }

  function handleConnection(
    ws: WebSocket,
    req: IncomingMessage,
    overrideRoomKey?: string,
    connOptions: YjsConnectionOptions = {}
  ): void {
    if (closed) {
      ws.close(1001, "Server shutting down");
      return;
    }

    const canWrite = connOptions.canWrite !== false;
    ws.binaryType = "arraybuffer";
    const roomKey = normalizeYjsRoomKey(overrideRoomKey ?? (req.url || "default"));
    activeConnectionsCount += 1;
    options.onActiveConnectionsChanged?.(activeConnectionsCount);
    const room = getOrCreateManagedRoom(roomKey);

    room.conns.set(ws, new Set());

    let initialized = false;
    const pendingMessages: Uint8Array[] = [];

    ws.on("message", (raw: Buffer | ArrayBuffer | Buffer[]) => {
      const data =
        raw instanceof ArrayBuffer
          ? new Uint8Array(raw)
          : Array.isArray(raw)
          ? new Uint8Array(Buffer.concat(raw))
          : new Uint8Array(raw);
      if (!initialized) {
        pendingMessages.push(data);
        return;
      }
      handleProtocolMessage(room, ws, data, canWrite);
    });

    let pongReceived = true;
    const pingTimer = setInterval(() => {
      if (!pongReceived) {
        if (room.conns.has(ws)) {
          closeConnection(room, ws);
        }
        clearInterval(pingTimer);
        pingIntervals.delete(pingTimer);
        return;
      }
      if (room.conns.has(ws)) {
        pongReceived = false;
        try {
          ws.ping();
        } catch {
          closeConnection(room, ws);
          clearInterval(pingTimer);
          pingIntervals.delete(pingTimer);
        }
      }
    }, PING_INTERVAL_MS);
    pingTimer.unref();
    pingIntervals.add(pingTimer);

    ws.on("close", () => {
      closeConnection(room, ws);
      clearInterval(pingTimer);
      pingIntervals.delete(pingTimer);
    });

    ws.on("pong", () => {
      pongReceived = true;
    });

    void room.initPromise.then(() => {
      if (closed || !room.conns.has(ws)) {
        return;
      }

      const syncEncoder = encoding.createEncoder();
      encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(syncEncoder, room.doc);
      sendBytes(room, ws, encoding.toUint8Array(syncEncoder));

      const awarenessStates = room.awareness.getStates();
      if (awarenessStates.size > 0) {
        const awEncoder = encoding.createEncoder();
        encoding.writeVarUint(awEncoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          awEncoder,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(awarenessStates.keys()))
        );
        sendBytes(room, ws, encoding.toUint8Array(awEncoder));
      }

      initialized = true;
      for (const buffered of pendingMessages) {
        handleProtocolMessage(room, ws, buffered, canWrite);
      }
      pendingMessages.length = 0;
    });
  }

  async function applyRemoteUpdate(rawKey: string, update: Uint8Array): Promise<void> {
    if (closed) return;
    const roomKey = normalizeYjsRoomKey(rawKey);
    const room = managedRooms.get(roomKey);
    if (!room) {
      return;
    }
    await room.initPromise;
    if (closed || !managedRooms.has(roomKey)) {
      return;
    }
    Y.applyUpdate(room.doc, update, REMOTE_SYNC_ORIGIN);
  }

  async function applyPageSnapshot(
    rawKey: string,
    nodes: CanvasNodeRecord[],
    edges: CanvasEdgeRecord[]
  ): Promise<void> {
    if (closed) return;
    const room = getOrCreateManagedRoom(rawKey);
    await room.initPromise;
    if (closed) return;

    const ynodes = room.doc.getMap("nodes");
    const yedges = room.doc.getMap("edges");
    room.doc.transact(() => {
      Array.from(ynodes.keys()).forEach(k => ynodes.delete(k));
      Array.from(yedges.keys()).forEach(k => yedges.delete(k));
      for (const node of nodes || []) {
        if (node && node.id) {
          ynodes.set(node.id, node);
        }
      }
      for (const edge of edges || []) {
        if (edge && edge.id) {
          yedges.set(edge.id, edge);
        }
      }
    }, "mcp-spec-builder");
  }

  function close(): void {
    closed = true;
    for (const timer of pingIntervals) {
      clearInterval(timer);
    }
    pingIntervals.clear();
    for (const room of managedRooms.values()) {
      for (const conn of Array.from(room.conns.keys())) {
        closeConnection(room, conn);
      }
      room.awareness.destroy();
      room.doc.destroy();
    }
    managedRooms.clear();
    rawDocsView.clear();
    activeConnectionsCount = 0;
  }

  return {
    docs: rawDocsView,
    handleConnection,
    applyRemoteUpdate,
    applyPageSnapshot,
    getActiveConnectionsCount: () => activeConnectionsCount,
    close
  };
}
