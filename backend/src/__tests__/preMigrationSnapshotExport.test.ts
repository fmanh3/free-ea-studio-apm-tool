import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_MIGRATIONS_DIR,
  LEGACY_SNAPSHOT_FORMAT_V1,
  SNAPSHOT_FORMAT,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  listMigrationFiles,
  restorePortableSnapshot,
  runPendingMigrations
} from "../db";

async function copyMigrationsUpTo(targetDir: string, allFiles: string[], maxPrefix: string): Promise<void> {
  for (const file of allFiles) {
    if (file.slice(0, 4) <= maxPrefix) {
      await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, file), path.join(targetDir, file));
    }
  }
}

describe("Pre-migration exportPortableSnapshot & restore across 0003-0011 (#376)", () => {
  it("exports snapshots cleanly before migrations at 0003, 0008, 0009, 0010 and restores to 0011", async () => {
    const tmpMigDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-premig-"));
    const pglite = new PGlite();
    const sqlDb = createPgliteDatabase(pglite);
    const allMigFiles = (await listMigrationFiles(DEFAULT_MIGRATIONS_DIR)).map((m) => m.fileName);

    try {
      // 1. 0003_ws_tickets (prod baseline) -> seed V1 data & export with full DEFAULT_MIGRATIONS_DIR + includeIamState: true
      await copyMigrationsUpTo(tmpMigDir, allMigFiles, "0003");
      const m0003 = await runPendingMigrations(sqlDb, { migrationsDir: tmpMigDir });
      assert.equal(m0003.appliedVersions.length, 3);

      await sqlDb.query(
        `INSERT INTO ea_nodes (id, type, name, description, props) VALUES
         ('dom-1', 'Produktomrade', 'Kärndomän', 'Domän', '{}'::jsonb),
         ('team-1', 'Team', 'Plattformsteam', 'Team', '{"domainId":"dom-1"}'::jsonb),
         ('app-1', 'Applikation', 'Kärnsystem', 'Beskrivning', '{"domainId":"dom-1","ownerTeamId":"team-1","state":"AsIs","action":"Invest","criticality":"High"}'::jsonb)`
      );
      await sqlDb.query(
        `INSERT INTO ea_edges (id, source_id, target_id, type) VALUES ('e-app-dom', 'app-1', 'dom-1', 'BELONGS_TO_DOMAIN')`
      );
      await sqlDb.query(
        `INSERT INTO boards (id, name, description, pages) VALUES ($1, $2, $3, $4::jsonb)`,
        [
          "board-1",
          "Översiktstavla",
          "Prod-tavla",
          JSON.stringify([
            {
              id: "page-1",
              name: "Flik 1",
              nodes: [{ id: "cn-1", type: "appNode", position: { x: 40, y: 60 }, data: { label: "Kärnsystem", apmObjectId: "app-1" } }],
              edges: []
            }
          ])
        ]
      );
      await sqlDb.query(
        `INSERT INTO initiatives (id, name, level, status, payload) VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          "init-1",
          "Molnlyft Q1",
          "Slag",
          "Utredning",
          JSON.stringify({ description: "Flytta till Cloud Run", scopeAnchorIds: ["dom-1"], ownerTeamId: "team-1" })
        ]
      );

      const snap0003 = await exportPortableSnapshot(sqlDb, { sourceInstanceId: "prod", includeIamState: true });
      assert.equal(snap0003.manifest.format, LEGACY_SNAPSHOT_FORMAT_V1);
      assert.equal(snap0003.manifest.schemaVersion, "0003_ws_tickets");
      assert.deepEqual(snap0003.tables.technical_relation_reviews, []);
      assert.equal(snap0003.tables.ea_nodes.length, 3);
      assert.equal(snap0003.tables.boards.length, 1);
      assert.equal(snap0003.tables.initiatives.length, 1);

      // 2. 0008_discrete_entity_schema_v4 (CTI v4 men före 0009 board_pages & 0010 decisions)
      await copyMigrationsUpTo(tmpMigDir, allMigFiles, "0008");
      await runPendingMigrations(sqlDb, { migrationsDir: tmpMigDir });
      const snap0008 = await exportPortableSnapshot(sqlDb, { sourceInstanceId: "prod", includeIamState: true });
      assert.equal(snap0008.manifest.format, SNAPSHOT_FORMAT);
      assert.equal(snap0008.manifest.schemaVersion, "0008_discrete_entity_schema_v4");
      assert.equal(snap0008.tables.ea_objects.length, 3);
      assert.equal(snap0008.tables.boards.length, 1);
      assert.equal(snap0008.tables.initiatives.length, 1);

      // 3. 0009 (EA Studio v4 normaliserad, före 0010 decisions & 0011 iam_users)
      await copyMigrationsUpTo(tmpMigDir, allMigFiles, "0009");
      await runPendingMigrations(sqlDb, { migrationsDir: tmpMigDir });
      const snap0009 = await exportPortableSnapshot(sqlDb, { sourceInstanceId: "prod", includeIamState: true });
      assert.equal(snap0009.manifest.format, SNAPSHOT_FORMAT);
      assert.equal(snap0009.tables.board_pages.length, 1);
      assert.equal(snap0009.tables.initiatives.length, 1);

      // 4. 0010 (Zone 4 normaliserad, före 0011 iam_users)
      await copyMigrationsUpTo(tmpMigDir, allMigFiles, "0010");
      await runPendingMigrations(sqlDb, { migrationsDir: tmpMigDir });
      const snap0010 = await exportPortableSnapshot(sqlDb, { sourceInstanceId: "prod", includeIamState: true });
      assert.equal(snap0010.manifest.format, SNAPSHOT_FORMAT);
      assert.equal(snap0010.tables.initiatives.length, 1);
      assert.equal(snap0010.tables.iam_users, undefined);

      // 5. 0011 full migrering & readiness + återställning av både 0003- och 0008-snapshots till 0011
      await runPendingMigrations(sqlDb);
      const readiness = await checkDatabaseReadiness(sqlDb);
      assert.equal(readiness.ready, true);

      for (const snap of [snap0003, snap0008]) {
        const targetPg = new PGlite();
        const targetDb = createPgliteDatabase(targetPg);
        try {
          await runPendingMigrations(targetDb);
          await restorePortableSnapshot(targetDb, encodeSnapshotGzip(snap), { mode: "empty-only" });
          const repos = createRepositories(targetDb);
          const restoredApp = await repos.graph.getNodeById("app-1");
          assert.equal(restoredApp?.node.name, "Kärnsystem");
          const restoredBoard = await repos.workspace.getBoardById("board-1");
          assert.equal(restoredBoard?.pages.length, 1);
          assert.equal(restoredBoard?.pages[0]?.nodes[0]?.id, "cn-1");
          const restoredInit = await repos.transformation.getInitiativeById("init-1");
          assert.equal(restoredInit?.record.name, "Molnlyft Q1");
        } finally {
          await targetDb.close();
        }
      }
    } finally {
      await sqlDb.close();
      await fs.rm(tmpMigDir, { recursive: true, force: true });
    }
  });
});
