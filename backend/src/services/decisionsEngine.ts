import crypto from "crypto";
import {
  DECISION_SCOPES,
  DECISION_STATUSES,
  DELIVERY_FORMS,
  type DecisionCriterionRecord,
  type DecisionOptionObjectLink,
  type DecisionOptionRecord,
  type DecisionRecord,
  type DecisionScope,
  type DecisionStatus,
  type DeliveryForm,
  type EAObjectType
} from "../../../shared";
import {
  HttpDomainError,
  type SqlDatabase,
  bindTransactionAsDatabase
} from "../db/database";
import { createGraphRepo } from "../db/repos/graphRepo";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import type { EANode } from "../types/coreTypes";
import {
  evaluateVendorConcentrationWarnings,
  promoteDecisionOptionCandidates,
  type VendorConcentrationWarning
} from "./procurementEngine";

export interface UpsertDecisionInput {
  id?: string;
  title: string;
  question?: string;
  decisionScope?: DecisionScope;
  status?: DecisionStatus;
  decidedOptionId?: string;
  decidedBy?: string;
  decidedAt?: string;
  rationale?: string;
  capabilityIds?: string[];
  criteria?: DecisionCriterionRecord[];
  options?: Array<
    Omit<DecisionOptionRecord, "id" | "objectLinks"> & {
      id?: string;
      objectLinks?: Array<{
        objectId: string;
        objectType?: EAObjectType;
        roleNote?: string;
      }>;
    }
  >;
  initiativeIds?: string[];
  expectedRevision?: number;
}

export interface DecideOrReopenDecisionInput {
  optionId?: string | null;
  status?: DecisionStatus;
  reopen?: boolean;
  decidedBy?: string;
  rationale?: string;
  expectedRevision?: number;
}

export interface EnrichedDecisionResult {
  decision: DecisionRecord;
  revision: number;
  updatedAt: string;
  linkedInitiativeIds: string[];
  concentrationWarnings: VendorConcentrationWarning[];
}

