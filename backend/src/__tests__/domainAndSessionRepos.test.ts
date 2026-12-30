import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  OptimisticLockConflictError,
  createPgDatabase,
  createPgliteDatabase,
  createRepositories,
  deriveSessionTokenHash,
  runPendingMigrations,
  type SqlDatabase
} from "../db";
import type { InitiativeRecord } from "../services/initiativesEngine";
import type { ProcurementRecord } from "../services/procurementEngine";
import type { FieldProposalRecord } from "../services/proposalsEngine";

async function runDomainAndSessionSuite(db: SqlDatabase): Promise<void> {
  await runPendingMigrations(db);
  const repos = createRepositories(db);

  // -------------------------------------------------------------------------
  // 1. governanceRepo: proposals + 409 lock + ignored_dedup_keys + quality_seals + append-only audit_events
  // -------------------------------------------------------------------------
  const fieldProposal: FieldProposalRecord = {
    id: "fp-1",
    title: "Update SLO",
    agentSource: "Scanner Agent",
    targetId: "app-0",
    targetEntity: "Customer Portal",
    targetType: "Applikation",
    field: "targetAvailabilitySlo",
    currentValue: "99.9%",
    proposedValue: "99.99%",
    confidence: 95,
    rationale: "Observed HA",
    status: "pending",
    timestamp: "2026-12-10T10:00:00.000Z"
  };

  const savedProposal = await repos.governance.upsertFieldProposal(fieldProposal);
  assert.equal(savedProposal.revision, 1);

  await assert.rejects(
    () =>
      repos.governance.decideProposal({
        id: "fp-1",
        decision: "accepted",
        reviewedBy: "Arkitekt",
        expectedRevision: 99
      }),
    OptimisticLockConflictError
  );

  const decidedProposal = await repos.governance.decideProposal({
    id: "fp-1",
    decision: "accepted",
    reviewedBy: "Arkitekt",
    reviewedByEmail: "arkitekt@example.org",
    comment: "Ser bra ut",
    expectedRevision: 1
  });
  assert.ok(decidedProposal);
  assert.equal(decidedProposal.revision, 2);
  assert.equal(decidedProposal.record.status, "accepted");
  assert.equal(decidedProposal.record.reviewedByEmail, "arkitekt@example.org");

  await repos.governance.ignoreDedupKey("edge::a->b", "Arkitekt", "Intentional duplication");
  assert.equal(await repos.governance.isDedupKeyIgnored("edge::a->b"), true);
  assert.deepEqual(await repos.governance.listIgnoredDedupKeys(), ["edge::a->b"]);
  await repos.governance.unignoreDedupKey("edge::a->b");
  assert.equal(await repos.governance.isDedupKeyIgnored("edge::a->b"), false);

  // Append-only audit_events: INSERT succeeds, UPDATE & DELETE must be blocked by PL/pgSQL trigger
  await repos.governance.appendAuditEvent({
    id: "audit-1",
    eventType: "PROPOSAL_DECIDED",
    entityType: "proposal",
    entityId: "fp-1",
    actorName: "Arkitekt",
    actorEmail: "arkitekt@example.org",
    authMethod: "oidc",
    source: "UI",
    payload: { decision: "accepted" }
  });
  const audits = await repos.governance.listAuditEvents({ entityType: "proposal", entityId: "fp-1" });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].authMethod, "oidc");

  await assert.rejects(
    () => db.query("UPDATE audit_events SET actor_name = 'Tampered' WHERE id = $1", ["audit-1"]),
    /append-only/
  );
  await assert.rejects(
    () => db.query("DELETE FROM audit_events WHERE id = $1", ["audit-1"]),
    /append-only/
  );

  // Quality seals & quality_exceptions linked to ea_objects with ON DELETE CASCADE
  await repos.graph.upsertNode({
    id: "app-seal-test",
    type: "Applikation",
    name: "Seal App",
    description: "App under quality seal"
  });
  const seal = await repos.governance.upsertQualitySeal({
    nodeId: "app-seal-test",
    status: "Bekräftad",
    confirmedBy: "Arkitekt",
    confirmedByEmail: "arkitekt@example.org",
    confirmedAt: "2026-12-12T12:00:00.000Z",
    needsReview: false
  });
  assert.equal(seal.status, "Bekräftad");

  const broken = await repos.governance.breakQualitySeal(
    "app-seal-test",
    "EOL Scanner",
    "EOL detected"
  );
  assert.ok(broken);
  assert.equal(broken.status, "Behöver kontroll");
  assert.equal(broken.needsReview, true);

  // Epistemic quality_exceptions CRUD + CHECK/UNIQUE/FK + ON DELETE CASCADE
  const qeSaved = await repos.governance.upsertQualityException({
    id: "qe-1",
    objectId: "app-seal-test",
    objectType: "Applikation",
    exceptionScope: "MissingInformationLink",
    reason: "Utredd statisk portal utan verksamhetsinformation.",
    registeredBy: "anna@example.org",
    reviewBy: "2027-06-30"
  });
  assert.equal(qeSaved.id, "qe-1");
  assert.equal(qeSaved.exceptionScope, "MissingInformationLink");
  assert.equal(
    (await repos.governance.listQualityExceptions({ objectId: "app-seal-test" })).length,
    1
  );
  assert.equal((await repos.governance.getQualityExceptionById("qe-1"))?.objectId, "app-seal-test");

  await assert.rejects(() =>
    db.query(
      `INSERT INTO quality_exceptions (id, object_id, object_type, exception_scope, reason, registered_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      ["qe-short", "app-seal-test", "Applikation", "MissingComponentLink", "kort", "anna@example.org"]
    )
  );
  await assert.rejects(() =>
    db.query(
      `INSERT INTO quality_exceptions (id, object_id, object_type, exception_scope, reason, registered_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      ["qe-bad-fk", "app-seal-test", "Service", "MissingComponentLink", "Giltig motivering men fel typ", "anna@example.org"]
    )
  );
  await assert.rejects(() =>
    db.query(
      `INSERT INTO quality_exceptions (id, object_id, object_type, exception_scope, reason, registered_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      ["qe-dup", "app-seal-test", "Applikation", "MissingInformationLink", "Dubblett för samma scope", "anna@example.org"]
    )
  );

  await repos.graph.deleteNode("app-seal-test");
  assert.equal(await repos.governance.getQualitySeal("app-seal-test"), null);
  assert.equal(await repos.governance.getQualityExceptionById("qe-1"), null);

  await repos.graph.upsertNode({
    id: "app-qe-del",
    type: "Applikation",
    name: "Delete QE App",
    description: "Explicit delete check"
  });
  await repos.governance.upsertQualityException({
    id: "qe-del-1",
    objectId: "app-qe-del",
    objectType: "Applikation",
    exceptionScope: "MissingDomainLink",
    reason: "Korsdomänbaserad teknisk hjälpapplikation.",
    registeredBy: "anna@example.org"
  });
  assert.equal(await repos.governance.deleteQualityException("qe-del-1"), true);
  assert.equal(await repos.governance.getQualityExceptionById("qe-del-1"), null);
  await repos.graph.deleteNode("app-qe-del");

  // -------------------------------------------------------------------------
  // 2. transformationRepo: initiatives + impacts + scenarios + libraries + procurements + assessments + soundings
  // -------------------------------------------------------------------------
  await repos.graph.upsertNodesBatch([
    {
      id: "cap-billing",
      type: "Formaga",
      name: "Fakturering & Betalning",
      description: "Förmåga som äger billing",
      perspective: "Business",
      level: 1
    },
    {
      id: "app-billing",
      type: "Applikation",
      name: "CloudPay",
      description: "Ny betalningsapplikation"
    }
  ]);

  const initiative: InitiativeRecord = {
    id: "init-1",
    name: "Cloud Billing Shift",
    level: "Slag",
    description: "Replace legacy mainframe billing",
    status: "Utredning",
    scopeAnchorIds: ["cap-billing"],
    options: [],
    impacts: [
      {
        id: "imp-1",
        objectId: "app-billing",
        objectName: "CloudPay",
        objectType: "Applikation",
        changeType: "Införs",
        changeCategories: ["Nybyggnation"]
      }
    ],
    roles: [],
    selectedLibraryReqIds: ["SEC-001"],
    frozenBaselines: [],
    p25Review: { status: "Ej prövad" }
  };

  const savedInit = await repos.transformation.upsertInitiative(initiative);
  assert.equal(savedInit.revision, 1);
  const objImpacts = await repos.transformation.listImpactsForObject("app-billing");
  assert.equal(objImpacts.length, 1);
  assert.equal(objImpacts[0].initiativeId, "init-1");

  await assert.rejects(
    () => repos.transformation.upsertInitiative(initiative, { expectedRevision: 42 }),
    OptimisticLockConflictError
  );

  await repos.transformation.upsertScenario({
    id: "scen-1",
    name: "Target 2027",
    description: "Event-driven billing",
    status: "Aktiv"
  });
  const scenarios = await repos.transformation.listScenarios();
  assert.equal(scenarios.length, 1);

  await repos.transformation.upsertRequirementLibraryVersion({
    versionNumber: 1,
    versionLabel: "v1.0",
    publishedAt: "2026-10-01T00:00:00.000Z",
    publishedBy: "Chefsarkitekt",
    immutable: true,
    changeSummary: "Baseline library",
    requirements: []
  });
  await repos.transformation.upsertCustomRequirement({
    id: "EGEN-001",
    initiativeId: "init-1",
    area: "Säkerhet",
    title: "SSO krävs",
    requirementText: "Stöd för OIDC",
    mustOrShould: "Skall",
    deliveryForms: ["SaaS"],
    leveransformer: ["SaaS"],
    createdBy: "Arkitekt",
    createdAt: "2026-12-01T00:00:00.000Z"
  });
  assert.equal((await repos.transformation.listRequirementLibraryVersions()).length, 1);
  assert.equal((await repos.transformation.listCustomRequirements({ initiativeId: "init-1" })).length, 1);

  const procurement: ProcurementRecord = {
    id: "proc-1",
    initiativeId: "init-1",
    title: "Upphandling Betalning",
    type: "SaaS-upphandling",
    description: "Ny betalplattform",
    createdAt: "2026-12-01T00:00:00.000Z",
    createdBy: "Arkitekt",
    libraryVersionNumber: 1,
    kravurvalState: "Utkast",
    selectedImpactIds: ["imp-1"],
    selectedCapabilityIds: ["cap-billing"],
    requirements: [],
    reviewedObjects: [],
    goNoGoDecision: {
      id: "dec-gng",
      gateKind: "GoNoGo",
      title: "Go/No-Go",
      status: "Utredning",
      options: []
    },
    valDecision: {
      id: "dec-val",
      gateKind: "Val",
      title: "Val",
      status: "Utredning",
      options: [
        {
          id: "opt-1",
          name: "NordicPay Cloud",
          deliveryForm: "SaaS"
        }
      ]
    },
    events: []
  };

  const savedProc = await repos.transformation.upsertProcurement(procurement);
  assert.equal(savedProc.revision, 1);
  await assert.rejects(
    () => repos.transformation.upsertProcurement(procurement, { expectedRevision: 5 }),
    OptimisticLockConflictError
  );

  const savedAssessment = await repos.transformation.upsertAssessment({
    id: "ass-1",
    procurementId: "proc-1",
    decisionId: "dec-val",
    optionId: "opt-1",
    requirementId: "EGEN-001",
    varde: "Uppfyllt",
    lage: "Bekräftat",
    nyaBelaggEfterBekraftelse: 0,
    belagg: []
  });
  assert.equal(savedAssessment.revision, 1);
  assert.equal(
    (await repos.transformation.listAssessmentsForProcurement("proc-1")).length,
    1
  );

  await repos.transformation.recordMarketSounding({
    id: "ms-1",
    procurementId: "proc-1",
    decisionId: "dec-val",
    optionName: "NordicPay Cloud",
    vendorName: "NordicPay AB",
    vendorDomain: "nordicpay.se",
    status: "recorded",
    note: "Initial RFI response"
  });
  assert.equal((await repos.transformation.listMarketSoundings("proc-1")).length, 1);

  // -------------------------------------------------------------------------
  // 3. workspaceRepo: folders + boards (409) + board_pages + page_versions
  // -------------------------------------------------------------------------
  await repos.workspace.upsertFolder({
    id: "fld-1",
    name: "Målarkitektur",
    sortOrder: 1
  });
  const board = await repos.workspace.upsertBoard({
    id: "brd-1",
    folderId: "fld-1",
    name: "Betalningsflöde",
    description: "EA Studio board",
    pages: [{ id: "pg-1", name: "Nuläge" }]
  });
  assert.equal(board.revision, 1);

  await assert.rejects(
    () =>
      repos.workspace.upsertBoard(
        { id: "brd-1", name: "Stale update" },
        { expectedRevision: 99 }
      ),
    OptimisticLockConflictError
  );

  const pages = await repos.workspace.listPagesForBoard("brd-1");
  assert.equal(pages.length, 1);
  assert.equal(pages[0].id, "pg-1");
  assert.equal(pages[0].architectureState, "Target");
  assert.equal(pages[0].reviewStatus, "Draft");
  assert.equal(pages[0].revision, 1);

  const updatedPage = await repos.workspace.upsertBoardPage(
    {
      id: "pg-1",
      boardId: "brd-1",
      name: "Nuläge uppdaterad",
      architectureState: "AsIs",
      reviewStatus: "InReview",
      nodes: [{ id: "n1", type: "appNode", position: { x: 10, y: 20 }, data: { label: "Kärnsystem" } }],
      edges: []
    },
    { expectedRevision: 1 }
  );
  assert.equal(updatedPage.revision, 2);

  await assert.rejects(
    () =>
      repos.workspace.upsertBoardPage(
        { id: "pg-1", boardId: "brd-1", name: "Stale page" },
        { expectedRevision: 1 }
      ),
    OptimisticLockConflictError
  );

  await repos.workspace.savePageVersionSnapshot({
    id: "pv-1",
    boardId: "brd-1",
    pageId: "pg-1",
    versionNumber: 1,
    pageName: "Nuläge",
    label: "v1 baseline",
    savedBy: "Arkitekt",
    savedAt: "2026-12-12T10:00:00.000Z",
    revision: 1,
    nodesCount: 1,
    edgesCount: 0,
    nodes: [{ id: "n1" }],
    edges: []
  });
  const pageVersions = await repos.workspace.listPageVersions("brd-1", "pg-1");
  assert.equal(pageVersions.length, 1);
  assert.equal(pageVersions[0].label, "v1 baseline");

  // -------------------------------------------------------------------------
  // 4. sessionRepo: HKDF digest lookup + create + verify + expiry + revoke
  // -------------------------------------------------------------------------
  const rawToken = "signed-session-token-example-xyz";
  const digest = deriveSessionTokenHash(rawToken);
  assert.equal(digest.length, 64);
  assert.notEqual(digest, rawToken);

  const future = new Date(Date.now() + 3600_000);
  await repos.session.createSession(
    rawToken,
    {
      name: "Anna Arkitekt",
      email: "anna@example.org",
      authMethod: "oidc",
      picture: "https://example.invalid/avatar.png"
    },
    future
  );

  const verified = await repos.session.verifyActiveSession(rawToken);
  assert.ok(verified);
  assert.equal(verified.email, "anna@example.org");
  assert.equal(verified.authMethod, "oidc");

  // Expired check
  assert.equal(
    await repos.session.verifyActiveSession(rawToken, new Date(Date.now() + 7200_000)),
    null
  );

  // Explicit revocation
  assert.equal(await repos.session.revokeSession(rawToken), true);
  assert.equal(await repos.session.verifyActiveSession(rawToken), null);

  // Email-wide revocation
  await repos.session.createSession(
    "token-2",
    { name: "Anna Arkitekt", email: "anna@example.org", authMethod: "dev_password" },
    future
  );
  assert.equal(await repos.session.revokeSessionsForEmail("anna@example.org"), 1);
  assert.equal(await repos.session.verifyActiveSession("token-2"), null);
}

describe("Epic 3 Del 3: Governance, Transformation, Workspace & Session PostgreSQL Repos (#173)", () => {
  it("verifies all Modul 3, 4, 5 & 7 repositories, triggers and constraints on PGlite", async () => {
    const db = createPgliteDatabase(new PGlite());
    try {
      await runDomainAndSessionSuite(db);
    } finally {
      await db.close();
    }
  });

  it("verifies all Modul 3, 4, 5 & 7 repositories against PostgreSQL when DATABASE_URL is configured", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return;
    }

    const schemaName = `test_domain_repos_${Date.now()}`;
    const adminDb = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);

    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      await runDomainAndSessionSuite(pgDb);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });
});
