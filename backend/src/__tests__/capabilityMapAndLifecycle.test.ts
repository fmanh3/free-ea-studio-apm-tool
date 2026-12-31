import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import type { CapabilityMapReportDto } from "../../../shared";
import { createAppBundle } from "../app";
import {
  createPgliteDatabase,
  createRepositories,
  runPendingMigrations,
  seedDatabase
} from "../db";
import { computeCapabilityCoverage } from "../services/capabilityRealisation";
import { createSignedSessionToken } from "../services/securityEngine";

async function startTestApp(sqlDb: ReturnType<typeof createPgliteDatabase>) {
  const sessionSecret = "cap-map-test-secret-0123456789abcdef";
  const bundle = createAppBundle({
    sqlDb,
    requireDatabase: true,
    nodeEnv: "production",
    sharedPassword: "cap-map-test-password",
    rootAdminEmails: ["cap.architect@example.org"],
    sessionSecret
  });
  const server = await new Promise<import("http").Server>(resolve => {
    const s = bundle.app.listen(0, () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const oidcUser = {
    name: "Kapabilitetsarkitekt",
    email: "cap.architect@example.org",
    authMethod: "oidc" as const
  };
  const token = createSignedSessionToken(oidcUser, sessionSecret, 3_600_000);
  await createRepositories(sqlDb).session.createSession(
    token,
    oidcUser,
    new Date(Date.now() + 3_600_000).toISOString()
  );
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  return { server, baseUrl, authHeaders };
}

describe("Epic #300 Del 2 (#302): Change-Driven TIME/State Engine, L3->L1 Rollup & Capability API", () => {
  it("rolls up Applikation, Service, Komponent and Produkt along CHILD_OF in both PostgreSQL SQL and TypeScript while keeping Team separate", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    try {
      await runPendingMigrations(sqlDb);
      const repos = createRepositories(sqlDb);

      await repos.graph.upsertNodesBatch([
        { id: "cap-root", type: "Formaga", name: "Digital Kundaffär", description: "L1", level: 1, criticality: "Critical" },
        { id: "cap-mid", type: "Formaga", name: "Digital Onboarding", description: "L2", level: 2, parentId: "cap-root", criticality: "High" },
        { id: "cap-leaf", type: "Formaga", name: "E-signering & KYC", description: "L3", level: 3, parentId: "cap-mid", criticality: "High" },
        { id: "app-kyc", type: "Applikation", name: "KYC Engine", description: "App", portfolioAction: "Invest", architectureState: "AsIs" },
        { id: "srv-sign", type: "Service", name: "Signing API", description: "Service", portfolioAction: "Invest", architectureState: "AsIs" },
        { id: "comp-oidc", type: "Komponent", name: "OIDC Library", description: "Component", portfolioAction: "Tolerate", architectureState: "AsIs" },
        { id: "prod-eid", type: "Produkt", name: "TrustSign SaaS", description: "Product", portfolioAction: "Tolerate", architectureState: "AsIs" },
        { id: "team-kyc", type: "Team", name: "Team Onboarding", description: "Team", teamType: "Stream-aligned" }
      ]);

      await repos.graph.upsertEdgesBatch([
        { id: "e-mid-root", sourceId: "cap-mid", targetId: "cap-root", type: "CHILD_OF" },
        { id: "e-leaf-mid", sourceId: "cap-leaf", targetId: "cap-mid", type: "CHILD_OF" },
        { id: "e-app-leaf", sourceId: "app-kyc", targetId: "cap-leaf", type: "REALISES" },
        { id: "e-srv-mid", sourceId: "srv-sign", targetId: "cap-mid", type: "REALISES" },
        { id: "e-comp-leaf", sourceId: "comp-oidc", targetId: "cap-leaf", type: "REALISES" },
        { id: "e-prod-mid", sourceId: "prod-eid", targetId: "cap-mid", type: "REALISES" },
        { id: "e-team-cap", sourceId: "cap-root", targetId: "team-kyc", type: "OWNED_BY" }
      ]);

      const sqlRollup = await repos.graph.queryCapabilityRealisationRollup();
      const sqlRoot = sqlRollup.find(r => r.capabilityId === "cap-root");
      assert.ok(sqlRoot);
      assert.deepEqual(
        [...sqlRoot.rolledUpRealisingIds].sort((a, b) => a.localeCompare(b, "en")),
        ["app-kyc", "comp-oidc", "prod-eid", "srv-sign"]
      );

      const graph = await repos.graph.getGraph();
      const tsCov = computeCapabilityCoverage(graph.nodes, graph.edges);
      const tsRoot = tsCov.find(c => c.capabilityId === "cap-root");
      assert.ok(tsRoot);
      assert.deepEqual(
        tsRoot.allRealisers.map(r => r.nodeId).sort((a, b) => a.localeCompare(b, "en")),
        ["app-kyc", "comp-oidc", "prod-eid", "srv-sign"]
      );
    } finally {
      await sqlDb.close();
    }
  });

  it("serves capability map with P1-P3 calculation, 3-state coverage, filters, manual override + reset, and CRUD guards against PGlite", async () => {
    const sqlDb = createPgliteDatabase(new PGlite());
    let dbClosed = false;
    try {
      await runPendingMigrations(sqlDb);
      await seedDatabase(sqlDb);
      const { server, baseUrl, authHeaders } = await startTestApp(sqlDb);

      try {
        // 1. Auth guard (401 without session) & backwards-compatible /api/capabilities/coverage
        const unauthMapRes = await fetch(`${baseUrl}/api/capabilities/map`);
        assert.equal(unauthMapRes.status, 401);
        const unauthCreateRes = await fetch(`${baseUrl}/api/capabilities`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Unauthorized Cap", level: 1 })
        });
        assert.equal(unauthCreateRes.status, 401);

        const covRes = await fetch(`${baseUrl}/api/capabilities/coverage`, { headers: authHeaders });
        assert.equal(covRes.status, 200);

        // 2. Seeded capability portfolio map verification
        const mapRes = await fetch(`${baseUrl}/api/capabilities/map`, { headers: authHeaders });
        assert.equal(mapRes.status, 200);
        const mapBody = (await mapRes.json()) as CapabilityMapReportDto;
        assert.ok(mapBody.totalCapabilities >= 12);
        assert.ok(mapBody.uncoveredCount >= 1);
        assert.ok(mapBody.phaseOutRiskCount >= 1);
        assert.ok(mapBody.coveredCount >= 1);
        assert.ok(mapBody.overriddenObjectsCount >= 1);
        assert.ok(mapBody.consolidationCandidatesCount >= 1);

        const byId = new Map(mapBody.flatCapabilities.map(c => [c.id, c]));

        const cap14 = byId.get("cap-14");
        assert.ok(cap14, "Uncovered capability cap-14 must exist");
        assert.equal(cap14.coverageStatus, "uncovered");
        assert.equal(cap14.totalRealiserCount, 0);

        const cap12 = byId.get("cap-12");
        assert.ok(cap12, "Phase-out risk capability cap-12 must exist");
        assert.equal(cap12.coverageStatus, "phase_out_risk");
        assert.equal(cap12.timeDistribution.investCount, 0);
        assert.equal(cap12.timeDistribution.tolerateCount, 0);
        assert.equal(cap12.timeDistribution.migratePct + cap12.timeDistribution.eliminatePct, 100);

        const cap21 = byId.get("cap-21");
        assert.ok(cap21);
        assert.equal(cap21.coverageStatus, "covered");
        assert.ok(cap21.realisingAppCount >= 2);
        assert.equal(cap21.consolidationCandidate, true);

        const cap0 = byId.get("cap-0");
        assert.ok(cap0);
        assert.equal(cap0.realisers.some(r => r.objectId === "prod-0" && r.objectType === "Produkt"), true);

        const cap1 = byId.get("cap-1");
        assert.ok(cap1);
        assert.equal(cap1.teams.some(t => t.teamId === "team-1" && t.relationType === "OWNED_BY"), true);
        assert.equal(cap1.realisers.some(r => r.objectType === ("Team" as string)), false);

        const cap2 = byId.get("cap-2");
        assert.ok(cap2);
        const app5Detail = cap2.realisers.find(r => r.objectId === "app-5");
        assert.ok(app5Detail);
        assert.equal(app5Detail.calculatedAction, "Invest");
        assert.equal(app5Detail.effectiveAction, "Tolerate");
        assert.equal(app5Detail.isActionOverridden, true);
        assert.equal(app5Detail.isOverridden, true);
        assert.ok((app5Detail.overrideReason || "").length > 0);
        assert.equal(cap2.timeDistribution.overriddenCount, 1);

        // 3. Query filters on GET /api/capabilities/map
        const uncoveredFilterRes = await fetch(`${baseUrl}/api/capabilities/map?coverageStatus=uncovered`, {
          headers: authHeaders
        });
        assert.equal(uncoveredFilterRes.status, 200);
        const uncoveredFilterBody = (await uncoveredFilterRes.json()) as CapabilityMapReportDto;
        assert.ok(uncoveredFilterBody.flatCapabilities.some(c => c.id === "cap-14"));
        assert.equal(
          uncoveredFilterBody.flatCapabilities.every(c => c.coverageStatus === "uncovered"),
          true
        );

        const overriddenFilterRes = await fetch(`${baseUrl}/api/capabilities/map?onlyOverridden=true`, {
          headers: authHeaders
        });
        assert.equal(overriddenFilterRes.status, 200);
        const overriddenFilterBody = (await overriddenFilterRes.json()) as CapabilityMapReportDto;
        assert.ok(overriddenFilterBody.flatCapabilities.some(c => c.id === "cap-2"));
        assert.equal(
          overriddenFilterBody.flatCapabilities.every(c => c.timeDistribution.overriddenCount > 0),
          true
        );

        // 4. P1: InitiativeImpactRow Avvecklas changes calculatedAction to Eliminate / Transition
        const initRes = await fetch(`${baseUrl}/api/initiatives`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            id: "init-cap-test-p1",
            name: "Slag: Konsolidera Mobile Client App",
            level: "Slag",
            description: "P1-test",
            status: "Beslutad"
          })
        });
        assert.equal(initRes.status, 200);
        const impRes = await fetch(`${baseUrl}/api/initiatives/init-cap-test-p1/impacts`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            objectId: "app-1",
            objectName: "Mobile Client App",
            objectType: "Applikation",
            changeType: "Avvecklas",
            changeCategories: ["Licensavveckling"]
          })
        });
        assert.equal(impRes.status, 200);

        const afterP1Map = (await (
          await fetch(`${baseUrl}/api/capabilities/map`, { headers: authHeaders })
        ).json()) as CapabilityMapReportDto;
        const app1AfterP1 = afterP1Map.flatCapabilities
          .find(c => c.id === "cap-0")
          ?.realisers.find(r => r.objectId === "app-1");
        assert.ok(app1AfterP1);
        assert.equal(app1AfterP1.calculatedAction, "Eliminate");
        assert.equal(app1AfterP1.calculatedState, "Transition");
        assert.equal(
          app1AfterP1.calculationReasons.some(r => r.includes("P1")),
          true
        );

        // 5. P2: Open replacement candidate drives Migrate/Eliminate + Transition (on srv-0 without P1 impact)
        const repRes = await fetch(`${baseUrl}/api/portfolio/replacements`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            id: "rep-srv0-test",
            targetId: "srv-0",
            name: "Customer Profile REST API v2",
            replacementSystemName: "Customer GraphQL Gateway v3",
            status: "Analyseras"
          })
        });
        assert.equal(repRes.status, 200);

        const afterP2Map = (await (
          await fetch(`${baseUrl}/api/capabilities/map`, { headers: authHeaders })
        ).json()) as CapabilityMapReportDto;
        const srv0AfterP2 = afterP2Map.flatCapabilities
          .find(c => c.id === "cap-0")
          ?.realisers.find(r => r.objectId === "srv-0");
        assert.ok(srv0AfterP2);
        assert.equal(srv0AfterP2.calculatedAction, "Eliminate");
        assert.equal(srv0AfterP2.calculatedState, "Transition");
        assert.equal(
          srv0AfterP2.calculationReasons.some(r => r.includes("P2")),
          true
        );

        // 6. Manual override & 1-click reset via PATCH /api/capabilities/objects/:objectId/lifecycle
        const overrideRes = await fetch(`${baseUrl}/api/capabilities/objects/srv-0/lifecycle`, {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({
            portfolioAction: "Tolerate",
            architectureState: "AsIs",
            overrideReason: "Fryst kontrakt för extern partner till Q4 (ARB-77)"
          })
        });
        assert.equal(overrideRes.status, 200);
        const overrideBody = (await overrideRes.json()) as {
          lifecycle: {
            calculatedAction: string;
            effectiveAction: string;
            effectiveState: string;
            isActionOverridden: boolean;
            isStateOverridden: boolean;
            isOverridden: boolean;
            overrideReason: string | null;
          };
        };
        assert.equal(overrideBody.lifecycle.isActionOverridden, true);
        assert.equal(overrideBody.lifecycle.isStateOverridden, true);
        assert.equal(overrideBody.lifecycle.isOverridden, true);
        assert.equal(overrideBody.lifecycle.effectiveAction, "Tolerate");
        assert.equal(overrideBody.lifecycle.effectiveState, "AsIs");
        assert.equal(overrideBody.lifecycle.overrideReason, "Fryst kontrakt för extern partner till Q4 (ARB-77)");

        const resetRes = await fetch(`${baseUrl}/api/capabilities/objects/srv-0/lifecycle`, {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ resetToCalculated: true })
        });
        assert.equal(resetRes.status, 200);
        const resetBody = (await resetRes.json()) as {
          lifecycle: {
            calculatedAction: string;
            effectiveAction: string;
            isOverridden: boolean;
          };
        };
        assert.equal(resetBody.lifecycle.isOverridden, false);
        assert.equal(resetBody.lifecycle.effectiveAction, resetBody.lifecycle.calculatedAction);

        // 7. CRUD L1 -> L2 -> L3, depth/cycle rejection (400), linking & unlinking, delete guard
        const createL1Res = await fetch(`${baseUrl}/api/capabilities`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            name: "Ny L1 Förmåga",
            description: "Rotförmåga i test",
            level: 1,
            domainId: "dom-0",
            criticality: "High",
            strategicType: "Differentiating",
            maturityNow: 2,
            maturityTarget: 5
          })
        });
        assert.equal(createL1Res.status, 201);
        const createdL1 = (await createL1Res.json()) as { capability: { id: string; level: number } };

        const createL2Res = await fetch(`${baseUrl}/api/capabilities`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            name: "Ny L2 Förmåga",
            description: "Underförmåga L2",
            parentId: createdL1.capability.id
          })
        });
        assert.equal(createL2Res.status, 201);
        const createdL2 = (await createL2Res.json()) as { capability: { id: string; level: number } };
        assert.equal(createdL2.capability.level, 2);

        const createL3Res = await fetch(`${baseUrl}/api/capabilities`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            name: "Ny L3 Förmåga",
            description: "Lövförmåga L3",
            parentId: createdL2.capability.id
          })
        });
        assert.equal(createL3Res.status, 201);
        const createdL3 = (await createL3Res.json()) as { capability: { id: string; level: number } };
        assert.equal(createdL3.capability.level, 3);

        const createL4Res = await fetch(`${baseUrl}/api/capabilities`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            name: "Ny L4 Förmåga",
            description: "Fördjupad lövförmåga L4",
            parentId: createdL3.capability.id
          })
        });
        assert.equal(createL4Res.status, 201);
        const createdL4 = (await createL4Res.json()) as { capability: { id: string; level: number } };
        assert.equal(createdL4.capability.level, 4);

        const selfCycleRes = await fetch(`${baseUrl}/api/capabilities/${createdL1.capability.id}`, {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({ parentId: createdL1.capability.id })
        });
        assert.equal(selfCycleRes.status, 400);

        const ancestorCycleRes = await fetch(`${baseUrl}/api/capabilities/${createdL1.capability.id}`, {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({ parentId: createdL3.capability.id })
        });
        assert.equal(ancestorCycleRes.status, 400);

        // Link Komponent (REALISES) + Team (SUPPORTED_BY); reject Team + REALISES
        const linkCompRes = await fetch(`${baseUrl}/api/capabilities/${createdL3.capability.id}/links`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ objectId: "comp-4", relationType: "REALISES" })
        });
        assert.equal(linkCompRes.status, 201);
        const linkedComp = (await linkCompRes.json()) as { edge: { id: string } };

        const badTeamRealisesRes = await fetch(`${baseUrl}/api/capabilities/${createdL3.capability.id}/links`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ objectId: "team-0", relationType: "REALISES" })
        });
        assert.equal(badTeamRealisesRes.status, 400);

        const linkTeamRes = await fetch(`${baseUrl}/api/capabilities/${createdL3.capability.id}/links`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ objectId: "team-0", relationType: "SUPPORTED_BY" })
        });
        assert.equal(linkTeamRes.status, 201);

        const unlinkRes = await fetch(
          `${baseUrl}/api/capabilities/${createdL3.capability.id}/links/${linkedComp.edge.id}`,
          { method: "DELETE", headers: authHeaders }
        );
        assert.equal(unlinkRes.status, 200);

        // Delete guard when children exist -> 400; leaf deletes cleanly -> 200
        const deleteParentFirstRes = await fetch(`${baseUrl}/api/capabilities/${createdL1.capability.id}`, {
          method: "DELETE",
          headers: authHeaders
        });
        assert.equal(deleteParentFirstRes.status, 400);

        assert.equal(
          (await fetch(`${baseUrl}/api/capabilities/${createdL4.capability.id}`, { method: "DELETE", headers: authHeaders }))
            .status,
          200
        );
        assert.equal(
          (await fetch(`${baseUrl}/api/capabilities/${createdL3.capability.id}`, { method: "DELETE", headers: authHeaders }))
            .status,
          200
        );
        assert.equal(
          (await fetch(`${baseUrl}/api/capabilities/${createdL2.capability.id}`, { method: "DELETE", headers: authHeaders }))
            .status,
          200
        );
        assert.equal(
          (await fetch(`${baseUrl}/api/capabilities/${createdL1.capability.id}`, { method: "DELETE", headers: authHeaders }))
            .status,
          200
        );

        // 8. Closed DB returns 503 explicitly (ADR 0004)
        dbClosed = true;
        await sqlDb.close();
        const closedMapRes = await fetch(`${baseUrl}/api/capabilities/map`, { headers: authHeaders });
        assert.equal(closedMapRes.status, 503);
        const closedPostRes = await fetch(`${baseUrl}/api/capabilities`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ name: "DB Down" })
        });
        assert.equal(closedPostRes.status, 503);
      } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    } finally {
      if (!dbClosed) {
        await sqlDb.close();
      }
    }
  });
});
