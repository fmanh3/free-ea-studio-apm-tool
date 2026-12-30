import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import * as dbModule from "../db";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { EAEdge, EANode, resolveVendorDomain } from "../types/coreTypes";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { measureFieldCoverage } from "../services/dataQualityEngine";

describe("Data Model Disambiguation, PostgreSQL Graph Serialization & Seeded Platform Workflows (#128, #264)", () => {
  it("preserves S/L/Ä flags (creates/reads/updates) and viaComponentIds through PostgreSQL graphRepo without leaking nulls", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    try {
      const repos = createRepositories(sqlDb);
      await repos.graph.upsertNode({
        id: "app-0",
        type: "Applikation",
        name: "Betalnav",
        description: "Test app"
      });
      await repos.graph.upsertNode({
        id: "info-0",
        type: "Information",
        name: "Betalorder",
        description: "Test info"
      });
      await repos.graph.upsertNodesBatch([
        {
          id: "comp-1",
          type: "Komponent",
          name: "Kafka Broker",
          description: "Test component 1"
        },
        {
          id: "comp-2",
          type: "Komponent",
          name: "Schema Registry",
          description: "Test component 2"
        }
      ]);

      const originalEdge: EAEdge = {
        id: "edge-sla-1",
        sourceId: "app-0",
        targetId: "info-0",
        type: "ACCESSES",
        coupling: 0.25,
        contract: "asyncapi://events/customer-v2",
        kontrakt: "asyncapi://events/customer-v2",
        creates: true,
        reads: true,
        updates: false,
        viaComponentIds: ["comp-1", "comp-2"]
      };

      await repos.graph.upsertEdge(originalEdge);
      const loaded = await repos.graph.getEdgeById("edge-sla-1");
      assert.ok(loaded);
      assert.equal(loaded.edge.type, "ACCESSES");
      assert.equal(loaded.edge.contract, "asyncapi://events/customer-v2");
      assert.equal(loaded.edge.creates, true);
      assert.equal(loaded.edge.reads, true);
      assert.equal(loaded.edge.updates, false);
      assert.deepEqual(loaded.edge.viaComponentIds, ["comp-1", "comp-2"]);
      assert.equal("move" in loaded.edge, false, "Unset optional properties must not leak into hydrated EAEdge");
      assert.equal("drag" in loaded.edge, false, "Unset optional properties must not leak into hydrated EAEdge");
    } finally {
      await sqlDb.close();
    }
  });

  it("separates Leverantor.vendorDomain from Information.domain while keeping legacy domain fallback", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const vendors = nodes.filter(n => n.type === "Leverantor");
    const infos = nodes.filter(n => n.type === "Information");

    assert.ok(vendors.length > 0);
    assert.ok(vendors.every(v => Boolean(v.vendorDomain) && v.domain === undefined));
    assert.ok(infos.some(i => Boolean(i.domain) && !("vendorDomain" in i)));

    const legacyVendor: EANode = {
      id: "vendor-legacy",
      type: "Leverantor",
      name: "Legacy Vendor",
      description: "Legacy payload with domain instead of vendorDomain",
      domain: "legacy-vendor.se"
    };
    assert.equal(resolveVendorDomain(legacyVendor), "legacy-vendor.se");

    const coverage = measureFieldCoverage([...nodes, legacyVendor], edges, "Leverantor", "vendorDomain", true);
    assert.equal(coverage.coveragePct, 100);
  });

  it("seeds workflow board wf-page-4 with PostgreSQL platform architecture (no legacy Neo4j/Firestore/SignalR) and exposes no retired Firestore migration APIs (#264)", async () => {
    assert.equal("exportFirestoreToSnapshot" in dbModule, false);
    assert.equal("importFirestoreSnapshotToPostgres" in dbModule, false);
    assert.equal("verifyFirestoreMigration" in dbModule, false);

    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    try {
      await seedDatabase(sqlDb);
      const board = await createRepositories(sqlDb).workspace.getBoardById("board-ea-workflows");
      assert.ok(board, "Expected seeded board-ea-workflows to exist");
      const pages = Array.isArray(board.pages)
        ? (board.pages as Array<{ id?: string; nodes?: Array<{ data?: { label?: string } }> }>)
        : [];
      const wfPage4 = pages.find(p => p.id === "wf-page-4");
      assert.ok(wfPage4, "Expected wf-page-4 page in board-ea-workflows");

      const labels = (wfPage4.nodes ?? []).map(n => String(n.data?.label ?? ""));
      assert.ok(
        labels.some(l => l.includes("PostgreSQL")),
        `Expected wf-page-4 nodes to reference PostgreSQL, got: ${labels.join(", ")}`
      );
      assert.equal(
        labels.some(l => /neo4j|firestore|signalr/i.test(l)),
        false,
        `Expected wf-page-4 nodes to exclude legacy Neo4j/Firestore/SignalR references, got: ${labels.join(", ")}`
      );
    } finally {
      await sqlDb.close();
    }
  });
});
