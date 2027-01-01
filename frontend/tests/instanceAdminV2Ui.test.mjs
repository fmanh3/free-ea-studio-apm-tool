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
  "window", "document", "navigator", "location", "localStorage",
  "HTMLElement", "SVGElement", "Element", "Node", "Event", "CustomEvent",
  "MouseEvent", "KeyboardEvent", "FocusEvent", "ResizeObserver",
  "getComputedStyle", "alert", "confirm", "prompt", "fetch", "IS_REACT_ACT_ENVIRONMENT"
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

async function createAdminV2Harness({ url = "http://localhost:8080/?app=admin", fetchHandler } = {}) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url });
  const copiedTexts = [];
  const setGlobal = (key, value) => {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  };
  class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }

  setGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setGlobal("window", win);
  setGlobal("document", win.document);
  setGlobal("navigator", {
    userAgent: win.navigator.userAgent,
    clipboard: {
      writeText: async text => {
        copiedTexts.push(String(text));
      }
    }
  });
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
  setGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  setGlobal("alert", () => {});
  setGlobal("confirm", () => true);
  setGlobal("prompt", () => null);
  setGlobal("fetch", fetchHandler);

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

  const wait = async (predicate, label, timeoutMs = 4500) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = predicate();
      if (val) return val;
      await act(async () => { await flushUi(25); });
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const renderApp = async () => {
    await act(async () => {
      root.render(React.createElement(App));
      await flushUi(40);
    });
  };

  const click = async element => {
    await act(async () => {
      element.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
      await flushUi(35);
    });
  };

  const changeValue = async (element, nextValue) => {
    await act(async () => {
      const prev = element.value;
      const proto =
        element.tagName === "SELECT"
          ? win.HTMLSelectElement.prototype
          : win.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      descriptor?.set?.call(element, nextValue);
      if (element._valueTracker) element._valueTracker.setValue(prev);
      element.dispatchEvent(new win.Event("input", { bubbles: true }));
      element.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(25);
    });
  };

  const cleanup = async () => {
    await act(async () => { root.unmount(); await flushUi(10); });
    await win.close();
    for (const [key, desc] of savedGlobals.entries()) {
      if (desc === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, desc);
    }
  };

  return { win, container, copiedTexts, wait, renderApp, click, changeValue, cleanup };
}

