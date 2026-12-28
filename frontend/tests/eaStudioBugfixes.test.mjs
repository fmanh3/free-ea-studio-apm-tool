import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as syncProtocol from "y-protocols/sync";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, "..");

const viteServer = await createServer({
  root: FRONTEND_ROOT,
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
  logLevel: "error"
});

after(async () => {
  await viteServer.close();
});

const GLOBAL_DOM_KEYS = [
  "window",
  "document",
  "navigator",
  "location",
  "localStorage",
  "HTMLElement",
  "SVGElement",
  "Element",
  "Node",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "ResizeObserver",
  "DOMMatrixReadOnly",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "getComputedStyle",
  "matchMedia",
  "alert",
  "confirm",
  "prompt",
  "fetch",
  "WebSocket",
  "IS_REACT_ACT_ENVIRONMENT"
];

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function encodeYjsSyncStep2(serverDoc) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  syncProtocol.writeSyncStep2(encoder, serverDoc);
  return encoding.toUint8Array(encoder);
}

function encodeServerSyncStep1(serverDoc) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  syncProtocol.writeSyncStep1(encoder, serverDoc);
  return encoding.toUint8Array(encoder);
}

async function flushUi(ms = 25) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(data);
}

function makeRoomYDoc(nodes = [], edges = []) {
  const doc = new Y.Doc();
  const ynodes = doc.getMap("nodes");
  const yedges = doc.getMap("edges");
  for (const n of nodes) ynodes.set(n.id, n);
  for (const e of edges) yedges.set(e.id, e);
  return doc;
}

function createRoomSimulator({ deferredRooms = new Set() } = {}) {
  const serverRooms = new Map();
  const pendingReplies = new Map();
  const socketsByRoom = new Map();

  const ensureRoomDoc = roomName => {
    let doc = serverRooms.get(roomName);
    if (!doc) {
      doc = new Y.Doc();
      serverRooms.set(roomName, doc);
    }
    return doc;
  };

  const extractRoomName = wsUrl => {
    const parsed = new URL(wsUrl);
    return decodeURIComponent(parsed.pathname.replace(/^\/ws\/?/, ""));
  };

  const wsHandler = {
    onConnect(ws) {
      const roomName = extractRoomName(ws.url);
      const doc = ensureRoomDoc(roomName);
      const list = socketsByRoom.get(roomName) || [];
      list.push(ws);
      socketsByRoom.set(roomName, list);
      ws.triggerOpen();
      if (!deferredRooms.has(roomName)) {
        ws.triggerMessage(encodeServerSyncStep1(doc));
      }
    },
    onSend(ws, rawData) {
      const roomName = extractRoomName(ws.url);
      const doc = ensureRoomDoc(roomName);
      const bytes = toUint8Array(rawData);
      const decoder = decoding.createDecoder(bytes);
      const msgType = decoding.readVarUint(decoder);
      if (msgType !== 0) return;

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, 0);
      const syncMessageType = syncProtocol.readSyncMessage(decoder, encoder, doc, "client");
      const reply = encoding.toUint8Array(encoder);

      if (reply.length > 1) {
        if (syncMessageType === syncProtocol.messageYjsSyncStep1 && deferredRooms.has(roomName)) {
          const queue = pendingReplies.get(roomName) || [];
          queue.push({ ws, reply });
          pendingReplies.set(roomName, queue);
        } else {
          ws.triggerMessage(reply);
        }
      }
    }
  };

  const flushRoomSync = roomName => {
    deferredRooms.delete(roomName);
    const doc = ensureRoomDoc(roomName);
    const queue = pendingReplies.get(roomName) || [];
    pendingReplies.delete(roomName);
    for (const item of queue) {
      item.ws.triggerMessage(item.reply);
    }
    const list = socketsByRoom.get(roomName) || [];
    for (const ws of list) {
      ws.triggerMessage(encodeServerSyncStep1(doc));
    }
  };

  const sendForeignUpdateToRoomSocket = (roomName, extraNode) => {
    const foreignDoc = makeRoomYDoc([extraNode]);
    const payload = encodeYjsSyncStep2(foreignDoc);
    const list = socketsByRoom.get(roomName) || [];
    for (const ws of list) {
      ws.triggerMessage(payload);
    }
  };

  return {
    serverRooms,
    pendingReplies,
    socketsByRoom,
    ensureRoomDoc,
    wsHandler,
    flushRoomSync,
    sendForeignUpdateToRoomSocket
  };
}

