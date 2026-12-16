import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_EDGE_TYPES,
  EA_OBJECT_TYPES,
  METAMODEL_VERSION,
  validateEAEdgePayload,
  validateEANodePayload,
  type EAEdge,
  type EANode
} from "../../../shared";
import { expandNodeFromApmGraph } from "../services/eaWorkspaceEngine";
import { normalizeNeo4jEdgeRecord, serializeEdgeForNeo4j } from "../services/neo4jEdgeMapper";

describe("Closed Shared Metamodel & Boundary Validation (#166)", () => {
  it("exposes METAMODEL_VERSION and strictly excludes System, Verksamhetsprodukt and REALIZES", () => {
    assert.equal(METAMODEL_VERSION, 1);
    assert.equal(EA_OBJECT_TYPES.length, 11);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("System"), false);
    assert.equal((EA_OBJECT_TYPES as readonly string[]).includes("Verksamhetsprodukt"), false);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("REALISES"), true);
    assert.equal((CANONICAL_EDGE_TYPES as readonly string[]).includes("REALIZES"), false);
  });

  it("validates canonical nodes and rejects retired object types or invalid enum values", () => {
    const ok = validateEANodePayload({
      id: "app-test-1",
      type: "Applikation",
      name: "Test App",
      description: "Valid node",
      criticality: "High",
      state: "AsIs",
      action: "Invest"
    });
    assert.equal(ok.valid, true);

    const retired = validateEANodePayload({
      id: "sys-legacy",
      type: "System",
      name: "Legacy",
      description: "Must be rejected"
    });
    assert.equal(retired.valid, false);

    const badCrit = validateEANodePayload({
      id: "app-bad",
      type: "Applikation",
      name: "Bad Crit",
      description: "",
      criticality: "SuperUrgent"
    });
    assert.equal(badCrit.valid, false);
  });

  it("validates canonical edges and rejects REALIZES or RELATES_TO both at boundary and mapper", () => {
    const okEdge = validateEAEdgePayload({
      id: "e-ok",
      sourceId: "app-1",
      targetId: "cap-1",
      type: "REALISES"
    });
    assert.equal(okEdge.valid, true);

    const misspelled = validateEAEdgePayload({
      id: "e-bad",
      sourceId: "app-1",
      targetId: "cap-1",
      type: "REALIZES"
    });
    assert.equal(misspelled.valid, false);

    assert.throws(
      () =>
        serializeEdgeForNeo4j({
          id: "e-raw",
          sourceId: "app-1",
          targetId: "cap-1",
          type: "RELATES_TO" as unknown as "REALISES"
        }),
      /Icke-kanonisk relationstyp/
    );

    assert.throws(
      () =>
        normalizeNeo4jEdgeRecord({
          id: "e-raw",
          sourceId: "app-1",
          targetId: "cap-1",
          type: "REALIZES"
        }),
      /Odeklarerad relationstyp/
    );
  });

  it("expands realizing Applikation and Service onto EA Studio canvas via canonical REALISES edges (#167)", () => {
    const nodes: EANode[] = [
      { id: "cap-root", type: "Formaga", name: "Realtidsbetalning", description: "Förmåga" },
      { id: "app-1", type: "Applikation", name: "Payment Gateway", description: "App", tempo: 3 },
      { id: "srv-1", type: "Service", name: "Payment Clearing API", description: "Service", tempo: 6 }
    ];
    const edges: EAEdge[] = [
      { id: "e-1", sourceId: "app-1", targetId: "cap-root", type: "REALISES" },
      { id: "e-2", sourceId: "srv-1", targetId: "cap-root", type: "REALISES" }
    ];

    const result = expandNodeFromApmGraph(
      { anchorNodeId: "canvas-cap-1", anchorX: 200, anchorY: 200, apmId: "cap-root" },
      nodes,
      edges
    );

    assert.equal(result.spawnedNodes.length, 2);
    const spawnedApp = result.spawnedNodes.find(n => n.data?.reference === "app-1");
    const spawnedSvc = result.spawnedNodes.find(n => n.data?.reference === "srv-1");
    assert.equal(spawnedApp?.type, "appNode");
    assert.equal(spawnedSvc?.type, "appServiceNode");
    assert.equal(result.spawnedEdges.length, 2);
    assert.equal(result.spawnedEdges.every(e => e.data?.relationType === "realizes"), true);
  });
});
