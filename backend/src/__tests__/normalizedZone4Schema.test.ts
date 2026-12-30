import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import {
  CUSTOM_REQUIREMENT_STATUSES,
  DECISION_SCOPES,
  DECISION_STATUSES,
  DOCUMENT_KINDS,
  IMPACT_CHANGE_TYPES,
  INITIATIVE_STEP_STATUSES,
  REQUIREMENT_PLAN_DEPENDENCIES,
  REQUIREMENT_SHARPNESS_TYPES,
  normalizeImpactChangeType,
  type CustomRequirementRecord,
  type DecisionRecord,
  type DocumentLinkRecord,
  type InitiativeRecord,
  type InitiativeStepRecord,
  type ProcurementRecord,
  type RequirementLibraryVersion,
  type ScenarioRecord,
  type StoredCellAssessment
} from "../../../shared";
import {
  DEFAULT_MIGRATIONS_DIR,
  OptimisticLockConflictError,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  restorePortableSnapshot,
  runPendingMigrations
} from "../db";

async function seedMinimumGraphObjects(db: ReturnType<typeof createPgliteDatabase>) {
  const repos = createRepositories(db);
  await repos.graph.upsertNodesBatch([
    { id: "dom-z4", type: "Produktomrade", name: "Betalningar", description: "Produktområde" },
    { id: "team-z4", type: "Team", name: "Team Pay", description: "Team", domainId: "dom-z4", teamType: "Stream-aligned" },
    { id: "person-z4", type: "Person", name: "Anna Arkitekt", description: "Arkitekt", email: "anna@example.org", employmentType: "Anställd" },
    { id: "vendor-z4", type: "Leverantor", name: "Nordic Example AB", description: "Leverantör", vendorDomain: "vendor-a.example.org" },
    { id: "cap-z4", type: "Formaga", name: "Betalningsförmåga", description: "Förmåga", perspective: "Business", level: 1, domainId: "dom-z4" },
    { id: "proc-z4", type: "Process", name: "Betalningsflöde", description: "Process", processCategory: "Core", domainId: "dom-z4" },
    { id: "info-z4", type: "Information", name: "Betalorder", description: "Masterdata", gdpr: true, security: "Confidential" },
    { id: "app-z4-old", type: "Applikation", name: "Legacy Ledger", description: "Gammal app", domainId: "dom-z4", ownerTeamId: "team-z4" },
    { id: "app-z4-new", type: "Applikation", name: "Target Ledger", description: "Ny app", domainId: "dom-z4", ownerTeamId: "team-z4" },
    { id: "prod-z4", type: "Produkt", name: "Example SaaS Billing", description: "SaaS-produkt", vendorId: "vendor-z4", isCandidate: true }
  ]);
  return repos;
}

