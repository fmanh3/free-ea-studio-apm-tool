import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_EDGE_TYPES,
  EA_OBJECT_TYPES,
  METAMODEL_VERSION,
  validateEAEdgePayload,
  validateEANodePayload
} from "../../../shared";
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
});
