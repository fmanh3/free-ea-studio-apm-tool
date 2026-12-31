import crypto from "crypto";
import { resolveVendorDomain } from "../types/coreTypes";
import { HttpDomainError, SqlDatabase } from "../db/database";
import { createGraphRepo } from "../db/repos/graphRepo";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import {
  applyInitiativeImpactToRecord,
  collectPlannedMastershipTransitions,
  findOtherInitiativesTouchingObject
} from "./initiativesEngine";
import type { PlannedMastershipTransitionDto } from "../../../shared";
import {
  applyUpsertProcurementRequirement,
  buildP24ReviewProposalForImpactRow,
  normalizeVendorDomain
} from "./procurementEngine";
import { applyDecisionAssessmentsSubmission } from "./assessmentEngine";
import {
  buildStructuralProposalsBatch,
  type StructuralProposalRecord,
  type SubmitStructuralBatchInput
} from "./proposalsEngine";

export async function resolvePlannedMastershipTransitionsInDb(
  sqlDb: SqlDatabase
): Promise<PlannedMastershipTransitionDto[]> {
  const transRepo = createTransformationRepo(sqlDb);
  const [initEntries, decEntries] = await Promise.all([
    transRepo.listInitiatives(),
    transRepo.listDecisions()
  ]);
  const decisionsById = new Map(decEntries.map((d) => [d.record.id, d.record]));
  return collectPlannedMastershipTransitions(
    initEntries.map((i) => i.record),
    decisionsById
  );
}

export async function resolveTransformationAlsoAffectedLookup(
  txDb: SqlDatabase
): Promise<NonNullable<SubmitStructuralBatchInput["alsoAffectedLookup"]>> {
  const transRepo = createTransformationRepo(txDb);
  const initiatives = (await transRepo.listInitiatives()).map(i => i.record);
  return (objectId: string, excludeInitId: string) =>
    findOtherInitiativesTouchingObject(objectId, excludeInitId, initiatives);
}

/**
 * Modul 4: Applicerar godkända Zon 4-strukturförslag (`Paverkan`, `Krav`, `Provning`,
 * `Kandidat`, `Sondering`) inom pågående databastransaktion utan att Modul 3 behöver
 * importera transformationRepo eller Modul 4-motorer.
 */
