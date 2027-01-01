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
  "PointerEvent",
  "KeyboardEvent",
  "FocusEvent",
  "ResizeObserver",
  "getComputedStyle",
  "alert",
  "confirm",
  "fetch",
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

async function createUiHarness({ fetchHandler }) {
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
    bottom: 600,
    right: 1000,
    width: 1000,
    height: 600,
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

  win.localStorage.setItem("labb_token", "session-m13-ui-test");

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
      await act(async () => {
        await flushUi(25);
      });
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

  const changeValue = async (element, nextValue) => {
    await act(async () => {
      const proto = element.tagName === "SELECT" ? win.HTMLSelectElement.prototype : element.tagName === "TEXTAREA" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      descriptor?.set?.call(element, nextValue);
      element.dispatchEvent(new win.Event("input", { bubbles: true }));
      element.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(25);
    });
  };

  const submitForm = async formElement => {
    await act(async () => {
      formElement.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      await flushUi(35);
    });
  };

  const cleanup = async () => {
    await act(async () => {
      root.unmount();
      await flushUi(10);
    });
    await win.close();
    for (const [key, desc] of savedGlobals.entries()) {
      if (desc === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, desc);
    }
  };

  return { win, container, wait, render, click, changeValue, submitForm, cleanup };
}

describe("Del M1.3 (#343) UI: Process, Avvikelse & quality_exceptions", () => {
  it("supports Process matrix presets, DataQuality qualityExceptions register/revoke, MyStewardship dispensations and AssetCatalog Process/Avvikelse forms", async () => {
    let qualityExceptions = [
      {
        id: "qexc-app-1-MissingInformationLink",
        objectId: "app-1",
        objectType: "Applikation",
        exceptionScope: "MissingInformationLink",
        reason: "Verifierad som ren teknisk proxy utan egen affärsdata.",
        registeredBy: "arkitekt@example.org",
        registeredAt: "2026-12-28T10:00:00Z",
        reviewBy: "2027-06-30"
      }
    ];
    const matrixPresetRequests = [];
    const savedNodes = [];

    const mockNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Kund & Order", description: "Domän" },
      { id: "team-1", type: "Team", name: "Team Kärnflöde", description: "Team" },
      { id: "person-0", type: "Person", name: "Karin Steward", description: "Arkitekt" },
      { id: "app-1", type: "Applikation", name: "Teknisk Proxy", description: "Proxy", ownerTeamId: "team-1" },
      {
        id: "proc-1",
        type: "Process",
        name: "Order-to-Cash",
        description: "Värdeflöde",
        processCategory: "Core",
        domainId: "dom-1",
        ownerPersonId: "person-0"
      },
      {
        id: "avv-1",
        type: "Avvikelse",
        name: "Tillfällig dispens från mTLS",
        description: "Går ut snart",
        code: "AVV-UI-01",
        exceptionDomain: "Security",
        severity: "Critical",
        status: "Open",
        expiresAt: "2027-01-15",
        ownerTeamId: "team-1",
        approvedByPersonId: "person-0",
        affectedObjectIds: ["app-1"]
      }
    ];

    const ui = await createUiHarness({
      fetchHandler: async (urlInput, init = {}) => {
        const parsed = new URL(String(urlInput), "http://localhost:8080");
        const method = String(init.method || "GET").toUpperCase();

        if (method === "GET" && parsed.pathname === "/api/scenarios") {
          return jsonResponse([
            {
              id: "sc-1",
              name: "Baslinje",
              background: "Test",
              status: "Utkast",
              affectedSystems: [],
              decisions: [{ id: "dec-1", title: "Val", question: "Q", status: "Utkast", criteria: [], alternatives: [] }]
            }
          ]);
        }
        if (method === "GET" && parsed.pathname === "/api/graph/nodes") {
          return jsonResponse(mockNodes);
        }
        if (method === "GET" && parsed.pathname === "/api/graph/edges") {
          return jsonResponse([]);
        }
        if (method === "POST" && parsed.pathname === "/api/graph/nodes") {
          savedNodes.push(JSON.parse(String(init.body || "{}")));
          return jsonResponse({ success: true });
        }
        if (method === "GET" && parsed.pathname === "/api/matrix") {
          const preset = parsed.searchParams.get("preset") || "app_x_capability";
          matrixPresetRequests.push(preset);
          return jsonResponse({
            preset,
            title: preset === "process_x_capability" ? "Process × Förmåga" : preset,
            rowType: preset.startsWith("process_") ? "Process" : "Applikation",
            colType: preset === "process_x_capability" ? "Formaga" : "Information",
            transposed: false,
            gapsFirst: true,
            rows: [{ id: "proc-1", name: "Order-to-Cash", type: "Process", subtitle: "Core", hasGap: false }],
            cols: [{ id: "cap-1", name: "Orderhantering", type: "Formaga", subtitle: "L1", hasGap: false }],
            cells: [{ rowId: "proc-1", colId: "cap-1", value: "Stödjer", badgeTone: "emerald" }],
            unlinkedRows: [],
            unlinkedCols: [],
            raderUtanKoppling: [],
            kolumnerUtanKoppling: [],
            anomalies: []
          });
        }
        if (method === "GET" && parsed.pathname === "/api/data-quality") {
          return jsonResponse({
            generatedAt: "2026-12-30T08:00:00Z",
            thresholdPct: 50,
            totalObjectsCount: mockNodes.length,
            contractViolationsCount: 0,
            decisionGapsCount: 0,
            trustGapsCount: 0,
            meaninglessFieldsCount: 0,
            knownExceptionsCount: qualityExceptions.length,
            highLeverageFieldsCount: 0,
            placeholderAnomalies: [],
            componentHygiene: {
              totalTechnicalApps: 1,
              exemptSaasOrReviewedCount: 0,
              missingBreakdownIds: ["app-1"],
              missingBreakdownNames: ["Teknisk Proxy"]
            },
            trustProfile: [],
            knownExceptions: [],
            qualityExceptions,
            priorityActions: [],
            leverageActionList: [],
            allFieldMeasurements: [],
            templatesCount: 13
          });
        }
        if (method === "PUT" && parsed.pathname === "/api/governance/quality-exceptions") {
          const body = JSON.parse(String(init.body || "{}"));
          const created = {
            id: `qexc-${body.objectId}-${body.exceptionScope}`,
            objectId: body.objectId,
            objectType: "Applikation",
            exceptionScope: body.exceptionScope,
            reason: body.reason,
            registeredBy: "karin.steward@example.org",
            registeredAt: "2026-12-30T08:30:00Z",
            reviewBy: body.reviewBy || null
          };
          qualityExceptions = [created, ...qualityExceptions.filter(e => e.id !== created.id)];
          return jsonResponse({ exception: created });
        }
        if (method === "DELETE" && parsed.pathname.startsWith("/api/governance/quality-exceptions/")) {
          const id = decodeURIComponent(parsed.pathname.split("/").pop() || "");
          qualityExceptions = qualityExceptions.filter(e => e.id !== id);
          return jsonResponse({ success: true });
        }
        if (method === "GET" && parsed.pathname === "/api/questions") {
          return jsonResponse({ generatedAt: "2026-12-30T08:00:00Z", thresholdPct: 50, totalCount: 0, besvarasCount: 0, delvisCount: 0, blockeradCount: 0, inteByggdCount: 0, utanforModellenCount: 0, personas: [], themes: [] });
        }
        if (method === "GET" && parsed.pathname === "/api/data-quality/templates") {
          return jsonResponse({ templates: [] });
        }
        if (method === "GET" && parsed.pathname === "/api/stewardship") {
          return jsonResponse({
            totalTracked: 1,
            confirmedCount: 1,
            needsReviewCount: 0,
            unconfirmedCount: 0,
            orphanObjects: [],
            byTeam: [],
            worklist: [],
            expiringOrExpiredDispensationsCount: 1,
            dispensations: [
              {
                id: "avv-1",
                name: "Tillfällig dispens från mTLS",
                code: "AVV-UI-01",
                exceptionDomain: "Security",
                severity: "Critical",
                status: "Open",
                expiresAt: "2027-01-15",
                daysUntilExpiry: 16,
                isExpired: false,
                isExpiringSoon: true,
                ownerTeamId: "team-1",
                ownerTeamName: "Team Kärnflöde",
                affectedObjects: [{ id: "app-1", name: "Teknisk Proxy", type: "Applikation" }]
              }
            ]
          });
        }
        if (method === "GET" && parsed.pathname === "/api/integrations/analysis") {
          return jsonResponse({ flows: [], externalPersonalDataFlows: [], clientScriptFlows: [], externalByOrgType: {} });
        }
        if (method === "GET" && parsed.pathname === "/api/horizon/alerts") {
          return jsonResponse({ alerts: [] });
        }
        if (method === "GET" && parsed.pathname === "/api/ingest/entra-overview") {
          return jsonResponse({ totalApps: 0, ssoCoveragePct: 100, expiringCredentials: [], apps: [] });
        }
        return jsonResponse({});
      }
    });

    try {
      await ui.render();

      // 1. MatrixExplorerView: Process presets
      const matrixNavBtn = await ui.wait(
        () => Array.from(ui.container.querySelectorAll("button")).find(b => (b.textContent || "").includes("Matrismotor")),
        "Sidomenyknapp för Matrismotor"
      );
      await ui.click(matrixNavBtn);
      const procPresetBtn = await ui.wait(
        () => Array.from(ui.container.querySelectorAll("button")).find(b => (b.textContent || "").includes("Process × Förmåga")),
        "Förvalsknapp Process × Förmåga i Matrisutforskare"
      );
      await ui.click(procPresetBtn);
      await ui.wait(
        () => matrixPresetRequests.includes("process_x_capability") && ui.container.textContent.includes("Order-to-Cash"),
        "Process × Förmåga hämtas och visas"
      );

      // 2. DataQualityView: register & revoke object quality exception
      const dqNavBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Kända Brister")
      );
      assert.ok(dqNavBtn);
      await ui.click(dqNavBtn);

      await ui.wait(
        () => ui.container.textContent.includes("Verifierad som ren teknisk proxy utan egen affärsdata."),
        "Registrerade objektvisa kvalitetsundantag visas under Kända & accepterade undantag"
      );

      const objSelect = ui.container.querySelector('select[aria-label="Objekt för undantag"]');
      const scopeSelect = ui.container.querySelector('select[aria-label="Omfattning för undantag"]');
      const reasonInput = ui.container.querySelector('input[aria-label="Motivering för undantag"], textarea[aria-label="Motivering för undantag"]');
      assert.ok(objSelect && scopeSelect && reasonInput, "Formulär för att registrera nytt kvalitetsundantag måste finnas");

      await ui.changeValue(objSelect, "app-1");
      await ui.changeValue(scopeSelect, "MissingComponentLink");
      await ui.changeValue(reasonInput, "Managed SaaS utan separata delkomponenter i katalogen");
      await ui.submitForm(reasonInput.closest("form"));

      await ui.wait(
        () => ui.container.textContent.includes("Managed SaaS utan separata delkomponenter i katalogen"),
        "Nytt registrerat kvalitetsundantag visas direkt efter PUT"
      );

      const revokeBtns = Array.from(ui.container.querySelectorAll("button")).filter(b =>
        (b.textContent || "").includes("Återkalla undantag")
      );
      assert.ok(revokeBtns.length >= 2, "Återkalla-knapp måste finnas på objektvisa undantag");
      await ui.click(revokeBtns[0]);
      await ui.wait(
        () => !ui.container.textContent.includes("Managed SaaS utan separata delkomponenter i katalogen"),
        "Återkallat undantag försvinner direkt efter DELETE"
      );

      // 3. MyStewardshipView: Avvikelse dispensations shown
      const stewNavBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Min förvaltning")
      );
      assert.ok(stewNavBtn);
      await ui.click(stewNavBtn);
      await ui.wait(
        () =>
          ui.container.textContent.includes("Tillfällig dispens från mTLS") &&
          ui.container.textContent.includes("AVV-UI-01"),
        "Aktiva/utgående Avvikelse-dispenser visas i Förvaltarvyn"
      );

      // 4. AssetCatalogTab: Process and Avvikelse create/edit without technical LCM fields
      const catNavBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Registrera & Redigera")
      );
      assert.ok(catNavBtn);
      await ui.click(catNavBtn);

      const typeSelect = await ui.wait(
        () => ui.container.querySelector('select[aria-label="Objekttyp i katalog"], select'),
        "Objekttypsväljare i EA Asset Catalog"
      );
      const optionValues = Array.from(typeSelect.options).map(o => o.value);
      assert.ok(optionValues.includes("Process"), "Process måste kunna väljas i katalogen");
      assert.ok(optionValues.includes("Avvikelse"), "Avvikelse måste kunna väljas i katalogen");

      await ui.changeValue(typeSelect, "Avvikelse");
      const newBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Skapa Ny")
      );
      assert.ok(newBtn);
      await ui.click(newBtn);
      await ui.wait(
        () => ui.container.textContent.includes("Skapa Ny Avvikelse"),
        "Skapa Ny Avvikelse öppnar diskriminerat formulär"
      );
      assert.equal(
        ui.container.textContent.includes("TIME-åtgärd"),
        false,
        "Avvikelse-formulär får aldrig visa tekniska LCM/TIME-fält"
      );
    } finally {
      await ui.cleanup();
    }
  });
});
