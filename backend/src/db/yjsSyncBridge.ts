import crypto from "crypto";
import { Client as PgClient } from "pg";
import * as Y from "yjs";
import type { SqlDatabase, SqlExecutor } from "./database";
import { INITIAL_REPLAY_ORIGIN, normalizeYjsRoomKey } from "./yjsWsRoomManager";

const YJS_SYNC_CHANNEL = "yjs_room_sync";
const MAX_INLINE_NOTIFY_BASE64_CHARS = 5_500;
const ROOM_COMPACTION_ROW_THRESHOLD = 120;

export interface YjsSyncNotificationEnvelope {
  v: 1;
  roomKey: string;
  instanceId: string;
  seq: number;
  inlineBase64?: string;
}

export interface YjsNotifyTransport {
  publish: (payloadJson: string) => Promise<void>;
  subscribe: (onPayload: (payloadJson: string) => void, onDisconnect?: () => void) => Promise<void>;
  unsubscribe: () => Promise<void>;
  close: () => Promise<void>;
}

export interface YjsSyncBridgeOptions {
  sqlDb?: SqlDatabase;
  transport?: YjsNotifyTransport;
  instanceId?: string;
  listenerIdleMs?: number;
  onRemoteUpdate?: (roomKey: string, update: Uint8Array) => void | Promise<void>;
}

export interface YjsSyncBridge {
  readonly instanceId: string;
  readonly isListening: () => boolean;
  setOnRemoteUpdate: (handler: (roomKey: string, update: Uint8Array) => void | Promise<void>) => void;
  hydrateRoom: (roomKey: string, doc: Y.Doc) => Promise<void>;
  recordAndPublishLocalUpdate: (
    roomKey: string,
    update: Uint8Array,
    encodeFullState?: () => Uint8Array
  ) => Promise<void>;
  onActiveConnectionsChanged: (activeConnections: number) => void;
  ensureListening: () => Promise<void>;
  close: () => Promise<void>;
}

interface StoredYjsUpdateRow extends Record<string, unknown> {
  seq: number | string;
  update_bytes: Uint8Array | Buffer | string;
}

interface InsertedSeqRow extends Record<string, unknown> {
  seq: number | string;
}

interface CountRow extends Record<string, unknown> {
  cnt: number | string;
}

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) {
    return new Uint8Array(raw);
  }
  if (typeof raw === "string") {
    if (raw.startsWith("\\x")) {
      return new Uint8Array(Buffer.from(raw.slice(2), "hex"));
    }
    return new Uint8Array(Buffer.from(raw, "base64"));
  }
  throw new Error("Oväntat format för BYTEA i yjs_room_updates.");
}

/**
 * Skapar en PostgreSQL-transport för Yjs-synkronisering via LISTEN/NOTIFY.
 * Delar sqlDb-pool för NOTIFY och öppnar en dedikerad pg.Client endast vid aktiv WebSocket-närvaro (Neon scale-to-zero).
 */
export function createPgNotifyTransport(options: {
  connectionString: string;
  sqlDb: SqlDatabase;
}): YjsNotifyTransport {
  let listenerClient: PgClient | null = null;
  let intentionalUnsubscribe = false;

  async function publish(payloadJson: string): Promise<void> {
    await options.sqlDb.query("SELECT pg_notify('yjs_room_sync', $1)", [payloadJson]);
  }

  async function subscribe(
    onPayload: (payloadJson: string) => void,
    onDisconnect?: () => void
  ): Promise<void> {
    if (listenerClient) {
      return;
    }

    intentionalUnsubscribe = false;
    const client = new PgClient({ connectionString: options.connectionString });
    listenerClient = client;

    client.on("error", (err: Error) => {
      console.warn(`[YJS PG LISTEN] Listener client warning: ${err.message.replace(/[\r\n]/g, " ")}`);
      if (listenerClient === client) {
        listenerClient = null;
      }
      if (!intentionalUnsubscribe) {
        onDisconnect?.();
      }
    });

    client.on("end", () => {
      if (listenerClient === client) {
        listenerClient = null;
      }
      if (!intentionalUnsubscribe) {
        onDisconnect?.();
      }
    });

    client.on("notification", msg => {
      if (msg.channel === YJS_SYNC_CHANNEL && typeof msg.payload === "string") {
        onPayload(msg.payload);
      }
    });

    await client.connect();
    await client.query("LISTEN yjs_room_sync");
  }

  async function unsubscribe(): Promise<void> {
    const client = listenerClient;
    if (!client) return;
    listenerClient = null;
    intentionalUnsubscribe = true;
    try {
      await client.query("UNLISTEN yjs_room_sync");
    } catch {
      // Ignorera om klienten redan stängts
    }
    try {
      await client.end();
    } catch {
      // Ignorera stängningsfel
    }
  }

  return {
    publish,
    subscribe,
    unsubscribe,
    close: unsubscribe
  };
}