function createAdminV2Api({ callerIsRoot = true } = {}) {
  const requests = [];
  const roles = [
    { id: "sys-role-apm-reader", name: "APM Läsare", description: "Sys", appScope: "apm", permissions: ["apm.read"], isSystem: true, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" },
    { id: "sys-role-apm-architect", name: "APM Arkitekt", description: "Sys", appScope: "apm", permissions: ["apm.read", "apm.write"], isSystem: true, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" },
    { id: "sys-role-studio-modeler", name: "EA Studio Modellerare", description: "Sys", appScope: "studio", permissions: ["studio.read", "studio.write"], isSystem: true, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" },
    { id: "custom-role-1", name: "Space Granskare", description: "Lokal roll", appScope: "apm", permissions: ["apm.read"], isSystem: false, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" }
  ];
  const groups = [
    { id: "sys-grp-readers", name: "Läsare", description: "Sys", roleIds: ["sys-role-apm-reader"], isSystem: true, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" },
    { id: "sys-grp-architects", name: "Arkitekter", description: "Sys", roleIds: ["sys-role-apm-architect"], isSystem: true, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" },
    { id: "custom-grp-1", name: "Lokal Grupp", description: "Lokal grupp", roleIds: ["sys-role-apm-reader"], isSystem: false, createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z" }
  ];

  const partnerUsers = Array.from({ length: 30 }, (_, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    return {
      email: `user-${num}@partner-xyz.example.org`,
      displayName: `Partner ${num}`,
      status: "invited",
      isRoot: false,
      isEnvBootstrappedRoot: false,
      groupIds: ["sys-grp-readers"],
      directRoleIds: idx % 2 === 0 ? ["sys-role-studio-modeler"] : [],
      effectivePermissions: idx % 2 === 0 ? ["apm.read", "studio.read", "studio.write"] : ["apm.read"],
      invitedBy: "root@example.org",
      invitedAt: "2026-12-31T10:00:00Z",
      lastLoginAt: null,
      createdAt: "2026-12-31T10:00:00Z",
      updatedAt: "2026-12-31T10:00:00Z"
    };
  });

  const iamState = {
    policy: { accessMode: "invite_only", defaultGroupId: "sys-grp-readers", updatedBy: "root@example.org", updatedAt: "2026-12-31T10:00:00Z" },
    roles,
    groups,
    users: [
      {
        email: "root@example.org", displayName: "Instans Root", status: "active", isRoot: true, isEnvBootstrappedRoot: true,
        groupIds: [], directRoleIds: [], effectivePermissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write", "instance.admin"],
        invitedBy: "env:ROOT_ADMIN_EMAILS", invitedAt: "2026-12-31T10:00:00Z", lastLoginAt: "2026-12-31T10:00:00Z", createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z"
      },
      {
        email: "other.root@internal.example.org", displayName: "Annan Root", status: "active", isRoot: true, isEnvBootstrappedRoot: false,
        groupIds: [], directRoleIds: [], effectivePermissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write", "instance.admin"],
        invitedBy: "root@example.org", invitedAt: "2026-12-31T10:00:00Z", lastLoginAt: "2026-12-31T10:00:00Z", createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z"
      },
      {
        email: "member@internal.example.org", displayName: "Intern Arkitekt", status: "active", isRoot: false, isEnvBootstrappedRoot: false,
        groupIds: ["sys-grp-architects"], directRoleIds: [], effectivePermissions: ["apm.read", "apm.write"],
        invitedBy: "root@example.org", invitedAt: "2026-12-31T10:00:00Z", lastLoginAt: "2026-12-31T10:00:00Z", createdAt: "2026-12-31T10:00:00Z", updatedAt: "2026-12-31T10:00:00Z"
      },
      ...partnerUsers
    ]
  };

  const handler = async (input, init = {}) => {
    const parsedUrl = new URL(String(input), "http://localhost:8080");
    const method = String(init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method, path: parsedUrl.pathname, body });

    if (method === "GET" && parsedUrl.pathname === "/api/config") {
      return jsonResponse({ oidcClientId: null, appEnv: "production", instanceId: "cust-v2", releaseSha: "abc1234" });
    }
    if (method === "GET" && parsedUrl.pathname === "/api/auth/me") {
      return jsonResponse({
        success: true,
        accessMode: iamState.policy.accessMode,
        user: callerIsRoot
          ? { name: "Instans Root", email: "root@example.org", authMethod: "oidc", isRoot: true, permissions: ["apm.read", "apm.write", "apm.govern", "apm.mcp", "studio.read", "studio.write", "instance.admin"] }
          : { name: "Delegerad Admin", email: "delegated@internal.example.org", authMethod: "oidc", isRoot: false, permissions: ["apm.read", "instance.admin"] }
      });
    }
    if (method === "GET" && parsedUrl.pathname === "/api/admin/iam/summary") {
      return jsonResponse(structuredClone(iamState));
    }
    if (method === "POST" && parsedUrl.pathname === "/api/admin/iam/users/bulk") {
      const targetSet = new Set(body.emails || []);
      if (body.action === "update_roles") {
        iamState.users = iamState.users.map(u => {
          if (!targetSet.has(u.email)) return u;
          let groupIds = [...u.groupIds];
          let directRoleIds = [...u.directRoleIds];
          if (body.rolePatchMode === "add") {
            groupIds = Array.from(new Set([...groupIds, ...(body.groupIds || [])]));
            directRoleIds = Array.from(new Set([...directRoleIds, ...(body.directRoleIds || [])]));
          } else if (body.rolePatchMode === "remove") {
            groupIds = groupIds.filter(id => !(body.groupIds || []).includes(id));
            directRoleIds = directRoleIds.filter(id => !(body.directRoleIds || []).includes(id));
          } else if (body.rolePatchMode === "replace") {
            groupIds = [...(body.groupIds || [])];
            directRoleIds = [...(body.directRoleIds || [])];
          }
          return { ...u, groupIds, directRoleIds };
        });
      } else if (body.action === "set_status") {
        iamState.users = iamState.users.map(u =>
          targetSet.has(u.email) ? { ...u, status: body.status === "disabled" ? "disabled" : u.lastLoginAt ? "active" : "invited" } : u
        );
      } else if (body.action === "delete") {
        iamState.users = iamState.users.filter(u => !targetSet.has(u.email));
      }
      return jsonResponse({ success: true, affectedCount: targetSet.size });
    }
    if (method === "PUT" && parsedUrl.pathname.startsWith("/api/admin/iam/roles/")) {
      const roleId = decodeURIComponent(parsedUrl.pathname.slice("/api/admin/iam/roles/".length));
      iamState.roles = iamState.roles.map(r => (r.id === roleId ? { ...r, ...body } : r));
      return jsonResponse({ success: true, role: iamState.roles.find(r => r.id === roleId) });
    }
    if (method === "PUT" && parsedUrl.pathname.startsWith("/api/admin/iam/groups/")) {
      const grpId = decodeURIComponent(parsedUrl.pathname.slice("/api/admin/iam/groups/".length));
      iamState.groups = iamState.groups.map(g => (g.id === grpId ? { ...g, ...body } : g));
      return jsonResponse({ success: true, group: iamState.groups.find(g => g.id === grpId) });
    }
    return jsonResponse({});
  };

  return { handler, requests, iamState };
}

describe("Miljö-Admin v2 (#379 Del MA1 & #381 Del MA3)", () => {
  it("stöder flikindelning, kompakt åtkomstpolicy, infällbar inbjudan, sök/domänfilter/paginering, rollredigering (#379) samt multi-select och massåtgärder (#381)", async () => {
    const api = createAdminV2Api({ callerIsRoot: true });
    const ui = await createAdminV2Harness({ fetchHandler: api.handler });
    try {
      ui.win.localStorage.setItem("labb_token", "token-root-v2");
      ui.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Instans Root", email: "root@example.org", isRoot: true }));
      await ui.renderApp();

      // 1. Standardflik = Användare & Inbjudningar; policy & inbjudningsformulär ihopfällda som standard
      await ui.wait(() => ui.container.querySelector('[data-testid="admin-tab-users"]'), "Miljö-Admin v2 loaded");
      assert.ok(ui.container.querySelector('[data-testid="admin-policy-badge"]'));
      assert.equal(ui.container.querySelector('[data-testid="policy-mode-domain_open"]'), null);
      assert.equal(ui.container.querySelector('input[aria-label="Inbjuden e-postadress"]'), null);
      assert.equal(ui.container.querySelector('[data-testid="duplicate-role-sys-role-apm-architect"]'), null);

      // Fäll ut inbjudningsformulär via + Bjud in användare
      await ui.click(ui.container.querySelector('[data-testid="toggle-invite-form-btn"]'));
      assert.ok(ui.container.querySelector('input[aria-label="Inbjuden e-postadress"]'));
      await ui.click(ui.container.querySelector('[data-testid="toggle-invite-form-btn"]'));

      // 2. Paginering & sök/domänfilter (#379)
      const pagSummary = ui.container.querySelector('[data-testid="users-pagination-summary"]');
      assert.ok((pagSummary?.textContent || "").includes("Visar 1–25 av 33"));

      const domainSelect = ui.container.querySelector('[data-testid="users-domain-filter"]');
      assert.ok((domainSelect.textContent || "").includes("partner-xyz.example.org (30)"));
      await ui.changeValue(domainSelect, "partner-xyz.example.org");
      assert.ok((ui.container.querySelector('[data-testid="users-pagination-summary"]')?.textContent || "").includes("Visar 1–25 av 30"));

      await ui.click(ui.container.querySelector('[data-testid="users-next-page-btn"]'));
      assert.ok((ui.container.querySelector('[data-testid="users-pagination-summary"]')?.textContent || "").includes("Visar 26–30 av 30"));
      await ui.click(ui.container.querySelector('[data-testid="users-prev-page-btn"]'));

      // Fritext + rensa filter
      await ui.changeValue(ui.container.querySelector('[data-testid="users-search-input"]'), "user-07");
      assert.ok((ui.container.querySelector('[data-testid="users-pagination-summary"]')?.textContent || "").includes("Visar 1–1 av 1"));
      await ui.click(ui.container.querySelector('[data-testid="users-clear-filters-btn"]'));
      assert.ok((ui.container.querySelector('[data-testid="users-pagination-summary"]')?.textContent || "").includes("Visar 1–25 av 33"));

      // Låst ROOT_ADMIN_EMAILS-konto
      const rootSelectCheckbox = ui.container.querySelector('[data-testid="select-user-root@example.org"]');
      assert.equal(rootSelectCheckbox.disabled, true);

      // 3. Filtrera på partnerdomänen (30 konton), markera alla på sidan -> expandera till samtliga 30 (#381)
      await ui.changeValue(ui.container.querySelector('[data-testid="users-domain-filter"]'), "partner-xyz.example.org");
      await ui.click(ui.container.querySelector('[data-testid="select-page-users-checkbox"]'));
      await ui.wait(() => ui.container.querySelector('[data-testid="select-all-matching-banner"]'), "Select all matching banner");
      await ui.click(ui.container.querySelector('[data-testid="select-all-matching-btn"]'));

      // Kopiera 30 inbjudningslänkar
      await ui.click(ui.container.querySelector('[data-testid="bulk-copy-links-btn"]'));
      assert.equal(ui.copiedTexts.length, 1);
      assert.equal(ui.copiedTexts[0].split("\n").length, 30);

      // Massredigera roller (Lägg till är förvalt och bevarar befintliga roller)
      await ui.click(ui.container.querySelector('[data-testid="bulk-edit-roles-btn"]'));
      assert.equal(ui.container.querySelector('[data-testid="bulk-role-mode-add"]').checked, true);
      await ui.click(ui.container.querySelector('[data-testid="bulk-role-sys-role-apm-architect"]'));
      await ui.click(ui.container.querySelector('[data-testid="bulk-apply-roles-btn"]'));
      await ui.wait(
        () => api.requests.some(r => r.method === "POST" && r.path === "/api/admin/iam/users/bulk" && r.body?.action === "update_roles"),
        "Bulk update_roles POST"
      );
      const bulkRoleReq = api.requests.find(r => r.path === "/api/admin/iam/users/bulk" && r.body?.action === "update_roles");
      assert.equal(bulkRoleReq.body.rolePatchMode, "add");
      assert.equal(bulkRoleReq.body.emails.length, 30);
      assert.ok(api.iamState.users.find(u => u.email === "user-01@partner-xyz.example.org").directRoleIds.includes("sys-role-studio-modeler"));

      // Mass-spärra
      await ui.click(ui.container.querySelector('[data-testid="bulk-disable-btn"]'));
      await ui.wait(
        () => api.requests.some(r => r.path === "/api/admin/iam/users/bulk" && r.body?.action === "set_status"),
        "Bulk set_status disabled POST"
      );

      // Massradering med bekräftelsedialog
      await ui.click(ui.container.querySelector('[data-testid="bulk-delete-btn"]'));
      const dialog = await ui.wait(() => ui.container.querySelector('[data-testid="bulk-delete-confirm-dialog"]'), "Delete confirmation dialog");
      assert.ok((dialog.textContent || "").includes("30"));
      assert.equal(dialog.querySelector("strong")?.textContent?.trim(), "partner-xyz.example.org (30)");
      await ui.click(ui.container.querySelector('[data-testid="bulk-delete-confirm-btn"]'));
      await ui.wait(
        () => api.requests.some(r => r.path === "/api/admin/iam/users/bulk" && r.body?.action === "delete"),
        "Bulk delete POST"
      );
      assert.equal(api.iamState.users.some(u => u.email.endsWith("@partner-xyz.example.org")), false);

      // 4. Flik 2: Redigera Space-lokal roll och rollgrupp (#379)
      await ui.click(ui.container.querySelector('[data-testid="admin-tab-roles"]'));
      await ui.click(ui.container.querySelector('[data-testid="edit-role-custom-role-1"]'));
      await ui.changeValue(ui.container.querySelector('[data-testid="edit-role-name-custom-role-1"]'), "Space Granskare v2");
      await ui.click(ui.container.querySelector('[data-testid="edit-role-perm-custom-role-1-apm.govern"]'));
      await ui.click(ui.container.querySelector('[data-testid="save-role-custom-role-1"]'));
      await ui.wait(() => api.requests.some(r => r.method === "PUT" && r.path === "/api/admin/iam/roles/custom-role-1"), "PUT custom role");
      assert.ok((ui.container.textContent || "").includes("Space Granskare v2"));

      await ui.click(ui.container.querySelector('[data-testid="edit-group-custom-grp-1"]'));
      await ui.changeValue(ui.container.querySelector('[data-testid="edit-group-name-custom-grp-1"]'), "Lokal Grupp v2");
      await ui.click(ui.container.querySelector('[data-testid="save-group-custom-grp-1"]'));
      await ui.wait(() => api.requests.some(r => r.method === "PUT" && r.path === "/api/admin/iam/groups/custom-grp-1"), "PUT custom group");
      assert.ok((ui.container.textContent || "").includes("Lokal Grupp v2"));
    } finally {
      await ui.cleanup();
    }

    // Icke-Root admin får inte välja Root-konton i multi-select
    const nonRootApi = createAdminV2Api({ callerIsRoot: false });
    const nonRootUi = await createAdminV2Harness({ fetchHandler: nonRootApi.handler });
    try {
      nonRootUi.win.localStorage.setItem("labb_token", "token-delegated");
      nonRootUi.win.localStorage.setItem("labb_user", JSON.stringify({ name: "Delegerad Admin", email: "delegated@internal.example.org", isRoot: false }));
      await nonRootUi.renderApp();
      await nonRootUi.wait(() => nonRootUi.container.querySelector('[data-testid="select-user-other.root@internal.example.org"]'), "Non-root sees other Root locked");
      assert.equal(nonRootUi.container.querySelector('[data-testid="select-user-other.root@internal.example.org"]').disabled, true);
    } finally {
      await nonRootUi.cleanup();
    }
  });
});