export function validateDecisionPayload(
  input: UpsertDecisionInput,
  nodesById: ReadonlyMap<string, EANode>
): DecisionRecord {
  const title = String(input.title || "").trim();
  if (!title) {
    throw new HttpDomainError(400, "Beslutets titel får inte vara tom.");
  }

  const decisionScope: DecisionScope = input.decisionScope ?? "Architecture";
  if (!(DECISION_SCOPES as readonly string[]).includes(decisionScope)) {
    throw new HttpDomainError(400, `Ogiltigt decisionScope: '${decisionScope}'.`);
  }

  const status: DecisionStatus = input.status ?? "Utredning";
  if (!(DECISION_STATUSES as readonly string[]).includes(status)) {
    throw new HttpDomainError(400, `Ogiltig beslutsstatus: '${status}'.`);
  }

  const capabilityIds = Array.from(new Set((input.capabilityIds ?? []).filter(Boolean)));
  for (const capId of capabilityIds) {
    const node = nodesById.get(capId);
    if (!node || node.type !== "Formaga") {
      throw new HttpDomainError(
        400,
        `Ogiltigt capabilityId '${capId}': måste peka på en existerande Förmåga.`
      );
    }
  }

  const rawOptions = input.options ?? [];
  const options: DecisionOptionRecord[] = rawOptions.map((raw, idx) => {
    const optName = String(raw.name || "").trim();
    if (!optName) {
      throw new HttpDomainError(400, `Beslutsalternativ #${idx + 1} saknar namn.`);
    }

    if (raw.deliveryForm && !(DELIVERY_FORMS as readonly string[]).includes(raw.deliveryForm)) {
      throw new HttpDomainError(400, `Ogiltig leveransform '${raw.deliveryForm}' på '${optName}'.`);
    }

    if (raw.targetObjectId && !nodesById.has(raw.targetObjectId)) {
      throw new HttpDomainError(
        400,
        `Målobjekt '${raw.targetObjectId}' för alternativ '${optName}' hittades inte i grafen.`
      );
    }

    if (raw.vendorId) {
      const vendor = nodesById.get(raw.vendorId);
      if (!vendor || vendor.type !== "Leverantor") {
        throw new HttpDomainError(
          400,
          `Leverantör '${raw.vendorId}' för alternativ '${optName}' är inte en giltig Leverantor-nod.`
        );
      }
    }

    const normalizedLinks: DecisionOptionObjectLink[] = (raw.objectLinks ?? []).map((link) => {
      const obj = nodesById.get(link.objectId);
      if (!obj) {
        throw new HttpDomainError(
          400,
          `Objektlänk '${link.objectId}' i alternativ '${optName}' hittades inte i grafen.`
        );
      }
      if (link.objectType && link.objectType !== obj.type) {
        throw new HttpDomainError(
          400,
          `Objekttyp '${link.objectType}' matchar inte grafobjektet '${link.objectId}' (${obj.type}).`
        );
      }
      return {
        objectId: link.objectId,
        objectType: obj.type,
        ...(link.roleNote?.trim() ? { roleNote: link.roleNote.trim() } : {})
      };
    });

    return {
      id: raw.id?.trim() || `opt-${crypto.randomUUID().split("-")[0]}`,
      name: optName,
      ...(raw.deliveryForm ? { deliveryForm: raw.deliveryForm as DeliveryForm } : {}),
      ...(raw.summary !== undefined ? { summary: raw.summary } : {}),
      ...(raw.description !== undefined && raw.summary === undefined ? { summary: raw.description } : {}),
      ...(raw.estimatedTcoSekPerYear !== undefined ? { estimatedTcoSekPerYear: raw.estimatedTcoSekPerYear } : {}),
      ...(raw.estimatedMonths !== undefined ? { estimatedMonths: raw.estimatedMonths } : {}),
      ...(raw.targetObjectId ? { targetObjectId: raw.targetObjectId } : {}),
      ...(raw.vendorId ? { vendorId: raw.vendorId } : {}),
      ...(normalizedLinks.length > 0 ? { objectLinks: normalizedLinks } : {}),
      ...(raw.isRecommended ? { isRecommended: true } : {}),
      isApproved: false,
      ...(raw.conflictAffected ? { conflictAffected: true } : {}),
      ...(raw.isReference ? { isReference: true } : {}),
      ...(raw.bedomningar ? { bedomningar: raw.bedomningar } : {})
    };
  });

  const referenceCount = options.filter((o) => o.isReference).length;
  if (referenceCount > 1) {
    throw new HttpDomainError(
      400,
      "Högst ett alternativ per beslut får vara markerat som referensalternativ (isReference)."
    );
  }

  let decidedOptionId: string | undefined;
  let decidedBy: string | undefined;
  let decidedAt: string | undefined;

  if (status === "Beslutat") {
    const requestedOptId = input.decidedOptionId?.trim();
    if (!requestedOptId || !options.some((o) => o.id === requestedOptId)) {
      throw new HttpDomainError(
        400,
        "Ett beslut med status 'Beslutat' måste ange ett giltigt decidedOptionId bland beslutets alternativ."
      );
    }
    decidedOptionId = requestedOptId;
    decidedBy = input.decidedBy?.trim() || "Arkitekturbeslut";
    decidedAt = input.decidedAt || new Date().toISOString();
    for (const opt of options) {
      opt.isApproved = opt.id === decidedOptionId;
    }
  }

  return {
    id: input.id?.trim() || `dec-${crypto.randomUUID().split("-")[0]}`,
    title,
    question: String(input.question ?? ""),
    decisionScope,
    status,
    ...(decidedOptionId ? { decidedOptionId } : {}),
    ...(decidedBy ? { decidedBy } : {}),
    ...(decidedAt ? { decidedAt } : {}),
    ...(input.rationale?.trim() ? { rationale: input.rationale.trim() } : {}),
    ...(capabilityIds.length > 0 ? { capabilityIds } : {}),
    ...(input.criteria ? { criteria: input.criteria } : {}),
    options
  };
}

function enrichDecisionRecord(
  decision: DecisionRecord,
  revision: number,
  updatedAt: string,
  nodes: EANode[],
  linkedInitiativeIds: string[],
  documentLinks: NonNullable<DecisionRecord["documentLinks"]>
): EnrichedDecisionResult {
  const hydrated: DecisionRecord = {
    ...decision,
    linkedInitiativeIds,
    documentLinks
  };
  return {
    decision: hydrated,
    revision,
    updatedAt,
    linkedInitiativeIds,
    concentrationWarnings: evaluateVendorConcentrationWarnings(decision.options, nodes)
  };
}

export async function listEnrichedDecisionsInDb(
  sqlDb: SqlDatabase,
  filter?: { scope?: DecisionScope; initiativeId?: string }
): Promise<EnrichedDecisionResult[]> {
  const transRepo = createTransformationRepo(sqlDb);
  const graphRepo = createGraphRepo(sqlDb);

  const [decisionEntries, { nodes }, docs, initDecRows] = await Promise.all([
    transRepo.listDecisions(filter?.scope ? { decisionScope: filter.scope } : undefined),
    graphRepo.getGraph(),
    transRepo.listDocumentLinks(),
    sqlDb.query<{ decision_id: string; initiative_id: string }>(
      `SELECT decision_id, initiative_id FROM initiative_decisions ORDER BY decision_id ASC, sort_order ASC`
    )
  ]);

  const docsByDecision = new Map<string, NonNullable<DecisionRecord["documentLinks"]>>();
  for (const d of docs) {
    if (!d.decisionId) continue;
    const arr = docsByDecision.get(d.decisionId) ?? [];
    arr.push(d);
    docsByDecision.set(d.decisionId, arr);
  }

  const initsByDecision = new Map<string, string[]>();
  for (const r of initDecRows.rows) {
    const arr = initsByDecision.get(r.decision_id) ?? [];
    if (!arr.includes(r.initiative_id)) arr.push(r.initiative_id);
    initsByDecision.set(r.decision_id, arr);
  }

  const filtered = filter?.initiativeId
    ? decisionEntries.filter((e) => (initsByDecision.get(e.record.id) ?? []).includes(filter.initiativeId!))
    : decisionEntries;

  return filtered.map((e) =>
    enrichDecisionRecord(
      e.record,
      e.revision,
      e.updatedAt,
      nodes,
      initsByDecision.get(e.record.id) ?? [],
      docsByDecision.get(e.record.id) ?? []
    )
  );
}

