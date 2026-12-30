import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import {
  LOCAL_CHANGE_STATUSES,
  PAGE_REVIEW_STATUSES,
  STUDIO_ARCHITECTURE_STATES,
  isContainerCanvasNodeKind,
  normalizePageReviewStatus,
  normalizeStudioArchitectureState,
  normalizeStudioCanvasNode,
  resolveCanvasNodeApmObjectId,
  type BoardPageRecord,
  type DiagramOccurrenceDto,
  type StudioCanvasNode
} from "../../../shared";
import {
  DEFAULT_MIGRATIONS_DIR,
  LEGACY_SNAPSHOT_FORMAT_V1,
  OptimisticLockConflictError,
  SNAPSHOT_FORMAT,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  restorePortableSnapshot,
  runPendingMigrations
} from "../db";
import { createYjsSyncBridge } from "../db/yjsSyncBridge";

describe("Normalized EA Studio Schema, Canonical studioTypes & Yjs Cascade (#351, #352)", () => {
  it("exports canonical studioTypes constants, normalizers and cleans legacy shadow fields (#352)", () => {
    assert.deepEqual([...STUDIO_ARCHITECTURE_STATES], ["AsIs", "Transition", "Target"]);
    assert.deepEqual([...PAGE_REVIEW_STATUSES], ["Draft", "InReview", "Approved"]);
    assert.deepEqual([...LOCAL_CHANGE_STATUSES], ["Oförändrad", "Införs", "Förändras", "Avvecklas"]);

    assert.equal(normalizeStudioArchitectureState("current"), "AsIs");
    assert.equal(normalizeStudioArchitectureState("AsIs"), "AsIs");
    assert.equal(normalizeStudioArchitectureState("transition"), "Transition");
    assert.equal(normalizeStudioArchitectureState("target"), "Target");

    assert.equal(normalizePageReviewStatus("draft"), "Draft");
    assert.equal(normalizePageReviewStatus("review"), "InReview");
    assert.equal(normalizePageReviewStatus("reviewed"), "Approved");
    assert.equal(normalizePageReviewStatus("Approved"), "Approved");

    assert.equal(isContainerCanvasNodeKind("swimlaneNode"), true);
    assert.equal(isContainerCanvasNodeKind("groupNode"), true);
    assert.equal(isContainerCanvasNodeKind("stickyNode"), true);
    assert.equal(isContainerCanvasNodeKind("appNode"), false);

    const legacyRefNode: StudioCanvasNode = {
      id: "cn-1",
      type: "appNode",
      position: { x: 100, y: 120 },
      data: {
        label: "Nordic Payment Hub",
        reference: "app-pay-1",
        apmId: "app-pay-1",
        tempo: 12,
        criticality: "High",
        changeStatus: "Förändras"
      }
    };
    assert.equal(resolveCanvasNodeApmObjectId(legacyRefNode), "app-pay-1");

    const normalized = normalizeStudioCanvasNode(legacyRefNode);
    assert.equal(normalized.data?.apmObjectId, "app-pay-1");
    assert.equal(Object.hasOwn(normalized.data ?? {}, "reference"), false);
    assert.equal(Object.hasOwn(normalized.data ?? {}, "apmId"), false);
    assert.equal(Object.hasOwn(normalized.data ?? {}, "tempo"), false);
    assert.equal(Object.hasOwn(normalized.data ?? {}, "criticality"), false);
    assert.equal(normalized.data?.changeStatus, "Förändras");
  });

  it("losslessly migrates 0008 -> 0009 with colliding page-1 IDs, remaps versions/Yjs, drops props/yjs_state and enforces idempotency (#352)", async () => {
    const pre0009Dir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-pre0009-"));
    const db = createPgliteDatabase(new PGlite());

    try {
      for (const fileName of [
        "0001_initial_schema.sql",
        "0002_yjs_room_updates.sql",
        "0003_ws_tickets.sql",
        "0004_broker_ticket_nonces.sql",
        "0005_metamodel_v2_trefoil_lcm_and_provenance.sql",
        "0006_metamodel_v3_capability_lifecycle.sql",
        "0007_metamodel_v4_types_and_constraints.sql",
        "0008_discrete_entity_schema_v4.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, fileName), path.join(pre0009Dir, fileName));
      }

      await runPendingMigrations(db, { migrationsDir: pre0009Dir });
      const reposBefore = createRepositories(db);
      await reposBefore.graph.upsertNodesBatch([
        {
          id: "app-pay-1",
          type: "Applikation",
          name: "Betalnav",
          description: "Kärnsystem för betalningar",
          tempo: 6,
          criticality: "High"
        },
        {
          id: "info-order-1",
          type: "Information",
          name: "Betalorder",
          description: "Betalningsorder",
          gdpr: true,
          security: "Confidential"
        }
      ]);

      await db.query(
        `INSERT INTO folders (id, name, parent_id, sort_order, props) VALUES
         ('fold-root', 'Kärndomän', NULL, 1, '{"legacyColor":"blue"}'::jsonb),
         ('fold-sub', 'Betalningar', 'fold-root', 2, '{}'::jsonb)`
      );

      await db.query(
        `INSERT INTO boards (id, folder_id, name, description, pages, props, yjs_state, revision) VALUES
         ('board-alpha', 'fold-sub', 'Tavla Alpha', 'Första tavlan', $1::jsonb, '{"legacy":1}'::jsonb, $3, 3),
         ('board-beta', 'fold-sub', 'Tavla Beta', 'Andra tavlan', $2::jsonb, '{"legacy":2}'::jsonb, NULL, 2)`,
        [
          JSON.stringify([
            {
              id: "page-1",
              name: "Nuläge Alpha",
              architectureState: "current",
              reviewStatus: "draft",
              defaultLens: "tempo",
              revision: 4,
              nodes: [
                {
                  id: "lane-1",
                  type: "swimlaneNode",
                  position: { x: 20, y: 20 },
                  data: { label: "Betalningsflöde" }
                },
                {
                  id: "n-alpha-1",
                  type: "appNode",
                  position: { x: 100, y: 120 },
                  data: {
                    label: "Betalnav",
                    reference: "app-pay-1",
                    tempo: 6,
                    criticality: "High",
                    changeStatus: "Oförändrad"
                  }
                }
              ],
              edges: []
            }
          ]),
          JSON.stringify([
            {
              id: "page-1",
              name: "Omställning Beta",
              architectureState: "transition",
              reviewStatus: "reviewed",
              defaultLens: "lifecycle",
              revision: 2,
              nodes: [
                {
                  id: "n-beta-1",
                  type: "infoNode",
                  position: { x: 180, y: 140 },
                  data: {
                    label: "Betalorder",
                    apmId: "info-order-1",
                    changeStatus: "Förändras"
                  }
                },
                {
                  id: "n-beta-stale",
                  type: "appNode",
                  position: { x: 400, y: 140 },
                  data: {
                    label: "Borttaget gammalt system",
                    reference: "stale-deleted-id",
                    changeStatus: "Avvecklas"
                  }
                }
              ],
              edges: []
            }
          ]),
          Buffer.from([1, 2, 3, 4])
        ]
      );

      await db.query(
        `INSERT INTO page_versions (id, board_id, page_id, version_number, page_name, label, saved_by, revision, nodes, edges) VALUES
         ('pv-alpha-1', 'board-alpha', 'page-1', 1, 'Nuläge Alpha', 'Alpha v1', 'Arkitekt', 4, '[]'::jsonb, '[]'::jsonb),
         ('pv-beta-1', 'board-beta', 'page-1', 1, 'Omställning Beta', 'Beta v1', 'Arkitekt', 2, '[]'::jsonb, '[]'::jsonb)`
      );
      await db.query(
        `INSERT INTO yjs_room_updates (room_key, instance_id, update_bytes) VALUES
         ('board-alpha-page-1', 'inst-a', $1),
         ('board-beta-page-1', 'inst-b', $2),
         ('orphan-room-xyz', 'inst-a', $3)`,
        [Buffer.from([11, 22]), Buffer.from([33, 44]), Buffer.from([99])]
      );

      // Run 0009 and re-run for idempotency
      const firstRun = await runPendingMigrations(db);
      assert.equal(firstRun.appliedVersions.includes("0009_normalized_ea_studio_schema"), true);
      const secondRun = await runPendingMigrations(db);
      assert.equal(secondRun.appliedVersions.length, 0);

      // Dropped legacy columns must be gone
      const legacyCols = await db.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND (
             (table_name = 'folders' AND column_name = 'props')
             OR (table_name = 'boards' AND column_name IN ('props', 'pages', 'yjs_state'))
           )`
      );
      assert.equal(legacyCols.rows.length, 0);

      const readiness = await checkDatabaseReadiness(db);
      assert.equal(readiness.ready, true);
      assert.equal(readiness.metamodelVersion, 4);

      const repos = createRepositories(db);
      const alphaPages = await repos.workspace.listPagesForBoard("board-alpha");
      const betaPages = await repos.workspace.listPagesForBoard("board-beta");
      assert.equal(alphaPages.length, 1);
      assert.equal(betaPages.length, 1);

      // Colliding page-1 was deterministically deduplicated for board-beta
      assert.equal(alphaPages[0].id, "page-1");
      assert.equal(alphaPages[0].architectureState, "AsIs");
      assert.equal(alphaPages[0].reviewStatus, "Draft");
      assert.equal(alphaPages[0].revision, 4);
      const alphaAppNode = alphaPages[0].nodes.find(n => n.id === "n-alpha-1");
      assert.equal(alphaAppNode?.data?.apmObjectId, "app-pay-1");
      assert.equal(Object.hasOwn(alphaAppNode?.data ?? {}, "reference"), false);
      assert.equal(Object.hasOwn(alphaAppNode?.data ?? {}, "tempo"), false);

      assert.equal(betaPages[0].id, "board-beta__page-1");
      assert.equal(betaPages[0].architectureState, "Transition");
      assert.equal(betaPages[0].reviewStatus, "Approved");
      const betaInfoNode = betaPages[0].nodes.find(n => n.id === "n-beta-1");
      assert.equal(betaInfoNode?.data?.apmObjectId, "info-order-1");
      const betaStaleNode = betaPages[0].nodes.find(n => n.id === "n-beta-stale");
      assert.equal(betaStaleNode?.data?.apmObjectId, undefined);

      // board_page_elements populated without container nodes
      const alphaElements = await repos.workspace.listPageElements("page-1");
      assert.equal(alphaElements.length, 1);
      assert.equal(alphaElements[0].canvasNodeId, "n-alpha-1");
      assert.equal(alphaElements[0].apmObjectId, "app-pay-1");
      assert.equal(alphaElements[0].apmObjectType, "Applikation");

      const betaElements = await repos.workspace.listPageElements("board-beta__page-1");
      assert.equal(betaElements.length, 2);
      const staleEl = betaElements.find(e => e.canvasNodeId === "n-beta-stale");
      assert.equal(staleEl?.apmObjectId ?? null, null);
      assert.equal(staleEl?.apmObjectType ?? null, null);

      // page_versions & yjs_room_updates remapped + orphan cleaned
      const betaVersions = await repos.workspace.listPageVersions("board-beta", "board-beta__page-1");
      assert.equal(betaVersions.length, 1);
      assert.equal(betaVersions[0].label, "Beta v1");

      const yjsRows = await db.query<{ room_key: string; board_id: string | null; page_id: string | null }>(
        "SELECT room_key, board_id, page_id FROM yjs_room_updates ORDER BY room_key ASC"
      );
      assert.deepEqual(yjsRows.rows, [
        { room_key: "board-alpha-page-1", board_id: "board-alpha", page_id: "page-1" },
        { room_key: "board-beta-board-beta__page-1", board_id: "board-beta", page_id: "board-beta__page-1" }
      ]);
    } finally {
      await db.close();
      await fs.rm(pre0009Dir, { recursive: true, force: true });
    }
  });

  it("enforces folder cycle guard (409), ON DELETE RESTRICT, page-level optimistic locking, SQL search, Where-used, real FK and Yjs ON DELETE CASCADE (#352)", async () => {
    const db = createPgliteDatabase(new PGlite());
    try {
      await runPendingMigrations(db);
      const repos = createRepositories(db);

      await repos.graph.upsertNodesBatch([
        {
          id: "app-pay-1",
          type: "Applikation",
          name: "Betalnav",
          description: "Betalningskärna",
          tempo: 6,
          criticality: "High"
        },
        {
          id: "srv-pay-1",
          type: "Service",
          name: "Betalning API",
          description: "Exponerat API",
          owningApplicationId: "app-pay-1",
          tempo: 3
        }
      ]);

      // 1. Folder cycle guard + ON DELETE RESTRICT
      await repos.workspace.upsertFolder({ id: "fld-a", name: "A", sortOrder: 1 });
      await repos.workspace.upsertFolder({ id: "fld-b", name: "B", parentId: "fld-a", sortOrder: 2 });
      await repos.workspace.upsertFolder({ id: "fld-c", name: "C", parentId: "fld-b", sortOrder: 3 });

      await assert.rejects(
        () => repos.workspace.upsertFolder({ id: "fld-a", name: "A", parentId: "fld-a" }),
        (err: unknown) => typeof err === "object" && err !== null && (err as { statusCode?: number }).statusCode === 409
      );
      await assert.rejects(
        () => repos.workspace.upsertFolder({ id: "fld-a", name: "A", parentId: "fld-c" }),
        (err: unknown) => typeof err === "object" && err !== null && (err as { statusCode?: number }).statusCode === 409
      );
      await assert.rejects(
        () => repos.workspace.deleteFolder("fld-a"),
        (err: unknown) => typeof err === "object" && err !== null && (err as { statusCode?: number }).statusCode === 409
      );

      // 2. Board + two pages with independent revision numbers
      const createdBoard = await repos.workspace.upsertBoard({
        id: "board-studio-1",
        folderId: "fld-c",
        name: "Betalningsarkitektur",
        description: "Testboard",
        createdBy: "anna@example.org"
      });
      assert.equal(createdBoard.createdBy, "anna@example.org");

      const page1: BoardPageRecord = await repos.workspace.upsertBoardPage({
        id: "pg-asis",
        boardId: "board-studio-1",
        sortOrder: 0,
        name: "Nuläge",
        architectureState: "AsIs",
        reviewStatus: "Draft",
        viewport: { x: 10, y: 20, zoom: 0.9 },
        nodes: [
          {
            id: "canvas-app-1",
            type: "appNode",
            position: { x: 100, y: 100 },
            data: { label: "Betalnav", apmObjectId: "app-pay-1", changeStatus: "Förändras" }
          }
        ],
        edges: []
      });
      assert.equal(page1.revision, 1);

      const page2 = await repos.workspace.upsertBoardPage({
        id: "pg-target",
        boardId: "board-studio-1",
        sortOrder: 1,
        name: "Målbild",
        architectureState: "Target",
        reviewStatus: "InReview",
        nodes: [
          {
            id: "canvas-srv-1",
            type: "appServiceNode",
            position: { x: 300, y: 120 },
            data: { label: "Betalning API", apmObjectId: "srv-pay-1", changeStatus: "Införs" }
          }
        ],
        edges: []
      });
      assert.equal(page2.revision, 1);

      // Stale revision on page1 fails while sibling page2 can still update cleanly
      const updatedPage1 = await repos.workspace.upsertBoardPage(
        {
          id: "pg-asis",
          boardId: "board-studio-1",
          name: "Nuläge v2",
          nodes: page1.nodes,
          edges: []
        },
        { expectedRevision: 1 }
      );
      assert.equal(updatedPage1.revision, 2);

      await assert.rejects(
        () =>
          repos.workspace.upsertBoardPage(
            {
              id: "pg-asis",
              boardId: "board-studio-1",
              name: "Stale Nuläge",
              nodes: [],
              edges: []
            },
            { expectedRevision: 1 }
          ),
        OptimisticLockConflictError
      );

      const updatedPage2 = await repos.workspace.upsertBoardPage(
        {
          id: "pg-target",
          boardId: "board-studio-1",
          name: "Målbild v2",
          nodes: page2.nodes,
          edges: []
        },
        { expectedRevision: 1 }
      );
      assert.equal(updatedPage2.revision, 2);

      // 3. SQL searchBoardSummaries + Where-used listDiagramOccurrencesForObject
      const foundBoards = await repos.workspace.searchBoardSummaries("Betalnav");
      assert.equal(foundBoards.length, 1);
      assert.equal(foundBoards[0].id, "board-studio-1");
      assert.equal(foundBoards[0].pageCount, 2);

      const occurrences: DiagramOccurrenceDto[] = await repos.workspace.listDiagramOccurrencesForObject("app-pay-1");
      assert.equal(occurrences.length, 1);
      assert.deepEqual(occurrences[0], {
        boardId: "board-studio-1",
        boardName: "Betalningsarkitektur",
        pageId: "pg-asis",
        pageName: "Nuläge v2",
        architectureState: "AsIs",
        reviewStatus: "Draft",
        canvasNodeId: "canvas-app-1",
        localChangeStatus: "Förändras"
      });

      // 4. Real PostgreSQL FK in board_page_elements: invalid apmObjectId is rejected
      await assert.rejects(
        () =>
          repos.workspace.upsertBoardPage({
            id: "pg-bad-ref",
            boardId: "board-studio-1",
            name: "Ogiltig ref",
            nodes: [
              {
                id: "canvas-bad",
                type: "appNode",
                position: { x: 0, y: 0 },
                data: { label: "Spöksystem", apmObjectId: "app-does-not-exist" }
              }
            ],
            edges: []
          })
      );

      // 5. Deleting catalog object triggers ON DELETE SET NULL on board_page_elements
      await repos.graph.deleteNode("app-pay-1");
      const elementsAfterDelete = await repos.workspace.listPageElements("pg-asis");
      assert.equal(elementsAfterDelete.length, 1);
      assert.equal(elementsAfterDelete[0].canvasNodeId, "canvas-app-1");
      assert.equal(elementsAfterDelete[0].apmObjectId ?? null, null);
      assert.equal(elementsAfterDelete[0].apmObjectType ?? null, null);

      const hydratedAfterCatalogDelete = await repos.workspace.getPageById("pg-asis");
      assert.ok(hydratedAfterCatalogDelete);
      assert.equal(hydratedAfterCatalogDelete.nodes[0].data?.apmObjectId, undefined);

      // 6. Yjs updates & page_versions cascade when deleting page or board
      await repos.workspace.savePageVersionSnapshot({
        id: "ver-asis-1",
        boardId: "board-studio-1",
        pageId: "pg-asis",
        versionNumber: 1,
        pageName: "Nuläge v2",
        label: "Baseline",
        savedBy: "Anna",
        savedAt: "2026-12-30T10:00:00.000Z",
        revision: 2,
        nodesCount: 1,
        edgesCount: 0,
        nodes: updatedPage1.nodes,
        edges: []
      });
      await repos.workspace.savePageVersionSnapshot({
        id: "ver-target-1",
        boardId: "board-studio-1",
        pageId: "pg-target",
        versionNumber: 1,
        pageName: "Målbild v2",
        label: "Target Baseline",
        savedBy: "Anna",
        savedAt: "2026-12-30T10:05:00.000Z",
        revision: 2,
        nodesCount: 1,
        edgesCount: 0,
        nodes: updatedPage2.nodes,
        edges: []
      });

      const bridge = createYjsSyncBridge({ sqlDb: db });
      await bridge.recordAndPublishLocalUpdate("board-studio-1-pg-asis", new Uint8Array([1, 2, 3]));
      await bridge.recordAndPublishLocalUpdate("board-studio-1-pg-target", new Uint8Array([4, 5, 6]));
      await bridge.close();

      const linkedYjs = await db.query<{ room_key: string; board_id: string | null; page_id: string | null }>(
        "SELECT room_key, board_id, page_id FROM yjs_room_updates ORDER BY seq ASC"
      );
      assert.deepEqual(linkedYjs.rows, [
        { room_key: "board-studio-1-pg-asis", board_id: "board-studio-1", page_id: "pg-asis" },
        { room_key: "board-studio-1-pg-target", board_id: "board-studio-1", page_id: "pg-target" }
      ]);

      // Delete page 1 -> cascades page 1's elements, versions and yjs updates, leaves page 2 intact
      assert.equal(await repos.workspace.deleteBoardPage("board-studio-1", "pg-asis"), true);
      assert.equal((await repos.workspace.listPageElements("pg-asis")).length, 0);
      assert.equal((await repos.workspace.listPageVersions("board-studio-1", "pg-asis")).length, 0);
      assert.equal((await repos.workspace.listPageVersions("board-studio-1", "pg-target")).length, 1);

      const remainingYjsAfterPageDelete = await db.query<{ page_id: string }>(
        "SELECT page_id FROM yjs_room_updates"
      );
      assert.deepEqual(remainingYjsAfterPageDelete.rows, [{ page_id: "pg-target" }]);

      // Delete board -> cascades page 2's board_page, elements, versions and yjs updates
      assert.equal(await repos.workspace.deleteBoard("board-studio-1"), true);
      const countsAfterBoardDelete = await db.query<{
        pages: number;
        elements: number;
        versions: number;
        yjs: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM board_pages) AS pages,
           (SELECT COUNT(*)::int FROM board_page_elements) AS elements,
           (SELECT COUNT(*)::int FROM page_versions) AS versions,
           (SELECT COUNT(*)::int FROM yjs_room_updates) AS yjs`
      );
      assert.deepEqual(countsAfterBoardDelete.rows[0], { pages: 0, elements: 0, versions: 0, yjs: 0 });
    } finally {
      await db.close();
    }
  });

  it("bridges pre-0008 snapshot v1 boards.pages with colliding page IDs into normalized v4 board_pages and board_page_elements (#352)", async () => {
    const pre0008Dir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-snap-pre0008-"));
    const legacyDb = createPgliteDatabase(new PGlite());
    const targetDb = createPgliteDatabase(new PGlite());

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
         ('app-v1-a', 'Applikation', 'OrderApp', 'App A', '{"tempo":12}'::jsonb, 1)`
      );
      await legacyDb.query(
        `INSERT INTO folders (id, name, sort_order, props) VALUES
         ('fld-v1', 'EA-mapp', 1, '{"ignored":true}'::jsonb)`
      );
      await legacyDb.query(
        `INSERT INTO boards (id, folder_id, name, description, pages, props, yjs_state, revision) VALUES
         ('b-v1-a', 'fld-v1', 'Tavla 1', 'A', $1::jsonb, '{}'::jsonb, $3, 1),
         ('b-v1-b', 'fld-v1', 'Tavla 2', 'B', $2::jsonb, '{}'::jsonb, NULL, 1)`,
        [
          JSON.stringify([
            {
              id: "page-1",
              name: "Flik A",
              architectureState: "current",
              reviewStatus: "draft",
              nodes: [{ id: "na-1", type: "appNode", position: { x: 10, y: 10 }, data: { label: "OrderApp", reference: "app-v1-a", tempo: 12 } }],
              edges: []
            }
          ]),
          JSON.stringify([
            {
              id: "page-1",
              name: "Flik B",
              architectureState: "target",
              reviewStatus: "reviewed",
              nodes: [{ id: "nb-1", type: "appNode", position: { x: 20, y: 20 }, data: { label: "OrderApp", apmId: "app-v1-a" } }],
              edges: []
            }
          ]),
          Buffer.from([7, 8, 9])
        ]
      );
      await legacyDb.query(
        `INSERT INTO page_versions (id, board_id, page_id, version_number, page_name, label, saved_by, revision, nodes, edges) VALUES
         ('pv-v1-b', 'b-v1-b', 'page-1', 1, 'Flik B', 'V1 snapshot', 'Arkitekt', 1, '[]'::jsonb, '[]'::jsonb)`
      );
      await legacyDb.query(
        `INSERT INTO yjs_room_updates (room_key, instance_id, update_bytes) VALUES
         ('b-v1-b-page-1', 'dev', $1)`,
        [Buffer.from([55, 66])]
      );

      const v1Envelope = await exportPortableSnapshot(legacyDb, {
        sourceInstanceId: "pre0008",
        migrationsDir: pre0008Dir
      });
      assert.equal(v1Envelope.manifest.format, LEGACY_SNAPSHOT_FORMAT_V1);

      await runPendingMigrations(targetDb);
      const restoreRes = await restorePortableSnapshot(targetDb, encodeSnapshotGzip(v1Envelope));
      assert.equal(restoreRes.restoredTables.includes("board_pages"), true);
      assert.equal(restoreRes.restoredTables.includes("board_page_elements"), true);

      const targetRepos = createRepositories(targetDb);
      const occurrences: DiagramOccurrenceDto[] = await targetRepos.workspace.listDiagramOccurrencesForObject("app-v1-a");
      assert.equal(occurrences.length, 2);
      assert.equal(occurrences.some(o => o.boardId === "b-v1-a" && o.pageId === "page-1"), true);
      assert.equal(occurrences.some(o => o.boardId === "b-v1-b" && o.pageId === "b-v1-b__page-1"), true);

      const remappedVersions = await targetRepos.workspace.listPageVersions("b-v1-b", "b-v1-b__page-1");
      assert.equal(remappedVersions.length, 1);

      // Export back out as v2 and verify board_pages + board_page_elements roundtrip
      const v2Envelope = await exportPortableSnapshot(targetDb, { sourceInstanceId: "v4" });
      assert.equal(v2Envelope.manifest.format, SNAPSHOT_FORMAT);
      assert.equal(v2Envelope.tables.board_pages.length, 2);
      assert.equal(v2Envelope.tables.board_page_elements.length, 2);
      assert.equal(v2Envelope.tables.yjs_room_updates.length, 1);
      assert.equal(v2Envelope.tables.yjs_room_updates[0].page_id, "b-v1-b__page-1");
    } finally {
      await legacyDb.close();
      await targetDb.close();
      await fs.rm(pre0008Dir, { recursive: true, force: true });
    }
  });
});
