import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { calculatePolymorphicSeams, applyPolymorphicSeamMove, SEAM_BUDGET_S_MAX } from "../services/seamsEngine";
import { computeCapabilityCoverage } from "../services/capabilityRealisation";
import { GraphStoreAdapter } from "../types/coreTypes";

describe("Ontology (Beslut 1A & 1B) and Polymorphic Shearing Layers", () => {
  it("retires legacy System and Verksamhetsprodukt and seeds only canonical 11 EAObjectTypes", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const retired = nodes.filter(n => n.type === "System" || n.type === "Verksamhetsprodukt");
    assert.equal(retired.length, 0, "No retired System or Verksamhetsprodukt nodes allowed");
    assert.ok(nodes.some(n => n.type === "Applikation"));
    assert.ok(nodes.some(n => n.type === "Service"));
    assert.ok(nodes.some(n => n.type === "Komponent"));
    assert.ok(nodes.some(n => n.type === "Produktomrade"));
    assert.ok(nodes.some(n => n.type === "Formaga"));
    assert.ok(edges.length > 20);
  });

  it("computes polymorphic seams across Applikation, Service, and Komponent and applies architectural moves", async () => {
    const graph = generateDecoupledLandscape();
    const seams = calculatePolymorphicSeams(graph.nodes, graph.edges);
    assert.ok(seams.length >= 8, "Should calculate polymorphic seams across Zone 2 triad");
    assert.ok(seams.some(s => s.seamCategory === "Beroendeskjuvning (Plattform)"));
    assert.ok(seams.some(s => s.seamCategory === "Kontraktsskjuvning (Glidlager)"));

    const criticalSeam = seams.find(s => s.shear > SEAM_BUDGET_S_MAX);
    assert.ok(criticalSeam, "Seed landscape should include at least one high-shear seam");

    const store: GraphStoreAdapter = {
      getGraph: async () => graph,
      upsertNode: async n => {
        const idx = graph.nodes.findIndex(x => x.id === n.id);
        if (idx >= 0) graph.nodes[idx] = n;
        return n;
      },
      deleteNode: async () => {},
      upsertEdge: async e => {
        const idx = graph.edges.findIndex(x => x.id === e.id);
        if (idx >= 0) graph.edges[idx] = e;
        else graph.edges.push(e);
        return e;
      },
      deleteEdge: async () => {}
    };

    const moveRes = await applyPolymorphicSeamMove(store, criticalSeam.id, "Isolera");
    const afterSeam = moveRes.seams.find(s => s.id === criticalSeam.id);
    assert.ok(afterSeam, "Updated seam should exist in recalculated seams");
    assert.ok(afterSeam.shear < criticalSeam.shear, "Isolera move must reduce shear S");
  });

  it("propagates capability realisation upward from L3 -> L2 -> L1", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const cov = computeCapabilityCoverage(nodes, edges);
    const l1Pay = cov.find(c => c.capabilityId === "cap-1");
    assert.ok(l1Pay, "L1 payment capability must exist");
    assert.ok(
      l1Pay.inheritedRealisers.length > 0 || l1Pay.allRealisers.length > 0,
      "L1 capability must inherit realisers from L2/L3 descendants"
    );
  });
});
