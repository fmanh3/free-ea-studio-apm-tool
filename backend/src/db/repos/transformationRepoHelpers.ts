import type {
  AssessmentEvidenceItem,
  AssessmentLage,
  AssessmentValue,
  ChangeCategory,
  CustomRequirementRecord,
  CustomRequirementStatus,
  DecisionCriterionRecord,
  DecisionOptionCriterionScore,
  DecisionOptionObjectLink,
  DecisionOptionRecord,
  DecisionRecord,
  DecisionScope,
  DecisionStatus,
  DeliveryForm,
  DocumentKind,
  DocumentLinkRecord,
  EAObjectType,
  FrozenBaselineItem,
  FrozenRequirementBaseline,
  InitiativeImpactRow,
  InitiativeLevel,
  InitiativeOption,
  InitiativeRecord,
  InitiativeRoleAssignment,
  InitiativeRoleKind,
  InitiativeStatus,
  InitiativeStepRecord,
  InitiativeStepStatus,
  KravurvalState,
  LibraryRequirement,
  MarketSoundingRecord,
  P25ReviewStatus,
  ProcurementAuditEvent,
  ProcurementDecisionGate,
  ProcurementRecord,
  ProcurementRequirementItem,
  ProcurementSheetName,
  ProcurementType,
  RequirementLibraryVersion,
  RequirementPlanDependency,
  RequirementSharpness,
  ReviewedInternalObject,
  ScenarioDecisionView,
  ScenarioRecord,
  StoredCellAssessment
} from "../../../../shared";
import {
  OptimisticLockConflictError,
  type SqlExecutor,
  toIsoTimestamp
} from "../database";
import { parseTextArray } from "./graphRepoNodes";

export interface VersionedEntity<T> {
  record: T;
  revision: number;
  updatedAt: string;
}

export type VersionedTableName =
  | "decisions"
  | "initiatives"
  | "scenarios"
  | "procurements"
  | "assessments";

export async function assertExpectedRevision(
  tx: SqlExecutor,
  table: VersionedTableName,
  id: string,
  expectedRevision?: number
): Promise<void> {
  if (expectedRevision === undefined) return;
  const existing = await tx.query<{ revision: number }>(
    `SELECT revision FROM ${table} WHERE id = $1`,
    [id]
  );
  const actual = existing.rows[0]?.revision ?? null;
  if (actual === null && expectedRevision !== 0) {
    throw new OptimisticLockConflictError(table, id, expectedRevision, null);
  }
  if (actual !== null && Number(actual) !== expectedRevision) {
    throw new OptimisticLockConflictError(table, id, expectedRevision, Number(actual));
  }
}

export function groupByKey<T, K extends string>(
  rows: readonly T[],
  keyFn: (row: T) => K
): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const row of rows) {
    const key = keyFn(row);
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return map;
}

