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

function buildMinimalQualityReport() {
  return {
    generatedAt: "2026-12-28T12:00:00Z",
    thresholdPct: 50,
    totalObjectsCount: 6,
    contractViolationsCount: 0,
    decisionGapsCount: 0,
    trustGapsCount: 0,
    meaninglessFieldsCount: 0,
    knownExceptionsCount: 0,
    highLeverageFieldsCount: 1,
    placeholderAnomalies: [],
    componentHygiene: {
      totalTechnicalApps: 2,
      exemptSaasOrReviewedCount: 0,
      missingBreakdownIds: [],
      missingBreakdownNames: []
    },
    trustProfile: [],
    knownExceptions: [],
    priorityActions: [],
    leverageActionList: [],
    allFieldMeasurements: [],
    templatesCount: 11
  };
}

function buildCapabilityReport() {
  const dist = {
    totalCount: 1,
    investCount: 1,
    tolerateCount: 0,
    migrateCount: 0,
    eliminateCount: 0,
    investPct: 100,
    toleratePct: 0,
    migratePct: 0,
    eliminatePct: 0,
    overriddenCount: 0
  };
  const capRoot = {
    id: "cap-l1-fin",
    name: "Fakturering & Betalning",
    description: "Övergripande L1-förmåga",
    level: 1,
    parentId: null,
    domainId: "dom-1",
    domainName: "Betalning",
    strategicType: "Core_Operational",
    criticality: "Critical",
    maturityNow: 3,
    maturityTarget: 5,
    maturityGap: 2,
    downtimeImpactPerHourSek: 500000,
    impactNote: null,
    businessOwnerPersonId: "person-1",
    businessOwnerName: "Kim Exempel",
    coverageStatus: "covered",
    directRealiserCount: 1,
    inheritedRealiserCount: 0,
    totalRealiserCount: 1,
    realisingAppCount: 1,
    consolidationCandidate: false,
    timeDistribution: dist,
    realisers: [],
    teams: [],
    children: []
  };
  return {
    generatedAt: "2026-12-28T12:00:00Z",
    totalCapabilities: 1,
    coveredCount: 1,
    phaseOutRiskCount: 0,
    uncoveredCount: 0,
    overriddenObjectsCount: 0,
    consolidationCandidatesCount: 0,
    overallTimeDistribution: dist,
    roots: [capRoot],
    flatCapabilities: [capRoot]
  };
}

