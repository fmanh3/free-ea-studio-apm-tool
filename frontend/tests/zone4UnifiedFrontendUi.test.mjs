import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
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

function encodeYjsSyncStep2(serverDoc) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  syncProtocol.writeSyncStep2(encoder, serverDoc);
  return encoding.toUint8Array(encoder);
}

async function flushUi(ms = 25) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function createUiHarness({ fetchHandler, renderElement }) {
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
    bottom: 800,
    right: 1200,
    width: 1200,
    height: 800,
    toJSON: () => ({})
  });
  win.HTMLElement.prototype.getBoundingClientRect = rectStub;
  win.Element.prototype.getBoundingClientRect = rectStub;
  if (win.SVGElement && !win.SVGElement.prototype.getBBox) {
    win.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 100, height: 40 });
  }

  const wsInstances = [];
  const serverDoc = new Y.Doc();
  class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(wsUrl) {
      this.url = String(wsUrl);
      this.binaryType = "arraybuffer";
      this.readyState = MockWebSocket.CONNECTING;
      this.onopen = null;
      this.onmessage = null;
      this.onclose = null;
      this.onerror = null;
      wsInstances.push(this);
      queueMicrotask(() => {
        if (this.readyState === MockWebSocket.CLOSED) return;
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.({ type: "open" });
        const payload = encodeYjsSyncStep2(serverDoc);
        this.onmessage?.({
          data: payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
        });
      });
    }

    send() {}
    close() {
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.({ type: "close", code: 1000 });
    }
  }

  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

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
  setGlobal("PointerEvent", win.PointerEvent || win.MouseEvent);
  setGlobal("KeyboardEvent", win.KeyboardEvent);
  setGlobal("FocusEvent", win.FocusEvent);
  setGlobal("ResizeObserver", ResizeObserverStub);
  setGlobal("DOMMatrixReadOnly", win.DOMMatrixReadOnly);
  setGlobal("requestAnimationFrame", cb => setTimeout(cb, 0));
  setGlobal("cancelAnimationFrame", id => clearTimeout(id));
  setGlobal("getComputedStyle", win.getComputedStyle.bind(win));
  setGlobal("matchMedia", () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false
  }));
  setGlobal("alert", () => {});
  setGlobal("confirm", () => true);
  setGlobal("prompt", () => "");
  setGlobal("fetch", fetchHandler);
  setGlobal("WebSocket", MockWebSocket);

  win.localStorage.setItem("labb_token", "session-zone4-ui");

  const reactMod = await import("react");
  const React = reactMod.default || reactMod;
  const act = reactMod.act || React.act;
  const reactDomClient = await import("react-dom/client");
  const createRoot = reactDomClient.createRoot || reactDomClient.default?.createRoot;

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
    const element = await renderElement(React);
    await act(async () => {
      root.render(element);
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
          : element.tagName === "TEXTAREA"
          ? win.HTMLTextAreaElement.prototype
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
    for (const ws of wsInstances) {
      if (ws.readyState !== MockWebSocket.CLOSED) ws.readyState = MockWebSocket.CLOSED;
    }
    await act(async () => {
      root.unmount();
      await flushUi(60);
    });
    serverDoc.destroy();
    await win.close();
    for (const [key, desc] of savedGlobals.entries()) {
      if (desc === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, desc);
    }
  };

  return { win, container, wait, render, click, changeValue, submitForm, cleanup };
}

const SAMPLE_NODES = [
  { id: "cap-10", type: "Formaga", name: "Betalningshantering" },
  { id: "info-2", type: "Information", name: "Fakturabokföring (Master)" },
  { id: "proc-1", type: "Process", name: "Kundfakturering" },
  { id: "dom-1", type: "Produktomrade", name: "Kärnbank" },
  { id: "app-2", type: "Applikation", name: "Payment Broker Gateway" },
  { id: "app-3", type: "Applikation", name: "SAP Invoice Scheduler" },
  { id: "person-0", type: "Person", name: "Alex Exempel", roleTitle: "CISO" },
  { id: "person-1", type: "Person", name: "Kim Exempel", roleTitle: "Lösningsarkitekt" }
];

