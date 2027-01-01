import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import {
  DEFAULT_MIGRATIONS_DIR,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations
} from "../db";

describe("Migration 0008 object_team_roles PK collision (#373)", () => {
  it("migrates multi-role objects pointing to the same team without object_team_roles_pkey collision", async () => {
    const tmpMigDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-mig0008-"));
    const pglite = new PGlite();
    const sqlDb = createPgliteDatabase(pglite);

    try {
      const preV4Files = [
        "0001_initial_schema.sql",
        "0002_yjs_room_updates.sql",
        "0003_ws_tickets.sql",
        "0004_broker_ticket_nonces.sql",
        "0005_metamodel_v2_trefoil_lcm_and_provenance.sql",
        "0006_metamodel_v3_capability_lifecycle.sql",
        "0007_metamodel_v4_types_and_constraints.sql"
      ];
      for (const file of preV4Files) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, file), path.join(tmpMigDir, file));
      }

      const preMig = await runPendingMigrations(sqlDb, { migrationsDir: tmpMigDir });
      assert.equal(preMig.appliedVersions.length, 7);

      // Seed v3/0007 data mirroring Neon dev app-0 where both ownerTeamId and developedByTeamId point to team-0
      await sqlDb.query(
        `INSERT INTO ea_nodes (id, type, name, description, props)
         VALUES
           ('dom-0', 'Produktomrade', 'Kärnplattform', '', '{}'::jsonb),
           ('team-0', 'Team', 'Plattformsteam', '', '{"domainId":"dom-0"}'::jsonb),
           ('team-5', 'Team', 'Säkerhetsteam', '', '{"domainId":"dom-0"}'::jsonb),
           ('team-6', 'Team', 'Driftteam', '', '{"domainId":"dom-0"}'::jsonb),
           ('app-0', 'Applikation', 'Kärnapplikation', '', $1::jsonb)`,
        [
          JSON.stringify({
            domainId: "dom-0",
            architectureState: "AsIs",
            portfolioAction: "Invest",
            criticality: "High",
            tempo: 1,
            techDebt: "Low",
            deliveryModel: "PaaSBased",
            ownerTeamId: "team-0",
            developedByTeamId: "team-0",
            securedByTeamId: "team-5",
            operatedByTeamId: "team-6"
          })
        ]
      );

      await sqlDb.query(
        `INSERT INTO ea_edges (id, source_id, target_id, type, via_component_ids, props)
         VALUES
           ('edge-app-0-team', 'app-0', 'team-0', 'OWNED_BY', '[]'::jsonb, '{}'::jsonb),
           ('edge-app-0-developed_by-team-0', 'app-0', 'team-6', 'OPERATED_BY', '[]'::jsonb, '{}'::jsonb)`
      );

      for (const file of [
        "0008_discrete_entity_schema_v4.sql",
        "0009_normalized_ea_studio_schema.sql",
        "0010_normalized_zone4_schema.sql",
        "0011_iam_rbac.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, file), path.join(tmpMigDir, file));
      }

      const v4Mig = await runPendingMigrations(sqlDb, { migrationsDir: tmpMigDir });
      assert.equal(v4Mig.appliedVersions.includes("0008_discrete_entity_schema_v4"), true);
      assert.equal(v4Mig.appliedVersions.includes("0011_iam_rbac"), true);

      const readiness = await checkDatabaseReadiness(sqlDb, { migrationsDir: tmpMigDir });
      assert.equal(readiness.ready, true);
      assert.equal(readiness.schemaVersion, "0011_iam_rbac");

      const graph = await createRepositories(sqlDb).graph.getGraph();
      const app0 = graph.nodes.find(n => n.id === "app-0") as unknown as Record<string, unknown> | undefined;
      assert.ok(app0, "Expected migrated app-0 node");
      assert.equal(app0.ownerTeamId, "team-0");
      assert.equal(app0.developedByTeamId, "team-0");
      assert.equal(app0.securedByTeamId, "team-5");
      assert.equal(app0.operatedByTeamId, "team-6");

      const teamEdges = graph.edges.filter(e => e.sourceId === "app-0");
      assert.ok(
        teamEdges.some(e => e.id === "edge-app-0-team" && e.type === "OWNED_BY" && e.targetId === "team-0"),
        "Expected explicit OWNED_BY edge preserved"
      );
      assert.ok(
        teamEdges.some(e => e.type === "DEVELOPED_BY" && e.targetId === "team-0"),
        "Expected DEVELOPED_BY edge to team-0 preserved"
      );
      assert.ok(
        teamEdges.some(e => e.type === "SECURED_BY" && e.targetId === "team-5"),
        "Expected SECURED_BY edge to team-5 preserved"
      );
      assert.ok(
        teamEdges.some(e => e.id === "edge-app-0-developed_by-team-0" && e.type === "OPERATED_BY" && e.targetId === "team-6"),
        "Expected explicit OPERATED_BY edge preserved"
      );
    } finally {
      await sqlDb.close();
      await fs.rm(tmpMigDir, { recursive: true, force: true });
    }
  });
});
