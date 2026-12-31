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
  encoding.writeVarUint(encoder, 0); // messageSync
  syncProtocol.writeSyncStep2(encoder, serverDoc);
  return encoding.toUint8Array(encoder);
}

async function flushUi(ms = 25) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function waitFor(predicate, label, timeoutMs = 4000, runAct = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = predicate();
    if (val) return val;
    if (runAct) {
      await runAct(async () => {
        await flushUi(25);
      });
    } else {
      await flushUi(25);
    }
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function createUiHarness({ url = "http://localhost:8080/", fetchHandler, wsHandler } = {}) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url });
  const alerts = [];

  if (!win.HTMLElement.prototype.getBoundingClientRectOriginal) {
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
  }

  Object.defineProperty(win.HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 1200
  });
  Object.defineProperty(win.HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 800
  });

  if (win.SVGElement && !win.SVGElement.prototype.getBBox) {
    win.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 100, height: 40 });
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

  const wsInstances = [];
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(url, protocols = []) {
      this.url = String(url);
      this.protocols = protocols;
      this.readyState = MockWebSocket.CONNECTING;
      this.binaryType = "arraybuffer";
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      this.sentMessages = [];
      wsInstances.push(this);
      queueMicrotask(() => {
        if (this.readyState !== MockWebSocket.CONNECTING) return;
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.({ type: "open" });
        wsHandler?.onOpen?.(this);
      });
    }

    send(data) {
      this.sentMessages.push(data);
      wsHandler?.onSend?.(this, data);
    }

    close(code = 1000, reason = "") {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.({ code, reason, wasClean: code === 1000 });
    }

    emitMessage(payload) {
      if (this.readyState !== MockWebSocket.OPEN) return;
      const buf = payload instanceof Uint8Array
        ? payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
        : payload;
      this.onmessage?.({ data: buf });
    }

    emitServerClose(code, reason = "") {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.({ code, reason, wasClean: false });
    }
  }

  const matchMediaStub = () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false
  });

  const alertStub = msg => {
    alerts.push(String(msg));
  };

  Object.assign(win, {
    ResizeObserver: ResizeObserverStub,
    DOMMatrixReadOnly: DOMMatrixReadOnlyStub,
    matchMedia: matchMediaStub,
    alert: alertStub,
    confirm: () => true,
    prompt: (_msg, fallback) => fallback || "Ny",
    fetch: fetchHandler,
    WebSocket: MockWebSocket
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
  setGlobal("KeyboardEvent", win.KeyboardEvent);
  setGlobal("FocusEvent", win.FocusEvent);
  setGlobal("ResizeObserver", ResizeObserverStub);
  setGlobal("DOMMatrixReadOnly", DOMMatrixReadOnlyStub);
  setGlobal("requestAnimationFrame", cb => setTimeout(() => cb(Date.now()), 0));
  setGlobal("cancelAnimationFrame", id => clearTimeout(id));
  setGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  setGlobal("matchMedia", matchMediaStub);
  setGlobal("alert", alertStub);
  setGlobal("confirm", () => true);
  setGlobal("prompt", (_msg, fallback) => fallback || "Ny");
  setGlobal("fetch", fetchHandler);
  setGlobal("WebSocket", MockWebSocket);

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;

  const appMod = await viteServer.ssrLoadModule("/src/App.tsx");
  const App = appMod.default;

  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container);

  const renderApp = async () => {
    await act(async () => {
      root.render(React.createElement(App));
      await flushUi(30);
    });
  };

  const setInputValue = async (input, value) => {
    await act(async () => {
      const prev = input.value;
      const protoSetter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
      if (protoSetter) {
        protoSetter.call(input, value);
      } else {
        input.value = value;
      }
      if (input._valueTracker) {
        input._valueTracker.setValue(prev);
      }
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      input.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(10);
    });
  };

  const click = async element => {
    await act(async () => {
      element.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
      await flushUi(30);
    });
  };

  const submitForm = async form => {
    await act(async () => {
      const submitBtn = form.querySelector('button[type="submit"]');
      if (typeof form.requestSubmit === "function") {
        form.requestSubmit(submitBtn || undefined);
      } else if (submitBtn) {
        submitBtn.click();
      } else {
        form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      }
      await flushUi(40);
    });
  };

  const findButtonByText = snippet =>
    Array.from(container.querySelectorAll("button")).find(btn => (btn.textContent || "").includes(snippet));

  const cleanup = async () => {
    for (const ws of wsInstances) {
      if (ws.readyState !== MockWebSocket.CLOSED) {
        ws.readyState = MockWebSocket.CLOSED;
      }
    }
    await act(async () => {
      root.unmount();
      await flushUi(10);
    });
    await win.close();
    for (const [key, desc] of savedGlobals.entries()) {
      if (desc === undefined) {
        delete globalThis[key];
      } else {
        Object.defineProperty(globalThis, key, desc);
      }
    }
  };

  const wait = (predicate, label, timeoutMs = 4000) => waitFor(predicate, label, timeoutMs, act);

  return {
    win,
    container,
    alerts,
    wsInstances,
    act,
    wait,
    renderApp,
    setInputValue,
    click,
    submitForm,
    findButtonByText,
    cleanup
  };
}