describe("Del M3.3 (#350): Frontend Zon 4 — Enhetliga beslut, Initiativsteg, Masterskap, Dokumentlänkar & Intern prövning", () => {
  it("supports effectGoals, strict scopeAnchors, InitiativeStep + EA Studio jump, Masterskap validation & DocumentLinksPanel", async () => {
    const requests = [];
    const initiativeState = {
      id: "init-slag-1",
      name: "Slag 1: Betalmotor",
      level: "Slag",
      description: "Konsoliderar betalmotor",
      effectGoals: "Sänka TCO med 25%",
      status: "Utredning",
      startQuarter: "2026-Q3",
      endQuarter: "2027-Q1",
      scopeAnchorIds: [],
      options: [
        {
          id: "opt-1-egen",
          name: "Alt A: Payment Broker",
          deliveryForm: "Egen drift",
          summary: "Egen drift",
          estimatedTcoSekPerYear: 420000,
          estimatedMonths: 6,
          isRecommended: true
        }
      ],
      steps: [
        {
          id: "step-s1-1",
          initiativeId: "init-slag-1",
          sortOrder: 1,
          title: "Etapp 1: Gateway-övergång",
          description: "Första steget",
          status: "Planerad",
          startDate: "2026-07-01",
          targetDate: "2026-09-30",
          eaBoardPageId: "wf-page-1"
        }
      ],
      impacts: [
        {
          id: "imp-1",
          objectId: "app-2",
          objectName: "Payment Broker Gateway",
          objectType: "Applikation",
          changeType: "Förändras",
          changeCategories: ["Integration"],
          stepId: "step-s1-1",
          lage: "Gäller",
          rationale: "Kopplas i etapp 1"
        }
      ],
      roles: [],
      selectedLibraryReqIds: [],
      frozenBaselines: [],
      p25Review: { status: "Ej prövad" }
    };

    const docLinks = [
      {
        id: "doc-1",
        title: "Förstudie PM",
        documentKind: "Rapport",
        url: "https://docs.example.org/forstudie",
        initiativeId: "init-slag-1",
        addedBy: "Arkitekt",
        addedAt: "2026-12-01T10:00:00.000Z"
      }
    ];

    const harness = await createUiHarness({
      fetchHandler: async (url, options = {}) => {
        const u = String(url);
        const method = (options.method || "GET").toUpperCase();
        const body = options.body ? JSON.parse(String(options.body)) : undefined;
        requests.push({ method, url: u, body });

        if (u.includes("/api/initiatives/init-slag-1/derived-impact")) {
          return jsonResponse({ graphStrength: { scorePct: 90, blindSpots: [] }, derivedCandidates: [] });
        }
        if (u.includes("/api/initiatives/init-slag-1/steps") && method === "POST") {
          const created = {
            id: "step-s1-2",
            initiativeId: "init-slag-1",
            sortOrder: body.sortOrder ?? 2,
            title: body.title,
            status: body.status || "Planerad",
            startDate: body.startDate,
            targetDate: body.targetDate,
            eaBoardPageId: body.eaBoardPageId
          };
          initiativeState.steps.push(created);
          return jsonResponse(created);
        }
        if (u.includes("/api/initiatives/init-slag-1/impacts") && method === "POST") {
          const row = {
            id: `imp-${initiativeState.impacts.length + 1}`,
            ...body,
            lage: "Gäller"
          };
          initiativeState.impacts.push(row);
          return jsonResponse({ ...row, impact: row });
        }
        if (u.includes("/api/initiatives/init-slag-1") && method === "PUT") {
          Object.assign(initiativeState, body);
          return jsonResponse(initiativeState);
        }
        if (u.includes("/api/initiatives/init-slag-1") && method === "GET") {
          return jsonResponse(initiativeState);
        }
        if (u.endsWith("/api/initiatives") && method === "GET") {
          return jsonResponse([initiativeState]);
        }
        if (u.endsWith("/api/boards") && method === "GET") {
          return jsonResponse({ boards: [{ id: "board-1", name: "Huvudritning" }] });
        }
        if (u.endsWith("/api/boards/board-1") && method === "GET") {
          return jsonResponse({
            board: { id: "board-1", name: "Huvudritning" },
            pages: [{ id: "wf-page-1", name: "Omställning Q3", architectureState: "Transition" }]
          });
        }
        if (u.includes("/api/document-links/doc-2") && method === "DELETE") {
          const idx = docLinks.findIndex(d => d.id === "doc-2");
          if (idx >= 0) docLinks.splice(idx, 1);
          return jsonResponse({ deleted: true, id: "doc-2" });
        }
        if (u.includes("/api/document-links") && method === "GET") {
          return jsonResponse({ documentLinks });
        }
        if (u.includes("/api/document-links") && method === "POST") {
          const created = {
            id: "doc-2",
            ...body,
            addedBy: "Arkitekt",
            addedAt: "2026-12-30T10:00:00.000Z"
          };
          docLinks.push(created);
          return jsonResponse(created);
        }
        return jsonResponse({});
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/InitiativesHubView.tsx");
        return React.createElement(mod.InitiativesHubView, { nodes: SAMPLE_NODES });
      }
    });

    try {
      await harness.render();
      await harness.wait(
        () => (harness.container.textContent || "").includes("Etapp 1: Gateway-övergång"),
        "initiative step renders"
      );

      // 1. Scope anchors empty explanation + exclude technical Applikation from scope anchor selector
      assert.match(
        harness.container.textContent || "",
        /fullt omfång/i,
        "Empty scopeAnchorIds explanation should appear"
      );
      const scopeSelect = harness.container.querySelector('select[aria-label="Lägg till omfångsankare"]');
      assert.ok(scopeSelect, "Scope anchor selector should be rendered");
      const optionTexts = Array.from(scopeSelect.querySelectorAll("option")).map(o => o.textContent || "");
      assert.ok(optionTexts.some(t => t.includes("Betalningshantering")), "Capability anchor should be selectable");
      assert.ok(!optionTexts.some(t => t.includes("Payment Broker Gateway")), "Applikation must NOT be in scopeAnchors");

      // Edit effectGoals & save via PUT /api/initiatives/:id
      const goalsInput = harness.container.querySelector('textarea[aria-label="Effektmål"]');
      assert.ok(goalsInput, "Effect goals editor should exist");
      await harness.changeValue(goalsInput, "Sänka TCO med 35%");
      const saveGovBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Spara styrning")
      );
      assert.ok(saveGovBtn, "Save governance button should exist");
      await harness.click(saveGovBtn);
      assert.ok(
        requests.some(r => r.method === "PUT" && r.url.includes("/api/initiatives/init-slag-1") && r.body?.effectGoals === "Sänka TCO med 35%"),
        "PUT /api/initiatives/:id should persist updated effectGoals"
      );

      // 2. InitiativeStep EA Studio Jump + Creating new step
      const receivedEvents = [];
      harness.win.addEventListener("ea-workspace:open-studio-page", ev => {
        receivedEvents.push(ev.detail);
      });
      const openStudioBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Öppna i EA Studio")
      );
      assert.ok(openStudioBtn, "Open in EA Studio button should exist for linked step");
      await harness.click(openStudioBtn);
      assert.equal(receivedEvents.length, 1);
      assert.equal(receivedEvents[0].boardId, "board-1");
      assert.equal(receivedEvents[0].pageId, "wf-page-1");

      const stepTitleInput = harness.container.querySelector('input[aria-label="Stegrubrik"]');
      assert.ok(stepTitleInput, "New step title input should exist");
      await harness.changeValue(stepTitleInput, "Etapp 2: Avveckla batch");
      await harness.submitForm(stepTitleInput.closest("form"));
      await harness.wait(
        () => (harness.container.textContent || "").includes("Etapp 2: Avveckla batch"),
        "created initiative step renders"
      );

      // 3. Masterskap impact validation: block submit when Masterskap selected without Information node
      const impObjSelect = harness.container.querySelector('select[aria-label="Påverkat objekt"]');
      assert.ok(impObjSelect, "Impact object select should exist");
      await harness.changeValue(impObjSelect, "app-3");
      const masterskapCheckbox = harness.container.querySelector('input[aria-label="Förändringsslag Masterskap"]');
      assert.ok(masterskapCheckbox, "Masterskap category toggle should exist");
      await harness.click(masterskapCheckbox);

      const impactForm = impObjSelect.closest("form");
      const impactPostsBefore = requests.filter(r => r.url.includes("/impacts") && r.method === "POST").length;
      await harness.submitForm(impactForm);
      assert.equal(
        requests.filter(r => r.url.includes("/impacts") && r.method === "POST").length,
        impactPostsBefore,
        "Submitting Masterskap without Information node must be blocked client-side"
      );
      assert.match(
        harness.container.textContent || "",
        /Informationsobjekt/i,
        "Validation error must tell user to pick an Information node"
      );

      // Now select Information node & step, and submit successfully
      const infoSelect = harness.container.querySelector('select[aria-label="Berört informationsobjekt (Masterskap)"]');
      assert.ok(infoSelect, "Information node selector should appear for Masterskap");
      await harness.changeValue(infoSelect, "info-2");
      const stepSelect = harness.container.querySelector('select[aria-label="Kopplat initiativsteg"]');
      assert.ok(stepSelect, "Step selector should appear on impact form");
      await harness.changeValue(stepSelect, "step-s1-1");
      await harness.submitForm(impactForm);
      const postedImpact = requests.find(r => r.url.includes("/impacts") && r.method === "POST");
      assert.ok(postedImpact, "Impact POST should succeed once Information node is selected");
      assert.equal(postedImpact.body.informationId, "info-2");
      assert.equal(postedImpact.body.hasMastershipChange, true);
      assert.equal(postedImpact.body.stepId, "step-s1-1");

      // 4. DocumentLinksPanel create + delete
      const docTitleInput = harness.container.querySelector('input[aria-label="Dokumenttitel"]');
      const docUrlInput = harness.container.querySelector('input[aria-label="Dokument-URL"]');
      const docKindSelect = harness.container.querySelector('select[aria-label="Dokumenttyp"]');
      assert.ok(docTitleInput && docUrlInput && docKindSelect, "Document link form controls should render");
      await harness.changeValue(docTitleInput, "Behovsanalys Q3");
      await harness.changeValue(docKindSelect, "Behovsanalys");
      await harness.changeValue(docUrlInput, "https://docs.example.org/behovsanalys");
      await harness.submitForm(docTitleInput.closest("form"));
      await harness.wait(
        () => (harness.container.textContent || "").includes("Behovsanalys Q3"),
        "new document link appears"
      );
      const deleteDocBtn = harness.container.querySelector('button[aria-label="Ta bort dokumentlänk Behovsanalys Q3"]');
      assert.ok(deleteDocBtn, "Delete document link button should exist");
      await harness.click(deleteDocBtn);
      assert.ok(
        requests.some(r => r.method === "DELETE" && r.url.includes("/api/document-links/doc-2")),
        "DELETE /api/document-links/:id should be called"
      );
    } finally {
      await harness.cleanup();
    }
  });

  it("manages unified Decisions with 0..N objectLinks, advisory Recommended vs Decided, and Reopen to Utredning", async () => {
    const requests = [];
    const decisionsStore = [
      {
        decision: {
          id: "dec-arch-1",
          title: "Plattform för betalningsförmedling",
          question: "Hur konsoliderar vi betalningar?",
          decisionScope: "Scenario",
          status: "Utredning",
          linkedInitiativeIds: ["init-slag-1"],
          options: [
            {
              id: "opt-a",
              name: "Alt A: Payment Broker + Kafka",
              deliveryForm: "Egen drift",
              isRecommended: true,
              objectLinks: [
                { objectId: "app-2", objectType: "Applikation", roleNote: "Primär förmedlare" },
                { objectId: "info-2", objectType: "Information", roleNote: "Masterdata" }
              ]
            },
            {
              id: "opt-b",
              name: "Alt B: Avvakta (0-alternativ)",
              isRecommended: false,
              objectLinks: []
            }
          ]
        },
        revision: 1,
        updatedAt: "2026-12-30T09:00:00.000Z",
        linkedInitiativeIds: ["init-slag-1"],
        concentrationWarnings: [
          {
            kind: "Koncerngemenskap",
            sharedEntityId: "ven-group-1",
            sharedEntityName: "Nordic Group AB",
            affectedOptionIds: ["opt-a"],
            affectedOptionNames: ["Alt A: Payment Broker + Kafka"],
            warningText: "Delad plattformsgruppering över flera länkade objekt."
          }
        ]
      }
    ];

    const harness = await createUiHarness({
      fetchHandler: async (url, options = {}) => {
        const u = String(url);
        const method = (options.method || "GET").toUpperCase();
        const body = options.body ? JSON.parse(String(options.body)) : undefined;
        requests.push({ method, url: u, body });

        if (u.includes("/api/document-links")) {
          return jsonResponse({ documentLinks: [] });
        }
        if (u.includes("/api/decisions/dec-arch-1/decide") && method === "POST") {
          const item = decisionsStore[0];
          if (body.reopen) {
            item.decision.status = "Utredning";
            item.decision.decidedOptionId = undefined;
          } else {
            item.decision.status = "Beslutat";
            item.decision.decidedOptionId = body.optionId;
          }
          return jsonResponse(item);
        }
        if (u.endsWith("/api/decisions") && method === "POST") {
          const created = {
            decision: {
              id: "dec-new-2",
              ...body,
              status: "Utredning"
            },
            revision: 1,
            updatedAt: "2026-12-30T10:00:00.000Z",
            linkedInitiativeIds: [],
            concentrationWarnings: []
          };
          decisionsStore.push(created);
          return jsonResponse(created);
        }
        if (u.includes("/api/decisions") && method === "GET") {
          return jsonResponse({
            decisions: decisionsStore.map(i => i.decision),
            items: decisionsStore
          });
        }
        return jsonResponse({});
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/initiatives/UnifiedDecisionsSection.tsx");
        return React.createElement(mod.UnifiedDecisionsSection, {
          defaultScope: "Scenario",
          nodes: SAMPLE_NODES
        });
      }
    });

    try {
      await harness.render();
      await harness.wait(
        () => (harness.container.textContent || "").includes("Plattform för betalningsförmedling"),
        "decision item renders"
      );

      // Recommended vs Decided separation & 0..N objectLinks
      const textBefore = harness.container.textContent || "";
      assert.match(textBefore, /Rekommenderad/i);
      assert.doesNotMatch(textBefore, /✓ BESLUTAT VÄGVAL/i);
      assert.match(textBefore, /Payment Broker Gateway/);
      assert.match(textBefore, /Fakturabokföring \(Master\)/);
      assert.match(textBefore, /Koncerngemenskap/);

      // Decide option A
      const decideBtn = harness.container.querySelector('button[aria-label="Besluta alternativ Alt A: Payment Broker + Kafka"]');
      assert.ok(decideBtn, "Decide button for option A should exist");
      await harness.click(decideBtn);
      await harness.wait(
        () => (harness.container.textContent || "").includes("BESLUTAT VÄGVAL"),
        "decided badge appears"
      );

      // Reopen decision to Utredning
      const reopenBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Återöppna till Utredning")
      );
      assert.ok(reopenBtn, "Reopen to Utredning button should appear after deciding");
      await harness.click(reopenBtn);
      assert.ok(
        requests.some(
          r => r.method === "POST" && r.url.includes("/api/decisions/dec-arch-1/decide") && r.body?.reopen === true
        ),
        "Reopen button must POST { reopen: true, status: 'Utredning' }"
      );

      // Create new decision with 2 objectLinks on option 1 and 0 objectLinks on option 2
      const newTitle = harness.container.querySelector('input[aria-label="Nytt beslut titel"]');
      const newQuestion = harness.container.querySelector('input[aria-label="Beslutsfråga"]');
      const opt1Name = harness.container.querySelector('input[aria-label="Alternativ 1 namn"]');
      const opt1ObjSelect = harness.container.querySelector('select[aria-label="Lägg till objektlänk för Alternativ 1"]');
      assert.ok(newTitle && newQuestion && opt1Name && opt1ObjSelect, "New decision form inputs should exist");

      await harness.changeValue(newTitle, "Byte av integrationsmotor");
      await harness.changeValue(newQuestion, "Ska vi ersätta legacy-kö?");
      await harness.changeValue(opt1Name, "Event Gateway");

      await harness.changeValue(opt1ObjSelect, "app-2");
      const addLinkBtn = harness.container.querySelector('button[aria-label="Lägg till objektlänk för Alternativ 1"]');
      await harness.click(addLinkBtn);
      await harness.changeValue(opt1ObjSelect, "info-2");
      await harness.click(addLinkBtn);

      await harness.submitForm(newTitle.closest("form"));
      const postDec = requests.find(r => r.method === "POST" && r.url.endsWith("/api/decisions"));
      assert.ok(postDec, "POST /api/decisions should be submitted");
      assert.equal(postDec.body.options[0].objectLinks.length, 2, "Option 1 should carry 2 polymorphic objectLinks");
      assert.equal(postDec.body.options[1].objectLinks.length, 0, "Option 2 should allow 0 objectLinks");
    } finally {
      await harness.cleanup();
    }
  });

  it("supports Redogör/weight/planDependency, CustomRequirement lifecycle, Intern prövning without buy options, reviewedObject scoring & evidence deletion", async () => {
    const requests = [];
    const customReqs = [
      {
        id: "EGEN-001",
        initiativeId: "init-slag-1",
        area: "Arkitektur",
        title: "Egen redogörelsekrav",
        requirementText: "Redogör för datalagringsregion.",
        mustOrShould: "Redogör",
        status: "Local",
        weight: 4,
        planDependency: "AddOn",
        leveransformer: ["SaaS", "Egen drift"],
        createdBy: "Arkitekt",
        createdAt: "2026-12-01T10:00:00.000Z"
      }
    ];

    const procStore = {
      id: "proc-int-1",
      initiativeId: "init-slag-1",
      title: "Intern prövning av Payment Broker",
      type: "Intern prövning",
      description: "Direkt intern prövning utan nyanskaffning",
      kravurvalState: "Utkast",
      requirementSelectionState: "Utkast",
      libraryVersionNumber: 2,
      requirements: [
        {
          id: "preq-int-1",
          source: "Bibliotek",
          key: "INT-LOG-1",
          title: "Redogör för revisionsloggning",
          sheet: "1 Baskrav",
          area: "Säkerhet",
          requirementText: "Redogör för spårbarhet per plan.",
          requirementType: "Redogör",
          typ: "Redogör",
          typChanged: false,
          weight: 5,
          planDependency: "Included",
          isDriver: true
        }
      ],
      reviewedObjects: [
        {
          objectId: "app-2",
          objectName: "Payment Broker Gateway",
          objectType: "Applikation",
          triggerReason: "Intern förmågeprövning",
          addedAt: "2026-12-10T10:00:00.000Z"
        }
      ],
      goNoGoDecision: { id: "dec-gng-int", gateKind: "GoNoGo", title: "Go/No-Go", status: "Utredning", options: [] },
      valDecision: { id: "dec-val-int", gateKind: "Val", title: "Prövningsutfall", status: "Utredning", options: [] },
      concentrationWarnings: []
    };

    const matrixData = {
      decisionId: "dec-val-int",
      decisionTitle: "Intern prövning",
      procurementId: "proc-int-1",
      procurementTitle: procStore.title,
      requirementSelectionState: "Utkast",
      referenceOptionId: null,
      observations: [],
      alternatives: [
        {
          columnKind: "reviewedObject",
          reviewedObjectId: "app-2",
          objectType: "Applikation",
          id: "revobj:app-2",
          name: "Payment Broker Gateway",
          isReference: false,
          sourceClassSummary: "Oberoende 1",
          summary: { mustUnknownCount: 0 }
        }
      ],
      rows: [
        {
          requirementId: "preq-int-1",
          key: "INT-LOG-1",
          title: "Redogör för revisionsloggning",
          sheet: "1 Baskrav",
          requirementType: "Redogör",
          weight: 5,
          planDependency: "Included",
          isDriver: true,
          cells: [
            {
              optionId: "",
              reviewedObjectId: "app-2",
              assessmentId: "ass-rev-1",
              varde: "Delvis",
              value: "Delvis",
              symbol: "🟡",
              lage: "Föreslaget",
              status: "Föreslaget",
              antalBelagg: 1,
              evidenceCount: 1,
              belaggVarden: ["Delvis"],
              belagg: [
                {
                  id: "bel-del-1",
                  varde: "Delvis",
                  value: "Delvis",
                  kalla: "Arkitekturgranskning",
                  source: "Arkitekturgranskning",
                  kallklass: "Oberoende",
                  sourceClass: "Oberoende",
                  ursprung: "Egen prövning",
                  origin: "Egen prövning"
                }
              ]
            }
          ]
        }
      ]
    };

    // Part A: Library + lifecycle + weight/Redogör/planDependency/renamed diff
    const libHarness = await createUiHarness({
      fetchHandler: async (url, options = {}) => {
        const u = String(url);
        const method = (options.method || "GET").toUpperCase();
        const body = options.body ? JSON.parse(String(options.body)) : undefined;
        requests.push({ method, url: u, body });

        if (u.includes("/api/requirement-libraries/custom/EGEN-001/lifecycle") && method === "POST") {
          customReqs[0].status = body.targetStatus;
          if (body.targetStatus === "InCatalog") {
            customReqs[0].catalogReqId = "ARK-099";
          }
          return jsonResponse({ customRequirement: customReqs[0] });
        }
        return jsonResponse({});
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/initiatives/HotspotsAndLibrarySection.tsx");
        const { useState } = React;
        function Wrapper() {
          const [reqs, setReqs] = useState(customReqs);
          return React.createElement(mod.HotspotsAndLibrarySection, {
            mode: "library",
            intersections: [],
            overlap: [],
            libMeta: { versions: [{ versionNumber: 2, versionLabel: "v2", requirementsCount: 1 }] },
            selectedVer: 2,
            onSelectVer: () => {},
            deliveryFilter: "ALL",
            onDeliveryFilterChange: () => {},
            verDiff: { added: [], modified: [], renamed: [{ fromId: "SEC-001", toId: "SAAS-SEC-001", title: "Kryptering" }] },
            libReqs: {
              requirements: [
                {
                  id: "SAAS-SEC-001",
                  previousReqId: "SEC-001",
                  area: "Säkerhet",
                  leveransformer: ["SaaS"],
                  title: "Kryptering i vila",
                  requirementText: "Redogör för nyckelhantering.",
                  mustOrShould: "Redogör",
                  weight: 3,
                  planDependency: "AddOn"
                }
              ],
              customRequirements: reqs
            },
            customArea: "Arkitektur",
            onCustomAreaChange: () => {},
            customTitle: "",
            onCustomTitleChange: () => {},
            customText: "",
            onCustomTextChange: () => {},
            onCreateCustomReq: e => e.preventDefault(),
            onTransitionCustomReqLifecycle: async (reqId, targetStatus, publishToLibrary) => {
              const res = await fetch(`/api/requirement-libraries/custom/${reqId}/lifecycle`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ targetStatus, publishToLibrary })
              });
              const d = await res.json();
              setReqs([d.customRequirement]);
            }
          });
        }
        return React.createElement(Wrapper);
      }
    });

    try {
      await libHarness.render();
      const libText = libHarness.container.textContent || "";
      assert.match(libText, /Redogör/);
      assert.match(libText, /Vikt 3\/5/);
      assert.match(libText, /Tillägg/);
      assert.match(libText, /omdöpta/);
      assert.match(libText, /Lokalt/);

      const proposeBtn = Array.from(libHarness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Föreslå till katalog")
      );
      assert.ok(proposeBtn, "Custom requirement lifecycle button 'Föreslå till katalog' should exist");
      await libHarness.click(proposeBtn);
      await libHarness.wait(
        () => (libHarness.container.textContent || "").includes("Föreslaget"),
        "custom req transitions to Proposed"
      );
    } finally {
      await libHarness.cleanup();
    }

    // Part B: Intern prövning in ProcurementWorkspacePanel & DecisionComparisonMatrixView
    const procHarness = await createUiHarness({
      fetchHandler: async (url, options = {}) => {
        const u = String(url);
        const method = (options.method || "GET").toUpperCase();
        const body = options.body ? JSON.parse(String(options.body)) : undefined;
        requests.push({ method, url: u, body });

        if (u.includes("/api/procurements?") && method === "GET") {
          return jsonResponse({ procurements: [procStore] });
        }
        if (u.endsWith("/api/procurements") && method === "POST") {
          procStore.type = body.type;
          procStore.title = body.title;
          return jsonResponse(procStore);
        }
        if (u.includes("/api/procurements/proc-int-1/reviewed-objects") && method === "POST") {
          procStore.reviewedObjects.push({
            objectId: body.objectId,
            objectName: "SAP Invoice Scheduler",
            objectType: "Applikation",
            triggerReason: body.triggerReason || "Manuellt tillagd",
            addedAt: "2026-12-30T10:00:00.000Z"
          });
          return jsonResponse(procStore);
        }
        if (u.endsWith("/api/procurements/proc-int-1") && method === "GET") {
          return jsonResponse(procStore);
        }
        if (u.includes("/api/decisions/proc-int-1/assessments") && method === "GET") {
          return jsonResponse(matrixData);
        }
        if (u.includes("/api/decisions/dec-val-int/assessments") && method === "POST") {
          return jsonResponse({ summary: { savedCount: 1 }, retainedConfirmedKeys: [] });
        }
        if (u.includes("/api/assessments/ass-rev-1/evidences/bel-del-1") && method === "DELETE") {
          matrixData.rows[0].cells[0].belagg = [];
          matrixData.rows[0].cells[0].antalBelagg = 0;
          matrixData.rows[0].cells[0].evidenceCount = 0;
          return jsonResponse({ deleted: true, evidenceId: "bel-del-1" });
        }
        return jsonResponse({});
      },
      renderElement: async React => {
        const procMod = await viteServer.ssrLoadModule("/src/apm-lens/ProcurementWorkspacePanel.tsx");
        const matMod = await viteServer.ssrLoadModule("/src/apm-lens/DecisionComparisonMatrixView.tsx");
        return React.createElement(
          "div",
          null,
          React.createElement(procMod.ProcurementWorkspacePanel, {
            initiativeId: "init-slag-1",
            peopleNodes: SAMPLE_NODES.filter(n => n.type === "Person"),
            nodes: SAMPLE_NODES
          }),
          React.createElement(matMod.DecisionComparisonMatrixView, {
            initiativeId: "init-slag-1"
          })
        );
      }
    });

    try {
      await procHarness.render();
      await procHarness.wait(
        () => (procHarness.container.textContent || "").includes("Intern prövning av Payment Broker"),
        "procurement & matrix render"
      );

      // Verify Redogör / Vikt / Planberoende in procurement & matrix + reviewedObject badge
      const fullText = procHarness.container.textContent || "";
      assert.match(fullText, /Vikt 5\/5/);
      assert.match(fullText, /Ingår/);
      assert.match(fullText, /Intern prövning/);

      // Attach existing internal object via reviewed-objects without buy options
      const addObjSelect = procHarness.container.querySelector('select[aria-label="Lägg till prövat grafobjekt"]');
      assert.ok(addObjSelect, "Reviewed object selector should render in ProcurementWorkspacePanel");
      await procHarness.changeValue(addObjSelect, "app-3");
      await procHarness.submitForm(addObjSelect.closest("form"));
      assert.ok(
        requests.some(
          r => r.method === "POST" && r.url.includes("/reviewed-objects") && r.body?.objectId === "app-3"
        ),
        "POST /api/procurements/:id/reviewed-objects should attach internal object cleanly"
      );

      // Score standalone reviewedObject cell (reviewedObjectId: "app-2", no optionId!)
      const cellTd = procHarness.container.querySelector('td[data-cell-key="rev:app-2"]');
      assert.ok(cellTd, "Standalone reviewedObject cell should render with rev:app-2 key");
      await procHarness.click(cellTd);

      const deleteEvBtn = await procHarness.wait(
        () => procHarness.container.querySelector('button[aria-label="Ta bort belägg bel-del-1"]'),
        "evidence delete button in cell drawer"
      );
      await procHarness.click(deleteEvBtn);
      assert.ok(
        requests.some(r => r.method === "DELETE" && r.url.includes("/api/assessments/ass-rev-1/evidences/bel-del-1")),
        "DELETE /api/assessments/:assessmentId/evidences/:evidenceId should be called"
      );

      const cellForm = procHarness.container.querySelector('form[aria-label="Kravbedömningsformulär"]');
      assert.ok(cellForm, "Cell assessment form should be open");
      await procHarness.submitForm(cellForm);
      const assessPost = requests.find(
        r => r.method === "POST" && r.url.includes("/api/decisions/dec-val-int/assessments")
      );
      assert.ok(assessPost, "Assessment POST should succeed for reviewedObject");
      assert.equal(assessPost.body.reviewedObjectId, "app-2");
      assert.equal(assessPost.body.optionId, undefined, "Must send reviewedObjectId XOR optionId");
    } finally {
      await procHarness.cleanup();
    }
  });

  it("surfaces plannedMastershipTransitions in DataClassificationView and links InitiativeStep in EA Studio", async () => {
    const proposalsPosted = [];

    // 1. DataClassificationView plannedMastershipTransitions
    const infoHarness = await createUiHarness({
      fetchHandler: async url => {
        const u = String(url);
        if (u.includes("/api/information/hierarchy")) {
          return jsonResponse({
            generatedAt: "2026-12-30T10:00:00.000Z",
            totalNodes: 1,
            rootCount: 1,
            maxDepth: 1,
            unassessedTriStateCount: 0,
            nodesWithUnassessedFlagsCount: 0,
            plannedMastershipTransitionCount: 1,
            roots: [],
            flatNodes: [
              {
                id: "info-2",
                name: "Fakturabokföring (Master)",
                description: "Ekonomi",
                parentInformationId: null,
                level: 1,
                domain: "Ekonomi",
                ownSecurity: "Confidential",
                ownConfidentiality: "C2",
                effectiveSecurity: "Confidential",
                effectiveConfidentiality: "C2",
                effectiveGdpr: false,
                effectiveArticle9: false,
                triStateFlags: {
                  gdpr: false,
                  article9Sensitive: false,
                  nis2Scope: false,
                  hasFreeTextFields: false,
                  encryptionAtRest: true,
                  encryptionInTransit: true,
                  auditLoggingRequired: true
                },
                unassessedTriStateFlags: [],
                plannedMastershipTransitions: [
                  {
                    informationId: "info-2",
                    initiativeId: "init-slag-2",
                    initiativeName: "Slag 2: SAP Faktura-konsolidering",
                    stepId: "step-s2-1",
                    stepTitle: "Etapp 1: Momsavstämning",
                    targetDate: "2026-11-30",
                    objectId: "app-3",
                    objectName: "SAP Invoice Scheduler",
                    objectType: "Applikation",
                    changeType: "Avvecklas",
                    lage: "Gäller"
                  }
                ],
                children: []
              }
            ]
          });
        }
        return jsonResponse({});
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/DataClassificationView.tsx");
        return React.createElement(mod.DataClassificationView, {
          nodes: [
            {
              id: "info-2",
              type: "Information",
              name: "Fakturabokföring (Master)",
              domain: "Ekonomi",
              security: "Confidential"
            }
          ],
          edges: []
        });
      }
    });

    try {
      await infoHarness.render();
      await infoHarness.wait(
        () => (infoHarness.container.textContent || "").includes("Etapp 1: Momsavstämning"),
        "planned mastership transition badge renders in DataClassificationView"
      );
      assert.match(infoHarness.container.textContent || "", /SAP Invoice Scheduler/);
    } finally {
      await infoHarness.cleanup();
    }

    // 2. EA Studio Ribbon & ProposeImpactsModal step auto-preselection
    const studioHarness = await createUiHarness({
      fetchHandler: async (url, options = {}) => {
        const u = String(url);
        const method = (options.method || "GET").toUpperCase();
        const body = options.body ? JSON.parse(String(options.body)) : undefined;

        if (u.endsWith("/api/initiatives") && method === "GET") {
          return jsonResponse([
            {
              id: "init-slag-2",
              name: "Slag 2: Faktura",
              level: "Slag",
              steps: [
                {
                  id: "step-s2-1",
                  initiativeId: "init-slag-2",
                  sortOrder: 1,
                  title: "Etapp 1: Momsavstämning",
                  status: "Pågående",
                  eaBoardPageId: "wf-page-1"
                }
              ],
              options: []
            }
          ]);
        }
        if (u.endsWith("/api/structural-proposals") && method === "POST") {
          proposalsPosted.push(body);
          return jsonResponse({ createdCount: 1, crossInitiativeWarnings: [] });
        }
        if (u.includes("/api/boards")) {
          return jsonResponse({ boards: [] });
        }
        return jsonResponse({});
      },
      renderElement: async React => {
        const rfMod = await viteServer.ssrLoadModule("reactflow");
        const ctxMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioContext.tsx");
        const ribMod = await viteServer.ssrLoadModule("/src/ea-studio/EaStudioRibbonAndTabs.tsx");
        const modalMod = await viteServer.ssrLoadModule("/src/ea-studio/ProposeImpactsModal.tsx");
        const { useEaStudio } = await viteServer.ssrLoadModule("/src/ea-studio/useEaStudio.ts");
        const { useEffect, useRef } = React;

        function StudioProbe() {
          const { core } = useEaStudio();
          const { setPages, setActivePageId } = core;
          const didInitRef = useRef(false);
          useEffect(() => {
            if (didInitRef.current) return;
            didInitRef.current = true;
            setPages([
              {
                id: "wf-page-1",
                name: "Omställning Q3",
                architectureState: "Transition",
                reviewStatus: "Draft",
                nodes: [],
                edges: []
              }
            ]);
            setActivePageId("wf-page-1");
          }, [setPages, setActivePageId]);
          return React.createElement(
            "div",
            null,
            React.createElement(ribMod.EaStudioRibbonAndTabs, {
              isLeftSidebarOpen: false,
              toggleLeftSidebar: () => {},
              isInspectorOpen: false,
              toggleInspector: () => {},
              showPalette: false,
              setShowPalette: () => {},
              setShowMatrixModal: () => {},
              setShowCompareModal: () => {},
              setShowPageCompareModal: () => {},
              setShowProposeImpactsModal: () => {},
              setWorkspaceModalTab: () => {},
              setShowGuideModal: () => {}
            }),
            React.createElement(modalMod.ProposeImpactsModal, {
              pageName: "Omställning Q3",
              activePageId: "wf-page-1",
              nodes: [
                {
                  id: "n-1",
                  type: "systemNode",
                  position: { x: 0, y: 0 },
                  data: { label: "SAP Invoice Scheduler", apmObjectId: "app-3", changeStatus: "Avvecklas" }
                }
              ],
              edges: [],
              getApiUrl: p => p,
              onClose: () => {}
            })
          );
        }

        return React.createElement(
          rfMod.ReactFlowProvider,
          null,
          React.createElement(ctxMod.EaStudioProvider, null, React.createElement(StudioProbe))
        );
      }
    });

    try {
      await studioHarness.render();
      await studioHarness.wait(
        () => (studioHarness.container.textContent || "").includes("Etapp 1: Momsavstämning"),
        "EA Studio page tab and modal display linked step"
      );

      const stepPicker = await studioHarness.wait(
        () => studioHarness.container.querySelector('select[aria-label="Initiativsteg för påverkansförslag"]'),
        "step selector in ProposeImpactsModal"
      );
      assert.equal(stepPicker.value, "step-s2-1", "ProposeImpactsModal must auto-select step matching activePageId");

      const submitImpactBtn = Array.from(studioHarness.container.querySelectorAll("button")).find(b =>
        (b.textContent || "").includes("Skicka påverkansförslag")
      );
      assert.ok(submitImpactBtn, "Submit impact proposals button should exist");
      await studioHarness.click(submitImpactBtn);

      const livePost = proposalsPosted.find(p => p.dryRun === false);
      assert.ok(livePost, "Live structural-proposals POST should occur");
      assert.equal(livePost.items[0].impactPayload.stepId, "step-s2-1");
    } finally {
      await studioHarness.cleanup();
    }
  });
});
