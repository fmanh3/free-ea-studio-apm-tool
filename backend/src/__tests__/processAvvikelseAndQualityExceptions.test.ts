import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import {
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { expandNodeFromApmGraph } from "../services/eaWorkspaceEngine";
import {
  deriveTechnicalObjectSecurity,
  getFieldCatalogForType,
  type DataQualityReportDto,
  type EAEdge,
  type EANode,
  type QualityExceptionDto
} from "../types/coreTypes";

interface QualityExceptionApiResponse {
  exceptions?: QualityExceptionDto[];
  exception?: QualityExceptionDto;
  success?: boolean;
  error?: string;
}

interface DataQualityWithExceptionsDto extends DataQualityReportDto {
  qualityExceptions?: QualityExceptionDto[];
}

interface StewardshipDispensationItemShape {
  id: string;
  name: string;
  code?: string;
  exceptionDomain: string;
  severity: string;
  status: string;
  expiresAt?: string;
  daysUntilExpiry?: number | null;
  isExpired?: boolean;
  isExpiringSoon?: boolean;
  ownerTeamId?: string;
  ownerTeamName?: string;
  affectedObjects?: Array<{ id: string; name: string; type: string }>;
}

interface StewardshipApiShape {
  totalTracked: number;
  dispensations?: StewardshipDispensationItemShape[];
  expiringOrExpiredDispensationsCount?: number;
}

interface MatrixApiShape {
  preset: string;
  title: string;
  rowType: string;
  colType: string;
  transposed: boolean;
  rows: Array<{ id: string; name: string; type: string; subtitle?: string; hasGap: boolean }>;
  cols: Array<{ id: string; name: string; type: string; hasGap: boolean }>;
  cells: Array<{ rowId: string; colId: string; value: string; isInherited?: boolean }>;
}

interface ProductDomainPortfolioApiShape {
  domains: Array<{
    id: string;
    name: string;
    objects: Array<{ id: string; name: string; type: string }>;
  }>;
  deviations: Array<{
    domainId: string;
    objectId: string;
    objectName: string;
    category: string;
    severity: string;
    description: string;
  }>;
}

async function apiJson<T>(
  baseUrl: string,
  method: string,
  urlPath: string,
  token: string,
  body?: unknown
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, data: parsed as T };
}