async function createAppHarness({ url = "http://localhost:8080/", fetchHandler }) {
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

  win.localStorage.setItem("labb_token", "session-cap-nav-test");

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
      const proto =
        element.tagName === "SELECT"
          ? win.HTMLSelectElement.prototype
          : win.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      descriptor?.set?.call(element, nextValue);
      element.dispatchEvent(new win.Event("input", { bubbles: true }));
      element.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(25);
    });
  };

  const submitForm = async form => {
    await act(async () => {
      form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      await flushUi(30);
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

describe("Navigation, Frågeregister A4-01 & Katalogsynk (#304)", () => {
  it("tar bort duplicerad EOL-knapp, lägger till Förmågekarta (A4), hoppar från A4-01 i frågeregistret och stödjer ?tab=capabilities", async () => {
    const capabilityMapCalls = [];
    const graphNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Betalning", description: "" },
      { id: "cap-l1-fin", type: "Formaga", name: "Fakturering & Betalning", description: "", level: 1 }
    ];

    const a4Question = {
      id: "A4-01",
      themeId: "T3",
      themeName: "Förmåga, konsolidering och affärsvärde",
      text: "Vilka förmågor (L1–L3) finns, hur ser mognadsgapet ut och vilka saknar realiserande applikation?",
      personas: ["A4", "A1"],
      personaNames: ["Affärsarkitekt", "Chefsarkitekt"],
      status: "Besvaras",
      targetTab: "capabilities",
      subTab: null,
      description: "Förmågekarta L1–L3 med uppåthärledd realisering, avbrottskonsekvens och mognadsgap.",
      note: null,
      coveragePct: 100,
      dependency: { objectType: "Formaga", fieldName: "criticality" },
      apiEndpoint: "/api/capabilities/coverage"
    };

    const createFetch = () => async input => {
      const parsed = new URL(String(input), "http://localhost:8080");
      if (parsed.pathname === "/api/scenarios") return jsonResponse([]);
      if (parsed.pathname === "/api/graph/nodes") return jsonResponse(graphNodes);
      if (parsed.pathname === "/api/graph/edges") return jsonResponse([]);
      if (parsed.pathname === "/api/data-quality") return jsonResponse(buildMinimalQualityReport());
      if (parsed.pathname === "/api/data-quality/templates") return jsonResponse({ templates: [] });
      if (parsed.pathname === "/api/questions") {
        return jsonResponse({
          generatedAt: "2026-12-28T12:00:00Z",
          thresholdPct: 50,
          totalCount: 1,
          besvarasCount: 1,
          delvisCount: 0,
          blockeradCount: 0,
          inteByggdCount: 0,
          utanforModellenCount: 0,
          personas: [{ id: "A4", name: "Affärsarkitekt" }],
          themes: [
            {
              id: "T3",
              name: "Förmåga, konsolidering och affärsvärde",
              guidingQuestion: "Vilka förmågor behöver stärkas?",
              questions: [a4Question]
            }
          ]
        });
      }
      if (parsed.pathname === "/api/questions/A4-01") {
        return jsonResponse({
          question: a4Question,
          guidingQuestion: "Vilka förmågor behöver stärkas?",
          berakning: {
            objectType: "Formaga",
            fieldName: "criticality",
            coveragePct: 100,
            missingObjectIds: []
          },
          lasesUppTillsammansMed: []
        });
      }
      if (parsed.pathname === "/api/capabilities/map") {
        capabilityMapCalls.push(parsed.pathname);
        return jsonResponse(buildCapabilityReport());
      }
      return jsonResponse({ error: `Unhandled ${parsed.pathname}` }, 404);
    };

    const harness = await createAppHarness({ fetchHandler: createFetch() });
    try {
      await harness.render();
      const aside = await harness.wait(
        () => harness.container.querySelector("aside"),
        "sidebar mounted"
      );
      const sidebarText = aside.textContent || "";
      assert.equal(sidebarText.includes("Förmågekarta (A4)"), true);
      assert.equal(sidebarText.includes("Livscykelhorisont (EOL)"), true);
      assert.equal(sidebarText.includes("Föråldringsrisk (EOL)"), false);

      // Öppna Kända Brister & Frågor -> Frågeregister (T1–T8) -> A4-01 -> Öppna målvy →
      const dqBtn = Array.from(aside.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Kända Brister")
      );
      assert.ok(dqBtn);
      await harness.click(dqBtn);

      const qTabBtn = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("button")).find(b =>
            b.textContent?.includes("Frågeregister (T1–T8)")
          ),
        "Frågeregister subtab"
      );
      await harness.click(qTabBtn);

      const a4Row = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("button")).find(b =>
            b.textContent?.includes("A4-01")
          ),
        "A4-01 row in registry"
      );
      await harness.click(a4Row);

      const jumpBtn = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("button")).find(b =>
            b.textContent?.includes("Öppna målvy")
          ),
        "Öppna målvy button for A4-01"
      );
      await harness.click(jumpBtn);

      await harness.wait(
        () =>
          capabilityMapCalls.length >= 1 &&
          harness.container.textContent?.includes("Totalt L1–L3") &&
          harness.container.textContent?.includes("A4-04"),
        "CapabilityMapView and QUESTIONS.capabilities A4-01..A4-04 rendered"
      );
      const mainText = harness.container.textContent || "";
      assert.equal(mainText.includes("Fakturering & Betalning"), true);
      assert.equal(mainText.includes("A4-01"), true);
      assert.equal(mainText.includes("A4-02"), true);
      assert.equal(mainText.includes("A4-03"), true);
      assert.equal(mainText.includes("A4-04"), true);
    } finally {
      await harness.cleanup();
    }

    // URL deep-link ?tab=capabilities
    const deepLinkHarness = await createAppHarness({
      url: "http://localhost:8080/?tab=capabilities",
      fetchHandler: createFetch()
    });
    try {
      await deepLinkHarness.render();
      await deepLinkHarness.wait(
        () =>
          deepLinkHarness.container.textContent?.includes("Totalt L1–L3") &&
          deepLinkHarness.container.textContent?.includes("A4-01"),
        "deep link ?tab=capabilities opens CapabilityMapView with A4-01"
      );
    } finally {
      await deepLinkHarness.cleanup();
    }
  });

  it("synkroniserar Formaga-hierarki/ägarskap (parentId/CHILD_OF, ownerTeamId, businessOwnerPersonId) och TIME/State-överstyrning i EA Asset Catalog", async () => {
    const savedNodes = [];
    const savedEdges = [];

    let graphNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Betalning", description: "" },
      { id: "team-1", type: "Team", name: "Team Betalning", description: "", teamType: "Stream-aligned" },
      { id: "person-1", type: "Person", name: "Kim Exempel", description: "" },
      { id: "cap-l1-fin", type: "Formaga", name: "Fakturering & Betalning", description: "", level: 1, domainId: "dom-1" },
      { id: "cap-l1-alt", type: "Formaga", name: "Risk & Compliance", description: "", level: 1, domainId: "dom-1" },
      { id: "cap-l2-pay", type: "Formaga", name: "Betalningshantering", description: "", level: 2, parentId: "cap-l1-fin", domainId: "dom-1" },
      { id: "cap-l3-clear", type: "Formaga", name: "SEPA Realtidsclearing", description: "", level: 3, parentId: "cap-l2-pay", domainId: "dom-1" },
      {
        id: "app-pay-1",
        type: "Applikation",
        name: "Payment Broker Gateway",
        description: "Betalhubb",
        criticality: "Critical",
        techDebt: "Low",
        portfolioAction: "Invest",
        architectureState: "AsIs"
      }
    ];
    let graphEdges = [
      { id: "edge-cap-l2-pay-child", sourceId: "cap-l2-pay", targetId: "cap-l1-fin", type: "CHILD_OF" },
      { id: "edge-cap-l3-clear-child", sourceId: "cap-l3-clear", targetId: "cap-l2-pay", type: "CHILD_OF" }
    ];

    const harness = await createAppHarness({
      fetchHandler: async (input, init) => {
        const parsed = new URL(String(input), "http://localhost:8080");
        const method = init?.method || "GET";
        if (parsed.pathname === "/api/scenarios") return jsonResponse([]);
        if (parsed.pathname === "/api/graph/nodes" && method === "GET") return jsonResponse(graphNodes);
        if (parsed.pathname === "/api/graph/edges" && method === "GET") return jsonResponse(graphEdges);
        if (parsed.pathname === "/api/graph/nodes" && method === "POST") {
          const payload = JSON.parse(String(init?.body || "{}"));
          savedNodes.push(payload);
          graphNodes = graphNodes.map(n => (n.id === payload.id ? payload : n));
          return jsonResponse({ success: true, node: payload });
        }
        if (parsed.pathname === "/api/graph/edges" && method === "POST") {
          const payload = JSON.parse(String(init?.body || "{}"));
          savedEdges.push(payload);
          const idx = graphEdges.findIndex(e => e.id === payload.id);
          if (idx >= 0) graphEdges[idx] = payload;
          else graphEdges.push(payload);
          return jsonResponse({ success: true, edge: payload });
        }
        return jsonResponse({ error: `Unhandled ${method} ${parsed.pathname}` }, 404);
      }
    });

    try {
      await harness.render();
      const aside = await harness.wait(() => harness.container.querySelector("aside"), "sidebar");
      const catalogBtn = Array.from(aside.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Registrera & Redigera")
      );
      assert.ok(catalogBtn);
      await harness.click(catalogBtn);

      const typeSelect = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("select")).find(sel =>
            Array.from(sel.querySelectorAll("option")).some(o => o.value === "Formaga")
          ),
        "catalog object type selector"
      );
      await harness.changeValue(typeSelect, "Formaga");

      const editCapRow = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("tr")).find(tr =>
            tr.textContent?.includes("Betalningshantering")
          ),
        "Betalningshantering row"
      );
      const editCapBtn = Array.from(editCapRow.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Redigera")
      );
      assert.ok(editCapBtn);
      await harness.click(editCapBtn);

      const parentSelect = await harness.wait(
        () => harness.container.querySelector('select[aria-label="Föräldraförmåga"]'),
        "Föräldraförmåga select"
      );
      const parentOptionIds = Array.from(parentSelect.querySelectorAll("option")).map(o => o.value);
      assert.equal(parentOptionIds.includes("cap-l1-alt"), true);
      assert.equal(parentOptionIds.includes("cap-l2-pay"), false);
      assert.equal(parentOptionIds.includes("cap-l3-clear"), false);

      const domainSelect = harness.container.querySelector('select[aria-label="Produktområde"]');
      const ownerPersonSelect = harness.container.querySelector('select[aria-label="Förmågeägare"]');
      const ownerTeamSelect = harness.container.querySelector('select[aria-label="Förvaltande Team"]');
      assert.ok(domainSelect);
      assert.ok(ownerPersonSelect);
      assert.ok(ownerTeamSelect);

      await harness.changeValue(parentSelect, "cap-l1-alt");
      await harness.changeValue(ownerPersonSelect, "person-1");
      await harness.changeValue(ownerTeamSelect, "team-1");

      const capForm = parentSelect.closest("form");
      assert.ok(capForm);
      await harness.submitForm(capForm);

      await harness.wait(
        () => savedNodes.some(n => n.id === "cap-l2-pay" && n.parentId === "cap-l1-alt"),
        "saved capability node"
      );
      const savedCap = savedNodes.find(n => n.id === "cap-l2-pay");
      assert.equal(savedCap.level, 2);
      assert.equal(savedCap.businessOwnerPersonId, "person-1");
      assert.equal(savedCap.ownerTeamId, "team-1");
      assert.equal(
        savedEdges.some(e => e.type === "CHILD_OF" && e.sourceId === "cap-l2-pay" && e.targetId === "cap-l1-alt"),
        true
      );
      assert.equal(
        savedEdges.some(e => e.type === "OWNED_BY" && e.sourceId === "cap-l2-pay" && e.targetId === "team-1"),
        true
      );

      // Redigera Applikation och verifiera manuell TIME/State-överstyrning + återställning
      await harness.changeValue(typeSelect, "Applikation");
      const editAppRow = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("tr")).find(tr =>
            tr.textContent?.includes("Payment Broker Gateway")
          ),
        "Payment Broker Gateway row"
      );
      const editAppBtn = Array.from(editAppRow.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Redigera")
      );
      assert.ok(editAppBtn);
      await harness.click(editAppBtn);

      const timeSelect = await harness.wait(
        () => harness.container.querySelector('select[aria-label="TIME-åtgärd"]'),
        "TIME-åtgärd select"
      );
      const stateSelect = harness.container.querySelector('select[aria-label="Arkitekturläge"]');
      assert.ok(stateSelect);

      await harness.changeValue(timeSelect, "Migrate");
      await harness.changeValue(stateSelect, "Transition");

      const reasonInput = await harness.wait(
        () => harness.container.querySelector('input[aria-label="Motivering för livscykelöverstyrning"]'),
        "override reason input appears"
      );
      assert.equal(harness.container.textContent?.includes("Manuell TIME/State-överstyrning aktiv"), true);
      await harness.changeValue(reasonInput, "Manuellt beslut i arkitekturråd");

      const appForm = timeSelect.closest("form");
      assert.ok(appForm);
      await harness.submitForm(appForm);

      await harness.wait(
        () => savedNodes.some(n => n.id === "app-pay-1" && n.actionManualOverride === true),
        "saved app with manual override"
      );
      const savedApp = savedNodes.find(n => n.id === "app-pay-1" && n.actionManualOverride === true);
      assert.equal(savedApp.portfolioAction, "Migrate");
      assert.equal(savedApp.architectureState, "Transition");
      assert.equal(savedApp.stateManualOverride, true);
      assert.equal(savedApp.lifecycleOverrideReason, "Manuellt beslut i arkitekturråd");

      // Öppna igen och återställ överstyrningsflaggor
      const reopenBtn = Array.from(
        harness.container.querySelectorAll("tr")
      )
        .find(tr => tr.textContent?.includes("Payment Broker Gateway"))
        ?.querySelectorAll("button")[1];
      assert.ok(reopenBtn);
      await harness.click(reopenBtn);

      const clearBtn = await harness.wait(
        () =>
          Array.from(harness.container.querySelectorAll("button")).find(b =>
            b.textContent?.includes("Återställ till automatisk beräkning")
          ),
        "reset override flags button"
      );
      await harness.click(clearBtn);

      const resetForm = harness.container.querySelector('select[aria-label="TIME-åtgärd"]')?.closest("form");
      assert.ok(resetForm);
      await harness.submitForm(resetForm);

      await harness.wait(
        () =>
          savedNodes.some(
            n =>
              n.id === "app-pay-1" &&
              n.actionManualOverride === false &&
              n.stateManualOverride === false
          ),
        "saved app after clearing manual override"
      );
    } finally {
      await harness.cleanup();
    }
  });
});
