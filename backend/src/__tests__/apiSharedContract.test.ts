import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import {
  METAMODEL_VERSION,
  isAssessmentValueDto,
  isEvidenceSourceClassDto,
  validateEAEdgePayload,
  validateEANodePayload,
  validateFieldLeverageEntryDto,
  validateQuestionSummaryDto,
  validateVendorConcentrationWarningDto,
  validateWsTicketResponseDto
} from "../../../shared";
import { createAppBundle } from "../app";
import {
  createPgDatabase,
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase,
  type SqlDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";

async function runApiContractSuite(sqlDb: SqlDatabase): Promise<void> {
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);

  const sessionSecret = "contract-test-secret-0123456789abcdef";
  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "contract-shared-password",
    rootAdminEmails: ["alex.kontrakt@example.org"],
    sessionSecret
  });

  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const oidcUser = { name: "Alex Kontrakt", email: "alex.kontrakt@example.org", authMethod: "oidc" as const };
    const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
    await createRepositories(sqlDb).session.createSession(
      token,
      oidcUser,
      new Date(Date.now() + 3_600_000).toISOString()
    );
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // 1. /readyz matches shared METAMODEL_VERSION & POST /api/auth/ws-ticket matches WsTicketResponseDto
    const readyRes = await fetch(`${baseUrl}/readyz`);
    assert.equal(readyRes.status, 200);
    const readyBody = (await readyRes.json()) as { metamodelVersion: number; ready: boolean };
    assert.equal(readyBody.ready, true);
    assert.equal(readyBody.metamodelVersion, METAMODEL_VERSION);

    const wsTicketRes = await fetch(`${baseUrl}/api/auth/ws-ticket`, { method: "POST", headers });
    assert.equal(wsTicketRes.status, 200);
    const wsTicketCheck = validateWsTicketResponseDto(await wsTicketRes.json());
    assert.equal(
      wsTicketCheck.valid,
      true,
      `POST /api/auth/ws-ticket returned invalid WsTicketResponseDto: ${wsTicketCheck.valid ? "" : wsTicketCheck.errors.join("; ")}`
    );

    // 2. GET & POST /api/graph/nodes validate via shared validateEANodePayload
    const nodesRes = await fetch(`${baseUrl}/api/graph/nodes`, { headers });
    assert.equal(nodesRes.status, 200);
    const nodes = (await nodesRes.json()) as unknown[];
    assert.ok(nodes.length > 0, "Seeded graph must return nodes");
    for (const rawNode of nodes) {
      const check = validateEANodePayload(rawNode);
      assert.equal(check.valid, true, `GET /api/graph/nodes returned invalid EANode: ${check.valid ? "" : check.errors.join("; ")}`);
    }

    const createNodeRes = await fetch(`${baseUrl}/api/graph/nodes`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: "app-contract-1",
        type: "Applikation",
        name: "Kontraktstest-App",
        description: "Skapad i kontraktstest",
        criticality: "Medium",
        portfolioAction: "Invest"
      })
    });
    assert.equal(createNodeRes.status, 200);
    const createdNodeCheck = validateEANodePayload(await createNodeRes.json());
    assert.equal(createdNodeCheck.valid, true);

    // 3. GET & POST /api/graph/edges validate via shared validateEAEdgePayload
    const edgesRes = await fetch(`${baseUrl}/api/graph/edges`, { headers });
    assert.equal(edgesRes.status, 200);
    const edges = (await edgesRes.json()) as unknown[];
    assert.ok(edges.length > 0, "Seeded graph must return edges");
    for (const rawEdge of edges) {
      const check = validateEAEdgePayload(rawEdge);
      assert.equal(check.valid, true, `GET /api/graph/edges returned invalid EAEdge: ${check.valid ? "" : check.errors.join("; ")}`);
    }

    // 4. GET /api/questions and /api/questions/:id validate against QuestionSummaryDto
    const qRes = await fetch(`${baseUrl}/api/questions`, { headers });
    assert.equal(qRes.status, 200);
    const qBody = (await qRes.json()) as { themes: Array<{ questions: unknown[] }> };
    assert.ok(Array.isArray(qBody.themes) && qBody.themes.length > 0);
    let firstQuestionId = "";
    for (const theme of qBody.themes) {
      for (const q of theme.questions) {
        const check = validateQuestionSummaryDto(q);
        assert.equal(check.valid, true, `Invalid QuestionSummaryDto: ${check.valid ? "" : check.errors.join("; ")}`);
        if (!firstQuestionId && check.valid) {
          firstQuestionId = check.value.id;
        }
      }
    }
    assert.ok(firstQuestionId.length > 0);

    const qDetailRes = await fetch(`${baseUrl}/api/questions/${encodeURIComponent(firstQuestionId)}`, { headers });
    assert.equal(qDetailRes.status, 200);
    const qDetail = (await qDetailRes.json()) as { question: unknown };
    const qDetailCheck = validateQuestionSummaryDto(qDetail.question);
    assert.equal(qDetailCheck.valid, true);

    // 5. GET /api/data-quality validates leverageActionList against FieldLeverageEntryDto
    const dqRes = await fetch(`${baseUrl}/api/data-quality`, { headers });
    assert.equal(dqRes.status, 200);
    const dqBody = (await dqRes.json()) as { leverageActionList: unknown[] };
    assert.ok(Array.isArray(dqBody.leverageActionList) && dqBody.leverageActionList.length > 0);
    for (const entry of dqBody.leverageActionList) {
      const check = validateFieldLeverageEntryDto(entry);
      assert.equal(check.valid, true, `Invalid FieldLeverageEntryDto: ${check.valid ? "" : check.errors.join("; ")}`);
    }

    // 6. GET /api/procurements/:id & comparison-matrix validate VendorConcentrationWarningDto + assessment enums
    const procRes = await fetch(`${baseUrl}/api/procurements/proc-billing-1`, { headers });
    assert.equal(procRes.status, 200);
    const procBody = (await procRes.json()) as { concentrationWarnings: unknown[] };
    assert.ok(Array.isArray(procBody.concentrationWarnings) && procBody.concentrationWarnings.length > 0);
    for (const warning of procBody.concentrationWarnings) {
      const check = validateVendorConcentrationWarningDto(warning);
      assert.equal(
        check.valid,
        true,
        `Invalid VendorConcentrationWarningDto: ${check.valid ? "" : check.errors.join("; ")}`
      );
    }

    const matrixRes = await fetch(`${baseUrl}/api/decisions/proc-billing-1/assessments`, { headers });
    assert.equal(matrixRes.status, 200);
    const matrixBody = (await matrixRes.json()) as {
      rows: Array<{ cells: Array<{ value: unknown; sourceClasses: unknown[] }> }>;
    };
    assert.ok(Array.isArray(matrixBody.rows) && matrixBody.rows.length > 0);
    for (const row of matrixBody.rows) {
      for (const cell of row.cells) {
        assert.equal(isAssessmentValueDto(cell.value), true, `Unexpected cell value: ${String(cell.value)}`);
        for (const sc of cell.sourceClasses) {
          assert.equal(isEvidenceSourceClassDto(sc), true, `Unexpected sourceClass: ${String(sc)}`);
        }
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
    await bundle.closeResources();
    await sqlDb.close();
  }
}

describe("Runtime API Contract Tests Against @shared Validators (#217)", () => {
  it("validates HTTP API responses against @shared runtime contracts on PGlite", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runApiContractSuite(sqlDb);
  });

  it("validates HTTP API responses against @shared runtime contracts on PostgreSQL when DATABASE_URL is configured", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) return;
    const schemaName = `test_api_contract_${Date.now()}`;
    const adminDb = createPgDatabase({ connectionString: databaseUrl });
    await adminDb.exec(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
    const pgDb = createPgDatabase({ connectionString: databaseUrl, searchPath: schemaName });
    try {
      await runApiContractSuite(pgDb);
    } finally {
      await pgDb.close();
      await adminDb.exec(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`);
      await adminDb.close();
    }
  });
});
