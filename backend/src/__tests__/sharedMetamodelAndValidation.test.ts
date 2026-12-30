import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import {
  APPLICATION_ROLES,
  APPLICATION_TYPES,
  CANONICAL_EDGE_TYPES,
  CAPABILITY_CATEGORIES,
  CAPABILITY_PERSPECTIVES,
  COMPONENT_TYPES,
  DELIVERY_MODELS,
  DEPLOY_MODELS,
  EA_OBJECT_TYPES,
  ENVIRONMENT_SCOPES,
  EVIDENCE_LEVELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  LIFECYCLE_STATES,
  METAMODEL_VERSION,
  OPERATIONAL_STATES,
  PROCESS_CATEGORIES,
  QUALITY_EXCEPTION_SCOPES,
  SEMANTIC_CLASSIFICATION_STATUSES,
  SERVICE_KINDS,
  SERVICE_TIERS,
  SLO_CLASSES,
  SOURCES_OF_TRUTH,
  TECHNICAL_CONTROLS,
  TECHNICAL_VISIBILITIES,
  WORK_STATES,
  generateDecoupledLandscape,
  isAssessmentValueDto,
  isEvidenceSourceClassDto,
  isTechnicalEANode,
  validateEAEdgePayload,
  validateEANodePayload,
  validateFieldLeverageEntryDto,
  validateLeverageRecommendationDto,
  validateQuestionSummaryDto,
  validateVendorConcentrationWarningDto,
  type EAEdge,
  type EANode
} from "../../../shared";
import {
  DEFAULT_MIGRATIONS_DIR,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase
} from "../db";
import { expandNodeFromApmGraph } from "../services/eaWorkspaceEngine";