describe("Normalized Zone 4 Schema, Canonical zone4Types & Relational Constraints (#345, #348)", () => {
  it("exports canonical zone4Types constants and normalizers (#348)", () => {
    assert.deepEqual([...DECISION_SCOPES], [
      "Architecture",
      "Scenario",
      "Initiative",
      "ProcurementGoNoGo",
      "ProcurementSelection"
    ]);
    assert.deepEqual([...DECISION_STATUSES], ["Utredning", "Beslutat", "Avbrutet"]);
    assert.deepEqual([...INITIATIVE_STEP_STATUSES], ["Planerad", "Pågående", "Klar"]);
    assert.deepEqual([...DOCUMENT_KINDS], ["Behovsanalys", "RFI", "Svar", "Rapport", "Ovrigt"]);
    assert.deepEqual([...REQUIREMENT_SHARPNESS_TYPES], ["Skall", "Bör", "Redogör"]);
    assert.deepEqual([...REQUIREMENT_PLAN_DEPENDENCIES], ["Included", "AddOn", "Unknown"]);
    assert.deepEqual([...CUSTOM_REQUIREMENT_STATUSES], ["Local", "Proposed", "InCatalog", "Retired"]);
    assert.deepEqual([...IMPACT_CHANGE_TYPES], ["Införs", "Förändras", "Avvecklas", "Tar över", "Ej påverkad"]);

    assert.equal(normalizeImpactChangeType("Add"), "Införs");
    assert.equal(normalizeImpactChangeType("Modify"), "Förändras");
    assert.equal(normalizeImpactChangeType("Retire"), "Avvecklas");
    assert.equal(normalizeImpactChangeType("Unchanged"), "Ej påverkad");
    assert.equal(normalizeImpactChangeType("Tar över"), "Tar över");
    assert.throws(() => normalizeImpactChangeType("OkändÄndring"));
  });

  it("losslessly migrates 0009 -> 0010, drops Zone 4 JSONB payload/requirements, and is idempotent (#348)", async () => {
    const pre0010Dir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-pre0010-"));
    const db = createPgliteDatabase(new PGlite());

    try {
      for (const fileName of [
        "0001_initial_schema.sql",
        "0002_yjs_room_updates.sql",
        "0003_ws_tickets.sql",
        "0004_broker_ticket_nonces.sql",
        "0005_metamodel_v2_trefoil_lcm_and_provenance.sql",
        "0006_metamodel_v3_capability_lifecycle.sql",
        "0007_metamodel_v4_types_and_constraints.sql",
        "0008_discrete_entity_schema_v4.sql",
        "0009_normalized_ea_studio_schema.sql"
      ]) {
        await fs.copyFile(path.join(DEFAULT_MIGRATIONS_DIR, fileName), path.join(pre0010Dir, fileName));
      }

      await runPendingMigrations(db, { migrationsDir: pre0010Dir });
      await seedMinimumGraphObjects(db);

      // Seed rich pre-0010 Zone 4 records containing payload/requirements JSONB
      const kampanjPayload = {
        id: "init-mig-k",
        name: "Kampanj Migration",
        level: "Kampanj",
        description: "Övergripande kampanj",
        status: "Utredning",
        startQuarter: "2026-Q1",
        endQuarter: "2027-Q4",
        ownerTeamId: "team-z4",
        scopeAnchorIds: ["dom-z4", "cap-z4"],
        options: [],
        impacts: [],
        roles: [{ id: "role-k1", personId: "person-z4", personName: "Anna Arkitekt", role: "Initiativägare", conflictDeclared: false }],
        selectedLibraryReqIds: ["SEC-001"],
        frozenBaselines: [],
        p25Review: { status: "Ej prövad" }
      };
      const slagPayload = {
        id: "init-mig-s",
        name: "Slag Migration",
        level: "Slag",
        parentInitiativeId: "init-mig-k",
        description: "Byte av billing-kärna",
        status: "Utredning",
        startQuarter: "2026-Q2",
        endQuarter: "2026-Q4",
        ownerTeamId: "team-z4",
        scopeAnchorIds: ["cap-z4", "app-z4-old"],
        options: [
          {
            id: "opt-mig-a",
            name: "Alt A: Egen drift",
            deliveryForm: "Egen drift",
            summary: "Target Ledger i egen plattform",
            estimatedTcoSekPerYear: 500000,
            estimatedMonths: 9,
            isRecommended: true
          }
        ],
        selectedOptionId: "opt-mig-a",
        impacts: [
          {
            id: "imp-mig-1",
            objectId: "app-z4-new",
            objectName: "Target Ledger",
            objectType: "Applikation",
            changeType: "Införs",
            changeCategories: ["Nybyggnation", "Integration"],
            optionIds: ["opt-mig-a"],
            replacesObjectId: "app-z4-old",
            rationale: "Införs i Alt A"
          }
        ],
        roles: [{ id: "role-s1", personId: "person-z4", personName: "Anna Arkitekt", role: "Lösningsarkitekt", conflictDeclared: false }],
        selectedLibraryReqIds: ["SEC-001", "GDPR-001"],
        frozenBaselines: [
          {
            baselineVersion: 1,
            frozenAt: "2026-06-01T10:00:00.000Z",
            frozenBy: "Anna Arkitekt",
            deliveryForm: "Egen drift",
            libraryVersionNumber: 1,
            sha256Hash: "abc123",
            items: [
              {
                reqId: "SEC-001",
                sourceType: "Bibliotek",
                area: "Säkerhet",
                title: "ISO 27001",
                requirementText: "Giltigt certifikat",
                mustOrShould: "Skall",
                rationaleOrOrigin: "Bibliotek v1"
              }
            ]
          }
        ],
        p25Review: {
          status: "Godkänd",
          reviewerPersonId: "person-z4",
          reviewerName: "Anna Arkitekt",
          decidedAt: "2026-06-05T12:00:00.000Z",
          comment: "P25 ok"
        }
      };

      await db.query(
        `INSERT INTO initiatives (id, name, level, parent_initiative_id, status, owner_team_id, payload, revision)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,2), ($8,$9,$10,$11,$12,$13,$14::jsonb,3)`,
        [
          "init-mig-k",
          kampanjPayload.name,
          "Kampanj",
          null,
          "Utredning",
          "team-z4",
          JSON.stringify(kampanjPayload),
          "init-mig-s",
          slagPayload.name,
          "Slag",
          "init-mig-k",
          "Utredning",
          "team-z4",
          JSON.stringify(slagPayload)
        ]
      );
      await db.query(
        `INSERT INTO initiative_impacts (id, initiative_id, object_id, object_name, object_type, change_type, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
        [
          "imp-mig-1",
          "init-mig-s",
          "app-z4-new",
          "Target Ledger",
          "Applikation",
          "Införs",
          JSON.stringify(slagPayload.impacts[0])
        ]
      );

      const scenPayload = {
        id: "sc-mig-1",
        name: "Scenario Migration",
        description: "Beskrivning av scenario",
        background: "Bakgrundstext",
        status: "Under utredning",
        affectedSystems: ["Legacy Ledger", "Target Ledger"],
        decisions: [
          {
            id: "dec-sc-mig-1",
            title: "Plattformsval",
            question: "Vilken plattform väljs?",
            status: "Under utredning",
            criteria: [{ key: "c1", name: "Skuldreduktion" }],
            alternatives: [
              {
                id: "alt-sc-mig-1",
                name: "Alt A: Containerplattform",
                description: "K8s-baserad plattform",
                isRecommended: true,
                isApproved: false,
                bedomningar: [{ criterionKey: "c1", score: 5, motivering: "Minimal skuld" }]
              }
            ]
          }
        ]
      };
      await db.query(
        `INSERT INTO scenarios (id, name, description, status, payload, revision) VALUES ($1,$2,$3,$4,$5::jsonb,2)`,
        ["sc-mig-1", scenPayload.name, scenPayload.description, scenPayload.status, JSON.stringify(scenPayload)]
      );

      await db.query(
        `INSERT INTO requirement_libraries (version_number, version_label, published_at, published_by, change_summary, requirements)
         VALUES (1, 'v1.0', '2026-01-01T00:00:00.000Z', 'Arkitekt', 'Baslinje', $1::jsonb)`,
        [
          JSON.stringify([
            {
              id: "SEC-001",
              area: "Säkerhet",
              title: "Säkerhetsrevision",
              requirementText: "Skall ha ISO 27001",
              mustOrShould: "Skall",
              leveransformer: ["SaaS"],
              motsvarigheter: ["SEC-001-DRIFT"],
              aiScreenable: true,
              verificationEvidence: "ISO-certifikat",
              aiPromptHint: "Kontrollera datum",
              disqualifyingIfMissing: true
            }
          ])
        ]
      );

      await db.query(
        `INSERT INTO custom_requirements (id, initiative_id, area, title, requirement_text, must_or_should, delivery_forms, created_by)
         VALUES ('EGEN-MIG-1', 'init-mig-s', 'Drift', 'Loggexport', 'JSON-loggar krävs', 'Bör', '["SaaS","Egen drift"]'::jsonb, 'Anna')`
      );

      const procPayload: ProcurementRecord = {
        id: "proc-mig-1",
        initiativeId: "init-mig-s",
        title: "Upphandling Billing",
        type: "Hybrid utvärdering",
        description: "Jämförelse av interna och externa alternativ",
        createdAt: "2026-06-02T09:00:00.000Z",
        createdBy: "Anna",
        libraryVersionNumber: 1,
        kravurvalState: "Granskat",
        frozenAt: "2026-06-03T10:00:00.000Z",
        frozenBy: "Anna",
        reviewedAt: "2026-06-04T11:00:00.000Z",
        reviewedBy: "Granskare",
        selectedImpactIds: ["imp-mig-1"],
        selectedCapabilityIds: ["cap-z4"],
        requirements: [
          {
            id: "preq-mig-1",
            source: "Bibliotek",
            key: "SEC-001",
            title: "Säkerhetsrevision",
            sheet: "1 Baskrav",
            area: "Säkerhet",
            requirementText: "Skall ha ISO 27001",
            catalogTyp: "Skall",
            typ: "Skall",
            typChanged: false,
            isDriver: true,
            acceptanceCriterion: "Giltigt certifikat"
          }
        ],
        reviewedObjects: [
          {
            objectId: "app-z4-old",
            objectName: "Legacy Ledger",
            objectType: "Applikation",
            triggerReason: "Referenslinje",
            addedAt: "2026-06-02T09:00:00.000Z"
          }
        ],
        goNoGoDecision: {
          id: "dec-gng-mig",
          gateKind: "GoNoGo",
          title: "Go/No-Go",
          status: "Beslutat",
          selectedOptionId: "opt-gng-go",
          decidedBy: "Anna",
          decidedAt: "2026-06-02T12:00:00.000Z",
          options: [{ id: "opt-gng-go", name: "Go", deliveryForm: "SaaS", isRecommended: true }]
        },
        valDecision: {
          id: "dec-val-mig",
          gateKind: "Val",
          title: "Valbeslut",
          status: "Utredning",
          options: [
            {
              id: "opt-ref-mig",
              name: "Nuläge Legacy Ledger",
              deliveryForm: "On-prem",
              targetObjectId: "app-z4-old",
              isReference: true
            },
            {
              id: "opt-saas-mig",
              name: "Example SaaS Billing",
              deliveryForm: "SaaS",
              targetObjectId: "prod-z4",
              vendorId: "vendor-z4"
            }
          ]
        },
        events: [
          {
            timestamp: "2026-06-02T09:00:00.000Z",
            event: "Skapad",
            actor: "Anna",
            source: "Test"
          }
        ]
      };
      await db.query(
        `INSERT INTO procurements (id, initiative_id, title, type, kravurval_state, library_version_number, payload, revision)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,2)`,
        ["proc-mig-1", "init-mig-s", procPayload.title, procPayload.type, "Granskat", 1, JSON.stringify(procPayload)]
      );

      const assPayload: StoredCellAssessment = {
        id: "ass-mig-1",
        procurementId: "proc-mig-1",
        decisionId: "dec-val-mig",
        optionId: "opt-saas-mig",
        requirementId: "preq-mig-1",
        varde: "Uppfyllt",
        lage: "Bekräftat",
        motivering: "Certifikat kontrollerat",
        bekraftadAv: "Anna",
        bekraftadAt: "2026-06-05T10:00:00.000Z",
        nyaBelaggEfterBekraftelse: 0,
        belagg: [
          {
            id: "bel-mig-1",
            varde: "Uppfyllt",
            kalla: "Trust Portal",
            citat: "ISO 27001 giltigt till 2027",
            url: "https://vendor-a.example.org/trust",
            datum: "2026-06-01",
            konfidens: "Hög",
            ursprung: "RFI",
            kallklass: "Leverantörens",
            registeredAt: "2026-06-05T09:00:00.000Z"
          }
        ]
      };
      await db.query(
        `INSERT INTO assessments (id, procurement_id, decision_id, option_id, requirement_id, varde, lage, payload, revision)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,2)`,
        ["ass-mig-1", "proc-mig-1", "dec-val-mig", "opt-saas-mig", "preq-mig-1", "Uppfyllt", "Bekräftat", JSON.stringify(assPayload)]
      );

      await db.query(
        `INSERT INTO market_soundings (id, procurement_id, decision_id, option_name, vendor_name, vendor_domain, status, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        [
          "ms-mig-1",
          "proc-mig-1",
          "dec-val-mig",
          "Example SaaS Billing",
          "Nordic Example AB",
          "vendor-a.example.org",
          "accepted",
          JSON.stringify({
            legalName: "Nordic Example AB",
            note: "Initial RFI mottagen",
            sourceUrl: "https://vendor-a.example.org/rfi",
            assessments: [{ reqKey: "SEC-001" }]
          })
        ]
      );

      // Run 0010 twice to verify idempotency and multi-schema safety
      await runPendingMigrations(db);
      await db.exec(await fs.readFile(path.join(DEFAULT_MIGRATIONS_DIR, "0010_normalized_zone4_schema.sql"), "utf8"));

      // Assert zero payload / requirements JSONB columns remain on Zone 4 tables
      const jsonCols = await db.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND table_name IN (
             'decisions', 'decision_options', 'scenarios', 'initiatives', 'initiative_impacts',
             'requirement_library_versions', 'custom_requirements', 'procurements',
             'assessments', 'assessment_evidences', 'market_soundings'
           )
           AND column_name IN ('payload', 'requirements', 'delivery_forms')
           AND data_type = 'jsonb'`
      );
      assert.deepEqual(jsonCols.rows, []);

      // Verify architecture_exceptions.decision_id cleared if dangling during migration, then linkable
      const repos = createRepositories(db);
      const restoredSlag = await repos.transformation.getInitiativeById("init-mig-s");
      assert.ok(restoredSlag);
      assert.equal(restoredSlag.record.parentInitiativeId, "init-mig-k");
      // Mixed app-z4-old must NOT remain in normalized scope_anchors (only valid anchor types)
      assert.deepEqual(restoredSlag.record.scopeAnchorIds, ["cap-z4"]);
      assert.equal(restoredSlag.record.options.length, 1);
      assert.equal(restoredSlag.record.selectedOptionId, "opt-mig-a");
      assert.equal(restoredSlag.record.impacts[0].replacesObjectId, "app-z4-old");
      assert.deepEqual(restoredSlag.record.impacts[0].optionIds, ["opt-mig-a"]);
      assert.equal(restoredSlag.record.frozenBaselines.length, 1);
      assert.equal(restoredSlag.record.p25Review.status, "Godkänd");

      const restoredScenarios = await repos.transformation.listScenarios();
      assert.equal(restoredScenarios.length, 1);
      assert.equal(restoredScenarios[0].record.background, "Bakgrundstext");
      assert.deepEqual(restoredScenarios[0].record.affectedSystems, ["Legacy Ledger", "Target Ledger"]);

      const restoredLibs = await repos.transformation.listRequirementLibraryVersions();
      assert.equal(restoredLibs.length, 1);
      assert.equal(restoredLibs[0].requirements[0].id, "SEC-001");
      assert.deepEqual(restoredLibs[0].requirements[0].deliveryForms, ["SaaS"]);
      assert.deepEqual(restoredLibs[0].requirements[0].equivalents, ["SEC-001-DRIFT"]);

      const restoredCustom = await repos.transformation.listCustomRequirements({ initiativeId: "init-mig-s" });
      assert.equal(restoredCustom.length, 1);
      assert.deepEqual(restoredCustom[0].deliveryForms, ["SaaS", "Egen drift"]);
      assert.equal(restoredCustom[0].status, "Local");

      const restoredProc = await repos.transformation.getProcurementById("proc-mig-1");
      assert.ok(restoredProc);
      assert.equal(restoredProc.record.goNoGoDecision.status, "Beslutat");
      assert.equal(restoredProc.record.valDecision.options.find((o) => o.isReference)?.id, "opt-ref-mig");
      assert.equal(restoredProc.record.requirements.length, 1);
      assert.equal(restoredProc.record.reviewedObjects.length, 1);

      const restoredAssessments = await repos.transformation.listAssessmentsForProcurement("proc-mig-1");
      assert.equal(restoredAssessments.length, 1);
      assert.equal(restoredAssessments[0].record.belagg.length, 1);
      assert.equal(restoredAssessments[0].record.belagg[0].url, "https://vendor-a.example.org/trust");

      const restoredSoundings = await repos.transformation.listMarketSoundings("proc-mig-1");
      assert.equal(restoredSoundings.length, 1);
      assert.equal(restoredSoundings[0].note, "Initial RFI mottagen");
      assert.equal(restoredSoundings[0].sourceUrl, "https://vendor-a.example.org/rfi");
    } finally {
      await db.close();
      await fs.rm(pre0010Dir, { recursive: true, force: true });
    }
  });

  it("enforces all Zone 4 DB constraints, FKs, partial unique index, XOR checks, and snapshot v2 roundtrip (#348)", async () => {
    const db = createPgliteDatabase(new PGlite());
    const targetDb = createPgliteDatabase(new PGlite());

    try {
      await runPendingMigrations(db);
      const repos = await seedMinimumGraphObjects(db);

      // 1. Unified Decision + partial unique index for max 1 reference option + polymorphic decision_option_objects FK
      const decision: DecisionRecord = {
        id: "dec-z4-arch",
        title: "Arkitekturbeslut Betalning",
        question: "Skall vi konsolidera betalorder i Target Ledger?",
        decisionScope: "Architecture",
        status: "Utredning",
        capabilityIds: ["cap-z4"],
        criteria: [{ key: "crit-sec", name: "Säkerhet" }],
        options: [
          {
            id: "opt-z4-ref",
            name: "Nuläge Legacy",
            deliveryForm: "On-prem",
            targetObjectId: "app-z4-old",
            isReference: true,
            objectLinks: [{ objectId: "app-z4-old", objectType: "Applikation", roleNote: "Avvecklas ej i nuläge" }],
            bedomningar: [{ criterionKey: "crit-sec", score: 2, motivering: "Äldre stack" }]
          },
          {
            id: "opt-z4-target",
            name: "Målarkitektur Target Ledger",
            deliveryForm: "Egen drift",
            targetObjectId: "app-z4-new",
            isRecommended: true,
            objectLinks: [{ objectId: "app-z4-new", objectType: "Applikation", roleNote: "Målapplikation" }],
            bedomningar: [{ criterionKey: "crit-sec", score: 5, motivering: "Modern kryptering" }]
          }
        ]
      };
      const savedDec = await repos.transformation.upsertDecision(decision);
      assert.equal(savedDec.revision, 1);

      await assert.rejects(
        () => repos.transformation.upsertDecision(decision, { expectedRevision: 99 }),
        OptimisticLockConflictError
      );

      const scen: ScenarioRecord = {
        id: "sc-z4-optlock",
        name: "Målbild Betalning 2027",
        description: "Testar scenario + optimistisk låsning",
        background: "Samordning mellan flera beslut",
        status: "Utredning",
        affectedSystems: ["Legacy Ledger", "Target Ledger"],
        decisionIds: ["dec-z4-arch"]
      };
      const savedScen = await repos.transformation.upsertScenario(scen);
      assert.equal(savedScen.revision, 1);
      await assert.rejects(
        () => repos.transformation.upsertScenario(scen, { expectedRevision: 7 }),
        OptimisticLockConflictError
      );

      // Link architecture_exceptions.decision_id -> dec-z4-arch, verify valid link works and dangling decision_id fails
      await assert.rejects(() =>
        repos.graph.upsertNode({
          id: "avv-z4-bad",
          type: "Avvikelse",
          name: "Ogiltig dispens",
          description: "Skall nekas av FK",
          exceptionDomain: "Security",
          severity: "Low",
          status: "Open",
          decisionId: "dec-does-not-exist"
        })
      );
      await repos.graph.upsertNode({
        id: "avv-z4",
        type: "Avvikelse",
        name: "Tillfällig krypteringsdispens",
        description: "Dispens kopplad till beslut",
        exceptionDomain: "Security",
        severity: "Medium",
        status: "Open",
        decisionId: "dec-z4-arch"
      });
      const avvNode = await repos.graph.getNodeById("avv-z4");
      assert.equal(avvNode?.node.type === "Avvikelse" ? avvNode.node.decisionId : undefined, "dec-z4-arch");

      // Second is_reference = TRUE on same decision must fail via idx_decision_options_one_ref
      await assert.rejects(() =>
        db.query(
          `INSERT INTO decision_options (id, decision_id, name, is_reference) VALUES ('opt-dup-ref', 'dec-z4-arch', 'Extra ref', TRUE)`
        )
      );
      // Multiple is_reference = FALSE on same decision and is_reference = TRUE on another decision must succeed
      await db.query(
        `INSERT INTO decision_options (id, decision_id, name, is_reference) VALUES ('opt-third-nonref', 'dec-z4-arch', 'Ytterligare alt', FALSE)`
      );
      await db.query(`DELETE FROM decision_options WHERE id = 'opt-third-nonref'`);

      // Invalid object_type in decision_option_objects must be rejected by composite FK
      await assert.rejects(() =>
        db.query(
          `INSERT INTO decision_option_objects (option_id, object_id, object_type) VALUES ('opt-z4-target', 'app-z4-new', 'Service')`
        )
      );

      // 2. EA Studio board + page for initiative_steps FK
      await repos.workspace.upsertFolder({ id: "fold-z4", name: "Zon 4 Övergångar", sortOrder: 1 });
      await repos.workspace.upsertBoard({
        id: "board-z4",
        folderId: "fold-z4",
        name: "Målbild Betalning",
        description: "Tavla",
        pages: [{ id: "page-z4-step-1", name: "Övergång 1" }]
      });

      // Reverse alphabetical parent IDs (z-kampanj -> a-slag) to prove two-pass snapshot ordering
      const kampanj: InitiativeRecord = {
        id: "z-kampanj-z4",
        name: "Kampanj Betalning",
        level: "Kampanj",
        description: "Program",
        status: "Utredning",
        ownerTeamId: "team-z4",
        scopeAnchorIds: ["dom-z4", "cap-z4", "info-z4", "proc-z4"],
        options: [],
        impacts: [],
        roles: [{ id: "role-zk1", personId: "person-z4", personName: "Anna Arkitekt", role: "Initiativägare", conflictDeclared: false }],
        selectedLibraryReqIds: ["SEC-001"],
        frozenBaselines: [],
        p25Review: { status: "Ej prövad" }
      };
      await repos.transformation.upsertInitiative(kampanj);

      const slag: InitiativeRecord = {
        id: "a-slag-z4",
        name: "Slag Target Ledger",
        level: "Slag",
        parentInitiativeId: "z-kampanj-z4",
        description: "Införande av Target Ledger",
        effectGoals: "Minskad skuld och entydigt informationsmästerskap",
        status: "Utredning",
        startQuarter: "2026-Q3",
        endQuarter: "2027-Q1",
        ownerTeamId: "team-z4",
        scopeAnchorIds: ["cap-z4", "info-z4"],
        primaryDecisionId: "dec-z4-init",
        options: [
          {
            id: "opt-init-z4-1",
            name: "Egen drift K8s",
            deliveryForm: "Egen drift",
            summary: "Target Ledger i kluster",
            estimatedTcoSekPerYear: 420000,
            estimatedMonths: 6,
            isRecommended: true
          }
        ],
        selectedOptionId: "opt-init-z4-1",
        steps: [
          {
            id: "step-z4-1",
            initiativeId: "a-slag-z4",
            sortOrder: 1,
            title: "Etapp 1: Inför masterskap för Betalorder",
            status: "Pågående",
            startDate: "2026-07-01",
            targetDate: "2026-10-01",
            eaBoardPageId: "page-z4-step-1"
          }
        ],
        impacts: [
          {
            id: "imp-z4-master",
            objectId: "app-z4-new",
            objectName: "Target Ledger",
            objectType: "Applikation",
            changeType: "Tar över",
            changeCategories: ["Masterskap"],
            stepId: "step-z4-1",
            optionId: "opt-init-z4-1",
            optionIds: ["opt-init-z4-1"],
            replacesObjectId: "app-z4-old",
            hasMastershipChange: true,
            informationId: "info-z4",
            rationale: "Tar över masterskapet för Betalorder"
          }
        ],
        roles: [{ id: "role-as1", personId: "person-z4", personName: "Anna Arkitekt", role: "Lösningsarkitekt", conflictDeclared: false }],
        selectedLibraryReqIds: ["SEC-001"],
        frozenBaselines: [],
        p25Review: { status: "Ej prövad" },
        documentLinks: [
          {
            id: "doc-init-1",
            title: "Behovsanalys Betalorder",
            documentKind: "Behovsanalys",
            url: "https://docs.example.org/behovsanalys-1",
            initiativeId: "a-slag-z4",
            addedBy: "Anna Arkitekt",
            addedAt: "2026-07-01T10:00:00.000Z"
          }
        ]
      };
      const savedSlag = await repos.transformation.upsertInitiative(slag);
      assert.equal(savedSlag.record.steps?.length, 1);
      assert.equal(savedSlag.record.documentLinks?.length, 1);
      assert.equal(savedSlag.record.impacts[0].informationId, "info-z4");
      assert.equal(savedSlag.record.impacts[0].hasMastershipChange, true);

      // scope_anchors must reject Applikation
      await assert.rejects(() =>
        db.query(
          `INSERT INTO initiative_scope_anchors (initiative_id, anchor_id, anchor_type) VALUES ('a-slag-z4', 'app-z4-old', 'Applikation')`
        )
      );

      // Deleting parent Kampanj with existing Slag must fail (ON DELETE RESTRICT)
      await assert.rejects(() => repos.transformation.deleteInitiative("z-kampanj-z4"));

      // Masterskap CHECK constraint: has_mastership_change = TRUE without information_id must fail
      await assert.rejects(() =>
        db.query(
          `INSERT INTO initiative_impacts (id, initiative_id, object_id, object_name, object_type, change_type, has_mastership_change, information_id)
           VALUES ('imp-bad-master', 'a-slag-z4', 'app-z4-old', 'Legacy Ledger', 'Applikation', 'Förändras', TRUE, NULL)`
        )
      );

      // ON DELETE RESTRICT on decision_option referenced by initiative_impacts
      await assert.rejects(() => db.query(`DELETE FROM decision_options WHERE id = 'opt-init-z4-1'`));

      // document_links validation: reject invalid URL scheme, reject both-null, reject both-set; allow valid decision link
      await assert.rejects(() =>
        repos.transformation.upsertDocumentLink({
          id: "doc-bad-url",
          title: "XSS-länk",
          documentKind: "Ovrigt",
          url: "javascript:alert(1)",
          initiativeId: "a-slag-z4",
          addedBy: "Anna",
          addedAt: "2026-07-01T10:00:00.000Z"
        })
      );
      await assert.rejects(() =>
        db.query(
          `INSERT INTO document_links (id, title, document_kind, url, initiative_id, decision_id, added_by)
           VALUES ('doc-bad-xor-0', 'Ingen ägare', 'Rapport', 'https://docs.example.org/r', NULL, NULL, 'Anna')`
        )
      );
      await assert.rejects(() =>
        db.query(
          `INSERT INTO document_links (id, title, document_kind, url, initiative_id, decision_id, added_by)
           VALUES ('doc-bad-xor-2', 'Dubbel ägare', 'Rapport', 'https://docs.example.org/r', 'a-slag-z4', 'dec-z4-arch', 'Anna')`
        )
      );
      const decDoc: DocumentLinkRecord = await repos.transformation.upsertDocumentLink({
        id: "doc-dec-1",
        title: "Arkitekturrapport",
        documentKind: "Rapport",
        url: "https://docs.example.org/decision-report",
        decisionId: "dec-z4-arch",
        addedBy: "Anna",
        addedAt: "2026-07-02T10:00:00.000Z"
      });
      assert.equal(decDoc.decisionId, "dec-z4-arch");
      assert.equal((await repos.transformation.listDocumentLinks({ decisionId: "dec-z4-arch" })).length, 1);

      // Requirements catalog: Redogör, weight 1..5, planDependency, CustomRequirement lifecycle status
      const libV2: RequirementLibraryVersion = {
        versionNumber: 2,
        versionLabel: "v2.0",
        publishedAt: "2026-07-01T00:00:00.000Z",
        publishedBy: "Chefsarkitekt",
        immutable: true,
        changeSummary: "Redogör & viktning",
        requirements: [
          {
            id: "AI-001",
            area: "AI & Transparens",
            title: "Beskriv modellträning",
            requirementText: "Redogör för om kunddata används till modellträning.",
            mustOrShould: "Redogör",
            weight: 4,
            planDependency: "AddOn",
            previousReqId: "SEC-001",
            deliveryForms: ["SaaS"],
            equivalents: [],
            leveransformer: ["SaaS"],
            motsvarigheter: [],
            aiScreenable: true,
            verificationEvidence: "AI-bilaga",
            aiPromptHint: "Kontrollera opt-out",
            disqualifyingIfMissing: false
          }
        ]
      };
      await repos.transformation.upsertRequirementLibraryVersion(libV2);
      const libsAfter = await repos.transformation.listRequirementLibraryVersions();
      assert.equal(libsAfter[0].requirements[0].mustOrShould, "Redogör");
      assert.equal(libsAfter[0].requirements[0].weight, 4);
      assert.equal(libsAfter[0].requirements[0].planDependency, "AddOn");

      await assert.rejects(() =>
        db.query(
          `INSERT INTO library_requirements (version_number, req_id, area, title, requirement_text, must_or_should, weight, sort_order)
           VALUES (2, 'BAD-W', 'Test', 'Ogiltig vikt', 'Text', 'Skall', 6, 1)`
        )
      );

      const customReq: CustomRequirementRecord = {
        id: "EGEN-Z4-1",
        initiativeId: "a-slag-z4",
        area: "AI & Transparens",
        title: "Eget krav",
        requirementText: "Redogör för datalokalitet.",
        mustOrShould: "Redogör",
        status: "InCatalog",
        catalogReqId: "AI-001",
        weight: 5,
        planDependency: "Included",
        deliveryForms: ["SaaS", "Egen drift"],
        leveransformer: ["SaaS", "Egen drift"],
        createdBy: "Anna",
        createdAt: "2026-07-03T10:00:00.000Z"
      };
      const savedCustom = await repos.transformation.upsertCustomRequirement(customReq);
      assert.equal(savedCustom.status, "InCatalog");
      assert.equal(savedCustom.catalogReqId, "AI-001");

      // Assessments XOR check (optionId vs reviewedObjectId)
      await assert.rejects(() =>
        db.query(
          `INSERT INTO procurements (id, initiative_id, title, type, kravurval_state, library_version_number)
           VALUES ('proc-z4-1', 'a-slag-z4', 'Intern prövning', 'Intern prövning', 'Utkast', 2)`
        )
      );
      await repos.transformation.upsertProcurement({
        id: "proc-z4-1",
        initiativeId: "a-slag-z4",
        title: "Intern prövning",
        type: "Intern prövning",
        description: "Prövning",
        createdAt: "2026-07-03T11:00:00.000Z",
        createdBy: "Anna",
        libraryVersionNumber: 2,
        kravurvalState: "Utkast",
        selectedImpactIds: ["imp-z4-master"],
        selectedCapabilityIds: ["cap-z4"],
        requirements: [],
        reviewedObjects: [
          {
            objectId: "app-z4-new",
            objectName: "Target Ledger",
            objectType: "Applikation",
            triggerReason: "P24",
            addedAt: "2026-07-03T11:00:00.000Z"
          }
        ],
        goNoGoDecision: { id: "dec-gng-z4", gateKind: "GoNoGo", title: "GoNoGo", status: "Utredning", options: [] },
        valDecision: { id: "dec-val-z4", gateKind: "Val", title: "Val", status: "Utredning", options: [] },
        events: []
      });

      const directReviewAssessment = await repos.transformation.upsertAssessment({
        id: "ass-obj-z4-1",
        procurementId: "proc-z4-1",
        decisionId: "dec-val-z4",
        optionId: "",
        reviewedObjectId: "app-z4-new",
        requirementId: "AI-001",
        varde: "Delvis",
        lage: "Föreslaget",
        nyaBelaggEfterBekraftelse: 0,
        belagg: [
          {
            id: "bel-obj-1",
            varde: "Delvis",
            kalla: "Arkitekturgenomgång",
            konfidens: "Medel",
            ursprung: "Egen prövning",
            kallklass: "Oberoende",
            registeredAt: "2026-07-03T12:00:00.000Z"
          }
        ]
      });
      assert.equal(directReviewAssessment.record.reviewedObjectId, "app-z4-new");
      assert.equal(directReviewAssessment.record.belagg.length, 1);

      // Assessments XOR rejection when both option_id and reviewed_object_id are set or both null
      await assert.rejects(() =>
        db.query(
          `INSERT INTO assessments (id, procurement_id, decision_id, option_id, reviewed_object_id, requirement_id, varde, lage)
           VALUES ('ass-bad-xor', 'proc-z4-1', 'dec-val-z4', NULL, NULL, 'AI-001', 'Okänt', 'Föreslaget')`
        )
      );

      // Step CRUD & FK ON DELETE SET NULL when board_page is deleted
      const extraStep: InitiativeStepRecord = await repos.transformation.upsertInitiativeStep({
        id: "step-z4-2",
        initiativeId: "a-slag-z4",
        sortOrder: 2,
        title: "Etapp 2: Avveckla Legacy",
        status: "Planerad",
        eaBoardPageId: "page-z4-step-1"
      });
      assert.equal(extraStep.eaBoardPageId, "page-z4-step-1");

      // Portable snapshot v2 round-trip preserves ALL Zone 4 normalized tables + reverse parent order
      const snapshot = await exportPortableSnapshot(db, { sourceInstanceId: "dev" });
      assert.equal(snapshot.tables.initiatives.length, 2);
      assert.equal(snapshot.tables.initiative_steps.length, 2);
      assert.equal(snapshot.tables.document_links.length, 2);
      assert.equal(snapshot.tables.assessment_evidences.length, 1);

      await runPendingMigrations(targetDb);
      const restoreRes = await restorePortableSnapshot(targetDb, encodeSnapshotGzip(snapshot));
      assert.equal(restoreRes.restoredTables.includes("decisions"), true);
      assert.equal(restoreRes.restoredTables.includes("initiative_steps"), true);
      assert.equal(restoreRes.restoredTables.includes("document_links"), true);
      assert.equal(restoreRes.restoredTables.includes("assessment_evidences"), true);

      const targetRepos = createRepositories(targetDb);
      const targetSlag = await targetRepos.transformation.getInitiativeById("a-slag-z4");
      assert.equal(targetSlag?.record.parentInitiativeId, "z-kampanj-z4");
      assert.equal(targetSlag?.record.steps?.length, 2);
      assert.equal(targetSlag?.record.documentLinks?.length, 1);
      assert.equal(targetSlag?.record.impacts[0].informationId, "info-z4");
      const targetAvv = await targetRepos.graph.getNodeById("avv-z4");
      assert.equal(targetAvv?.node.type === "Avvikelse" ? targetAvv.node.decisionId : undefined, "dec-z4-arch");

      // Verify board_pages DELETE sets initiative_steps.ea_board_page_id to NULL cleanly
      await db.query(`DELETE FROM board_pages WHERE id = 'page-z4-step-1'`);
      const stepsAfterPageDelete = await repos.transformation.listInitiativeSteps("a-slag-z4");
      assert.equal(stepsAfterPageDelete.every((s) => s.eaBoardPageId === undefined), true);

      const readiness = await checkDatabaseReadiness(targetDb);
      assert.equal(readiness.ready, true);
    } finally {
      await db.close();
      await targetDb.close();
    }
  });
});
