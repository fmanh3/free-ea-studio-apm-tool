import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  CANONICAL_EDGE_TYPES,
  EA_OBJECT_TYPES,
  METAMODEL_VERSION,
  isAssessmentValueDto,
  isEvidenceSourceClassDto,
  validateEAEdgePayload,
  validateEANodePayload,
  validateFieldLeverageEntryDto,
  validateLeverageRecommendationDto,
  validateQuestionSummaryDto,
  validateVendorConcentrationWarningDto,
  type EAEdge,
  type EANode
} from "../../../shared";
import { createPgliteDatabase, createRepositories, runPendingMigrations } from "../db";
import { expandNodeFromApmGraph } from "../services/eaWorkspaceEngine";

describe("Closed Shared Metamodel & Boundary Validation (#166)", () => {
  it("exposes METAMODEL_VERSION and strictly excludes System, Verksamhetsprodukt and REALIZES", () => {
    assert.equal(METAMODEL_VERSION, 1);
    assert.equal(EA_OBJECT_TYPES.length, 11);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("System"), false);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("Verksamhetsprodukt"), false);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("REALISES"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("REALIZES"), false);
  });

  it("validates canonical nodes and rejects retired object types or invalid enum values", () => {
    const ok = validateEANodePayload({
      id: "app-test-1",
      type: "Applikation",
      name: "Test App",
      description: "Valid node",
      criticality: "High",
      state: "AsIs",
      action: "Invest"
    });
    assert.equal(ok.valid, true);

    const retired = validateEANodePayload({
      id: "sys-legacy",
      type: "System",
      name: "Legacy",
      description: "Must be rejected"
    });
    assert.equal(retired.valid, false);

    const badCrit = validateEANodePayload({
      id: "app-bad",
      type: "Applikation",
      name: "Bad Crit",
      description: "",
      criticality: "SuperUrgent"
    });
    assert.equal(badCrit.valid, false);
  });

  it("validates canonical edges and rejects REALIZES or RELATES_TO both at boundary and PostgreSQL CHECK constraints", async () => {
    const okEdge = validateEAEdgePayload({
      id: "e-ok",
      sourceId: "app-1",
      targetId: "cap-1",
      type: "REALISES"
    });
    assert.equal(okEdge.valid, true);

    const misspelled = validateEAEdgePayload({
      id: "e-bad",
      sourceId: "app-1",
      targetId: "cap-1",
      type: "REALIZES"
    });
    assert.equal(misspelled.valid, false);

    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    try {
      const repos = createRepositories(sqlDb);
      await repos.graph.upsertNode({ id: "app-1", type: "Applikation", name: "App 1", description: "" });
      await repos.graph.upsertNode({ id: "cap-1", type: "Formaga", name: "Cap 1", description: "" });

      await assert.rejects(() =>
        repos.graph.upsertNode({
          id: "sys-bad",
          type: "System" as unknown as "Applikation",
          name: "Legacy System",
          description: ""
        })
      );

      await assert.rejects(() =>
        repos.graph.upsertEdge({
          id: "e-raw",
          sourceId: "app-1",
          targetId: "cap-1",
          type: "RELATES_TO" as unknown as "REALISES"
        })
      );

      await assert.rejects(() =>
        repos.graph.upsertEdge({
          id: "e-realizes",
          sourceId: "app-1",
          targetId: "cap-1",
          type: "REALIZES" as unknown as "REALISES"
        })
      );
    } finally {
      await sqlDb.close();
    }
  });

  it("expands realizing Applikation and Service onto EA Studio canvas via canonical REALISES edges (#167)", () => {
    const nodes: EANode[] = [
      { id: "cap-root", type: "Formaga", name: "Realtidsbetalning", description: "Förmåga" },
      { id: "app-1", type: "Applikation", name: "Payment Gateway", description: "App", tempo: 3 },
      { id: "srv-1", type: "Service", name: "Payment Clearing API", description: "Service", tempo: 6 }
    ];
    const edges: EAEdge[] = [
      { id: "e-1", sourceId: "app-1", targetId: "cap-root", type: "REALISES" },
      { id: "e-2", sourceId: "srv-1", targetId: "cap-root", type: "REALISES" }
    ];

    const result = expandNodeFromApmGraph(
      { anchorNodeId: "canvas-cap-1", anchorX: 200, anchorY: 200, apmId: "cap-root" },
      nodes,
      edges
    );

    assert.equal(result.spawnedNodes.length, 2);
    const spawnedApp = result.spawnedNodes.find(n => n.data?.reference === "app-1");
    const spawnedSvc = result.spawnedNodes.find(n => n.data?.reference === "srv-1");
    assert.equal(spawnedApp?.type, "appNode");
    assert.equal(spawnedSvc?.type, "appServiceNode");
    assert.equal(result.spawnedEdges.length, 2);
    assert.equal(result.spawnedEdges.every(e => e.data?.relationType === "realizes"), true);
  });

  it("validates shared DTO contracts and rejects malformed DTO payloads (#217)", () => {
    assert.equal(isAssessmentValueDto("Uppfyllt"), true);
    assert.equal(isAssessmentValueDto("Ogiltig"), false);
    assert.equal(isEvidenceSourceClassDto("Oberoende"), true);
    assert.equal(isEvidenceSourceClassDto("Rykte"), false);

    assert.equal(
      validateQuestionSummaryDto({
        id: "A1-01",
        themeId: "A1",
        themeName: "Portfölj",
        text: "Vilka applikationer har TIME-beslut?",
        personas: ["EA"],
        personaNames: ["Enterprise Architect"],
        status: "Besvaras",
        targetTab: "catalog",
        subTab: null,
        description: "Visar TIME-beslut",
        note: null,
        coveragePct: 100,
        dependency: { objectType: "Applikation", fieldName: "action" },
        apiEndpoint: "/api/graph/nodes"
      }).valid,
      true
    );
    assert.equal(
      validateQuestionSummaryDto({ id: "A1-01", status: "Annat" }).valid,
      false
    );

    assert.equal(
      validateLeverageRecommendationDto({
        rank: 1,
        objectType: "Applikation",
        fieldName: "action",
        label: "TIME-beslut",
        coveragePct: 25,
        objectsNeededFor50Pct: 2,
        blockedOrPartialQuestionsCount: 3,
        dependentQuestionIds: ["A1-01"],
        dependentQuestionTexts: ["Fråga 1"],
        missingObjectIds: ["app-1"],
        missingObjectNames: ["App 1"]
      }).valid,
      true
    );

    assert.equal(
      validateFieldLeverageEntryDto({
        objectType: "Applikation",
        fieldName: "action",
        label: "TIME",
        isMust: true,
        totalEligible: 4,
        filledValid: 1,
        missingCount: 3,
        placeholderCount: 0,
        coveragePct: 25,
        objectsNeededFor50Pct: 1,
        category: "Kontraktsbrott",
        missingObjectIds: ["app-2"],
        missingObjectNames: ["App 2"],
        totalDependentQuestionsCount: 1,
        unlockedQuestionsCount: 1,
        unlockedQuestions: [{ id: "A1-01", text: "Fråga 1", status: "Delvis" }]
      }).valid,
      true
    );

    assert.equal(
      validateVendorConcentrationWarningDto({
        kind: "Koncerngemenskap",
        sharedEntityId: "ven-1",
        sharedEntityName: "Nordic Cloud Group",
        affectedOptionIds: ["opt-1", "opt-2"],
        affectedOptionNames: ["Alt A", "Alt B"],
        warningText: "Delad koncerntillhörighet"
      }).valid,
      true
    );
    assert.equal(
      validateVendorConcentrationWarningDto({ kind: "Okänd", sharedEntityId: "" }).valid,
      false
    );
  });
});
