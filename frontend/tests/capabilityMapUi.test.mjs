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

function makeDistribution(investCount, tolerateCount, migrateCount, eliminateCount, overriddenCount = 0) {
  const totalCount = investCount + tolerateCount + migrateCount + eliminateCount;
  const pct = c => (totalCount === 0 ? 0 : Math.round((c / totalCount) * 100));
  return {
    totalCount,
    investCount,
    tolerateCount,
    migrateCount,
    eliminateCount,
    investPct: pct(investCount),
    toleratePct: pct(tolerateCount),
    migratePct: pct(migrateCount),
    eliminatePct: pct(eliminateCount),
    overriddenCount
  };
}

function buildMockCapabilityReport({ overrideActive = true, addedChild = false, linkedProductOnUncovered = false, linkedTeamOnUncovered = false }) {
  const cap3Node = {
    id: "cap-l3-clear",
    name: "SEPA Realtidsclearing",
    description: "L3-clearingförmåga",
    level: 3,
    parentId: "cap-l2-pay",
    domainId: "dom-1",
    domainName: "Betalning",
    strategicType: "Differentiating",
    criticality: "Critical",
    maturityNow: 3,
    maturityTarget: 5,
    maturityGap: 2,
    downtimeImpactPerHourSek: 500000,
    impactNote: null,
    businessOwnerPersonId: "person-1",
    businessOwnerName: "Kim Exempel",
    coverageStatus: "covered",
    directRealiserCount: 2,
    inheritedRealiserCount: 0,
    totalRealiserCount: 2,
    realisingAppCount: 2,
    consolidationCandidate: true,
    timeDistribution: makeDistribution(1, overrideActive ? 1 : 0, 0, 0, overrideActive ? 1 : 0),
    realisers: [
      {
        objectId: "app-pay-1",
        objectName: "Payment Broker Gateway",
        objectType: "Applikation",
        calculatedAction: "Invest",
        calculatedState: "AsIs",
        calculationReasons: ["P3 (Kärnobjekt): Critical kritikalitet med låg teknisk skuld."],
        storedAction: "Invest",
        storedState: "AsIs",
        effectiveAction: "Invest",
        effectiveState: "AsIs",
        isActionOverridden: false,
        isStateOverridden: false,
        isOverridden: false,
        overrideReason: null,
        overrideBy: null,
        overrideAt: null,
        edgeId: "e-pay1-cap3",
        isInherited: false,
        inheritedFromCapabilityId: null,
        inheritedFromCapabilityName: null,
        criticality: "Critical",
        techDebt: "Low",
        annualTcoSek: 1400000,
        ownerTeamId: "team-1",
        ownerTeamName: "Team Betalning"
      },
      {
        objectId: "app-pay-2",
        objectName: "Clearing Fallback Engine",
        objectType: "Applikation",
        calculatedAction: "Invest",
        calculatedState: "AsIs",
        calculationReasons: ["P3 (Mognadsgap): Realiserar differentierande förmåga SEPA Realtidsclearing (3 -> 5)."],
        storedAction: overrideActive ? "Tolerate" : "Invest",
        storedState: "AsIs",
        effectiveAction: overrideActive ? "Tolerate" : "Invest",
        effectiveState: "AsIs",
        isActionOverridden: overrideActive,
        isStateOverridden: false,
        isOverridden: overrideActive,
        overrideReason: overrideActive ? "Fryst budget i väntan på Q4-beslut" : null,
        overrideBy: overrideActive ? "kim.architect@example.org" : null,
        overrideAt: overrideActive ? "2026-12-01T09:00:00Z" : null,
        edgeId: "e-pay2-cap3",
        isInherited: false,
        inheritedFromCapabilityId: null,
        inheritedFromCapabilityName: null,
        criticality: "High",
        techDebt: "Low",
        annualTcoSek: 650000,
        ownerTeamId: "team-1",
        ownerTeamName: "Team Betalning"
      }
    ],
    teams: [],
    children: []
  };

  const cap2Node = {
    id: "cap-l2-pay",
    name: "Betalningshantering",
    description: "L2-betalning",
    level: 2,
    parentId: "cap-l1-fin",
    domainId: "dom-1",
    domainName: "Betalning",
    strategicType: "Differentiating",
    criticality: "Critical",
    maturityNow: 3,
    maturityTarget: 5,
    maturityGap: 2,
    downtimeImpactPerHourSek: 500000,
    impactNote: null,
    businessOwnerPersonId: "person-1",
    businessOwnerName: "Kim Exempel",
    coverageStatus: "covered",
    directRealiserCount: 0,
    inheritedRealiserCount: 2,
    totalRealiserCount: 2,
    realisingAppCount: 2,
    consolidationCandidate: true,
    timeDistribution: makeDistribution(1, overrideActive ? 1 : 0, 0, 0, overrideActive ? 1 : 0),
    realisers: cap3Node.realisers.map(r => ({
      ...r,
      isInherited: true,
      inheritedFromCapabilityId: "cap-l3-clear",
      inheritedFromCapabilityName: "SEPA Realtidsclearing"
    })),
    teams: [],
    children: [cap3Node]
  };

  const cap2Risk = {
    id: "cap-l2-legacy",
    name: "Batchfakturering",
    description: "Förmåga under utfasning",
    level: 2,
    parentId: "cap-l1-fin",
    domainId: "dom-1",
    domainName: "Betalning",
    strategicType: "Core_Operational",
    criticality: "High",
    maturityNow: 2,
    maturityTarget: 4,
    maturityGap: 2,
    downtimeImpactPerHourSek: 240000,
    impactNote: null,
    businessOwnerPersonId: "person-1",
    businessOwnerName: "Kim Exempel",
    coverageStatus: "phase_out_risk",
    directRealiserCount: 1,
    inheritedRealiserCount: 0,
    totalRealiserCount: 1,
    realisingAppCount: 1,
    consolidationCandidate: false,
    timeDistribution: makeDistribution(0, 0, 1, 0, 0),
    realisers: [
      {
        objectId: "app-legacy-inv",
        objectName: "Legacy Invoice Batch",
        objectType: "Applikation",
        calculatedAction: "Migrate",
        calculatedState: "Transition",
        calculationReasons: ["P2 (EOL-risk): Utgången (EOL) via DB2 Engine."],
        storedAction: "Migrate",
        storedState: "Transition",
        effectiveAction: "Migrate",
        effectiveState: "Transition",
        isActionOverridden: false,
        isStateOverridden: false,
        isOverridden: false,
        overrideReason: null,
        overrideBy: null,
        overrideAt: null,
        edgeId: "e-leg-cap2",
        isInherited: false,
        inheritedFromCapabilityId: null,
        inheritedFromCapabilityName: null,
        criticality: "High",
        techDebt: "Critical",
        annualTcoSek: 2100000,
        ownerTeamId: "team-1",
        ownerTeamName: "Team Betalning"
      }
    ],
    teams: [],
    children: []
  };

  const cap2UncoveredRealisers = [];
  if (linkedProductOnUncovered) {
    cap2UncoveredRealisers.push({
      objectId: "prod-esg",
      objectName: "Nordic ESG SaaS",
      objectType: "Produkt",
      calculatedAction: "Tolerate",
      calculatedState: "AsIs",
      calculationReasons: ["P3 (Stabil bas): Inga akuta förändringsbehov, EOL-risker eller skjuvsömmar."],
      storedAction: "Tolerate",
      storedState: "AsIs",
      effectiveAction: "Tolerate",
      effectiveState: "AsIs",
      isActionOverridden: false,
      isStateOverridden: false,
      isOverridden: false,
      overrideReason: null,
      overrideBy: null,
      overrideAt: null,
      edgeId: "e-prod-esg",
      isInherited: false,
      inheritedFromCapabilityId: null,
      inheritedFromCapabilityName: null,
      criticality: "Medium",
      techDebt: "Low",
      annualTcoSek: null,
      ownerTeamId: null,
      ownerTeamName: null
    });
  }

  const cap2Uncovered = {
    id: "cap-l2-uncovered",
    name: "Hållbarhetsrapportering (CSRD)",
    description: "Vit fläck utan realisering",
    level: 2,
    parentId: "cap-l1-fin",
    domainId: "dom-1",
    domainName: "Betalning",
    strategicType: "Differentiating",
    criticality: "High",
    maturityNow: 1,
    maturityTarget: 4,
    maturityGap: 3,
    downtimeImpactPerHourSek: 120000,
    impactNote: null,
    businessOwnerPersonId: "person-1",
    businessOwnerName: "Kim Exempel",
    coverageStatus: linkedProductOnUncovered ? "covered" : "uncovered",
    directRealiserCount: cap2UncoveredRealisers.length,
    inheritedRealiserCount: 0,
    totalRealiserCount: cap2UncoveredRealisers.length,
    realisingAppCount: 0,
    consolidationCandidate: false,
    timeDistribution: linkedProductOnUncovered ? makeDistribution(0, 1, 0, 0, 0) : makeDistribution(0, 0, 0, 0, 0),
    realisers: cap2UncoveredRealisers,
    teams: linkedTeamOnUncovered
      ? [
          {
            teamId: "team-1",
            teamName: "Team Betalning",
            teamType: "Stream-aligned",
            relationType: "SUPPORTED_BY",
            edgeId: "e-team-sup",
            isInherited: false,
            inheritedFromCapabilityId: null,
            inheritedFromCapabilityName: null
          }
        ]
      : [],
    children: []
  };

  const addedL2 = addedChild
    ? [
        {
          id: "cap-l2-added",
          name: "Automatisk Avstämning",
          description: "Nyskapad underförmåga",
          level: 2,
          parentId: "cap-l1-fin",
          domainId: "dom-1",
          domainName: "Betalning",
          strategicType: "Core_Operational",
          criticality: "Medium",
          maturityNow: 2,
          maturityTarget: 4,
          maturityGap: 2,
          downtimeImpactPerHourSek: 80000,
          impactNote: null,
          businessOwnerPersonId: null,
          businessOwnerName: null,
          coverageStatus: "uncovered",
          directRealiserCount: 0,
          inheritedRealiserCount: 0,
          totalRealiserCount: 0,
          realisingAppCount: 0,
          consolidationCandidate: false,
          timeDistribution: makeDistribution(0, 0, 0, 0, 0),
          realisers: [],
          teams: [],
          children: []
        }
      ]
    : [];

  const cap1Node = {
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
    directRealiserCount: 0,
    inheritedRealiserCount: 3 + cap2UncoveredRealisers.length,
    totalRealiserCount: 3 + cap2UncoveredRealisers.length,
    realisingAppCount: 3,
    consolidationCandidate: true,
    timeDistribution: makeDistribution(
      overrideActive ? 1 : 2,
      (overrideActive ? 1 : 0) + (linkedProductOnUncovered ? 1 : 0),
      1,
      0,
      overrideActive ? 1 : 0
    ),
    realisers: [...cap2Node.realisers, ...cap2Risk.realisers, ...cap2UncoveredRealisers],
    teams: [
      {
        teamId: "team-1",
        teamName: "Team Betalning",
        teamType: "Stream-aligned",
        relationType: "OWNED_BY",
        edgeId: "e-cap1-team1",
        isInherited: false,
        inheritedFromCapabilityId: null,
        inheritedFromCapabilityName: null
      }
    ],
    children: [cap2Node, cap2Risk, cap2Uncovered, ...addedL2]
  };

  const flat = [cap1Node, cap2Node, cap2Risk, cap2Uncovered, ...addedL2, cap3Node];
  return {
    generatedAt: "2026-12-28T12:00:00Z",
    totalCapabilities: flat.length,
    coveredCount: flat.filter(c => c.coverageStatus === "covered").length,
    phaseOutRiskCount: flat.filter(c => c.coverageStatus === "phase_out_risk").length,
    uncoveredCount: flat.filter(c => c.coverageStatus === "uncovered").length,
    overriddenObjectsCount: overrideActive ? 1 : 0,
    consolidationCandidatesCount: flat.filter(c => c.consolidationCandidate).length,
    overallTimeDistribution: cap1Node.timeDistribution,
    roots: [cap1Node],
    flatCapabilities: flat
  };
}

