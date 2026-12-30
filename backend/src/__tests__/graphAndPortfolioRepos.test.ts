import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import type { EAEdge, EANode } from "../types/coreTypes";
import {
  OptimisticLockConflictError,
  createPgDatabase,
  createPgliteDatabase,
  type SqlDatabase
} from "../db/database";
import { runPendingMigrations } from "../db/migrator";
import { createGraphRepo, createSqlGraphStoreAdapter } from "../db/repos/graphRepo";
import { createPortfolioRepo } from "../db/repos/portfolioRepo";

async function runGraphAndPortfolioSuite(db: SqlDatabase): Promise<void> {
  await runPendingMigrations(db);

  const graphRepo = createGraphRepo(db);
  const adapter = createSqlGraphStoreAdapter(db);
  const portfolioRepo = createPortfolioRepo(db);

  // 1. Boundary validation + raw SQL CHECK constraints block retired node & edge types
  await assert.rejects(
    () =>
      graphRepo.upsertNode({
        id: "bad-node",
        type: "System" as EANode["type"],
        name: "Legacy System",
        description: "Retired"
      }),
    /Ogiltig/
  );
  await assert.rejects(
    () =>
      db.query(
        "INSERT INTO ea_objects (id, object_type, name, description) VALUES ($1, $2, $3, $4)",
        ["sql-bad-node", "Verksamhetsprodukt", "Legacy", "Retired"]
      )
  );

  // 2. JSONB property round-trip + Optimistic locking (409)
  const capL1: EANode = {
    id: "cap-l1",
    type: "Formaga",
    name: "Kundhantering L1",
    description: "Top-level",
    level: 1
  };
  const capL2: EANode = {
    id: "cap-l2",
    type: "Formaga",
    name: "Fakturering L2",
    description: "Mid-level",
    level: 2,
    parentId: "cap-l1"
  };
  const capL3: EANode = {
    id: "cap-l3",
    type: "Formaga",
    name: "Autogiro L3",
    description: "Leaf capability",
    level: 3
  };
  const appBilling: EANode = {
    id: "app-billing",
    type: "Applikation",
    name: "CloudPay",
    description: "Payment core",
    criticality: "High",
    confirmedAt: "2026-12-01T10:00:00.000Z"
  };
  const svcApi: EANode = {
    id: "svc-api",
    type: "Service",
    name: "Payment API",
    description: "REST API"
  };
  const infoLedger: EANode = {
    id: "info-ledger",
    type: "Information",
    name: "Reskontra",
    description: "Master data",
    domain: "Ekonomi"
  };
  const vendorNordic: EANode = {
    id: "vend-nordic",
    type: "Leverantor",
    name: "Nordic SaaS AB",
    description: "Supplier",
    vendorDomain: "nordicsaas.se"
  };
  const compKafka: EANode = {
    id: "comp-kafka",
    type: "Komponent",
    name: "Kafka Broker",
    description: "Event backbone",
    componentType: "PlatformService"
  };
  const compPg: EANode = {
    id: "comp-pg",
    type: "Komponent",
    name: "PostgreSQL",
    description: "Relational engine",
    componentType: "PlatformService"
  };
  const appLeafHop4: EANode = {
    id: "app-hop4",
    type: "Applikation",
    name: "Archive 3",
    description: "3 hops away from root"
  };
  const appBeyondHop3: EANode = {
    id: "app-hop4-beyond",
    type: "Applikation",
    name: "Archive 4",
    description: "4 hops away from root (excluded by maxHops=3)"
  };

  await graphRepo.upsertNodesBatch([
    capL1,
    capL2,
    capL3,
    appBilling,
    svcApi,
    infoLedger,
    vendorNordic,
    compKafka,
    compPg,
    appLeafHop4,
    appBeyondHop3
  ]);

  const savedVendor = await graphRepo.getNodeById("vend-nordic");
  assert.ok(savedVendor);
  assert.equal(savedVendor.revision, 1);
  if (savedVendor.node.type !== "Leverantor") assert.fail("Expected Leverantor node");
  assert.equal(savedVendor.node.vendorDomain, "nordicsaas.se");

  const updatedVendor = await graphRepo.upsertNode(
    { ...vendorNordic, description: "Updated supplier" },
    { expectedRevision: 1 }
  );
  assert.equal(updatedVendor.revision, 2);

  await assert.rejects(
    () =>
      graphRepo.upsertNode(
        { ...vendorNordic, description: "Stale write" },
        { expectedRevision: 1 }
      ),
    (err: unknown) => {
      assert.ok(err instanceof OptimisticLockConflictError);
      assert.equal(err.statusCode, 409);
      assert.equal(err.actualRevision, 2);
      return true;
    }
  );

  // 3. Edge CHECK constraint, S/L/A + viaComponentIds, and edge 409 optimistic locking
  await assert.rejects(() =>
    db.query(
      "INSERT INTO architecture_relations (id, source_id, source_type, target_id, target_type, relation_type) VALUES ($1, $2, $3, $4, $5, $6)",
      ["sql-bad-edge", "app-billing", "Applikation", "cap-l3", "Formaga", "REALIZES"]
    )
  );
  await assert.rejects(() =>
    db.query(
      "INSERT INTO capability_realisations (id, capability_id, realiser_id, realiser_type) VALUES ($1, $2, $3, $4)",
      ["sql-bad-type-fk", "cap-l3", "app-billing", "Service"]
    )
  );

  const slaEdge: EAEdge = {
    id: "edge-app-info",
    sourceId: "app-billing",
    targetId: "info-ledger",
    type: "ACCESSES",
    coupling: 0.75,
    contract: "OpenAPI v3",
    move: "Stabilize",
    creates: true,
    reads: true,
    updates: false,
    viaComponentIds: ["comp-kafka"]
  };
  const savedEdge = await graphRepo.upsertEdge(slaEdge);
  assert.equal(savedEdge.revision, 1);
  assert.equal(savedEdge.edge.creates, true);
  assert.equal(savedEdge.edge.reads, true);
  assert.equal(savedEdge.edge.updates, false);
  assert.deepEqual(savedEdge.edge.viaComponentIds, ["comp-kafka"]);
  assert.equal(savedEdge.edge.contract, "OpenAPI v3");
  assert.equal(savedEdge.edge.move, "Stabilize");

  await assert.rejects(
    () => graphRepo.upsertEdge({ ...slaEdge, coupling: 0.9 }, { expectedRevision: 99 }),
    OptimisticLockConflictError
  );

  // 4. WITH RECURSIVE L3 -> L2 -> L1 Capability Realisation Rollup
  await graphRepo.upsertEdgesBatch([
    { id: "e-cap-child", sourceId: "cap-l3", targetId: "cap-l2", type: "CHILD_OF" },
    { id: "e-app-cap3", sourceId: "app-billing", targetId: "cap-l3", type: "REALISES" },
    { id: "e-svc-cap2", sourceId: "svc-api", targetId: "cap-l2", type: "REALISES" }
  ]);

  const rollup = await graphRepo.queryCapabilityRealisationRollup();
  const byCapId = new Map(rollup.map((r) => [r.capabilityId, r]));
  assert.deepEqual(byCapId.get("cap-l3")?.directRealisingIds, ["app-billing"]);
  assert.deepEqual(byCapId.get("cap-l3")?.rolledUpRealisingIds, ["app-billing"]);
  assert.deepEqual(byCapId.get("cap-l2")?.directRealisingIds, ["svc-api"]);
  assert.deepEqual(byCapId.get("cap-l2")?.rolledUpRealisingIds, ["app-billing", "svc-api"]);
  assert.deepEqual(byCapId.get("cap-l1")?.directRealisingIds, []);
  assert.deepEqual(byCapId.get("cap-l1")?.rolledUpRealisingIds, ["app-billing", "svc-api"]);

  // 5. WITH RECURSIVE 1-3 hop Blast Radius with cycles & hop ceiling
  await graphRepo.upsertEdgesBatch([
    { id: "e-app-svc", sourceId: "app-billing", targetId: "svc-api", type: "EXPOSES_SERVICE" },
    { id: "e-info-vend", sourceId: "info-ledger", targetId: "vend-nordic", type: "OWNED_BY" },
    { id: "e-vend-hop4", sourceId: "vend-nordic", targetId: "app-hop4", type: "SUPPLIES" },
    { id: "e-hop4-beyond", sourceId: "app-hop4", targetId: "app-hop4-beyond", type: "FLOWS_TO" },
    // Explicit cycle back through svc-api <-> vend-nordic
    { id: "e-vend-cycle", sourceId: "vend-nordic", targetId: "svc-api", type: "SUPPORTS" }
  ]);

  const blast2 = await graphRepo.queryBlastRadius("app-billing", 2);
  const blast2Map = new Map(blast2.impactedNodes.map((n) => [n.node.id, n.hopDistance]));
  assert.equal(blast2Map.get("info-ledger"), 1);
  assert.equal(blast2Map.get("vend-nordic"), 2);
  assert.equal(blast2Map.get("cap-l2"), 2);
  assert.equal(blast2Map.get("app-hop4"), undefined);
  assert.equal(blast2Map.get("app-hop4-beyond"), undefined);

  const blast3 = await graphRepo.queryBlastRadius("app-billing", 3);
  const blast3Map = new Map(blast3.impactedNodes.map((n) => [n.node.id, n.hopDistance]));
  assert.equal(blast3Map.get("app-hop4"), 3);
  assert.equal(blast3Map.get("app-hop4-beyond"), undefined);
  assert.ok(blast3.traversedEdgeIds.length >= 4);

  // 6. ON DELETE CASCADE removes incident edges automatically
  await adapter.deleteNode("info-ledger");
  const deletedEdge = await graphRepo.getEdgeById("edge-app-info");
  assert.equal(deletedEdge, null);

  // 7. portfolioRepo CRUD: lifecycle_records, replacements (ON DELETE SET NULL), horizon_signals
  await portfolioRepo.upsertComponentVersion({
    id: "cver-pg-17",
    componentId: "comp-pg",
    componentName: "PostgreSQL",
    eolProductSlug: "postgresql",
    versionCycle: "17",
    fullVersion: "17.2",
    releaseDate: "2024-09-26",
    eolDate: "2029-11-08",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-12-10T00:00:00.000Z"
  });
  await portfolioRepo.upsertReplacement({
    id: "rep-1",
    appId: "app-billing",
    componentId: "comp-pg",
    versionId: "cver-pg-17",
    replacementTargetId: "comp-pg-17",
    notes: "Upgraded to PG17"
  });
  const repsBefore = await portfolioRepo.listReplacements({ appId: "app-billing" });
  assert.equal(repsBefore.length, 1);
  assert.equal(repsBefore[0].versionId, "cver-pg-17");

  await portfolioRepo.deleteComponentVersion("cver-pg-17");
  const repsAfter = await portfolioRepo.listReplacements({ appId: "app-billing" });
  assert.equal(repsAfter.length, 1);
  assert.equal(repsAfter[0].versionId, undefined);

  await portfolioRepo.upsertHorizonSignal({
    id: "sig-custom-1",
    title: "EOL alert",
    category: "EOL / Roadmap-avbrott",
    severity: "Critical",
    sourceName: "Vendor",
    publishedAt: "2026-12-15",
    targetKeywords: ["postgres"],
    summary: "Security EOL approaching",
    recommendedAction: "Migrate"
  });
  const acked = await portfolioRepo.acknowledgeHorizonSignal(
    "sig-custom-1",
    "Chefsarkitekt",
    "Planerad uppgradering Q1"
  );
  assert.ok(acked);
  assert.equal(acked.alertStatus, "acknowledged");
  assert.equal(acked.acknowledgedBy, "Chefsarkitekt");

  // 8. CTI schema verification: retired tables dropped, discrete tables + views exist with ZERO jsonb columns
  for (const retiredTable of ["ea_nodes", "ea_edges", "replacements", "portfolio_replacement_candidates"]) {
    const regRes = await db.query<{ reg: string | null }>("SELECT to_regclass($1) AS reg", [retiredTable]);
    assert.equal(regRes.rows[0]?.reg, null, `Retired table '${retiredTable}' must be dropped by 0008`);
  }
  for (const activeObj of [
    "ea_objects",
    "persons",
    "teams",
    "vendors",
    "products",
    "product_domains",
    "capabilities",
    "processes",
    "information_assets",
    "architecture_exceptions",
    "applications",
    "services",
    "components",
    "integrations",
    "capability_realisations",
    "process_links",
    "information_handlings",
    "object_team_roles",
    "team_memberships",
    "architecture_relations",
    "object_component_versions",
    "replacement_analyses",
    "quality_exceptions",
    "v_ea_objects",
    "v_ea_edges"
  ]) {
    const regRes = await db.query<{ reg: string | null }>("SELECT to_regclass($1) AS reg", [activeObj]);
    assert.ok(regRes.rows[0]?.reg, `Expected CTI table/view '${activeObj}' to exist`);
  }
  const jsonbRes = await db.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND udt_name = 'jsonb'
       AND table_name IN (
         'ea_objects', 'persons', 'teams', 'vendors', 'products', 'product_domains',
         'capabilities', 'processes', 'information_assets', 'architecture_exceptions',
         'applications', 'services', 'components', 'integrations',
         'capability_realisations', 'process_links', 'information_handlings',
         'object_team_roles', 'team_memberships', 'architecture_relations',
         'object_component_versions', 'replacement_analyses', 'portfolio_obsolescence',
         'horizon_signals', 'quality_exceptions'
       )`
  );
  assert.deepEqual(jsonbRes.rows, [], "Core CTI entity, relation & portfolio tables must have zero JSONB columns");

  // 9. Parent delete protection (ON DELETE NO ACTION DEFERRABLE)
  await assert.rejects(() => graphRepo.deleteNode("cap-l1"));

  // 10. Single-source-of-truth projection & edge sync + L1..L5 capability rollup + Service component version
  await graphRepo.upsertNodesBatch([
    { id: "dom-cti", type: "Produktomrade", name: "CTI Domän", description: "Domän" },
    { id: "vend-sv", type: "Leverantor", name: "Driftpartner AB", description: "Driftpartner" },
    { id: "prod-cti", type: "Produkt", name: "Billing SaaS", description: "Produkt", vendorId: "vend-nordic", serviceVendorIds: ["vend-sv"] },
    { id: "cap-l4", type: "Formaga", name: "Korttokenisering L4", description: "L4", level: 4, parentId: "cap-l3" },
    { id: "cap-l5", type: "Formaga", name: "HSM Nyckelrotation L5", description: "L5", level: 5, parentId: "cap-l4" },
    { id: "avv-cti", type: "Avvikelse", name: "Dispens CTI", description: "Dispens", exceptionDomain: "Security", severity: "Medium", status: "AcceptedRisk", affectedObjectIds: ["app-billing", "svc-api"] }
  ]);
  await graphRepo.upsertEdge({
    id: "e-app-cap5",
    sourceId: "app-billing",
    targetId: "cap-l5",
    type: "REALISES"
  });

  // Setting domainId via upsertNode projects a single BELONGS_TO_DOMAIN edge; deleting clears domainId
  await graphRepo.upsertNode({ ...appBilling, domainId: "dom-cti" });
  const domEdges = await graphRepo.listEdges({ type: "BELONGS_TO_DOMAIN", nodeId: "app-billing" });
  assert.equal(domEdges.length, 1);
  assert.equal(domEdges[0].edge.targetId, "dom-cti");
  await graphRepo.deleteEdge(domEdges[0].edge.id);
  const reloadedApp = await graphRepo.getNodeById("app-billing");
  assert.equal(reloadedApp?.node.type, "Applikation");
  if (reloadedApp?.node.type === "Applikation") {
    assert.equal(reloadedApp.node.domainId, undefined);
  }

  // upsertEdge CHILD_OF updates Formaga.parentId -> enables L5 -> L4 -> L3 -> L2 -> L1 rollup
  const rollupDeep = await graphRepo.queryCapabilityRealisationRollup();
  const deepMap = new Map(rollupDeep.map((r) => [r.capabilityId, r]));
  assert.deepEqual(deepMap.get("cap-l5")?.directRealisingIds, ["app-billing"]);
  assert.deepEqual(deepMap.get("cap-l4")?.rolledUpRealisingIds, ["app-billing"]);
  assert.deepEqual(deepMap.get("cap-l1")?.rolledUpRealisingIds, ["app-billing", "svc-api"]);

  // SERVICE_VENDOR and APPLIES_TO projections match Produkt.serviceVendorIds & Avvikelse.affectedObjectIds
  const svEdges = await graphRepo.listEdges({ type: "SERVICE_VENDOR", nodeId: "prod-cti" });
  assert.equal(svEdges.length, 1);
  assert.equal(svEdges[0].edge.targetId, "vend-sv");
  const appliesEdges = await graphRepo.listEdges({ type: "APPLIES_TO", nodeId: "avv-cti" });
  assert.equal(appliesEdges.length, 2);

  // object_component_versions supports both Applikation and Service + replacement_analyses CRUD
  const svcBinding = await portfolioRepo.upsertObjectComponentVersion({
    id: "ocv-svc-1",
    objectId: "svc-api",
    objectType: "Service",
    componentId: "comp-kafka",
    notes: "Payment API runs on Kafka component"
  });
  assert.equal(svcBinding.objectType, "Service");
  const svcBindings = await portfolioRepo.listObjectComponentVersions({ objectId: "svc-api" });
  assert.equal(svcBindings.length, 1);
  await portfolioRepo.deleteObjectComponentVersion("ocv-svc-1");
  assert.equal((await portfolioRepo.listObjectComponentVersions({ objectId: "svc-api" })).length, 0);

  await portfolioRepo.upsertReplacementCandidate({
    id: "ra-cti-1",
    targetId: "app-billing",
    name: "CloudPay",
    domain: "CTI Domän",
    currentCost: 1500,
    targetCost: 900,
    status: "Analyseras",
    rationale: "CTI replacement analysis test"
  });
  const analyses = await portfolioRepo.listReplacementCandidates();
  assert.equal(analyses.some((a) => a.id === "ra-cti-1" && a.targetId === "app-billing"), true);
}

describe("Epic 3 Del 2: Graph & Portfolio PostgreSQL Repos (#172)", () => {
  it("runs full GraphRepo (JSONB, CHECK, CASCADE, 409, WITH RECURSIVE) & PortfolioRepo suite on PGlite", async () => {
    const db = createPgliteDatabase(new PGlite());
    try {
      await runGraphAndPortfolioSuite(db);
    } finally {
      await db.close();
    }
  });

  it("runs full GraphRepo & PortfolioRepo suite against PostgreSQL when DATABASE_URL is configured", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      return;
    }

    const schemaName = `test_graph_portfolio_${Date.now()}`;
    const adminDb = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);

    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      await runGraphAndPortfolioSuite(pgDb);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });
});
