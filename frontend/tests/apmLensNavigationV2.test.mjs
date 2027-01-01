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
  "MouseEvent", "PointerEvent", "KeyboardEvent", "FocusEvent",
  "ResizeObserver", "getComputedStyle", "alert", "confirm", "fetch",
  "IS_REACT_ACT_ENVIRONMENT"
];

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

async function flushUi(ms = 20) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function createApmHarness({ url = "http://localhost:8080/", fetchHandler, seedStorage } = {}) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url });
  const setGlobal = (key, value) => {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  };
  class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }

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
  setGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  setGlobal("alert", () => {});
  setGlobal("confirm", () => true);
  setGlobal("fetch", fetchHandler);

  win.localStorage.setItem("labb_token", "session-apm-nav-test");
  if (seedStorage) seedStorage(win.localStorage);

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;
  const appMod = await viteServer.ssrLoadModule("/src/apm-lens/ApmLensApp.tsx");
  const ApmLensApp = appMod.default;

  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container);

  const wait = async (predicate, label, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = predicate();
      if (val) return val;
      await act(async () => { await flushUi(25); });
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const render = async () => {
    await act(async () => {
      root.render(React.createElement(ApmLensApp));
      await flushUi(30);
    });
  };

  const click = async element => {
    await act(async () => {
      element.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));
      await flushUi(30);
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

  return { win, container, wait, render, click, cleanup };
}

function buildMinimalCapReport() {
  const dist = {
    totalCount: 1, investCount: 1, tolerateCount: 0, migrateCount: 0, eliminateCount: 0,
    unclassifiedCount: 0, targetCount: 1, transitionCount: 0, sunsetCount: 0, asIsCount: 1, retiredCount: 0
  };
  const capNode = {
    id: "cap-1", name: "Kundhantering", description: "Förmåga", level: 1, parentId: null,
    domainId: null, domainName: null, capabilityCategory: "Verksamhet", strategicType: "Kärna",
    strategicImportance: "Core", maturityScore: 3, targetMaturityScore: 4, maturityGap: 1,
    criticality: "High", coverageStatus: "Covered", effectiveRealisingAppIds: ["n-1"],
    effectiveRealisingApps: [], ownerTeamId: null, ownerTeamName: null, businessOwnerPersonId: null,
    businessOwnerPersonName: null, processCount: 0, processNames: [], processIds: [], avvikelseCount: 0,
    openAvvikelseCount: 0, distribution: dist, derivedPortfolioAction: "Invest",
    manualOverridePortfolioAction: null, effectivePortfolioAction: "Invest",
    derivedArchitectureState: "AsIs", manualOverrideArchitectureState: null,
    effectiveArchitectureState: "AsIs", overrideMotivation: null, overrideBy: null,
    overrideAt: null, isOverridden: false, isDraft: false, isLeaf: true, children: []
  };
  return {
    generatedAt: "2026-12-28T12:00:00Z",
    summary: {
      totalCapabilities: 1, l1Count: 1, l2Count: 0, l3Count: 0, deeperCount: 0,
      coveredCount: 1, partiallyCoveredCount: 0, uncoveredCount: 0, overriddenCount: 0,
      draftCount: 0, maxDepth: 1, averageMaturityGap: 1, investCount: 1,
      tolerateCount: 0, migrateCount: 0, eliminateCount: 0, unmappedProcessesCount: 0
    },
    roots: [capNode],
    flatCapabilities: [capNode],
    unmappedProcesses: [],
    domains: []
  };
}

function defaultFetchHandler(urlInput, { criticalSeam = false, pendingProposals = 0 } = {}) {
  const parsed = new URL(String(urlInput), "http://localhost:8080");
  if (parsed.pathname === "/api/graph/nodes") {
    return Promise.resolve(jsonResponse([
      { id: "n-1", type: "Applikation", name: "App Alpha", description: "", tempo: criticalSeam ? 1 : 6, criticality: "High" },
      { id: "n-2", type: "Komponent", name: "Core DB", description: "", tempo: criticalSeam ? 100 : 6, criticality: "Critical" }
    ]));
  }
  if (parsed.pathname === "/api/graph/edges") {
    return Promise.resolve(jsonResponse([
      { id: "e-1", sourceId: "n-1", targetId: "n-2", type: "INTEGRATES", coupling: criticalSeam ? 0.9 : 0.4 }
    ]));
  }
  if (parsed.pathname === "/api/capabilities/map") return Promise.resolve(jsonResponse(buildMinimalCapReport()));
  if (parsed.pathname === "/api/proposals") {
    const items = Array.from({ length: pendingProposals }, (_, idx) => ({ id: `prop-${idx}`, status: "pending" }));
    return Promise.resolve(jsonResponse({ proposals: items }));
  }
  if (parsed.pathname === "/api/structural-proposals") return Promise.resolve(jsonResponse({ proposals: [] }));
  if (parsed.pathname === "/api/scenarios") return Promise.resolve(jsonResponse([]));
  return Promise.resolve(jsonResponse({}));
}

describe("APM Lens Navigation v2 (#384 Del AL2 & #383 Del AL1)", () => {
  it("uses h-full root, slims header without EASANDBOX, removes v3 footer and keeps Copilot closed by default with v4 copy", async () => {
    const ui = await createApmHarness({ fetchHandler: u => defaultFetchHandler(u) });
    try {
      await ui.render();
      const rootEl = await ui.wait(
        () => ui.container.querySelector('[data-testid="apm-lens-root"]'),
        "apm-lens-root container"
      );
      assert.ok(rootEl.className.includes("h-full"));
      assert.equal(rootEl.className.includes("h-screen"), false);

      await ui.wait(() => (ui.container.textContent || "").includes("2 st"), "header stats rendered");
      const fullText = ui.container.textContent || "";
      assert.equal(fullText.includes("EASANDBOX"), false);
      assert.equal(fullText.includes("Sandbox:"), false);
      assert.equal(fullText.includes("11 Maskinspårbara Objekttyper"), false);

      assert.equal(ui.container.querySelector('[data-testid="apm-copilot-sidebar"]'), null);
      const toggleBtn = ui.container.querySelector('[data-testid="toggle-apm-copilot-btn"]');
      assert.ok(toggleBtn);
      assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");

      await ui.click(toggleBtn);
      const copilotEl = await ui.wait(
        () => ui.container.querySelector('[data-testid="apm-copilot-sidebar"]'),
        "Copilot opened on toggle"
      );
      assert.equal(ui.win.localStorage.getItem("apm_lens_copilot_open"), "true");
      assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");
      assert.ok((copilotEl.textContent || "").includes("13 objekttyper"));
      assert.equal((copilotEl.textContent || "").includes("11 objekttyper"), false);

      const closeBtn = copilotEl.querySelector('button[aria-label="Stäng Arkitektur-Copilot"]');
      assert.ok(closeBtn);
      await ui.click(closeBtn);
      assert.equal(ui.container.querySelector('[data-testid="apm-copilot-sidebar"]'), null);
      assert.equal(ui.win.localStorage.getItem("apm_lens_copilot_open"), "false");
    } finally {
      await ui.cleanup();
    }
  });

  it("opens Förmågekarta (A4) by default, renders 4 accordion zones, collapses rail to 56 px, hides static pills and shows live counter badges only when > 0", async () => {
    const uiZero = await createApmHarness({
      fetchHandler: u => defaultFetchHandler(u, { criticalSeam: false, pendingProposals: 0 })
    });
    try {
      await uiZero.render();
      await uiZero.wait(
        () => (uiZero.container.textContent || "").includes("A4-01") && (uiZero.container.textContent || "").includes("Kundhantering"),
        "default view opens Förmågekarta (A4)"
      );

      const sidebar = uiZero.container.querySelector('[data-testid="apm-lens-sidebar"]');
      assert.ok(sidebar);
      assert.ok(sidebar.className.includes("w-[228px]"));
      const sidebarText = sidebar.textContent || "";
      for (const zone of ["Verksamhet & Förmågor", "Förändring & Initiativ", "Portfölj, Katalog & Risk", "Förvaltning & Kvalitet"]) {
        assert.ok(sidebarText.includes(zone), `Missing zone: ${zone}`);
      }
      assert.ok(sidebarText.includes("Registrera & Redigera"));
      assert.equal(sidebarText.includes("EA Asset Catalog"), false);
      const badgeTexts = Array.from(sidebar.querySelectorAll("span")).map(s => (s.textContent || "").trim());
      for (const staticPill of ["Söm", "Sök", "CRUD", "Map", "TCO", "GDPR", "Brister", "A4", "Domän", "Matris", "24m", "Sigill", "P25", "Agent"]) {
        assert.equal(badgeTexts.includes(staticPill), false, `Static pill '${staticPill}' must be removed`);
      }
      assert.equal(uiZero.container.querySelector('[data-testid="nav-badge-seams"]'), null);
      assert.equal(uiZero.container.querySelector('[data-testid="nav-badge-review_queue"]'), null);

      const portfolioZoneToggle = uiZero.container.querySelector('[data-testid="zone-toggle-portfolio"]');
      assert.ok(portfolioZoneToggle);
      await uiZero.click(portfolioZoneToggle);
      assert.equal((sidebar.textContent || "").includes("Objekt-Explorer"), false);
      assert.equal(JSON.parse(uiZero.win.localStorage.getItem("apm_lens_open_zones") || "{}").portfolio, false);

      const railToggle = uiZero.container.querySelector('[data-testid="toggle-apm-sidebar-rail"]');
      assert.ok(railToggle);
      await uiZero.click(railToggle);
      assert.ok(sidebar.className.includes("w-14"));
      assert.equal(uiZero.win.localStorage.getItem("apm_lens_rail_collapsed"), "true");
      assert.ok(sidebar.querySelector('button[aria-label="Objekt-Explorer"][title*="Objekt-Explorer"]'));
    } finally {
      await uiZero.cleanup();
    }

    const uiActive = await createApmHarness({
      url: "http://localhost:8080/?tab=wardley",
      fetchHandler: u => defaultFetchHandler(u, { criticalSeam: true, pendingProposals: 3 })
    });
    try {
      await uiActive.render();
      await uiActive.wait(() => (uiActive.container.textContent || "").includes("Wardley"), "generic ?tab=wardley deep-link");
      const seamsBadge = await uiActive.wait(
        () => uiActive.container.querySelector('[data-testid="nav-badge-seams"]'),
        "live seams badge when > 0"
      );
      const reviewBadge = await uiActive.wait(
        () => uiActive.container.querySelector('[data-testid="nav-badge-review_queue"]'),
        "live review_queue badge when > 0"
      );
      assert.equal(seamsBadge.textContent?.trim(), "1");
      assert.equal(reviewBadge.textContent?.trim(), "3");
      assert.equal(uiActive.win.localStorage.getItem("apm_lens_active_tab"), "wardley");
    } finally {
      await uiActive.cleanup();
    }

    const uiPersisted = await createApmHarness({
      fetchHandler: u => defaultFetchHandler(u),
      seedStorage: storage => storage.setItem("apm_lens_active_tab", "matrices")
    });
    try {
      await uiPersisted.render();
      await uiPersisted.wait(
        () => (uiPersisted.container.textContent || "").includes("Matrismotor"),
        "restores saved activeTab from localStorage when ?tab= is absent"
      );
    } finally {
      await uiPersisted.cleanup();
    }
  });
});
