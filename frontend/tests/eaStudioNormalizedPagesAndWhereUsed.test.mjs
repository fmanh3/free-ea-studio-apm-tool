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
  "PointerEvent",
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

async function createDomHarness({ url = "http://localhost:8080/", fetchHandler, mode = "studioProbe" } = {}) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url });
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
  if (win.SVGElement && !win.SVGElement.prototype.getBBox) {
    win.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 100, height: 40 });
  }

  const wsInstances = [];
  const serverDoc = new Y.Doc();
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(wsUrl) {
      this.url = String(wsUrl);
      this.binaryType = "arraybuffer";
      this.readyState = MockWebSocket.CONNECTING;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      wsInstances.push(this);
      queueMicrotask(() => {
        if (this.readyState === MockWebSocket.CLOSED) return;
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.({ type: "open" });
        const payload = encodeYjsSyncStep2(serverDoc);
        this.onmessage?.({
          data: payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
        });
      });
    }

    send() {}
    close(code = 1000, reason = "") {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.({ code, reason, wasClean: code === 1000 });
    }
  }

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

  const matchMediaStub = () => ({
    matches: false,
    media: "",
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {}
  });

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
  setGlobal("PointerEvent", win.PointerEvent || win.MouseEvent);
  setGlobal("KeyboardEvent", win.KeyboardEvent);
  setGlobal("FocusEvent", win.FocusEvent);
  setGlobal("ResizeObserver", ResizeObserverStub);
  setGlobal("DOMMatrixReadOnly", DOMMatrixReadOnlyStub);
  setGlobal("requestAnimationFrame", cb => setTimeout(() => cb(Date.now()), 0));
  setGlobal("cancelAnimationFrame", id => clearTimeout(id));
  setGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  setGlobal("matchMedia", matchMediaStub);
  setGlobal("alert", () => {});
  setGlobal("confirm", () => true);
  setGlobal("prompt", (_msg, fallback) => fallback || "Ny");
  setGlobal("fetch", fetchHandler);
  setGlobal("WebSocket", MockWebSocket);

  win.localStorage.setItem("labb_token", "session-s2-ui-test");
  win.localStorage.setItem("labb_user", JSON.stringify({ name: "Saga Arkitekt", email: "saga@example.org" }));

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;

  let latestCtx = null;
  let elementToRender;

  if (mode === "fullApp") {
    const appMod = await viteServer.ssrLoadModule("/src/App.tsx");
    const App = appMod.default;
    elementToRender = React.createElement(App);
  } else {
    const rfMod = await viteServer.ssrLoadModule("reactflow");
    const ReactFlowProvider = rfMod.ReactFlowProvider;
    const ctxMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioContext.tsx");
    const hookMod = await viteServer.ssrLoadModule("/src/ea-studio/useEaStudio.ts");
    const explorerMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioExplorerSidebar.tsx");
    const inspectorMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioInspectorSidebar.tsx");
    const bannersMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioCanvasOverlays.tsx");
    const EaStudioProvider = ctxMod.EaStudioProvider;
    const useEaStudio = hookMod.useEaStudio;
    const EaStudioExplorerSidebar = explorerMod.EaStudioExplorerSidebar;
    const EaStudioInspectorSidebar = inspectorMod.EaStudioInspectorSidebar;
    const EaStudioCanvasBanners = bannersMod.EaStudioCanvasBanners;

    function Probe() {
      latestCtx = useEaStudio();
      return React.createElement(
        "div",
        { className: "flex" },
        React.createElement(EaStudioCanvasBanners, { isReviewedLocked: false }),
        React.createElement(EaStudioExplorerSidebar, {
          isLeftSidebarOpen: true,
          toggleLeftSidebar: () => {}
        }),
        React.createElement(EaStudioInspectorSidebar, {
          isInspectorOpen: true,
          toggleInspector: () => {},
          setShowChildrenModal: () => {}
        })
      );
    }

    elementToRender = React.createElement(
      ReactFlowProvider,
      null,
      React.createElement(EaStudioProvider, null, React.createElement(Probe))
    );
  }

  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container);

  const render = async () => {
    await act(async () => {
      root.render(elementToRender);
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
      await flushUi(25);
    });
  };

  const click = async element => {
    await act(async () => {
      element.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
      await flushUi(30);
    });
  };

  const cleanup = async () => {
    for (const ws of wsInstances) {
      if (ws.readyState !== MockWebSocket.CLOSED) ws.readyState = MockWebSocket.CLOSED;
    }
    await act(async () => {
      root.unmount();
      await flushUi(80);
    });
    serverDoc.destroy();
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
    render,
    wait,
    runAction,
    click,
    cleanup
  };
}

