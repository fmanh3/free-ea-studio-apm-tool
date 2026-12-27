import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  SnapshotIntegrityError,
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

    // 3. Add binary BYTEA yjs_state on a board + two yjs_room_updates rows + append-only audit event
    const boards = await sourceRepos.workspace.listBoards();
    assert.ok(boards.length > 0, "Seeded database should contain boards");
    const sampleYjsState = Buffer.from([1, 2, 3, 4, 250, 255]);
    await sourceDb.query("UPDATE boards SET yjs_state = $2 WHERE id = $1", [boards[0].id, sampleYjsState]);

    await sourceDb.query(
      "INSERT INTO yjs_room_updates (room_key, instance_id, update_bytes) VALUES ($1, $2, $3)",
      ["room-alpha", "dev", Buffer.from([10, 20, 30])]
    );
    await sourceDb.query(
      "INSERT INTO yjs_room_updates (room_key, instance_id, update_bytes) VALUES ($1, $2, $3)",
      ["room-alpha", "dev", Buffer.from([40, 50, 60])]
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

    // 4. Export deterministic snapshot and encode as .json.gz
    const exported = await exportPortableSnapshot(sourceDb, { sourceInstanceId: "dev" });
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
    assert.equal(restoreResult.restoredTables.includes("ea_nodes"), true);
    assert.equal(restoreResult.restoredTables.includes("technical_relation_reviews"), true);
    assert.equal(restoreResult.restoredTables.includes("yjs_room_updates"), true);

    const targetRepos = createRepositories(targetDb);
    const [srcReviews, tgtReviews] = await Promise.all([
      sourceRepos.graph.listRelationReviews(),
      targetRepos.graph.listRelationReviews()
    ]);
    assert.equal(tgtReviews.length, srcReviews.length);
    assert.equal(tgtReviews.some(r => r.objectId === "app-6" && r.fingerprint === "sha256:empty-saas-components"), true);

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

    const tgtBoardBytea = await targetDb.query<{ yjs_state: Uint8Array | Buffer | null }>(
      "SELECT yjs_state FROM boards WHERE id = $1",
      [boards[0].id]
    );
    assert.ok(tgtBoardBytea.rows[0]?.yjs_state, "Expected yjs_state BYTEA to be restored");
    assert.equal(Buffer.compare(Buffer.from(tgtBoardBytea.rows[0].yjs_state), sampleYjsState), 0);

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
    if (tampered.tables.ea_nodes.length > 0) {
      tampered.tables.ea_nodes[0].name = "Manipulerad nod";
    }
    await assert.rejects(
      () => restorePortableSnapshot(targetDb, tampered),
      SnapshotIntegrityError
    );
    const postTamperCount = await targetDb.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM ea_nodes");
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