async function loadCompiledTailwindCss() {
  const mod = await viteServer.ssrLoadModule("/src/index.css?inline");
  const raw = typeof mod?.default === "string" ? mod.default : "";
  return raw
    .replace(/@layer\s+[^{;]+;/g, "")
    .replace(/@layer\s+[a-z]+\s*\{/g, "@media all {")
    .replace(/calc\(var\(--spacing\)\s*\*\s*(\d+(?:\.\d+)?)\)/g, (_, n) => `${Number(n) * 4}px`);
}

const COMPILED_CSS = await loadCompiledTailwindCss();

async function createStudioHarness({ fetchHandler, wsHandler, renderFullApp = false, injectCss = false } = {}) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url: "http://localhost:8080/" });
  const rectStub = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 800,
    right: 1200,
    width: 1200,
    height: 800,
    toJSON: () => ({})
  });
  win.HTMLElement.prototype.getBoundingClientRect = rectStub;
  win.Element.prototype.getBoundingClientRect = rectStub;

  if (injectCss && COMPILED_CSS) {
    const styleEl = win.document.createElement("style");
    styleEl.textContent = COMPILED_CSS;
    win.document.head.appendChild(styleEl);
  }

  const setGlobal = (key, value) => {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value
    });
  };

  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  class DOMMatrixReadOnlyStub {
    constructor() {
      this.a = 1;
      this.b = 0;
      this.c = 0;
      this.d = 1;
      this.e = 0;
      this.f = 0;
      this.m11 = 1;
      this.m22 = 1;
      this.m41 = 0;
      this.m42 = 0;
    }
  }

  let promptReply = "Ny Rittavla Q4";
  const wsInstances = [];
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(url) {
      this.CONNECTING = 0;
      this.OPEN = 1;
      this.CLOSING = 2;
      this.CLOSED = 3;
      this.url = String(url);
      this.binaryType = "arraybuffer";
      this.readyState = MockWebSocket.CONNECTING;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      this.sent = [];
      wsInstances.push(this);
      queueMicrotask(() => {
        if (this.readyState === MockWebSocket.CLOSED) return;
        wsHandler?.onConnect?.(this);
      });
    }

    send(data) {
      this.sent.push(data);
      wsHandler?.onSend?.(this, data);
    }

    close(code = 1000, reason = "") {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.({ code, reason, wasClean: code === 1000 });
    }

    triggerOpen() {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.OPEN;
      this.onopen?.({ type: "open" });
    }

    triggerMessage(data) {
      if (this.readyState === MockWebSocket.CLOSED) return;
      const buf =
        data instanceof Uint8Array
          ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
          : data;
      this.onmessage?.({ data: buf });
    }
  }

  setGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setGlobal("window", win);
  setGlobal("document", win.document);
  setGlobal("navigator", win.navigator);
  setGlobal("location", win.location);
  setGlobal("localStorage", win.localStorage);
  setGlobal("HTMLElement", win.HTMLElement);
  setGlobal("SVGElement", win.SVGElement);
  setGlobal("Element", win.Element);
  setGlobal("Node", win.Node);
  setGlobal("Event", win.Event);
  setGlobal("CustomEvent", win.CustomEvent);
  setGlobal("MouseEvent", win.MouseEvent);
  setGlobal("KeyboardEvent", win.KeyboardEvent);
  setGlobal("FocusEvent", win.FocusEvent);
  setGlobal("ResizeObserver", ResizeObserverStub);
  setGlobal("DOMMatrixReadOnly", DOMMatrixReadOnlyStub);
  setGlobal("requestAnimationFrame", cb => setTimeout(() => cb(Date.now()), 0));
  setGlobal("cancelAnimationFrame", id => clearTimeout(id));
  setGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  setGlobal("matchMedia", () => ({ matches: false, media: "", addListener: () => {}, removeListener: () => {} }));
  setGlobal("alert", () => {});
  setGlobal("confirm", () => true);
  setGlobal("prompt", (_msg, fallback) => promptReply ?? fallback ?? "Ny");
  setGlobal("fetch", fetchHandler);
  setGlobal("WebSocket", MockWebSocket);

  win.localStorage.setItem("labb_token", "session-ea-bugfix-test");
  win.localStorage.setItem("labb_user", JSON.stringify({ name: "Arkitekt", email: "arkitekt@example.org" }));

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;

  const rfMod = await viteServer.ssrLoadModule("reactflow");
  const ReactFlowProvider = rfMod.ReactFlowProvider;
  const ctxMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioContext.tsx");
  const hookMod = await viteServer.ssrLoadModule("/src/ea-studio/useEaStudio.ts");
  const appMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioApp.tsx");
  const EaStudioProvider = ctxMod.EaStudioProvider;
  const useEaStudio = hookMod.useEaStudio;
  const EaStudioApp = appMod.default;

  let latestCtx = null;
  function Probe() {
    latestCtx = useEaStudio();
    return React.createElement("div", { "data-testid": "ea-probe" }, latestCtx.core.activeBoardName);
  }

  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container);

  const render = async () => {
    await act(async () => {
      root.render(
        renderFullApp
          ? React.createElement(EaStudioApp)
          : React.createElement(
              ReactFlowProvider,
              null,
              React.createElement(EaStudioProvider, null, React.createElement(Probe))
            )
      );
      await flushUi(30);
    });
  };

  const wait = async (predicate, label, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = predicate();
      if (val) return val;
      await act(async () => {
        await flushUi(25);
      });
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const runAction = async fn => {
    await act(async () => {
      await fn(latestCtx);
      await flushUi(20);
    });
  };

  const click = async element => {
    await act(async () => {
      element.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
      await flushUi(25);
    });
  };

  const cleanup = async () => {
    for (const ws of wsInstances) {
      if (ws.readyState !== MockWebSocket.CLOSED) {
        ws.readyState = MockWebSocket.CLOSED;
      }
    }
    await act(async () => {
      root.unmount();
      await flushUi(100);
    });
    await win.close();
    for (const [key, desc] of savedGlobals.entries()) {
      if (desc === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, desc);
    }
  };

  return {
    win,
    container,
    getCtx: () => latestCtx,
    setPromptReply: val => {
      promptReply = val;
    },
    render,
    wait,
    runAction,
    click,
    cleanup
  };
}

