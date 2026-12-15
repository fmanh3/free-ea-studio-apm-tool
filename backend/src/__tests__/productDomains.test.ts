import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  assignProductDomainBulk,
  buildCrossDomainSeamsAndOverlap,
  buildProductDomainPortfolio
} from "../services/productDomainEngine";
import { evaluatePageLens } from "../services/lensesEngine";
import { GraphStoreAdapter } from "../types/coreTypes";

describe("Product Domain Workspace (#117) and Cross-Domain Seams & Lens (#118)", () => {
  it("rolls up child product domains, separates intentionallyCrossDomain, and suggests domains", async () => {
    const graph = generateDecoupledLandscape();
    const store: GraphStoreAdapter = {
      getGraph: async () => graph,
      upsertNode: async n => {
        const idx = graph.nodes.findIndex(x => x.id === n.id);
        if (idx >= 0) graph.nodes[idx] = n;
        return n;
      },
      deleteNode: async () => {},
      upsertEdge: async e => {
        graph.edges.push(e);
        return e;
      },
      deleteEdge: async () => {}
    };

    const portfolio = buildProductDomainPortfolio(graph.nodes, graph.edges, { includeDescendants: true });
    const dom1 = portfolio.domains.find(d => d.id === "dom-1")!;
    assert.ok(dom1.childDomainIds.includes("dom-1a"));
    assert.ok(dom1.rolledUpObjectCount > dom1.directObjectCount);
    assert.equal(portfolio.intentionallyCrossDomainCount, 3);
    assert.ok(portfolio.unassignedCount >= 1);

    const targetUnassigned = portfolio.unassignedObjects[0];
    await assignProductDomainBulk(store, [
      { objectId: targetUnassigned.objectId, domainId: targetUnassigned.suggestedDomainId || "dom-0" }
    ]);
    const after = buildProductDomainPortfolio(graph.nodes, graph.edges);
    assert.equal(after.unassignedCount, portfolio.unassignedCount - 1);
  });

  it("computes cross-domain shear seams (A8-04), Conway overlaps (A8-05), and categorical domain lens", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const cross = buildCrossDomainSeamsAndOverlap(nodes, edges);
    assert.ok(cross.crossDomainSeamsCount >= 2);
    assert.ok(cross.sharedBoundariesCount >= 1);

    const lens = evaluatePageLens(
      [
        { id: "n1", type: "appNode", data: { reference: "app-0" } },
        { id: "n2", type: "compNode", data: { reference: "comp-0" } }
      ],
      [],
      nodes,
      edges,
      { lensId: "domain" }
    );
    assert.equal(lens.nodeStyles.n1.bucketKey, "dom-0");
    assert.equal(lens.nodeStyles.n2.bucketKey, "cross_domain_platform");
  });
});