async function mcpCall<T>(
  baseUrl: string,
  mcpBearerToken: string,
  method: string,
  params?: Record<string, unknown>
): Promise<{ status: number; result?: T; error?: { code: number; message: string } }> {
  const res = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${mcpBearerToken}`
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: `${method}-${Date.now()}`, method, params })
  });
  const body = (await res.json()) as {
    result?: { content?: Array<{ type: string; text: string }> } & Record<string, unknown>;
    error?: { code: number; message: string };
  };
  const rawText = body.result?.content?.[0]?.text;
  let parsed: unknown = body.result;
  if (typeof rawText === "string") {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }
  return { status: res.status, result: parsed as T, error: body.error };
}

describe("Del M1.3 (#343): Process, Avvikelse & quality_exceptions end-to-end", () => {
  it("seeds vendor-neutral Process and Avvikelse objects in generateDecoupledLandscape and completes Avvikelse fieldCatalog", () => {
    const landscape = generateDecoupledLandscape();
    const processNodes = landscape.nodes.filter(n => n.type === "Process");
    const avvikelseNodes = landscape.nodes.filter(n => n.type === "Avvikelse");

    assert.ok(processNodes.length >= 2, "Seed landscape must include at least 2 Process nodes");
    assert.ok(avvikelseNodes.length >= 1, "Seed landscape must include at least 1 Avvikelse node");
    assert.equal(
      landscape.edges.some(e => e.type === "SUPPORTS_CAPABILITY"),
      true,
      "Seed landscape must connect Process -> Formaga via SUPPORTS_CAPABILITY"
    );
    assert.equal(
      landscape.edges.some(e => e.type === "APPLIES_TO"),
      true,
      "Seed landscape must connect Avvikelse -> affected object via APPLIES_TO"
    );

    const avvFields = getFieldCatalogForType("Avvikelse").map(f => f.fieldName);
    assert.ok(avvFields.includes("decisionId"), "Avvikelse catalog must expose decisionId");
    assert.ok(avvFields.includes("affectedObjectIds"), "Avvikelse catalog must expose affectedObjectIds");

    // Expand a seeded Process node on EA Studio canvas
    const procNode = processNodes[0];
    const expanded = expandNodeFromApmGraph(
      {
        anchorNodeId: "canvas-proc-anchor",
        anchorX: 300,
        anchorY: 100,
        apmId: procNode.id,
        nodeType: "processNode",
        existingApmIds: []
      },
      landscape.nodes,
      landscape.edges
    );
    assert.equal(expanded.matchedApmNode?.id, procNode.id);
    assert.ok(
      expanded.spawnedNodes.length >= 2,
      "Expanding a Process node must spawn linked capabilities/information/technical nodes"
    );
  });

  it("enforces human auth, audit logging and epistemic honesty for quality_exceptions, and exposes Process/Avvikelse in matrices, stewardship, product domains and MCP", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb);

    const sessionSecret = "m13-session-secret-0123456789abcdef0123456789";
    const mcpApiKey = "m13-mcp-api-key-987654";
    const bundle = createAppBundle({
      sqlDb,
      requireDatabase: true,
      nodeEnv: "production",
      sharedPassword: "m13-shared-password",
      rootAdminEmails: ["karin.steward@example.org"],
      sessionSecret,
      mcpApiKey
    });

    const server = await new Promise<import("http").Server>(resolve => {
      const s = bundle.app.listen(0, () => resolve(s));
    });

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      // Obtain both dev_password token (forbidden for human governance in prod) and OIDC human token
      const devLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "m13-shared-password" })
      });
      assert.equal(devLogin.status, 200);
      const devToken = ((await devLogin.json()) as { token: string }).token;

      const humanUser = { name: "Karin Steward", email: "karin.steward@example.org", authMethod: "oidc" as const };
      const humanToken = createSignedSessionToken(humanUser, sessionSecret, 3_600_000);
      await createRepositories(sqlDb).session.createSession(
        humanToken,
        humanUser,
        new Date(Date.now() + 3_600_000).toISOString()
      );

      const mcpTokenRes = await apiJson<{ token: string }>(
        baseUrl,
        "POST",
        "/api/auth/mcp-token",
        humanToken,
        { ttlMinutes: 30 }
      );
      assert.equal(mcpTokenRes.status, 200);
      const scopedMcpToken = mcpTokenRes.data.token;

      // 1. Seeded quality_exceptions exist immediately after seedDatabase()
      const initialExcRes = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "GET",
        "/api/governance/quality-exceptions",
        humanToken
      );
      assert.equal(initialExcRes.status, 200);
      assert.ok(
        (initialExcRes.data.exceptions?.length ?? 0) >= 1,
        "seedDatabase() must seed at least one genuine quality_exceptions record"
      );

      // 2. ADR 0009: Reject agent token (scope=mcp) and dev_password in production
      const agentAttempt = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        scopedMcpToken,
        {
          objectId: "app-0",
          exceptionScope: "MissingInformationLink",
          reason: "Agentförsök ska blockeras"
        }
      );
      assert.equal(agentAttempt.status, 403);

      const devAttempt = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        devToken,
        {
          objectId: "app-0",
          exceptionScope: "MissingInformationLink",
          reason: "Dev-lösenord ska blockeras i produktion"
        }
      );
      assert.equal(devAttempt.status, 403);

      // 3. Create an unlinked technical Applikation (no domainId, no components, no Information)
      const unlinkedApp: EANode = {
        id: "app-test-qe",
        type: "Applikation",
        name: "Teknisk Gateway Utility",
        description: "Ren transportutility utan egen verksamhetsinformation",
        architectureState: "AsIs",
        portfolioAction: "Tolerate",
        operationalState: "Active",
        lifecycleState: "Live",
        workState: "NoChange",
        ownerTeamId: "team-1"
      };
      const createAppRes = await apiJson<{ success: boolean }>(
        baseUrl,
        "POST",
        "/api/graph/nodes",
        humanToken,
        unlinkedApp
      );
      assert.equal(createAppRes.status, 200);

      // Verify validation: short reason (400) & unknown objectId (404)
      const shortReasonRes = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        humanToken,
        { objectId: "app-test-qe", exceptionScope: "MissingDomainLink", reason: "kort" }
      );
      assert.equal(shortReasonRes.status, 400);

      const missingObjRes = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        humanToken,
        { objectId: "app-does-not-exist", exceptionScope: "MissingDomainLink", reason: "Giltig motivering men okänt objekt" }
      );
      assert.equal(missingObjRes.status, 404);

      // Register MissingDomainLink, MissingComponentLink and MissingInformationLink
      const putDomainExc = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        humanToken,
        {
          objectId: "app-test-qe",
          exceptionScope: "MissingDomainLink",
          reason: "Delad teknisk gateway mellan flera domäner tills vidare",
          registeredBy: "spoofed@evil.example.org",
          reviewBy: "2027-06-30"
        }
      );
      assert.equal(putDomainExc.status, 200);
      assert.ok(putDomainExc.data.exception);
      assert.equal(
        putDomainExc.data.exception.registeredBy,
        "karin.steward@example.org",
        "Server must stamp registeredBy from authenticated req.user, never client payload"
      );

      const putCompExc = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        humanToken,
        {
          objectId: "app-test-qe",
          exceptionScope: "MissingComponentLink",
          reason: "Managed serverless-runtime utan separata komponentnoder i katalogen"
        }
      );
      assert.equal(putCompExc.status, 200);

      const putInfoExc = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "PUT",
        "/api/governance/quality-exceptions",
        humanToken,
        {
          objectId: "app-test-qe",
          exceptionScope: "MissingInformationLink",
          reason: "Utredning bekräftar att endast teknisk healthcheck-telemetri passerar utan affärsdata"
        }
      );
      assert.equal(putInfoExc.status, 200);

      // Verify data quality report discounts MissingDomainLink & MissingComponentLink, exposes qualityExceptions & knownExceptions,
      // while deriveTechnicalObjectSecurity strictly keeps derivedSecurity === null (never Public/K1!)
      const dqRes = await apiJson<DataQualityWithExceptionsDto>(
        baseUrl,
        "GET",
        "/api/data-quality",
        humanToken
      );
      assert.equal(dqRes.status, 200);
      const domainCov = dqRes.data.allFieldMeasurements.find(
        m => m.objectType === "Applikation" && m.fieldName === "domainId"
      );
      assert.ok(domainCov);
      assert.equal(
        domainCov.missingObjectIds.includes("app-test-qe"),
        false,
        "MissingDomainLink exception must remove object from domainId missingObjectIds"
      );
      assert.equal(
        dqRes.data.componentHygiene.missingBreakdownIds.includes("app-test-qe"),
        false,
        "MissingComponentLink exception must remove object from missingBreakdownIds"
      );
      assert.ok(
        dqRes.data.qualityExceptions?.some(
          e => e.objectId === "app-test-qe" && e.exceptionScope === "MissingInformationLink"
        ),
        "DataQualityReportDto must include active qualityExceptions"
      );
      assert.ok(
        dqRes.data.knownExceptions.some(k => k.objectType === "Applikation"),
        "knownExceptions must surface registered quality exceptions"
      );

      const [nodesRes, edgesRes] = await Promise.all([
        apiJson<EANode[]>(baseUrl, "GET", "/api/graph/nodes", humanToken),
        apiJson<EAEdge[]>(baseUrl, "GET", "/api/graph/edges", humanToken)
      ]);
      const secSummary = deriveTechnicalObjectSecurity("app-test-qe", nodesRes.data, edgesRes.data);
      assert.equal(secSummary.derivedSecurity, null, "quality_exceptions must never fabricate Public security");
      assert.equal(secSummary.derivedConfidentiality, null, "quality_exceptions must never fabricate K1");

      // Revoke MissingDomainLink and verify audit_events + re-appearance in missingObjectIds
      const domainExcId = putDomainExc.data.exception.id;
      const delRes = await apiJson<QualityExceptionApiResponse>(
        baseUrl,
        "DELETE",
        `/api/governance/quality-exceptions/${encodeURIComponent(domainExcId)}`,
        humanToken
      );
      assert.equal(delRes.status, 200);

      const auditEvents = await createRepositories(sqlDb).governance.listAuditEvents({
        entityType: "quality_exception",
        entityId: domainExcId
      });
      assert.ok(
        auditEvents.some(a => a.eventType === "QUALITY_EXCEPTION_UPSERTED") &&
          auditEvents.some(a => a.eventType === "QUALITY_EXCEPTION_DELETED"),
        "Upsert and delete of quality_exceptions must write immutable audit_events"
      );

      const dqAfterRevoke = await apiJson<DataQualityWithExceptionsDto>(
        baseUrl,
        "GET",
        "/api/data-quality",
        humanToken
      );
      const domainCovAfter = dqAfterRevoke.data.allFieldMeasurements.find(
        m => m.objectType === "Applikation" && m.fieldName === "domainId"
      );
      assert.equal(
        domainCovAfter?.missingObjectIds.includes("app-test-qe"),
        true,
        "Revoking MissingDomainLink must restore gap in data quality report"
      );

      // 4. Process matrices (process_x_capability, process_x_information, process_x_app) + transpose
      for (const [preset, expectedColType] of [
        ["process_x_capability", "Formaga"],
        ["process_x_information", "Information"],
        ["process_x_app", "Applikation"]
      ] as const) {
        const matRes = await apiJson<MatrixApiShape>(
          baseUrl,
          "GET",
          `/api/matrix?preset=${preset}`,
          humanToken
        );
        assert.equal(matRes.status, 200);
        assert.equal(matRes.data.preset, preset);
        assert.equal(matRes.data.rowType, "Process");
        assert.equal(matRes.data.colType, expectedColType);
        assert.ok(matRes.data.rows.length >= 2, `${preset} must include Process rows`);
        assert.ok(matRes.data.cells.length >= 1, `${preset} must produce at least 1 cell from seed`);
      }

      // 5. Create expiring Avvikelse in PGlite and verify MyStewardshipView (/api/stewardship) + ProductDomainView (/api/product-domains)
      const soonDate = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
      const expAvv: EANode = {
        id: "avv-test-expiring",
        type: "Avvikelse",
        name: "Tillfällig krypteringsdispens för betalningskö",
        description: "Går ut inom kort och kräver omprövning",
        code: "AVV-TEST-01",
        exceptionDomain: "Security",
        severity: "Critical",
        status: "Open",
        expiresAt: soonDate,
        ownerTeamId: "team-1",
        approvedByPersonId: "person-0",
        affectedObjectIds: ["app-0"]
      };
      await apiJson(baseUrl, "POST", "/api/graph/nodes", humanToken, expAvv);
      await apiJson(baseUrl, "POST", "/api/graph/edges", humanToken, {
        id: "edge-avv-test-applies",
        sourceId: "avv-test-expiring",
        targetId: "app-0",
        type: "APPLIES_TO"
      });

      const stewRes = await apiJson<StewardshipApiShape>(
        baseUrl,
        "GET",
        "/api/stewardship?teamId=team-1",
        humanToken
      );
      assert.equal(stewRes.status, 200);
      const foundDisp = stewRes.data.dispensations?.find(d => d.id === "avv-test-expiring");
      assert.ok(foundDisp, "GET /api/stewardship must surface Avvikelse dispensations for team");
      assert.equal(foundDisp.isExpiringSoon, true, "Avvikelse expiring within 60 days must be flagged isExpiringSoon");
      assert.ok((stewRes.data.expiringOrExpiredDispensationsCount ?? 0) >= 1);

      const pdRes = await apiJson<ProductDomainPortfolioApiShape>(
        baseUrl,
        "GET",
        "/api/product-domains",
        humanToken
      );
      assert.equal(pdRes.status, 200);
      const allDomainObjects = pdRes.data.domains.flatMap(d => d.objects);
      assert.equal(
        allDomainObjects.some(o => o.type === "Process"),
        true,
        "Product domain portfolio must include Process objects scoped to domains"
      );
      assert.equal(
        pdRes.data.deviations.some(dev => dev.objectId === "app-0" && dev.description.includes("AVV-TEST-01")),
        true,
        "Product domain deviations must surface open/expiring Avvikelse dispensations affecting domain objects"
      );

      // 6. EA Studio expand-node on seeded Process
      const procSeed = nodesRes.data.find(n => n.type === "Process");
      assert.ok(procSeed);
      const expRes = await apiJson<{
        matchedApmNode?: { id: string; type: string };
        spawnedNodes: Array<{ type: string; data: { reference?: string } }>;
      }>(baseUrl, "POST", "/api/ea/expand-node", humanToken, {
        anchorNodeId: "canvas-p1",
        anchorX: 200,
        anchorY: 120,
        apmId: procSeed.id,
        nodeType: "processNode",
        existingApmIds: []
      });
      assert.equal(expRes.status, 200);
      assert.equal(expRes.data.matchedApmNode?.type, "Process");
      assert.ok(expRes.data.spawnedNodes.length >= 1);

      // 7. MCP support: list_quality_exceptions, get_matrix process_x_capability, get_data_quality_leverage
      const mcpMatrix = await mcpCall<MatrixApiShape>(baseUrl, scopedMcpToken, "tools/call", {
        name: "get_matrix",
        arguments: { preset: "process_x_capability" }
      });
      assert.equal(mcpMatrix.status, 200);
      assert.equal(mcpMatrix.result?.preset, "process_x_capability");

      const mcpExcList = await mcpCall<{ exceptions: QualityExceptionDto[] }>(baseUrl, scopedMcpToken, "tools/call", {
        name: "list_quality_exceptions",
        arguments: {}
      });
      assert.equal(mcpExcList.status, 200);
      assert.ok(
        mcpExcList.result?.exceptions?.some(e => e.objectId === "app-test-qe"),
        "MCP list_quality_exceptions must return persisted quality_exceptions"
      );

      const mcpDq = await mcpCall<DataQualityWithExceptionsDto>(baseUrl, scopedMcpToken, "tools/call", {
        name: "get_data_quality_leverage",
        arguments: {}
      });
      assert.equal(mcpDq.status, 200);
      assert.ok(
        mcpDq.result?.qualityExceptions?.some(e => e.objectId === "app-test-qe"),
        "MCP get_data_quality_leverage must read quality_exceptions from PostgreSQL"
      );
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await sqlDb.close();
    }
  });
});
