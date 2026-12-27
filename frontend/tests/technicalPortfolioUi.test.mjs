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

async function createPortfolioHarness({ fetchHandler }) {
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

  win.localStorage.setItem("labb_token", "session-portfolio-test");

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

  const setInputValue = async (input, value) => {
    await act(async () => {
      const prev = input.value;
      const protoSetter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")?.set;
      if (protoSetter) protoSetter.call(input, value);
      else input.value = value;
      if (input._valueTracker) input._valueTracker.setValue(prev);
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      input.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(15);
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

  return { win, container, wait, render, click, setInputValue, cleanup };
}

describe("Samlad Teknisk Objektportfölj (Applikation, Service & Komponent) (#319)", () => {
  it("stöder klickbara KPI-kort, max 5 förmågor + '+N fler', inline relationsgranskning och 5-sektions detaljvy", async () => {
    const portfolioQueries = [];
    const reviewRequests = [];
    let simulateRelationChangeAfterReview = false;
    let app2ReviewStatus = {
      status: "NotReviewed",
      statusLabel: "Ej granskad",
      currentFingerprint: "fp-app2-v1",
      savedFingerprint: null
    };

    const baseItems = [
      {
        id: "app-1",
        type: "Applikation",
        typeLabel: "Applikation",
        name: "Kundportal",
        description: "Extern kundportal",
        externalKey: "CMDB-APP-101",
        ownerTeamId: "team-1",
        ownerTeamName: "Team Kärna",
        domainId: "dom-1",
        domainName: "Kundmöte",
        commercialProductId: "prod-1",
        commercialProductName: "Portal Suite",
        applicationRole: "Business",
        deliveryModel: "CustomBuilt",
        deployModel: "ContainerApp",
        technicalControl: "Full",
        architectureState: "AsIs",
        portfolioAction: "Invest",
        operationalState: "Active",
        lifecycleState: "Live",
        workState: "NoChange",
        directCapabilities: [
          { id: "cap-1", name: "Förmåga 01", level: 2, direct: true },
          { id: "cap-2", name: "Förmåga 02", level: 2, direct: true },
          { id: "cap-3", name: "Förmåga 03", level: 2, direct: true },
          { id: "cap-4", name: "Förmåga 04", level: 2, direct: true },
          { id: "cap-5", name: "Förmåga 05", level: 2, direct: true }
        ],
        inheritedCapabilities: [
          { id: "cap-6", name: "Förmåga 06", level: 1, direct: false, viaCapabilityName: "Förmåga 01" },
          { id: "cap-7", name: "Förmåga 07", level: 1, direct: false, viaCapabilityName: "Förmåga 02" }
        ],
        allCapabilitiesCount: 7,
        composedOfComponents: [{ id: "comp-1", name: "UI-bibliotek", version: "2.1" }],
        dependsOnComponents: [{ id: "comp-2", name: "OpenStack Basplattform", version: "2025.1" }],
        exposedServices: [{ id: "svc-1", name: "Kund-API" }],
        consumedServices: [{ id: "svc-ext", name: "BankID-tjänst" }],
        derivedSecurity: "Confidential",
        relationReview: {
          status: "Current",
          statusLabel: "Aktuell",
          currentFingerprint: "fp-app1",
          savedFingerprint: "fp-app1",
          reviewedBy: "Arkitekt"
        }
      },
      {
        id: "app-2",
        type: "Applikation",
        typeLabel: "Applikation",
        name: "Extern HR SaaS",
        description: "Molnbaserat HR-stöd",
        externalKey: "CMDB-APP-102",
        ownerTeamId: "team-1",
        ownerTeamName: "Team Kärna",
        domainId: "dom-1",
        domainName: "Kundmöte",
        applicationRole: "Workplace",
        deliveryModel: "SaaS",
        deployModel: "SaaS",
        technicalControl: "None",
        architectureState: "AsIs",
        portfolioAction: "Tolerate",
        operationalState: "Active",
        lifecycleState: "Live",
        directCapabilities: [],
        inheritedCapabilities: [],
        allCapabilitiesCount: 0,
        composedOfComponents: [],
        dependsOnComponents: [],
        exposedServices: [],
        consumedServices: [],
        derivedSecurity: null,
        relationReview: app2ReviewStatus
      },
      {
        id: "svc-1",
        type: "Service",
        typeLabel: "Service (Tjänstekontrakt)",
        name: "Kund-API",
        description: "REST-gränssnitt för kunddata",
        ownerTeamId: "team-1",
        ownerTeamName: "Team Kärna",
        architectureState: "AsIs",
        operationalState: "Active",
        lifecycleState: "Live",
        directCapabilities: [{ id: "cap-1", name: "Förmåga 01", level: 2, direct: true }],
        inheritedCapabilities: [],
        allCapabilitiesCount: 1,
        composedOfComponents: [],
        dependsOnComponents: [],
        exposedServices: [],
        consumedServices: [],
        derivedSecurity: "Confidential",
        relationReview: {
          status: "Current",
          statusLabel: "Aktuell",
          currentFingerprint: "fp-svc1",
          savedFingerprint: "fp-svc1"
        }
      },
      {
        id: "comp-2",
        type: "Komponent",
        typeLabel: "Komponent (Byggsten)",
        name: "OpenStack Basplattform",
        description: "Molnneutral infrastrukturplattform",
        ownerTeamId: "team-1",
        ownerTeamName: "Team Kärna",
        architectureState: "AsIs",
        operationalState: "Active",
        lifecycleState: "Live",
        directCapabilities: [],
        inheritedCapabilities: [],
        allCapabilitiesCount: 0,
        composedOfComponents: [],
        dependsOnComponents: [],
        exposedServices: [],
        consumedServices: [],
        derivedSecurity: null,
        relationReview: {
          status: "Current",
          statusLabel: "Aktuell",
          currentFingerprint: "fp-comp2",
          savedFingerprint: "fp-comp2"
        }
      }
    ];

    const sampleNodes = [
      { id: "app-1", type: "Applikation", name: "Kundportal", description: "Extern kundportal" },
      { id: "app-2", type: "Applikation", name: "Extern HR SaaS", description: "Molnbaserat HR-stöd" },
      { id: "svc-1", type: "Service", name: "Kund-API", description: "REST-gränssnitt" },
      { id: "comp-2", type: "Komponent", name: "OpenStack Basplattform", description: "Infrastruktur" },
      { id: "dom-1", type: "Produktomrade", name: "Kundmöte", description: "Domän" },
      { id: "team-1", type: "Team", name: "Team Kärna", description: "Team" }
    ];

    const ui = await createPortfolioHarness({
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
          return jsonResponse(sampleNodes);
        }
        if (method === "GET" && parsed.pathname === "/api/graph/edges") {
          return jsonResponse([]);
        }
        if (method === "GET" && parsed.pathname === "/api/explorer/objects") {
          return jsonResponse({
            generatedAt: "2026-12-27T16:00:00Z",
            totalCount: 0,
            page: 1,
            pageSize: 25,
            totalPages: 1,
            typeCounts: {},
            items: []
          });
        }
        if (method === "GET" && parsed.pathname === "/api/portfolio/technical-objects") {
          if (simulateRelationChangeAfterReview) {
            app2ReviewStatus = {
              ...app2ReviewStatus,
              status: "Changed",
              statusLabel: "Ändrad sedan granskning",
              currentFingerprint: "fp-app2-v2"
            };
          }
          const qReviewStatus = parsed.searchParams.get("reviewStatus") || "ALL";
          portfolioQueries.push({
            type: parsed.searchParams.get("type"),
            reviewStatus: qReviewStatus,
            capabilitySupport: parsed.searchParams.get("capabilitySupport")
          });
          const liveItems = baseItems.map(it =>
            it.id === "app-2" ? { ...it, relationReview: app2ReviewStatus } : it
          );
          const filtered =
            qReviewStatus === "NEEDS_ATTENTION"
              ? liveItems.filter(it => it.relationReview.status !== "Current")
              : liveItems;
          return jsonResponse({
            generatedAt: "2026-12-27T16:00:00Z",
            summary: {
              totalCount: liveItems.length,
              byType: { Applikation: 2, Service: 1, Komponent: 1 },
              withCapabilitiesCount: 2,
              withoutCapabilitiesCount: 2,
              relationsNeedsAttentionCount: liveItems.filter(i => i.relationReview.status !== "Current").length,
              relationsCurrentCount: liveItems.filter(i => i.relationReview.status === "Current").length
            },
            items: filtered
          });
        }
        if (method === "POST" && parsed.pathname === "/api/portfolio/technical-objects/app-2/review-relations") {
          const body = JSON.parse(String(init.body || "{}"));
          reviewRequests.push(body);
          app2ReviewStatus = {
            status: "Current",
            statusLabel: "Aktuell",
            currentFingerprint: "fp-app2-v1",
            savedFingerprint: "fp-app2-v1",
            reviewedBy: "Arkitekt",
            reviewedAt: "2026-12-27T16:05:00Z",
            note: body.note
          };
          return jsonResponse({
            success: true,
            relationReview: app2ReviewStatus
          });
        }
        if (method === "GET" && parsed.pathname === "/api/explorer/objects/Applikation/app-1") {
          return jsonResponse({
            id: "app-1",
            type: "Applikation",
            typeLabel: "Applikation",
            name: "Kundportal",
            description: "Extern kundportal",
            sections: [
              { section: "Grunddata", attributes: [] },
              { section: "Ägarskap och kontext", attributes: [] },
              { section: "Livscykel och drift", attributes: [] },
              { section: "Bedömning och klassificering", attributes: [] },
              { section: "Proveniens & källa", attributes: [] }
            ],
            derivedSecurity: {
              derivedSecurity: "Confidential",
              derivedConfidentiality: "K3",
              handlesGdpr: true,
              hasArticle9: false,
              linkedInformationIds: ["info-1"],
              linkedInformationNames: ["Kundregister"]
            },
            relationGroups: [],
            relationReview: null
          });
        }
        return jsonResponse({});
      }
    });

    try {
      await ui.render();

      // 1. Öppna Objekt-Explorer och växla till Teknisk Objektportfölj
      const explorerBtn = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("button")).find(b =>
            (b.textContent || "").includes("Objekt-Explorer")
          ),
        "Objekt-Explorer i sidomenyn"
      );
      await ui.click(explorerBtn);

      const portfolioTabBtn = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("button")).find(b =>
            (b.textContent || "").includes("Teknisk Objektportfölj")
          ),
        "Fliken Teknisk Objektportfölj"
      );
      await ui.click(portfolioTabBtn);

      await ui.wait(
        () =>
          ui.container.textContent.includes("Kundportal") &&
          ui.container.textContent.includes("Kund-API") &&
          ui.container.textContent.includes("OpenStack Basplattform"),
        "Samtliga tre Treklövertyper renderade i Teknisk Objektportfölj"
      );

      // 2. Klickbara KPI-kort
      const reviewKpiBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Kräver granskning")
      );
      assert.ok(reviewKpiBtn, "KPI-kortet Kräver granskning måste finnas");
      await ui.click(reviewKpiBtn);

      await ui.wait(
        () => portfolioQueries.some(q => q.reviewStatus === "NEEDS_ATTENTION"),
        "KPI-klick filtrerar med reviewStatus=NEEDS_ATTENTION"
      );

      const allKpiBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Alla objekt")
      );
      assert.ok(allKpiBtn, "KPI-kortet Alla objekt måste finnas");
      await ui.click(allKpiBtn);

      await ui.wait(() => ui.container.textContent.includes("Kundportal"), "Alla objekt visade igen");

      // 3. Förmågetrunkering (max 5 + "+2 fler"), Består av vs Använder och TIME
      assert.ok(ui.container.textContent.includes("Förmåga 05"), "De 5 första förmågorna ska synas");
      assert.equal(ui.container.textContent.includes("Förmåga 06"), false, "Förmåga 6+ ska vara trunkerad initialt");
      const moreCapsBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("+2 fler")
      );
      assert.ok(moreCapsBtn, "Knappen +2 fler måste visas vid > 5 förmågor");
      await ui.click(moreCapsBtn);
      await ui.wait(() => ui.container.textContent.includes("Förmåga 07"), "Alla 7 förmågor expanderade");

      assert.ok(ui.container.textContent.includes("Består av"), "COMPOSED_OF ska visas som Består av");
      assert.ok(ui.container.textContent.includes("Använder"), "DEPENDS_ON ska visas som Använder");
      assert.ok(ui.container.textContent.includes("Invest"), "Applikationens TIME-åtgärd ska visas");

      // 4. Inline relationsgranskning -> Granskad -> Ändrad
      const reviewBtns = Array.from(ui.container.querySelectorAll("button")).filter(b =>
        (b.textContent || "").includes("Markera relationer granskade")
      );
      assert.ok(reviewBtns.length >= 2, "Knapp för inline relationsgranskning ska finnas per objekt");

      const app2Row = Array.from(ui.container.querySelectorAll("tr")).find(tr =>
        (tr.textContent || "").includes("Extern HR SaaS")
      );
      assert.ok(app2Row, "Raden för Extern HR SaaS måste finnas");
      const app2ReviewBtn = Array.from(app2Row.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Markera relationer granskade")
      );
      assert.ok(app2ReviewBtn);
      await ui.click(app2ReviewBtn);

      const noteInput = await ui.wait(
        () => ui.container.querySelector('input[aria-label="Granskningskommentar för Extern HR SaaS"]'),
        "Kommentarsfält för inline relationsgranskning"
      );
      await ui.setInputValue(noteInput, "Avsiktligt tom komponentlista — SaaS med TechnicalControl=None");

      const confirmBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Bekräfta granskning")
      );
      assert.ok(confirmBtn);
      await ui.click(confirmBtn);

      await ui.wait(
        () => reviewRequests.length === 1 && app2Row.textContent.includes("Granskad"),
        "Status uppdateras till Granskad efter POST review-relations"
      );
      assert.equal(
        reviewRequests[0].note,
        "Avsiktligt tom komponentlista — SaaS med TechnicalControl=None"
      );
      assert.ok(app2Row.textContent.includes("Avsiktligt tom komponentlista"));

      // Simulera ändrad relation och uppdatera -> ska visa "Ändrad"
      simulateRelationChangeAfterReview = true;
      const refreshBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").trim() === "Uppdatera"
      );
      assert.ok(refreshBtn, "Uppdatera-knapp måste finnas");
      await ui.click(refreshBtn);

      await ui.wait(() => app2Row.textContent.includes("Ändrad"), "Status växlar till Ändrad efter grafändring");

      // 5. Öppna ObjectDetailDrawer genom klick på Kundportal
      const openDetailBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").trim() === "Kundportal"
      );
      assert.ok(openDetailBtn);
      await ui.click(openDetailBtn);

      const drawer = await ui.wait(
        () => ui.container.querySelector('[aria-label="Objektdetaljer"]'),
        "ObjectDetailDrawer öppnad från Teknisk Objektportfölj"
      );
      for (const sec of [
        "Grunddata",
        "Ägarskap och kontext",
        "Livscykel och drift",
        "Bedömning och klassificering",
        "Proveniens & källa"
      ]) {
        assert.ok(drawer.textContent.includes(sec), `Drawern måste innehålla sektionen ${sec}`);
      }
    } finally {
      await ui.cleanup();
    }
  });
});
