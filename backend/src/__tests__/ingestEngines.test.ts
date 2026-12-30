import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP
} from "../services/entraIngestEngine";
import {
  parseManifestArtifacts,
  scanAndIngestVersions,
  SAMPLE_MANIFEST_PRESETS
} from "../services/versionDiscoveryEngine";
import { GraphStoreAdapter } from "../types/coreTypes";

describe("Entra ID/SSO Ingest (#119) and Manifest/Cloud Version Scanner (#120)", () => {
  it("derives SAAS-IAM-001 independent evidence and matches Entra dump in dryRun and live modes", async () => {
    const graph = generateDecoupledLandscape();
    const store: GraphStoreAdapter = {
      getGraph: async () => graph,
      upsertNode: async n => {
        const idx = graph.nodes.findIndex(x => x.id === n.id);
        if (idx >= 0) graph.nodes[idx] = n;
        else graph.nodes.push(n);
        return n;
      },
      deleteNode: async () => {},
      upsertEdge: async e => {
        graph.edges.push(e);
        return e;
      },
      deleteEdge: async () => {}
    };

    const overview = buildEntraSsoOverview(graph.nodes);
    assert.ok(overview.verifiedCount >= 5);
    assert.ok(overview.expiringCredentialsCount >= 1);
    const app0Row = overview.rows.find(r => r.objectId === "app-0")!;
    assert.equal(app0Row.saasIam001Evidence.varde, "Uppfyllt");
    assert.equal(app0Row.saasIam001Evidence.kallklass, "Oberoende");

    const dry = await ingestEntraApplications(store, SAMPLE_ENTRA_APP_DUMP, { dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.matchedCount, 2);
    assert.equal(dry.unmatchedProposalsCount, 1);

    const live = await ingestEntraApplications(store, SAMPLE_ENTRA_APP_DUMP, { dryRun: false });
    assert.equal(live.dryRun, false);
    const app5 = graph.nodes.find(n => n.id === "app-5")!;
    if (app5.type !== "Applikation") assert.fail("Expected Applikation node");
    assert.equal(app5.ssoStatus, "VerifiedEntraSso");

    // #314: Unmatched Entra proposal must NOT invent silent defaults; sets Discovery provenance & uses example.org
    assert.equal(live.proposalBatch.proposals.length, 1);
    const proposedApp = live.proposalBatch.proposals[0].nodePayload!;
    if (proposedApp.type !== "Applikation") assert.fail("Expected Applikation node");
    assert.equal(proposedApp.architectureState, undefined);
    assert.equal(proposedApp.portfolioAction, undefined);
    assert.equal(proposedApp.criticality, undefined);
    assert.equal(proposedApp.sourceOfTruth, "Discovery");
    assert.equal(proposedApp.evidenceLevel, "Observed");
    assert.equal(
      SAMPLE_ENTRA_APP_DUMP.every(e => !String(e.publisherDomain || "").includes("corp.se")),
      true
    );
    assert.equal(
      Object.values(SAMPLE_MANIFEST_PRESETS).every(p =>
        p.artifacts.every(a => !String(a.sourceRef || "").includes("corp-org"))
      ),
      true
    );
  });

  it("parses package.json, .csproj, pom.xml, Dockerfile and cloud runtime and breaks seal on EOL", async () => {
    const graph = generateDecoupledLandscape();
    const store: GraphStoreAdapter = {
      getGraph: async () => graph,
      upsertNode: async n => {
        const idx = graph.nodes.findIndex(x => x.id === n.id);
        if (idx >= 0) graph.nodes[idx] = n;
        return n;
      },
      deleteNode: async () => {},
      upsertEdge: async e => e,
      deleteEdge: async () => {}
    };

    const dotnetParsed = parseManifestArtifacts(
      SAMPLE_MANIFEST_PRESETS.dotnet_csproj.artifacts,
      SAMPLE_MANIFEST_PRESETS.dotnet_csproj.cloudRuntime
    );
    assert.ok(dotnetParsed.some(p => p.productSlug === "dotnet" && p.versionCycle === "8.0"));
    assert.ok(dotnetParsed.some(p => p.productSlug === "postgresql" && p.versionCycle === "16"));

    const javaParsed = parseManifestArtifacts(SAMPLE_MANIFEST_PRESETS.java_pom.artifacts);
    assert.ok(javaParsed.some(p => p.productSlug === "java" && p.versionCycle === "21"));
    assert.ok(javaParsed.some(p => p.productSlug === "spring-boot"));

    const scanRes = await scanAndIngestVersions(store, {
      targetObjectId: "app-0",
      artifacts: SAMPLE_MANIFEST_PRESETS.node_docker_legacy.artifacts,
      dryRun: false
    });
    assert.equal(scanRes.sealBroken, true, "Expired Node 18 runtime in Dockerfile/package.json must break seal");
    assert.equal(graph.nodes.find(n => n.id === "app-0")?.needsReview, true);
  });
});
