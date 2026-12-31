import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import type {
  CapabilityMapReportDto,
  InformationHierarchyReportDto
} from "../../../shared";
import { createAppBundle } from "../app";
import {
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase
} from "../db";
import { createSignedSessionToken } from "../services/securityEngine";
import {
  deriveTechnicalObjectSecurity,
  type EAEdge,
  type EANode
} from "../types/coreTypes";

interface LifecycleEvaluationShape {
  objectId?: string;
  objectType?: string;
  appId: string;
  appName: string;
  riskLevel: string;
  details: Array<{
    componentId: string;
    componentName: string;
    riskLevel: string;
  }>;
}

interface LifecycleHorizonResponseShape {
  appEvaluations: LifecycleEvaluationShape[];
  unknownVersionGaps: Array<{
    objectId?: string;
    objectType?: string;
    appId: string;
    componentId: string;
  }>;
}

interface DataQualityWithInfoHierarchyShape {
  informationHierarchy?: {
    totalNodes: number;
    unassessedTriStateCount: number;
  };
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

describe("Del M2.1 (#346): VF/ITP 1..N Förmågekarta, Information-hierarki & Okänd-versionsrisk", () => {
  it("supports 5-level VF & ITP hierarchies, unmapped workshop findings, Info/Cap cycle guards, tri-state nulls and Okänd risk for Applikation & Service", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb);

    const sessionSecret = "m21-session-secret-0123456789abcdef0123456789";
    const bundle = createAppBundle({
      sqlDb,
      requireDatabase: true,
      nodeEnv: "production",
      sharedPassword: "m21-shared-password",
      rootAdminEmails: ["elsa.arkitekt@example.org"],
      sessionSecret
    });

    const server = await new Promise<import("http").Server>(resolve => {
      const s = bundle.app.listen(0, () => resolve(s));
    });

    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const humanUser = { name: "Elsa Arkitekt", email: "elsa.arkitekt@example.org", authMethod: "oidc" as const };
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

      // 1. Seeddata verification (Platform/ITP, L4, Information hierarchy with nulls, Service Okänd case)
      const seededMap = await apiJson<CapabilityMapReportDto>(
        baseUrl,
        "GET",
        "/api/capabilities/map",
        humanToken
      );
      assert.equal(seededMap.status, 200);
      assert.ok(seededMap.data.businessCapabilitiesCount >= 12);
      assert.ok(seededMap.data.platformCapabilitiesCount >= 3);
      assert.ok(seededMap.data.flatCapabilities.some(c => c.level === 4));
      assert.ok(seededMap.data.flatCapabilities.some(c => c.perspective === "Platform" && c.isDraft));

      const seededHorizon = await apiJson<LifecycleHorizonResponseShape>(
        baseUrl,
        "GET",
        "/api/lifecycle/horizon",
        humanToken
      );
      assert.equal(seededHorizon.status, 200);
      const seededSrv3Gap = seededHorizon.data.unknownVersionGaps.find(
        g => (g.objectId ?? g.appId) === "srv-3"
      );
      assert.ok(seededSrv3Gap, "Seeded Service srv-3 with trackLifecycle component and no version must appear in unknownVersionGaps");

      // 2. Create 5-level Business (VF) and 5-level Platform (ITP) trees without supplying child level
      const vfIds: string[] = [];
      for (let i = 1; i <= 5; i += 1) {
        const res = await apiJson<{ capability: { id: string; level: number; perspective?: string; code?: string } }>(
          baseUrl,
          "POST",
          "/api/capabilities",
          humanToken,
          {
            id: `cap-m21-vf-${i}`,
            name: `VF Nivå ${i}`,
            description: `Verksamhetsförmåga nivå ${i}`,
            code: `VF-M21-${i}`,
            perspective: "Business",
            capabilityCategory: "Core",
            strategicType: "Differentiating",
            criticality: "High",
            parentId: i === 1 ? null : vfIds[i - 2]
          }
        );
        assert.equal(res.status, 201);
        assert.equal(res.data.capability.level, i, `VF level ${i} must be computed dynamically`);
        vfIds.push(res.data.capability.id);
      }

      const itpIds: string[] = [];
      for (let i = 1; i <= 5; i += 1) {
        const res = await apiJson<{ capability: { id: string; level: number; perspective?: string; isDraft?: boolean; maturityNote?: string } }>(
          baseUrl,
          "POST",
          "/api/capabilities",
          humanToken,
          {
            id: `cap-m21-itp-${i}`,
            name: `ITP Nivå ${i}`,
            description: `Plattformsförmåga nivå ${i}`,
            code: `ITP-M21-${i}`,
            perspective: "Platform",
            capabilityCategory: "Supporting",
            isDraft: i === 5,
            maturityNote: i === 5 ? "Kräver automatiserad spårning L5" : undefined,
            parentId: i === 1 ? null : itpIds[i - 2]
          }
        );
        assert.equal(res.status, 201);
        assert.equal(res.data.capability.level, i, `ITP level ${i} must be computed dynamically`);
        itpIds.push(res.data.capability.id);
      }

      // Duplicate capability code rejected cleanly with 409
      const dupCodeRes = await apiJson<{ error: string }>(
        baseUrl,
        "POST",
        "/api/capabilities",
        humanToken,
        {
          name: "Dubblettkod",
          code: "ITP-M21-1",
          perspective: "Platform"
        }
      );
      assert.equal(dupCodeRes.status, 409);

      // Link realisers on L5 and verify SQL + REST 5-level rollup separated by perspective
      const linkVfL5 = await apiJson<{ edge: { id: string } }>(
        baseUrl,
        "POST",
        `/api/capabilities/${vfIds[4]}/links`,
        humanToken,
        { objectId: "app-0", relationType: "REALISES" }
      );
      assert.equal(linkVfL5.status, 201);

      const linkItpL5 = await apiJson<{ edge: { id: string } }>(
        baseUrl,
        "POST",
        `/api/capabilities/${itpIds[4]}/links`,
        humanToken,
        { objectId: "comp-4", relationType: "REALISES" }
      );
      assert.equal(linkItpL5.status, 201);

      const repos = createRepositories(sqlDb);
      const sqlItpRollup = await repos.graph.queryCapabilityRealisationRollup({ perspective: "Platform" });
      assert.equal(sqlItpRollup.some(r => r.capabilityId === vfIds[0]), false, "Platform filter must exclude Business VF");
      const itpRootSql = sqlItpRollup.find(r => r.capabilityId === itpIds[0]);
      assert.ok(itpRootSql);
      assert.equal(itpRootSql.level, 1);
      assert.deepEqual(itpRootSql.rolledUpRealisingIds, ["comp-4"]);

      const restItpMap = await apiJson<CapabilityMapReportDto>(
        baseUrl,
        "GET",
        "/api/capabilities/map?perspective=Platform",
        humanToken
      );
      assert.equal(restItpMap.status, 200);
      assert.equal(restItpMap.data.flatCapabilities.every(c => c.perspective === "Platform"), true);
      const itpRootRest = restItpMap.data.flatCapabilities.find(c => c.id === itpIds[0]);
      assert.ok(itpRootRest);
      assert.equal(itpRootRest.coverageStatus, "covered");
      assert.equal(itpRootRest.realisers.some(r => r.objectId === "comp-4" && r.isInherited), true);

      const restLevel5Map = await apiJson<CapabilityMapReportDto>(
        baseUrl,
        "GET",
        "/api/capabilities/map?level=5",
        humanToken
      );
      assert.equal(restLevel5Map.status, 200);
      assert.ok(restLevel5Map.data.flatCapabilities.some(c => c.id === vfIds[4]));
      assert.ok(restLevel5Map.data.flatCapabilities.some(c => c.id === itpIds[4] && c.isDraft === true));

      // 3. Unmapped workshop findings (capability_realisations with realiser_id IS NULL)
      const unmappedCap = await apiJson<{ capability: { id: string } }>(
        baseUrl,
        "POST",
        "/api/capabilities",
        humanToken,
        {
          id: "cap-m21-workshop-only",
          name: "Workshopfynd utan katalogsystem",
          code: "VF-M21-WS",
          perspective: "Business",
          parentId: vfIds[0]
        }
      );
      assert.equal(unmappedCap.status, 201);

      const findingRes = await apiJson<{ finding: { id: string; unmappedSourceName: string } }>(
        baseUrl,
        "POST",
        `/api/capabilities/${unmappedCap.data.capability.id}/unmapped-findings`,
        humanToken,
        {
          unmappedSourceName: "Manuellt Excel-ark Ekonomi 2026",
          note: "Upptäckt i workshop, ej registrerad som Applikation ännu"
        }
      );
      assert.equal(findingRes.status, 201);

      const mapWithFinding = await apiJson<CapabilityMapReportDto>(
        baseUrl,
        "GET",
        "/api/capabilities/map?perspective=Business",
        humanToken
      );
      const wsCapDto = mapWithFinding.data.flatCapabilities.find(c => c.id === "cap-m21-workshop-only");
      assert.ok(wsCapDto);
      assert.equal(wsCapDto.unmappedFindings.length, 1);
      assert.equal(wsCapDto.unmappedFindings[0].unmappedSourceName, "Manuellt Excel-ark Ekonomi 2026");
      assert.equal(wsCapDto.coverageStatus, "uncovered", "Unmapped finding must NOT fake formal coverage");

      const vfRootAfterWs = mapWithFinding.data.flatCapabilities.find(c => c.id === vfIds[0]);
      assert.ok(vfRootAfterWs);
      assert.equal(
        vfRootAfterWs.unmappedFindings.some(f => f.unmappedSourceName === "Manuellt Excel-ark Ekonomi 2026" && f.isInherited),
        true
      );

      const dbUnmappedRows = await sqlDb.query<{ realiser_id: string | null; unmapped_source_name: string }>(
        "SELECT realiser_id, unmapped_source_name FROM capability_realisations WHERE id = $1",
        [findingRes.data.finding.id]
      );
      assert.equal(dbUnmappedRows.rows.length, 1);
      assert.equal(dbUnmappedRows.rows[0].realiser_id, null);

      // Delete unmapped finding
      const delFinding = await apiJson<{ success: boolean }>(
        baseUrl,
        "DELETE",
        `/api/capabilities/${unmappedCap.data.capability.id}/unmapped-findings/${findingRes.data.finding.id}`,
        humanToken
      );
      assert.equal(delFinding.status, 200);

      // 4. Deterministic cycle guards on capabilities & information_assets (node + CHILD_OF edge)
      await assert.rejects(() =>
        repos.graph.upsertNode({
          id: vfIds[0],
          type: "Formaga",
          name: "VF Nivå 1",
          description: "Cykel",
          parentId: vfIds[4]
        })
      );
      const capCycleEdgeRes = await apiJson<{ error: string }>(
        baseUrl,
        "POST",
        "/api/graph/edges",
        humanToken,
        {
          id: "edge-cap-cycle-bad",
          sourceId: vfIds[0],
          targetId: vfIds[3],
          type: "CHILD_OF"
        }
      );
      assert.equal(capCycleEdgeRes.status, 409);

      // 5. Information hierarchy + cycle protection + tri-state null preservation + tree security inheritance
      const infoRootRes = await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "info-m21-domain",
        type: "Information",
        name: "Personal & Hälsodomän",
        description: "Överordnad domän",
        security: "Confidential",
        confidentiality: "K3",
        gdpr: true
      });
      assert.equal(infoRootRes.status, 200);

