import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_EDGE_TYPES,
  EA_OBJECT_TYPES,
  METAMODEL_VERSION,
  isAssessmentValueDto,
  isEvidenceSourceClassDto,
  validateEAEdgePayload,
  validateEANodePayload,
  validateQuestionSummaryDto,
  validateVendorConcentrationWarningDto
} from "../../shared/dist/index.js";

describe("Frontend & Shared Metamodel Runtime Boundary Checks (#167, #177)", () => {
  it("consumes closed shared EAObjectType and CanonicalEdgeType excluding System, Verksamhetsprodukt and REALIZES", () => {
    assert.equal(METAMODEL_VERSION, 1);
    assert.equal(EA_OBJECT_TYPES.length, 11);
    assert.equal(EA_OBJECT_TYPES.includes("System"), false, "System must remain retired from EAObjectType");
    assert.equal(
      EA_OBJECT_TYPES.includes("Verksamhetsprodukt"),
      false,
      "Verksamhetsprodukt must remain retired from EAObjectType"
    );
    assert.equal(EA_OBJECT_TYPES.includes("Produktomrade"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Formaga"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Leverantor"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Information"), true);
    assert.equal(CANONICAL_EDGE_TYPES.includes("REALISES"), true);
    assert.equal(CANONICAL_EDGE_TYPES.includes("REALIZES"), false);
    assert.equal(CANONICAL_EDGE_TYPES.includes("RELATES_TO"), false);
  });

  it("enforces validateEANodePayload and validateEAEdgePayload across Leverantor, Information and S/L/Ä flags", () => {
    assert.equal(
      validateEANodePayload({ id: "x", type: "System", name: "Old", description: "" }).valid,
      false
    );

    const vendor = validateEANodePayload({
      id: "ven-1",
      type: "Leverantor",
      name: "Cloud Provider AB",
      description: "Leverantör",
      vendorDomain: "cloud.example.org"
    });
    assert.equal(vendor.valid, true);
    if (vendor.valid) {
      assert.equal(vendor.value.vendorDomain, "cloud.example.org");
    }

    const info = validateEANodePayload({
      id: "info-1",
      type: "Information",
      name: "Kundregister",
      description: "Domäninformation",
      domain: "Kund & Avtal",
      gdpr: true
    });
    assert.equal(info.valid, true);
    if (info.valid) {
      assert.equal(info.value.domain, "Kund & Avtal");
      assert.equal(info.value.gdpr, true);
    }

    assert.equal(
      validateEAEdgePayload({ id: "e-bad", sourceId: "a", targetId: "b", type: "REALIZES" }).valid,
      false
    );
    assert.equal(
      validateEAEdgePayload({ id: "e-bad2", sourceId: "a", targetId: "b", type: "RELATES_TO" }).valid,
      false
    );

    const okEdge = validateEAEdgePayload({
      id: "e-ok",
      sourceId: "app-1",
      targetId: "info-1",
      type: "ACCESSES",
      creates: true,
      reads: true,
      updates: false,
      viaComponentIds: ["comp-1"]
    });
    assert.equal(okEdge.valid, true);
    if (okEdge.valid) {
      assert.equal(okEdge.value.creates, true);
      assert.equal(okEdge.value.reads, true);
      assert.equal(okEdge.value.updates, false);
      assert.deepEqual(okEdge.value.viaComponentIds, ["comp-1"]);
    }

    assert.equal(isAssessmentValueDto("Delvis"), true);
    assert.equal(isEvidenceSourceClassDto("Egen"), true);
    assert.equal(
      validateQuestionSummaryDto({
        id: "Q1",
        themeId: "T1",
        themeName: "Tema",
        text: "Fråga?",
        personas: ["EA"],
        personaNames: ["Arkitekt"],
        status: "Delvis",
        targetTab: "catalog",
        subTab: null,
        description: "Beskrivning",
        note: null,
        coveragePct: 40,
        dependency: null,
        apiEndpoint: null
      }).valid,
      true
    );
    assert.equal(
      validateVendorConcentrationWarningDto({
        kind: "Delad infrastrukturägare",
        sharedEntityId: "ven-2",
        sharedEntityName: "Host Infra",
        affectedOptionIds: ["opt-a", "opt-b"],
        affectedOptionNames: ["Opt A", "Opt B"],
        warningText: "Delar infrastrukturägare"
      }).valid,
      true
    );
  });
});
