import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  assignProductDomainBulk,
  buildCrossDomainSeamsAndOverlap,
  buildProductDomainPortfolio
} from "../services/productDomainEngine";
import { evaluatePageLens } from "../services/lensesEngine";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { deriveTechnicalObjectSecurity, type EANode, type GraphStoreAdapter } from "../types/coreTypes";

describe("Product Domain Workspace (#117), Cross-Domain Seams & Lens (#118) and Trefoil v2 Engine Rules (#314)", () => {
  it("rolls up child product domains, separates intentionallyCrossDomain, suggests domains, and verifies cloud-neutral Trefoil v2 seed without silent defaults", async () => {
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

    // Seed landscape checks (#314): no cloud-hosting product abuse, both COMPOSED_OF & DEPENDS_ON exist, honest SaaS gaps
    const productById = new Map(graph.nodes.filter(n => n.type === "Produkt").map(p => [p.id, p]));
    const apps = graph.nodes.filter(n => n.type === "Applikation");
    for (const app of apps) {
      if (app.commercialProductId) {
        const prod = productById.get(app.commercialProductId);
        assert.notEqual(prod?.productCategory, "Platform_PaaS", `${app.id} must not use hosting platform as commercialProductId`);
      }
      for (const e of graph.edges.filter(ed => ed.sourceId === app.id && (ed.type === "COMMERCIALIZED_AS" || ed.type === "USES_PRODUCT"))) {
        const prod = productById.get(e.targetId);
        assert.notEqual(prod?.productCategory, "Platform_PaaS", `${e.id} must not link hosting platform as commercial product`);
      }
    }
    assert.equal(graph.edges.some(e => e.type === "COMPOSED_OF"), true);
    assert.equal(graph.edges.some(e => e.type === "DEPENDS_ON"), true);

    const saasNoneApp = apps.find(a => a.deliveryModel === "SaaS" && a.technicalControl === "None");
    assert.ok(saasNoneApp, "Seed landscape must include a SaaS application with technicalControl === 'None'");
    const dom3 = portfolio.domains.find(d => d.id === "dom-3")!;
    const saasPortfolioItem = dom3.objects.find(o => o.id === saasNoneApp.id);
    assert.ok(saasPortfolioItem);
    assert.equal(saasPortfolioItem.architectureState, null);
    assert.equal(saasPortfolioItem.portfolioAction, null);
    assert.equal(saasPortfolioItem.criticality, null);
    assert.equal(saasPortfolioItem.techDebt, null);
    assert.equal(saasPortfolioItem.derivedSecurity, null);
    assert.equal(saasPortfolioItem.derivedConfidentiality, null);

    // LCM contract warning must appear for seeded Transition + Active object (app-3)
    assert.equal(
      portfolio.deviations.some(
        d => d.objectId === "app-3" && d.category === "LCM-kontraktsvarning (Transition/Target + Active)"
      ),
      true
    );

    const targetUnassigned = portfolio.unassignedObjects[0];
    await assignProductDomainBulk(store, [
      { objectId: targetUnassigned.objectId, domainId: targetUnassigned.suggestedDomainId || "dom-0" }
    ]);
    const after = buildProductDomainPortfolio(graph.nodes, graph.edges);
    assert.equal(after.unassignedCount, portfolio.unassignedCount - 1);
  });

  it("derives technical high-water-mark security strictly from Information (null when unlinked, never Public) and verifies PGlite Target+Active LCM warning (#314)", async () => {
    const unlinkedNodes: EANode[] = [
      { id: "app-unlinked", type: "Applikation", name: "Oklassad App", description: "" }
    ];
    const unlinkedSec = deriveTechnicalObjectSecurity("app-unlinked", unlinkedNodes, []);
    assert.equal(unlinkedSec.derivedSecurity, null);
    assert.equal(unlinkedSec.derivedConfidentiality, null);
    assert.equal(unlinkedSec.handlesGdpr, false);

    const mixedNodes: EANode[] = [
      { id: "app-mix", type: "Applikation", name: "Betalhub", description: "" },
      { id: "info-low", type: "Information", name: "Referensdata", description: "", security: "Internal", confidentiality: "K2", gdpr: false },
      { id: "info-art9", type: "Information", name: "Hälsokrav", description: "", security: "Restricted", confidentiality: "K4", gdpr: true, article9Sensitive: true },
      { id: "app-pub", type: "Applikation", name: "Öppen Katalog", description: "" },
      { id: "info-pub", type: "Information", name: "Öppna Texter", description: "", security: "Public", confidentiality: "K1", gdpr: false, article9Sensitive: false }
    ];
    const mixedEdges = [
      { id: "e1", sourceId: "app-mix", targetId: "info-low", type: "READS" as const },
      { id: "e2", sourceId: "app-mix", targetId: "info-art9", type: "MASTER_OF" as const },
      { id: "e3", sourceId: "app-pub", targetId: "info-pub", type: "READS" as const }
    ];
    const mixSec = deriveTechnicalObjectSecurity("app-mix", mixedNodes, mixedEdges);
    assert.equal(mixSec.derivedSecurity, "Restricted");
    assert.equal(mixSec.derivedConfidentiality, "K4");
    assert.equal(mixSec.handlesGdpr, true);
    assert.equal(mixSec.hasArticle9, true);
    assert.deepEqual(mixSec.linkedInformationIds, ["info-art9", "info-low"]);

    const pubSec = deriveTechnicalObjectSecurity("app-pub", mixedNodes, mixedEdges);
    assert.equal(pubSec.derivedSecurity, "Public");
    assert.equal(pubSec.derivedConfidentiality, "K1");

    const sqlDb = createPgliteDatabase(new PGlite());
    await runPendingMigrations(sqlDb);
    try {
      await seedDatabase(sqlDb);
      const repos = createRepositories(sqlDb);
      await repos.graph.upsertNode({
        id: "app-target-active",
        type: "Applikation",
        name: "Målapp i aktiv drift",
        description: "Testar Target + Active-varning",
        domainId: "dom-1",
        architectureState: "Target",
        operationalState: "Active"
      });
      const dbGraph = await repos.graph.getGraph();
      const dbPortfolio = buildProductDomainPortfolio(dbGraph.nodes, dbGraph.edges);
      assert.equal(
        dbPortfolio.deviations.some(
          d => d.objectId === "app-target-active" && d.category === "LCM-kontraktsvarning (Transition/Target + Active)"
        ),
        true
      );
      const dbAppTarget = dbPortfolio.domains.flatMap(d => d.objects).find(o => o.id === "app-target-active")!;
      assert.equal(dbAppTarget.derivedSecurity, null);
      assert.equal(dbAppTarget.derivedConfidentiality, null);
      assert.equal(dbAppTarget.portfolioAction, null);
      assert.equal(dbAppTarget.criticality, null);
      assert.equal(dbAppTarget.techDebt, null);
    } finally {
      await sqlDb.close();
    }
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