      const infoMidRes = await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "info-m21-mid",
        type: "Information",
        name: "Anställningsunderlag",
        description: "Delvis ej bedömd",
        parentInformationId: "info-m21-domain",
        gdpr: null,
        article9Sensitive: null,
        nis2Scope: false
      });
      assert.equal(infoMidRes.status, 200);
      if (infoMidRes.data.type === "Information") {
        assert.equal(infoMidRes.data.gdpr, null, "null tri-state must never coerce to false");
        assert.equal(infoMidRes.data.article9Sensitive, null);
        assert.equal(infoMidRes.data.nis2Scope, false);
      }

      const infoLeafRes = await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "info-m21-leaf",
        type: "Information",
        name: "Rehabiliteringsanteckningar",
        description: "Känslig artikel 9-undermängd",
        parentInformationId: "info-m21-mid",
        security: "Restricted",
        confidentiality: "K4",
        article9Sensitive: true
      });
      assert.equal(infoLeafRes.status, 200);

      const infoCycleRes = await apiJson<{ error: string }>(
        baseUrl,
        "POST",
        "/api/graph/nodes",
        humanToken,
        {
          id: "info-m21-domain",
          type: "Information",
          name: "Personal & Hälsodomän",
          description: "Cykel",
          parentInformationId: "info-m21-leaf"
        }
      );
      assert.equal(infoCycleRes.status, 409);

      const hierarchyRes = await apiJson<InformationHierarchyReportDto>(
        baseUrl,
        "GET",
        "/api/information/hierarchy",
        humanToken
      );
      assert.equal(hierarchyRes.status, 200);
      const midHierNode = hierarchyRes.data.flatNodes.find(n => n.id === "info-m21-mid");
      assert.ok(midHierNode);
      assert.equal(midHierNode.level, 2);
      assert.equal(midHierNode.triStateFlags.gdpr, null);
      assert.ok(midHierNode.unassessedTriStateFlags.includes("gdpr"));
      assert.equal(midHierNode.effectiveSecurity, "Restricted", "Child Restricted/art9 must propagate to parent/mid high-water-mark");

      // Test deriveTechnicalObjectSecurity inheritance from parent & high-water-mark from descendants
      const infoApp = await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "app-m21-info",
        type: "Applikation",
        name: "HR Mid Reader",
        description: "Läser endast mellannod utan egen klassning"
      });
      assert.equal(infoApp.status, 200);
      await apiJson<EAEdge>(baseUrl, "POST", "/api/graph/edges", humanToken, {
        id: "e-app-m21-info-mid",
        sourceId: "app-m21-info",
        targetId: "info-m21-mid",
        type: "READS"
      });
      const [allNodesRes, allEdgesRes] = await Promise.all([
        apiJson<EANode[]>(baseUrl, "GET", "/api/graph/nodes", humanToken),
        apiJson<EAEdge[]>(baseUrl, "GET", "/api/graph/edges", humanToken)
      ]);
      const derivedAppSec = deriveTechnicalObjectSecurity("app-m21-info", allNodesRes.data, allEdgesRes.data);
      assert.equal(derivedAppSec.derivedSecurity, "Restricted");
      assert.equal(derivedAppSec.derivedConfidentiality, "K4");
      assert.equal(derivedAppSec.handlesGdpr, true);
      assert.equal(derivedAppSec.hasArticle9, true);

      // 6. Technical lifecycle risk "Okänd" on both Applikation and Service + P2 evaluation
      await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "comp-m21-tracked",
        type: "Komponent",
        name: "Java LTS Runtime",
        description: "Spårad komponent",
        componentType: "Runtime",
        trackLifecycle: true
      });
      await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "app-m21-unknown",
        type: "Applikation",
        name: "App Utan Version",
        description: "Använder spårad komponent utan version",
        criticality: "High",
        portfolioAction: "Invest",
        architectureState: "AsIs"
      });
      await apiJson<EANode>(baseUrl, "POST", "/api/graph/nodes", humanToken, {
        id: "svc-m21-unknown",
        type: "Service",
        name: "Service Utan Version",
        description: "Tjänst direkt kopplad till komponent utan version",
        serviceType: "REST_API",
        criticality: "High",
        portfolioAction: "Invest",
        architectureState: "AsIs"
      });

      const appBindUnknown = await apiJson<{ id: string }>(
        baseUrl,
        "POST",
        "/api/lifecycle/bindings",
        humanToken,
        { objectId: "app-m21-unknown", objectType: "Applikation", componentId: "comp-m21-tracked" }
      );
      assert.equal(appBindUnknown.status, 200);

      const svcBindUnknown = await apiJson<{ id: string }>(
        baseUrl,
        "POST",
        "/api/lifecycle/bindings",
        humanToken,
        { objectId: "svc-m21-unknown", objectType: "Service", componentId: "comp-m21-tracked" }
      );
      assert.equal(svcBindUnknown.status, 200);

      await apiJson<{ edge: { id: string } }>(
        baseUrl,
        "POST",
        `/api/capabilities/${vfIds[0]}/links`,
        humanToken,
        { objectId: "app-m21-unknown", relationType: "REALISES" }
      );
      await apiJson<{ edge: { id: string } }>(
        baseUrl,
        "POST",
        `/api/capabilities/${itpIds[0]}/links`,
        humanToken,
        { objectId: "svc-m21-unknown", relationType: "REALISES" }
      );

      const horizonBefore = await apiJson<LifecycleHorizonResponseShape>(
        baseUrl,
        "GET",
        "/api/lifecycle/horizon",
        humanToken
      );
      const appEval = horizonBefore.data.appEvaluations.find(e => (e.objectId ?? e.appId) === "app-m21-unknown");
      const svcEval = horizonBefore.data.appEvaluations.find(e => (e.objectId ?? e.appId) === "svc-m21-unknown");
      assert.equal(appEval?.riskLevel, "Okänd");
      assert.equal(svcEval?.riskLevel, "Okänd");
      assert.ok(horizonBefore.data.unknownVersionGaps.some(g => (g.objectId ?? g.appId) === "app-m21-unknown"));
      assert.ok(horizonBefore.data.unknownVersionGaps.some(g => (g.objectId ?? g.appId) === "svc-m21-unknown"));

      const mapP2Unknown = await apiJson<CapabilityMapReportDto>(
        baseUrl,
        "GET",
        "/api/capabilities/map",
        humanToken
      );
      const vfCapApp = mapP2Unknown.data.flatCapabilities
        .find(c => c.id === vfIds[0])
        ?.realisers.find(r => r.objectId === "app-m21-unknown");
      const itpCapSvc = mapP2Unknown.data.flatCapabilities
        .find(c => c.id === itpIds[0])
        ?.realisers.find(r => r.objectId === "svc-m21-unknown");
      assert.equal(vfCapApp?.technicalLifecycleRisk, "Okänd");
      assert.equal(vfCapApp?.calculatedAction, "Migrate");
      assert.equal(vfCapApp?.calculatedState, "Transition");
      assert.ok(vfCapApp?.calculationReasons.some(r => r.includes("P2") && r.includes("Okänd")));

      assert.equal(itpCapSvc?.technicalLifecycleRisk, "Okänd");
      assert.equal(itpCapSvc?.calculatedAction, "Migrate");
      assert.equal(itpCapSvc?.calculatedState, "Transition");

      // Register active version for comp-m21-tracked & bind to svc-m21-unknown -> risk becomes Aktivt stöd
      const activeVerRes = await apiJson<{ id: string }>(
        baseUrl,
        "POST",
        "/api/lifecycle/versions",
        humanToken,
        {
          id: "cver-m21-java-21",
          componentId: "comp-m21-tracked",
          componentName: "Java LTS Runtime",
          eolProductSlug: "java",
          versionCycle: "21",
          fullVersion: "21.0.5",
          eolDate: "2031-09-30",
          source: "manual"
        }
      );
      assert.equal(activeVerRes.status, 200);

      const bindKnownSvc = await apiJson<{ id: string }>(
        baseUrl,
        "POST",
        "/api/lifecycle/bindings",
        humanToken,
        {
          objectId: "svc-m21-unknown",
          objectType: "Service",
          componentId: "comp-m21-tracked",
          versionId: activeVerRes.data.id
        }
      );
      assert.equal(bindKnownSvc.status, 200);

      const horizonAfter = await apiJson<LifecycleHorizonResponseShape>(
        baseUrl,
        "GET",
        "/api/lifecycle/horizon",
        humanToken
      );
      const svcEvalAfter = horizonAfter.data.appEvaluations.find(e => (e.objectId ?? e.appId) === "svc-m21-unknown");
      assert.equal(svcEvalAfter?.riskLevel, "Aktivt stöd");

      // 7. MCP & Data Quality summary verification
      const mcpCapRes = await mcpCall<CapabilityMapReportDto>(baseUrl, scopedMcpToken, "tools/call", {
        name: "get_capability_map",
        arguments: { perspective: "Platform" }
      });
      assert.equal(mcpCapRes.status, 200);
      assert.ok((mcpCapRes.result?.flatCapabilities?.length ?? 0) >= 5);
      assert.equal(mcpCapRes.result?.flatCapabilities?.every(c => c.perspective === "Platform"), true);

      const mcpHorizonRes = await mcpCall<LifecycleHorizonResponseShape>(baseUrl, scopedMcpToken, "tools/call", {
        name: "get_lifecycle_horizon",
        arguments: {}
      });
      assert.equal(mcpHorizonRes.status, 200);
      assert.ok(mcpHorizonRes.result?.unknownVersionGaps?.some(g => (g.objectId ?? g.appId) === "app-m21-unknown"));

      const dqRes = await apiJson<DataQualityWithInfoHierarchyShape>(
        baseUrl,
        "GET",
        "/api/data-quality",
        humanToken
      );
      assert.equal(dqRes.status, 200);
      assert.ok((dqRes.data.informationHierarchy?.unassessedTriStateCount ?? 0) >= 1);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await sqlDb.close();
    }
  });
});