export async function loadDecisions(
  db: SqlExecutor,
  filter?: { id?: string; decisionScope?: DecisionScope; ids?: readonly string[] }
): Promise<Array<VersionedEntity<DecisionRecord>>> {
  const decResult = filter?.id
    ? await db.query<RawDecisionRow>(
        `SELECT id, title, question, decision_scope, status, decided_option_id, decided_by,
                decided_at, rationale, revision, updated_at
         FROM decisions WHERE id = $1`,
        [filter.id]
      )
    : filter?.ids
    ? filter.ids.length === 0
      ? { rows: [] as RawDecisionRow[] }
      : await db.query<RawDecisionRow>(
          `SELECT id, title, question, decision_scope, status, decided_option_id, decided_by,
                  decided_at, rationale, revision, updated_at
           FROM decisions WHERE id = ANY($1::text[]) ORDER BY id ASC`,
          [filter.ids]
        )
    : filter?.decisionScope
    ? await db.query<RawDecisionRow>(
        `SELECT id, title, question, decision_scope, status, decided_option_id, decided_by,
                decided_at, rationale, revision, updated_at
         FROM decisions WHERE decision_scope = $1 ORDER BY id ASC`,
        [filter.decisionScope]
      )
    : await db.query<RawDecisionRow>(
        `SELECT id, title, question, decision_scope, status, decided_option_id, decided_by,
                decided_at, rationale, revision, updated_at
         FROM decisions ORDER BY id ASC`
      );

  if (decResult.rows.length === 0) return [];
  const decIds = decResult.rows.map((r) => r.id);

  const [optRes, objLinkRes, capRes, critRes, scoreRes] = await Promise.all([
    db.query<RawDecisionOptionRow>(
      `SELECT id, decision_id, name, delivery_form, summary, estimated_tco_sek_per_year,
              estimated_months, vendor_id, target_object_id, is_recommended, is_approved,
              conflict_affected, is_reference, sort_order
       FROM decision_options
       WHERE decision_id = ANY($1::text[])
       ORDER BY decision_id ASC, sort_order ASC, id ASC`,
      [decIds]
    ),
    db.query<RawOptionObjectRow>(
      `SELECT doo.option_id, doo.object_id, doo.object_type, doo.role_note
       FROM decision_option_objects doo
       JOIN decision_options dopt ON dopt.id = doo.option_id
       WHERE dopt.decision_id = ANY($1::text[])
       ORDER BY doo.option_id ASC, doo.sort_order ASC, doo.object_id ASC`,
      [decIds]
    ),
    db.query<{ decision_id: string; capability_id: string }>(
      `SELECT decision_id, capability_id
       FROM decision_capabilities
       WHERE decision_id = ANY($1::text[])
       ORDER BY decision_id ASC, capability_id ASC`,
      [decIds]
    ),
    db.query<{ decision_id: string; criterion_key: string; name: string }>(
      `SELECT decision_id, criterion_key, name
       FROM decision_criteria
       WHERE decision_id = ANY($1::text[])
       ORDER BY decision_id ASC, sort_order ASC, criterion_key ASC`,
      [decIds]
    ),
    db.query<{ option_id: string; criterion_key: string; score: number; rationale: string }>(
      `SELECT option_id, criterion_key, score, rationale
       FROM decision_option_scores
       WHERE decision_id = ANY($1::text[])
       ORDER BY option_id ASC, criterion_key ASC`,
      [decIds]
    )
  ]);

  const linksByOpt = groupByKey(objLinkRes.rows, (r) => r.option_id);
  const scoresByOpt = groupByKey(scoreRes.rows, (r) => r.option_id);
  const optsByDec = groupByKey(optRes.rows, (r) => r.decision_id);
  const capsByDec = groupByKey(capRes.rows, (r) => r.decision_id);
  const critsByDec = groupByKey(critRes.rows, (r) => r.decision_id);

  return decResult.rows.map((row) => {
    const rawOpts = optsByDec.get(row.id) ?? [];
    const options: DecisionOptionRecord[] = rawOpts.map((opt) => {
      const links = (linksByOpt.get(opt.id) ?? []).map<DecisionOptionObjectLink>((l) => {
        const item: DecisionOptionObjectLink = {
          objectId: l.object_id,
          objectType: l.object_type as EAObjectType
        };
        if (l.role_note !== null) item.roleNote = l.role_note;
        return item;
      });
      const scores = (scoresByOpt.get(opt.id) ?? []).map<DecisionOptionCriterionScore>((s) => ({
        criterionKey: s.criterion_key,
        score: Number(s.score),
        motivering: s.rationale
      }));
      const out: DecisionOptionRecord = {
        id: opt.id,
        name: opt.name
      };
      if (opt.delivery_form !== null) out.deliveryForm = opt.delivery_form as DeliveryForm;
      if (opt.summary) {
        out.summary = opt.summary;
        out.description = opt.summary;
      }
      if (opt.estimated_tco_sek_per_year !== null) {
        out.estimatedTcoSekPerYear = Number(opt.estimated_tco_sek_per_year);
      }
      if (opt.estimated_months !== null) out.estimatedMonths = Number(opt.estimated_months);
      if (opt.target_object_id !== null) out.targetObjectId = opt.target_object_id;
      if (opt.vendor_id !== null) out.vendorId = opt.vendor_id;
      if (links.length > 0) out.objectLinks = links;
      if (opt.is_recommended) out.isRecommended = true;
      if (opt.is_approved) out.isApproved = true;
      if (opt.conflict_affected) out.conflictAffected = true;
      if (opt.is_reference) out.isReference = true;
      if (scores.length > 0) out.bedomningar = scores;
      return out;
    });

    const caps = (capsByDec.get(row.id) ?? []).map((c) => c.capability_id);
    const crits: DecisionCriterionRecord[] = (critsByDec.get(row.id) ?? []).map((c) => ({
      key: c.criterion_key,
      name: c.name
    }));

    const rec: DecisionRecord = {
      id: row.id,
      title: row.title,
      question: row.question,
      decisionScope: row.decision_scope as DecisionScope,
      status: row.status as DecisionStatus,
      options
    };
    if (row.decided_option_id !== null) rec.decidedOptionId = row.decided_option_id;
    if (row.decided_by !== null) rec.decidedBy = row.decided_by;
    if (row.decided_at !== null) rec.decidedAt = toIsoTimestamp(row.decided_at);
    if (row.rationale !== null) rec.rationale = row.rationale;
    if (caps.length > 0) rec.capabilityIds = caps;
    if (crits.length > 0) rec.criteria = crits;

    return {
      record: rec,
      revision: Number(row.revision),
      updatedAt: toIsoTimestamp(row.updated_at)
    };
  });
}

