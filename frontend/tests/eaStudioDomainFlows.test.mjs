import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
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

async function flushUi(ms = 25) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function createEaStudioDomainHarness({ fetchHandler, wsHandler } = {}) {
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
      this.m41 = 0;
      this.m42 = 0;
      this.a = 1;
      this.b = 0;
      this.c = 0;
      this.d = 1;
      this.e = 0;
      this.f = 0;
    }
  }

  const wsInstances = [];
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(url) {
      this.url = url;
      this.binaryType = "blob";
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
      this.readyState = MockWebSocket.OPEN;
      this.onopen?.({ type: "open" });
    }

    triggerMessage(data) {
      this.onmessage?.({ data });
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
  setGlobal("prompt", (_msg, fallback) => fallback || "Ny");
  setGlobal("fetch", fetchHandler);
  setGlobal("WebSocket", MockWebSocket);

  win.localStorage.setItem("labb_token", "session-ea-domain-test");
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
  const EaStudioProvider = ctxMod.EaStudioProvider;
  const useEaStudio = hookMod.useEaStudio;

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
        React.createElement(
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

  const cleanup = async () => {
    for (const ws of wsInstances) {
      if (ws.readyState !== MockWebSocket.CLOSED) {
        ws.readyState = MockWebSocket.CLOSED;
      }
    }
    await act(async () => {
      root.unmount();
      await flushUi(120);
    });
    await win.close();
    for (const [key, desc] of savedGlobals.entries()) {
      if (desc === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, desc);
    }
  };

  return {
    getCtx: () => latestCtx,
    render,
    wait,
    runAction,
    cleanup
  };
}

describe("EA Studio Domain Context Separation (#253)", () => {
  it("loads catalog, establishes ticketed Yjs collab, edits nodes/pages, and evaluates lenses across domain slices", async () => {
    const lensRequests = [];
    const sockets = [];
    const serverDoc = new Y.Doc();

    const fetchHandler = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input.url;
      const parsed = new URL(url, "http://localhost:8080");
      const method = (init.method || "GET").toUpperCase();
      const body = init.body ? JSON.parse(String(init.body)) : null;

      if (method === "GET" && parsed.pathname === "/api/graph/nodes") {
        return jsonResponse([
          { id: "app-crm", name: "CRM Core", type: "Applikation", tempo: 8, criticality: "High", description: "Kundnav" }
        ]);
      }
      if (method === "GET" && parsed.pathname === "/api/folders") {
        return jsonResponse([{ id: "folder-1", name: "Kärndomän", parentId: null }]);
      }
      if (method === "GET" && parsed.pathname === "/api/boards") {
        return jsonResponse([{ id: "board-ea-workflows", name: "Huvudkarta", folderId: "folder-1" }]);
      }
      if (method === "GET" && parsed.pathname === "/api/boards/board-ea-workflows") {
        return jsonResponse({
          id: "board-ea-workflows",
          name: "Huvudkarta",
          folderId: "folder-1",
          pages: [
            {
              id: "page-1",
              name: "As-Is",
              nodes: [
                { id: "n-1", type: "processNode", position: { x: 100, y: 100 }, data: { label: "Kundonboarding" } },
                { id: "n-2", type: "appComponentNode", position: { x: 300, y: 100 }, data: { label: "Betalnav" } }
              ],
              edges: [{ id: "e-1", source: "n-1", target: "n-2", type: "relationship", data: { relationType: "association" } }]
            }
          ]
        });
      }
      if (method === "POST" && parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: "ticket-ea-domain-123", expiresInMs: 60000 });
      }
      if (method === "POST" && parsed.pathname === "/api/lenses/evaluate") {
        lensRequests.push(body);
        return jsonResponse({
          lensId: body.lensId,
          legendTitle: "Livscykel",
          buckets: [
            { bucketKey: "invest", label: "Investera", color: "#10b981", count: 1 },
            { bucketKey: "retire", label: "Avveckla", color: "#f43f5e", count: 1 }
          ],
          nodeStyles: {
            "n-1": { bucketKey: "invest", borderColor: "#10b981", badgeText: "Investera", badgeColor: "#10b981" },
            "n-2": { bucketKey: "retire", borderColor: "#f43f5e", badgeText: "Avveckla", badgeColor: "#f43f5e" }
          }
        });
      }
      return jsonResponse({});
    };

    const wsHandler = {
      onConnect(ws) {
        sockets.push(ws);
        ws.triggerOpen();
        ws.triggerMessage(encodeYjsSyncStep2(serverDoc));
      }
    };

    const harness = await createEaStudioDomainHarness({ fetchHandler, wsHandler });
    try {
      await harness.render();

      await harness.wait(
        () => {
          const c = harness.getCtx();
          return (
            c &&
            c.core.activeBoardId === "board-ea-workflows" &&
            c.core.nodes.length === 2 &&
            c.storage.folders.length === 1 &&
            c.lenses.apmCatalog.some(i => i.id === "app-crm") &&
            c.collab.collabStatus === "synced"
          );
        },
        "workspace catalog + Yjs live status"
      );
      assert.ok(sockets.some(s => s.url.includes("ticket=ticket-ea-domain-123")));

      // Domain slice 4: canvas editing & Yjs sync + page switch
      await harness.runAction(ctx => {
        ctx.editing.handleQuickSpawnNode("appComponentNode", "Ordermotor", "Applikation");
      });
      let ctx = harness.getCtx();
      const spawnedId = ctx.core.selectedNodeId;
      assert.ok(spawnedId, "Quick spawn should select new node");
      assert.equal(ctx.core.nodes.length, 3);
      assert.ok(ctx.collab.yjsNodes?.get(spawnedId), "Spawned node must sync into yjsNodes");

      await harness.runAction(ctxArg => {
        ctxArg.editing.handleUpdateActiveNodeData("label", "Ordermotor v2");
      });
      ctx = harness.getCtx();
      assert.equal(ctx.core.nodes.find(n => n.id === spawnedId)?.data?.label, "Ordermotor v2");

      // Domain slice 3: lenses & APM reference
      await harness.runAction(async ctxArg => {
        await ctxArg.lenses.handleSelectLens("lifecycle");
      });
      await harness.wait(() => harness.getCtx().lenses.lensEvaluation !== null, "lens evaluation result");
      assert.equal(lensRequests.length >= 1, true);

      await harness.runAction(ctxArg => {
        ctxArg.lenses.setActiveLensBucketKey("invest");
      });
      ctx = harness.getCtx();
      assert.equal(ctx.lenses.routingAndLensContext.dimmedNodeIds.has("n-2"), true);
      assert.equal(ctx.lenses.routingAndLensContext.dimmedNodeIds.has("n-1"), false);

      await harness.runAction(ctxArg => {
        ctxArg.lenses.handleAddApmReference({
          id: "app-crm",
          name: "CRM Core",
          type: "Applikation",
          tempo: 8,
          criticality: "High",
          desc: "Kundnav"
        });
      });
      ctx = harness.getCtx();
      assert.equal(ctx.core.nodes.some(n => n.type === "apmRefNode" && n.data?.label === "CRM Core"), true);

      // Page add & switch back restores page-1 nodes
      await harness.runAction(ctxArg => {
        ctxArg.editing.handleAddPage();
      });
      ctx = harness.getCtx();
      assert.equal(ctx.core.pages.length, 2);
      assert.equal(ctx.core.nodes.length, 0);

      await harness.runAction(ctxArg => {
        ctxArg.editing.handleSwitchPage("page-1");
      });
      ctx = harness.getCtx();
      assert.equal(ctx.core.activePageId, "page-1");
      assert.equal(ctx.core.nodes.length, 4);
    } finally {
      await harness.cleanup();
    }
  });
});