export async function applyApprovedTransformationProposalInTx(
  txDb: SqlDatabase,
  current: StructuralProposalRecord
): Promise<{ followUpProposals: StructuralProposalRecord[] }> {
  const graphRepo = createGraphRepo(txDb);
  const transRepo = createTransformationRepo(txDb);
  const followUpProposals: StructuralProposalRecord[] = [];

  if (current.proposalKind === "Paverkan" && current.impactPayload) {
    const imp = current.impactPayload;
    const initEntry = await transRepo.getInitiativeById(imp.initiativeId);
    if (!initEntry) {
      throw new HttpDomainError(404, `Initiativ '${imp.initiativeId}' hittades inte.`);
    }
    const { updatedInitiative, row } = applyInitiativeImpactToRecord(initEntry.record, {
      objectId: imp.objectId,
      objectName: imp.objectName,
      objectType: imp.objectType,
      changeType: imp.changeType,
      changeCategories: imp.changeCategories,
      stepId: imp.stepId,
      optionIds: imp.optionIds,
      replacesObjectId: imp.replacesObjectId,
      hasMastershipChange: imp.hasMastershipChange,
      informationId: imp.informationId,
      rationale: current.rationale
    });
    await transRepo.upsertInitiative(updatedInitiative, { expectedRevision: initEntry.revision });

    // Queue P24 review proposal automatically if role changed
    const allProcs = await transRepo.listProcurements();
    const targetProc = allProcs.find(p => p.record.initiativeId === imp.initiativeId)?.record;
    const p24Item = buildP24ReviewProposalForImpactRow(imp.initiativeId, row, targetProc);
    if (p24Item) {
      const batch = buildStructuralProposalsBatch(
        {
          batchTitle: `P24 Automatisk prövning vid rollbyte (${row.objectName})`,
          agentSource: "P24 Rollbytesvakt",
          dryRun: false,
          items: [p24Item]
        },
        [],
        new Map()
      );
      followUpProposals.push(...batch.proposals);
    }
  } else if (current.proposalKind === "Krav" && current.requirementPayload) {
    const rp = current.requirementPayload;
    const allProcs = await transRepo.listProcurements();
    const procEntry = rp.procurementId
      ? allProcs.find(p => p.record.id === rp.procurementId)
      : allProcs.find(p => p.record.initiativeId === rp.initiativeId);
    if (procEntry) {
      const { procurement } = applyUpsertProcurementRequirement(procEntry.record, {
        source: rp.reqKey ? "Bibliotek" : "Manuell",
        key: rp.reqKey,
        title: rp.title,
        sheet: rp.sheet,
        area: rp.area,
        requirementText: rp.requirementText,
        typ: rp.typ,
        typMotivering: rp.typMotivering || "Godkänt ur granskningskön",
        ...(rp.weight !== undefined ? { weight: rp.weight } : {}),
        ...(rp.planDependency ? { planDependency: rp.planDependency } : {}),
        isDriver: rp.isDriver,
        acceptanceCriterion: rp.acceptanceCriterion
      });
      await transRepo.upsertProcurement(procurement, { expectedRevision: procEntry.revision });
    }
  } else if (current.proposalKind === "Provning" && current.reviewPayload) {
    const rv = current.reviewPayload;
    const allProcs = await transRepo.listProcurements();
    const procEntry = rv.procurementId
      ? allProcs.find(p => p.record.id === rv.procurementId)
      : allProcs.find(p => p.record.initiativeId === rv.initiativeId);
    if (procEntry && !procEntry.record.reviewedObjects.some(o => o.objectId === rv.objectId)) {
      const updatedProc = structuredClone(procEntry.record);
      updatedProc.reviewedObjects.push({
        objectId: rv.objectId,
        objectName: rv.objectName,
        objectType: rv.objectType,
        triggerReason: rv.triggerReason,
        addedAt: new Date().toISOString()
      });
      if (updatedProc.type !== "Intern prövning" && !updatedProc.valDecision.options.some(o => o.targetObjectId === rv.objectId)) {
        updatedProc.valDecision.options.push({
          id: `opt-rev-${rv.objectId}`,
          name: `Befintligt objekt: ${rv.objectName}`,
          deliveryForm: "Egen drift",
          targetObjectId: rv.objectId
        });
      }
      await transRepo.upsertProcurement(updatedProc, { expectedRevision: procEntry.revision });
    }
  } else if (current.proposalKind === "Kandidat" && current.candidatePayload) {
    const cp = current.candidatePayload;
    if (cp.vendorNode) await graphRepo.upsertNode(cp.vendorNode);
    if (cp.productNode) {
      await graphRepo.upsertNode(cp.productNode);
      if (cp.vendorNode) {
        await graphRepo.upsertEdge({
          id: `edge-${cp.productNode.id}-sup-${cp.vendorNode.id}`,
          sourceId: cp.productNode.id,
          targetId: cp.vendorNode.id,
          type: "SUPPLIED_BY"
        });
      }
    }
    if (cp.procurementId) {
      const procEntry = await transRepo.getProcurementById(cp.procurementId);
      if (procEntry) {
        const updatedProc = structuredClone(procEntry.record);
        updatedProc.valDecision.options.push({
          id: `opt-cand-${crypto.randomUUID().split("-")[0]}`,
          name: cp.optionName || cp.productNode?.name || cp.vendorNode?.name || "Ny kandidat",
          deliveryForm: "SaaS",
          targetObjectId: cp.productNode?.id || cp.vendorNode?.id,
          vendorId: cp.vendorNode?.id
        });
        await transRepo.upsertProcurement(updatedProc, { expectedRevision: procEntry.revision });
      }
    }
  } else if (current.proposalKind === "Sondering" && current.sonderingPayload) {
    const sp = current.sonderingPayload;
    const cleanDom = normalizeVendorDomain(sp.domain);
    const { nodes } = await graphRepo.getGraph();
    let vendor = nodes.find(
      n => n.type === "Leverantor" && normalizeVendorDomain(resolveVendorDomain(n) || "") === cleanDom
    );
    if (!vendor) {
      vendor = {
        id: `vendor-sond-${cleanDom.replace(/[^a-z0-9]/g, "").slice(0, 10)}`,
        type: "Leverantor",
        name: sp.vendorName,
        legalName: sp.legalName || sp.vendorName,
        vendorDomain: cleanDom,
        parentVendorId: sp.parentVendorId,
        infraOwnerId: sp.infraOwnerId,
        isCandidate: true,
        organisationType: "Leverantor",
        description: `Sonderad kandidatleverantör (${cleanDom}) [Kandidat].`
      };
      await graphRepo.upsertNode(vendor);
    }
    const prodId = `prod-sond-${cleanDom.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;
    await graphRepo.upsertNode({
      id: prodId,
      type: "Produkt",
      name: sp.optionName,
      vendorId: vendor.id,
      isCandidate: true,
      productCategory: "SaaS_Application",
      description: `Sonderad marknadskandidat (${cleanDom}) [Kandidat].`
    });

    const procEntry = await transRepo.getProcurementById(sp.procurementId);
    if (procEntry) {
      const updatedProc = structuredClone(procEntry.record);
      const optId = `opt-sond-${crypto.randomUUID().split("-")[0]}`;
      updatedProc.valDecision.options.push({
        id: optId,
        name: sp.optionName,
        deliveryForm: "SaaS",
        targetObjectId: prodId,
        vendorId: vendor.id
      });
      await transRepo.upsertProcurement(updatedProc, { expectedRevision: procEntry.revision });

      await transRepo.recordMarketSounding({
        id: `sond-${crypto.randomUUID().split("-")[0]}`,
        procurementId: updatedProc.id,
        decisionId: updatedProc.valDecision.id,
        optionName: sp.optionName,
        vendorName: sp.vendorName,
        legalName: sp.legalName,
        vendorDomain: cleanDom,
        parentVendorId: sp.parentVendorId,
        infraOwnerId: sp.infraOwnerId,
        status: "accepted",
        assessmentCount: sp.assessments.length
      });

      const existingAssessments = await transRepo.listAssessmentsForProcurement(updatedProc.id);
      const initiatives = (await transRepo.listInitiatives()).map(i => i.record);
      const assessmentResult = applyDecisionAssessmentsSubmission(
        updatedProc,
        updatedProc.valDecision,
        existingAssessments.map(a => a.record),
        {
          decisionOrProcId: updatedProc.id,
          procurementId: updatedProc.id,
          optionId: optId,
          actor: "Marknadssonderingsagent",
          dryRun: false,
          rows: sp.assessments.map(a => ({
            key: a.reqKey,
            value: a.value ?? a.varde,
            confirm: false,
            evidence: [
              {
                value: a.value ?? a.varde ?? "Okänt",
                source: a.source ?? a.kalla ?? "Marknadssondering",
                quote: a.quote ?? a.citat,
                url: a.url,
                confidence: a.confidence ?? a.konfidens ?? "Medel",
                origin: "Sondering",
                sourceClass: a.sourceClass ?? a.kallklass ?? "Leverantörens"
              }
            ]
          }))
        },
        initiatives
      );
      const revMap = new Map(existingAssessments.map(a => [a.record.id, a.revision]));
      for (const rec of assessmentResult.upserted) {
        await transRepo.upsertAssessment(
          rec,
          revMap.has(rec.id) ? { expectedRevision: revMap.get(rec.id) } : undefined
        );
      }
    }
  }

  return { followUpProposals };
}
