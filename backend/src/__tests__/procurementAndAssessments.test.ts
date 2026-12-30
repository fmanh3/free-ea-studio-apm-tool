import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { createPgliteDatabase, createRepositories, runPendingMigrations, seedDatabase } from "../db";
import { applyInitiativeImpactToRecord } from "../services/initiativesEngine";
import { buildStructuralProposalsBatch, submitStructuralProposalsBatchInDb } from "../services/proposalsEngine";
import {
  assertOptionScoringAllowed,
  buildP24ReviewProposalForImpactRow,
  getProcurementDetail,
  proposeRequirementsWithChecksInDb,
  recordProcurementGateDecisionInDb,
  transitionKravurvalStateInDb,
  upsertProcurementInDb,
  upsertProcurementRequirementInDb
} from "../services/procurementEngine";
import {
  buildDecisionComparisonMatrix,
  submitDecisionAssessmentsInDb
} from "../services/assessmentEngine";
import { generateProcurementRfiXlsx } from "../services/xlsxExporter";

async function createSeededTestDb() {
  const sqlDb = createPgliteDatabase(new PGlite());
  await runPendingMigrations(sqlDb);
  await seedDatabase(sqlDb);
  return sqlDb;
}

describe("Zon 4 Procurement, P23/P24, Evidence, Comparison Matrix & XLSX Export (#111–#114)", () => {
  it("enforces A14 override rationale, P23 conflict guard (409), P24 role-change trigger, and concentration warnings", async () => {
    const sqlDb = await createSeededTestDb();
    try {
      const repos = createRepositories(sqlDb);
      const graph = await repos.graph.getGraph();

      const createdProc = await upsertProcurementInDb(sqlDb, {
        initiativeId: "init-slag-1",
        title: "Testupphandling A14 & P23"
      });
      createdProc.valDecision.options.push({
        id: "opt-conf",
        name: "Jävsberört alternativ",
        deliveryForm: "Egen drift",
        conflictAffected: true
      });
      const existingEntry = await repos.transformation.getProcurementById(createdProc.id);
      const savedProc = (
        await repos.transformation.upsertProcurement(createdProc, {
          expectedRevision: existingEntry!.revision
        })
      ).record;

      // A14: Changing catalogTyp without typMotivering must throw 400
      await assert.rejects(
        () =>
          upsertProcurementRequirementInDb(sqlDb, savedProc.id, {
            title: "Krav med lättad skärpa",
            requirementText: "Skall testas",
            catalogTyp: "Skall",
            typ: "Bör",
            typMotivering: ""
          }),
        (err: unknown) => (err as { statusCode?: number }).statusCode === 400
      );

      // P23: Scoring conflicted option before independent review must throw 409
      const initiatives = (await repos.transformation.listInitiatives()).map(i => i.record);
      assert.throws(
        () => assertOptionScoringAllowed(savedProc, "opt-conf", initiatives),
        (err: unknown) => (err as { statusCode?: number }).statusCode === 409
      );

      const reviewedProc = await transitionKravurvalStateInDb(
        sqlDb,
        savedProc.id,
        "review_approve",
        "person-0",
        "Alex Exempel",
        "Oberoende godkänd"
      );
      assert.doesNotThrow(() => assertOptionScoringAllowed(reviewedProc, "opt-conf", initiatives));

      // Concentration warnings & duplicate detection on seeded proc-billing-1
      const allProcs = (await repos.transformation.listProcurements()).map(p => p.record);
      const versions = await repos.transformation.listRequirementLibraryVersions();
      const seededDet = getProcurementDetail("proc-billing-1", graph.nodes, allProcs, initiatives, versions);
      assert.ok(seededDet.concentrationWarnings.some(w => w.kind === "Koncerngemenskap"));
      assert.ok(seededDet.concentrationWarnings.some(w => w.kind === "Delad infrastrukturägare"));

      const reqProps = await proposeRequirementsWithChecksInDb(sqlDb, {
        initiativeId: "init-slag-1",
        procurementId: "proc-billing-1",
        dryRun: true,
        items: [
          { reqKey: "GDPR-001", title: "Dubblett", requirementText: "Redan i baslinjen" },
          { reqKey: "BATCH-DUP", title: "Krav X", requirementText: "A" },
          { reqKey: "BATCH-DUP", title: "Krav X igen", requirementText: "B" }
        ]
      });
      assert.ok(reqProps.duplicateWarnings.length >= 2);

      // P24 automatic role-change review proposal
      const initEntry = (await repos.transformation.getInitiativeById("init-slag-1"))!;
      const { updatedInitiative, row } = applyInitiativeImpactToRecord(initEntry.record, {
        objectId: "app-5",
        objectName: "Logistics API Router",
        objectType: "Applikation",
        changeType: "Tar över"
      });
      await repos.transformation.upsertInitiative(updatedInitiative, { expectedRevision: initEntry.revision });
      const targetProc = (await repos.transformation.getProcurementById("proc-billing-1"))?.record;
      const p24Item = buildP24ReviewProposalForImpactRow("init-slag-1", row, targetProc);
      assert.ok(p24Item);
      const batch = buildStructuralProposalsBatch({
        batchTitle: "P24 Automatisk prövning vid rollbyte",
        agentSource: "P24 Rollbytesvakt",
        dryRun: false,
        items: [p24Item!]
      });
      await submitStructuralProposalsBatchInDb(sqlDb, {
        batchTitle: batch.batchTitle,
        agentSource: "P24 Rollbytesvakt",
        dryRun: false,
        items: [p24Item!]
      });

      const pendingEntries = await repos.governance.listProposals({
        category: "structural",
        status: "pending"
      });
      assert.ok(
        pendingEntries.some(
          p =>
            p.category === "structural" &&
            p.record.proposalKind === "Provning" &&
            p.record.reviewPayload?.objectId === "app-5"
        )
      );

      // One-way candidate promotion on decision win
      const gateOut = await recordProcurementGateDecisionInDb(
        sqlDb,
        "proc-billing-1",
        "Val",
        "opt-saas-stripe",
        "Styrgrupp"
      );
      assert.ok(gateOut.promotedCandidateIds.includes("prod-cand-1"));
      const promotedNode = await repos.graph.getNodeById("prod-cand-1");
      if (!promotedNode || promotedNode.node.type !== "Produkt") assert.fail("Expected Produkt node");
      assert.equal(promotedNode.node.isCandidate, false);
    } finally {
      await sqlDb.close();
    }
  });

  it("evaluates comparison matrix with reference baseline, confirmation protection, conflicts, and valid .xlsx ZIP", async () => {
    const sqlDb = await createSeededTestDb();
    try {
      const repos = createRepositories(sqlDb);
      const { nodes } = await repos.graph.getGraph();

      // Ensure proc-billing-1 is reviewed so scoring is allowed
      await transitionKravurvalStateInDb(sqlDb, "proc-billing-1", "review_approve", "person-0", "Alex Exempel");

      const procs = (await repos.transformation.listProcurements()).map(p => p.record);
      const inits = (await repos.transformation.listInitiatives()).map(i => i.record);
      const assessments = (await repos.transformation.listAssessmentsForProcurement("proc-billing-1")).map(
        a => a.record
      );

      const matrix = buildDecisionComparisonMatrix("proc-billing-1", nodes, undefined, procs, assessments, inits);
      assert.equal(matrix.referensAlternativId, "opt-ref-mainframe");
      assert.equal(matrix.alternatives[0].id, "opt-ref-mainframe");
      assert.ok(matrix.iakttagelser.some(i => i.typ === "Evidens"));

      const gdprRow = matrix.rows.find(r => r.key === "GDPR-001")!;
      const stripeCell = gdprRow.cells.find(c => c.optionId === "opt-saas-stripe")!;
      assert.equal(stripeCell.motstridiga, true);

      // Confirmation protection: unconfirmed submission must NOT overwrite Bekräftat cell
      const saveOut = await submitDecisionAssessmentsInDb(sqlDb, {
        decisionOrProcId: "proc-billing-1",
        optionId: "opt-saas-stripe",
        actor: "Sonderingsagent",
        dryRun: false,
        rows: [
          {
            key: "FUNC-2001",
            varde: "Ej uppfyllt",
            bekrafta: false,
            belagg: [{ varde: "Ej uppfyllt", kalla: "Obekräftad källa", kallklass: "Egen" }]
          }
        ]
      });
      assert.ok(saveOut.behollnaBekraftade.includes("FUNC-2001"));

      const versions = await repos.transformation.listRequirementLibraryVersions();
      const xlsx = generateProcurementRfiXlsx("proc-billing-1", procs, inits, versions);
      assert.equal(xlsx.buffer.subarray(0, 2).toString("utf8"), "PK", "XLSX must be a valid PKZIP OpenXML archive");
      assert.ok(xlsx.buffer.length > 2000);
    } finally {
      await sqlDb.close();
    }
  });
});
