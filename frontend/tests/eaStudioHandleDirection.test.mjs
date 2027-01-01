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

const NODE_WIDTH = 180;
const NODE_HEIGHT = 80;
const HANDLE_SIZE = 10;

const HANDLE_ANCHOR_RATIOS = {
  "top": { fx: 0.5, fy: 0 },
  "top:0.25": { fx: 0.25, fy: 0 },
  "top:0.75": { fx: 0.75, fy: 0 },
  "right": { fx: 1, fy: 0.5 },
  "right:0.25": { fx: 1, fy: 0.25 },
  "right:0.75": { fx: 1, fy: 0.75 },
  "bottom": { fx: 0.5, fy: 1 },
  "bottom:0.25": { fx: 0.25, fy: 1 },
  "bottom:0.75": { fx: 0.75, fy: 1 },
  "left": { fx: 0, fy: 0.5 },
  "left:0.25": { fx: 0, fy: 0.25 },
  "left:0.75": { fx: 0, fy: 0.75 }
};

const ALL_ANCHOR_IDS = Object.keys(HANDLE_ANCHOR_RATIOS);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(data);
}

function encodeServerSyncStep1(serverDoc) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  syncProtocol.writeSyncStep1(encoder, serverDoc);
  return encoding.toUint8Array(encoder);
}

function makeRoomYDoc(nodes = [], edges = []) {
  const doc = new Y.Doc();
  const ynodes = doc.getMap("nodes");
  const yedges = doc.getMap("edges");
  for (const n of nodes) ynodes.set(n.id, n);
  for (const e of edges) yedges.set(e.id, e);
  return doc;
}

function createRoomSimulator() {
  const serverRooms = new Map();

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

  return {
    serverRooms,
    wsHandler: {
      onConnect(ws) {
        const roomName = extractRoomName(ws.url);
        const doc = ensureRoomDoc(roomName);
        ws.triggerOpen();
        ws.triggerMessage(encodeServerSyncStep1(doc));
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
        syncProtocol.readSyncMessage(decoder, encoder, doc, "client");
        const reply = encoding.toUint8Array(encoder);
        if (reply.length > 1) {
          ws.triggerMessage(reply);
        }
      }
    }
  };
}

function parseViewportTransform(transformStr) {
  const s = String(transformStr || "");
  const translateMatch = s.match(/translate(?:3d)?\(\s*(-?\d+(?:\.\d+)?)px\s*,\s*(-?\d+(?:\.\d+)?)px/);
  const scaleMatch = s.match(/scale\(\s*(-?\d+(?:\.\d+)?)\s*\)/);
  return {
    tx: translateMatch ? Number(translateMatch[1]) : 0,
    ty: translateMatch ? Number(translateMatch[2]) : 0,
    zoom: scaleMatch ? Number(scaleMatch[1]) : 1
  };
}

function makeRect(left, top, width, height) {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({})
  };
}

