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
  validateVendorConcentrationWarningDto,
  validateWsTicketResponseDto,
  startTicketedYjsConnection,
  WS_CLOSE_UNAUTHORIZED,
  WS_CLOSE_SERVICE_UNAVAILABLE
} from "../../shared/dist/index.js";

describe("Frontend & Shared Metamodel Runtime Boundary Checks (#167, #177)", () => {
  it("consumes closed shared EAObjectType and CanonicalEdgeType excluding System, Verksamhetsprodukt and REALIZES", () => {
    assert.equal(METAMODEL_VERSION, 4);
    assert.equal(EA_OBJECT_TYPES.length, 13);
    assert.equal(EA_OBJECT_TYPES.includes("System"), false, "System must remain retired from EAObjectType");
    assert.equal(
      EA_OBJECT_TYPES.includes("Verksamhetsprodukt"),
      false,
      "Verksamhetsprodukt must remain retired from EAObjectType"
    );
    assert.equal(EA_OBJECT_TYPES.includes("Produktomrade"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Formaga"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Process"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Avvikelse"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Leverantor"), true);
    assert.equal(EA_OBJECT_TYPES.includes("Information"), true);
    assert.equal(CANONICAL_EDGE_TYPES.includes("SUPPORTS_CAPABILITY"), true);
    assert.equal(CANONICAL_EDGE_TYPES.includes("APPLIES_TO"), true);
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
    assert.equal(validateWsTicketResponseDto({ ticket: "abc1234567890abcdef", expiresInMs: 60_000 }).valid, true);
    assert.equal(validateWsTicketResponseDto({ ticket: "short", expiresInMs: 60_000 }).valid, false);
    assert.equal(
      validateEANodePayload({ id: "a-bad-ovr", type: "Applikation", name: "App", description: "", actionManualOverride: "yes" }).valid,
      false
    );
    assert.equal(
      validateEANodePayload({
        id: "a-ok-ovr",
        type: "Applikation",
        name: "App",
        description: "",
        portfolioAction: "Tolerate",
        actionManualOverride: true,
        lifecycleOverrideReason: "Beslut ARB-1"
      }).valid,
      true
    );
  });

  it("drives startTicketedYjsConnection state machine across synced, reconnect, 4401 and 4503 (#241)", async () => {
    function createFakeProvider() {
      const listeners = new Map();
      let connectCalls = 0;
      const fake = {
        params: {},
        synced: false,
        connectCalls: () => connectCalls,
        connect() {
          connectCalls += 1;
        },
        disconnect() {},
        destroy() {},
        on(ev, cb) {
          const list = listeners.get(ev) || [];
          list.push(cb);
          listeners.set(ev, list);
        },
        emit(ev, arg) {
          for (const cb of listeners.get(ev) || []) cb(arg);
        }
      };
      return fake;
    }

    // 1. Missing session -> immediate unauthorized without attempting WS connect
    const noTokenStatuses = [];
    const pMissing = createFakeProvider();
    const hMissing = startTicketedYjsConnection({
      hasSessionToken: false,
      fetchTicket: async () => {
        throw new Error("Should not fetch ticket when token missing");
      },
      provider: pMissing,
      onStatusChange: (status, err) => noTokenStatuses.push({ status, err })
    });
    assert.equal(pMissing.connectCalls(), 0);
    assert.equal(noTokenStatuses[0].status, "unauthorized");
    hMissing.destroy();

    // 2. Normal -> synced -> transient close -> fresh ticket reconnect -> 503 close -> unavailable
    let ticketSeq = 0;
    const transitions = [];
    const pLive = createFakeProvider();
    const hLive = startTicketedYjsConnection({
      hasSessionToken: true,
      fetchTicket: async () => {
        ticketSeq += 1;
        return { ok: true, ticket: `ticket-seq-${ticketSeq}`, expiresInMs: 60_000 };
      },
      provider: pLive,
      initialRetryDelayMs: 10,
      maxRetryDelayMs: 20,
      onStatusChange: status => transitions.push(status)
    });

    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(pLive.params.ticket, "ticket-seq-1");
    pLive.emit("sync", true);
    assert.equal(transitions.includes("synced"), true);

    pLive.emit("connection-close", { code: 1001 });
    assert.equal(transitions[transitions.length - 1], "disconnected");
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(pLive.params.ticket, "ticket-seq-2");

    pLive.emit("connection-close", { code: WS_CLOSE_SERVICE_UNAVAILABLE });
    assert.equal(transitions[transitions.length - 1], "unavailable");
    hLive.destroy();

    // 3. Double 4401 stops reconnecting and notifies unauthorized
    let unauthorizedCalls = 0;
    const p4401 = createFakeProvider();
    const h4401 = startTicketedYjsConnection({
      hasSessionToken: true,
      fetchTicket: async () => ({ ok: true, ticket: "ticket-bad", expiresInMs: 60_000 }),
      provider: p4401,
      initialRetryDelayMs: 10,
      onStatusChange: () => {},
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      }
    });
    await new Promise(resolve => setTimeout(resolve, 15));
    p4401.emit("connection-close", { code: WS_CLOSE_UNAUTHORIZED });
    await new Promise(resolve => setTimeout(resolve, 15));
    p4401.emit("connection-close", { code: WS_CLOSE_UNAUTHORIZED });
    assert.equal(unauthorizedCalls, 1);
    h4401.destroy();
  });
});
