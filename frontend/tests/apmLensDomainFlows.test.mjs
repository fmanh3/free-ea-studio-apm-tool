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

async function createApmLensHarness({ fetchHandler }) {
  const savedGlobals = new Map();
  for (const key of GLOBAL_DOM_KEYS) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  const win = new Window({ url: "http://localhost:8080/" });
  if (!win.HTMLElement.prototype.setPointerCapture) {
    win.HTMLElement.prototype.setPointerCapture = () => {};
    win.HTMLElement.prototype.releasePointerCapture = () => {};
  }
  const rectStub = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 500,
    right: 800,
    width: 800,
    height: 500,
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

  win.localStorage.setItem("labb_token", "session-apm-test");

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

  const pointerDown = async element => {
    await act(async () => {
      const PointerEv = win.PointerEvent || win.MouseEvent;
      element.dispatchEvent(new PointerEv("pointerdown", { bubbles: true, cancelable: true, pointerId: 1 }));
      await flushUi(20);
    });
  };

  const setInputValue = async (input, value) => {
    await act(async () => {
      const prev = input.value;
      const protoSetter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
      if (protoSetter) protoSetter.call(input, value);
      else input.value = value;
      if (input._valueTracker) input._valueTracker.setValue(prev);
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      input.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(10);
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
      if (desc === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, desc);
    }
  };

  return { container, wait, render, click, pointerDown, setInputValue, submitForm, findButtonByText, cleanup };
}

describe("APM Lens Domain Separation & Spreadsheet Sync (#252)", () => {
  it("maps ODS/XLSX export sheets and import payloads purely without React (#252)", async () => {
    const syncMod = await viteServer.ssrLoadModule("/src/apm-lens/apmSpreadsheetSync.ts");
    const {
      DEFAULT_EXPORT_SELECTIONS,
      buildOdsExportSheets,
      mapParsedSheetsToGraphPayload
    } = syncMod;

    const sampleNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Kärnbank", description: "Domän" },
      { id: "app-1", type: "Applikation", name: "Kundportal", description: "Webb", tempo: 6, criticality: "High" },
      { id: "info-1", type: "Information", name: "Kundregister", description: "Master", gdpr: true, security: "K3" }
    ];

    const emptySheets = buildOdsExportSheets(sampleNodes, {
      ...DEFAULT_EXPORT_SELECTIONS,
      Produktomrade: false,
      Formaga: false,
      Process: false,
      Avvikelse: false,
      Applikation: false,
      Service: false,
      Komponent: false,
      Integration: false,
      Produkt: false,
      Information: false,
      Team: false,
      Leverantor: false,
      Person: false
    });
    assert.deepEqual(emptySheets, []);

    const sheets = buildOdsExportSheets(sampleNodes, {
      ...DEFAULT_EXPORT_SELECTIONS,
      Produktomrade: true,
      Formaga: false,
      Process: false,
      Avvikelse: false,
      Applikation: true,
      Service: false,
      Komponent: false,
      Integration: false,
      Produkt: false,
      Information: true,
      Team: false,
      Leverantor: false,
      Person: false
    });
    assert.deepEqual(sheets.map(s => s.name), ["Produktområden", "Applikationer", "Information"]);
    assert.equal(sheets[1].rows[0].Namn, "Kundportal");
    assert.equal(sheets[2].rows[0]["GDPR-känsligt"], "Ja");

    const parsed = mapParsedSheetsToGraphPayload([
      {
        name: "Domäner",
        rows: [{ ID: "dom-x", Namn: "Betalning", Beskrivning: "Kort" }]
      },
      {
        name: "Applikationer",
        rows: [
          { Namn: "Betalmotor", Beskrivning: "Kärna" },
          { Namn: "Orderhub", Beskrivning: "Order", "Tempo (Månader)": "6", Kritikalitet: "High", "Teknisk Skuld": "Low", Arkitekturläge: "Transition", "TIME-åtgärd": "Migrate" }
        ]
      },
      {
        name: "Komponenter",
        rows: [{ ID: "cmp-1", Namn: "AuthLib", Beskrivning: "SDK", "GDPR-känsligt": "Ja" }]
      },
      {
        name: "Information",
        rows: [{ ID: "info-imp-1", Namn: "Kundprofil", Beskrivning: "PII", "GDPR-känsligt": "Ja" }]
      },
      {
        name: "Relationer",
        rows: [
          { ID: "e-real", "Källa (Source ID)": "cmp-1", "Mål (Target ID)": "dom-x", "Typ (Type)": "REALISES" },
          { ID: "e-bad", "Källa (Source ID)": "cmp-1", "Mål (Target ID)": "dom-x", "Typ (Type)": "UNKNOWN_TYPE" }
        ]
      }
    ]);

    assert.equal(parsed.importedNodes.length, 5);
    assert.equal(parsed.importedNodes[0].type, "Produktomrade");
    assert.equal(parsed.importedNodes[1].tempo, undefined);
    assert.equal(parsed.importedNodes[1].criticality, undefined);
    assert.equal(parsed.importedNodes[1].techDebt, undefined);
    assert.equal(parsed.importedNodes[1].architectureState, undefined);
    assert.equal(parsed.importedNodes[1].portfolioAction, undefined);
    assert.equal(parsed.importedNodes[2].tempo, 6);
    assert.equal(parsed.importedNodes[2].criticality, "High");
    assert.equal(parsed.importedNodes[2].architectureState, "Transition");
    assert.equal(parsed.importedNodes[2].portfolioAction, "Migrate");
    assert.equal(parsed.importedNodes[3].tempo, undefined);
    assert.equal(parsed.importedNodes[3].gdpr, undefined);
    assert.equal(parsed.importedNodes[4].type, "Information");
    assert.equal(parsed.importedNodes[4].gdpr, true);
    assert.equal(parsed.importedEdges.length, 2);
    assert.equal(parsed.importedEdges[0].type, "REALISES");
    assert.equal(parsed.importedEdges[1].type, "INTEGRATES");
  });

  it("coordinates shared ApmGraphContext between WardleyMapTab relation creation and AssetCatalogTab local CRUD state", async () => {
    const graphPostRequests = [];
    const sampleNodes = [
      { id: "cap-1", type: "Formaga", name: "Kundhantering", description: "Förmåga", tempo: 120, criticality: "High" },
      { id: "app-core", type: "Applikation", name: "OrderPortal", description: "Orderflöde", tempo: 3, criticality: "High" },
      { id: "comp-db", type: "Komponent", name: "Kärndatabas", description: "Lagring", tempo: 60, criticality: "Critical" }
    ];
    const sampleEdges = [
      { id: "edge-1", sourceId: "app-core", targetId: "comp-db", type: "INTEGRATES", coupling: 0.85, kontrakt: "SQL" }
    ];

    const ui = await createApmLensHarness({
      fetchHandler: async (urlInput, init = {}) => {
        const parsed = new URL(String(urlInput), "http://localhost:8080");
        const method = String(init.method || "GET").toUpperCase();
        if (method === "GET" && parsed.pathname === "/api/scenarios") {
          return jsonResponse([
            {
              id: "sc-1",
              name: "Baslinje",
              description: "Test",
              status: "Utkast",
              decisions: [{ id: "dec-1", title: "Val", alternatives: [{ id: "alt-1", name: "Alt 1", summary: "s", isApproved: false }] }]
            }
          ]);
        }
        if (method === "GET" && parsed.pathname === "/api/graph/nodes") {
          return jsonResponse(sampleNodes);
        }
        if (method === "GET" && parsed.pathname === "/api/graph/edges") {
          return jsonResponse(sampleEdges);
        }
        if (method === "POST" && parsed.pathname === "/api/graph/nodes") {
          const body = JSON.parse(String(init.body || "{}"));
          graphPostRequests.push(body);
          return jsonResponse({ success: true });
        }
        return jsonResponse({});
      }
    });

    try {
      await ui.render();
      await ui.wait(() => ui.container.textContent.includes("3 st"), "3 graph nodes displayed in header");
      assert.ok(ui.container.textContent.includes("1 st"));

      // Switch to Wardley tab, select OrderPortal node via pointerDown, trigger relation creation
      const wardleyTabBtn = ui.findButtonByText("Wardley-diagram");
      assert.ok(wardleyTabBtn);
      await ui.click(wardleyTabBtn);

      const orderNodeBtn = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("#wardley-canvas-container button")).find(b =>
            (b.textContent || "").includes("OrderPortal")
          ),
        "OrderPortal button in Wardley canvas"
      );
      await ui.pointerDown(orderNodeBtn);

      const createRelBtn = await ui.wait(() => ui.findButtonByText("Skapa relation för denna nod"), "Wardley create relation button");
      await ui.click(createRelBtn);

      // Should land in AssetCatalog connections view with OrderPortal pre-filled in source combobox
      await ui.wait(() => ui.container.textContent.includes("Aktiva Kopplingar i grafen"), "Catalog connections view");
      const sourceInput = ui.container.querySelector('input[placeholder="Sök käll-nod..."]');
      assert.ok(sourceInput && sourceInput.value.includes("OrderPortal"), `Expected prefilled source node, got ${sourceInput?.value}`);

      // Switch to Asset nodes view and create a new node via local catalog editor state
      const manageNodesBtn = ui.findButtonByText("Hantera Noder (Assets)");
      assert.ok(manageNodesBtn);
      await ui.click(manageNodesBtn);

      const createNewBtn = await ui.wait(() => ui.findButtonByText("Skapa Ny"), "Create New asset button");
      await ui.click(createNewBtn);

      const nameInput = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("form input[required]")).find(
            inp => inp.getAttribute("type") === "text"
          ),
        "required Name input in AssetCatalogNodeEditor"
      );
      await ui.setInputValue(nameInput, "FakturaMotor");
      await ui.submitForm(nameInput.closest("form"));

      await ui.wait(() => ui.container.textContent.includes("4 st"), "header updated to 4 nodes after create");
      assert.equal(graphPostRequests.length, 1);
      assert.equal(graphPostRequests[0].name, "FakturaMotor");
      assert.equal(graphPostRequests[0].criticality, undefined);
      assert.equal(graphPostRequests[0].techDebt, undefined);
      assert.equal(graphPostRequests[0].architectureState, undefined);
      assert.equal(graphPostRequests[0].portfolioAction, undefined);
      assert.equal(graphPostRequests[0].tempo, undefined);

      // Verify read-only derived security box appears when creating/editing an Applikation
      const createAgainBtn = await ui.wait(() => ui.findButtonByText("Skapa Ny"), "Create New asset button 2");
      await ui.click(createAgainBtn);
      await ui.wait(
        () => ui.container.textContent.includes("Härledd säkerhetsklassning"),
        "Derived security box in AssetCatalogNodeEditor"
      );
      assert.equal(ui.container.textContent.includes("Ej bedömt"), true);
    } finally {
      await ui.cleanup();
    }
  });
});
