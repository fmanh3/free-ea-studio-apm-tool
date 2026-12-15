import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { buildLifecycleHorizonReport, syncEndOfLifeProducts } from "../services/lifecycleEngine";
import {
  applySealGuardOnNodeUpdate,
  buildStewardshipAndQualitySummary,
  computeNodeQualitySeal
} from "../services/sealEngine";
import { buildCrossMatrix } from "../services/matrixEngine";
import { analyzeIntegrationsAndExternalFlows, ingestDiscoveredNetworkFlow } from "../services/integrationAnalysis";
import { GraphStoreAdapter } from "../types/coreTypes";

describe("Lifecycle Horizon, Quality Seals, Matrix Engine and Integration Flows", () => {
  it("evaluates 24-month component lifecycle horizon, unknown version gaps, and offline EOL sync", async () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const report = buildLifecycleHorizonReport(nodes, edges);
    assert.ok(report.appEvaluations.length >= 6);
    assert.ok(report.unknownVersionGaps.length >= 1, "Should detect unverified component version gaps");
    assert.equal(report.quarters.length, 8, "Should project 8 quarters (24 months) forward");

    const syncRes = await syncEndOfLifeProducts(nodes, "postgresql");
    assert.ok(syncRes.updatedCount >= 1);
  });

  it("enforces 180-day quality seal freshness and automatic seal-breaker guard on field mutation", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const app0 = nodes.find(n => n.id === "app-0")!;
    const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));

    const freshSeal = computeNodeQualitySeal(app0, teamMap, "Aktivt stöd");
    assert.equal(freshSeal.status, "Bekräftad");

    const mutated = applySealGuardOnNodeUpdate(app0, { ...app0, criticality: "Critical" });
    assert.equal(mutated.needsReview, true, "Changing monitored field must automatically break seal");

    const summary = buildStewardshipAndQualitySummary(nodes, edges);
    assert.ok(summary.totalTracked > 0);
  });

  it("builds S/L/Ä information matrix with anomaly detection and enforces 1:1 network discovery exclusion", async () => {
    const graph = generateDecoupledLandscape();
    const matrix = buildCrossMatrix(graph.nodes, graph.edges, { preset: "app_x_information", gapsFirst: true });
    assert.ok(matrix.rows.length > 0);
    assert.ok(matrix.cols.length > 0);

    const integ = analyzeIntegrationsAndExternalFlows(graph.nodes, graph.edges);
    assert.ok(integ.flows.length > 0);

    const store: GraphStoreAdapter = {
      getGraph: async () => graph,
      upsertNode: async n => n,
      deleteNode: async () => {},
      upsertEdge: async e => e,
      deleteEdge: async () => {}
    };

    const skipped = await ingestDiscoveredNetworkFlow(store, {
      sourceName: "Customer Web Portal",
      targetName: "Private Internal Cache",
      protocol: "TCP",
      isSingleAppPrivateResource: true
    });
    assert.equal(skipped.skippedBy1To1Rule, true, "Private 1:1 resource must be excluded per Beslut 1A");
  });
});