describe("Closed Shared Metamodel & Boundary Validation (#166, #313, #341)", () => {
  it("exposes METAMODEL_VERSION = 4, 13 canonical object types, 44 edge types and v4 scales (#341)", () => {
    assert.equal(METAMODEL_VERSION, 4);
    assert.equal(EA_OBJECT_TYPES.length, 13);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("Process"), true);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("Avvikelse"), true);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("System"), false);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("Verksamhetsprodukt"), false);
    assert.equal(CANONICAL_EDGE_TYPES.length, 44);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("REALISES"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("COMPOSED_OF"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("SUPPORTS_CAPABILITY"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("USES_INFORMATION"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("SUPPORTED_BY_TECH"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("APPLIES_TO"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("SERVICE_VENDOR"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("REALIZES"), false);
    assert.deepEqual(CAPABILITY_PERSPECTIVES, ["Business", "Platform"]);
    assert.deepEqual(CAPABILITY_CATEGORIES, ["Core", "Supporting", "Management"]);
    assert.deepEqual(PROCESS_CATEGORIES, ["Core", "Supporting", "Management"]);
    assert.deepEqual(EXCEPTION_DOMAINS, ["Architecture", "Security"]);
    assert.deepEqual(EXCEPTION_STATUSES, ["Open", "InProgress", "Resolved", "AcceptedRisk"]);
    assert.deepEqual(QUALITY_EXCEPTION_SCOPES, [
      "MissingInformationLink",
      "MissingComponentLink",
      "MissingCapabilityLink",
      "MissingDomainLink"
    ]);

    assert.deepEqual(OPERATIONAL_STATES, ["Active", "Inactive", "Closed"]);
    assert.deepEqual(LIFECYCLE_STATES, ["Planned", "Live", "Sunset", "Retired"]);
    assert.deepEqual(WORK_STATES, ["NoChange", "Planned", "InProgress", "Blocked"]);
    assert.deepEqual(ENVIRONMENT_SCOPES, ["dev", "test", "stage", "prod"]);
    assert.deepEqual(SOURCES_OF_TRUTH, ["APM", "CMDB", "Pipeline", "Import", "Discovery", "Manual"]);
    assert.deepEqual(EVIDENCE_LEVELS, ["Observed", "Declared", "Inferred"]);
    assert.deepEqual(APPLICATION_TYPES, [
      "API",
      "Worker",
      "Frontend",
      "Batch",
      "Function",
      "ContainerApp",
      "Desktop",
      "Other"
    ]);
    assert.deepEqual(APPLICATION_ROLES, ["Business", "Workplace", "Analytics", "Security", "Integration"]);
    assert.deepEqual(DELIVERY_MODELS, ["SaaS", "CustomBuilt", "PurchasedOnPrem", "PaaSBased"]);
    assert.equal(DEPLOY_MODELS.includes("VM"), true);
    assert.equal(DEPLOY_MODELS.includes("OnPremServer"), true);
    assert.equal(DEPLOY_MODELS.includes("ContainerApp"), true);
    assert.deepEqual(TECHNICAL_CONTROLS, ["Full", "Shared", "ConfigurationOrIntegration", "None"]);
    assert.deepEqual(TECHNICAL_VISIBILITIES, ["Full", "Limited", "DeclaredOnly"]);
    assert.deepEqual(SEMANTIC_CLASSIFICATION_STATUSES, ["Classified", "Derived", "NeedsReview"]);
    assert.deepEqual(SERVICE_KINDS, [
      "BusinessService",
      "ApplicationService",
      "TechnicalService",
      "SharedPlatformService"
    ]);
    assert.deepEqual(SERVICE_TIERS, ["Tier1", "Tier2", "Tier3", "Tier4"]);
    assert.deepEqual(SLO_CLASSES, ["Gold", "Silver", "Bronze", "Undefined"]);
    assert.deepEqual(COMPONENT_TYPES, [
      "Language",
      "Runtime",
      "FrameworkLibrary",
      "Tool",
      "PlatformService",
      "ProductModule",
      "Other"
    ]);
  });

  it("validates canonical Trefoil nodes with 5 LCM axes + provenance and rejects retired CMDB fields, legacy state/action or technical security (#313)", () => {
    const okApp = validateEANodePayload({
      id: "app-test-1",
      type: "Applikation",
      name: "Test App",
      description: "Valid v2 node",
      criticality: "High",
      architectureState: "AsIs",
      portfolioAction: "Invest",
      operationalState: "Active",
      lifecycleState: "Live",
      workState: "NoChange",
      decisionRef: "ARB-2026-01",
      environmentScope: ["stage", "prod"],
      commercialProductId: "prod-1",
      applicationType: "API",
      applicationRole: "Business",
      deliveryModel: "CustomBuilt",
      deployModel: "VM",
      technicalControl: "Full",
      technicalVisibility: "Full",
      semanticClassificationStatus: "Classified",
      classificationComment: "Körs på intern OpenStack-VM",
      externalKey: "cmdb:ci:app-test-1",
      sourceOfTruth: "CMDB",
      sourceRef: "https://cmdb.example.org/ci/app-test-1",
      lastVerifiedAt: "2026-12-20T10:00:00Z",
      evidenceLevel: "Observed",
      confidence: 92
    });
    assert.equal(okApp.valid, true);

    const okService = validateEANodePayload({
      id: "srv-test-1",
      type: "Service",
      name: "Clearing Service",
      description: "Valid v2 service",
      serviceType: "REST_API",
      serviceKind: "ApplicationService",
      serviceTier: "Tier1",
      sloClass: "Gold",
      owningApplicationId: "app-test-1",
      architectureState: "Target",
      portfolioAction: "Invest",
      operationalState: "Active",
      lifecycleState: "Live",
      workState: "Planned"
    });
    assert.equal(okService.valid, true);

    const okComp = validateEANodePayload({
      id: "comp-test-1",
      type: "Komponent",
      name: "PostgreSQL",
      description: "Logisk styrningsbyggsten",
      componentType: "PlatformService",
      architectureState: "AsIs",
      portfolioAction: "Tolerate",
      operationalState: "Active",
      lifecycleState: "Live",
      workState: "NoChange"
    });
    assert.equal(okComp.valid, true);

    const okInfo = validateEANodePayload({
      id: "info-test-1",
      type: "Information",
      name: "Kunddata",
      description: "Får ha direkt security",
      security: "Confidential",
      confidentiality: "K3",
      integrity: "R3",
      availability: "T3"
    });
    assert.equal(okInfo.valid, true);

    const retiredType = validateEANodePayload({
      id: "sys-legacy",
      type: "System",
      name: "Legacy",
      description: "Must be rejected"
    });
    assert.equal(retiredType.valid, false);

    const badCrit = validateEANodePayload({
      id: "app-bad",
      type: "Applikation",
      name: "Bad Crit",
      description: "",
      criticality: "SuperUrgent"
    });
    assert.equal(badCrit.valid, false);

    // Retired v1 / CMDB fields must be rejected at validation boundary
    for (const badPayload of [
      { id: "bad-state", type: "Applikation", name: "X", description: "", state: "AsIs" },
      { id: "bad-action", type: "Applikation", name: "X", description: "", action: "Invest" },
      { id: "bad-opstatus", type: "Applikation", name: "X", description: "", operationalStatus: "Active" },
      { id: "bad-lang", type: "Applikation", name: "X", description: "", primaryLanguage: "TypeScript" },
      { id: "bad-fw", type: "Applikation", name: "X", description: "", runtimeFramework: "React" },
      { id: "bad-rte", type: "Applikation", name: "X", description: "", runtimeEnvironment: "K8s" },
      { id: "bad-img", type: "Applikation", name: "X", description: "", containerImage: "repo/img:1" },
      { id: "bad-git", type: "Applikation", name: "X", description: "", gitRepoUrl: "https://example.org/r" },
      { id: "bad-subpath", type: "Applikation", name: "X", description: "", subpath: "apps/api" },
      { id: "bad-branch", type: "Applikation", name: "X", description: "", defaultBranch: "main" },
      { id: "bad-ci", type: "Applikation", name: "X", description: "", ciPipelineUrl: "https://example.org/ci" },
      { id: "bad-freq", type: "Applikation", name: "X", description: "", deploymentFrequency: "Weekly" },
      { id: "bad-hostloc", type: "Applikation", name: "X", description: "", hostingLocation: "OnPrem" },
      { id: "bad-sbom", type: "Applikation", name: "X", description: "", sbomArtifactUrl: "https://example.org/sbom" },
      { id: "bad-hostenv", type: "Komponent", name: "X", description: "", hostingEnvironment: "OpenStack" },
      { id: "bad-purl", type: "Komponent", name: "X", description: "", purl: "pkg:generic/pg@16" },
      { id: "bad-team-deliv", type: "Team", name: "T", description: "", deliveryModel: "Inhouse" },
      { id: "bad-app-sec", type: "Applikation", name: "X", description: "", security: "Restricted" },
      { id: "bad-srv-sec", type: "Service", name: "X", description: "", security: "Internal" },
      { id: "bad-comp-sec", type: "Komponent", name: "X", description: "", security: "Public" },
      { id: "bad-integ-sec", type: "Integration", name: "X", description: "", security: "Confidential" },
      { id: "bad-conf-low", type: "Applikation", name: "X", description: "", confidence: -1 },
      { id: "bad-conf-high", type: "Applikation", name: "X", description: "", confidence: 101 },
      { id: "bad-env-scope", type: "Applikation", name: "X", description: "", environmentScope: ["qa"] },
      { id: "bad-deploy", type: "Applikation", name: "X", description: "", deployModel: "AzureWebApp" },
      { id: "bad-comp-type", type: "Komponent", name: "X", description: "", componentType: "Database_RDBMS" }
    ]) {
      const res = validateEANodePayload(badPayload);
      assert.equal(res.valid, false, `Expected '${badPayload.id}' to be rejected by validateEANodePayload`);
    }
  });

  it("validates COMPOSED_OF and rejects REALIZES/RELATES_TO, supports technical_relation_reviews CRUD and migrates pre-v2 rows losslessly in PGlite (#313)", async () => {
    const composedEdge = validateEAEdgePayload({
      id: "e-comp",
      sourceId: "app-1",
      targetId: "comp-1",
      type: "COMPOSED_OF"
    });
    assert.equal(composedEdge.valid, true);

    const misspelled = validateEAEdgePayload({
      id: "e-bad",
      sourceId: "app-1",
      targetId: "cap-1",
      type: "REALIZES"
    });
    assert.equal(misspelled.valid, false);

    // Part A: Full schema constraints + technical_relation_reviews CRUD
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    try {
      const repos = createRepositories(sqlDb);
      await repos.graph.upsertNode({ id: "app-1", type: "Applikation", name: "App 1", description: "" });
      await repos.graph.upsertNode({ id: "cap-1", type: "Formaga", name: "Cap 1", description: "" });
      await repos.graph.upsertNode({
        id: "comp-1",
        type: "Komponent",
        name: "Comp 1",
        description: "",
        componentType: "Language"
      });

      const savedComposed = await repos.graph.upsertEdge({
        id: "e-composed-1",
        sourceId: "app-1",
        targetId: "comp-1",
        type: "COMPOSED_OF"
      });
      assert.equal(savedComposed.edge.type, "COMPOSED_OF");

      const rev1 = await repos.graph.upsertRelationReview({
        objectId: "app-1",
        objectType: "Applikation",
        fingerprint: "sha256:aaa",
        reviewedBy: "Kim Exempel",
        note: "Tom relation granskad"
      });
      assert.equal(rev1.objectId, "app-1");
      assert.equal(rev1.fingerprint, "sha256:aaa");
      assert.equal(rev1.reviewedBy, "Kim Exempel");
      assert.equal(rev1.note, "Tom relation granskad");

      const rev2 = await repos.graph.upsertRelationReview({
        objectId: "app-1",
        objectType: "Applikation",
        fingerprint: "sha256:bbb",
        reviewedBy: "Sam Exempel",
        note: null
      });
      assert.equal(rev2.fingerprint, "sha256:bbb");

      const listed = await repos.graph.listRelationReviews();
      assert.equal(listed.length, 1);
      assert.equal(listed[0].reviewedBy, "Sam Exempel");

      const deleted = await repos.graph.deleteRelationReview("app-1");
      assert.equal(deleted, true);
      assert.equal((await repos.graph.listRelationReviews()).length, 0);

      // Verify CASCADE delete when node is deleted
      await repos.graph.upsertRelationReview({
        objectId: "comp-1",
        objectType: "Komponent",
        fingerprint: "sha256:ccc",
        reviewedBy: "Kim Exempel",
        note: "Granskad byggsten"
      });
      await repos.graph.deleteNode("comp-1");
      assert.equal(await repos.graph.getRelationReview("comp-1"), null);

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

    // Part B: Simulate pre-v2 PostgreSQL database (0001..0004) with legacy props, then apply 0005 idempotently
    const preV2Dir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-v2-mig-"));
    const legacyDb = createPgliteDatabase(new PGlite());
    try {
      for (const f of [
        "0001_initial_schema.sql",
        "0002_yjs_room_updates.sql",
        "0003_ws_tickets.sql",
        "0004_broker_ticket_nonces.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, f), path.join(preV2Dir, f));
      }
      await runPendingMigrations(legacyDb, { migrationsDir: preV2Dir });

      await legacyDb.query(
        `INSERT INTO ea_nodes (id, type, name, description, props) VALUES
         ($1, 'Applikation', 'Legacy Billing', 'Pre-v2 app', $2::jsonb),
         ($3, 'Komponent', 'Postgres Cluster', 'Pre-v2 comp', $4::jsonb),
         ($5, 'Team', 'Team Core', 'Pre-v2 team', $6::jsonb),
         ($7, 'Information', 'Ledger Data', 'Pre-v2 info', $8::jsonb)`,
        [
          "app-legacy",
          JSON.stringify({
            state: "Transition",
            action: "Migrate",
            operationalStatus: "Active",
            deliveryModel: "PaaS_Cloud",
            primaryLanguage: "Java 21",
            runtimeFramework: "Spring Boot 3",
            gitRepoUrl: "https://example.org/repo",
            sbomArtifactUrl: "https://example.org/sbom",
            hostingLocation: "OnPrem",
            security: "Restricted",
            tempo: 12
          }),
          "comp-legacy",
          JSON.stringify({
            componentType: "Database_RDBMS",
            hostingEnvironment: "OpenStack",
            purl: "pkg:generic/postgresql@16",
            tempo: 24
          }),
          "team-legacy",
          JSON.stringify({ teamType: "Stream-aligned", deliveryModel: "Inhouse" }),
          "info-legacy",
          JSON.stringify({ security: "Confidential", confidentiality: "K3", gdpr: true })
        ]
      );

      await fs.copyFile(
        path.join(DEFAULT_MIGRATIONS_DIR, "0005_metamodel_v2_trefoil_lcm_and_provenance.sql"),
        path.join(preV2Dir, "0005_metamodel_v2_trefoil_lcm_and_provenance.sql")
      );

      const firstMig = await runPendingMigrations(legacyDb, { migrationsDir: preV2Dir });
      assert.deepEqual(firstMig.appliedVersions, ["0005_metamodel_v2_trefoil_lcm_and_provenance"]);
      const secondMig = await runPendingMigrations(legacyDb, { migrationsDir: preV2Dir });
      assert.deepEqual(secondMig.appliedVersions, []);

      for (const f of [
        "0006_metamodel_v3_capability_lifecycle.sql",
        "0007_metamodel_v4_types_and_constraints.sql",
        "0008_discrete_entity_schema_v4.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, f), path.join(preV2Dir, f));
      }
      await runPendingMigrations(legacyDb, { migrationsDir: preV2Dir });

      const legacyRepos = createRepositories(legacyDb);
      const migratedNodes = await legacyRepos.graph.listNodes();
      for (const rec of migratedNodes) {
        const check = validateEANodePayload(rec.node);
        assert.equal(check.valid, true, `Migrated node ${rec.node.id} invalid: ${check.valid ? "" : check.errors.join("; ")}`);
      }

      const appMigrated = (await legacyRepos.graph.getNodeById("app-legacy"))!.node as unknown as Record<string, unknown>;
      assert.equal(appMigrated.architectureState, "Transition");
      assert.equal(appMigrated.portfolioAction, "Migrate");
      assert.equal(appMigrated.operationalState, "Active");
      assert.equal(appMigrated.deliveryModel, "PaaSBased");
      assert.equal(appMigrated.tempo, 12);
      assert.equal(appMigrated.state, undefined);
      assert.equal(appMigrated.action, undefined);
      assert.equal(appMigrated.primaryLanguage, undefined);
      assert.equal(appMigrated.sbomArtifactUrl, undefined);
      assert.equal(appMigrated.security, undefined);

      const compMigrated = (await legacyRepos.graph.getNodeById("comp-legacy"))!.node as unknown as Record<string, unknown>;
      assert.equal(compMigrated.componentType, "PlatformService");
      assert.equal(compMigrated.hostingEnvironment, undefined);
      assert.equal(compMigrated.purl, undefined);

      const teamMigrated = (await legacyRepos.graph.getNodeById("team-legacy"))!.node as unknown as Record<string, unknown>;
      assert.equal(teamMigrated.deliveryModel, undefined);

      const infoMigrated = (await legacyRepos.graph.getNodeById("info-legacy"))!.node;
      if (infoMigrated.type !== "Information") assert.fail("Expected Information node");
      assert.equal(infoMigrated.security, "Confidential");

      const metaRes = await legacyDb.query<{ value: string }>(
        "SELECT value FROM system_metadata WHERE key = 'metamodel_version'"
      );
      assert.equal(metaRes.rows[0]?.value, "4");
    } finally {
      await legacyDb.close();
      await fs.rm(preV2Dir, { recursive: true, force: true });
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
    const spawnedApp = result.spawnedNodes.find(n => n.data?.apmObjectId === "app-1");
    const spawnedSvc = result.spawnedNodes.find(n => n.data?.apmObjectId === "srv-1");
    assert.equal(spawnedApp?.type, "appNode");
    assert.equal(spawnedSvc?.type, "appServiceNode");
    assert.equal(spawnedApp?.data?.reference, undefined);
    assert.equal(spawnedApp?.data?.tempo, undefined);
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
        dependency: { objectType: "Applikation", fieldName: "portfolioAction" },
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
        fieldName: "portfolioAction",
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
        fieldName: "portfolioAction",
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

  it("validates capability lifecycle override metadata, migrates 0006 to METAMODEL_VERSION = 3, and seeds uncovered/phase-out/product-realised capabilities (#301)", async () => {
    for (const objectType of ["Applikation", "Service", "Komponent", "Produkt"] as const) {
      const validNode = validateEANodePayload({
        id: `${objectType.toLowerCase()}-ovr-ok`,
        type: objectType,
        name: `Test ${objectType}`,
        description: "Med giltig TIME/State-överstyrning",
        architectureState: "AsIs",
        portfolioAction: "Tolerate",
        actionManualOverride: true,
        stateManualOverride: false,
        lifecycleOverrideReason: "Fryst budget under upphandling (ARB-2026-04)",
        lifecycleOverrideBy: "kim.architect@example.org",
        lifecycleOverrideAt: "2026-12-01T09:00:00.000Z"
      });
      assert.equal(validNode.valid, true, `${objectType} override metadata must validate`);
    }

    for (const badOverridePayload of [
      { id: "bad-act-ovr", type: "Applikation", name: "X", description: "", actionManualOverride: "yes" },
      { id: "bad-st-ovr", type: "Service", name: "X", description: "", stateManualOverride: 1 },
      { id: "bad-rsn-type", type: "Komponent", name: "X", description: "", lifecycleOverrideReason: 123 },
      { id: "bad-rsn-len", type: "Applikation", name: "X", description: "", lifecycleOverrideReason: "a".repeat(1001) },
      { id: "bad-by-type", type: "Applikation", name: "X", description: "", lifecycleOverrideBy: ["x"] },
      { id: "bad-by-len", type: "Applikation", name: "X", description: "", lifecycleOverrideBy: "u".repeat(201) },
      { id: "bad-at-date", type: "Produkt", name: "X", description: "", lifecycleOverrideAt: "inte-ett-datum" }
    ]) {
      const check = validateEANodePayload(badOverridePayload);
      assert.equal(check.valid, false, `Expected invalid override payload to fail: ${badOverridePayload.id}`);
    }

    // Migration 0006 idempotency + bad JSONB type cleanup + forward migration through 0008
    const preV3Dir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-v3-mig-"));
    const migDb = createPgliteDatabase(new PGlite());
    try {
      for (const f of [
        "0001_initial_schema.sql",
        "0002_yjs_room_updates.sql",
        "0003_ws_tickets.sql",
        "0004_broker_ticket_nonces.sql",
        "0005_metamodel_v2_trefoil_lcm_and_provenance.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, f), path.join(preV3Dir, f));
      }
      await runPendingMigrations(migDb, { migrationsDir: preV3Dir });

      await migDb.query(
        `INSERT INTO ea_nodes (id, type, name, description, props)
         VALUES ($1, 'Applikation', 'Corrupt Override App', 'Test', $2::jsonb)`,
        [
          "app-corrupt-ovr",
          JSON.stringify({
            actionManualOverride: "yes",
            stateManualOverride: 1,
            lifecycleOverrideReason: 42,
            lifecycleOverrideBy: ["bad"],
            lifecycleOverrideAt: 999
          })
        ]
      );

      await fs.copyFile(
        path.join(DEFAULT_MIGRATIONS_DIR, "0006_metamodel_v3_capability_lifecycle.sql"),
        path.join(preV3Dir, "0006_metamodel_v3_capability_lifecycle.sql")
      );
      const firstRun = await runPendingMigrations(migDb, { migrationsDir: preV3Dir });
      assert.deepEqual(firstRun.appliedVersions, ["0006_metamodel_v3_capability_lifecycle"]);
      const secondRun = await runPendingMigrations(migDb, { migrationsDir: preV3Dir });
      assert.deepEqual(secondRun.appliedVersions, []);

      const v3MetaRes = await migDb.query<{ value: string }>(
        "SELECT value FROM system_metadata WHERE key = 'metamodel_version'"
      );
      assert.equal(v3MetaRes.rows[0]?.value, "3");

      for (const f of [
        "0007_metamodel_v4_types_and_constraints.sql",
        "0008_discrete_entity_schema_v4.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, f), path.join(preV3Dir, f));
      }
      await runPendingMigrations(migDb, { migrationsDir: preV3Dir });

      const cleaned = await createRepositories(migDb).graph.getNodeById("app-corrupt-ovr");
      const cleanedRec = cleaned!.node as unknown as Record<string, unknown>;
      assert.equal(cleanedRec.actionManualOverride, undefined);
      assert.equal(cleanedRec.stateManualOverride, undefined);
      assert.equal(cleanedRec.lifecycleOverrideReason, undefined);
      assert.equal(cleanedRec.lifecycleOverrideBy, undefined);
      assert.equal(cleanedRec.lifecycleOverrideAt, undefined);
      assert.equal(validateEANodePayload(cleaned!.node).valid, true);

      const metaRes = await migDb.query<{ value: string }>(
        "SELECT value FROM system_metadata WHERE key = 'metamodel_version'"
      );
      assert.equal(metaRes.rows[0]?.value, "4");
    } finally {
      await migDb.close();
      await fs.rm(preV3Dir, { recursive: true, force: true });
    }

    // Seed landscape assertions (#301): uncovered, phase_out_risk, Produkt REALISES, Team link, override example
    const { nodes, edges } = generateDecoupledLandscape();
    for (const node of nodes) {
      const check = validateEANodePayload(node);
      assert.equal(check.valid, true, `Seed node ${node.id} invalid: ${check.valid ? "" : check.errors.join("; ")}`);
    }
    for (const edge of edges) {
      const check = validateEAEdgePayload(edge);
      assert.equal(check.valid, true, `Seed edge ${edge.id} invalid: ${check.valid ? "" : check.errors.join("; ")}`);
    }

    const nodeById = new Map(nodes.map(n => [n.id, n]));
    const capabilities = nodes.filter(n => n.type === "Formaga");
    const childrenByCap = new Map<string, string[]>();
    for (const edge of edges) {
      if (edge.type === "CHILD_OF") {
        const list = childrenByCap.get(edge.targetId) ?? [];
        list.push(edge.sourceId);
        childrenByCap.set(edge.targetId, list);
      }
    }
    const collectSubtreeIds = (capId: string): Set<string> => {
      const visited = new Set<string>([capId]);
      const queue = [capId];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const childId of childrenByCap.get(curr) ?? []) {
          if (!visited.has(childId)) {
            visited.add(childId);
            queue.push(childId);
          }
        }
      }
      return visited;
    };
    const realisesEdges = edges.filter(e => e.type === "REALISES");
    const uncoveredCaps = capabilities.filter(cap => {
      const subtree = collectSubtreeIds(cap.id);
      return !realisesEdges.some(e => subtree.has(e.targetId));
    });
    assert.ok(uncoveredCaps.length >= 1, "Seed must include at least 1 uncovered Formaga");

    const phaseOutRiskCaps = capabilities.filter(cap => {
      const subtree = collectSubtreeIds(cap.id);
      const sources = realisesEdges
        .filter(e => subtree.has(e.targetId))
        .map(e => nodeById.get(e.sourceId))
        .filter((n): n is EANode => Boolean(n));
      if (sources.length === 0) return false;
      const allMigrateOrEliminate = sources.every(
        s =>
          (s.type === "Applikation" ||
            s.type === "Service" ||
            s.type === "Komponent" ||
            s.type === "Integration" ||
            s.type === "Formaga" ||
            s.type === "Produkt") &&
          (s.portfolioAction === "Migrate" || s.portfolioAction === "Eliminate")
      );
      const hasSustainableTarget = sources.some(
        s =>
          (s.type === "Applikation" ||
            s.type === "Service" ||
            s.type === "Komponent" ||
            s.type === "Integration" ||
            s.type === "Formaga" ||
            s.type === "Produkt") &&
          s.architectureState === "Target" &&
          (s.portfolioAction === "Invest" || s.portfolioAction === "Tolerate")
      );
      return allMigrateOrEliminate && !hasSustainableTarget;
    });
    assert.ok(phaseOutRiskCaps.length >= 1, "Seed must include at least 1 Formaga in Utfasningsrisk");

    assert.equal(
      edges.some(e => e.type === "REALISES" && nodeById.get(e.sourceId)?.type === "Produkt" && nodeById.get(e.targetId)?.type === "Formaga"),
      true,
      "Seed must include optional Produkt -[REALISES]-> Formaga"
    );
    assert.equal(
      edges.some(
        e =>
          (e.type === "OWNED_BY" || e.type === "SUPPORTED_BY" || e.type === "SUPPORTS") &&
          ((nodeById.get(e.sourceId)?.type === "Formaga" && nodeById.get(e.targetId)?.type === "Team") ||
            (nodeById.get(e.sourceId)?.type === "Team" && nodeById.get(e.targetId)?.type === "Formaga"))
      ),
      true,
      "Seed must include Team organisational link on a Formaga"
    );
    assert.equal(
      nodes.some(
        n =>
          "actionManualOverride" in n &&
          n.actionManualOverride === true &&
          typeof n.lifecycleOverrideReason === "string" &&
          n.lifecycleOverrideReason.trim().length > 0
      ),
      true,
      "Seed must include a realistic manual lifecycle override example"
    );
  });

  it("enforces discriminated EANode boundaries, validates Process/Avvikelse/Formaga VF-ITP/Information tri-state and persists v4 nodes/edges in PGlite (#341)", async () => {
    const validProcess = validateEANodePayload({
      id: "proc-1",
      type: "Process",
      name: "Kundonboarding & Orderflöde",
      description: "Konceptuell värdeskapande affärsprocess (ej BPMN).",
      code: "PROC-01",
      processCategory: "Core",
      domainId: "dom-0",
      ownerPersonId: "person-1"
    });
    assert.equal(validProcess.valid, true);

    const validException = validateEANodePayload({
      id: "exc-1",
      type: "Avvikelse",
      name: "Tillfällig dispens från krypteringskrav i batchkö",
      description: "Tidsbegränsad riskacceptans under mainframe-avveckling.",
      code: "AVV-2026-01",
      exceptionDomain: "Security",
      severity: "High",
      status: "AcceptedRisk",
      expiresAt: "2027-06-30",
      ownerTeamId: "team-3",
      approvedByPersonId: "person-0",
      decisionId: "dec-arch-1",
      remediationPlan: "Ersätts av CloudPay händelseström.",
      affectedObjectIds: ["app-4", "srv-3"]
    });
    assert.equal(validException.valid, true);

    const validItpCap = validateEANodePayload({
      id: "cap-itp-5",
      type: "Formaga",
      name: "Kortlivad mTLS-certifikatutfärdning (Workload Identity)",
      description: "Plattformsförmåga på djup nivå 5.",
      perspective: "Platform",
      code: "ITP-04.2.1.1",
      level: 5,
      parentId: "cap-itp-4",
      capabilityCategory: "Supporting",
      strategicType: "Core_Operational",
      criticality: "Critical",
      maturityNow: 2,
      maturityTarget: 4,
      maturityNote: "Kräver SPIFFE/SPIRE-införande före NIS2-revision.",
      isDraft: true
    });
    assert.equal(validItpCap.valid, true);

    const validTriStateInfo = validateEANodePayload({
      id: "info-tristate",
      type: "Information",
      name: "Kundinteraktionsloggar",
      description: "Undermängd med delvis ej bedömda flaggor.",
      parentInformationId: "info-0",
      domain: "Kund & Digitala Kanaler",
      gdpr: null,
      article9Sensitive: null,
      nis2Scope: false,
      encryptionAtRest: null
    });
    assert.equal(validTriStateInfo.valid, true);
    if (validTriStateInfo.valid && validTriStateInfo.value.type === "Information") {
      assert.equal(validTriStateInfo.value.parentInformationId, "info-0");
      assert.equal(validTriStateInfo.value.gdpr, null);
      assert.equal(validTriStateInfo.value.article9Sensitive, null);
      assert.equal(validTriStateInfo.value.nis2Scope, false);
      assert.equal(validTriStateInfo.value.encryptionAtRest, null);
      assert.equal(isTechnicalEANode(validTriStateInfo.value), false);
    }

    const validProduct = validateEANodePayload({
      id: "prod-sv",
      type: "Produkt",
      name: "Sovereign Billing SaaS",
      description: "Produkt med driftpartners",
      vendorId: "vendor-0",
      infraOwnerId: "vendor-5",
      serviceVendorIds: ["vendor-5", "vendor-1"],
      isCandidate: false
    });
    assert.equal(validProduct.valid, true);

    // Discriminated type boundary rejections: governance objects cannot carry execution/LCM fields,
    // and Produkt vs Leverantor cannot mix foreign type fields
    for (const invalidNode of [
      { id: "bad-person-lcm", type: "Person", name: "Alex", description: "", operationalState: "Active" },
      { id: "bad-team-lcm", type: "Team", name: "T", description: "", lifecycleState: "Live" },
      { id: "bad-info-tempo", type: "Information", name: "Info", description: "", tempo: 12 },
      { id: "bad-info-debt", type: "Information", name: "Info", description: "", workState: "Planned" },
      { id: "bad-proc-deploy", type: "Process", name: "P", description: "", deployModel: "ContainerApp" },
      { id: "bad-proc-cat", type: "Process", name: "P", description: "", processCategory: "Unknown" },
      { id: "bad-avv-debt", type: "Avvikelse", name: "A", description: "", techDebt: "High" },
      { id: "bad-avv-dom", type: "Avvikelse", name: "A", description: "", exceptionDomain: "Legal" },
      { id: "bad-avv-stat", type: "Avvikelse", name: "A", description: "", status: "Dismissed" },
      { id: "bad-cap-persp", type: "Formaga", name: "C", description: "", perspective: "External" },
      { id: "bad-cap-lvl", type: "Formaga", name: "C", description: "", level: 0 },
      { id: "bad-prod-debt", type: "Produkt", name: "P", description: "", techDebt: "Low" },
      { id: "bad-prod-org", type: "Produkt", name: "P", description: "", orgNumber: "556000-0001" },
      { id: "bad-prod-vdom", type: "Produkt", name: "P", description: "", vendorDomain: "example.org" },
      { id: "bad-ven-cat", type: "Leverantor", name: "V", description: "", productCategory: "SaaS_Application" },
      { id: "bad-ven-sv", type: "Leverantor", name: "V", description: "", serviceVendorIds: ["vendor-5"] }
    ]) {
      const check = validateEANodePayload(invalidNode);
      assert.equal(check.valid, false, `Expected '${invalidNode.id}' to be rejected by discriminated v4 validator`);
    }

    // Verify new canonical edge types
    for (const edgeType of [
      "SUPPORTS_CAPABILITY",
      "USES_INFORMATION",
      "SUPPORTED_BY_TECH",
      "APPLIES_TO",
      "SERVICE_VENDOR"
    ] as const) {
      assert.equal(
        validateEAEdgePayload({ id: `e-${edgeType}`, sourceId: "n1", targetId: "n2", type: edgeType }).valid,
        true
      );
    }

    // PGlite behavioral persistence & readiness check after 0007 + 0008 CTI migration
    const sqlDb = createPgliteDatabase(new PGlite());
    try {
      const mig = await runPendingMigrations(sqlDb);
      assert.equal(mig.appliedVersions.includes("0007_metamodel_v4_types_and_constraints"), true);
      assert.equal(mig.appliedVersions.includes("0008_discrete_entity_schema_v4"), true);
      const readiness = await checkDatabaseReadiness(sqlDb);
      assert.equal(readiness.ready, true);
      assert.equal(readiness.metamodelVersion, 4);

      await seedDatabase(sqlDb);
      const repos = createRepositories(sqlDb);
      await repos.graph.upsertNode({
        id: "cap-itp-4",
        type: "Formaga",
        name: "Plattformsidentitet L4",
        description: "L4 ITP-förälder för nivå 5-test",
        perspective: "Platform",
        code: "ITP-04.2.1",
        level: 4
      });
      if (validProcess.valid) await repos.graph.upsertNode(validProcess.value);
      if (validException.valid) await repos.graph.upsertNode(validException.value);
      if (validItpCap.valid) await repos.graph.upsertNode(validItpCap.value);
      if (validTriStateInfo.valid) await repos.graph.upsertNode(validTriStateInfo.value);

      await repos.graph.upsertEdge({
        id: "e-proc-cap",
        sourceId: "proc-1",
        targetId: "cap-itp-5",
        type: "SUPPORTS_CAPABILITY"
      });
      await repos.graph.upsertEdge({
        id: "e-avv-info",
        sourceId: "exc-1",
        targetId: "info-tristate",
        type: "APPLIES_TO"
      });

      const loadedProc = await repos.graph.getNodeById("proc-1");
      assert.equal(loadedProc?.node.type, "Process");
      const loadedExc = await repos.graph.getNodeById("exc-1");
      assert.equal(loadedExc?.node.type, "Avvikelse");
      const loadedInfo = await repos.graph.getNodeById("info-tristate");
      assert.equal(loadedInfo?.node.type, "Information");
      if (loadedInfo?.node.type === "Information") {
        assert.equal(loadedInfo.node.gdpr, null);
      }
      const loadedEdge = await repos.graph.getEdgeById("e-proc-cap");
      assert.equal(loadedEdge?.edge.type, "SUPPORTS_CAPABILITY");
    } finally {
      await sqlDb.close();
    }
  });
});