describe("Del S2 (#353): EA Studio Shadow Removal, Live Hydration, 409 Conflict & APM Lens Where-Used", () => {
  it("never falls back to DEFAULT_APM_CATALOG on /api/graph/nodes 503 and recovers explicitly on retry (ADR 0004)", async () => {
    let failGraph = true;
    const fetchHandler = async input => {
      const parsed = new URL(String(input), "http://localhost:8080");
      if (parsed.pathname === "/api/graph/nodes") {
        if (failGraph) return jsonResponse({ error: "PostgreSQL ej nåbar" }, 503);
        return jsonResponse([
          { id: "app-live-1", name: "Kärnsystem Live", type: "Applikation", tempo: 6, criticality: "Critical" }
        ]);
      }
      if (parsed.pathname === "/api/folders") return jsonResponse([]);
      if (parsed.pathname === "/api/boards") {
        return jsonResponse([{ id: "board-ea-workflows", name: "Huvudtavla", folderId: null, pageCount: 1, revision: 1 }]);
      }
      if (parsed.pathname === "/api/boards/board-ea-workflows") {
        return jsonResponse({
          id: "board-ea-workflows",
          name: "Huvudtavla",
          folderId: null,
          revision: 1,
          pages: [{ id: "page-1", name: "Nuläge", architectureState: "AsIs", reviewStatus: "Draft", revision: 1, nodes: [], edges: [] }]
        });
      }
      if (parsed.pathname === "/api/auth/me") {
        return jsonResponse({
          success: true,
          accessMode: "invite_only",
          user: {
            name: "Saga Arkitekt",
            email: "saga@example.org",
            authMethod: "oidc",
            isRoot: false,
            permissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write"]
          }
        });
      }
      if (parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: "ticket-shadow-check", expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createDomHarness({ fetchHandler, mode: "studioProbe" });
    try {
      await harness.render();
      await harness.wait(
        () => typeof harness.getCtx()?.lenses.apmCatalogError === "string",
        "apmCatalogError set on 503"
      );

      assert.equal(harness.getCtx().lenses.apmCatalog.length, 0, "Zero shadow DEFAULT_APM_CATALOG items allowed");

      // Switch left explorer tab to "APM-Faktabas" and verify explicit error + retry recovery
      const catalogTabBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("APM-Faktabas")
      );
      assert.ok(catalogTabBtn);
      await harness.click(catalogTabBtn);

      await harness.wait(
        () => harness.container.textContent.includes("Kunde inte hämta APM-katalogen"),
        "visible apmCatalogError message in Explorer"
      );
      assert.equal(harness.container.textContent.includes("Gamla Reskontran"), false);

      failGraph = false;
      const retryBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Försök igen")
      );
      assert.ok(retryBtn, "Retry button must appear for APM catalog error");
      await harness.click(retryBtn);

      await harness.wait(
        () => harness.getCtx().lenses.apmCatalog.some(i => i.id === "app-live-1"),
        "live APM catalog loaded after retry"
      );
      assert.equal(harness.getCtx().lenses.apmCatalogError, null);
      assert.ok(harness.container.textContent.includes("Kärnsystem Live"));
    } finally {
      await harness.cleanup();
    }
  });

  it("hydrates live APM metadata via apmObjectId, flags missing catalog refs, saves page via PUT, handles 409 reload & keeps pages on board move", async () => {
    const putPayloads = [];
    const postBoardPayloads = [];
    let return409OnSave = true;
    let currentServerPage = {
      id: "page-1",
      boardId: "board-ea-workflows",
      sortOrder: 0,
      name: "Nuläge",
      architectureState: "AsIs",
      reviewStatus: "Draft",
      revision: 3,
      nodes: [
        {
          id: "n-missing-ref",
          type: "appNode",
          position: { x: 100, y: 100 },
          data: { label: "Borttagen Tjänst", apmObjectId: "app-deleted-999" }
        }
      ],
      edges: []
    };

    const fetchHandler = async (input, init = {}) => {
      const parsed = new URL(String(input), "http://localhost:8080");
      const method = String(init.method || "GET").toUpperCase();
      const body = init.body ? JSON.parse(String(init.body)) : undefined;

      if (method === "GET" && parsed.pathname === "/api/graph/nodes") {
        return jsonResponse([
          {
            id: "app-core-1",
            name: "Kundnav",
            type: "Applikation",
            tempo: 18,
            criticality: "Critical",
            description: "Kärnsystem i katalogen"
          }
        ]);
      }
      if (method === "GET" && parsed.pathname === "/api/folders") {
        return jsonResponse([{ id: "fold-target", name: "Måldomän", parentId: null }]);
      }
      if (method === "GET" && parsed.pathname === "/api/boards") {
        return jsonResponse([
          { id: "board-ea-workflows", name: "Huvudtavla", folderId: null, pageCount: 1, revision: 1 }
        ]);
      }
      if (method === "GET" && parsed.pathname === "/api/boards/board-ea-workflows") {
        return jsonResponse({
          id: "board-ea-workflows",
          name: "Huvudtavla",
          folderId: null,
          revision: 1,
          pages: [currentServerPage]
        });
      }
      if (method === "PUT" && parsed.pathname === "/api/boards/board-ea-workflows/pages/page-1") {
        putPayloads.push(body);
        if (return409OnSave) {
          currentServerPage = {
            ...currentServerPage,
            revision: 4,
            nodes: [
              ...currentServerPage.nodes,
              { id: "n-remote-4", type: "processNode", position: { x: 240, y: 100 }, data: { label: "Serverändring v4" } }
            ]
          };
          return jsonResponse(
            {
              code: "OPTIMISTIC_LOCK_CONFLICT",
              expectedRevision: body.expectedRevision,
              actualRevision: 4,
              error: "Revisionskonflikt på fliken page-1"
            },
            409
          );
        }
        return jsonResponse({ ...currentServerPage, ...body, revision: (body.expectedRevision || 3) + 1 });
      }
      if (method === "POST" && parsed.pathname === "/api/boards") {
        postBoardPayloads.push(body);
        return jsonResponse({ id: body.id, name: body.name, folderId: body.folderId ?? null, pages: [currentServerPage], revision: 2 });
      }
      if (method === "POST" && parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: "ticket-hydration-check", expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createDomHarness({ fetchHandler, mode: "studioProbe" });
    try {
      await harness.render();
      await harness.wait(
        () =>
          harness.getCtx()?.core.activeBoardId === "board-ea-workflows" &&
          harness.getCtx()?.lenses.apmCatalog.length === 1,
        "board + live catalog loaded"
      );

      // Missing catalog object warning should appear on renderedNodes + Inspector when selected
      const missingNode = harness.getCtx().lenses.renderedNodes.find(n => n.id === "n-missing-ref");
      assert.equal(missingNode?.data?.liveApm?.missing, true);

      await harness.runAction(ctx => {
        ctx.core.setSelectedNodeId("n-missing-ref");
      });
      await harness.wait(
        () => harness.container.textContent.includes("Katalogobjekt saknas"),
        "Inspector warns about missing catalog object"
      );

      // Add live APM reference -> writes ONLY apmObjectId, hydrates tempo/criticality live
      await harness.runAction(ctx => {
        ctx.lenses.handleAddApmReference({
          id: "app-core-1",
          name: "Kundnav",
          type: "Applikation",
          tempo: 18,
          criticality: "Critical",
          desc: "Kärnsystem i katalogen"
        });
      });

      const storedLiveNode = harness.getCtx().core.nodes.find(n => n.data?.label === "Kundnav");
      assert.ok(storedLiveNode);
      assert.equal(storedLiveNode.data.apmObjectId, "app-core-1");
      assert.equal(Object.hasOwn(storedLiveNode.data, "reference"), false);
      assert.equal(Object.hasOwn(storedLiveNode.data, "apmId"), false);
      assert.equal(Object.hasOwn(storedLiveNode.data, "tempo"), false);
      assert.equal(Object.hasOwn(storedLiveNode.data, "criticality"), false);

      const yjsStored = harness.getCtx().collab.yjsNodes?.get(storedLiveNode.id);
      assert.equal(yjsStored?.data?.apmObjectId, "app-core-1");
      assert.equal(Object.hasOwn(yjsStored?.data ?? {}, "tempo"), false);
      assert.equal(Object.hasOwn(yjsStored?.data ?? {}, "criticality"), false);

      const renderedLiveNode = harness.getCtx().lenses.renderedNodes.find(n => n.id === storedLiveNode.id);
      assert.equal(renderedLiveNode?.data?.liveApm?.tempo, 18);
      assert.equal(renderedLiveNode?.data?.liveApm?.criticality, "Critical");
      assert.equal(renderedLiveNode?.data?.liveApm?.missing, false);

      // Save triggers PUT /api/boards/board-ea-workflows/pages/page-1 with expectedRevision=3 -> 409 conflict banner + reload button
      await harness.runAction(async ctx => {
        await ctx.storage.handleSaveBoard();
      });
      assert.equal(putPayloads.length, 1);
      assert.equal(putPayloads[0].expectedRevision, 3);
      const savedKundnav = putPayloads[0].nodes.find(n => n.data?.label === "Kundnav");
      assert.equal(savedKundnav?.data?.apmObjectId, "app-core-1");
      assert.equal(Object.hasOwn(savedKundnav?.data ?? {}, "tempo"), false);
      assert.equal(Object.hasOwn(savedKundnav?.data ?? {}, "liveApm"), false);

      await harness.wait(
        () => harness.container.textContent.includes("Ladda om flik"),
        "409 conflict reload button displayed"
      );

      const reloadTabBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Ladda om flik")
      );
      assert.ok(reloadTabBtn);
      await harness.click(reloadTabBtn);

      await harness.wait(
        () => harness.getCtx().core.nodes.some(n => n.id === "n-remote-4"),
        "Reloaded latest server revision 4 nodes"
      );
      assert.equal(harness.getCtx().core.pages[0].revision, 4);

      // Drop board onto folder must omit `pages` so existing pages are never wiped
      await harness.runAction(async ctx => {
        await ctx.storage.handleDropOnFolder(
          {
            preventDefault() {},
            stopPropagation() {},
            dataTransfer: { getData: () => JSON.stringify({ type: "board", id: "board-ea-workflows" }) }
          },
          "fold-target"
        );
      });
      assert.equal(postBoardPayloads.length, 1);
      assert.equal(postBoardPayloads[0].folderId, "fold-target");
      assert.equal(Object.hasOwn(postBoardPayloads[0], "pages"), false);
    } finally {
      await harness.cleanup();
    }
  });

  it("displays Where-used occurrences in ObjectDetailDrawer and jumps into exact EA Studio board/page/node on click", async () => {
    const requestedUrls = [];
    const fetchHandler = async input => {
      const parsed = new URL(String(input), "http://localhost:8080");
      requestedUrls.push(parsed.pathname);

      if (parsed.pathname === "/api/config") {
        return jsonResponse({ oidcClientId: null, appEnv: "development", instanceId: "dev", releaseSha: "abc1234" });
      }
      if (parsed.pathname === "/api/scenarios") return jsonResponse([]);
      if (parsed.pathname === "/api/graph/nodes") {
        return jsonResponse([{ id: "app-1", name: "Kundportal", type: "Applikation", description: "Kundwebb" }]);
      }
      if (parsed.pathname === "/api/graph/edges") return jsonResponse([]);
      if (parsed.pathname === "/api/explorer/objects") {
        return jsonResponse({
          generatedAt: "2026-12-30T14:00:00Z",
          totalCount: 1,
          page: 1,
          pageSize: 25,
          totalPages: 1,
          typeCounts: { Applikation: 1 },
          items: [
            {
              id: "app-1",
              type: "Applikation",
              typeLabel: "Applikation",
              name: "Kundportal",
              description: "Kundwebb",
              sourceOfTruth: "APM",
              evidenceLevel: "Declared",
              confidence: 90,
              derivedSecurity: null,
              relationCount: 0,
              filteredFieldValue: ""
            }
          ]
        });
      }
      if (parsed.pathname === "/api/explorer/objects/Applikation/app-1") {
        return jsonResponse({
          id: "app-1",
          type: "Applikation",
          typeLabel: "Applikation",
          name: "Kundportal",
          description: "Kundwebb",
          sections: [],
          derivedSecurity: null,
          relationGroups: [],
          relationReview: null
        });
      }
      if (parsed.pathname === "/api/objects/app-1/diagram-occurrences") {
        return jsonResponse({
          objectId: "app-1",
          occurrences: [
            {
              boardId: "board-domain-target",
              boardName: "Kundresan 2027",
              folderId: "fold-1",
              folderName: "Kunddomän",
              pageId: "page-target-2",
              pageName: "Målbild Detalj",
              architectureState: "Target",
              reviewStatus: "InReview",
              nodeKind: "apmRefNode",
              label: "Kundportal",
              canvasNodeId: "node-portal-target",
              localChangeStatus: "Förändras"
            }
          ]
        });
      }
      if (parsed.pathname === "/api/folders") {
        return jsonResponse([{ id: "fold-1", name: "Kunddomän", parentId: null }]);
      }
      if (parsed.pathname === "/api/boards") {
        return jsonResponse([
          { id: "board-ea-workflows", name: "Standardtavla", folderId: null, pageCount: 1, revision: 1 },
          { id: "board-domain-target", name: "Kundresan 2027", folderId: "fold-1", pageCount: 2, revision: 1 }
        ]);
      }
      if (parsed.pathname === "/api/boards/board-ea-workflows") {
        return jsonResponse({
          id: "board-ea-workflows",
          name: "Standardtavla",
          folderId: null,
          revision: 1,
          pages: [{ id: "page-1", name: "Översikt", architectureState: "AsIs", reviewStatus: "Draft", revision: 1, nodes: [], edges: [] }]
        });
      }
      if (parsed.pathname === "/api/boards/board-domain-target") {
        return jsonResponse({
          id: "board-domain-target",
          name: "Kundresan 2027",
          folderId: "fold-1",
          revision: 1,
          pages: [
            { id: "page-target-1", name: "Nuläge", architectureState: "AsIs", reviewStatus: "Draft", revision: 1, nodes: [], edges: [] },
            {
              id: "page-target-2",
              name: "Målbild Detalj",
              architectureState: "Target",
              reviewStatus: "InReview",
              revision: 2,
              nodes: [
                {
                  id: "node-portal-target",
                  type: "apmRefNode",
                  position: { x: 140, y: 160 },
                  data: { label: "Kundportal", apmObjectId: "app-1", changeStatus: "Förändras" }
                }
              ],
              edges: []
            }
          ]
        });
      }
      if (parsed.pathname === "/api/auth/me") {
        return jsonResponse({
          success: true,
          accessMode: "invite_only",
          user: {
            name: "Saga Arkitekt",
            email: "saga@example.org",
            authMethod: "oidc",
            isRoot: false,
            permissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write"]
          }
        });
      }
      if (parsed.pathname === "/api/auth/ws-ticket") {
        return jsonResponse({ ticket: "ticket-where-used-jump", expiresInMs: 60000 });
      }
      return jsonResponse({});
    };

    const harness = await createDomHarness({
      url: "http://localhost:8080/?tab=explorer",
      fetchHandler,
      mode: "fullApp"
    });
    try {
      await harness.render();
      await harness.wait(
        () => harness.container.textContent.includes("Kundportal"),
        "Object Explorer rendered Kundportal"
      );

      const objBtn = Array.from(harness.container.querySelectorAll("button")).find(
        b => (b.textContent || "").trim() === "Kundportal"
      );
      assert.ok(objBtn);
      await harness.click(objBtn);

      const drawer = await harness.wait(
        () => harness.container.querySelector('[aria-label="Objektdetaljer"]'),
        "ObjectDetailDrawer opened"
      );
      await harness.wait(
        () =>
          drawer.textContent.includes("Arkitekturtavlor & Vyer") &&
          drawer.textContent.includes("Kundresan 2027") &&
          drawer.textContent.includes("Målbild Detalj"),
        "Where-used occurrence rendered in drawer"
      );
      assert.equal(requestedUrls.includes("/api/objects/app-1/diagram-occurrences"), true);

      const openStudioBtn = Array.from(drawer.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Öppna i EA Studio")
      );
      assert.ok(openStudioBtn, "1-click Open in EA Studio button must exist");
      await harness.click(openStudioBtn);

      await harness.wait(
        () =>
          harness.container.textContent.includes("Kundresan 2027") &&
          harness.container.textContent.includes("Målbild Detalj") &&
          harness.container.textContent.includes("Förändras"),
        "Switched to EA Studio with target board, page and selected node"
      );
      assert.equal(requestedUrls.includes("/api/boards/board-domain-target"), true);
    } finally {
      await harness.cleanup();
    }
  });
});