async function createCapabilityHarness({ fetchHandler }) {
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

  win.localStorage.setItem("labb_token", "session-cap-ui-test");

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;

  const ctxMod = await viteServer.ssrLoadModule("/src/apm-lens/ApmGraphContext.tsx");
  const capMod = await viteServer.ssrLoadModule("/src/apm-lens/capabilities/CapabilityMapView.tsx");
  const ApmGraphProvider = ctxMod.ApmGraphProvider;
  const CapabilityMapView = capMod.CapabilityMapView;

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
      root.render(React.createElement(ApmGraphProvider, null, React.createElement(CapabilityMapView)));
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

  return { win, container, wait, render, click, changeValue, cleanup };
}

describe("Förmågekarta, Täckningsanalys & Förändringsdriven TIME-arbetsyta (#303)", () => {
  it("renderar KPI-kort, L1-L3-nästling, tregradig täckning, TIME-stapel med överstyrningsikon, Team-separation och filter", async () => {
    const mapQueries = [];
    const graphNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Betalning", description: "" },
      { id: "team-1", type: "Team", name: "Team Betalning", description: "", teamType: "Stream-aligned" },
      { id: "person-1", type: "Person", name: "Kim Exempel", description: "" },
      { id: "prod-esg", type: "Produkt", name: "Nordic ESG SaaS", description: "" },
      { id: "cap-l1-fin", type: "Formaga", name: "Fakturering & Betalning", description: "", level: 1 }
    ];

    const harness = await createCapabilityHarness({
      fetchHandler: async input => {
        const url = String(input);
        if (url.includes("/api/scenarios")) return jsonResponse([]);
        if (url.includes("/api/graph/nodes")) return jsonResponse(graphNodes);
        if (url.includes("/api/graph/edges")) return jsonResponse([]);
        if (url.includes("/api/capabilities/map")) {
          mapQueries.push(url);
          const parsed = new URL(url, "http://localhost");
          const covFilter = parsed.searchParams.get("coverageStatus");
          const onlyOvr = parsed.searchParams.get("onlyOverridden") === "true";
          const report = buildMockCapabilityReport({ overrideActive: true });
          if (covFilter) {
            const matching = report.flatCapabilities.filter(c => c.coverageStatus === covFilter);
            report.flatCapabilities = matching;
            report.roots = matching;
          }
          if (onlyOvr) {
            const matching = report.flatCapabilities.filter(c => c.timeDistribution.overriddenCount > 0);
            report.flatCapabilities = matching;
            report.roots = matching;
          }
          return jsonResponse(report);
        }
        return jsonResponse({ error: `Unhandled ${url}` }, 404);
      }
    });

    try {
      await harness.render();
      await harness.wait(() => harness.container.textContent?.includes("Fakturering & Betalning"), "initial capability map");

      const text = harness.container.textContent || "";
      assert.equal(text.includes("Totalt L1–L3"), true);
      assert.equal(text.includes("Utfasningsrisk"), true);
      assert.equal(text.includes("Saknar täckning"), true);
      assert.equal(text.includes("SEPA Realtidsclearing"), true);
      assert.equal(text.includes("Hållbarhetsrapportering (CSRD)"), true);
      assert.equal(text.includes("Team Betalning"), true);
      assert.equal(text.includes("⚡"), true);
      assert.equal(text.includes("500 kSEK/h"), true);
      assert.equal(text.includes("Nu 3 → Mål 5"), true);

      const covSelect = harness.container.querySelector('select[aria-label="Filtrera täckningsstatus"]');
      assert.ok(covSelect);
      await harness.changeValue(covSelect, "phase_out_risk");
      await harness.wait(
        () => mapQueries.some(q => q.includes("coverageStatus=phase_out_risk")),
        "coverageStatus=phase_out_risk refetch"
      );

      await harness.changeValue(covSelect, "");
      const ovrCheckbox = Array.from(harness.container.querySelectorAll('input[type="checkbox"]'))[0];
      assert.ok(ovrCheckbox);
      await harness.click(ovrCheckbox);
      await harness.wait(() => mapQueries.some(q => q.includes("onlyOverridden=true")), "onlyOverridden=true refetch");
    } finally {
      await harness.cleanup();
    }
  });

  it("stöder cykelsäkert föräldraurval, skapande av underförmåga, länkning av Produkt/Team och manuell TIME-överstyrning med 1-klicksåterställning + ApmGraphContext-synk", async () => {
    let overrideActive = true;
    let addedChild = false;
    let linkedProductOnUncovered = false;
    let linkedTeamOnUncovered = false;
    let nodeFetchCount = 0;

    const createCalls = [];
    const linkCalls = [];
    const unlinkCalls = [];
    const lifecycleCalls = [];

    const graphNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Betalning", description: "" },
      { id: "team-1", type: "Team", name: "Team Betalning", description: "", teamType: "Stream-aligned" },
      { id: "person-1", type: "Person", name: "Kim Exempel", description: "" },
      { id: "prod-esg", type: "Produkt", name: "Nordic ESG SaaS", description: "" },
      { id: "app-pay-1", type: "Applikation", name: "Payment Broker Gateway", description: "" },
      { id: "app-pay-2", type: "Applikation", name: "Clearing Fallback Engine", description: "" },
      { id: "cap-l1-fin", type: "Formaga", name: "Fakturering & Betalning", description: "", level: 1 }
    ];

    const harness = await createCapabilityHarness({
      fetchHandler: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url.includes("/api/scenarios")) return jsonResponse([]);
        if (url.includes("/api/graph/nodes")) {
          nodeFetchCount += 1;
          return jsonResponse(graphNodes);
        }
        if (url.includes("/api/graph/edges")) return jsonResponse([]);
        if (url.includes("/api/capabilities/map")) {
          return jsonResponse(
            buildMockCapabilityReport({
              overrideActive,
              addedChild,
              linkedProductOnUncovered,
              linkedTeamOnUncovered
            })
          );
        }
        if (url.endsWith("/api/capabilities") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          createCalls.push(body);
          addedChild = true;
          return jsonResponse({ capability: { id: "cap-l2-added", type: "Formaga", level: 2, ...body } }, 201);
        }
        if (url.includes("/api/capabilities/") && url.includes("/links") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          linkCalls.push({ url, body });
          if (body.relationType === "REALISES") linkedProductOnUncovered = true;
          if (body.relationType === "SUPPORTED_BY") linkedTeamOnUncovered = true;
          return jsonResponse({ edge: { id: "edge-new-1", sourceId: body.objectId, targetId: "cap-l2-uncovered", type: body.relationType } }, 201);
        }
        if (url.includes("/api/capabilities/") && url.includes("/links/") && method === "DELETE") {
          unlinkCalls.push(url);
          linkedProductOnUncovered = false;
          return jsonResponse({ success: true, deletedEdgeId: "e-prod-esg" });
        }
        if (url.includes("/api/capabilities/objects/") && url.endsWith("/lifecycle") && method === "PATCH") {
          const body = JSON.parse(String(init?.body || "{}"));
          lifecycleCalls.push({ url, body });
          overrideActive = !body.resetToCalculated;
          return jsonResponse({
            success: true,
            node: { id: "app-pay-2", type: "Applikation", name: "Clearing Fallback Engine", description: "" },
            lifecycle: {
              objectId: "app-pay-2",
              objectName: "Clearing Fallback Engine",
              objectType: "Applikation",
              calculatedAction: "Invest",
              calculatedState: "AsIs",
              calculationReasons: ["P3 (Mognadsgap)"],
              storedAction: body.resetToCalculated ? "Invest" : body.portfolioAction || "Tolerate",
              storedState: "AsIs",
              effectiveAction: body.resetToCalculated ? "Invest" : body.portfolioAction || "Tolerate",
              effectiveState: "AsIs",
              isActionOverridden: !body.resetToCalculated,
              isStateOverridden: false,
              isOverridden: !body.resetToCalculated,
              overrideReason: body.resetToCalculated ? null : body.overrideReason || null,
              overrideBy: "kim.architect@example.org",
              overrideAt: "2026-12-28T12:00:00Z"
            }
          });
        }
        return jsonResponse({ error: `Unhandled ${method} ${url}` }, 404);
      }
    });

    try {
      await harness.render();
      await harness.wait(() => harness.container.textContent?.includes("Fakturering & Betalning"), "map ready");
      const initialNodeFetches = nodeFetchCount;

      // 1. Cycle-safe parent selector on selected L1 (with L2+L3 children) excludes self, children and L3
      const parentSelect = harness.container.querySelector('select[aria-label="Föräldraförmåga"]');
      assert.ok(parentSelect);
      const eligibleParentIds = Array.from(parentSelect.querySelectorAll("option")).map(o => o.value);
      assert.equal(eligibleParentIds.includes("cap-l1-fin"), false);
      assert.equal(eligibleParentIds.includes("cap-l2-pay"), false);
      assert.equal(eligibleParentIds.includes("cap-l3-clear"), false);

      // 2. Click "+ Underförmåga" on L1 card and submit creation -> triggers POST & graph sync
      const subBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("+ Underförmåga")
      );
      assert.ok(subBtn);
      await harness.click(subBtn);
      const nameInput = harness.container.querySelector('input[aria-label="Förmågenamn"]');
      assert.ok(nameInput);
      await harness.changeValue(nameInput, "Automatisk Avstämning");
      const createBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Skapa förmåga")
      );
      assert.ok(createBtn);
      await harness.click(createBtn);
      await harness.wait(() => harness.container.textContent?.includes("Automatisk Avstämning"), "created sub-capability rendered");
      assert.equal(createCalls.length, 1);
      assert.equal(createCalls[0].parentId, "cap-l1-fin");
      assert.ok(nodeFetchCount > initialNodeFetches, "ApmGraphContext loadGraphData must refresh after mutation");

      // 3. Select uncovered CSRD capability, link Produkt (REALISES) + Team (SUPPORTED_BY), then unlink
      const csrdCard = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Hållbarhetsrapportering (CSRD)")
      );
      assert.ok(csrdCard);
      await harness.click(csrdCard);

      const objSelect = harness.container.querySelector('select[aria-label="Välj realiserande objekt"]');
      assert.ok(objSelect);
      await harness.changeValue(objSelect, "prod-esg");
      const linkObjBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Koppla REALISES")
      );
      assert.ok(linkObjBtn);
      await harness.click(linkObjBtn);
      await harness.wait(() => harness.container.textContent?.includes("Nordic ESG SaaS"), "linked product rendered");
      assert.equal(linkCalls.some(c => c.body.objectId === "prod-esg" && c.body.relationType === "REALISES"), true);

      const teamSelect = harness.container.querySelector('select[aria-label="Välj team"]');
      assert.ok(teamSelect);
      await harness.changeValue(teamSelect, "team-1");
      const teamRelSelect = harness.container.querySelector('select[aria-label="Välj teamrelation"]');
      assert.ok(teamRelSelect);
      await harness.changeValue(teamRelSelect, "SUPPORTED_BY");
      const linkTeamBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Koppla team")
      );
      assert.ok(linkTeamBtn);
      await harness.click(linkTeamBtn);
      await harness.wait(() => linkCalls.some(c => c.body.relationType === "SUPPORTED_BY"), "team link posted");

      const unlinkBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.getAttribute("aria-label") === "Koppla loss Nordic ESG SaaS"
      );
      assert.ok(unlinkBtn);
      await harness.click(unlinkBtn);
      await harness.wait(() => unlinkCalls.length === 1, "unlinked product edge");

      // 4. Select L3 SEPA capability, inspect override badge + calculationReasons, reset to calculated, then override again
      const sepaCard = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("SEPA Realtidsclearing")
      );
      assert.ok(sepaCard);
      await harness.click(sepaCard);
      await harness.wait(
        () => harness.container.textContent?.includes("⚡ Manuellt överstyrd"),
        "override badge visible on Clearing Fallback Engine"
      );
      assert.equal(
        harness.container.textContent?.includes("Realiserar differentierande förmåga"),
        true
      );

      const resetBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Återställ till beräknat")
      );
      assert.ok(resetBtn);
      await harness.click(resetBtn);
      await harness.wait(
        () => lifecycleCalls.some(c => c.body.resetToCalculated === true),
        "resetToCalculated sent"
      );
      await harness.wait(
        () => !harness.container.textContent?.includes("⚡ Manuellt överstyrd"),
        "override badge cleared after reset"
      );

      const timeSelect = harness.container.querySelector('select[aria-label="Manuell TIME för app-pay-2"]');
      assert.ok(timeSelect);
      await harness.changeValue(timeSelect, "Migrate");
      const reasonInput = harness.container.querySelector('input[aria-label="Motivering för app-pay-2"]');
      assert.ok(reasonInput);
      await harness.changeValue(reasonInput, "Styrelsebeslut migration Q2");
      const saveOverrideBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.getAttribute("aria-label") === "Spara överstyrning för app-pay-2"
      );
      assert.ok(saveOverrideBtn);
      await harness.click(saveOverrideBtn);
      await harness.wait(
        () => lifecycleCalls.some(c => c.body.portfolioAction === "Migrate"),
        "manual override saved"
      );
      await harness.wait(
        () => harness.container.textContent?.includes("⚡ Manuellt överstyrd"),
        "override badge re-rendered"
      );
    } finally {
      await harness.cleanup();
    }
  });
});