function createApiRouter(overrides = {}) {
  const requests = [];
  const defaultBoardsList = [
    { id: "board-ea-workflows", name: "Huvudtavla Arkitektur", folderId: "folder-1", pageCount: 2 },
    { id: "board-domain-2", name: "Kundresa Målbild", folderId: "folder-1", pageCount: 1 }
  ];
  const boardsById = {
    "board-ea-workflows": {
      id: "board-ea-workflows",
      name: "Huvudtavla Arkitektur",
      folderId: "folder-1",
      pages: [
        {
          id: "page-1",
          name: "Översikt",
          architectureState: "AsIs",
          reviewStatus: "Draft",
          revision: 1,
          nodes: [
            {
              id: "node-1",
              type: "appNode",
              position: { x: 100, y: 100 },
              data: { label: "Orderportal" }
            }
          ],
          edges: []
        },
        { id: "page-2", name: "Detaljvy", architectureState: "Target", reviewStatus: "Draft", revision: 1, nodes: [], edges: [] }
      ]
    },
    "board-domain-2": {
      id: "board-domain-2",
      name: "Kundresa Målbild",
      folderId: "folder-1",
      pages: [{ id: "page-kr-1", name: "Kundflöde", nodes: [], edges: [] }]
    }
  };

  const handler = async (urlInput, init = {}) => {
    const rawUrl = String(urlInput);
    const parsedUrl = new URL(rawUrl, "http://localhost:8080");
    const method = String(init.method || "GET").toUpperCase();
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, path: parsedUrl.pathname + parsedUrl.search, headers: init.headers || {}, body });

    if (overrides.onRequest) {
      const custom = await overrides.onRequest({ method, pathname: parsedUrl.pathname, search: parsedUrl.search, body, init });
      if (custom) return custom;
    }

    if (method === "GET" && parsedUrl.pathname === "/api/config") {
      return jsonResponse({
        oidcClientId: null,
        appEnv: "development",
        instanceId: "dev",
        releaseSha: "885244bcdef12345"
      });
    }
    if (method === "GET" && parsedUrl.pathname === "/api/scenarios") {
      return jsonResponse([]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/graph/nodes") {
      return jsonResponse([]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/graph/edges") {
      return jsonResponse([]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/folders") {
      return jsonResponse([{ id: "folder-1", name: "Kärnförmågor", parentId: null }]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/boards") {
      return jsonResponse(defaultBoardsList);
    }
    if (method === "GET" && parsedUrl.pathname.startsWith("/api/boards/")) {
      const id = decodeURIComponent(parsedUrl.pathname.slice("/api/boards/".length));
      const board = boardsById[id];
      return board ? jsonResponse(board) : jsonResponse({ error: "Not found" }, 404);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/auth/me") {
      return jsonResponse({
        success: true,
        accessMode: "invite_only",
        user: {
          name: "Test Arkitekt",
          email: "arkitekt@example.org",
          authMethod: "oidc",
          isRoot: false,
          permissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write"]
        }
      });
    }
    if (method === "POST" && parsedUrl.pathname === "/api/auth/logout") {
      return jsonResponse({ success: true });
    }
    if (method === "POST" && parsedUrl.pathname === "/api/auth/mcp-token") {
      return jsonResponse({
        success: true,
        token: "mcp-short-token-60m",
        scope: "mcp",
        expiresInSeconds: 3600,
        endpoint: "/api/mcp"
      });
    }
    if (method === "POST" && parsedUrl.pathname === "/api/auth/ws-ticket") {
      return jsonResponse({ ticket: "ticket-ui-test-123456", expiresInMs: 60000 });
    }
    if (method === "POST" && parsedUrl.pathname === "/api/boards") {
      return jsonResponse({ success: true });
    }
    const pagePutMatch = parsedUrl.pathname.match(/^\/api\/boards\/([^/]+)\/pages\/([^/]+)$/);
    if (method === "PUT" && pagePutMatch) {
      const boardId = decodeURIComponent(pagePutMatch[1]);
      const pageId = decodeURIComponent(pagePutMatch[2]);
      return jsonResponse({
        id: pageId,
        boardId,
        sortOrder: 0,
        name: body?.name || "Översikt",
        architectureState: body?.architectureState || "AsIs",
        reviewStatus: body?.reviewStatus || "Draft",
        nodes: body?.nodes || [],
        edges: body?.edges || [],
        revision: typeof body?.expectedRevision === "number" ? body.expectedRevision + 1 : 2
      });
    }

    return jsonResponse({});
  };

  return { handler, requests };
}

describe("Frontend UI Critical Behavioral Flows (#251)", () => {
  it("handles password login failure, valid login into workspace, and explicit logout back to LoginScreen", async () => {
    const api = createApiRouter({
      onRequest: async ({ method, pathname, body }) => {
        if (method === "POST" && pathname === "/api/auth/login") {
          if (body?.password === "fel-losen") {
            return jsonResponse({ success: false, error: "Ogiltigt lösenord." }, 401);
          }
          return jsonResponse({
            success: true,
            token: "session-jwt-valid",
            accessMode: "invite_only",
            user: {
              name: "Test Arkitekt",
              email: "arkitekt@example.org",
              isRoot: false,
              permissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write"]
            }
          });
        }
        return null;
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      await ui.renderApp();
      assert.ok(ui.container.textContent.includes("EA Workspace"));
      await ui.wait(
        () => ui.container.textContent.includes("DEV · dev"),
        "environment/instance badge on LoginScreen (#269)"
      );

      const pwInput = ui.container.querySelector('input[type="password"]');
      const form = ui.container.querySelector("form");
      assert.ok(pwInput && form, "Login form should be rendered");

      // Wrong password -> displays server error, stays unauthenticated
      await ui.setInputValue(pwInput, "fel-losen");
      await ui.submitForm(form);
      await ui.wait(() => ui.container.textContent.includes("Ogiltigt lösenord."), "invalid login error message");
      assert.equal(ui.win.localStorage.getItem("labb_token"), null);

      // Valid password -> persists session and mounts authenticated workspace bar
      await ui.setInputValue(pwInput, "ratt-losen");
      await ui.submitForm(form);
      await ui.wait(() => ui.container.textContent.includes("Test Arkitekt"), "authenticated user display");
      assert.equal(ui.win.localStorage.getItem("labb_token"), "session-jwt-valid");
      assert.ok(ui.findButtonByText("EA Studio (Process & Arkitektur)"));
      const envBadge = await ui.wait(
        () => ui.container.querySelector('[data-testid="instance-env-badge"]'),
        "instance environment badge in workspace top bar (#269)"
      );
      assert.ok(envBadge.textContent.includes("DEV · dev"), `Expected DEV · dev badge, got ${envBadge.textContent}`);
      assert.ok(ui.container.textContent.includes("885244b"), "Expected short releaseSha in workspace bar");

      // Mint short-lived scoped MCP token from workspace top bar (#266)
      const mcpTokenBtn = ui.findButtonByText("MCP-token (1h)");
      assert.ok(mcpTokenBtn, "MCP-token (1h) button should be rendered");
      await ui.click(mcpTokenBtn);
      await ui.wait(() => ui.container.textContent.includes("MCP-token kopierad"), "short-lived MCP token status");
      assert.equal(
        api.requests.some(r => r.method === "POST" && r.path === "/api/auth/mcp-token"),
        true,
        "Expected POST /api/auth/mcp-token request"
      );

      // Logout -> invokes /api/auth/logout, clears storage, returns to LoginScreen
      const logoutBtn = ui.findButtonByText("Logga ut");
      assert.ok(logoutBtn, "Logout button should be rendered");
      await ui.click(logoutBtn);
      await ui.wait(() => ui.container.textContent.includes("Lås upp med lösenord"), "return to LoginScreen after logout");
      assert.equal(ui.win.localStorage.getItem("labb_token"), null);
      assert.equal(
        api.requests.some(r => r.method === "POST" && r.path === "/api/auth/logout"),
        true,
        "Expected /api/auth/logout call on logout"
      );
    } finally {
      await ui.cleanup();
    }
  });

  it("opens EA Studio default board and switches to another board from the explorer sidebar", async () => {
    const api = createApiRouter();
    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-token-board");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Karin EA", email: "karin@example.org" }));

      await ui.renderApp();
      const studioBtn = await ui.wait(() => ui.findButtonByText("EA Studio (Process & Arkitektur)"), "EA Studio switch button");
      await ui.click(studioBtn);

      await ui.wait(() => ui.container.textContent.includes("Huvudtavla Arkitektur"), "default board loaded");
      assert.ok(ui.container.textContent.includes("Översikt"), "First board tab should render");
      assert.ok(ui.container.textContent.includes("Detaljvy"), "Second board tab should render");

      const secondBoardItem = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("div")).find(
            el => (el.textContent || "").includes("Kundresa Målbild") && el.getAttribute("draggable") === "true"
          ),
        "second board sidebar item"
      );
      await ui.click(secondBoardItem);

      await ui.wait(() => ui.container.textContent.includes("Kundflöde"), "switched board page rendered");
      assert.equal(
        api.requests.some(r => r.method === "GET" && r.path === "/api/boards/board-domain-2"),
        true,
        "Expected GET /api/boards/board-domain-2 on sidebar click"
      );
    } finally {
      await ui.cleanup();
    }
  });

  it("saves active page to /api/boards/:id/pages/:pageId with expectedRevision and surfaces visible 503 alert banner with retry recovery (ADR 0004)", async () => {
    let saveAttempts = 0;
    const api = createApiRouter({
      onRequest: async ({ method, pathname, body }) => {
        if (method === "PUT" && pathname === "/api/boards/board-ea-workflows/pages/page-1") {
          saveAttempts += 1;
          if (saveAttempts === 1) {
            return jsonResponse({ error: "PostgreSQL ej nåbar" }, 503);
          }
          return jsonResponse({
            id: "page-1",
            boardId: "board-ea-workflows",
            sortOrder: 0,
            name: body?.name || "Översikt",
            architectureState: body?.architectureState || "AsIs",
            reviewStatus: body?.reviewStatus || "Draft",
            nodes: body?.nodes || [],
            edges: body?.edges || [],
            revision: 2
          });
        }
        return null;
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-token-save");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Spara Testare", email: "save@example.org" }));

      await ui.renderApp();
      const studioBtn = await ui.wait(() => ui.findButtonByText("EA Studio (Process & Arkitektur)"), "EA Studio switch button");
      await ui.click(studioBtn);
      await ui.wait(() => ui.container.textContent.includes("Huvudtavla Arkitektur"), "default board loaded");

      const saveBtn = ui.findButtonByText("Spara tavla");
      assert.ok(saveBtn, "Save board button should exist");
      await ui.click(saveBtn);

      const alertBanner = await ui.wait(
        () => ui.container.querySelector('[role="alert"]'),
        "visible 503 saveError alert banner"
      );
      assert.ok(alertBanner.textContent.includes("Kunde inte spara"));
      assert.ok(alertBanner.textContent.includes("503"));

      const retrySaveBtn = ui.findButtonByText("Försök igen");
      assert.ok(retrySaveBtn, "Retry save button should appear in error banner");
      await ui.click(retrySaveBtn);

      await ui.wait(() => !ui.container.querySelector('[role="alert"]')?.textContent?.includes("Kunde inte spara"), "save error banner cleared after 200");
      const putPages = api.requests.filter(
        r => r.method === "PUT" && r.path === "/api/boards/board-ea-workflows/pages/page-1"
      );
      assert.equal(putPages.length, 2);
      assert.equal(putPages[0].body.expectedRevision, 1);
      assert.equal(putPages[0].body.nodes.length, 1);
      assert.ok(ui.alerts.some(msg => msg.includes("Sparat!")));
    } finally {
      await ui.cleanup();
    }
  });

  it("connects Yjs WebSocket with single-use ticket, shows Yjs Live, shows 503 banner on 4503, and logs out on repeated 4401 (#240/#241)", async () => {
    let ticketCounter = 0;
    let rejectAuthWith4401 = false;
    const serverDoc = new Y.Doc();
    serverDoc.getMap("nodes").set("node-remote-1", {
      id: "node-remote-1",
      type: "appNode",
      position: { x: 240, y: 160 },
      data: { label: "Remote Yjs App" }
    });

    const api = createApiRouter({
      onRequest: async ({ method, pathname }) => {
        if (method === "POST" && pathname === "/api/auth/ws-ticket") {
          ticketCounter += 1;
          return jsonResponse({ ticket: `ticket-seq-${ticketCounter}-abcdef`, expiresInMs: 60000 });
        }
        return null;
      }
    });

    const ui = await createUiHarness({
      fetchHandler: api.handler,
      wsHandler: {
        onOpen: ws => {
          if (rejectAuthWith4401) {
            ws.emitServerClose(4401, "Unauthorized");
            return;
          }
          // Reply with genuine Yjs SyncStep2 frame so y-websocket WebsocketProvider emits synced=true
          ws.emitMessage(encodeYjsSyncStep2(serverDoc));
        }
      }
    });

    try {
      ui.win.localStorage.setItem("labb_token", "session-token-ws");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "WS Samarbetare", email: "ws@example.org" }));

      await ui.renderApp();
      const studioBtn = await ui.wait(() => ui.findButtonByText("EA Studio (Process & Arkitektur)"), "EA Studio switch button");
      await ui.click(studioBtn);

      await ui.wait(() => ui.container.textContent.includes("Yjs Live"), "Yjs Live indicator after ticketed sync");
      assert.ok(ui.wsInstances.length >= 1, "Expected WebSocketProvider to open WebSocket");
      const activeWs = ui.wsInstances[ui.wsInstances.length - 1];
      const firstTicketMatch = activeWs.url.match(/ticket=([^&]+)/);
      assert.ok(
        activeWs.url.includes("/ws/board-ea-workflows-page-1") && firstTicketMatch,
        `Expected room & single-use ticket in WS URL, got ${activeWs.url}`
      );
      const firstTicket = firstTicketMatch[1];

      // Simulate server closing with 4503 (Service Unavailable)
      await ui.act(async () => {
        activeWs.emitServerClose(4503, "Database unavailable");
        await flushUi(30);
      });
      await ui.wait(() => ui.container.textContent.includes("Yjs 503"), "Yjs 503 indicator");
      const reconnectAlert = await ui.wait(
        () => ui.container.querySelector('[role="alert"]'),
        "collabError alert banner on 4503"
      );
      assert.ok(reconnectAlert.textContent.includes("Återanslut Yjs"));

      // Manual reconnect acquires a fresh single-use ticket
      const countBeforeReconnect = ui.wsInstances.length;
      const retryCollabBtn = ui.findButtonByText("Återanslut Yjs");
      assert.ok(retryCollabBtn);
      await ui.click(retryCollabBtn);
      const reconnectedWs = await ui.wait(
        () => (ui.wsInstances.length > countBeforeReconnect ? ui.wsInstances[ui.wsInstances.length - 1] : null),
        "new WebSocket created after reconnect"
      );
      await ui.wait(() => ui.container.textContent.includes("Yjs Live"), "reconnected Yjs Live status");
      const secondTicketMatch = reconnectedWs.url.match(/ticket=([^&]+)/);
      assert.ok(secondTicketMatch && secondTicketMatch[1] !== firstTicket, `Expected fresh ticket, got ${reconnectedWs.url}`);

      // Next WebSocket connections fail auth with 4401 before syncing -> double 4401 forces logout back to LoginScreen
      rejectAuthWith4401 = true;
      await ui.act(async () => {
        reconnectedWs.emitServerClose(4401, "Unauthorized");
        await flushUi(30);
      });
      await ui.wait(() => ui.container.textContent.includes("Lås upp med lösenord"), "forced logout on double 4401", 5000);
      assert.equal(ui.win.localStorage.getItem("labb_token"), null);
    } finally {
      serverDoc.destroy();
      await ui.cleanup();
    }
  });

  it("renders production customer instance badge and short release SHA from /api/config (#269)", async () => {
    const api = createApiRouter({
      onRequest: async ({ method, pathname }) => {
        if (method === "GET" && pathname === "/api/config") {
          return jsonResponse({
            oidcClientId: null,
            appEnv: "production",
            instanceId: "kund-nord",
            releaseSha: "fedcba9876543210"
          });
        }
        return null;
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-token-prod");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Prod Arkitekt", email: "prod@example.org" }));

      await ui.renderApp();
      const prodBadge = await ui.wait(
        () => ui.container.querySelector('[data-testid="instance-env-badge"]'),
        "production instance badge"
      );
      assert.ok(
        prodBadge.textContent.includes("PROD · kund-nord"),
        `Expected PROD · kund-nord badge, got ${prodBadge.textContent}`
      );
      assert.ok(ui.container.textContent.includes("fedcba9"), "Expected short production SHA in top bar");
    } finally {
      await ui.cleanup();
    }
  });

  it("renders central SSO broker link and hides password form when passwordLoginEnabled=false (#280)", async () => {
    const api = createApiRouter({
      onRequest: async ({ method, pathname }) => {
        if (method === "GET" && pathname === "/api/config") {
          return jsonResponse({
            oidcClientId: null,
            appEnv: "production",
            instanceId: "cust-nord",
            releaseSha: "1234567abcdef012",
            passwordLoginEnabled: false,
            authBrokerUrl: "https://control.example.org"
          });
        }
        return null;
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      await ui.renderApp();
      const brokerLink = await ui.wait(
        () => ui.container.querySelector('[data-testid="broker-sso-login-link"]'),
        "central SSO broker link"
      );
      const href = brokerLink.getAttribute("href") || "";
      assert.equal(
        href,
        "https://control.example.org/auth/broker/start?instance=cust-nord&return_origin=http%3A%2F%2Flocalhost%3A8080"
      );
      assert.equal(ui.container.textContent.includes("Lås upp med lösenord"), false);
      assert.equal(ui.container.querySelector('input[type="password"]'), null);
    } finally {
      await ui.cleanup();
    }
  });

  it("exchanges #broker_ticket URL hash via /api/auth/broker-exchange, strips hash, and opens workspace (#280)", async () => {
    const api = createApiRouter({
      onRequest: async ({ method, pathname, body }) => {
        if (method === "GET" && pathname === "/api/config") {
          return jsonResponse({
            oidcClientId: null,
            appEnv: "staging",
            instanceId: "ephem-demo",
            releaseSha: "1234567abcdef012",
            passwordLoginEnabled: true,
            authBrokerUrl: "https://control.example.org"
          });
        }
        if (method === "POST" && pathname === "/api/auth/broker-exchange") {
          assert.equal(body?.ticket, "sample-ed25519-jws");
          return jsonResponse({
            success: true,
            token: "broker-session-token-1",
            accessMode: "invite_only",
            user: {
              name: "Broker Arkitekt",
              email: "broker@example.org",
              authMethod: "oidc",
              isRoot: false,
              permissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write"]
            }
          });
        }
        return null;
      }
    });

    const ui = await createUiHarness({
      url: "http://localhost:8080/#broker_ticket=sample-ed25519-jws",
      fetchHandler: api.handler
    });
    try {
      await ui.renderApp();
      const badge = await ui.wait(
        () => ui.container.querySelector('[data-testid="instance-env-badge"]'),
        "authenticated workspace after broker exchange"
      );
      assert.ok(badge.textContent.includes("STAGE · ephem-demo"));
      assert.equal(ui.win.localStorage.getItem("labb_token"), "broker-session-token-1");
      assert.equal(ui.win.location.hash, "");
    } finally {
      await ui.cleanup();
    }
  });
});