function parsePx(val) {
  if (!val) return null;
  const match = String(val).match(/^(-?\d+(?:\.\d+)?)px$/);
  return match ? Number(match[1]) : null;
}

function measureIntrinsicTextWidth(el) {
  const text = (el.textContent || "").replace(/\s+/g, " ").trim();
  const isButtonOrSelect = el.tagName === "BUTTON" || el.tagName === "SELECT";
  const charWidth = isButtonOrSelect ? 6.5 : 7;
  const padding = isButtonOrSelect ? 26 : 16;
  return Math.max(40, text.length * charWidth + padding);
}

/**
 * Pure CSS computed-style horizontal layout solver for flexbox rows (CSS Flexbox §4.5 & §9),
 * reading ONLY win.getComputedStyle(el) — never class names or source files (ADR 0019).
 */
function measureFlexRowWidth(win, rowEl) {
  const children = Array.from(rowEl.children);
  const rowStyle = win.getComputedStyle(rowEl);
  const gapPx = parsePx(rowStyle.columnGap || rowStyle.gap) ?? 8;
  const padLeft = parsePx(rowStyle.paddingLeft) ?? 0;
  const padRight = parsePx(rowStyle.paddingRight) ?? 0;
  let total = padLeft + padRight;
  children.forEach((child, idx) => {
    const cs = win.getComputedStyle(child);
    if (cs.display === "none") return;
    if (idx > 0) total += gapPx;
    const explicitW = parsePx(cs.width);
    if (explicitW !== null) {
      total += explicitW;
    } else if (cs.display.includes("flex") && child.children.length > 0) {
      total += measureFlexRowWidth(win, child);
    } else {
      total += measureIntrinsicTextWidth(child);
    }
  });
  return total;
}

