import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EAEdge, EANode, resolveVendorDomain } from "../types/coreTypes";
import {
  CYPHER_EDGE_RETURN_PROJECTION,
  buildNeo4jMergeEdgeCypher,
  normalizeNeo4jEdgeRecord,
  serializeEdgeForNeo4j
} from "../services/neo4jEdgeMapper";
import {
  PersistenceBackendLike,
  configureDomainPersistence,
  getInMemoryDomainSnapshot,
  hydrateAllDomainSlices,
  persistDomainSlice,
  registerDomainSliceHydrator
} from "../services/statePersistence";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { measureFieldCoverage } from "../services/dataQualityEngine";

describe("Data Model Disambiguation, Neo4j Edge Serialization & Bimodal Persistence (#128)", () => {
  it("preserves S/L/Ä flags (creates/reads/updates) and viaComponentIds through Neo4j Cypher serialization", () => {
    assert.ok(CYPHER_EDGE_RETURN_PROJECTION.includes("creates: r.creates"));
    assert.ok(CYPHER_EDGE_RETURN_PROJECTION.includes("reads: r.reads"));
    assert.ok(CYPHER_EDGE_RETURN_PROJECTION.includes("updates: r.updates"));
    assert.ok(CYPHER_EDGE_RETURN_PROJECTION.includes("viaComponentIds: r.viaComponentIds"));

    const originalEdge: EAEdge = {
      id: "edge-sla-1",
      sourceId: "app-0",
      targetId: "info-0",
      type: "ACCESSES",
      coupling: 0.25,
      contract: "asyncapi://events/customer-v2",
      kontrakt: "asyncapi://events/customer-v2",
      creates: true,
      reads: true,
      updates: false,
      viaComponentIds: ["comp-1", "comp-2"]
    };

    const serialized = serializeEdgeForNeo4j(originalEdge);
    assert.equal(serialized.cleanType, "ACCESSES");
    assert.equal(serialized.props.contract, "asyncapi://events/customer-v2");
    assert.equal(serialized.props.creates, true);
    assert.equal(serialized.props.reads, true);
    assert.equal(serialized.props.updates, false);
    assert.deepEqual(serialized.props.viaComponentIds, ["comp-1", "comp-2"]);

    const cypher = buildNeo4jMergeEdgeCypher(serialized.cleanType);
    assert.ok(cypher.includes("MERGE (s)-[r:ACCESSES {id: $id}]->(t)"));

    // Simulate Neo4j record returning null for unset `move`/`drag`
    const normalized = normalizeNeo4jEdgeRecord({
      id: serialized.id,
      sourceId: serialized.sourceId,
      targetId: serialized.targetId,
      type: serialized.cleanType,
      coupling: serialized.props.coupling,
      contract: serialized.props.contract,
      move: null,
      kontrakt: serialized.props.kontrakt,
      drag: null,
      creates: serialized.props.creates,
      reads: serialized.props.reads,
      updates: serialized.props.updates,
      viaComponentIds: serialized.props.viaComponentIds
    });

    assert.deepEqual(normalized, originalEdge);
    assert.equal("move" in normalized, false, "Null Neo4j properties must not leak into normalized EAEdge");
    assert.equal("drag" in normalized, false, "Null Neo4j properties must not leak into normalized EAEdge");
  });

  it("separates Leverantor.vendorDomain from Information.domain while keeping legacy domain fallback", () => {
    const { nodes, edges } = generateDecoupledLandscape();
    const vendors = nodes.filter(n => n.type === "Leverantor");
    const infos = nodes.filter(n => n.type === "Information");

    assert.ok(vendors.length > 0);
    assert.ok(vendors.every(v => Boolean(v.vendorDomain) && v.domain === undefined));
    assert.ok(infos.some(i => Boolean(i.domain) && i.vendorDomain === undefined));

    const legacyVendor: EANode = {
      id: "vendor-legacy",
      type: "Leverantor",
      name: "Legacy Vendor",
      description: "Legacy payload with domain instead of vendorDomain",
      domain: "legacy-vendor.se"
    };
    assert.equal(resolveVendorDomain(legacyVendor), "legacy-vendor.se");

    const coverage = measureFieldCoverage([...nodes, legacyVendor], edges, "Leverantor", "vendorDomain", true);
    assert.equal(coverage.coveragePct, 100);
  });

  it("round-trips domain state through Firestore mock and falls back safely to memory on failure", async () => {
    const cloudDocs = new Map<string, Record<string, unknown>>();
    const mockFirestore: PersistenceBackendLike = {
      collection: () => ({
        doc: (id: string) => ({
          get: async () => ({
            exists: cloudDocs.has(id),
            data: () => cloudDocs.get(id)
          }),
          set: async (data: Record<string, unknown>) => {
            cloudDocs.set(id, data);
          }
        })
      })
    };

    configureDomainPersistence(mockFirestore);
    const writeRes = await persistDomainSlice("horizon", { customSignals: [{ title: "Test Signal" }], acks: [] });
    assert.equal(writeRes.persistedTo, "firestore");
    assert.ok(cloudDocs.has("horizon"));

    let hydratedValue: unknown = null;
    registerDomainSliceHydrator("horizon", payload => {
      hydratedValue = payload;
    });
    const hydRes = await hydrateAllDomainSlices();
    assert.equal(hydRes.mode, "firestore");
    assert.ok(hydRes.hydratedKeys.includes("horizon"));
    assert.deepEqual(hydratedValue, { customSignals: [{ title: "Test Signal" }], acks: [] });

    // Simulate broken/unreachable Firestore (Rule 1 bimodal safety)
    const failingFirestore: PersistenceBackendLike = {
      collection: () => ({
        doc: () => ({
          get: async () => {
            throw new Error("Simulated Firestore network outage");
          },
          set: async () => {
            throw new Error("Simulated Firestore write failure");
          }
        })
      })
    };

    configureDomainPersistence(failingFirestore);
    const fallbackRes = await persistDomainSlice("horizon", { customSignals: [{ title: "Offline Signal" }], acks: [] });
    assert.equal(fallbackRes.persistedTo, "memory");
    assert.deepEqual(getInMemoryDomainSnapshot("horizon"), {
      customSignals: [{ title: "Offline Signal" }],
      acks: []
    });

    configureDomainPersistence(null);
  });
});