/**
 * Skapar en intern minnesbaserad pub/sub-hubb för multi-instans-tester mot t.ex. PGlite
 * som utövar exakt samma JSON-protokoll, 8 KB-fallback och loop-skydd som PostgreSQL NOTIFY.
 */
export function createInProcessNotifyHub(): {
  createPeerTransport: () => YjsNotifyTransport;
} {
  const subscribers = new Set<(payloadJson: string) => void>();

  return {
    createPeerTransport(): YjsNotifyTransport {
      let ownCallback: ((payloadJson: string) => void) | null = null;

      return {
        async publish(payloadJson: string): Promise<void> {
          const snapshot = Array.from(subscribers);
          for (const cb of snapshot) {
            queueMicrotask(() => cb(payloadJson));
          }
        },
        async subscribe(onPayload: (payloadJson: string) => void): Promise<void> {
          if (ownCallback) {
            subscribers.delete(ownCallback);
          }
          ownCallback = onPayload;
          subscribers.add(onPayload);
        },
        async unsubscribe(): Promise<void> {
          if (ownCallback) {
            subscribers.delete(ownCallback);
            ownCallback = null;
          }
        },
        async close(): Promise<void> {
          if (ownCallback) {
            subscribers.delete(ownCallback);
            ownCallback = null;
          }
        }
      };
    }
  };
}

/**
 * Brygga mellan YjsWsRoomManager, tabellen `yjs_room_updates` och PostgreSQL LISTEN/NOTIFY (ADR 0005).
 */