async function flushUi(ms = 20) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function createCanvasHarness({ fetchHandler, wsHandler }) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url: "http://localhost:8080/" });

  const getViewportState = () => {
    const vp = win.document.querySelector(".react-flow__viewport");
    return vp ? parseViewportTransform(vp.style?.transform) : { tx: 0, ty: 0, zoom: 1 };
  };

  const getNodeRect = nodeEl => {
    const { tx, ty, zoom } = getViewportState();
    const { tx: nx, ty: ny } = parseViewportTransform(nodeEl.style?.transform);
    return makeRect(tx + nx * zoom, ty + ny * zoom, NODE_WIDTH * zoom, NODE_HEIGHT * zoom);
  };

  const computeElementRect = el => {
    if (!el || !el.classList) return makeRect(0, 0, 0, 0);
    if (el.classList.contains("react-flow__handle")) {
      const nodeEl = el.closest(".react-flow__node");
      if (!nodeEl) return makeRect(0, 0, 0, 0);
      const nodeRect = getNodeRect(nodeEl);
      const { zoom } = getViewportState();
      const handleId = el.getAttribute("data-handleid") || "";
      const ratio = HANDLE_ANCHOR_RATIOS[handleId];
      if (!ratio) return makeRect(0, 0, 0, 0);
      const cx = nodeRect.left + ratio.fx * nodeRect.width;
      const cy = nodeRect.top + ratio.fy * nodeRect.height;
      const size = HANDLE_SIZE * zoom;
      return makeRect(cx - size / 2, cy - size / 2, size, size);
    }
    if (el.classList.contains("react-flow__node")) {
      return getNodeRect(el);
    }
    if (el.classList.contains("react-flow") || el.classList.contains("react-flow__renderer")) {
      return makeRect(0, 0, 1200, 800);
    }
    return makeRect(0, 0, 0, 0);
  };

  win.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return computeElementRect(this);
  };
  win.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return computeElementRect(this);
  };

  Object.defineProperty(win.HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      if (this.classList?.contains("react-flow__handle")) return HANDLE_SIZE;
      if (this.classList?.contains("react-flow__node")) return NODE_WIDTH;
      if (this.classList?.contains("react-flow") || this.classList?.contains("react-flow__renderer")) return 1200;
      return 0;
    }
  });
  Object.defineProperty(win.HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      if (this.classList?.contains("react-flow__handle")) return HANDLE_SIZE;
      if (this.classList?.contains("react-flow__node")) return NODE_HEIGHT;
      if (this.classList?.contains("react-flow") || this.classList?.contains("react-flow__renderer")) return 800;
      return 0;
    }
  });

  // Emulera webbläsarens hit-testing i ritordning (sist i DOM = överst) inklusive pointer-events-regler för .react-flow__handle
  const elementsFromPoint = (x, y) => {
    const all = Array.from(win.document.body.querySelectorAll("*")).reverse();
    const hits = [];
    for (const el of all) {
      if (
        el.classList.contains("react-flow__edges") ||
        el.classList.contains("react-flow__connection") ||
        el.classList.contains("react-flow__viewport") ||
        el.classList.contains("react-flow__nodes")
      ) {
        continue;
      }
      if (el.classList.contains("react-flow__handle") && !el.classList.contains("connectionindicator")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        hits.push(el);
      }
    }
    return hits;
  };
  win.document.elementsFromPoint = elementsFromPoint;
  win.document.elementFromPoint = (x, y) => elementsFromPoint(x, y)[0] || null;

  class ResizeObserverStub {
    constructor(callback) {
      this.callback = callback;
      this.active = true;
    }
    observe(target) {
      queueMicrotask(() => {
        if (!this.active || !target?.isConnected) return;
        this.callback([{ target }]);
      });
    }
    unobserve() {}
    disconnect() {
      this.active = false;
    }
  }

  class DOMMatrixReadOnlyStub {
    constructor(transform) {
      const { tx, ty, zoom } = parseViewportTransform(transform);
      this.a = zoom;
      this.b = 0;
      this.c = 0;
      this.d = zoom;
      this.e = tx;
      this.f = ty;
      this.m11 = zoom;
      this.m22 = zoom;
      this.m41 = tx;
      this.m42 = ty;
    }
  }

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

  const setGlobal = (key, value) => {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value
    });
  };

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
  setGlobal("prompt", (_msg, fallback) => fallback ?? "Ny");
  setGlobal("fetch", fetchHandler);
  setGlobal("WebSocket", MockWebSocket);

  win.localStorage.setItem("labb_token", "session-ea-handle-direction-test");
  win.localStorage.setItem("labb_user", JSON.stringify({ name: "Arkitekt", email: "arkitekt@example.org" }));

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;

  const appMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioApp.tsx");
  const EaStudioApp = appMod.default;

  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container);

  const render = async () => {
    await act(async () => {
      root.render(React.createElement(EaStudioApp));
      await flushUi(40);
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

  const getAnchorCenter = (nodeId, handleId) => {
    const nodeEl = container.querySelector(`.react-flow__node[data-id="${nodeId}"]`);
    assert.ok(nodeEl, `Expected rendered node element for ${nodeId}`);
    const nodeRect = nodeEl.getBoundingClientRect();
    const ratio = HANDLE_ANCHOR_RATIOS[handleId];
    assert.ok(ratio, `Unknown handleId ${handleId}`);
    return {
      x: nodeRect.left + ratio.fx * nodeRect.width,
      y: nodeRect.top + ratio.fy * nodeRect.height
    };
  };

  const dragConnect = async ({ fromNodeId, fromHandleId, toNodeId, toHandleId, offsetPx = { x: 0, y: 0 } }) => {
    const start = getAnchorCenter(fromNodeId, fromHandleId);
    const endCenter = getAnchorCenter(toNodeId, toHandleId);
    const endX = endCenter.x + offsetPx.x;
    const endY = endCenter.y + offsetPx.y;

    const startEl = win.document.elementFromPoint(start.x, start.y);
    assert.ok(
      startEl && startEl.classList.contains("react-flow__handle"),
      `Expected elementFromPoint at (${start.x}, ${start.y}) on ${fromNodeId}:${fromHandleId} to hit a .react-flow__handle`
    );

    await act(async () => {
      startEl.dispatchEvent(
        new win.MouseEvent("mousedown", {
          button: 0,
          clientX: start.x,
          clientY: start.y,
          bubbles: true,
          cancelable: true
        })
      );
      await flushUi(10);
      win.document.dispatchEvent(
        new win.MouseEvent("mousemove", {
          clientX: endX,
          clientY: endY,
          bubbles: true,
          cancelable: true
        })
      );
      await flushUi(10);
      win.document.dispatchEvent(
        new win.MouseEvent("mouseup", {
          button: 0,
          clientX: endX,
          clientY: endY,
          bubbles: true,
          cancelable: true
        })
      );
      await flushUi(15);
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
      await flushUi(80);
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
    render,
    wait,
    getAnchorCenter,
    dragConnect,
    cleanup
  };
}

describe("EA Studio Handle Direction (#357)", () => {
  it("skapar pilar från startnod till målnod vid drag från alla 12 fästpunkter mot alla 4 målsidor och bevarar befintliga pilar", async () => {
    const initialNodes = [
      { id: "node-origin", type: "appNode", position: { x: 120, y: 220 }, data: { label: "Startobjekt" } },
      { id: "node-dest", type: "appNode", position: { x: 520, y: 220 }, data: { label: "Målobjekt" } }
    ];
    const savedEdgeSnapshot = {
      id: "saved-edge-existing",
      source: "node-dest",
      target: "node-origin",
      sourceHandle: "left",
      targetHandle: "right",
      type: "relationship",
      markerEnd: { type: "arrowclosed", color: "#a855f7" },
      style: { strokeWidth: 2, stroke: "#a855f7" },
      data: {
        label: "Befintlig pil",
        relationType: "association",
        routing: "orthogonal",
        waypoints: [],
        labelPosition: 0.5
      }
    };

    const sim = createRoomSimulator();
    sim.serverRooms.set("board-ea-workflows-page-1", makeRoomYDoc(initialNodes, [savedEdgeSnapshot]));

    const fetchHandler = async input => {
      const parsed = new URL(String(input), "http://localhost:8080");
      if (parsed.pathname === "/api/graph/nodes") return jsonResponse([]);
      if (parsed.pathname === "/api/folders") return jsonResponse([]);
      if (parsed.pathname === "/api/boards") {
        return jsonResponse([{ id: "board-ea-workflows", name: "Riktningstavla", folderId: null, pageCount: 1 }]);
      }
      if (parsed.pathname === "/api/boards/board-ea-workflows") {
        return jsonResponse({
          id: "board-ea-workflows",
          name: "Riktningstavla",
          folderId: null,
          pages: [{ id: "page-1", name: "Översikt", nodes: initialNodes, edges: [savedEdgeSnapshot] }]
        });
      }
      if (parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: "ticket-handle-direction", expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createCanvasHarness({ fetchHandler, wsHandler: sim.wsHandler });
    try {
      await harness.render();

      // Vänta tills båda noderna, fästpunkterna och den befintliga SVG-pilen är fullt renderade
      await harness.wait(
        () =>
          harness.container.querySelectorAll('.react-flow__node[data-id="node-origin"] .react-flow__handle').length === 24 &&
          harness.container.querySelectorAll('.react-flow__node[data-id="node-dest"] .react-flow__handle').length === 24 &&
          harness.container.querySelector('[data-testid="rf__edge-saved-edge-existing"]'),
        "both nodes with 24 handle elements and existing SVG edge rendered"
      );

      const yEdges = sim.serverRooms.get("board-ea-workflows-page-1").getMap("edges");
      const seenIds = new Set(Array.from(yEdges.keys()));
      assert.deepEqual([...seenIds], ["saved-edge-existing"]);

      // Testmatris 1: Dra från varje av de 12 fästpunkterna på node-origin och släpp rakt på målsidorna (inkl. subankare) på node-dest.
      // Börja med klassiska reproduktionsfallen från #357 ("right" -> "left", "bottom" -> "top") så att bakvänd riktning fångas direkt.
      const orderedMatrix = [
        { from: "right", to: "left" },
        { from: "bottom", to: "top" },
        { from: "top", to: "left" },
        { from: "top:0.25", to: "right" },
        { from: "top:0.75", to: "bottom" },
        { from: "right:0.25", to: "left:0.25" },
        { from: "right:0.75", to: "right:0.75" },
        { from: "bottom:0.25", to: "top:0.25" },
        { from: "bottom:0.75", to: "bottom:0.75" },
        { from: "left", to: "right" },
        { from: "left:0.25", to: "top" },
        { from: "left:0.75", to: "bottom" }
      ];
      assert.deepEqual(
        orderedMatrix.map(m => m.from).sort(),
        [...ALL_ANCHOR_IDS].sort(),
        "Matrisen ska täcka samtliga 12 fästpunkter"
      );

      for (const { from: originAnchor, to: destAnchor } of orderedMatrix) {

        await harness.dragConnect({
          fromNodeId: "node-origin",
          fromHandleId: originAnchor,
          toNodeId: "node-dest",
          toHandleId: destAnchor
        });

        const addedEdge = await harness.wait(() => {
          for (const [edgeId, edgeVal] of yEdges.entries()) {
            if (!seenIds.has(edgeId)) return edgeVal;
          }
          return null;
        }, `new edge created from ${originAnchor} -> ${destAnchor}`);
        seenIds.add(addedEdge.id);

        assert.equal(
          addedEdge.source,
          "node-origin",
          `Drag från '${originAnchor}' mot '${destAnchor}' ska ge source='node-origin' (fick '${addedEdge.source}')`
        );
        assert.equal(
          addedEdge.target,
          "node-dest",
          `Drag från '${originAnchor}' mot '${destAnchor}' ska ge target='node-dest' (fick '${addedEdge.target}')`
        );
        assert.equal(addedEdge.sourceHandle, originAnchor);
        assert.equal(addedEdge.targetHandle, destAnchor);
        assert.equal(addedEdge.markerEnd?.type, "arrowclosed", "Pilspetsen ska peka mot target");
        assert.equal(addedEdge.markerStart, undefined, "Startmarkör får inte vara satt utan Omvänd");

        const edgeSvgGroup = await harness.wait(
          () => harness.container.querySelector(`[data-testid="rf__edge-${addedEdge.id}"]`),
          `rendered SVG edge for ${addedEdge.id}`
        );
        assert.equal(edgeSvgGroup.getAttribute("aria-label"), "Edge from node-origin to node-dest");
        const pathEl = edgeSvgGroup.querySelector(".react-flow__edge-path");
        assert.ok(pathEl, "Rendered edge must have SVG path");
        assert.match(pathEl.getAttribute("marker-end") || "", /type=arrowclosed/);
        const markerStartAttr = pathEl.getAttribute("marker-start");
        assert.ok(
          !markerStartAttr || markerStartAttr === "url('#')" || markerStartAttr === "none",
          `marker-start ska saknas eller vara tom markör (fick '${markerStartAttr}')`
        );
      }

      // Testmatris 2: Dra från höger och undersidan till samtliga fyra sidor inom connectionRadius (strax utanför fästpunktspricken)
      const radiusTargets = [
        { from: "right", to: "top", offset: { x: 0, y: -8 } },
        { from: "right:0.25", to: "right", offset: { x: 8, y: 0 } },
        { from: "bottom", to: "bottom", offset: { x: 0, y: 8 } },
        { from: "bottom:0.75", to: "left", offset: { x: -8, y: 0 } }
      ];
      for (const spec of radiusTargets) {
        await harness.dragConnect({
          fromNodeId: "node-origin",
          fromHandleId: spec.from,
          toNodeId: "node-dest",
          toHandleId: spec.to,
          offsetPx: spec.offset
        });

        const addedEdge = await harness.wait(() => {
          for (const [edgeId, edgeVal] of yEdges.entries()) {
            if (!seenIds.has(edgeId)) return edgeVal;
          }
          return null;
        }, `radius-drop edge from ${spec.from} -> ${spec.to}`);
        seenIds.add(addedEdge.id);

        assert.equal(addedEdge.source, "node-origin");
        assert.equal(addedEdge.target, "node-dest");
        assert.equal(addedEdge.sourceHandle, spec.from);
        assert.equal(addedEdge.targetHandle, spec.to);
        assert.equal(addedEdge.markerEnd?.type, "arrowclosed");
        assert.equal(addedEdge.markerStart, undefined);
      }

      // Redan sparad pil får inte ändras (ignorera explicita undefined-nycklar från sanitizeEdgeForYjs)
      const savedAfter = yEdges.get("saved-edge-existing");
      assert.ok(savedAfter, "Befintlig sparad pil ska finnas kvar");
      assert.equal(savedAfter.source, "node-dest");
      assert.equal(savedAfter.target, "node-origin");
      assert.equal(savedAfter.sourceHandle, "left");
      assert.equal(savedAfter.targetHandle, "right");
      assert.equal(savedAfter.markerStart, undefined);
      assert.deepEqual(
        JSON.parse(JSON.stringify(savedAfter)),
        JSON.parse(JSON.stringify(savedEdgeSnapshot)),
        "Befintlig sparad pil måste förbli helt oförändrad"
      );
    } finally {
      await harness.cleanup();
    }
  });
});