function measureIntrinsicMinWidth(win, el) {
  const cs = win.getComputedStyle(el);
  if (
    cs.overflow === "hidden" ||
    cs.overflow === "auto" ||
    cs.overflow === "scroll" ||
    cs.overflowX === "hidden" ||
    cs.overflowX === "auto" ||
    cs.overflowX === "scroll"
  ) {
    return 0;
  }
  const minW = parsePx(cs.minWidth);
  if (minW !== null) {
    return minW;
  }
  // `min-width: auto` on a non-scrolling flex child expands to content min-width
  let maxChildRow = 0;
  for (const child of Array.from(el.children)) {
    const cStyle = win.getComputedStyle(child);
    if (cStyle.display.includes("flex") && cStyle.flexWrap !== "wrap") {
      maxChildRow = Math.max(maxChildRow, measureFlexRowWidth(win, child));
    }
  }
  return maxChildRow;
}

function computeRootThreeColumnLayout(win, rootFlexEl, viewportWidth) {
  const items = Array.from(rootFlexEl.children);
  const resolved = items.map(el => {
    const cs = win.getComputedStyle(el);
    const explicitW = parsePx(cs.width);
    const flexGrow = Number(cs.flexGrow || 0);
    const minAuto =
      flexGrow > 0 ? measureIntrinsicMinWidth(win, el) : (explicitW ?? 0);
    const basis = explicitW ?? minAuto;
    return { el, cs, explicitW, flexGrow, minWidth: minAuto, width: basis };
  });

  const fixedSum = resolved
    .filter(r => r.flexGrow === 0)
    .reduce((sum, r) => sum + r.width, 0);
  const growItems = resolved.filter(r => r.flexGrow > 0);
  const availableForGrow = Math.max(0, viewportWidth - fixedSum);
  for (const item of growItems) {
    item.width = Math.max(item.minWidth, availableForGrow / growItems.length);
  }

  let cursor = 0;
  return resolved.map(item => {
    const left = cursor;
    const right = left + item.width;
    cursor = right;
    return { el: item.el, left, right, width: item.width };
  });
}

function computeToolbarButtonsGeometry(win, toolbarBarEl, mainRect) {
  const barStyle = win.getComputedStyle(toolbarBarEl);
  const wraps = barStyle.flexWrap === "wrap";
  const padLeft = parsePx(barStyle.paddingLeft) ?? 16;
  const padRight = parsePx(barStyle.paddingRight) ?? 16;
  const gapPx = parsePx(barStyle.columnGap || barStyle.gap) ?? 12;
  const innerRightLimit = mainRect.left + (mainRect.width - padRight);

  const buttons = Array.from(toolbarBarEl.querySelectorAll("button"));
  let x = mainRect.left + padLeft;
  const rects = [];
  for (const btn of buttons) {
    const parentFlex = btn.parentElement;
    const parentWraps = parentFlex ? win.getComputedStyle(parentFlex).flexWrap === "wrap" : false;
    const w = measureIntrinsicTextWidth(btn);
    if ((wraps || parentWraps) && x + w > innerRightLimit && x > mainRect.left + padLeft) {
      x = mainRect.left + padLeft;
    }
    const left = x;
    const right = left + w;
    rects.push({ btn, text: (btn.textContent || "").trim(), left, right, width: w });
    x = right + gapPx;
  }
  return rects;
}