export async function getEnrichedDecisionInDb(
  sqlDb: SqlDatabase,
  decisionId: string
): Promise<EnrichedDecisionResult | null> {
  const transRepo = createTransformationRepo(sqlDb);
  const graphRepo = createGraphRepo(sqlDb);

  const entry = await transRepo.getDecisionById(decisionId);
  if (!entry) return null;

  const [{ nodes }, docs, initDecRows] = await Promise.all([
    graphRepo.getGraph(),
    transRepo.listDocumentLinks({ decisionId }),
    sqlDb.query<{ initiative_id: string }>(
      `SELECT initiative_id FROM initiative_decisions WHERE decision_id = $1 ORDER BY sort_order ASC`,
      [decisionId]
    )
  ]);

  return enrichDecisionRecord(
    entry.record,
    entry.revision,
    entry.updatedAt,
    nodes,
    initDecRows.rows.map((r) => r.initiative_id),
    docs
  );
}

export async function upsertDecisionWithLinksInDb(
  sqlDb: SqlDatabase,
  input: UpsertDecisionInput
): Promise<EnrichedDecisionResult> {
  return sqlDb.withTransaction(async (tx) => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const graphRepo = createGraphRepo(txDb);
    const transRepo = createTransformationRepo(txDb);
    const { nodes } = await graphRepo.getGraph();
    const nodesById = new Map(nodes.map((n) => [n.id, n]));

    const validated = validateDecisionPayload(input, nodesById);
    const saved = await transRepo.upsertDecision(
      validated,
      input.expectedRevision !== undefined ? { expectedRevision: input.expectedRevision } : undefined
    );

    if (input.initiativeIds !== undefined) {
      const uniqueInitIds = Array.from(new Set(input.initiativeIds.filter(Boolean)));
      for (const initId of uniqueInitIds) {
        const init = await transRepo.getInitiativeById(initId);
        if (!init) {
          throw new HttpDomainError(400, `Länkat initiativ '${initId}' hittades inte.`);
        }
      }
      await txDb.query(`DELETE FROM initiative_decisions WHERE decision_id = $1`, [saved.record.id]);
      for (let idx = 0; idx < uniqueInitIds.length; idx += 1) {
        await txDb.query(
          `INSERT INTO initiative_decisions (initiative_id, decision_id, sort_order)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [uniqueInitIds[idx], saved.record.id, idx]
        );
      }
    }

    const [docs, initDecRows] = await Promise.all([
      transRepo.listDocumentLinks({ decisionId: saved.record.id }),
      txDb.query<{ initiative_id: string }>(
        `SELECT initiative_id FROM initiative_decisions WHERE decision_id = $1 ORDER BY sort_order ASC`,
        [saved.record.id]
      )
    ]);

    return enrichDecisionRecord(
      saved.record,
      saved.revision,
      saved.updatedAt,
      nodes,
      initDecRows.rows.map((r) => r.initiative_id),
      docs
    );
  });
}

export async function decideOrReopenDecisionInDb(
  sqlDb: SqlDatabase,
  decisionId: string,
  input: DecideOrReopenDecisionInput
): Promise<{
  decision: DecisionRecord;
  revision: number;
  promotedCandidateIds: string[];
  concentrationWarnings: VendorConcentrationWarning[];
  linkedInitiativeIds: string[];
}> {
  return sqlDb.withTransaction(async (tx) => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const transRepo = createTransformationRepo(txDb);
    const graphRepo = createGraphRepo(txDb);

    const existing = await transRepo.getDecisionById(decisionId);
    if (!existing) {
      throw new HttpDomainError(404, `Beslut '${decisionId}' hittades inte.`);
    }

    const { nodes } = await graphRepo.getGraph();
    const current = structuredClone(existing.record);
    const shouldReopen =
      Boolean(input.reopen) ||
      input.status === "Utredning" ||
      input.status === "Avbrutet" ||
      input.optionId === null;

    const promotedNodes: EANode[] = [];

    if (shouldReopen) {
      const nextStatus: DecisionStatus = input.status === "Avbrutet" ? "Avbrutet" : "Utredning";
      current.status = nextStatus;
      delete current.decidedOptionId;
      delete current.decidedBy;
      delete current.decidedAt;
      if (input.rationale?.trim()) {
        current.rationale = input.rationale.trim();
      }
      for (const opt of current.options) {
        opt.isApproved = false;
      }

      const saved = await transRepo.upsertDecision(current, {
        expectedRevision: input.expectedRevision ?? existing.revision
      });

      // Clear initiatives.selected_option_id when this decision is reopened so conditional impacts revert to Villkorad
      const optionIds = current.options.map((o) => o.id);
      if (optionIds.length > 0) {
        await txDb.query(
          `UPDATE initiatives
           SET selected_option_id = NULL,
               status = CASE WHEN status = 'Beslutad' THEN 'Utredning' ELSE status END,
               revision = revision + 1,
               updated_at = NOW()
           WHERE primary_decision_id = $1 OR selected_option_id = ANY($2::text[])`,
          [decisionId, optionIds]
        );
      } else {
        await txDb.query(
          `UPDATE initiatives
           SET selected_option_id = NULL,
               status = CASE WHEN status = 'Beslutad' THEN 'Utredning' ELSE status END,
               revision = revision + 1,
               updated_at = NOW()
           WHERE primary_decision_id = $1`,
          [decisionId]
        );
      }

      const initDecRows = await txDb.query<{ initiative_id: string }>(
        `SELECT initiative_id FROM initiative_decisions WHERE decision_id = $1 ORDER BY sort_order ASC`,
        [decisionId]
      );
      return {
        decision: saved.record,
        revision: saved.revision,
        promotedCandidateIds: [],
        concentrationWarnings: evaluateVendorConcentrationWarnings(saved.record.options, nodes),
        linkedInitiativeIds: initDecRows.rows.map((r) => r.initiative_id)
      };
    }

    const optionId = input.optionId?.trim();
    if (!optionId) {
      throw new HttpDomainError(400, "optionId krävs för att fastställa ett beslut.");
    }
    const chosenOpt = current.options.find((o) => o.id === optionId);
    if (!chosenOpt) {
      throw new HttpDomainError(400, `Alternativ '${optionId}' tillhör inte beslut '${decisionId}'.`);
    }

    const now = new Date().toISOString();
    const actor = input.decidedBy?.trim() || "Arkitekturbeslut";
    current.status = "Beslutat";
    current.decidedOptionId = chosenOpt.id;
    current.decidedBy = actor;
    current.decidedAt = now;
    if (input.rationale?.trim()) {
      current.rationale = input.rationale.trim();
    }
    for (const opt of current.options) {
      opt.isApproved = opt.id === chosenOpt.id;
    }

    promotedNodes.push(...promoteDecisionOptionCandidates(chosenOpt, nodes));
    for (const promoted of promotedNodes) {
      await graphRepo.upsertNode(promoted);
    }

    const saved = await transRepo.upsertDecision(current, {
      expectedRevision: input.expectedRevision ?? existing.revision
    });

    // Keep linked primary initiatives synchronized so selectedOptionId reflects the approved option
    await txDb.query(
      `UPDATE initiatives
       SET selected_option_id = $2,
           status = CASE WHEN status IN ('Idé', 'Utredning') THEN 'Beslutad' ELSE status END,
           revision = revision + 1,
           updated_at = NOW()
       WHERE primary_decision_id = $1`,
      [decisionId, chosenOpt.id]
    );

    const initDecRows = await txDb.query<{ initiative_id: string }>(
      `SELECT initiative_id FROM initiative_decisions WHERE decision_id = $1 ORDER BY sort_order ASC`,
      [decisionId]
    );

    return {
      decision: saved.record,
      revision: saved.revision,
      promotedCandidateIds: promotedNodes.map((n) => n.id),
      concentrationWarnings: evaluateVendorConcentrationWarnings(saved.record.options, nodes),
      linkedInitiativeIds: initDecRows.rows.map((r) => r.initiative_id)
    };
  });
}

export async function deleteDecisionInDb(sqlDb: SqlDatabase, decisionId: string): Promise<boolean> {
  return sqlDb.withTransaction(async (tx) => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const procRef = await txDb.query<{ id: string }>(
      `SELECT id FROM procurements WHERE go_no_go_decision_id = $1 OR val_decision_id = $1 LIMIT 1`,
      [decisionId]
    );
    if (procRef.rows.length > 0) {
      throw new HttpDomainError(
        409,
        `Beslut '${decisionId}' ägs av upphandling '${procRef.rows[0].id}' och kan inte tas bort separat.`
      );
    }
    return createTransformationRepo(txDb).deleteDecision(decisionId);
  });
}
