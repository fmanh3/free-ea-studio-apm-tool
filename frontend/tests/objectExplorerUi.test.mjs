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

async function createExplorerHarness({
  url = "http://localhost:8080/?type=Applikation&field=technicalControl&condition=empty",
  fetchHandler
}) {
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

  win.localStorage.setItem("labb_token", "session-explorer-test");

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

  const setSelectValue = async (selectEl, value) => {
    await act(async () => {
      const prev = selectEl.value;
      const protoSetter = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, "value")?.set;
      if (protoSetter) protoSetter.call(selectEl, value);
      else selectEl.value = value;
      if (selectEl._valueTracker) selectEl._valueTracker.setValue(prev);
      selectEl.dispatchEvent(new win.Event("change", { bubbles: true }));
      await flushUi(20);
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

  return {
    win,
    container,
    wait,
    render,
    click,
    setInputValue,
    setSelectValue,
    submitForm,
    cleanup
  };
}

describe("Objekt-Explorer UI, luckfyllande massberikning & 5-sektions detaljlåda (#318)", () => {
  it("stöder URL-djuplänkning, fältspecifik icke-destruktiv massberikning och 5-sektions detaljvy", async () => {
    const explorerQueries = [];
    const bulkRequests = [];
    const nodeSaveRequests = [];

    const sampleNodes = [
      {
        id: "app-1",
        type: "Applikation",
        name: "Kundportal",
        description: "Webbsida för kundärenden",
        externalKey: "CMDB-APP-001",
        ownerTeamId: "team-1",
        architectureState: "AsIs",
        portfolioAction: "Invest",
        operationalState: "Active",
        lifecycleState: "Live",
        workState: "NoChange",
        deliveryModel: "CustomBuilt",
        deployModel: "ContainerApp",
        sourceOfTruth: "APM",
        evidenceLevel: "Declared",
        confidence: 80
      },
      {
        id: "app-2",
        type: "Applikation",
        name: "Extern HR SaaS",
        description: "Extern personalplattform",
        externalKey: "CMDB-APP-002",
        ownerTeamId: "team-1",
        deliveryModel: "SaaS",
        deployModel: "SaaS",
        sourceOfTruth: "Import",
        evidenceLevel: "Declared",
        confidence: 65
      },
      {
        id: "team-1",
        type: "Team",
        name: "Team Kärna",
        description: "Förvaltningsteam"
      },
      {
        id: "info-1",
        type: "Information",
        name: "Kundregister",
        description: "Personuppgifter och kundavtal",
        gdpr: true,
        confidentiality: "K3"
      }
    ];

    const explorerListItems = [
      {
        id: "app-1",
        type: "Applikation",
        typeLabel: "Applikation",
        name: "Kundportal",
        description: "Webbsida för kundärenden",
        externalKey: "CMDB-APP-001",
        ownerTeamId: "team-1",
        ownerTeamName: "Team Kärna",
        architectureState: "AsIs",
        portfolioAction: "Invest",
        deliveryModel: "CustomBuilt",
        sourceOfTruth: "APM",
        evidenceLevel: "Declared",
        confidence: 80,
        derivedSecurity: {
          derivedSecurity: "Confidential",
          derivedConfidentiality: "K3",
          handlesGdpr: true,
          hasArticle9: false,
          linkedInformationNames: ["Kundregister"]
        },
        relationCount: 10,
        filteredFieldValue: "Saknas"
      },
      {
        id: "app-2",
        type: "Applikation",
        typeLabel: "Applikation",
        name: "Extern HR SaaS",
        description: "Extern personalplattform",
        externalKey: "CMDB-APP-002",
        ownerTeamId: "team-1",
        ownerTeamName: "Team Kärna",
        deliveryModel: "SaaS",
        sourceOfTruth: "Import",
        evidenceLevel: "Declared",
        confidence: 65,
        derivedSecurity: null,
        relationCount: 2,
        filteredFieldValue: "Saknas"
      }
    ];

    const tenTargets = Array.from({ length: 10 }, (_, idx) => ({
      edgeId: `edge-rel-${idx + 1}`,
      targetId: `svc-${idx + 1}`,
      targetName: `Måltjänst ${String(idx + 1).padStart(2, "0")}`,
      targetType: "Service",
      contract: "REST_API"
    }));

    let detailClassificationComment = "";

    const ui = await createExplorerHarness({
      url: "http://localhost:8080/?type=Applikation&field=technicalControl&condition=empty",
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
          explorerQueries.push({
            type: parsed.searchParams.get("type"),
            q: parsed.searchParams.get("q"),
            field: parsed.searchParams.get("field"),
            condition: parsed.searchParams.get("condition"),
            value: parsed.searchParams.get("value")
          });
          return jsonResponse({
            generatedAt: "2026-12-27T16:00:00Z",
            totalCount: 2,
            page: 1,
            pageSize: 25,
            totalPages: 1,
            typeCounts: { Applikation: 2, Team: 1, Information: 1 },
            items: explorerListItems
          });
        }
        if (method === "POST" && parsed.pathname === "/api/explorer/bulk-set-field") {
          const body = JSON.parse(String(init.body || "{}"));
          bulkRequests.push(body);
          return jsonResponse({
            fieldName: body.fieldName,
            updatedCount: 1,
            skippedNotEmptyCount: 1,
            updatedObjectIds: ["app-2"],
            skippedObjectIds: ["app-1"]
          });
        }
        if (method === "GET" && parsed.pathname === "/api/explorer/objects/Applikation/app-1") {
          return jsonResponse({
            id: "app-1",
            type: "Applikation",
            typeLabel: "Applikation",
            name: "Kundportal",
            description: "Webbsida för kundärenden",
            sections: [
              {
                section: "Grunddata",
                attributes: [
                  {
                    fieldName: "name",
                    label: "Namn",
                    section: "Grunddata",
                    valueType: "string",
                    rawValue: "Kundportal",
                    displayValue: "Kundportal",
                    isEmpty: false,
                    helpText: "Visningsnamn"
                  }
                ]
              },
              {
                section: "Ägarskap och kontext",
                attributes: [
                  {
                    fieldName: "ownerTeamId",
                    label: "Förvaltande team",
                    section: "Ägarskap och kontext",
                    valueType: "reference",
                    rawValue: "team-1",
                    displayValue: "Team Kärna",
                    isEmpty: false,
                    helpText: "Ansvarigt team",
                    resolvedReferenceId: "team-1",
                    resolvedReferenceType: "Team"
                  }
                ]
              },
              {
                section: "Livscykel och drift",
                attributes: [
                  {
                    fieldName: "decisionRef",
                    label: "Beslutsreferens",
                    section: "Livscykel och drift",
                    valueType: "string",
                    rawValue: "",
                    displayValue: "Saknas",
                    isEmpty: true,
                    helpText: "Referens till beslut"
                  }
                ]
              },
              {
                section: "Bedömning och klassificering",
                attributes: [
                  {
                    fieldName: "classificationComment",
                    label: "Klassningskommentar",
                    section: "Bedömning och klassificering",
                    valueType: "string",
                    rawValue: detailClassificationComment || null,
                    displayValue: detailClassificationComment || "Saknas",
                    isEmpty: !detailClassificationComment,
                    helpText: "Fri motivering"
                  }
                ]
              },
              {
                section: "Proveniens & källa",
                attributes: [
                  {
                    fieldName: "sourceOfTruth",
                    label: "Auktoritativ källa",
                    section: "Proveniens & källa",
                    valueType: "enum",
                    rawValue: "APM",
                    displayValue: "APM Lens",
                    isEmpty: false,
                    helpText: "Källsystem"
                  }
                ]
              }
            ],
            derivedSecurity: {
              derivedSecurity: "Confidential",
              derivedConfidentiality: "K3",
              handlesGdpr: true,
              hasArticle9: false,
              linkedInformationIds: ["info-1"],
              linkedInformationNames: ["Kundregister"]
            },
            relationGroups: [
              {
                edgeType: "EXPOSES_SERVICE",
                edgeLabel: "Exponerar tjänst",
                direction: "outgoing",
                count: 10,
                targets: tenTargets
              }
            ],
            relationReview: null
          });
        }
        if (method === "POST" && parsed.pathname === "/api/graph/nodes") {
          const body = JSON.parse(String(init.body || "{}"));
          nodeSaveRequests.push(body);
          detailClassificationComment = body.classificationComment || detailClassificationComment;
          return jsonResponse(body);
        }

        return jsonResponse({});
      }
    });

    try {
      await ui.render();

      // 1. URL deep-linking lands directly in Object Explorer with pre-selected filters
      await ui.wait(
        () => ui.container.textContent.includes("Kundportal") && ui.container.textContent.includes("Extern HR SaaS"),
        "deep-linked Explorer rows rendered"
      );

      assert.ok(
        explorerQueries.some(
          q => q.type === "Applikation" && q.field === "technicalControl" && q.condition === "empty"
        ),
        `Expected /api/explorer/objects call with deep-linked params, got ${JSON.stringify(explorerQueries)}`
      );

      const typeSelect = ui.container.querySelector('select[aria-label="Objekttyp"]');
      const fieldSelect = ui.container.querySelector('select[aria-label="Filtrera på fält"]');
      const condSelect = ui.container.querySelector('select[aria-label="Filtervillkor"]');
      assert.equal(typeSelect?.value, "Applikation");
      assert.equal(fieldSelect?.value, "technicalControl");
      assert.equal(condSelect?.value, "empty");

      // 2. Select rows and verify non-destructive bulk enrichment defaults
      const cb1 = ui.container.querySelector('input[type="checkbox"][aria-label*="Kundportal"]');
      const cb2 = ui.container.querySelector('input[type="checkbox"][aria-label*="Extern HR SaaS"]');
      assert.ok(cb1 && cb2, "Row selection checkboxes must exist");
      await ui.click(cb1);
      await ui.click(cb2);

      await ui.wait(
        () => ui.container.textContent.includes("Sätt fält på markerade"),
        "Bulk enrichment panel shown"
      );

      const bulkFieldSelect = ui.container.querySelector('select[aria-label="Fält att sätta"]');
      assert.equal(bulkFieldSelect?.value, "technicalControl");

      const bulkValueSelect = ui.container.querySelector('select[aria-label="Nytt fältvärde"]');
      assert.ok(bulkValueSelect, "Per-field select for technicalControl enum options must exist");
      const optionValues = Array.from(bulkValueSelect.querySelectorAll("option"))
        .map(opt => opt.value)
        .filter(Boolean);
      assert.deepEqual(optionValues, ["Full", "Shared", "ConfigurationOrIntegration", "None"]);

      const overwriteCheckbox = ui.container.querySelector(
        'input[type="checkbox"][aria-label="Skriv över befintliga värden"]'
      );
      assert.ok(overwriteCheckbox, "Overwrite checkbox must exist");
      assert.equal(overwriteCheckbox.checked, false, "Overwrite existing values must default to unchecked");

      await ui.setSelectValue(bulkValueSelect, "None");
      const applyBulkBtn = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Sätt fält på markerade")
      );
      assert.ok(applyBulkBtn, "Apply bulk button must exist");
      await ui.click(applyBulkBtn);

      await ui.wait(
        () => ui.container.textContent.includes("1 uppdaterade, 1 oförändrade"),
        "Bulk response feedback displayed"
      );

      assert.equal(bulkRequests.length, 1);
      assert.deepEqual(bulkRequests[0], {
        objectIds: ["app-1", "app-2"],
        fieldName: "technicalControl",
        value: "None",
        overwriteExisting: false
      });

      // 3. Open 5-section ObjectDetailDrawer, inspect derived security, >8 relations collapse & edit save
      const detailTrigger = Array.from(ui.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").trim() === "Kundportal"
      );
      assert.ok(detailTrigger, "Clicking object name must open detail drawer");
      await ui.click(detailTrigger);

      const drawer = await ui.wait(
        () => ui.container.querySelector('[aria-label="Objektdetaljer"]'),
        "ObjectDetailDrawer opened"
      );

      for (const sec of [
        "Grunddata",
        "Ägarskap och kontext",
        "Livscykel och drift",
        "Bedömning och klassificering",
        "Proveniens & källa"
      ]) {
        assert.ok(drawer.textContent.includes(sec), `Drawer must display section: ${sec}`);
      }
      assert.ok(drawer.textContent.includes("Confidential"), "Drawer must show derived security class");
      assert.ok(drawer.textContent.includes("Kundregister"), "Drawer must trace derived security to Information node");

      // Relations > 8 should collapse by default and expand on click
      assert.ok(drawer.textContent.includes("Måltjänst 08"));
      assert.equal(drawer.textContent.includes("Måltjänst 09"), false, "Targets beyond 8 must be collapsed initially");
      const expandRelBtn = Array.from(drawer.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Visa alla 10")
      );
      assert.ok(expandRelBtn, "Expand button for > 8 relations must exist");
      await ui.click(expandRelBtn);
      await ui.wait(() => drawer.textContent.includes("Måltjänst 10"), "Expanded all 10 relation targets");

      // Edit single field via drawer and persist via POST /api/graph/nodes
      const editBtn = Array.from(drawer.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Redigera fält")
      );
      assert.ok(editBtn, "Edit fields button must exist in drawer");
      await ui.click(editBtn);

      const commentInput = await ui.wait(
        () => drawer.querySelector('input[aria-label="Klassningskommentar"]'),
        "Klassningskommentar input in edit mode"
      );
      await ui.setInputValue(commentInput, "Verifierad i kundportalen");

      await ui.submitForm(commentInput.closest("form"));
      await ui.wait(() => nodeSaveRequests.length === 1, "POST /api/graph/nodes sent from drawer edit");
      assert.equal(nodeSaveRequests[0].classificationComment, "Verifierad i kundportalen");
      assert.equal(nodeSaveRequests[0].externalKey, "CMDB-APP-001", "Existing node fields must be preserved");
    } finally {
      await ui.cleanup();
    }
  });
});
