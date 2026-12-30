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

function makeCapNode(overrides) {
  return {
    id: overrides.id,
    name: overrides.name,
    description: overrides.description ?? "",
    code: overrides.code ?? null,
    perspective: overrides.perspective ?? "Business",
    capabilityCategory: overrides.capabilityCategory ?? "Core",
    level: overrides.level,
    parentId: overrides.parentId ?? null,
    domainId: overrides.domainId ?? "dom-1",
    domainName: overrides.domainName ?? "Betalning",
    strategicType: overrides.strategicType ?? "Differentiating",
    criticality: overrides.criticality ?? "High",
    maturityNow: overrides.maturityNow ?? 2,
    maturityTarget: overrides.maturityTarget ?? 4,
    maturityGap: overrides.maturityGap ?? 2,
    maturityNote: overrides.maturityNote ?? null,
    isDraft: overrides.isDraft ?? false,
    downtimeImpactPerHourSek: overrides.downtimeImpactPerHourSek ?? 200000,
    impactNote: overrides.impactNote ?? null,
    businessOwnerPersonId: overrides.businessOwnerPersonId ?? "person-1",
    businessOwnerName: overrides.businessOwnerName ?? "Kim Exempel",
    coverageStatus: overrides.coverageStatus ?? "covered",
    directRealiserCount: overrides.directRealiserCount ?? 0,
    inheritedRealiserCount: overrides.inheritedRealiserCount ?? 0,
    totalRealiserCount: overrides.totalRealiserCount ?? 0,
    realisingAppCount: overrides.realisingAppCount ?? 0,
    consolidationCandidate: false,
    timeDistribution: overrides.timeDistribution ?? makeDistribution(1, 0, 0, 0, 0),
    realisers: overrides.realisers ?? [],
    unmappedFindings: overrides.unmappedFindings ?? [],
    unmappedFindingsCount: (overrides.unmappedFindings ?? []).length,
    teams: overrides.teams ?? [],
    children: overrides.children ?? []
  };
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

  win.localStorage.setItem("labb_token", "session-m22-ui-test");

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

describe("Del M2.2 UI: VF/ITP & L1..L5 Förmågekarta, Informationshierarki med trevärde & Okänd Service-livscykel (#347)", () => {
  it("renderar rekursivt L1..L5-träd, VF/ITP-perspektivväxlare, code/isDraft/maturityNote samt CRUD för omappade workshopfynd", async () => {
    const mapQueries = [];
    const createPayloads = [];
    const findingPosts = [];
    const findingDeletes = [];

    let extraL5Created = false;
    let findingsState = [
      {
        id: "find-itp-1",
        capabilityId: "cap-itp-1",
        unmappedSourceName: "Legacy Message Relay",
        note: "Väntar på tjänsteregistrering i katalog",
        isInherited: false,
        inheritedFromCapabilityId: null,
        inheritedFromCapabilityName: null
      }
    ];

    const buildReport = perspectiveFilter => {
      const serviceRealiser = {
        objectId: "srv-3",
        objectName: "Händelsekö-brygga",
        objectType: "Service",
        calculatedAction: "Migrate",
        calculatedState: "Transition",
        calculationReasons: ["P2 (Okänd teknisk livscykelrisk): Okänd version på Apache Kafka."],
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
        technicalLifecycleRisk: "Okänd",
        edgeId: "e-srv3-itp",
        isInherited: false,
        inheritedFromCapabilityId: null,
        inheritedFromCapabilityName: null,
        criticality: "High",
        techDebt: "Medium",
        annualTcoSek: 320000,
        ownerTeamId: "team-1",
        ownerTeamName: "Plattformsteamet"
      };

      const capL5Child = extraL5Created
        ? [
            makeCapNode({
              id: "cap-vf-l5-extra",
              name: "Automatisk Sanktionskontroll",
              code: "VF-01.1.1.1.2",
              perspective: "Business",
              capabilityCategory: "Core",
              level: 5,
              parentId: "cap-vf-l4",
              isDraft: true,
              maturityNote: "Workshoputkast inför Q3",
              coverageStatus: "uncovered",
              timeDistribution: makeDistribution(0, 0, 0, 0, 0)
            })
          ]
        : [];

      const capL5 = makeCapNode({
        id: "cap-vf-l5",
        name: "Biometrisk Signering",
        code: "VF-01.1.1.1.1",
        perspective: "Business",
        capabilityCategory: "Core",
        level: 5,
        parentId: "cap-vf-l4",
        maturityNote: "Mål 5 kräver FIDO2",
        directRealiserCount: 1,
        totalRealiserCount: 1
      });
      const capL4 = makeCapNode({
        id: "cap-vf-l4",
        name: "Identitetsverifiering",
        code: "VF-01.1.1.1",
        perspective: "Business",
        capabilityCategory: "Core",
        level: 4,
        parentId: "cap-vf-l3",
        maturityNote: "Hög säkerhetskritikalitet",
        children: [capL5, ...capL5Child]
      });
      const capL3 = makeCapNode({
        id: "cap-vf-l3",
        name: "Kundkontroll & KYC",
        code: "VF-01.1.1",
        perspective: "Business",
        capabilityCategory: "Core",
        level: 3,
        parentId: "cap-vf-l2",
        children: [capL4]
      });
      const capL2 = makeCapNode({
        id: "cap-vf-l2",
        name: "Beslutskedja",
        code: "VF-01.1",
        perspective: "Business",
        capabilityCategory: "Core",
        level: 2,
        parentId: "cap-vf-l1",
        children: [capL3]
      });
      const capL1 = makeCapNode({
        id: "cap-vf-l1",
        name: "Kundlivscykel",
        code: "VF-01",
        perspective: "Business",
        capabilityCategory: "Core",
        level: 1,
        parentId: null,
        children: [capL2]
      });

      const capItp1 = makeCapNode({
        id: "cap-itp-1",
        name: "Händelsestyrd Plattformsbuss",
        code: "ITP-01",
        perspective: "Platform",
        capabilityCategory: "Supporting",
        level: 1,
        parentId: null,
        isDraft: true,
        coverageStatus: "phase_out_risk",
        directRealiserCount: 1,
        totalRealiserCount: 1,
        realisers: [serviceRealiser],
        unmappedFindings: findingsState,
        timeDistribution: makeDistribution(0, 0, 1, 0, 0)
      });

      const vfFlat = [capL1, capL2, capL3, capL4, capL5, ...capL5Child];
      const itpFlat = [capItp1];
      const visibleFlat =
        perspectiveFilter === "Platform"
          ? itpFlat
          : perspectiveFilter === "Business"
          ? vfFlat
          : [...vfFlat, ...itpFlat];
      const visibleRoots =
        perspectiveFilter === "Platform"
          ? [capItp1]
          : perspectiveFilter === "Business"
          ? [capL1]
          : [capL1, capItp1];

      return {
        generatedAt: "2026-12-30T12:00:00Z",
        totalCapabilities: visibleFlat.length,
        businessCapabilitiesCount: vfFlat.length,
        platformCapabilitiesCount: itpFlat.length,
        draftCount: visibleFlat.filter(c => c.isDraft).length,
        unmappedFindingsCount: findingsState.length,
        coveredCount: visibleFlat.filter(c => c.coverageStatus === "covered").length,
        phaseOutRiskCount: visibleFlat.filter(c => c.coverageStatus === "phase_out_risk").length,
        uncoveredCount: visibleFlat.filter(c => c.coverageStatus === "uncovered").length,
        overriddenObjectsCount: 0,
        consolidationCandidatesCount: 0,
        overallTimeDistribution: makeDistribution(1, 0, 1, 0, 0),
        roots: visibleRoots,
        flatCapabilities: visibleFlat
      };
    };

    const graphNodes = [
      { id: "dom-1", type: "Produktomrade", name: "Betalning", description: "" },
      { id: "team-1", type: "Team", name: "Plattformsteamet", description: "", teamType: "Platform" },
      { id: "person-1", type: "Person", name: "Kim Exempel", description: "" },
      { id: "srv-3", type: "Service", name: "Händelsekö-brygga", description: "" }
    ];

    const harness = await createUiHarness({
      fetchHandler: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url.includes("/api/scenarios")) return jsonResponse([]);
        if (url.includes("/api/graph/nodes")) return jsonResponse(graphNodes);
        if (url.includes("/api/graph/edges")) return jsonResponse([]);
        if (url.includes("/api/capabilities/map")) {
          mapQueries.push(url);
          const parsed = new URL(url, "http://localhost");
          const persp = parsed.searchParams.get("perspective");
          return jsonResponse(buildReport(persp));
        }
        if (url.endsWith("/api/capabilities") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          createPayloads.push(body);
          extraL5Created = true;
          return jsonResponse({ capability: { id: "cap-vf-l5-extra", level: 5, ...body } }, 201);
        }
        if (url.includes("/unmapped-findings") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          findingPosts.push({ url, body });
          findingsState = [
            ...findingsState,
            {
              id: "find-itp-2",
              capabilityId: "cap-itp-1",
              unmappedSourceName: body.unmappedSourceName,
              note: body.note ?? null,
              isInherited: false,
              inheritedFromCapabilityId: null,
              inheritedFromCapabilityName: null
            }
          ];
          return jsonResponse({ finding: findingsState[findingsState.length - 1] }, 201);
        }
        if (url.includes("/unmapped-findings/") && method === "DELETE") {
          findingDeletes.push(url);
          const delId = url.split("/unmapped-findings/")[1];
          findingsState = findingsState.filter(f => f.id !== delId);
          return jsonResponse({ success: true, deletedId: delId });
        }
        return jsonResponse({ error: `Unhandled ${method} ${url}` }, 404);
      },
      renderElement: async React => {
        const ctxMod = await viteServer.ssrLoadModule("/src/apm-lens/ApmGraphContext.tsx");
        const capMod = await viteServer.ssrLoadModule("/src/apm-lens/capabilities/CapabilityMapView.tsx");
        return React.createElement(ctxMod.ApmGraphProvider, null, React.createElement(capMod.CapabilityMapView));
      }
    });

    try {
      await harness.render();
      await harness.wait(
        () => harness.container.textContent?.includes("Biometrisk Signering"),
        "L5 capability Biometrisk Signering rendered in recursive tree"
      );

      const initialText = harness.container.textContent || "";
      assert.equal(initialText.includes("Totalt L1–L5"), true, "KPI label must dynamically show L1–L5");
      assert.equal(initialText.includes("Identitetsverifiering"), true, "L4 capability rendered");
      assert.equal(initialText.includes("Biometrisk Signering"), true, "L5 capability rendered");
      assert.equal(initialText.includes("VF-01.1.1.1.1"), true, "Capability code badge rendered");
      assert.equal(initialText.includes("Utkast"), true, "Draft badge rendered on isDraft=true ITP node");
      assert.equal(initialText.includes("1 workshopfynd"), true, "Unmapped findings count badge rendered");

      // Expand / collapse subtree at L2 Beslutskedja
      const collapseL2Btn = harness.container.querySelector('button[aria-label="Fäll ihop Beslutskedja"]');
      assert.ok(collapseL2Btn, "Collapse button must exist on node with children");
      await harness.click(collapseL2Btn);
      assert.equal(
        (harness.container.textContent || "").includes("Biometrisk Signering"),
        false,
        "Collapsing L2 subtree hides deeper L3..L5 descendants"
      );
      const expandL2Btn = harness.container.querySelector('button[aria-label="Expandera Beslutskedja"]');
      assert.ok(expandL2Btn, "Expand button must restore collapsed subtree");
      await harness.click(expandL2Btn);
      assert.equal((harness.container.textContent || "").includes("Biometrisk Signering"), true);

      // VF / ITP perspective switch -> triggers ?perspective=Platform
      const itpSwitchBtn = harness.container.querySelector('button[aria-label="Visa plattformsförmågor (ITP)"]');
      assert.ok(itpSwitchBtn, "ITP perspective switcher button must exist");
      await harness.click(itpSwitchBtn);
      await harness.wait(
        () => mapQueries.some(q => q.includes("perspective=Platform")),
        "perspective=Platform refetch"
      );

      // Verify Okänd risk badge on Service realiser + unmapped workshop finding CRUD on ITP node
      const itpCard = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Händelsestyrd Plattformsbuss")
      );
      assert.ok(itpCard);
      await harness.click(itpCard);
      await harness.wait(
        () =>
          (harness.container.textContent || "").includes("Legacy Message Relay") &&
          (harness.container.textContent || "").includes("Okänd"),
        "Unmapped finding and Okänd lifecycle badge rendered in inspector"
      );

      const findingSourceInput = harness.container.querySelector(
        'input[aria-label="Omappat system- eller tjänstenamn"]'
      );
      const findingNoteInput = harness.container.querySelector(
        'input[aria-label="Anteckning för workshopfynd"]'
      );
      assert.ok(findingSourceInput);
      assert.ok(findingNoteInput);
      await harness.changeValue(findingSourceInput, "Okänd FTP-sluss");
      await harness.changeValue(findingNoteInput, "Identifierad i arkitekturworkshop");

      const addFindingBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Registrera workshopfynd")
      );
      assert.ok(addFindingBtn);
      await harness.click(addFindingBtn);
      await harness.wait(
        () =>
          findingPosts.length === 1 &&
          (harness.container.textContent || "").includes("Okänd FTP-sluss"),
        "New unmapped finding saved and rendered"
      );
      assert.equal(findingPosts[0].body.unmappedSourceName, "Okänd FTP-sluss");

      const removeFindingBtn = harness.container.querySelector(
        'button[aria-label="Ta bort workshopfynd Legacy Message Relay"]'
      );
      assert.ok(removeFindingBtn);
      await harness.click(removeFindingBtn);
      await harness.wait(() => findingDeletes.length === 1, "Unmapped finding removed");

      // Switch back to Alla perspektiv and create L5 under L4 with code, category, isDraft & maturityNote
      const allPerspBtn = harness.container.querySelector('button[aria-label="Visa alla perspektiv"]');
      assert.ok(allPerspBtn);
      await harness.click(allPerspBtn);
      await harness.wait(
        () => harness.container.textContent?.includes("Identitetsverifiering"),
        "L4 Identitetsverifiering visible again"
      );

      const addUnderL4Btn = harness.container.querySelector(
        'button[aria-label="Skapa underförmåga till Identitetsverifiering"]'
      );
      assert.ok(addUnderL4Btn, "Must allow creating subcapability under L4");
      await harness.click(addUnderL4Btn);

      const nameInput = harness.container.querySelector('input[aria-label="Förmågenamn"]');
      const codeInput = harness.container.querySelector('input[aria-label="Domänkod"]');
      const perspSelect = harness.container.querySelector('select[aria-label="Kartperspektiv"]');
      const catSelect = harness.container.querySelector('select[aria-label="Verksamhetskategori"]');
      const draftCheckbox = harness.container.querySelector('input[aria-label="Utkastförmåga"]');
      const matNoteTextarea = harness.container.querySelector('textarea[aria-label="Mognadsmotivering"]');
      assert.ok(nameInput && codeInput && perspSelect && catSelect && draftCheckbox && matNoteTextarea);

      await harness.changeValue(nameInput, "Automatisk Sanktionskontroll");
      await harness.changeValue(codeInput, "VF-01.1.1.1.2");
      await harness.changeValue(perspSelect, "Business");
      await harness.changeValue(catSelect, "Core");
      await harness.click(draftCheckbox);
      await harness.changeValue(matNoteTextarea, "Workshoputkast inför Q3");

      const createBtn = Array.from(harness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Skapa förmåga")
      );
      assert.ok(createBtn);
      await harness.click(createBtn);
      await harness.wait(
        () =>
          createPayloads.length === 1 &&
          (harness.container.textContent || "").includes("Automatisk Sanktionskontroll"),
        "L5 subcapability created under L4"
      );
      assert.equal(createPayloads[0].parentId, "cap-vf-l4");
      assert.equal(createPayloads[0].code, "VF-01.1.1.1.2");
      assert.equal(createPayloads[0].perspective, "Business");
      assert.equal(createPayloads[0].capabilityCategory, "Core");
      assert.equal(createPayloads[0].isDraft, true);
      assert.equal(createPayloads[0].maturityNote, "Workshoputkast inför Q3");
    } finally {
      await harness.cleanup();
    }
  });

  it("visar Information-träd med ärvd effektiv skyddsklass och trevärdesväljare (Ja | Nej | Ej bedömt) som bevarar explicit null i DataClassificationView och ObjectDetailDrawer", async () => {
    const nodeUpdateEvents = [];
    const drawerSavePayloads = [];

    let graphNodes = [
      {
        id: "person-1",
        type: "Person",
        name: "Sam Ägare",
        description: "Informationsägare"
      },
      {
        id: "info-dom-1",
        type: "Information",
        name: "Kundinformationsdomän",
        description: "Domän för kundregister",
        domain: "Kunddata",
        security: "Confidential",
        confidentiality: "K3",
        dataOwnerPersonId: "person-1",
        gdpr: true,
        article9Sensitive: null,
        nis2Scope: false,
        hasFreeTextFields: null,
        encryptionAtRest: true,
        encryptionInTransit: null,
        auditLoggingRequired: null
      },
      {
        id: "info-child-1",
        type: "Information",
        name: "Kundengagemangsmängd",
        description: "Underordnad informationsmängd",
        parentInformationId: "info-dom-1",
        domain: "Kunddata",
        dataOwnerPersonId: "person-1",
        gdpr: null,
        article9Sensitive: null,
        nis2Scope: false,
        hasFreeTextFields: true,
        encryptionAtRest: null,
        encryptionInTransit: null,
        auditLoggingRequired: null
      },
      {
        id: "app-1",
        type: "Applikation",
        name: "Kundhanterare",
        description: ""
      }
    ];
    const graphEdges = [
      { id: "e-info-child", sourceId: "info-child-1", targetId: "info-dom-1", type: "CHILD_OF" },
      { id: "e-handles", sourceId: "app-1", targetId: "info-child-1", type: "HANDLES" }
    ];

    const classificationHarness = await createUiHarness({
      fetchHandler: async () => jsonResponse([]),
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/DataClassificationView.tsx");
        const onUpdateNode = updated => {
          nodeUpdateEvents.push(updated);
          graphNodes = graphNodes.map(n => (n.id === updated.id ? { ...n, ...updated } : n));
        };
        return React.createElement(mod.DataClassificationView, {
          nodes: graphNodes,
          edges: graphEdges,
          onUpdateNode
        });
      }
    });

    try {
      await classificationHarness.render();
      await classificationHarness.wait(
        () => (classificationHarness.container.textContent || "").includes("Kundengagemangsmängd"),
        "DataClassificationView rendered hierarchy"
      );

      const text = classificationHarness.container.textContent || "";
      assert.equal(text.includes("Kundinformationsdomän"), true);
      assert.equal(text.includes("Kundengagemangsmängd"), true);
      assert.equal(text.includes("L1"), true, "Hierarchy level L1 visible");
      assert.equal(text.includes("L2"), true, "Hierarchy level L2 visible");
      assert.equal(text.includes("Confidential"), true, "Inherited effective Confidential visible");

      const gdprSelect = classificationHarness.container.querySelector(
        'select[aria-label="Personuppgifter (GDPR) för Kundengagemangsmängd"]'
      );
      const art9Select = classificationHarness.container.querySelector(
        'select[aria-label="Artikel 9 (Känslig) för Kundengagemangsmängd"]'
      );
      const encSelect = classificationHarness.container.querySelector(
        'select[aria-label="Kryptering i vila för Kundengagemangsmängd"]'
      );
      assert.ok(gdprSelect && art9Select && encSelect, "Tri-state selects must replace binary controls");
      assert.equal(gdprSelect.value, "null", "null must initialize to 'Ej bedömt' ('null'), never false");
      assert.equal(art9Select.value, "null");
      assert.equal(encSelect.value, "null");

      await classificationHarness.changeValue(gdprSelect, "true");
      await classificationHarness.changeValue(gdprSelect, "false");
      await classificationHarness.changeValue(gdprSelect, "null");

      assert.equal(nodeUpdateEvents.length, 3);
      assert.equal(nodeUpdateEvents[0].gdpr, true);
      assert.equal(nodeUpdateEvents[1].gdpr, false);
      assert.equal(nodeUpdateEvents[2].gdpr, null, "Resetting to Ej bedömt must emit explicit null");
    } finally {
      await classificationHarness.cleanup();
    }

    // ObjectDetailDrawer for Information preserves all 7 tri-state flags & saves explicit null
    const drawerHarness = await createUiHarness({
      fetchHandler: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url.includes("/api/explorer/objects/Information/info-child-1") && method === "GET") {
          return jsonResponse({
            id: "info-child-1",
            type: "Information",
            typeLabel: "Information",
            name: "Kundengagemangsmängd",
            description: "Underordnad informationsmängd",
            derivedSecurity: null,
            relationGroups: [],
            sections: [
              {
                section: "Grunddata",
                attributes: [
                  {
                    fieldName: "parentInformationId",
                    label: "Överordnad informationsdomän",
                    section: "Grunddata",
                    valueType: "reference",
                    rawValue: "info-dom-1",
                    displayValue: "Kundinformationsdomän",
                    isEmpty: false,
                    helpText: ""
                  }
                ]
              },
              {
                section: "Bedömning och klassificering",
                attributes: [
                  {
                    fieldName: "gdpr",
                    label: "Personuppgifter (GDPR)",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: true,
                    displayValue: "Ja",
                    isEmpty: false,
                    helpText: ""
                  },
                  {
                    fieldName: "article9Sensitive",
                    label: "Känsliga PII (Art. 9)",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: null,
                    displayValue: "Ej bedömt",
                    isEmpty: true,
                    helpText: ""
                  },
                  {
                    fieldName: "nis2Scope",
                    label: "NIS2-omfattning",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: false,
                    displayValue: "Nej",
                    isEmpty: false,
                    helpText: ""
                  },
                  {
                    fieldName: "hasFreeTextFields",
                    label: "Fritextfält",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: true,
                    displayValue: "Ja",
                    isEmpty: false,
                    helpText: ""
                  },
                  {
                    fieldName: "encryptionAtRest",
                    label: "Kryptering i vila",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: null,
                    displayValue: "Ej bedömt",
                    isEmpty: true,
                    helpText: ""
                  },
                  {
                    fieldName: "encryptionInTransit",
                    label: "Kryptering under överföring",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: null,
                    displayValue: "Ej bedömt",
                    isEmpty: true,
                    helpText: ""
                  },
                  {
                    fieldName: "auditLoggingRequired",
                    label: "Revisionsloggning krävs",
                    section: "Bedömning och klassificering",
                    valueType: "boolean",
                    rawValue: null,
                    displayValue: "Ej bedömt",
                    isEmpty: true,
                    helpText: ""
                  }
                ]
              }
            ]
          });
        }
        if (url.endsWith("/api/graph/nodes") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          drawerSavePayloads.push(body);
          return jsonResponse({ success: true, node: body });
        }
        return jsonResponse({ error: `Unhandled ${method} ${url}` }, 404);
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/explorer/ObjectDetailDrawer.tsx");
        return React.createElement(mod.ObjectDetailDrawer, {
          objectType: "Information",
          objectId: "info-child-1",
          nodes: graphNodes,
          onClose: () => {}
        });
      }
    });

    try {
      await drawerHarness.render();
      await drawerHarness.wait(
        () => (drawerHarness.container.textContent || "").includes("Redigera fält"),
        "ObjectDetailDrawer loaded Information object"
      );

      const editBtn = Array.from(drawerHarness.container.querySelectorAll("button")).find(b =>
        b.textContent?.includes("Redigera fält")
      );
      assert.ok(editBtn);
      await drawerHarness.click(editBtn);

      const drawerGdpr = drawerHarness.container.querySelector('select[aria-label="Personuppgifter (GDPR)"]');
      const drawerEncAtRest = drawerHarness.container.querySelector('select[aria-label="Kryptering i vila"]');
      const drawerAudit = drawerHarness.container.querySelector('select[aria-label="Revisionsloggning krävs"]');
      assert.ok(drawerGdpr && drawerEncAtRest && drawerAudit, "All 7 tri-state fields must be editable in drawer");

      await drawerHarness.changeValue(drawerGdpr, "");
      await drawerHarness.changeValue(drawerEncAtRest, "true");

      const form = drawerGdpr.closest("form");
      assert.ok(form);
      await drawerHarness.submitForm(form);
      await drawerHarness.wait(() => drawerSavePayloads.length === 1, "Drawer saved Information node");

      assert.equal(drawerSavePayloads[0].gdpr, null, "Clearing boolean on Information in ObjectDetailDrawer sends null");
      assert.equal(drawerSavePayloads[0].encryptionAtRest, true);
    } finally {
      await drawerHarness.cleanup();
    }
  });

  it("visar risknivån Okänd med tydlig badge och stöder versionsbindning/redigering för både Applikation och Service", async () => {
    const bindingPosts = [];
    let serviceBound = false;

    const buildHorizon = () => {
      const boundDetails = serviceBound
        ? [
            {
              componentId: "comp-kafka",
              componentName: "Apache Kafka",
              versionId: "cver-kafka-39",
              versionLabel: "3.9.0",
              eolDate: "2027-06-01",
              daysToEol: 518,
              riskLevel: "Inom 24 mån"
            }
          ]
        : [
            {
              componentId: "comp-kafka",
              componentName: "Apache Kafka",
              versionLabel: "Okänd version",
              riskLevel: "Okänd"
            }
          ];

      return {
        generatedAt: "2026-12-30T12:00:00Z",
        appEvaluations: [
          {
            objectId: "app-1",
            objectName: "Kundportal",
            objectType: "Applikation",
            appId: "app-1",
            appName: "Kundportal",
            timeAction: "Invest",
            criticality: "Critical",
            riskLevel: "Aktivt stöd",
            riskRank: 6,
            governingComponent: "PostgreSQL",
            governingVersion: "16.4",
            governingEolDate: "2028-11-14",
            timeMismatchWarning: false,
            details: []
          },
          {
            objectId: "srv-3",
            objectName: "Händelsekö-brygga",
            objectType: "Service",
            appId: "srv-3",
            appName: "Händelsekö-brygga",
            timeAction: "Migrate",
            criticality: "High",
            riskLevel: serviceBound ? "Inom 24 mån" : "Okänd",
            riskRank: serviceBound ? 5 : 3,
            governingComponent: "Apache Kafka",
            governingVersion: serviceBound ? "3.9.0" : "Okänd version",
            governingEolDate: serviceBound ? "2027-06-01" : undefined,
            timeMismatchWarning: false,
            details: boundDetails
          }
        ],
        alreadyExpired: [],
        quarters: [],
        unknownVersionGaps: serviceBound
          ? []
          : [
              {
                objectId: "srv-3",
                objectName: "Händelsekö-brygga",
                objectType: "Service",
                appId: "srv-3",
                appName: "Händelsekö-brygga",
                componentId: "comp-kafka",
                componentName: "Apache Kafka"
              }
            ],
        timeToReview: [],
        versions: [
          {
            id: "cver-kafka-39",
            componentId: "comp-kafka",
            componentName: "Apache Kafka",
            eolProductSlug: "apache-kafka",
            versionCycle: "3.9",
            fullVersion: "3.9.0",
            eolDate: "2027-06-01",
            lts: false,
            source: "endoflife.date",
            lastSyncedAt: "2026-12-29T12:00:00Z"
          }
        ],
        bindings: serviceBound
          ? [
              {
                id: "bind-srv3-kafka",
                objectId: "srv-3",
                appId: "srv-3",
                objectType: "Service",
                componentId: "comp-kafka",
                versionId: "cver-kafka-39"
              }
            ]
          : []
      };
    };

    const horizonHarness = await createUiHarness({
      fetchHandler: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url.includes("/api/ingest/version-presets")) return jsonResponse({ presets: {} });
        if (url.includes("/api/lifecycle/horizon")) return jsonResponse(buildHorizon());
        if (url.includes("/api/lifecycle/bindings") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          bindingPosts.push(body);
          serviceBound = true;
          return jsonResponse({ id: "bind-srv3-kafka", ...body }, 200);
        }
        return jsonResponse({ error: `Unhandled ${method} ${url}` }, 404);
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/LifecycleHorizonView.tsx");
        return React.createElement(mod.LifecycleHorizonView, {});
      }
    });

    try {
      await horizonHarness.render();
      await horizonHarness.wait(
        () => (horizonHarness.container.textContent || "").includes("Händelsekö-brygga"),
        "LifecycleHorizonView loaded Service evaluation and gap"
      );

      const text = horizonHarness.container.textContent || "";
      assert.equal(text.includes("Service"), true, "Service badge visible in LifecycleHorizonView");
      assert.equal(text.includes("Okänd"), true, "Okänd lifecycle risk badge visible");

      const gapSelect = horizonHarness.container.querySelector(
        'select[aria-label="Välj version för Händelsekö-brygga på Apache Kafka"]'
      );
      assert.ok(gapSelect);
      await horizonHarness.changeValue(gapSelect, "cver-kafka-39");

      await horizonHarness.wait(() => bindingPosts.length === 1, "Service version binding saved");
      assert.equal(bindingPosts[0].objectId, "srv-3");
      assert.equal(bindingPosts[0].objectType, "Service");
      assert.equal(bindingPosts[0].componentId, "comp-kafka");
      assert.equal(bindingPosts[0].versionId, "cver-kafka-39");
    } finally {
      await horizonHarness.cleanup();
    }

    // ComponentObsolescenceView supports UNKNOWN / Okänd status + Service affected object
    const obsPosts = [];
    const obsHarness = await createUiHarness({
      fetchHandler: async (input, init) => {
        const url = String(input);
        const method = init?.method || "GET";
        if (url.includes("/api/portfolio/obsolescence") && method === "GET") {
          return jsonResponse([
            {
              id: "obs-kafka-unknown",
              name: "Apache Kafka (okänd körd version)",
              category: "Runtime",
              version: "Okänd",
              eolDate: "Okänd",
              status: "UNKNOWN",
              affectedSystems: [{ id: "srv-3", name: "Händelsekö-brygga", type: "Service" }],
              suggestedUpgrade: "Verifiera körd Kafka-version via manifest eller bindning."
            }
          ]);
        }
        if (url.includes("/api/portfolio/obsolescence") && method === "POST") {
          const body = JSON.parse(String(init?.body || "{}"));
          obsPosts.push(body);
          return jsonResponse(body);
        }
        return jsonResponse({ error: `Unhandled ${method} ${url}` }, 404);
      },
      renderElement: async React => {
        const mod = await viteServer.ssrLoadModule("/src/apm-lens/ComponentObsolescenceView.tsx");
        return React.createElement(mod.ComponentObsolescenceView);
      }
    });

    try {
      await obsHarness.render();
      await obsHarness.wait(
        () => (obsHarness.container.textContent || "").includes("Händelsekö-brygga"),
        "ComponentObsolescenceView rendered Service with UNKNOWN status"
      );

      const obsText = obsHarness.container.textContent || "";
      assert.equal(obsText.includes("Okänd"), true, "Okänd badge/label visible in ComponentObsolescenceView");
      assert.equal(obsText.includes("Service"), true, "Service object type visible in ComponentObsolescenceView");
      const statusSelect = obsHarness.container.querySelector(
        'select[aria-label="Livscykelstatus för Apache Kafka (okänd körd version)"]'
      );
      assert.ok(statusSelect, "Status select must have Okänd option");
      assert.equal(statusSelect.value, "UNKNOWN");
    } finally {
      await obsHarness.cleanup();
    }
  });
});
