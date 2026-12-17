import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  createPgliteDatabase,
  createRepositories,
  decodeFirestoreFields,
  importFirestoreSnapshotToPostgres,
  runPendingMigrations,
  verifyFirestoreMigration,
  type FirestoreExportSnapshot
} from "../db";
import { EAEdge, EANode, resolveVendorDomain } from "../types/coreTypes";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { measureFieldCoverage } from "../services/dataQualityEngine";

describe("Data Model Disambiguation, PostgreSQL Graph Serialization & Firestore Migration (#128, #176)", () => {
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
    assert.ok(infos.some(i => Boolean(i.domain) && i.vendorDomain === undefined));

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

  it("decodes Firestore REST snapshots, imports atomically into PostgreSQL, verifies counts, and rolls back mid-batch errors", async () => {
    const decodedFolder = decodeFirestoreFields({
      id: { stringValue: "fold-parent" },
      name: { stringValue: "Arkitektur" },
      sortOrder: { integerValue: "1" },
      active: { booleanValue: true },
      tags: { arrayValue: { values: [{ stringValue: "core" }, { doubleValue: 1.5 }] } },
      parentId: { nullValue: null }
    });
    assert.deepEqual(decodedFolder, {
      id: "fold-parent",
      name: "Arkitektur",
      sortOrder: 1,
      active: true,
      tags: ["core", 1.5],
      parentId: null
    });

    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    try {
      const validSnapshot: FirestoreExportSnapshot = {
        exportedAt: new Date().toISOString(),
        projectId: "test-project",
        databaseId: "(default)",
        counts: { folders: 2, boards: 1, proposals: 0, domain_state: 0 },
        collections: {
          folders: [
            { id: "fold-child", name: "Underkatalog", parentId: "fold-parent", sortOrder: 2 },
            { id: "fold-parent", name: "Huvudkatalog", sortOrder: 1 }
          ],
          boards: [
            {
              id: "board-mig-1",
              folderId: "fold-child",
              name: "Målarkitektur 2027",
              description: "Migrerad tavla",
              pages: [{ id: "page-1", name: "Översikt", nodes: [], edges: [] }]
            }
          ],
          proposals: [],
          domain_state: []
        }
      };

      const importResult = await importFirestoreSnapshotToPostgres(sqlDb, validSnapshot);
      assert.equal(importResult.foldersImported, 2);
      assert.equal(importResult.boardsImported, 1);

      const report = await verifyFirestoreMigration(sqlDb, validSnapshot);
      assert.equal(report.verified, true);
      assert.equal(report.dbFolderCount, 2);
      assert.equal(report.dbBoardCount, 1);
      assert.equal(report.orphanBoardsCount, 0);

      // Corrupt batch with unknown folderId on second board must roll back ENTIRE transaction (no fold-corrupt-ok kept)
      const corruptSnapshot: FirestoreExportSnapshot = {
        exportedAt: new Date().toISOString(),
        projectId: "test-project",
        databaseId: "(default)",
        counts: { folders: 1, boards: 1, proposals: 0, domain_state: 0 },
        collections: {
          folders: [{ id: "fold-corrupt-ok", name: "Should Rollback" }],
          boards: [
            {
              id: "board-corrupt-1",
              folderId: "missing-folder-id",
              name: "Broken Board",
              pages: []
            }
          ],
          proposals: [],
          domain_state: []
        }
      };

      await assert.rejects(
        () => importFirestoreSnapshotToPostgres(sqlDb, corruptSnapshot),
        /saknad mapp/
      );

      const foldersAfter = await createRepositories(sqlDb).workspace.listFolders();
      assert.equal(
        foldersAfter.some(f => f.id === "fold-corrupt-ok"),
        false,
        "Atomic transaction rollback must leave zero partial writes from corrupt migration batch"
      );
    } finally {
      await sqlDb.close();
    }
  });
});
