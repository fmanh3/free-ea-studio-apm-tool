import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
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

async function flushUi(ms = 25) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function waitFor(predicate, label, timeoutMs = 4500, runAct = null) {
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

async function createUiHarness({ url = "http://localhost:8080/", fetchHandler } = {}) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url });
  const copiedTexts = [];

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

  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(wsUrl) {
      this.url = String(wsUrl);
      this.readyState = MockWebSocket.CONNECTING;
      this.binaryType = "arraybuffer";
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      queueMicrotask(() => {
        if (this.readyState !== MockWebSocket.CONNECTING) return;
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.({ type: "open" });
      });
    }

    send() {}
    close(code = 1000, reason = "") {
      if (this.readyState === MockWebSocket.CLOSED) return;
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.({ code, reason, wasClean: code === 1000 });
    }
  }

  const clipboardStub = {
    writeText: async text => {
      copiedTexts.push(String(text));
    }
  };
  Object.defineProperty(win.navigator, "clipboard", {
    configurable: true,
    value: clipboardStub
  });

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

  Object.assign(win, {
    ResizeObserver: ResizeObserverStub,
    DOMMatrixReadOnly: DOMMatrixReadOnlyStub,
    matchMedia: matchMediaStub,
    alert: () => {},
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
  setGlobal("alert", () => {});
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
      await flushUi(15);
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

  const wait = (predicate, label, timeoutMs = 4500) => waitFor(predicate, label, timeoutMs, act);

  return {
    win,
    container,
    copiedTexts,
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

function createRbacApiRouter({ authMeStatus = 200, authMePayload, onRequest } = {}) {
  const requests = [];

  const iamState = {
    policy: {
      accessMode: "invite_only",
      defaultGroupId: "sys-grp-readers",
      updatedBy: "root@example.org",
      updatedAt: "2026-12-31T10:00:00.000Z"
    },
    roles: [
      {
        id: "sys-role-apm-reader",
        name: "APM Läsare",
        description: "Läsrättighet i APM Lens.",
        appScope: "apm",
        permissions: ["apm.read"],
        isSystem: true,
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:00:00.000Z"
      },
      {
        id: "sys-role-apm-architect",
        name: "APM Arkitekt",
        description: "Läsa och skriva i APM Lens samt MCP.",
        appScope: "apm",
        permissions: ["apm.read", "apm.write", "apm.mcp"],
        isSystem: true,
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:00:00.000Z"
      },
      {
        id: "sys-role-studio-modeler",
        name: "EA Studio Modellerare",
        description: "Rita, redigera och spara i EA Studio.",
        appScope: "studio",
        permissions: ["studio.read", "studio.write"],
        isSystem: true,
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:00:00.000Z"
      }
    ],
    groups: [
      {
        id: "sys-grp-readers",
        name: "Läsare",
        description: "Skrivskyddad läsrättighet i APM Lens och EA Studio.",
        roleIds: ["sys-role-apm-reader"],
        isSystem: true,
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:00:00.000Z"
      },
      {
        id: "sys-grp-architects",
        name: "Arkitekt & Modellerare",
        description: "Full läs- och skrivrättighet i APM och Studio.",
        roleIds: ["sys-role-apm-architect", "sys-role-studio-modeler"],
        isSystem: true,
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:00:00.000Z"
      }
    ],
    users: [
      {
        email: "root@example.org",
        displayName: "Instans Root",
        status: "active",
        isRoot: true,
        isEnvBootstrappedRoot: true,
        groupIds: [],
        directRoleIds: [],
        effectivePermissions: [
          "apm.read",
          "apm.write",
          "apm.govern",
          "apm.mcp",
          "studio.read",
          "studio.write",
          "instance.admin"
        ],
        invitedBy: "system",
        invitedAt: "2026-12-31T10:00:00.000Z",
        lastLoginAt: "2026-12-31T10:05:00.000Z",
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:05:00.000Z"
      },
      {
        email: "member@example.org",
        displayName: "Aktiv Medlem",
        status: "active",
        isRoot: false,
        isEnvBootstrappedRoot: false,
        groupIds: ["sys-grp-readers"],
        directRoleIds: [],
        effectivePermissions: ["apm.read", "studio.read"],
        invitedBy: "root@example.org",
        invitedAt: "2026-12-31T10:00:00.000Z",
        lastLoginAt: "2026-12-31T10:10:00.000Z",
        createdAt: "2026-12-31T10:00:00.000Z",
        updatedAt: "2026-12-31T10:10:00.000Z"
      }
    ]
  };

  const computeEffectivePerms = user => {
    if (user.isRoot) {
      return ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write", "instance.admin"];
    }
    const roleIds = new Set(user.directRoleIds || []);
    for (const gid of user.groupIds || []) {
      const grp = iamState.groups.find(g => g.id === gid);
      for (const rid of grp?.roleIds || []) roleIds.add(rid);
    }
    const permSet = new Set();
    for (const rid of roleIds) {
      const role = iamState.roles.find(r => r.id === rid);
      for (const p of role?.permissions || []) permSet.add(p);
    }
    return Array.from(permSet);
  };

  const handler = async (urlInput, init = {}) => {
    const parsedUrl = new URL(String(urlInput), "http://localhost:8080");
    const method = String(init.method || "GET").toUpperCase();
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, path: parsedUrl.pathname + parsedUrl.search, body });

    if (onRequest) {
      const custom = await onRequest({ method, pathname: parsedUrl.pathname, body });
      if (custom) return custom;
    }

    if (method === "GET" && parsedUrl.pathname === "/api/config") {
      return jsonResponse({
        oidcClientId: null,
        appEnv: "production",
        instanceId: "cust-rbac",
        releaseSha: "abcdef1234567890"
      });
    }
    if (method === "GET" && parsedUrl.pathname === "/api/auth/me") {
      return jsonResponse(authMePayload, authMeStatus);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/admin/iam/summary") {
      return jsonResponse(structuredClone(iamState));
    }
    if (method === "PUT" && parsedUrl.pathname === "/api/admin/iam/policy") {
      iamState.policy = {
        accessMode: body.accessMode,
        defaultGroupId: body.defaultGroupId,
        updatedBy: "root@example.org",
        updatedAt: "2026-12-31T12:00:00.000Z"
      };
      return jsonResponse({ success: true, policy: iamState.policy });
    }
    if (method === "POST" && parsedUrl.pathname === "/api/admin/iam/users") {
      const created = {
        email: body.email,
        displayName: body.displayName || null,
        status: body.status || "invited",
        isRoot: Boolean(body.isRoot),
        isEnvBootstrappedRoot: false,
        groupIds: body.groupIds || [],
        directRoleIds: body.directRoleIds || [],
        effectivePermissions: [],
        invitedBy: "root@example.org",
        invitedAt: "2026-12-31T12:01:00.000Z",
        lastLoginAt: null,
        createdAt: "2026-12-31T12:01:00.000Z",
        updatedAt: "2026-12-31T12:01:00.000Z"
      };
      created.effectivePermissions = computeEffectivePerms(created);
      iamState.users = [...iamState.users.filter(u => u.email !== created.email), created];
      return jsonResponse({ success: true, user: created, revokedSessions: 0 }, 201);
    }
    if (method === "PATCH" && parsedUrl.pathname.startsWith("/api/admin/iam/users/")) {
      const targetEmail = decodeURIComponent(parsedUrl.pathname.slice("/api/admin/iam/users/".length));
      const idx = iamState.users.findIndex(u => u.email === targetEmail);
      if (idx === -1) return jsonResponse({ error: "Not found" }, 404);
      const updated = { ...iamState.users[idx], ...body };
      updated.effectivePermissions = computeEffectivePerms(updated);
      iamState.users[idx] = updated;
      return jsonResponse({ success: true, user: updated, revokedSessions: updated.status === "disabled" ? 1 : 0 });
    }
    if (method === "POST" && parsedUrl.pathname.match(/^\/api\/admin\/iam\/roles\/([^/]+)\/duplicate$/)) {
      const sourceId = parsedUrl.pathname.split("/")[5];
      const source = iamState.roles.find(r => r.id === sourceId);
      const copy = {
        id: `role-copy-${Date.now()}`,
        name: body?.name || `${source.name} (Kopia)`,
        description: source.description,
        appScope: source.appScope,
        permissions: [...source.permissions],
        isSystem: false,
        createdAt: "2026-12-31T12:05:00.000Z",
        updatedAt: "2026-12-31T12:05:00.000Z"
      };
      iamState.roles = [...iamState.roles, copy];
      return jsonResponse({ success: true, role: copy }, 201);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/scenarios") return jsonResponse([]);
    if (method === "GET" && parsedUrl.pathname === "/api/graph/nodes") {
      return jsonResponse([{ id: "app-1", type: "Applikation", name: "CRM Core", description: "Kundsystem" }]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/graph/edges") return jsonResponse([]);
    if (method === "GET" && parsedUrl.pathname === "/api/seams") return jsonResponse([]);
    if (method === "GET" && parsedUrl.pathname === "/api/proposals") {
      return jsonResponse([
        {
          id: "prop-1",
          title: "Sätt SLO",
          targetEntity: "CRM Core",
          targetType: "Applikation",
          field: "targetAvailabilitySlo",
          currentValue: "–",
          proposedValue: "99.9%",
          rationale: "Loggdata",
          confidence: 90,
          agentSource: "MCP",
          status: "pending",
          timestamp: "2026-12-31"
        }
      ]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/structural-proposals") {
      return jsonResponse({ proposals: [], ignoredKeys: [] });
    }
    if (method === "GET" && parsedUrl.pathname === "/api/folders") {
      return jsonResponse([{ id: "folder-1", name: "Kärndomän", parentId: null }]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/boards") {
      return jsonResponse([
        { id: "board-ea-workflows", name: "Huvudtavla Arkitektur", folderId: "folder-1", pageCount: 1 }
      ]);
    }
    if (method === "GET" && parsedUrl.pathname === "/api/boards/board-ea-workflows") {
      return jsonResponse({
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
            nodes: [],
            edges: []
          }
        ]
      });
    }
    if (method === "POST" && parsedUrl.pathname === "/api/auth/ws-ticket") {
      return jsonResponse({ ticket: "ticket-ui-test-rbac", expiresInMs: 60000 });
    }
    return jsonResponse({});
  };

  return { handler, requests };
}

describe("Del A3 (#308): Miljö-Admin UI & Behörighetsstyrt Gränssnitt i APM Lens och EA Studio", () => {
  it("shows only EA Studio and auto-selects it when user has only studio.read + studio.write (Acceptanskriterium 1)", async () => {
    const api = createRbacApiRouter({
      authMePayload: {
        success: true,
        accessMode: "invite_only",
        user: {
          name: "Konsult Modellerare",
          email: "modeler@partner.example.org",
          authMethod: "oidc",
          isRoot: false,
          permissions: ["studio.read", "studio.write"]
        }
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-studio-only");
      ui.win.localStorage.setItem(
        "labb_user",
        JSON.stringify({ name: "Konsult Modellerare", email: "modeler@partner.example.org" })
      );

      await ui.renderApp();
      await ui.wait(
        () => ui.container.textContent.includes("Huvudtavla Arkitektur"),
        "EA Studio auto-selected and board loaded for studio-only user"
      );

      assert.equal(ui.findButtonByText("APM Lens (Portfolio & Sömmar)"), undefined);
      assert.equal(ui.findButtonByText("Miljö-Admin"), undefined);
      assert.equal(ui.findButtonByText("MCP-token (1h)"), undefined);
      assert.ok(ui.findButtonByText("EA Studio (Process & Arkitektur)"));
      assert.equal(ui.container.querySelector('[data-testid="studio-readonly-banner"]'), null);
    } finally {
      await ui.cleanup();
    }
  });

  it("renders read-only banners and disables write/govern controls in domain_open reader mode across APM Lens & EA Studio", async () => {
    const api = createRbacApiRouter({
      authMePayload: {
        success: true,
        accessMode: "domain_open",
        user: {
          name: "Kollega Läsare",
          email: "reader@example.org",
          authMethod: "oidc",
          isRoot: false,
          permissions: ["apm.read", "studio.read"]
        }
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-readonly-user");
      ui.win.localStorage.setItem(
        "labb_user",
        JSON.stringify({ name: "Kollega Läsare", email: "reader@example.org" })
      );

      await ui.renderApp();
      await ui.wait(
        () => ui.container.querySelector('[data-testid="apm-readonly-banner"]'),
        "APM Lens read-only banner rendered"
      );
      assert.equal(ui.findButtonByText("Miljö-Admin"), undefined);
      assert.equal(ui.findButtonByText("MCP-token (1h)"), undefined);

      const catalogBtn = await ui.wait(() => ui.findButtonByText("Registrera & Redigera"), "Catalog sidebar button");
      await ui.click(catalogBtn);
      const createNodeBtn = await ui.wait(() => ui.findButtonByText("Skapa Ny"), "Create New button in catalog");
      assert.equal(createNodeBtn.disabled, true, "Create New must be disabled without apm.write");
      const editNodeBtn = await ui.wait(
        () => Array.from(ui.container.querySelectorAll("main button")).find(b => (b.textContent || "").includes("Redigera")),
        "Edit node button in catalog"
      );
      assert.equal(editNodeBtn.disabled, true, "Edit must be disabled without apm.write");

      const reviewBtn = await ui.wait(() => ui.findButtonByText("Granskningskö"), "Review Queue sidebar button");
      await ui.click(reviewBtn);
      const approveBtn = await ui.wait(() => ui.findButtonByText("Godkänn"), "Approve proposal button");
      const rejectBtn = ui.findButtonByText("Avvisa");
      assert.equal(approveBtn.disabled, true, "Approve proposal must be disabled without apm.govern");
      assert.equal(rejectBtn.disabled, true, "Reject proposal must be disabled without apm.govern");

      const studioBtn = ui.findButtonByText("EA Studio (Process & Arkitektur)");
      await ui.click(studioBtn);
      await ui.wait(
        () => ui.container.querySelector('[data-testid="studio-readonly-banner"]'),
        "EA Studio read-only banner rendered"
      );

      for (const label of ["Spara tavla", "Ny vy", "Skapa nästa läge", "Palett", "Radera", "Ny Domän-mapp", "Ny Rittavla"]) {
        const btn = ui.findButtonByText(label);
        assert.ok(btn, `Expected EA Studio button '${label}'`);
        assert.equal(btn.disabled, true, `Button '${label}' must be disabled in read-only mode`);
      }
      const svgBtn = ui.findButtonByText("SVG");
      assert.ok(svgBtn);
      assert.equal(svgBtn.disabled, false, "Read-only SVG export must stay enabled");
    } finally {
      await ui.cleanup();
    }
  });

  it("allows Root user in Miljö-Admin to switch invite_only/domain_open, invite external user with group + direct role, copy invite link, and disable an account (Acceptanskriterium 2)", async () => {
    const api = createRbacApiRouter({
      authMePayload: {
        success: true,
        accessMode: "invite_only",
        user: {
          name: "Instans Root",
          email: "root@example.org",
          authMethod: "oidc",
          isRoot: true,
          permissions: [
            "apm.read",
            "apm.write",
            "apm.govern",
            "apm.mcp",
            "studio.read",
            "studio.write",
            "instance.admin"
          ]
        }
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-root-admin");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Instans Root", email: "root@example.org" }));

      await ui.renderApp();
      const adminBtn = await ui.wait(
        () => ui.container.querySelector('[data-testid="nav-instance-admin-btn"]'),
        "Miljö-Admin nav button"
      );
      await ui.click(adminBtn);

      await ui.wait(() => ui.container.textContent.includes("ROOT_ADMIN_EMAILS"), "Admin view loaded with env root badge");
      const disableRootBtn = ui.container.querySelector('[data-testid="toggle-user-status-root@example.org"]');
      assert.ok(disableRootBtn);
      assert.equal(disableRootBtn.disabled, true, "Env-bootstrapped Root account cannot be disabled");

      // Unfold AccessPolicyCard from header status badge and switch policy to domain_open
      const togglePolicyBtn = await ui.wait(
        () => ui.container.querySelector('[data-testid="toggle-access-policy-btn"]'),
        "Toggle AccessPolicyCard button"
      );
      await ui.click(togglePolicyBtn);
      const domainOpenBtn = await ui.wait(
        () => ui.container.querySelector('[data-testid="policy-mode-domain_open"]'),
        "policy-mode-domain_open button"
      );
      await ui.click(domainOpenBtn);
      const savePolicyBtn = ui.findButtonByText("Spara åtkomstpolicy");
      await ui.click(savePolicyBtn);
      await ui.wait(
        () => api.requests.some(r => r.method === "PUT" && r.path === "/api/admin/iam/policy"),
        "PUT /api/admin/iam/policy sent"
      );
      const policyReq = api.requests.find(r => r.method === "PUT" && r.path === "/api/admin/iam/policy");
      assert.equal(policyReq.body.accessMode, "domain_open");
      assert.equal(policyReq.body.defaultGroupId, "sys-grp-readers");

      // Expand invite drawer form and invite external partner with group + optional direct role
      const toggleInviteBtn = await ui.wait(
        () => ui.container.querySelector('[data-testid="toggle-invite-form-btn"]'),
        "Toggle invite drawer button"
      );
      await ui.click(toggleInviteBtn);
      const emailInput = await ui.wait(
        () => ui.container.querySelector('input[aria-label="Inbjuden e-postadress"]'),
        "Invite email input"
      );
      await ui.setInputValue(emailInput, "consultant@partner.example.org");

      const readerGrpCheckbox = ui.container.querySelector('[data-testid="invite-group-sys-grp-readers"]');
      await ui.click(readerGrpCheckbox);

      const toggleDirectBtn = ui.container.querySelector('[data-testid="toggle-direct-roles-btn"]');
      await ui.click(toggleDirectBtn);
      const modelerRoleCheckbox = ui.container.querySelector('[data-testid="invite-role-sys-role-studio-modeler"]');
      await ui.click(modelerRoleCheckbox);

      const inviteSubmitBtn = ui.findButtonByText("Bjud in användare");
      await ui.click(inviteSubmitBtn);
      await ui.wait(
        () => ui.container.textContent.includes("consultant@partner.example.org"),
        "Invited consultant rendered in users list"
      );

      const inviteReq = api.requests.find(r => r.method === "POST" && r.path === "/api/admin/iam/users");
      assert.equal(inviteReq.body.email, "consultant@partner.example.org");
      assert.deepEqual(inviteReq.body.groupIds, ["sys-grp-readers"]);
      assert.deepEqual(inviteReq.body.directRoleIds, ["sys-role-studio-modeler"]);

      // Copy invite link
      const copyBtn = ui.container.querySelector('[data-testid="copy-invite-link-consultant@partner.example.org"]');
      assert.ok(copyBtn);
      await ui.click(copyBtn);
      await ui.wait(() => ui.container.textContent.includes("Inbjudningslänk kopierad"), "Invite link copied confirmation");
      assert.ok(ui.copiedTexts.some(t => t.includes("consultant%40partner.example.org")));

      // Disable active user
      const disableMemberBtn = ui.container.querySelector('[data-testid="toggle-user-status-member@example.org"]');
      assert.ok(disableMemberBtn);
      await ui.click(disableMemberBtn);
      await ui.wait(
        () => api.requests.some(r => r.method === "PATCH" && r.path === "/api/admin/iam/users/member%40example.org"),
        "PATCH disable user sent"
      );
      const disableReq = api.requests.find(
        r => r.method === "PATCH" && r.path === "/api/admin/iam/users/member%40example.org"
      );
      assert.equal(disableReq.body.status, "disabled");
    } finally {
      await ui.cleanup();
    }
  });

  it("separates Systemstandard vs Space-lokal roles, duplicates a system role, and logs out on 403 from /api/auth/me", async () => {
    const api = createRbacApiRouter({
      authMePayload: {
        success: true,
        accessMode: "invite_only",
        user: {
          name: "Instans Root",
          email: "root@example.org",
          authMethod: "oidc",
          isRoot: true,
          permissions: ["apm.read", "studio.read", "instance.admin"]
        }
      }
    });

    const ui = await createUiHarness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "session-root-roles");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Instans Root", email: "root@example.org" }));

      await ui.renderApp();
      const adminBtn = await ui.wait(
        () => ui.container.querySelector('[data-testid="nav-instance-admin-btn"]'),
        "Miljö-Admin nav button"
      );
      await ui.click(adminBtn);

      const rolesTabBtn = await ui.wait(
        () => ui.container.querySelector('[data-testid="admin-tab-roles"]'),
        "Roller & Rollgrupper tab button"
      );
      await ui.click(rolesTabBtn);

      await ui.wait(
        () => ui.container.textContent.includes("Systemstandard — uppdateras vid release"),
        "Systemstandard section displayed"
      );

      const dupBtn = ui.container.querySelector('[data-testid="duplicate-role-sys-role-apm-architect"]');
      assert.ok(dupBtn);
      await ui.click(dupBtn);

      await ui.wait(
        () =>
          ui.container.textContent.includes("APM Arkitekt (Kopia)") &&
          ui.container.textContent.includes("Space-lokal — skyddas vid utrullning"),
        "Duplicated role displayed under Space-lokal"
      );
    } finally {
      await ui.cleanup();
    }

    const blockedApi = createRbacApiRouter({
      authMeStatus: 403,
      authMePayload: {
        success: false,
        error: "Användarkontot 'blocked@example.org' är spärrat i denna miljö."
      }
    });
    const blockedUi = await createUiHarness({ fetchHandler: blockedApi.handler });
    try {
      blockedUi.win.localStorage.setItem("labb_token", "session-blocked-user");
      blockedUi.win.localStorage.setItem(
        "labb_user",
        JSON.stringify({ name: "Blocked User", email: "blocked@example.org" })
      );

      await blockedUi.renderApp();
      await blockedUi.wait(
        () =>
          blockedUi.container.textContent.includes("Användarkontot 'blocked@example.org' är spärrat") &&
          blockedUi.win.localStorage.getItem("labb_token") === null,
        "403 from /api/auth/me logs user out and renders LoginScreen error"
      );
    } finally {
      await blockedUi.cleanup();
    }
  });
});