export function createYjsSyncBridge(options: YjsSyncBridgeOptions): YjsSyncBridge {
  const instanceId = options.instanceId ?? crypto.randomUUID();
  const listenerIdleMs = options.listenerIdleMs ?? 5_000;
  const sqlDb = options.sqlDb;
  const transport = options.transport;

  let onRemoteUpdateHandler = options.onRemoteUpdate;
  let activeConnectionsCount = 0;
  let listening = false;
  let subscribeInFlight: Promise<void> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const lastAppliedSeqByRoom = new Map<string, number>();
  const writeQueuesByRoom = new Map<string, Promise<void>>();
  const localUpdatesSinceCompaction = new Map<string, number>();

  function clearIdleTimer(): void {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function clearReconnectTimer(): void {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  async function processRemoteEnvelope(rawPayload: string): Promise<void> {
    if (closed) return;

    let envelope: Partial<YjsSyncNotificationEnvelope>;
    try {
      envelope = JSON.parse(rawPayload) as Partial<YjsSyncNotificationEnvelope>;
    } catch {
      return;
    }

    if (
      envelope.v !== 1 ||
      typeof envelope.roomKey !== "string" ||
      typeof envelope.instanceId !== "string" ||
      typeof envelope.seq !== "number"
    ) {
      return;
    }

    if (envelope.instanceId === instanceId) {
      return;
    }

    const roomKey = normalizeYjsRoomKey(envelope.roomKey);
    const prevSeq = lastAppliedSeqByRoom.get(roomKey) ?? 0;
    if (envelope.seq <= prevSeq) {
      return;
    }

    if (typeof envelope.inlineBase64 === "string" && envelope.seq === prevSeq + 1) {
      lastAppliedSeqByRoom.set(roomKey, envelope.seq);
      const bytes = new Uint8Array(Buffer.from(envelope.inlineBase64, "base64"));
      await onRemoteUpdateHandler?.(roomKey, bytes);
      return;
    }

    if (!sqlDb) {
      if (typeof envelope.inlineBase64 === "string") {
        lastAppliedSeqByRoom.set(roomKey, envelope.seq);
        await onRemoteUpdateHandler?.(roomKey, new Uint8Array(Buffer.from(envelope.inlineBase64, "base64")));
      }
      return;
    }

    const rowsRes = await sqlDb.query<StoredYjsUpdateRow>(
      `SELECT seq, update_bytes
       FROM yjs_room_updates
       WHERE room_key = $1 AND seq > $2
       ORDER BY seq ASC`,
      [roomKey, prevSeq]
    );

    for (const row of rowsRes.rows) {
      const seqNum = Number(row.seq);
      const currentLast = lastAppliedSeqByRoom.get(roomKey) ?? 0;
      if (seqNum <= currentLast) continue;
      lastAppliedSeqByRoom.set(roomKey, seqNum);
      await onRemoteUpdateHandler?.(roomKey, toUint8Array(row.update_bytes));
    }
  }

  function handleTransportDisconnect(): void {
    listening = false;
    if (closed || activeConnectionsCount <= 0 || reconnectTimer) {
      return;
    }
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed && activeConnectionsCount > 0) {
        void ensureListening();
      }
    }, 1_000);
    reconnectTimer.unref();
  }

  async function ensureListening(): Promise<void> {
    if (closed || !transport) return;
    clearIdleTimer();
    clearReconnectTimer();
    if (listening) return;
    if (subscribeInFlight) {
      await subscribeInFlight;
      return;
    }

    subscribeInFlight = (async () => {
      try {
        await transport.subscribe(
          payloadJson => {
            void processRemoteEnvelope(payloadJson).catch(err => {
              const msg = err instanceof Error ? err.message : String(err);
              console.warn(`[YJS SYNC] Remote apply error: ${msg}`);
            });
          },
          handleTransportDisconnect
        );
        listening = true;
      } catch (err: unknown) {
        listening = false;
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[YJS SYNC] Subscribe failed: ${msg}`);
      } finally {
        subscribeInFlight = null;
      }
    })();

    await subscribeInFlight;
  }

  async function stopListeningNow(): Promise<void> {
    clearIdleTimer();
    clearReconnectTimer();
    if (!transport) return;
    listening = false;
    try {
      await transport.unsubscribe();
    } catch {
      // Ignorera fel vid nedstängning av lyssnare
    }
  }

  function onActiveConnectionsChanged(count: number): void {
    activeConnectionsCount = Math.max(0, count);
    if (closed || !transport) return;

    if (activeConnectionsCount > 0) {
      void ensureListening();
    } else if (listening && !idleTimer) {
      idleTimer = setTimeout(() => {
        idleTimer = null;
        if (activeConnectionsCount === 0 && !closed) {
          void stopListeningNow();
        }
      }, listenerIdleMs);
      idleTimer.unref();
    }
  }

  async function hydrateRoom(rawKey: string, doc: Y.Doc): Promise<void> {
    if (closed || !sqlDb) return;
    const roomKey = normalizeYjsRoomKey(rawKey);
    if (activeConnectionsCount > 0) {
      await ensureListening();
    }

    const res = await sqlDb.query<StoredYjsUpdateRow>(
      `SELECT seq, update_bytes
       FROM yjs_room_updates
       WHERE room_key = $1
       ORDER BY seq ASC`,
      [roomKey]
    );

    if (res.rows.length === 0) return;

    doc.transact(() => {
      for (const row of res.rows) {
        Y.applyUpdate(doc, toUint8Array(row.update_bytes), INITIAL_REPLAY_ORIGIN);
        lastAppliedSeqByRoom.set(roomKey, Number(row.seq));
      }
    }, INITIAL_REPLAY_ORIGIN);
  }

  async function resolveRoomBoardAndPage(
    executor: SqlExecutor,
    roomKey: string
  ): Promise<{ boardId: string | null; pageId: string | null }> {
    const res = await executor.query<{ board_id: string; id: string }>(
      "SELECT board_id, id FROM board_pages WHERE (board_id || '-' || id) = $1 LIMIT 1",
      [roomKey]
    );
    const match = res.rows[0];
    return match ? { boardId: match.board_id, pageId: match.id } : { boardId: null, pageId: null };
  }

  async function maybeCompactRoom(roomKey: string, upToSeq: number, mergedState: Uint8Array): Promise<void> {
    if (!sqlDb || closed) return;
    const countRes = await sqlDb.query<CountRow>(
      "SELECT COUNT(*)::int AS cnt FROM yjs_room_updates WHERE room_key = $1 AND seq <= $2",
      [roomKey, upToSeq]
    );
    const count = Number(countRes.rows[0]?.cnt ?? 0);
    if (count < ROOM_COMPACTION_ROW_THRESHOLD) {
      return;
    }

    await sqlDb.withTransaction(async tx => {
      const linked = await resolveRoomBoardAndPage(tx, roomKey);
      await tx.query(
        "DELETE FROM yjs_room_updates WHERE room_key = $1 AND seq <= $2",
        [roomKey, upToSeq]
      );
      await tx.query(
        "INSERT INTO yjs_room_updates (room_key, board_id, page_id, instance_id, update_bytes) VALUES ($1, $2, $3, $4, $5)",
        [roomKey, linked.boardId, linked.pageId, instanceId, Buffer.from(mergedState)]
      );
    });
  }

  function recordAndPublishLocalUpdate(
    rawKey: string,
    update: Uint8Array,
    encodeFullState?: () => Uint8Array
  ): Promise<void> {
    if (closed) return Promise.resolve();
    const roomKey = normalizeYjsRoomKey(rawKey);
    const updateCopy = new Uint8Array(update);

    const prevQueue = writeQueuesByRoom.get(roomKey) ?? Promise.resolve();
    const nextQueue = prevQueue
      .catch(() => {})
      .then(async () => {
        if (closed) return;

        let seq = (lastAppliedSeqByRoom.get(roomKey) ?? 0) + 1;
        if (sqlDb) {
          const linked = await resolveRoomBoardAndPage(sqlDb, roomKey);
          const insertRes = await sqlDb.query<InsertedSeqRow>(
            `INSERT INTO yjs_room_updates (room_key, board_id, page_id, instance_id, update_bytes)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING seq`,
            [roomKey, linked.boardId, linked.pageId, instanceId, Buffer.from(updateCopy)]
          );
          if (insertRes.rows[0]) {
            seq = Number(insertRes.rows[0].seq);
          }
        }
        lastAppliedSeqByRoom.set(roomKey, seq);

        if (transport) {
          const base64 = Buffer.from(updateCopy).toString("base64");
          const envelope: YjsSyncNotificationEnvelope =
            base64.length <= MAX_INLINE_NOTIFY_BASE64_CHARS
              ? { v: 1, roomKey, instanceId, seq, inlineBase64: base64 }
              : { v: 1, roomKey, instanceId, seq };
          await transport.publish(JSON.stringify(envelope));
        }

        const updatesSeen = (localUpdatesSinceCompaction.get(roomKey) ?? 0) + 1;
        localUpdatesSinceCompaction.set(roomKey, updatesSeen);
        if (encodeFullState && updatesSeen >= ROOM_COMPACTION_ROW_THRESHOLD) {
          localUpdatesSinceCompaction.set(roomKey, 0);
          await maybeCompactRoom(roomKey, seq, encodeFullState());
        }
      })
      .catch(err => {
        const msg = err instanceof Error ? err.message : String(err);
        if (!closed) {
          console.warn(`[YJS SYNC] Local persist/publish warning for '${roomKey}': ${msg}`);
        }
      });

    writeQueuesByRoom.set(roomKey, nextQueue);
    return nextQueue;
  }

  async function close(): Promise<void> {
    closed = true;
    clearIdleTimer();
    clearReconnectTimer();
    await Promise.allSettled(Array.from(writeQueuesByRoom.values()));
    if (transport) {
      await transport.close();
    }
    listening = false;
  }

  return {
    instanceId,
    isListening: () => listening,
    setOnRemoteUpdate(handler) {
      onRemoteUpdateHandler = handler;
    },
    hydrateRoom,
    recordAndPublishLocalUpdate,
    onActiveConnectionsChanged,
    ensureListening,
    close
  };
}
