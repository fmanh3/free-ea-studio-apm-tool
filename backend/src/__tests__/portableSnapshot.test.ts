import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_MIGRATIONS_DIR,
  LEGACY_SNAPSHOT_FORMAT_V1,
  SNAPSHOT_FORMAT,
  SnapshotIntegrityError,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  decodeSnapshotBuffer,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  restorePortableSnapshot,
  runPendingMigrations,
  seedDatabase
} from "../db";

test("portable snapshot round-trip preserves all domain tables, nested folders, BYTEA Yjs state, and audit log while excluding sessions/ws_tickets (#270)", async () => {
  const sourceDb = createPgliteDatabase(new PGlite());
  const targetDb = createPgliteDatabase(new PGlite());

  try {
    await runPendingMigrations(sourceDb);
    await seedDatabase(sourceDb);

    const sourceRepos = createRepositories(sourceDb);

    // 1. Add active user_sessions + ws_tickets rows (must NEVER be exported across instances)
    const rawSessionToken = "secret-session-token-must-stay-in-source";
    await sourceRepos.session.createSession(
      rawSessionToken,
      { name: "Anna Arkitekt", email: "anna@example.org", authMethod: "oidc" },
      new Date(Date.now() + 3_600_000).toISOString()
    );
    await sourceRepos.session.issueWsTicket(rawSessionToken, 60_000);

    // 2. Add nested self-referencing folders (out-of-order IDs to test two-pass parent_id restore)
    await sourceRepos.workspace.upsertFolder({ id: "z-folder-root", name: "Rotmapp", sortOrder: 1 });
    await sourceRepos.workspace.upsertFolder({
      id: "a-folder-child",
      name: "Undermapp",
      parentId: "z-folder-root",
      sortOrder: 2
    });
    await sourceRepos.workspace.upsertFolder({
      id: "m-folder-grandchild",
      name: "Barnbarn",
      parentId: "a-folder-child",
      sortOrder: 3
    });

    // 3. Add linked yjs_room_updates BYTEA rows on a normalized board page + append-only audit event
    const boards = await sourceRepos.workspace.listBoards();
    assert.ok(boards.length > 0, "Seeded database should contain boards");
    const firstBoard = boards[0];
    const firstPage = firstBoard.pages[0];
    assert.ok(firstPage, "Seeded board should contain at least one board_page");
    const roomKey = `${firstBoard.id}-${firstPage.id}`;

    await sourceDb.query(
      "INSERT INTO yjs_room_updates (room_key, board_id, page_id, instance_id, update_bytes) VALUES ($1, $2, $3, $4, $5)",
      [roomKey, firstBoard.id, firstPage.id, "dev", Buffer.from([10, 20, 30])]
    );
    await sourceDb.query(
      "INSERT INTO yjs_room_updates (room_key, board_id, page_id, instance_id, update_bytes) VALUES ($1, $2, $3, $4, $5)",
      [roomKey, firstBoard.id, firstPage.id, "dev", Buffer.from([40, 50, 60])]
    );

    await sourceRepos.governance.appendAuditEvent({
      id: "audit-snapshot-1",
      eventType: "SNAPSHOT_TEST",
      entityType: "board",
      entityId: boards[0].id,
      actorName: "Anna Arkitekt",
      actorEmail: "anna@example.org",
      authMethod: "oidc",
      source: "portableSnapshot.test",
      payload: { marker: "preserved" }
    });

    await sourceRepos.graph.upsertRelationReview({
      objectId: "app-6",
      objectType: "Applikation",
      fingerprint: "sha256:empty-saas-components",
      reviewedBy: "Anna Arkitekt",
      note: "SaaS-applikation utan egen komponentnedbrytning granskad."
    });

    await sourceRepos.graph.upsertNodesBatch([
      {
        id: "proc-snap-1",
        type: "Process",
        name: "Kundregistrering",
        description: "Konceptuell process",
        code: "PROC-SNAP-1",
        processCategory: "Core",
        domainId: "dom-0",
        ownerPersonId: "person-0"
      },
      {
        id: "avv-snap-1",
        type: "Avvikelse",
        name: "Tillfällig batchdispens",
        description: "Dispens",
        code: "AVV-SNAP-1",
        exceptionDomain: "Architecture",
        severity: "Medium",
        status: "Open",
        affectedObjectIds: ["app-0"]
      }
    ]);
    await sourceRepos.governance.upsertQualityException({
      id: "qe-snap-1",
      objectId: "app-8",
      objectType: "Applikation",
      exceptionScope: "MissingInformationLink",
      reason: "Ren teknisk tjänsteapp utan egen verksamhetsinformation.",
      registeredBy: "anna@example.org"
    });

    // 4. Export deterministic v2 snapshot and encode as .json.gz
    const exported = await exportPortableSnapshot(sourceDb, { sourceInstanceId: "dev" });
    assert.equal(exported.manifest.format, SNAPSHOT_FORMAT);
    assert.equal(SNAPSHOT_FORMAT, "free-apm-portable-snapshot-v2");
    assert.equal(exported.manifest.sourceInstanceId, "dev");
    assert.equal(Object.hasOwn(exported.tables, "user_sessions"), false);
    assert.equal(Object.hasOwn(exported.tables, "ws_tickets"), false);

    const gzBuf = encodeSnapshotGzip(exported);
    assert.equal(gzBuf[0], 0x1f);
    assert.equal(gzBuf[1], 0x8b);
    const decoded = decodeSnapshotBuffer(gzBuf);
    assert.equal(decoded.manifest.sha256, exported.manifest.sha256);

    // 5. Migrate & restore into fresh targetDb from compressed buffer
    await runPendingMigrations(targetDb);
    const restoreResult = await restorePortableSnapshot(targetDb, gzBuf);
    assert.equal(restoreResult.restoredTables.includes("ea_objects"), true);
    assert.equal(restoreResult.restoredTables.includes("applications"), true);
    assert.equal(restoreResult.restoredTables.includes("capabilities"), true);
    assert.equal(restoreResult.restoredTables.includes("quality_exceptions"), true);
    assert.equal(restoreResult.restoredTables.includes("technical_relation_reviews"), true);
    assert.equal(restoreResult.restoredTables.includes("yjs_room_updates"), true);

    const targetRepos = createRepositories(targetDb);
    const [srcReviews, tgtReviews] = await Promise.all([
      sourceRepos.graph.listRelationReviews(),
      targetRepos.graph.listRelationReviews()
    ]);
    assert.equal(tgtReviews.length, srcReviews.length);
    assert.equal(tgtReviews.some(r => r.objectId === "app-6" && r.fingerprint === "sha256:empty-saas-components"), true);
    assert.equal((await targetRepos.governance.getQualityExceptionById("qe-snap-1"))?.objectId, "app-8");
    assert.equal((await targetRepos.graph.getNodeById("proc-snap-1"))?.node.type, "Process");
    assert.equal((await targetRepos.graph.getNodeById("avv-snap-1"))?.node.type, "Avvikelse");

    // 6. Verify graph, proposals, seals, procurements, folders, BYTEA & audit events match
    const [srcNodes, tgtNodes] = await Promise.all([
      sourceRepos.graph.listNodes(),
      targetRepos.graph.listNodes()
    ]);
    assert.equal(tgtNodes.length, srcNodes.length);

    const [srcEdges, tgtEdges] = await Promise.all([
      sourceRepos.graph.listEdges(),
      targetRepos.graph.listEdges()
    ]);
    assert.equal(tgtEdges.length, srcEdges.length);

    const [srcSeals, tgtSeals] = await Promise.all([
      sourceRepos.governance.listQualitySeals(),
      targetRepos.governance.listQualitySeals()
    ]);
    assert.equal(tgtSeals.length, srcSeals.length);

    const [srcProposals, tgtProposals] = await Promise.all([
      sourceRepos.governance.listProposals(),
      targetRepos.governance.listProposals()
    ]);
    assert.equal(tgtProposals.length, srcProposals.length);

    const [srcAudits, tgtAudits] = await Promise.all([
      sourceRepos.governance.listAuditEvents({ limit: 50 }),
      targetRepos.governance.listAuditEvents({ limit: 50 })
    ]);
    assert.equal(tgtAudits.length, srcAudits.length);
    assert.equal(tgtAudits.some(a => a.id === "audit-snapshot-1"), true);

    const [srcProcs, tgtProcs] = await Promise.all([
      sourceRepos.transformation.listProcurements(),
      targetRepos.transformation.listProcurements()
    ]);
    assert.equal(tgtProcs.length, srcProcs.length);

    const tgtFolders = await targetRepos.workspace.listFolders();
    const childFolder = tgtFolders.find(f => f.id === "a-folder-child");
    const grandchildFolder = tgtFolders.find(f => f.id === "m-folder-grandchild");
    assert.equal(childFolder?.parentId, "z-folder-root");
    assert.equal(grandchildFolder?.parentId, "a-folder-child");

    const tgtFirstBoard = await targetRepos.workspace.getBoardById(firstBoard.id);
    assert.ok(tgtFirstBoard && tgtFirstBoard.pages.length === firstBoard.pages.length);
    const tgtYjsRows = await targetDb.query<{
      board_id: string | null;
      page_id: string | null;
      update_bytes: Uint8Array | Buffer;
    }>("SELECT board_id, page_id, update_bytes FROM yjs_room_updates ORDER BY seq ASC");
    assert.equal(tgtYjsRows.rows.length, 2);
    assert.equal(tgtYjsRows.rows[0].board_id, firstBoard.id);
    assert.equal(tgtYjsRows.rows[0].page_id, firstPage.id);
    assert.equal(Buffer.compare(Buffer.from(tgtYjsRows.rows[0].update_bytes), Buffer.from([10, 20, 30])), 0);

    // 7. Verify user_sessions and ws_tickets were NOT copied across instances
    const sessCount = await targetDb.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM user_sessions");
    const ticketCount = await targetDb.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM ws_tickets");
    assert.equal(Number(sessCount.rows[0].cnt), 0);
    assert.equal(Number(ticketCount.rows[0].cnt), 0);

    // 8. Verify yjs_room_updates BIGSERIAL sequence was advanced past restored max seq (2 -> next = 3)
    const nextRoomSeq = await targetDb.query<{ seq: number | string }>(
      "INSERT INTO yjs_room_updates (room_key, instance_id, update_bytes) VALUES ($1, $2, $3) RETURNING seq",
      ["room-after", "prod", Buffer.from([70])]
    );
    assert.equal(Number(nextRoomSeq.rows[0].seq), 3);
  } finally {
    await sourceDb.close();
    await targetDb.close();
  }
});

