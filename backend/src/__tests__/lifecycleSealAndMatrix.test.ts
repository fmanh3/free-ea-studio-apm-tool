import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  buildLifecycleHorizonReport,
  evaluateAllAppsLifecycle,
  evaluateLcmContractWarnings,
  syncEndOfLifeProducts
} from "../services/lifecycleEngine";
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

    // #314: LCM contract warnings, COMPOSED_OF lifecycle tracking & zero silent defaults
    const warnings = evaluateLcmContractWarnings([
      { id: "a1", type: "Applikation", name: "App Trans Active", description: "", architectureState: "Transition", operationalState: "Active" },
      { id: "s1", type: "Service", name: "Svc Target Active", description: "", architectureState: "Target", operationalState: "Active" },
      { id: "a2", type: "Applikation", name: "App AsIs Active", description: "", architectureState: "AsIs", operationalState: "Active" },
      { id: "a3", type: "Applikation", name: "App Target Inactive", description: "", architectureState: "Target", operationalState: "Inactive" }
    ]);
    assert.deepEqual(
      warnings.map(w => w.objectId),
      ["a1", "s1"]
    );
    assert.equal(report.lcmContractWarnings.some(w => w.objectId === "app-3"), true);

    const composedEvals = evaluateAllAppsLifecycle(
      [
        { id: "app-unassessed", type: "Applikation", name: "Obedömd App", description: "" },
        { id: "comp-rt", type: "Komponent", name: "Python Runtime", description: "", componentType: "Runtime", trackLifecycle: true }
      ],
      [{ id: "e-comp", sourceId: "app-unassessed", targetId: "comp-rt", type: "COMPOSED_OF" }],
      new Date(),
      [],
      []
    );
    assert.equal(composedEvals[0].details.some(d => d.componentId === "comp-rt"), true);
    assert.equal(composedEvals[0].timeAction, "Ej bedömt");
    assert.equal(composedEvals[0].criticality, "Ej bedömt");
    assert.equal(composedEvals[0].portfolioAction, null);
  });

  it("enforces 180-day quality seal freshness and automatic seal-breaker guard on field mutation", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const app0 = nodes.find(n => n.id === "app-0")!;
    if (app0.type !== "Applikation") assert.fail("Expected Applikation node");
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

    const vendorMatrix = buildCrossMatrix(graph.nodes, graph.edges, { preset: "app_x_vendor", gapsFirst: false });
    assert.equal(
      vendorMatrix.cells.some(c => c.rowId === "app-6" && c.colId === "vendor-3"),
      true
    );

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
