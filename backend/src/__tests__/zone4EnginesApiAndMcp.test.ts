import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import type {
  CustomRequirementRecord,
  DecisionRecord,
  DocumentLinkRecord,
  InformationHierarchyNodeDto,
  InitiativeRecord,
  InitiativeStepRecord,
  ProcurementRecord,
  RequirementLibraryVersion
} from "../../../shared";
import { createAppBundle } from "../app";
import {
  createPgDatabase,
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase,
  type SqlDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";

async function apiJson<T>(
  baseUrl: string,
  method: string,
  urlPath: string,
  token: string,
  body?: unknown
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, data: parsed as T };
}

async function mcpTool<T>(
  baseUrl: string,
  mcpApiKey: string,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ status: number; result?: T; rawText?: string; error?: { code: number; message: string } }> {
  const res = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${mcpApiKey}`
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: `mcp-${name}-${Date.now()}`,
      method: "tools/call",
      params: { name, arguments: args }
    })
  });
  const body = (await res.json()) as {
    result?: { content?: Array<{ type: string; text: string }> };
    error?: { code: number; message: string };
  };
  const rawText = body.result?.content?.[0]?.text;
  let parsed: unknown = body.result;
  if (typeof rawText === "string") {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }
  return { status: res.status, result: parsed as T, rawText, error: body.error };
}

async function runZone4EnginesApiAndMcpSuite(sqlDb: SqlDatabase): Promise<void> {
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const sessionSecret = "m32-test-session-secret-0123456789abcdef0123";
  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "m32-shared-password",
    rootAdminEmails: ["alex.m32@example.org"],
    sessionSecret
  });

  const server = await new Promise<import("http").Server>((resolve) => {
    const s = bundle.app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const oidcUser = {
      name: "Alex M32 Arkitekt",
      email: "alex.m32@example.org",
      authMethod: "oidc" as const
    };
    const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
    await createRepositories(sqlDb).session.createSession(
      token,
      oidcUser,
      new Date(Date.now() + 3_600_000).toISOString()
    );

    const mcpTokenMint = await apiJson<{ token: string }>(
      baseUrl,
      "POST",
      "/api/auth/mcp-token",
      token,
      { ttlMinutes: 60 }
    );
    assert.equal(mcpTokenMint.status, 200);
    const mcpToken = mcpTokenMint.data.token;

    // -----------------------------------------------------------------------
    // 1. Unified Decision CRUD, Multi-Object objectLinks, Recommendation vs
    //    Decision, Candidate Promotion, and Reopen Impact Reversion
    // -----------------------------------------------------------------------
    const badRefDecision = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/decisions",
      token,
      {
        id: "dec-bad-ref",
        title: "Ogiltigt referensbeslut",
        question: "Får ej ha två referenser",
        decisionScope: "Architecture",
        options: [
          { id: "opt-ref-a", name: "Ref A", isReference: true },
          { id: "opt-ref-b", name: "Ref B", isReference: true }
        ]
      }
    );
    assert.equal(badRefDecision.status, 400);

    const createArchDec = await apiJson<{
      decision: DecisionRecord;
      concentrationWarnings: Array<{ kind: string; sharedEntityName: string }>;
    }>(baseUrl, "POST", "/api/decisions", token, {
      id: "dec-arch-test-1",
      title: "Arkitekturval integrationsplattform",
      question: "Vilken kombinerad SaaS + integrationskomponent ska användas?",
      decisionScope: "Architecture",
      options: [
        {
          id: "opt-arch-a",
          name: "Alternativ A (Stripe + Gateway)",
          deliveryForm: "SaaS",
          isRecommended: true,
          vendorId: "vendor-cand-1",
          targetObjectId: "prod-cand-1",
          objectLinks: [
            { objectId: "prod-cand-1", objectType: "Produkt", roleNote: "SaaS-kärna" },
            { objectId: "comp-1", objectType: "Komponent", roleNote: "Händelsebuss" }
          ]
        },
        {
          id: "opt-arch-b",
          name: "Alternativ B (MuleSoft)",
          deliveryForm: "SaaS",
          vendorId: "vendor-cand-2",
          targetObjectId: "prod-cand-2",
          objectLinks: [
            { objectId: "prod-cand-2", objectType: "Produkt", roleNote: "Integrationssvit" }
          ]
        }
      ]
    });
    assert.equal(createArchDec.status, 200);
    assert.equal(createArchDec.data.decision.status, "Utredning");
    assert.equal(createArchDec.data.decision.decidedOptionId, undefined);
    assert.equal(createArchDec.data.decision.options[0]?.isRecommended, true);
    assert.equal(createArchDec.data.decision.options[0]?.objectLinks?.length, 2);
    // Both Stripe (vendor-cand-1) and MuleSoft (vendor-cand-2) share infraOwner vendor-5
    assert.ok(
      createArchDec.data.concentrationWarnings.some(
        (w) => w.kind === "Delad infrastrukturägare" && w.sharedEntityName.includes("Nordic Sovereign")
      )
    );

    const listDecs = await apiJson<{ decisions: DecisionRecord[] }>(
      baseUrl,
      "GET",
      "/api/decisions?scope=Architecture",
      token
    );
    assert.equal(listDecs.status, 200);
    assert.ok(listDecs.data.decisions.some((d) => d.id === "dec-arch-test-1"));

    const mcpDecs = await mcpTool<{ decisions: DecisionRecord[] }>(
      baseUrl,
      mcpToken,
      "list_decisions",
      { scope: "Architecture" }
    );
    assert.equal(mcpDecs.status, 200);
    assert.ok(mcpDecs.result?.decisions?.some((d) => d.id === "dec-arch-test-1"));

    const mcpGetDec = await mcpTool<{ decision: DecisionRecord; linkedInitiativeIds: string[] }>(
      baseUrl,
      mcpToken,
      "get_decision",
      { id: "dec-arch-test-1" }
    );
    assert.equal(mcpGetDec.status, 200);
    assert.equal(mcpGetDec.result?.decision?.id, "dec-arch-test-1");

    // -----------------------------------------------------------------------
    // 2. Strict scopeAnchorIds, Conditional Impacts, Decide + Reopen Reversion
    // -----------------------------------------------------------------------
    const badAnchorInit = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/initiatives",
      token,
      {
        id: "init-bad-anchor",
        name: "Felaktigt ankarinitiativ",
        level: "Slag",
        description: "Testar att Applikation avvisas som scopeAnchor",
        scopeAnchorIds: ["app-1"]
      }
    );
    assert.equal(badAnchorInit.status, 400);

    const initStepA = await apiJson<InitiativeRecord>(
      baseUrl,
      "POST",
      "/api/initiatives",
      token,
      {
        id: "init-m32-a",
        name: "M3.2 Steg- & Beslutsinitiativ A",
        level: "Slag",
        description: "Verifierar villkorad påverkan och stegbundna hotspots",
        effectGoals: "Minska beroende av manuell fakturamatchning med 60%",
        startQuarter: "2026-Q1",
        endQuarter: "2026-Q4",
        scopeAnchorIds: ["cap-12", "info-2"],
        options: [
          {
            id: "opt-m32-a1",
            name: "Spår A1 – CloudPay",
            deliveryForm: "SaaS",
            summary: "Nytt SaaS-spår",
            estimatedTcoSekPerYear: 450,
            estimatedMonths: 4,
            isRecommended: true
          },
          {
            id: "opt-m32-a2",
            name: "Spår A2 – Egen modul",
            deliveryForm: "Egen drift",
            summary: "Intern vidareutveckling",
            estimatedTcoSekPerYear: 620,
            estimatedMonths: 6
          }
        ]
      }
    );
    assert.equal(initStepA.status, 200);
    assert.equal(initStepA.data.effectGoals, "Minska beroende av manuell fakturamatchning med 60%");
    const primaryDecIdA = initStepA.data.primaryDecisionId!;
    assert.ok(primaryDecIdA);

    // Add two conditional impacts on init-m32-a tied to opt-m32-a1 and opt-m32-a2
    const condImp1 = await apiJson<{ impact: { id: string } }>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-a/impacts",
      token,
      {
        id: "imp-m32-cond-1",
        objectId: "app-2",
        objectName: "Payment Broker Gateway",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Integration"],
        optionIds: ["opt-m32-a1"]
      }
    );
    assert.equal(condImp1.status, 200);

    const condImp2 = await apiJson<{ impact: { id: string } }>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-a/impacts",
      token,
      {
        id: "imp-m32-cond-2",
        objectId: "app-6",
        objectName: "Identity Provider Broker",
        objectType: "Applikation",
        changeType: "Förändras",
        changeCategories: ["Konfiguration"],
        optionIds: ["opt-m32-a2"]
      }
    );
    assert.equal(condImp2.status, 200);

    // Check derived impact lages before decision: both Villkorad
    const initViewBeforeDecide = await apiJson<{
      initiative: InitiativeRecord;
      derivedImpacts: Array<{ id: string; lage: string }>;
    }>(baseUrl, "GET", "/api/initiatives/init-m32-a", token);
    assert.equal(initViewBeforeDecide.status, 200);
    assert.equal(
      initViewBeforeDecide.data.derivedImpacts.find((d) => d.id === "imp-m32-cond-1")?.lage,
      "Villkorad"
    );
    assert.equal(
      initViewBeforeDecide.data.derivedImpacts.find((d) => d.id === "imp-m32-cond-2")?.lage,
      "Villkorad"
    );

    // Decide primaryDecIdA -> opt-m32-a1 becomes Gäller, opt-m32-a2 becomes Bortvald
    const decideInitA = await apiJson<{ decision: DecisionRecord }>(
      baseUrl,
      "POST",
      `/api/decisions/${primaryDecIdA}/decide`,
      token,
      {
        optionId: "opt-m32-a1",
        decidedBy: "Arkitekturrådet",
        rationale: "Bäst TCO och snabbast genomförande"
      }
    );
    assert.equal(decideInitA.status, 200);
    assert.equal(decideInitA.data.decision.status, "Beslutat");
    assert.equal(decideInitA.data.decision.decidedOptionId, "opt-m32-a1");

    const initViewAfterDecide = await apiJson<{
      initiative: InitiativeRecord;
      derivedImpacts: Array<{ id: string; lage: string }>;
    }>(baseUrl, "GET", "/api/initiatives/init-m32-a", token);
    assert.equal(
      initViewAfterDecide.data.derivedImpacts.find((d) => d.id === "imp-m32-cond-1")?.lage,
      "Gäller"
    );
    assert.equal(
      initViewAfterDecide.data.derivedImpacts.find((d) => d.id === "imp-m32-cond-2")?.lage,
      "Bortvald"
    );

    // Reopen primaryDecIdA -> clears decidedOptionId & selectedOptionId, reverts both to Villkorad!
    const reopenInitA = await apiJson<{ decision: DecisionRecord }>(
      baseUrl,
      "POST",
      `/api/decisions/${primaryDecIdA}/decide`,
      token,
      {
        status: "Utredning",
        reopen: true,
        rationale: "Ny kostnadsbild kräver omprövning"
      }
    );
    assert.equal(reopenInitA.status, 200);
    assert.equal(reopenInitA.data.decision.status, "Utredning");
    assert.equal(reopenInitA.data.decision.decidedOptionId, undefined);
    assert.equal(reopenInitA.data.decision.options.find((o) => o.id === "opt-m32-a1")?.isRecommended, true);

    const initViewAfterReopen = await apiJson<{
      initiative: InitiativeRecord;
      derivedImpacts: Array<{ id: string; lage: string }>;
    }>(baseUrl, "GET", "/api/initiatives/init-m32-a", token);
    assert.equal(initViewAfterReopen.data.initiative.selectedOptionId, undefined);
    assert.equal(
      initViewAfterReopen.data.derivedImpacts.find((d) => d.id === "imp-m32-cond-1")?.lage,
      "Villkorad"
    );
    assert.equal(
      initViewAfterReopen.data.derivedImpacts.find((d) => d.id === "imp-m32-cond-2")?.lage,
      "Villkorad"
    );

    // Decide Standalone dec-arch-test-1 -> verifies candidate promotion via objectLinks + targetObjectId
    const decideArch = await apiJson<{
      decision: DecisionRecord;
      promotedCandidateIds: string[];
    }>(baseUrl, "POST", "/api/decisions/dec-arch-test-1/decide", token, {
      optionId: "opt-arch-a",
      decidedBy: "Chefsarkitekt",
      rationale: "Stripe + Kafka valdes som målbild"
    });
    assert.equal(decideArch.status, 200);
    assert.ok(decideArch.data.promotedCandidateIds.includes("prod-cand-1"));
    assert.ok(decideArch.data.promotedCandidateIds.includes("vendor-cand-1"));

    // -----------------------------------------------------------------------
    // 3. Initiative Steps CRUD & Step-Scoped Hotspot Detection
    // -----------------------------------------------------------------------
    const badStepDates = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-a/steps",
      token,
      {
        id: "step-bad-date",
        title: "Ogiltigt datumintervall",
        startDate: "2026-08-01",
        targetDate: "2026-06-01"
      }
    );
    assert.equal(badStepDates.status, 400);

    const createStepA = await apiJson<InitiativeStepRecord>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-a/steps",
      token,
      {
        id: "step-m32-a1",
        sortOrder: 1,
        title: "Etapp 1: Gateway-förberedelse",
        status: "Planerad",
        startDate: "2026-02-01",
        targetDate: "2026-04-30",
        eaBoardPageId: "wf-page-1"
      }
    );
    assert.equal(createStepA.status, 200);
    assert.equal(createStepA.data.eaBoardPageId, "wf-page-1");

    // Create second long-running initiative init-m32-b (2026-Q1..2026-Q4) with non-overlapping step on app-2
    const createInitB = await apiJson<InitiativeRecord>(
      baseUrl,
      "POST",
      "/api/initiatives",
      token,
      {
        id: "init-m32-b",
        name: "M3.2 Steg-initiativ B",
        level: "Slag",
        description: "Skall ej ge falskt larm när steget ligger senare på året",
        startQuarter: "2026-Q1",
        endQuarter: "2026-Q4",
        scopeAnchorIds: []
      }
    );
    assert.equal(createInitB.status, 200);

    const createStepB = await apiJson<InitiativeStepRecord>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-b/steps",
      token,
      {
        id: "step-m32-b1",
        sortOrder: 1,
        title: "Etapp 2: Senare gateway-migration",
        status: "Planerad",
        startDate: "2026-09-01",
        targetDate: "2026-11-30"
      }
    );
    assert.equal(createStepB.status, 200);

    // Attach stepId to init-m32-a's impact on app-2 and create step-scoped impact on init-m32-b for app-2
    await apiJson(baseUrl, "POST", "/api/initiatives/init-m32-a/impacts", token, {
      id: "imp-m32-cond-1",
      objectId: "app-2",
      objectName: "Payment Broker Gateway",
      objectType: "Applikation",
      changeType: "Förändras",
      changeCategories: ["Integration"],
      stepId: "step-m32-a1",
      optionIds: ["opt-m32-a1"]
    });
    const impB = await apiJson(baseUrl, "POST", "/api/initiatives/init-m32-b/impacts", token, {
      id: "imp-m32-b-1",
      objectId: "app-2",
      objectName: "Payment Broker Gateway",
      objectType: "Applikation",
      changeType: "Förändras",
      changeCategories: ["Kontraktsändring"],
      stepId: "step-m32-b1"
    });
    assert.equal(impB.status, 200);

    const listStepsA = await apiJson<{ steps: InitiativeStepRecord[] }>(
      baseUrl,
      "GET",
      "/api/initiatives/init-m32-a/steps",
      token
    );
    assert.equal(listStepsA.status, 200);
    assert.equal(listStepsA.data.steps.length, 1);

    const mcpStepsA = await mcpTool<{ steps: InitiativeStepRecord[] }>(
      baseUrl,
      mcpToken,
      "list_initiative_steps",
      { initiativeId: "init-m32-a" }
    );
    assert.equal(mcpStepsA.status, 200);
    assert.equal(mcpStepsA.result?.steps?.length, 1);

    // Non-overlapping steps (Feb-Apr vs Sep-Nov) -> NO hotspot on app-2 between init-m32-a & init-m32-b!
    const hotspotsBeforeOverlap = await apiJson<{
      hotspots: Array<{
        objectId: string;
        initiatives: Array<{ initiativeId: string; stepId?: string; stepTitle?: string }>;
      }>;
    }>(baseUrl, "GET", "/api/initiatives/hotspots", token);
    assert.equal(hotspotsBeforeOverlap.status, 200);
    const app2HotspotBefore = hotspotsBeforeOverlap.data.hotspots.find((h) => h.objectId === "app-2");
    if (app2HotspotBefore) {
      const hasBothM32 =
        app2HotspotBefore.initiatives.some((i) => i.initiativeId === "init-m32-a") &&
        app2HotspotBefore.initiatives.some((i) => i.initiativeId === "init-m32-b");
      assert.equal(hasBothM32, false, "Disjoint initiative steps must NOT produce a conflict hotspot");
    }

    // Move step-m32-b1 to 2026-04-01..2026-06-30 -> now OVERLAPS with step-m32-a1 (Feb-Apr)!
    const moveStepB = await apiJson<InitiativeStepRecord>(
      baseUrl,
      "PUT",
      "/api/initiatives/init-m32-b/steps/step-m32-b1",
      token,
      {
        startDate: "2026-04-01",
        targetDate: "2026-06-30"
      }
    );
    assert.equal(moveStepB.status, 200);

    const hotspotsAfterOverlap = await apiJson<{
      hotspots: Array<{
        objectId: string;
        severity: string;
        initiatives: Array<{
          initiativeId: string;
          stepId?: string;
          stepTitle?: string;
          effectivePeriod?: string;
        }>;
      }>;
    }>(baseUrl, "GET", "/api/initiatives/hotspots", token);
    assert.equal(hotspotsAfterOverlap.status, 200);
    const app2HotspotAfter = hotspotsAfterOverlap.data.hotspots.find((h) => h.objectId === "app-2");
    assert.ok(app2HotspotAfter, "Overlapping steps on app-2 must trigger a hotspot");
    assert.ok(app2HotspotAfter.initiatives.some((i) => i.stepId === "step-m32-a1"));
    assert.ok(app2HotspotAfter.initiatives.some((i) => i.stepId === "step-m32-b1"));

    // Delete temporary step cleanup check
    const tempStep = await apiJson<InitiativeStepRecord>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-b/steps",
      token,
      { id: "step-m32-temp", title: "Temporärt steg", status: "Planerad" }
    );
    assert.equal(tempStep.status, 200);
    const delTempStep = await apiJson(
      baseUrl,
      "DELETE",
      "/api/initiatives/init-m32-b/steps/step-m32-temp",
      token
    );
    assert.equal(delTempStep.status, 200);

    // -----------------------------------------------------------------------
    // 4. Typed Masterskap Validation, Baseline Derivation, Information Hierarchy & MCP
    // -----------------------------------------------------------------------
    const badMastership = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-a/impacts",
      token,
      {
        id: "imp-bad-master",
        objectId: "app-4",
        objectName: "Mainframe Billing Engine",
        objectType: "Applikation",
        changeType: "Avvecklas",
        changeCategories: ["Masterskap"]
      }
    );
    assert.equal(badMastership.status, 400);

    const wrongInfoType = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/initiatives/init-m32-a/impacts",
      token,
      {
        id: "imp-bad-info-type",
        objectId: "app-4",
        objectName: "Mainframe Billing Engine",
        objectType: "Applikation",
        changeType: "Avvecklas",
        changeCategories: ["Masterskap"],
        hasMastershipChange: true,
        informationId: "app-1"
      }
    );
    assert.equal(wrongInfoType.status, 400);

    // MCP propose_initiative_impact preserves stepId, hasMastershipChange & informationId (dryRun default = true)
    const mcpPropDry = await mcpTool<{ dryRun: boolean; createdCount: number }>(
      baseUrl,
      mcpToken,
      "propose_initiative_impact",
      {
        initiativeId: "init-m32-a",
        objectId: "app-4",
        changeType: "Avvecklas",
        changeCategories: ["Masterskap", "Datamigrering"],
        stepId: "step-m32-a1",
        hasMastershipChange: true,
        informationId: "info-1",
        rationale: "MCP-förslag om masterskapsbyte för Transaction Vault"
      }
    );
    assert.equal(mcpPropDry.status, 200);
    assert.equal(mcpPropDry.result?.dryRun, true);

    const mcpPropSave = await mcpTool<{
      dryRun: boolean;
      created: Array<{ id: string }>;
    }>(baseUrl, mcpToken, "propose_initiative_impact", {
      initiativeId: "init-m32-a",
      objectId: "app-4",
      changeType: "Avvecklas",
      changeCategories: ["Masterskap", "Datamigrering"],
      stepId: "step-m32-a1",
      hasMastershipChange: true,
      informationId: "info-1",
      rationale: "Skarpt förslag om masterskapsbyte",
      dryRun: false
    });
    assert.equal(mcpPropSave.status, 200);
    const createdPropId = mcpPropSave.result?.created?.[0]?.id;
    assert.ok(createdPropId);

    // Approve structural proposal so it applies into init-m32-a with informationId + stepId
    const approveProp = await apiJson<{ status: string }>(
      baseUrl,
      "POST",
      `/api/structural-proposals/${createdPropId}/decide`,
      token,
      { decision: "accepted", comment: "Godkänt masterskapsbyte" }
    );
    assert.equal(approveProp.status, 200);

    const blDry = await apiJson<{
      preview: { items: Array<{ reqId: string; sourceType: string; rationaleOrOrigin: string }> };
    }>(baseUrl, "POST", "/api/initiatives/init-m32-a/baseline", token, {
      deliveryForm: "SaaS",
      dryRun: true
    });
    assert.equal(blDry.status, 200);
    assert.ok(
      blDry.data.preview.items.some(
        (it) => it.sourceType === "Härledd" && it.rationaleOrOrigin.includes("info-1")
      )
    );

    const infoHierarchy = await apiJson<{
      nodes: InformationHierarchyNodeDto[];
    }>(baseUrl, "GET", "/api/information/hierarchy", token);
    assert.equal(infoHierarchy.status, 200);
    const info1Node = infoHierarchy.data.nodes.find((n) => n.id === "info-1");
    assert.ok(info1Node);
    assert.ok(
      info1Node.plannedMastershipTransitions?.some(
        (tr) => tr.initiativeId === "init-m32-a" && tr.stepId === "step-m32-a1" && tr.objectId === "app-4"
      )
    );

    // -----------------------------------------------------------------------
    // 5. DocumentLink CRUD & XOR Validation
    // -----------------------------------------------------------------------
    const badDocUrl = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/document-links",
      token,
      {
        id: "doc-bad-url",
        title: "Fil-länk",
        documentKind: "Rapport",
        url: "file:///etc/passwd",
        initiativeId: "init-m32-a"
      }
    );
    assert.equal(badDocUrl.status, 400);

    const badDocXorBoth = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/document-links",
      token,
      {
        id: "doc-bad-both",
        title: "Dubbel länk",
        documentKind: "RFI",
        url: "https://docs.example.org/rfi.pdf",
        initiativeId: "init-m32-a",
        decisionId: "dec-arch-test-1"
      }
    );
    assert.equal(badDocXorBoth.status, 400);

    const badDocXorNone = await apiJson<{ error: string }>(
      baseUrl,
      "POST",
      "/api/document-links",
      token,
      {
        id: "doc-bad-none",
        title: "Lösryckt länk",
        documentKind: "RFI",
        url: "https://docs.example.org/rfi.pdf"
      }
    );
    assert.equal(badDocXorNone.status, 400);

    const docInit = await apiJson<DocumentLinkRecord>(
      baseUrl,
      "POST",
      "/api/document-links",
      token,
      {
        id: "doc-m32-init",
        title: "Behovsanalys M3.2",
        documentKind: "Behovsanalys",
        url: "https://docs.example.org/behovsanalys-m32",
        initiativeId: "init-m32-a"
      }
    );
    assert.equal(docInit.status, 200);
    assert.equal(docInit.data.initiativeId, "init-m32-a");

    const listDocs = await apiJson<{ documentLinks: DocumentLinkRecord[] }>(
      baseUrl,
      "GET",
      "/api/document-links?initiativeId=init-m32-a",
      token
    );
    assert.equal(listDocs.status, 200);
    assert.equal(listDocs.data.documentLinks.length, 1);

    const mcpDocs = await mcpTool<{ documentLinks: DocumentLinkRecord[] }>(
      baseUrl,
      mcpToken,
      "list_document_links",
      { initiativeId: "init-m32-a" }
    );
    assert.equal(mcpDocs.status, 200);
    assert.equal(mcpDocs.result?.documentLinks?.length, 1);

    const delDoc = await apiJson(baseUrl, "DELETE", "/api/document-links/doc-m32-init", token);
    assert.equal(delDoc.status, 200);

    // -----------------------------------------------------------------------
    // 6. Requirement Catalog (Redogör, weight, planDependency, previousReqId)
    //    & CustomRequirement Lifecycle (Local -> Proposed -> InCatalog | Retired)
    // -----------------------------------------------------------------------
    const versionsRes = await apiJson<{ versions: RequirementLibraryVersion[] }>(
      baseUrl,
      "GET",
      "/api/requirement-libraries",
      token
    );
    assert.equal(versionsRes.status, 200);
    const latestVer = versionsRes.data.versions[versionsRes.data.versions.length - 1];
    const baseSecReq = latestVer.requirements.find((r) => r.id === "GDPR-001")!;
    assert.ok(baseSecReq);

    const publishNextRes = await apiJson<RequirementLibraryVersion>(
      baseUrl,
      "POST",
      "/api/requirement-libraries",
      token,
      {
        versionLabel: `v${latestVer.versionNumber + 1}.0-m32`,
        changeSummary: "Inför Redogör-krav, viktning, planDependency & previousReqId-spårning",
        requirements: [
          ...latestVer.requirements.filter((r) => r.id !== "GDPR-001"),
          {
            ...baseSecReq,
            id: "GDPR-002",
            previousReqId: "GDPR-001",
            title: "GDPR Dataisolering & Databehandlingsavtal (uppdaterad)",
            weight: 5,
            planDependency: "Included"
          },
          {
            id: "RED-001",
            area: "Arkitektur & Drift",
            title: "Redogör för AI-underleverantörer och modellträning",
            requirementText:
              "Leverantören skall redogöra för vilka underleverantörer och språkmodeller som behandlar kunddata.",
            mustOrShould: "Redogör",
            weight: 4,
            planDependency: "AddOn",
            deliveryForms: ["SaaS", "Egen drift"],
            equivalents: ["EU AI Act Transparens"],
            aiScreenable: true,
            verificationEvidence: "Subprocessorlista och arkitekturskiss",
            aiPromptHint: "Kontrollera tredjeparts LLM-användning",
            disqualifyingIfMissing: false
          }
        ]
      }
    );
    assert.equal(publishNextRes.status, 200);
    const nextVerNum = publishNextRes.data.versionNumber;

    const cmpRes = await apiJson<{
      renamed: Array<{ previousReqId: string; id: string }>;
      added: Array<{ id: string }>;
      removed: Array<{ id: string }>;
    }>(
      baseUrl,
      "GET",
      `/api/requirement-libraries/compare?from=${latestVer.versionNumber}&to=${nextVerNum}`,
      token
    );
    assert.equal(cmpRes.status, 200);
    assert.ok(cmpRes.data.renamed.some((r) => r.previousReqId === "GDPR-001" && r.id === "GDPR-002"));
    assert.equal(cmpRes.data.removed.some((r) => r.id === "GDPR-001"), false);
    assert.ok(cmpRes.data.added.some((r) => r.id === "RED-001"));

    // Verify proc-billing-1 follows nextVerNum cleanly and remaps GDPR-001 -> GDPR-002 preserving id + assessments
    const beforeFollowProc = await apiJson<{ procurement: ProcurementRecord }>(
      baseUrl,
      "GET",
      "/api/procurements/proc-billing-1",
      token
    );
    const oldGdprReq = beforeFollowProc.data.procurement.requirements.find((r) => r.key === "GDPR-001");
    assert.ok(oldGdprReq);

    const followVer = await apiJson<ProcurementRecord>(
      baseUrl,
      "POST",
      "/api/procurements/proc-billing-1/version-decision",
      token,
      { action: "follow", targetVersionNumber: nextVerNum }
    );
    assert.equal(followVer.status, 200);
    const remappedGdpr = followVer.data.requirements.find((r) => r.id === oldGdprReq.id);
    assert.ok(remappedGdpr);
    assert.equal(remappedGdpr.key, "GDPR-002");

    // CustomRequirement Lifecycle: Local -> Proposed -> InCatalog + Retired
    const createCustomPromoted = await apiJson<CustomRequirementRecord>(
      baseUrl,
      "POST",
      "/api/requirement-libraries/custom",
      token,
      {
        id: "creq-m32-promote",
        initiativeId: "init-m32-a",
        area: "Säkerhet",
        title: "Redogör för kryptografisk nyckelrotation",
        requirementText: "Redogör för automatisk nyckelrotation i KMS/HSM.",
        mustOrShould: "Redogör",
        weight: 4,
        planDependency: "Included",
        deliveryForms: ["SaaS", "Egen drift"]
      }
    );
    assert.equal(createCustomPromoted.status, 200);
    assert.equal(createCustomPromoted.data.status, "Local");

    const propCustom = await apiJson<{ customRequirement: CustomRequirementRecord }>(
      baseUrl,
      "POST",
      "/api/requirement-libraries/custom/creq-m32-promote/lifecycle",
      token,
      { targetStatus: "Proposed", actor: "Alex M32" }
    );
    assert.equal(propCustom.status, 200);
    assert.equal(propCustom.data.customRequirement.status, "Proposed");

    const promoteCustom = await apiJson<{
      customRequirement: CustomRequirementRecord;
      publishedVersion?: RequirementLibraryVersion;
    }>(baseUrl, "POST", "/api/requirement-libraries/custom/creq-m32-promote/lifecycle", token, {
      targetStatus: "InCatalog",
      actor: "Chefsarkitekt",
      catalogReqId: "SEC-KMS-01",
      publishToLibrary: true
    });
    assert.equal(promoteCustom.status, 200);
    assert.equal(promoteCustom.data.customRequirement.status, "InCatalog");
    assert.equal(promoteCustom.data.customRequirement.catalogReqId, "SEC-KMS-01");
    assert.ok(
      promoteCustom.data.publishedVersion?.requirements.some((r) => r.id === "SEC-KMS-01")
    );

    const createCustomRetire = await apiJson<CustomRequirementRecord>(
      baseUrl,
      "POST",
      "/api/requirement-libraries/custom",
      token,
      {
        id: "creq-m32-retire",
        initiativeId: "init-m32-a",
        area: "Säkerhet",
        title: "Pensionerat lokalt krav",
        requirementText: "Skall ej följa med i ny baslinje.",
        mustOrShould: "Bör"
      }
    );
    assert.equal(createCustomRetire.status, 200);

    const retireCustom = await apiJson<{ customRequirement: CustomRequirementRecord }>(
      baseUrl,
      "POST",
      "/api/requirement-libraries/custom/creq-m32-retire/lifecycle",
      token,
      { targetStatus: "Retired", actor: "Alex M32" }
    );
    assert.equal(retireCustom.status, 200);
    assert.equal(retireCustom.data.customRequirement.status, "Retired");

    const blAfterRetire = await apiJson<{
      preview: { items: Array<{ reqId: string }> };
    }>(baseUrl, "POST", "/api/initiatives/init-m32-a/baseline", token, {
      deliveryForm: "SaaS",
      dryRun: true
    });
    assert.equal(blAfterRetire.status, 200);
    assert.equal(blAfterRetire.data.preview.items.some((i) => i.reqId === "creq-m32-retire"), false);

    // -----------------------------------------------------------------------
    // 7. Standalone Intern Prövning (reviewedObjectId without buy options)
    //    & Discrete Evidence Deletion
    // -----------------------------------------------------------------------
    const createIntProc = await apiJson<ProcurementRecord>(
      baseUrl,
      "POST",
      "/api/procurements",
      token,
      {
        id: "proc-m32-internal",
        initiativeId: "init-m32-b",
        title: "Intern prövning av Payment Broker Gateway",
        type: "Intern prövning",
        description: "Stand-alone prövning utan externa köpalternativ",
        reviewedObjects: [
          {
            objectId: "app-2",
            objectName: "Payment Broker Gateway",
            objectType: "Applikation",
            triggerReason: "P24 arkitekturprövning mot nya Redogör- och GDPR-krav"
          }
        ]
      }
    );
    assert.equal(createIntProc.status, 200);
    assert.equal(createIntProc.data.type, "Intern prövning");
    assert.equal(createIntProc.data.valDecision.options.length, 0);
    assert.equal(createIntProc.data.reviewedObjects.length, 1);

    const firstReq = createIntProc.data.requirements[0];
    assert.ok(firstReq);

    // Score standalone reviewedObjectId directly via API + MCP
    const scoreRev = await apiJson<{ savedCount: number }>(
      baseUrl,
      "POST",
      `/api/decisions/${createIntProc.data.valDecision.id}/assessments`,
      token,
      {
        reviewedObjectId: "app-2",
        dryRun: false,
        rows: [
          {
            requirementId: firstReq.id,
            varde: "Delvis",
            motivering: "Täcker basflöden men saknar ny AI-redovisning",
            belagg: [
              {
                varde: "Delvis",
                kalla: "Arkitekturgenomgång v1",
                kallklass: "Egen",
                ursprung: "Egen prövning"
              },
              {
                varde: "Uppfyllt",
                kalla: "Driftteamets självvärdering",
                kallklass: "Egen",
                ursprung: "Självbedömning"
              }
            ]
          }
        ]
      }
    );
    assert.equal(scoreRev.status, 200);
    assert.equal(scoreRev.data.savedCount, 1);

    const mcpAssDry = await mcpTool<{ dryRun: boolean; savedCount: number }>(
      baseUrl,
      mcpToken,
      "submit_decision_assessment",
      {
        decisionOrProcId: createIntProc.data.valDecision.id,
        reviewedObjectId: "app-2",
        rows: [
          {
            requirementId: firstReq.id,
            varde: "Delvis",
            motivering: "MCP dry-run prövning"
          }
        ]
      }
    );
    assert.equal(mcpAssDry.status, 200);
    assert.equal(mcpAssDry.result?.dryRun, true);

    const matrixInt = await apiJson<{
      alternatives: Array<{
        id: string;
        columnKind?: string;
        reviewedObjectId?: string;
      }>;
      rows: Array<{
        requirementId: string;
        weight?: number;
        planDependency?: string;
        cells: Array<{
          optionId: string;
          reviewedObjectId?: string;
          assessmentId?: string;
          varde: string;
          evidence: Array<{ id: string; source: string }>;
        }>;
      }>;
    }>(baseUrl, "GET", `/api/decisions/${createIntProc.data.valDecision.id}/assessments`, token);
    assert.equal(matrixInt.status, 200);
    assert.ok(
      matrixInt.data.alternatives.some(
        (col) => col.columnKind === "reviewedObject" && col.reviewedObjectId === "app-2"
      )
    );
    const targetRow = matrixInt.data.rows.find((r) => r.requirementId === firstReq.id)!;
    const revCell = targetRow.cells.find((c) => c.reviewedObjectId === "app-2")!;
    assert.equal(revCell.varde, "Delvis");
    assert.equal(revCell.evidence.length, 2);
    assert.ok(revCell.assessmentId);

    // Delete ONE evidence row cleanly while keeping the assessment & second evidence row
    const delEv = await apiJson(
      baseUrl,
      "DELETE",
      `/api/assessments/${revCell.assessmentId}/evidences/${revCell.evidence[0].id}`,
      token
    );
    assert.equal(delEv.status, 200);

    const matrixIntAfterDel = await apiJson<typeof matrixInt.data>(
      baseUrl,
      "GET",
      `/api/decisions/${createIntProc.data.valDecision.id}/assessments`,
      token
    );
    assert.equal(matrixIntAfterDel.status, 200);
    const cellAfterDel = matrixIntAfterDel.data.rows
      .find((r) => r.requirementId === firstReq.id)!
      .cells.find((c) => c.reviewedObjectId === "app-2")!;
    assert.equal(cellAfterDel.evidence.length, 1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    await bundle.closeResources();
    await sqlDb.close();
  }
}

describe("Del M3.2 Zone 4 Engines, HTTP API & MCP (#349)", () => {
  it("runs complete Decision, Steps, Hotspots, Mastership, DocumentLink, Requirements & Intern Prövning flows on PGlite", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runZone4EnginesApiAndMcpSuite(sqlDb);
  });

  it("runs complete Decision, Steps, Hotspots, Mastership, DocumentLink, Requirements & Intern Prövning flows on PostgreSQL when DATABASE_URL is configured", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) return;
    const schemaName = `test_zone4_m32_${Date.now()}`;
    const adminDb = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      await runZone4EnginesApiAndMcpSuite(pgDb);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });
});
