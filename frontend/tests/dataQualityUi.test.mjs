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

async function createDataQualityHarness({ fetchHandler }) {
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

  win.localStorage.setItem("labb_token", "session-dq-ui-test");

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

  return { win, container, wait, render, click, cleanup };
}

describe("Kända Brister & Datakvalitet — Omdesignad Arbetsyta & 1-klickshopp (#322)", () => {
  it("visar 4 KPI-kort, prioritetslistan, tillitsmatris, okänt/intetsägande, undantag och 1-klickshopp till Objekt-Explorer", async () => {
    const explorerQueries = [];
    const nodeSaveRequests = [];

    const mockReport = {
      generatedAt: "2026-12-27T21:00:00Z",
      thresholdPct: 50,
      totalObjectsCount: 24,
      contractViolationsCount: 1,
      decisionGapsCount: 1,
      trustGapsCount: 1,
      meaninglessFieldsCount: 1,
      knownExceptionsCount: 1,
      highLeverageFieldsCount: 1,
      placeholderAnomalies: [
        {
          objectId: "app-tbd",
          objectName: "Legacy Kalkyl",
          objectType: "Applikation",
          fieldName: "ownerTeamId",
          rawValue: "TBD",
          reason: "Platshållarvärde 'TBD' ger skenägarskap."
        }
      ],
      componentHygiene: {
        totalTechnicalApps: 9,
        exemptSaasOrReviewedCount: 2,
        missingBreakdownIds: ["app-work-1"],
        missingBreakdownNames: ["NordicPortal"]
      },
      trustProfile: [
        {
          objectType: "Applikation",
          displayName: "Applikation",
          total: 9,
          missingSourceOfTruth: 2,
          missingSourceRef: 3,
          missingLastVerifiedAt: 1,
          staleVerificationCount: 4,
          lowConfidenceCount: 2,
          missingConfidenceCount: 1,
          inferredCount: 3,
          placeholderOwnerCount: 1,
          noOwnerCount: 1,
          withoutOwner: 1,
          placeholderOwner: 1,
          unconfirmed: 2,
          staleConfirmation: 4
        }
      ],
      knownExceptions: [
        {
          id: "exc-app-commercial-product",
          objectType: "Applikation",
          fieldName: "commercialProductId",
          label: "Kommersiell produkt",
          reason: "Egenutvecklade lösningar saknar kommersiell produktlicens.",
          scopeDescription: "Egenutvecklade applikationer",
          acceptedBy: "Arkitekturstyrning (ADR 0025)",
          acceptedAt: "2026-12-27",
          affectedCount: 5,
          totalEligible: 9
        }
      ],
      priorityActions: [
        {
          rank: 1,
          objectType: "Applikation",
          fieldName: "workState",
          label: "Förändringsstatus",
          isMust: true,
          totalEligible: 9,
          filledValid: 7,
          unknownCount: 0,
          missingCount: 2,
          placeholderCount: 0,
          distinctValuesCount: 3,
          coveragePct: 77.8,
          objectsNeededFor50Pct: 0,
          category: "Kontraktsbrott",
          missingObjectIds: ["app-work-1", "app-work-2"],
          missingObjectNames: ["NordicPortal", "Fakturamotor"],
          totalDependentQuestionsCount: 0,
          unlockedQuestionsCount: 0,
          unlockedQuestions: [],
          priorityClass: "Kontraktsbrott",
          priorityClassLabel: "Kontraktsbrott (MUST)",
          explorerCondition: "empty",
          explorerUrlQuery: "?type=Applikation&field=workState&condition=empty"
        },
        {
          rank: 2,
          objectType: "Applikation",
          fieldName: "decommissionTargetYear",
          label: "Målår för avveckling",
          isMust: false,
          totalEligible: 9,
          filledValid: 0,
          unknownCount: 0,
          missingCount: 9,
          placeholderCount: 0,
          distinctValuesCount: 0,
          coveragePct: 0,
          objectsNeededFor50Pct: 5,
          category: "Beslutsunderlag",
          missingObjectIds: ["app-work-1"],
          missingObjectNames: ["NordicPortal"],
          totalDependentQuestionsCount: 2,
          unlockedQuestionsCount: 2,
          unlockedQuestions: [
            { id: "A1-15", text: "Vilka applikationer har en fastställd avvecklingshorisont?", status: "Blockerad" },
            { id: "A5-08", text: "När ska utfasningsapplikationer vara avvecklade?", status: "Blockerad" }
          ],
          priorityClass: "UtsvultenVy",
          priorityClassLabel: "Utsvulten vy (0 % täckning)",
          explorerCondition: "empty",
          explorerUrlQuery: "?type=Applikation&field=decommissionTargetYear&condition=empty"
        }
      ],
      leverageActionList: [],
      allFieldMeasurements: [
        {
          objectType: "Applikation",
          fieldName: "workState",
          label: "Förändringsstatus",
          isMust: true,
          totalEligible: 9,
          filledValid: 7,
          unknownCount: 0,
          missingCount: 2,
          placeholderCount: 0,
          distinctValuesCount: 3,
          coveragePct: 77.8,
          objectsNeededFor50Pct: 0,
          category: "Kontraktsbrott",
          missingObjectIds: ["app-work-1", "app-work-2"],
          missingObjectNames: ["NordicPortal", "Fakturamotor"],
          totalDependentQuestionsCount: 0,
          unlockedQuestionsCount: 0,
          unlockedQuestions: []
        },
        {
          objectType: "Applikation",
          fieldName: "sloClass",
          label: "SLO-klass",
          isMust: false,
          totalEligible: 9,
          filledValid: 6,
          unknownCount: 3,
          missingCount: 0,
          placeholderCount: 0,
          distinctValuesCount: 2,
          coveragePct: 66.7,
          objectsNeededFor50Pct: 0,
          category: "Ok",
          missingObjectIds: [],
          missingObjectNames: [],
          totalDependentQuestionsCount: 0,
          unlockedQuestionsCount: 0,
          unlockedQuestions: []
        },
        {
          objectType: "Applikation",
          fieldName: "techRadarStatus",
          label: "Teknikradar",
          isMust: false,
          totalEligible: 9,
          filledValid: 9,
          unknownCount: 0,
          missingCount: 0,
          placeholderCount: 0,
          distinctValuesCount: 1,
          dominantValue: "Adopt",
          coveragePct: 100,
          objectsNeededFor50Pct: 0,
          category: "Intetsägande",
          missingObjectIds: [],
          missingObjectNames: [],
          totalDependentQuestionsCount: 0,
          unlockedQuestionsCount: 0,
          unlockedQuestions: []
        }
      ],
      templatesCount: 11
    };

    const ui = await createDataQualityHarness({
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
          return jsonResponse([
            { id: "app-work-1", type: "Applikation", name: "NordicPortal", description: "Portal" }
          ]);
        }
        if (method === "GET" && parsed.pathname === "/api/graph/edges") {
          return jsonResponse([]);
        }
        if (method === "GET" && parsed.pathname === "/api/questions") {
          return jsonResponse({
            generatedAt: "2026-12-27T21:00:00Z",
            thresholdPct: 50,
            totalCount: 1,
            besvarasCount: 0,
            delvisCount: 0,
            blockeradCount: 1,
            inteByggdCount: 0,
            utanforModellenCount: 0,
            personas: [{ id: "A1", name: "Chefsarkitekt" }],
            themes: [
              {
                id: "T1",
                name: "Livscykel och portfölj",
                guidingQuestion: "Vad ska vi göra med det här?",
                questions: [
                  {
                    id: "A1-15",
                    themeId: "T1",
                    themeName: "Livscykel och portfölj",
                    text: "Vilka applikationer har en fastställd avvecklingshorisont?",
                    personas: ["A1"],
                    personaNames: ["Chefsarkitekt"],
                    status: "Blockerad",
                    targetTab: "replacement",
                    subTab: null,
                    description: "Ersättningskandidater",
                    note: "Saknas på 9 appar",
                    coveragePct: 0,
                    dependency: { objectType: "Applikation", fieldName: "decommissionTargetYear" },
                    apiEndpoint: "/api/portfolio/replacements"
                  }
                ]
              }
            ]
          });
        }
        if (method === "GET" && parsed.pathname === "/api/questions/A1-15") {
          return jsonResponse({
            question: {
              id: "A1-15",
              themeId: "T1",
              themeName: "Livscykel och portfölj",
              text: "Vilka applikationer har en fastställd avvecklingshorisont?",
              personas: ["A1"],
              personaNames: ["Chefsarkitekt"],
              status: "Blockerad",
              targetTab: "replacement",
              subTab: null,
              description: "Ersättningskandidater",
              note: "Saknas på 9 appar",
              coveragePct: 0,
              dependency: { objectType: "Applikation", fieldName: "decommissionTargetYear" },
              apiEndpoint: "/api/portfolio/replacements"
            },
            guidingQuestion: "Vad ska vi göra med det här?",
            berakning: {
              objectType: "Applikation",
              fieldName: "decommissionTargetYear",
              coveragePct: 0,
              missingObjectIds: ["app-work-1"]
            },
            lasesUppTillsammansMed: []
          });
        }
        if (method === "GET" && parsed.pathname === "/api/data-quality") {
          return jsonResponse(mockReport);
        }
        if (method === "GET" && parsed.pathname === "/api/data-quality/templates") {
          return jsonResponse({
            templates: [
              {
                objectType: "Applikation",
                displayName: "Applikation",
                zone: "Zon 2",
                cardinalityNotes: ["0..1 domainId"],
                fields: [{ fieldName: "name", label: "Namn", isMust: true, description: "Namn" }],
                examplePayload: { id: "app-x", type: "Applikation", name: "Exempel" }
              }
            ]
          });
        }
        if (method === "GET" && parsed.pathname === "/api/explorer/objects") {
          explorerQueries.push({
            type: parsed.searchParams.get("type"),
            field: parsed.searchParams.get("field"),
            condition: parsed.searchParams.get("condition"),
            value: parsed.searchParams.get("value")
          });
          return jsonResponse({
            generatedAt: "2026-12-27T21:00:00Z",
            totalCount: 1,
            page: 1,
            pageSize: 25,
            totalPages: 1,
            typeCounts: { Applikation: 1 },
            items: [
              {
                id: "app-work-1",
                type: "Applikation",
                typeLabel: "Applikation",
                name: "NordicPortal",
                description: "Portal",
                relationCount: 3,
                filteredFieldValue: "Saknas"
              }
            ]
          });
        }
        if (method === "POST" && parsed.pathname === "/api/graph/nodes") {
          nodeSaveRequests.push(JSON.parse(String(init.body || "{}")));
          return jsonResponse({ success: true });
        }
        return jsonResponse({});
      }
    });

    try {
      await ui.render();

      // 1. Öppna DataQualityView via sidomenyn -> ska landa på Kända Brister & Datakvalitet som standard
      const dqNavBtn = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("button")).find(b =>
            (b.textContent || "").includes("Kända Brister") ||
            (b.textContent || "").includes("Frågeregister")
          ),
        "Sidomenyknapp för Kända Brister & Datakvalitet"
      );
      await ui.click(dqNavBtn);

      await ui.wait(
        () => ui.container.textContent.includes("Mest värda luckor att åtgärda"),
        "Åtgärdslistan Mest värda luckor att åtgärda visas som standardfliken"
      );

      // Verifiera 4 KPI-kort
      for (const kpiText of [
        "Totalt antal objekt",
        "Kontraktsbrott (MUST)",
        "Beslutsunderlag",
        "Tillit / Intetsägande"
      ]) {
        assert.ok(ui.container.textContent.includes(kpiText), `KPI-kort måste visa ${kpiText}`);
      }

      // Ingen gammal falsk autofyllare får finnas
      assert.equal(
        ui.container.textContent.includes("Berika ") && ui.container.textContent.includes("lås upp"),
        false,
        "Den gamla falska autofyllningsknappen får inte längre finnas"
      );

      // Verifiera tillitsmatris, okänt, intetsägande & kända undantag
      assert.ok(ui.container.textContent.includes("Saknar SourceOfTruth"));
      assert.ok(ui.container.textContent.includes("Föråldrad (>180d)"));
      assert.ok(ui.container.textContent.includes("Låg Confidence"));
      assert.ok(ui.container.textContent.includes("Okänt"));
      assert.ok(ui.container.textContent.includes("Intetsägande"));
      assert.ok(ui.container.textContent.includes("Kända & accepterade undantag"));
      assert.ok(ui.container.textContent.includes("Egenutvecklade lösningar saknar kommersiell produktlicens."));

      // Klicka på frågebricka A1-15 -> hoppar till frågedetaljen i Frågeregistret
      const qBadgeBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").trim() === "A1-15"
      );
      assert.ok(qBadgeBtn, "Klickbar frågebricka A1-15 måste finnas på åtgärdsraden");
      await ui.click(qBadgeBtn);

      await ui.wait(
        () => ui.container.textContent.includes("Vilka applikationer har en fastställd avvecklingshorisont?"),
        "Klick på frågebricka öppnar frågedetalj"
      );

      // Växla tillbaka till Kända Brister & Datakvalitet
      const gapsTabBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Kända Brister & Datakvalitet")
      );
      assert.ok(gapsTabBtn);
      await ui.click(gapsTabBtn);

      const jumpBtn = await ui.wait(
        () =>
          Array.from(ui.container.querySelectorAll("button")).find(b =>
            (b.textContent || "").includes("Visa 2 saknade i Explorer")
          ),
        "1-klicksknapp Visa 2 saknade i Explorer"
      );
      await ui.click(jumpBtn);

      // 3. Verifiera att Objekt-Explorer öppnas med förifyllt filter & URL
      await ui.wait(
        () =>
          explorerQueries.some(
            q => q.type === "Applikation" && q.field === "workState" && q.condition === "empty"
          ),
        "Objekt-Explorer anropad med förifyllt filter från Datakvalitet"
      );

      const typeSel = ui.container.querySelector('select[aria-label="Objekttyp"]');
      const fieldSel = ui.container.querySelector('select[aria-label="Filtrera på fält"]');
      const condSel = ui.container.querySelector('select[aria-label="Filtervillkor"]');
      assert.equal(typeSel?.value, "Applikation");
      assert.equal(fieldSel?.value, "workState");
      assert.equal(condSel?.value, "empty");
      assert.ok(ui.win.location.search.includes("type=Applikation"));
      assert.ok(ui.win.location.search.includes("field=workState"));
      assert.ok(ui.win.location.search.includes("condition=empty"));
      assert.equal(nodeSaveRequests.length, 0, "Inga automatiska POST-sparningar ska ske vid klick");
    } finally {
      await ui.cleanup();
    }
  });
});