describe("EA Studio Bugfixes (#334, #335, #336)", () => {
  it("#334: isolerar objekt vid snabbt tavelbyte, vid sen synk från föregående rum, vid flikbyte samt bevarar lokala ändringar före synk", async () => {
    const defaultNodes = Array.from({ length: 29 }, (_, idx) => ({
      id: `bw-${idx + 1}`,
      type: "appNode",
      position: { x: 100 + idx * 10, y: 100 },
      data: { label: `Standardobjekt ${idx + 1}` }
    }));
    const smallNodes = [
      { id: "n-small-1", type: "appNode", position: { x: 200, y: 200 }, data: { label: "Liten Noden" } }
    ];
    const tabPage1Nodes = [
      { id: "p1-1", type: "processNode", position: { x: 80, y: 80 }, data: { label: "Flik1 Process A" } },
      { id: "p1-2", type: "processNode", position: { x: 180, y: 80 }, data: { label: "Flik1 Process B" } },
      { id: "p1-3", type: "processNode", position: { x: 280, y: 80 }, data: { label: "Flik1 Process C" } }
    ];
    const tabPage2Nodes = [
      { id: "p2-1", type: "appNode", position: { x: 120, y: 120 }, data: { label: "Flik2 Egen App" } }
    ];
    const preSyncServerNodes = [
      { id: "n-srv-1", type: "appNode", position: { x: 150, y: 150 }, data: { label: "Befintlig Servernod" } }
    ];

    const sim = createRoomSimulator({
      deferredRooms: new Set([
        "board-ea-workflows-page-1",
        "board-tabs-page-1",
        "board-presync-page-1"
      ])
    });
    sim.serverRooms.set("board-ea-workflows-page-1", makeRoomYDoc(defaultNodes));
    sim.serverRooms.set("board-small-page-1", makeRoomYDoc(smallNodes));
    sim.serverRooms.set("board-tabs-page-1", makeRoomYDoc(tabPage1Nodes));
    sim.serverRooms.set("board-tabs-page-2", makeRoomYDoc(tabPage2Nodes));
    sim.serverRooms.set("board-presync-page-1", makeRoomYDoc(preSyncServerNodes));

    const boardsById = {
      "board-ea-workflows": {
        id: "board-ea-workflows",
        name: "Standardtavla",
        folderId: null,
        pages: [{ id: "page-1", name: "Översikt", nodes: defaultNodes, edges: [] }]
      },
      "board-small": {
        id: "board-small",
        name: "Liten Tavla",
        folderId: null,
        pages: [{ id: "page-1", name: "Ensam", nodes: smallNodes, edges: [] }]
      },
      "board-tabs": {
        id: "board-tabs",
        name: "Fliktavla",
        folderId: null,
        pages: [
          { id: "page-1", name: "Flik 1", nodes: tabPage1Nodes, edges: [] },
          { id: "page-2", name: "Flik 2", nodes: tabPage2Nodes, edges: [] }
        ]
      },
      "board-presync": {
        id: "board-presync",
        name: "Presync Tavla",
        folderId: null,
        pages: [{ id: "page-1", name: "Sida 1", nodes: preSyncServerNodes, edges: [] }]
      }
    };

    const fetchHandler = async (input, init = {}) => {
      const parsed = new URL(String(input), "http://localhost:8080");
      const method = String(init.method || "GET").toUpperCase();
      if (method === "GET" && parsed.pathname === "/api/graph/nodes") return jsonResponse([]);
      if (method === "GET" && parsed.pathname === "/api/folders") return jsonResponse([]);
      if (method === "GET" && parsed.pathname === "/api/boards") {
        return jsonResponse(
          Object.values(boardsById).map(b => ({
            id: b.id,
            name: b.name,
            folderId: b.folderId,
            pageCount: b.pages.length
          }))
        );
      }
      if (method === "GET" && parsed.pathname.startsWith("/api/boards/")) {
        const id = decodeURIComponent(parsed.pathname.slice("/api/boards/".length));
        return boardsById[id] ? jsonResponse(boardsById[id]) : jsonResponse({ error: "Not found" }, 404);
      }
      if (method === "POST" && parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: `ticket-${Date.now()}-${Math.random()}`, expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createStudioHarness({ fetchHandler, wsHandler: sim.wsHandler });
    try {
      await harness.render();

      // 1a. Vänta tills standardtavlans SynkStep1 står i kö (pågående synk), byt sedan till board-small
      await harness.wait(
        () =>
          harness.getCtx()?.core.activeBoardId === "board-ea-workflows" &&
          sim.pendingReplies.has("board-ea-workflows-page-1"),
        "initial default board SyncStep1 pending"
      );

      await harness.runAction(async ctx => {
        await ctx.storage.handleLoadBoard("board-small");
      });

      // Släpp nu den fördröjda synken från föregående rum samt kontrollera sen synkhändelse
      sim.flushRoomSync("board-ea-workflows-page-1");
      sim.sendForeignUpdateToRoomSocket("board-ea-workflows-page-1", {
        id: "foreign-old-board",
        type: "appNode",
        position: { x: 0, y: 0 },
        data: { label: "Främmande gammalt objekt" }
      });

      await harness.wait(
        () =>
          harness.getCtx()?.core.activeBoardId === "board-small" &&
          harness.getCtx()?.collab.collabStatus === "synced",
        "board-small synced cleanly"
      );

      const smallCtx = harness.getCtx();
      assert.deepEqual(
        smallCtx.core.nodes.map(n => n.id),
        ["n-small-1"],
        "board-small must only contain its own 1 node after fast switch"
      );
      assert.equal(sim.serverRooms.get("board-small-page-1")?.getMap("nodes").size, 1);

      // 1b. Flikbyte under pågående synk + sen händelse på föregående flikrum
      await harness.runAction(async ctx => {
        await ctx.storage.handleLoadBoard("board-tabs");
      });
      await harness.wait(
        () =>
          harness.getCtx()?.core.activeBoardId === "board-tabs" &&
          sim.pendingReplies.has("board-tabs-page-1"),
        "board-tabs-page-1 SyncStep1 pending"
      );

      await harness.runAction(ctx => {
        ctx.editing.handleSwitchPage("page-2");
      });
      sim.flushRoomSync("board-tabs-page-1");
      sim.sendForeignUpdateToRoomSocket("board-tabs-page-1", {
        id: "foreign-old-page",
        type: "appNode",
        position: { x: 10, y: 10 },
        data: { label: "Främmande flikobjekt" }
      });

      await harness.wait(
        () =>
          harness.getCtx()?.core.activePageId === "page-2" &&
          harness.getCtx()?.collab.collabStatus === "synced",
        "board-tabs-page-2 synced"
      );
      assert.deepEqual(
        harness.getCtx().core.nodes.map(n => n.id),
        ["p2-1"],
        "page-2 must only keep its own node"
      );
      assert.equal(sim.serverRooms.get("board-tabs-page-2")?.getMap("nodes").size, 1);

      // 1c. Lokala ändringar före synk bevaras efter att rummet synkat klart
      await harness.runAction(async ctx => {
        await ctx.storage.handleLoadBoard("board-presync");
      });
      await harness.wait(
        () =>
          harness.getCtx()?.core.activeBoardId === "board-presync" &&
          sim.pendingReplies.has("board-presync-page-1"),
        "board-presync waiting for SyncStep2"
      );
      assert.notEqual(harness.getCtx().collab.collabStatus, "synced");

      await harness.runAction(ctx => {
        ctx.editing.handleQuickSpawnNode("appNode", "Lokalt Snabbobjekt", "Applikation");
      });
      await harness.runAction(ctx => {
        ctx.core.setSelectedNodeId(null);
        ctx.core.setNewNodeLabel("Lokalt Formulärobjekt");
      });
      await harness.runAction(ctx => {
        ctx.editing.handleAddCustomNode({ preventDefault() {} });
      });

      sim.flushRoomSync("board-presync-page-1");
      await harness.wait(
        () => harness.getCtx()?.collab.collabStatus === "synced",
        "board-presync synced after local edits"
      );

      const presyncLabels = harness.getCtx().core.nodes.map(n => n.data?.label);
      assert.equal(presyncLabels.includes("Befintlig Servernod"), true);
      assert.equal(presyncLabels.includes("Lokalt Snabbobjekt"), true);
      assert.equal(presyncLabels.includes("Lokalt Formulärobjekt"), true);
      assert.equal(sim.serverRooms.get("board-presync-page-1")?.getMap("nodes").size, 3);
    } finally {
      await harness.cleanup();
    }
  });

  it("#335: ny rittavla förblir aktiv efter omladdad lista, tar emot nya objekt och sökning byter inte tavla", async () => {
    const sim = createRoomSimulator();
    const boardsList = [
      { id: "board-ea-workflows", name: "Standardtavla", folderId: null, pageCount: 1 }
    ];
    const boardsById = {
      "board-ea-workflows": {
        id: "board-ea-workflows",
        name: "Standardtavla",
        folderId: null,
        pages: [{ id: "page-1", name: "Översikt", nodes: [], edges: [] }]
      }
    };
    const searchCalls = [];

    const fetchHandler = async (input, init = {}) => {
      const parsed = new URL(String(input), "http://localhost:8080");
      const method = String(init.method || "GET").toUpperCase();
      if (method === "GET" && parsed.pathname === "/api/graph/nodes") return jsonResponse([]);
      if (method === "GET" && parsed.pathname === "/api/folders") return jsonResponse([]);
      if (method === "GET" && parsed.pathname === "/api/boards") {
        const q = parsed.searchParams.get("searchElement");
        if (q) {
          searchCalls.push(q);
          return jsonResponse([boardsList[0]]);
        }
        return jsonResponse([...boardsList]);
      }
      if (method === "GET" && parsed.pathname.startsWith("/api/boards/")) {
        const id = decodeURIComponent(parsed.pathname.slice("/api/boards/".length));
        return boardsById[id] ? jsonResponse(boardsById[id]) : jsonResponse({ error: "Not found" }, 404);
      }
      if (method === "POST" && parsed.pathname === "/api/boards") {
        const payload = JSON.parse(String(init.body || "{}"));
        boardsById[payload.id] = payload;
        if (!boardsList.some(b => b.id === payload.id)) {
          boardsList.push({
            id: payload.id,
            name: payload.name,
            folderId: payload.folderId || null,
            pageCount: payload.pages?.length || 1
          });
        }
        return jsonResponse({ success: true });
      }
      if (method === "POST" && parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: `ticket-${Date.now()}`, expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createStudioHarness({ fetchHandler, wsHandler: sim.wsHandler });
    try {
      await harness.render();
      await harness.wait(
        () =>
          harness.getCtx()?.core.activeBoardId === "board-ea-workflows" &&
          harness.getCtx()?.collab.collabStatus === "synced",
        "default board opens on initial load"
      );

      harness.setPromptReply("Min Nya Tavla");
      await harness.runAction(async ctx => {
        await ctx.storage.handleCreateNewBoard(null);
      });

      await harness.wait(
        () => harness.getCtx()?.storage.boards.some(b => b.name === "Min Nya Tavla"),
        "catalog reloaded after board creation"
      );

      const createdBoardId = harness.getCtx().storage.boards.find(b => b.name === "Min Nya Tavla")?.id;
      assert.ok(createdBoardId);
      assert.equal(
        harness.getCtx().core.activeBoardId,
        createdBoardId,
        "newly created board must remain active after catalog reload"
      );
      await harness.wait(
        () => harness.getCtx()?.collab.collabStatus === "synced",
        "new board Yjs room synced"
      );

      // Lägg ut ett objekt direkt på den nya tavlan
      await harness.runAction(ctx => {
        ctx.editing.handleQuickSpawnNode("appNode", "Nytt Objekt På Ny Tavla", "Applikation");
      });
      assert.equal(harness.getCtx().core.activeBoardId, createdBoardId);
      assert.equal(
        harness.getCtx().core.nodes.some(n => n.data?.label === "Nytt Objekt På Ny Tavla"),
        true
      );
      assert.equal(
        sim.serverRooms.get(`${createdBoardId}-page-1`)?.getMap("nodes").size,
        1
      );
      assert.equal(
        sim.serverRooms.get("board-ea-workflows-page-1")?.getMap("nodes").size ?? 0,
        0,
        "default board must stay empty"
      );

      // Sökning i vänsterpanelen får inte byta aktiv tavla
      await harness.runAction(ctx => {
        ctx.storage.setElementSearch("CRM");
      });
      await harness.runAction(ctx => {
        ctx.storage.handleTriggerSemanticSearch();
      });
      await harness.wait(() => searchCalls.includes("CRM"), "semantic search GET executed");
      assert.equal(harness.getCtx().core.activeBoardId, createdBoardId);
    } finally {
      await harness.cleanup();
    }
  });

  it("#336: inspektören ryms inom fönstret och verktygsradens knappar går att nå vid 1280, 1536 och 1920 px", async () => {
    const sim = createRoomSimulator();
    const fivePages = [
      { id: "p-1", name: "Nuläge Kärndomän", nodes: [{ id: "n-1", type: "appNode", position: { x: 100, y: 100 }, data: { label: "Betalnavet" } }], edges: [] },
      { id: "p-2", name: "Omställning Q3", nodes: [], edges: [] },
      { id: "p-3", name: "Målbild Moln", nodes: [], edges: [] },
      { id: "p-4", name: "Integrationslager", nodes: [], edges: [] },
      { id: "p-5", name: "Dataklassning", nodes: [], edges: [] }
    ];

    const fetchHandler = async input => {
      const parsed = new URL(String(input), "http://localhost:8080");
      if (parsed.pathname === "/api/graph/nodes") return jsonResponse([]);
      if (parsed.pathname === "/api/folders") return jsonResponse([]);
      if (parsed.pathname === "/api/boards") {
        return jsonResponse([{ id: "board-ea-workflows", name: "Femsidig Tavla", folderId: null, pageCount: 5 }]);
      }
      if (parsed.pathname === "/api/boards/board-ea-workflows") {
        return jsonResponse({ id: "board-ea-workflows", name: "Femsidig Tavla", folderId: null, pages: fivePages });
      }
      if (parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: "ticket-layout-test", expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createStudioHarness({
      fetchHandler,
      wsHandler: sim.wsHandler,
      renderFullApp: true,
      injectCss: true
    });
    try {
      await harness.render();
      await harness.wait(
        () =>
          harness.container.textContent?.includes("Dataklassning") &&
          harness.container.textContent?.includes("Publicera till APM"),
        "5-tab EA Studio rendered with both panels"
      );

      const mainEl = harness.container.querySelector("main");
      assert.ok(mainEl);
      const rootFlexEl = mainEl.parentElement;
      assert.ok(rootFlexEl);
      const inspectorAside = mainEl.nextElementSibling;
      assert.ok(inspectorAside && inspectorAside.tagName === "ASIDE");
      const toolbarBarEl = mainEl.children[1];
      assert.ok(toolbarBarEl);

      for (const viewportWidth of [1280, 1536, 1920]) {
        const cols = computeRootThreeColumnLayout(harness.win, rootFlexEl, viewportWidth);
        const mainRect = cols.find(c => c.el === mainEl);
        const inspectorRect = cols.find(c => c.el === inspectorAside);
        assert.ok(mainRect && inspectorRect);
        assert.equal(inspectorRect.width, 320);
        assert.ok(
          inspectorRect.right <= viewportWidth,
          `Inspektören sticker ut vid ${viewportWidth}px (right=${inspectorRect.right})`
        );

        const btnRects = computeToolbarButtonsGeometry(harness.win, toolbarBarEl, mainRect);
        assert.ok(btnRects.length >= 9, "Förväntade kategoriflikar + åtgärdsknappar i verktygsraden");
        if (viewportWidth === 1280) {
          for (const br of btnRects) {
            assert.ok(
              br.left >= mainRect.left && br.right <= mainRect.right,
              `Knapp '${br.text}' hamnar utanför vid 1280px (${br.left}..${br.right} vs main ${mainRect.left}..${mainRect.right})`
            );
          }
        }
      }

      // Bekräfta att en knapp i verktygsraden kan aktiveras i DOM vid smalt läge
      const guideToggle = Array.from(toolbarBarEl.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Vy & Hjälp")
      );
      assert.ok(guideToggle);
      await harness.click(guideToggle);
      assert.equal(harness.container.textContent?.includes("Modellkatalog"), true);
    } finally {
      await harness.cleanup();
    }
  });
});