test("portable snapshot restore rejects tampered SHA-256 checksum, metamodel mismatch, non-empty target, and unconfirmed production replace (#270)", async () => {
  const sourceDb = createPgliteDatabase(new PGlite());
  const targetDb = createPgliteDatabase(new PGlite());

  try {
    await runPendingMigrations(sourceDb);
    await seedDatabase(sourceDb);
    await runPendingMigrations(targetDb);

    const snapshot = await exportPortableSnapshot(sourceDb, { sourceInstanceId: "dev" });

    // 1. Tampered payload with stale SHA-256 must fail BEFORE mutating targetDb
    const tampered = structuredClone(snapshot);
    if (tampered.tables.ea_objects.length > 0) {
      tampered.tables.ea_objects[0].name = "Manipulerad nod";
    }
    await assert.rejects(
      () => restorePortableSnapshot(targetDb, tampered),
      SnapshotIntegrityError
    );
    const postTamperCount = await targetDb.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM ea_objects");
    assert.equal(Number(postTamperCount.rows[0].cnt), 0);

    // 2. Incompatible metamodelVersion must be rejected even with matching checksum
    const wrongMetamodel = structuredClone(snapshot);
    wrongMetamodel.manifest.metamodelVersion = 999;
    await assert.rejects(
      () => restorePortableSnapshot(targetDb, wrongMetamodel),
      /metamodellversion/i
    );

    // 3. Initial restore into empty targetDb succeeds
    await restorePortableSnapshot(targetDb, snapshot);

    // 4. Re-running empty-only restore into populated targetDb is rejected
    await assert.rejects(
      () => restorePortableSnapshot(targetDb, snapshot),
      /inte tom/i
    );

    // 5. Production replace without explicit confirmation is rejected
    await assert.rejects(
      () => restorePortableSnapshot(targetDb, snapshot, { mode: "replace", appEnv: "production" }),
      /confirmProductionReplace/i
    );

    // 6. Confirmed production replace truncates (including append-only audit_events) and restores cleanly
    const replaced = await restorePortableSnapshot(targetDb, snapshot, {
      mode: "replace",
      appEnv: "production",
      confirmProductionReplace: true
    });
    assert.equal(replaced.totalRowsRestored > 0, true);
  } finally {
    await sourceDb.close();
    await targetDb.close();
  }
});