export async function upsertDecisionInTx(
  tx: SqlExecutor,
  decision: DecisionRecord,
  options?: { expectedRevision?: number; deferOptionPrune?: boolean }
): Promise<{ revision: number; updatedAt: string; optionIds: string[] }> {
  await assertExpectedRevision(tx, "decisions", decision.id, options?.expectedRevision);

  const saved = await tx.query<{ revision: number; updated_at: unknown }>(
    `INSERT INTO decisions (
       id, title, question, decision_scope, status, decided_option_id, decided_by, decided_at, rationale, revision, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, 1, NOW())
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       question = EXCLUDED.question,
       decision_scope = EXCLUDED.decision_scope,
       status = EXCLUDED.status,
       decided_option_id = EXCLUDED.decided_option_id,
       decided_by = EXCLUDED.decided_by,
       decided_at = EXCLUDED.decided_at,
       rationale = EXCLUDED.rationale,
       revision = decisions.revision + 1,
       updated_at = NOW()
     RETURNING revision, updated_at`,
    [
      decision.id,
      decision.title,
      decision.question,
      decision.decisionScope,
      decision.status,
      decision.decidedOptionId ?? null,
      decision.decidedBy ?? null,
      decision.decidedAt ?? null,
      decision.rationale ?? null
    ]
  );

  // Resolve targetObjectId object types if objectLinks aren't explicitly provided
  const targetObjectIds = Array.from(
    new Set(
      decision.options
        .map((o) => o.targetObjectId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const objectTypesById = new Map<string, EAObjectType>();
  if (targetObjectIds.length > 0) {
    const objRes = await tx.query<{ id: string; object_type: EAObjectType }>(
      `SELECT id, object_type FROM ea_objects WHERE id = ANY($1::text[])`,
      [targetObjectIds]
    );
    for (const r of objRes.rows) objectTypesById.set(r.id, r.object_type);
  }

  const keptOptionIds: string[] = [];
  for (let idx = 0; idx < decision.options.length; idx += 1) {
    const opt = decision.options[idx];
    keptOptionIds.push(opt.id);
    const summaryText = opt.summary ?? opt.description ?? "";
    const approved = Boolean(opt.isApproved || (decision.decidedOptionId && decision.decidedOptionId === opt.id));

    await tx.query(
      `INSERT INTO decision_options (
         id, decision_id, name, delivery_form, summary, estimated_tco_sek_per_year,
         estimated_months, vendor_id, target_object_id, is_recommended, is_approved,
         conflict_affected, is_reference, sort_order
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO UPDATE SET
         decision_id = EXCLUDED.decision_id,
         name = EXCLUDED.name,
         delivery_form = EXCLUDED.delivery_form,
         summary = EXCLUDED.summary,
         estimated_tco_sek_per_year = EXCLUDED.estimated_tco_sek_per_year,
         estimated_months = EXCLUDED.estimated_months,
         vendor_id = EXCLUDED.vendor_id,
         target_object_id = EXCLUDED.target_object_id,
         is_recommended = EXCLUDED.is_recommended,
         is_approved = EXCLUDED.is_approved,
         conflict_affected = EXCLUDED.conflict_affected,
         is_reference = EXCLUDED.is_reference,
         sort_order = EXCLUDED.sort_order`,
      [
        opt.id,
        decision.id,
        opt.name,
        opt.deliveryForm ?? null,
        summaryText,
        opt.estimatedTcoSekPerYear ?? null,
        opt.estimatedMonths ?? null,
        opt.vendorId ?? null,
        opt.targetObjectId ?? null,
        Boolean(opt.isRecommended),
        approved,
        Boolean(opt.conflictAffected),
        Boolean(opt.isReference),
        idx
      ]
    );

    await tx.query(`DELETE FROM decision_option_objects WHERE option_id = $1`, [opt.id]);
    const linksToWrite: DecisionOptionObjectLink[] =
      opt.objectLinks && opt.objectLinks.length > 0
        ? opt.objectLinks
        : opt.targetObjectId && objectTypesById.has(opt.targetObjectId)
        ? [{ objectId: opt.targetObjectId, objectType: objectTypesById.get(opt.targetObjectId)! }]
        : [];
    for (let lIdx = 0; lIdx < linksToWrite.length; lIdx += 1) {
      const link = linksToWrite[lIdx];
      await tx.query(
        `INSERT INTO decision_option_objects (option_id, object_id, object_type, role_note, sort_order)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (option_id, object_id) DO UPDATE SET
           object_type = EXCLUDED.object_type,
           role_note = EXCLUDED.role_note,
           sort_order = EXCLUDED.sort_order`,
        [opt.id, link.objectId, link.objectType, link.roleNote ?? null, lIdx]
      );
    }
  }

  await tx.query(`DELETE FROM decision_capabilities WHERE decision_id = $1`, [decision.id]);
  for (const capId of decision.capabilityIds ?? []) {
    await tx.query(
      `INSERT INTO decision_capabilities (decision_id, capability_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [decision.id, capId]
    );
  }

  // Re-sync criteria & option scores
  await tx.query(`DELETE FROM decision_option_scores WHERE decision_id = $1`, [decision.id]);
  await tx.query(`DELETE FROM decision_criteria WHERE decision_id = $1`, [decision.id]);
  const validCriterionKeys = new Set<string>();
  const criteria = decision.criteria ?? [];
  for (let cIdx = 0; cIdx < criteria.length; cIdx += 1) {
    const crit = criteria[cIdx];
    validCriterionKeys.add(crit.key);
    await tx.query(
      `INSERT INTO decision_criteria (decision_id, criterion_key, name, sort_order)
       VALUES ($1, $2, $3, $4)`,
      [decision.id, crit.key, crit.name, cIdx]
    );
  }
  for (const opt of decision.options) {
    for (const s of opt.bedomningar ?? []) {
      if (!validCriterionKeys.has(s.criterionKey)) continue;
      await tx.query(
        `INSERT INTO decision_option_scores (option_id, decision_id, criterion_key, score, rationale)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (option_id, criterion_key) DO UPDATE SET
           score = EXCLUDED.score,
           rationale = EXCLUDED.rationale`,
        [opt.id, decision.id, s.criterionKey, Math.trunc(s.score), s.motivering ?? ""]
      );
    }
  }

  if (!options?.deferOptionPrune) {
    await pruneRemovedDecisionOptions(tx, decision.id, keptOptionIds);
  }

  return {
    revision: Number(saved.rows[0].revision),
    updatedAt: toIsoTimestamp(saved.rows[0].updated_at),
    optionIds: keptOptionIds
  };
}

export async function pruneRemovedDecisionOptions(
  tx: SqlExecutor,
  decisionId: string,
  keptOptionIds: readonly string[]
): Promise<void> {
  if (keptOptionIds.length === 0) {
    await tx.query(`DELETE FROM decision_options WHERE decision_id = $1`, [decisionId]);
  } else {
    await tx.query(
      `DELETE FROM decision_options WHERE decision_id = $1 AND NOT (id = ANY($2::text[]))`,
      [decisionId, keptOptionIds]
    );
  }
}

export function hydrateDocumentLinkRow(row: RawDocumentLinkRow): DocumentLinkRecord {
  const link: DocumentLinkRecord = {
    id: row.id,
    title: row.title,
    documentKind: row.document_kind as DocumentKind,
    url: row.url,
    addedBy: row.added_by,
    addedAt: toIsoTimestamp(row.added_at)
  };
  if (row.initiative_id !== null) link.initiativeId = row.initiative_id;
  if (row.decision_id !== null) link.decisionId = row.decision_id;
  return link;
}

export function hydrateStepRow(row: RawInitiativeStepRow): InitiativeStepRecord {
  const step: InitiativeStepRecord = {
    id: row.id,
    initiativeId: row.initiative_id,
    sortOrder: Number(row.sort_order),
    title: row.title,
    status: row.status as InitiativeStepStatus
  };
  if (row.description) step.description = row.description;
  if (row.start_date !== null) step.startDate = row.start_date;
  if (row.target_date !== null) step.targetDate = row.target_date;
  if (row.ea_board_page_id !== null) step.eaBoardPageId = row.ea_board_page_id;
  return step;
}

export function hydrateImpactRow(
  row: RawImpactRow,
  categoriesByImpact: Map<string, string[]>,
  optionsByImpact: Map<string, string[]>
): InitiativeImpactRow {
  const cats = (categoriesByImpact.get(row.id) ?? []) as ChangeCategory[];
  const optIds = [...(optionsByImpact.get(row.id) ?? [])];
  if (optIds.length === 0 && row.option_id !== null) {
    optIds.push(row.option_id);
  }
  const out: InitiativeImpactRow = {
    id: row.id,
    objectId: row.object_id,
    objectName: row.object_name,
    objectType: row.object_type,
    changeType: row.change_type as InitiativeImpactRow["changeType"],
    changeCategories: cats
  };
  if (row.step_id !== null) out.stepId = row.step_id;
  if (row.option_id !== null) out.optionId = row.option_id;
  else if (optIds.length > 0) out.optionId = optIds[0];
  if (optIds.length > 0) out.optionIds = optIds;
  if (row.replaces_object_id !== null) out.replacesObjectId = row.replaces_object_id;
  if (row.has_mastership_change) out.hasMastershipChange = true;
  if (row.information_id !== null) out.informationId = row.information_id;
  if (row.rationale !== null) out.rationale = row.rationale;
  return out;
}

export function hydrateCustomReqRow(row: RawCustomReqRow): CustomRequirementRecord {
  const forms = (parseTextArray(row.delivery_forms) ?? []) as DeliveryForm[];
  const out: CustomRequirementRecord = {
    id: row.id,
    area: row.area,
    title: row.title,
    requirementText: row.requirement_text,
    mustOrShould: row.must_or_should as RequirementSharpness,
    status: (row.status ?? "Local") as CustomRequirementStatus,
    deliveryForms: forms,
    leveransformer: forms,
    createdBy: row.created_by,
    createdAt: toIsoTimestamp(row.created_at)
  };
  if (row.initiative_id !== null) out.initiativeId = row.initiative_id;
  if (row.catalog_req_id !== null) out.catalogReqId = row.catalog_req_id;
  if (row.weight !== null) out.weight = Number(row.weight) as 1 | 2 | 3 | 4 | 5;
  if (row.plan_dependency !== null) out.planDependency = row.plan_dependency as RequirementPlanDependency;
  return out;
}

export function hydrateLibraryRequirementRow(row: RawLibReqRow): LibraryRequirement {
  const forms = (parseTextArray(row.delivery_forms) ?? []) as DeliveryForm[];
  const equivs = parseTextArray(row.equivalents) ?? [];
  const out: LibraryRequirement = {
    id: row.req_id,
    area: row.area,
    title: row.title,
    requirementText: row.requirement_text,
    mustOrShould: row.must_or_should as RequirementSharpness,
    deliveryForms: forms,
    equivalents: equivs,
    leveransformer: forms,
    motsvarigheter: equivs,
    aiScreenable: Boolean(row.ai_screenable),
    verificationEvidence: row.verification_evidence,
    aiPromptHint: row.ai_prompt_hint,
    disqualifyingIfMissing: Boolean(row.disqualifying_if_missing)
  };
  if (row.weight !== null) out.weight = Number(row.weight) as 1 | 2 | 3 | 4 | 5;
  if (row.plan_dependency !== null) out.planDependency = row.plan_dependency as RequirementPlanDependency;
  if (row.previous_req_id !== null) out.previousReqId = row.previous_req_id;
  return out;
}

export function hydrateSoundingRow(row: RawSoundingRow): MarketSoundingRecord {
  const rec: MarketSoundingRecord = {
    id: row.id,
    procurementId: row.procurement_id,
    optionName: row.option_name,
    vendorName: row.vendor_name,
    status: row.status,
    createdAt: toIsoTimestamp(row.created_at)
  };
  if (row.decision_id !== null) rec.decisionId = row.decision_id;
  if (row.legal_name !== null) rec.legalName = row.legal_name;
  if (row.vendor_domain !== null) rec.vendorDomain = row.vendor_domain;
  if (row.parent_vendor_id !== null) rec.parentVendorId = row.parent_vendor_id;
  if (row.infra_owner_id !== null) rec.infraOwnerId = row.infra_owner_id;
  if (row.note !== null) rec.note = row.note;
  if (row.source_url !== null) rec.sourceUrl = row.source_url;
  if (Number(row.assessment_count) > 0) rec.assessmentCount = Number(row.assessment_count);
  return rec;
}

export function buildGateFromDecision(
  decision: DecisionRecord | undefined,
  fallbackId: string,
  gateKind: "GoNoGo" | "Val",
  fallbackTitle: string
): ProcurementDecisionGate {
  if (!decision) {
    return {
      id: fallbackId,
      gateKind,
      title: fallbackTitle,
      status: "Utredning",
      options: []
    };
  }
  const gate: ProcurementDecisionGate = {
    id: decision.id,
    gateKind,
    title: decision.title,
    status: decision.status,
    options: decision.options
  };
  if (decision.decidedOptionId !== undefined) gate.selectedOptionId = decision.decidedOptionId;
  if (decision.decidedBy !== undefined) gate.decidedBy = decision.decidedBy;
  if (decision.decidedAt !== undefined) gate.decidedAt = decision.decidedAt;
  return gate;
}

export function hydrateProcurementRequirement(row: RawProcReqRow): ProcurementRequirementItem {
  const typ = row.typ as ProcurementRequirementItem["typ"];
  const catalogTyp = (row.catalog_typ ?? undefined) as ProcurementRequirementItem["catalogTyp"];
  const item: ProcurementRequirementItem = {
    id: row.id,
    source: row.source as ProcurementRequirementItem["source"],
    title: row.title,
    sheet: row.sheet as ProcurementSheetName,
    area: row.area,
    requirementText: row.requirement_text,
    requirementType: typ,
    typeChanged: Boolean(row.typ_changed),
    typ,
    typChanged: Boolean(row.typ_changed),
    isDriver: Boolean(row.is_driver)
  };
  if (row.req_key !== null) item.key = row.req_key;
  if (catalogTyp !== undefined) {
    item.catalogType = catalogTyp;
    item.catalogTyp = catalogTyp;
  }
  if (row.typ_motivering !== null) {
    item.typeOverrideRationale = row.typ_motivering;
    item.typMotivering = row.typ_motivering;
  }
  if (row.comment_text !== null) item.comment = row.comment_text;
  if (row.acceptance_criterion !== null) item.acceptanceCriterion = row.acceptance_criterion;
  return item;
}

export function hydrateScenarioDecisionView(dec: DecisionRecord): ScenarioDecisionView {
  return {
    id: dec.id,
    title: dec.title,
    question: dec.question,
    status: dec.status,
    criteria: dec.criteria ?? [],
    alternatives: dec.options.map((opt) => ({
      id: opt.id,
      name: opt.name,
      description: opt.summary ?? opt.description ?? "",
      isRecommended: Boolean(opt.isRecommended),
      isApproved: Boolean(opt.isApproved || (dec.decidedOptionId && dec.decidedOptionId === opt.id)),
      ...(opt.deliveryForm ? { deliveryForm: opt.deliveryForm } : {}),
      ...(opt.vendorId ? { vendorId: opt.vendorId } : {}),
      ...(opt.targetObjectId ? { targetObjectId: opt.targetObjectId } : {}),
      bedomningar: opt.bedomningar ?? []
    }))
  };
}

export interface RawDecisionRow extends Record<string, unknown> {
  id: string;
  title: string;
  question: string;
  decision_scope: string;
  status: string;
  decided_option_id: string | null;
  decided_by: string | null;
  decided_at: unknown;
  rationale: string | null;
  revision: number;
  updated_at: unknown;
}

export interface RawDecisionOptionRow extends Record<string, unknown> {
  id: string;
  decision_id: string;
  name: string;
  delivery_form: string | null;
  summary: string;
  estimated_tco_sek_per_year: number | null;
  estimated_months: number | null;
  vendor_id: string | null;
  target_object_id: string | null;
  is_recommended: boolean;
  is_approved: boolean;
  conflict_affected: boolean;
  is_reference: boolean;
  sort_order: number;
}

export interface RawOptionObjectRow extends Record<string, unknown> {
  option_id: string;
  object_id: string;
  object_type: string;
  role_note: string | null;
}

export interface RawScenarioRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  background: string;
  status: string;
  revision: number;
  updated_at: unknown;
}

export interface RawInitiativeRow extends Record<string, unknown> {
  id: string;
  name: string;
  level: string;
  parent_initiative_id: string | null;
  description: string;
  effect_goals: string;
  status: string;
  start_quarter: string | null;
  end_quarter: string | null;
  owner_team_id: string | null;
  primary_decision_id: string | null;
  selected_option_id: string | null;
  p25_status: string;
  p25_reviewer_person_id: string | null;
  p25_reviewer_name: string | null;
  p25_decided_at: unknown;
  p25_comment: string | null;
  revision: number;
  updated_at: unknown;
}

export interface RawInitiativeStepRow extends Record<string, unknown> {
  id: string;
  initiative_id: string;
  sort_order: number;
  title: string;
  description: string;
  status: string;
  start_date: string | null;
  target_date: string | null;
  ea_board_page_id: string | null;
}

export interface RawImpactRow extends Record<string, unknown> {
  id: string;
  initiative_id: string;
  step_id: string | null;
  option_id: string | null;
  object_id: string;
  object_name: string;
  object_type: string;
  change_type: string;
  replaces_object_id: string | null;
  has_mastership_change: boolean;
  information_id: string | null;
  rationale: string | null;
}

export interface RawDocumentLinkRow extends Record<string, unknown> {
  id: string;
  title: string;
  document_kind: string;
  url: string;
  initiative_id: string | null;
  decision_id: string | null;
  added_by: string;
  added_at: unknown;
}

export interface RawLibVersionRow extends Record<string, unknown> {
  version_number: number;
  version_label: string;
  published_at: unknown;
  published_by: string;
  change_summary: string;
}

export interface RawLibReqRow extends Record<string, unknown> {
  version_number: number;
  req_id: string;
  area: string;
  title: string;
  requirement_text: string;
  must_or_should: string;
  weight: number | null;
  plan_dependency: string | null;
  previous_req_id: string | null;
  delivery_forms: unknown;
  equivalents: unknown;
  ai_screenable: boolean;
  verification_evidence: string;
  ai_prompt_hint: string;
  disqualifying_if_missing: boolean;
}

export interface RawCustomReqRow extends Record<string, unknown> {
  id: string;
  initiative_id: string | null;
  area: string;
  title: string;
  requirement_text: string;
  must_or_should: string;
  status: string;
  catalog_req_id: string | null;
  weight: number | null;
  plan_dependency: string | null;
  delivery_forms: unknown;
  created_by: string;
  created_at: unknown;
}

export interface RawProcurementRow extends Record<string, unknown> {
  id: string;
  initiative_id: string;
  title: string;
  type: string;
  description: string;
  created_at: unknown;
  created_by: string;
  library_version_number: number;
  stayed_at_version_before: number | null;
  version_decision_rationale: string | null;
  kravurval_state: string;
  frozen_at: unknown;
  frozen_by: string | null;
  reviewed_at: unknown;
  reviewed_by: string | null;
  go_no_go_decision_id: string | null;
  val_decision_id: string | null;
  revision: number;
  updated_at: unknown;
}

export interface RawProcReqRow extends Record<string, unknown> {
  id: string;
  procurement_id: string;
  source: string;
  req_key: string | null;
  title: string;
  sheet: string;
  area: string;
  requirement_text: string;
  catalog_typ: string | null;
  typ: string;
  typ_changed: boolean;
  typ_motivering: string | null;
  comment_text: string | null;
  is_driver: boolean;
  acceptance_criterion: string | null;
}

export interface RawSoundingRow extends Record<string, unknown> {
  id: string;
  procurement_id: string;
  decision_id: string | null;
  option_name: string;
  vendor_name: string;
  legal_name: string | null;
  vendor_domain: string | null;
  parent_vendor_id: string | null;
  infra_owner_id: string | null;
  status: string;
  note: string | null;
  source_url: string | null;
  assessment_count: number;
  created_at: unknown;
}

export interface RawAssessmentRow extends Record<string, unknown> {
  id: string;
  procurement_id: string;
  decision_id: string | null;
  option_id: string | null;
  reviewed_object_id: string | null;
  requirement_id: string;
  varde: string;
  lage: string;
  atgard: string | null;
  motivering: string | null;
  bedomd_av: string | null;
  bedomd_at: unknown;
  bekraftad_av: string | null;
  bekraftad_at: unknown;
  nya_belagg_efter_bekraftelse: number;
  revision: number;
  updated_at: unknown;
}

export interface RawEvidenceRow extends Record<string, unknown> {
  id: string;
  assessment_id: string;
  varde: string;
  kalla: string;
  citat: string | null;
  url: string | null;
  datum: string | null;
  konfidens: string;
  ursprung: string;
  kallklass: string;
  registered_at: unknown;
}

export function hydrateInitiativeBase(
  row: RawInitiativeRow,
  primaryDec: DecisionRecord | undefined,
  anchorIds: string[],
  decIds: string[],
  steps: InitiativeStepRecord[],
  impacts: InitiativeImpactRow[],
  roles: InitiativeRoleAssignment[],
  libReqs: string[],
  frozenBaselines: FrozenRequirementBaseline[],
  docLinks: DocumentLinkRecord[]
): InitiativeRecord {
  const options: InitiativeOption[] = (primaryDec?.options ?? []).map((opt) => ({
    id: opt.id,
    name: opt.name,
    deliveryForm: opt.deliveryForm ?? "SaaS",
    summary: opt.summary ?? opt.description ?? "",
    estimatedTcoSekPerYear: opt.estimatedTcoSekPerYear ?? 0,
    estimatedMonths: opt.estimatedMonths ?? 0,
    ...(opt.isRecommended ? { isRecommended: true } : {})
  }));

  const rec: InitiativeRecord = {
    id: row.id,
    name: row.name,
    level: row.level as InitiativeLevel,
    description: row.description,
    status: row.status as InitiativeStatus,
    scopeAnchorIds: anchorIds,
    options,
    impacts,
    roles,
    selectedLibraryReqIds: libReqs,
    frozenBaselines,
    p25Review: {
      status: row.p25_status as P25ReviewStatus,
      ...(row.p25_reviewer_person_id !== null ? { reviewerPersonId: row.p25_reviewer_person_id } : {}),
      ...(row.p25_reviewer_name !== null ? { reviewerName: row.p25_reviewer_name } : {}),
      ...(row.p25_decided_at !== null ? { decidedAt: toIsoTimestamp(row.p25_decided_at) } : {}),
      ...(row.p25_comment !== null ? { comment: row.p25_comment } : {})
    }
  };
  if (row.parent_initiative_id !== null) rec.parentInitiativeId = row.parent_initiative_id;
  if (row.effect_goals) rec.effectGoals = row.effect_goals;
  if (row.start_quarter !== null) rec.startQuarter = row.start_quarter;
  if (row.end_quarter !== null) rec.endQuarter = row.end_quarter;
  if (row.owner_team_id !== null) rec.ownerTeamId = row.owner_team_id;
  if (row.primary_decision_id !== null) rec.primaryDecisionId = row.primary_decision_id;
  if (decIds.length > 0) rec.decisionIds = decIds;
  if (row.selected_option_id !== null) rec.selectedOptionId = row.selected_option_id;
  if (steps.length > 0) rec.steps = steps;
  if (docLinks.length > 0) rec.documentLinks = docLinks;
  return rec;
}

export function hydrateProcurementBase(
  row: RawProcurementRow,
  selectedImpactIds: string[],
  selectedCapabilityIds: string[],
  requirements: ProcurementRequirementItem[],
  reviewedObjects: ReviewedInternalObject[],
  goNoGoDec: DecisionRecord | undefined,
  valDec: DecisionRecord | undefined,
  events: ProcurementAuditEvent[]
): ProcurementRecord {
  const rec: ProcurementRecord = {
    id: row.id,
    initiativeId: row.initiative_id,
    title: row.title,
    type: row.type as ProcurementType,
    description: row.description,
    createdAt: toIsoTimestamp(row.created_at),
    createdBy: row.created_by,
    libraryVersionNumber: Number(row.library_version_number),
    kravurvalState: row.kravurval_state as KravurvalState,
    selectedImpactIds,
    selectedCapabilityIds,
    requirements,
    reviewedObjects,
    goNoGoDecision: buildGateFromDecision(
      goNoGoDec,
      row.go_no_go_decision_id ?? `dec-gng-${row.id}`,
      "GoNoGo",
      "Beslut 1 (Go/No-Go)"
    ),
    valDecision: buildGateFromDecision(
      valDec,
      row.val_decision_id ?? `dec-val-${row.id}`,
      "Val",
      "Beslut 2 (Val)"
    ),
    events
  };
  if (row.stayed_at_version_before !== null) {
    rec.stayedAtVersionBefore = Number(row.stayed_at_version_before);
  }
  if (row.version_decision_rationale !== null) {
    rec.versionDecisionRationale = row.version_decision_rationale;
  }
  if (row.frozen_at !== null) rec.frozenAt = toIsoTimestamp(row.frozen_at);
  if (row.frozen_by !== null) rec.frozenBy = row.frozen_by;
  if (row.reviewed_at !== null) rec.reviewedAt = toIsoTimestamp(row.reviewed_at);
  if (row.reviewed_by !== null) rec.reviewedBy = row.reviewed_by;
  return rec;
}

export function hydrateAssessmentRow(
  row: RawAssessmentRow,
  evidences: AssessmentEvidenceItem[]
): VersionedEntity<StoredCellAssessment> {
  const rec: StoredCellAssessment = {
    id: row.id,
    procurementId: row.procurement_id,
    decisionId: row.decision_id ?? "",
    optionId: row.option_id ?? "",
    requirementId: row.requirement_id,
    varde: row.varde as AssessmentValue,
    lage: row.lage as AssessmentLage,
    nyaBelaggEfterBekraftelse: Number(row.nya_belagg_efter_bekraftelse ?? 0),
    belagg: evidences
  };
  if (row.reviewed_object_id !== null) rec.reviewedObjectId = row.reviewed_object_id;
  if (row.atgard !== null) rec.atgard = row.atgard as StoredCellAssessment["atgard"];
  if (row.motivering !== null) rec.motivering = row.motivering;
  if (row.bedomd_av !== null) rec.bedomdAv = row.bedomd_av;
  if (row.bedomd_at !== null) rec.bedomdAt = toIsoTimestamp(row.bedomd_at);
  if (row.bekraftad_av !== null) rec.bekraftadAv = row.bekraftad_av;
  if (row.bekraftad_at !== null) rec.bekraftadAt = toIsoTimestamp(row.bekraftad_at);
  return {
    record: rec,
    revision: Number(row.revision),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

export type HydratedFrozenBaselineItem = FrozenBaselineItem;
export type HydratedRoleKind = InitiativeRoleKind;