test("exports pre-0008 database as snapshot v1 and losslessly bridges v1 restore into v4 CTI schema (#342)", async () => {
  const pre0008Dir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-pre0008-"));
  const legacyDb = createPgliteDatabase(new PGlite());
  const targetV4Db = createPgliteDatabase(new PGlite());

  try {
    for (const fileName of [
      "0001_initial_schema.sql",
      "0002_yjs_room_updates.sql",
      "0003_ws_tickets.sql",
      "0004_broker_ticket_nonces.sql",
      "0005_metamodel_v2_trefoil_lcm_and_provenance.sql",
      "0006_metamodel_v3_capability_lifecycle.sql",
      "0007_metamodel_v4_types_and_constraints.sql"
    ]) {
      await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, fileName), path.join(pre0008Dir, fileName));
    }

    await runPendingMigrations(legacyDb, { migrationsDir: pre0008Dir });

    await legacyDb.query(
      `INSERT INTO ea_nodes (id, type, name, description, props, revision) VALUES
       ('dom-v1', 'Produktomrade', 'Betalningar V1', 'Domän V1', '{"costCenter":"CC-100"}'::jsonb, 2),
       ('team-v1', 'Team', 'Team V1', 'Team', '{"domainId":"dom-v1","teamType":"Stream-aligned"}'::jsonb, 1),
       ('comp-v1', 'Komponent', 'Postgres V1', 'DB', '{"componentType":"PlatformService","eolProductSlug":"postgresql"}'::jsonb, 1),
       ('app-v1', 'Applikation', 'CorePay V1', 'App V1', '{"domainId":"dom-v1","ownerTeamId":"team-v1","tempo":12,"criticality":"High","architectureState":"AsIs","portfolioAction":"Invest","operationalState":"Active","environmentScope":["prod"]}'::jsonb, 3),
       ('cap-v1', 'Formaga', 'Kortbetalning V1', 'Förmåga V1', '{"perspective":"Business","level":1,"domainId":"dom-v1"}'::jsonb, 1),
       ('info-v1', 'Information', 'Betalorder V1', 'Info V1', '{"gdpr":true,"security":"Confidential","confidentiality":"K3"}'::jsonb, 1)`
    );
    await legacyDb.query(
      `INSERT INTO ea_edges (id, source_id, target_id, type, coupling, contract, creates, reads, updates, via_component_ids, revision) VALUES
       ('edge-v1-realises', 'app-v1', 'cap-v1', 'REALISES', 0.5, NULL, NULL, NULL, NULL, '[]'::jsonb, 1),
       ('edge-v1-accesses', 'app-v1', 'info-v1', 'ACCESSES', 0.4, 'OpenAPI v3', TRUE, TRUE, FALSE, '["comp-v1"]'::jsonb, 1)`
    );
    await legacyDb.query(
      `INSERT INTO quality_seals (node_id, status, confirmed_by, needs_review) VALUES
       ('app-v1', 'Bekräftad', 'Anna', FALSE)`
    );
    await legacyDb.query(
      `INSERT INTO lifecycle_records (id, component_id, component_name, eol_product_slug, version_cycle, full_version, source) VALUES
       ('lrec-v1', 'comp-v1', 'PostgreSQL', 'postgresql', '16', '16.4', 'manual')`
    );
    await legacyDb.query(
      `INSERT INTO replacements (id, app_id, component_id, version_id, notes) VALUES
       ('rep-v1', 'app-v1', 'comp-v1', 'lrec-v1', 'Körs på PG16')`
    );
    await legacyDb.query(
      `INSERT INTO portfolio_obsolescence (id, name, category, version, eol_date, status, payload) VALUES
       ('obs-v1', 'PG 16', 'Databas', '16.4', '2028-11-09', 'SUPPORTED', $1::jsonb)`,
      [
        JSON.stringify({
          id: "obs-v1",
          name: "PG 16",
          affectedSystems: [{ id: "app-v1", name: "CorePay V1" }],
          suggestedUpgrade: "PG 17"
        })
      ]
    );
    await legacyDb.query(
      `INSERT INTO portfolio_replacement_candidates (id, target_id, name, status, payload) VALUES
       ('cand-v1', 'app-v1', 'CorePay V1', 'Analyseras', $1::jsonb)`,
      [
        JSON.stringify({
          id: "cand-v1",
          targetId: "app-v1",
          name: "CorePay V1",
          domain: "Betalningar V1",
          currentCost: 1200,
          targetCost: 600,
          status: "Analyseras",
          rationale: "V1 kandidat"
        })
      ]
    );
    await legacyDb.query(
      `INSERT INTO audit_events (id, event_type, entity_type, entity_id, actor_name, source, payload) VALUES
       ('audit-v1', 'V1_EVENT', 'ea_node', 'app-v1', 'Anna', 'test', '{"v":1}'::jsonb)`
    );

    const exportedV1 = await exportPortableSnapshot(legacyDb, {
      sourceInstanceId: "pre0008",
      migrationsDir: pre0008Dir
    });
    assert.equal(exportedV1.manifest.format, LEGACY_SNAPSHOT_FORMAT_V1);
    assert.equal(exportedV1.tables.ea_nodes.length, 6);

    const gzV1 = encodeSnapshotGzip(exportedV1);

    await runPendingMigrations(targetV4Db);
    const restored = await restorePortableSnapshot(targetV4Db, gzV1);
    assert.equal(restored.totalRowsRestored > 0, true);

    const readiness = await checkDatabaseReadiness(targetV4Db);
    assert.equal(readiness.ready, true);
    assert.equal(readiness.metamodelVersion, 4);

    const tgtRepos = createRepositories(targetV4Db);
    const restoredApp = await tgtRepos.graph.getNodeById("app-v1");
    assert.equal(restoredApp?.node.type, "Applikation");
    if (restoredApp?.node.type === "Applikation") {
      assert.equal(restoredApp.node.domainId, "dom-v1");
      assert.equal(restoredApp.node.ownerTeamId, "team-v1");
      assert.deepEqual(restoredApp.node.environmentScope, ["prod"]);
    }

    const restoredAccessEdge = await tgtRepos.graph.getEdgeById("edge-v1-accesses");
    assert.ok(restoredAccessEdge);
    assert.deepEqual(restoredAccessEdge.edge.viaComponentIds, ["comp-v1"]);
    assert.equal(restoredAccessEdge.edge.reads, true);

    const restoredBindings = await tgtRepos.portfolio.listObjectComponentVersions({ objectId: "app-v1" });
    assert.equal(restoredBindings.length, 1);
    assert.equal(restoredBindings[0].versionId, "lrec-v1");

    const restoredObs = await tgtRepos.portfolio.listObsolescenceRecords();
    assert.equal(restoredObs.length, 1);
    assert.equal(restoredObs[0].suggestedUpgrade, "PG 17");
    assert.equal(restoredObs[0].affectedSystems?.[0]?.id, "app-v1");

    const restoredCands = await tgtRepos.portfolio.listReplacementCandidates();
    assert.equal(restoredCands.length, 1);
    assert.equal(restoredCands[0].targetId, "app-v1");
    assert.equal(restoredCands[0].currentCost, 1200);
    assert.equal((await tgtRepos.governance.getQualitySeal("app-v1"))?.status, "Bekräftad");
    assert.equal((await tgtRepos.governance.listAuditEvents()).some(e => e.id === "audit-v1"), true);
  } finally {
    await legacyDb.close();
    await targetV4Db.close();
    await fs.rm(pre0008Dir, { recursive: true, force: true });
  }
});
