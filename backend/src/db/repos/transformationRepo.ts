import type {
  AssessmentEvidenceItem,
  CustomRequirementRecord,
  DecisionRecord,
  DecisionScope,
  DocumentLinkRecord,
  FrozenBaselineItem,
  FrozenRequirementBaseline,
  InitiativeImpactRow,
  InitiativeRecord,
  InitiativeRoleAssignment,
  InitiativeRoleKind,
  InitiativeStepRecord,
  MarketSoundingRecord,
  ProcurementAuditEvent,
  ProcurementRecord,
  RequirementLibraryVersion,
  RequirementSharpness,
  ReviewedInternalObject,
  ScenarioDecisionView,
  ScenarioRecord,
  StoredCellAssessment
} from "../../../../shared";
import { normalizeDecisionStatus, normalizeImpactChangeType } from "../../../../shared";
import { type SqlDatabase, type SqlExecutor, toIsoTimestamp } from "../database";
import {
  type RawAssessmentRow,
  type RawCustomReqRow,
  type RawDocumentLinkRow,
  type RawEvidenceRow,
  type RawImpactRow,
  type RawInitiativeRow,
  type RawInitiativeStepRow,
  type RawLibReqRow,
  type RawLibVersionRow,
  type RawProcurementRow,
  type RawProcReqRow,
  type RawScenarioRow,
  type RawSoundingRow,
  type VersionedEntity,
  assertExpectedRevision,
  groupByKey,
  hydrateAssessmentRow,
  hydrateCustomReqRow,
  hydrateDocumentLinkRow,
  hydrateImpactRow,
  hydrateInitiativeBase,
  hydrateLibraryRequirementRow,
  hydrateProcurementBase,
  hydrateProcurementRequirement,
  hydrateScenarioDecisionView,
  hydrateSoundingRow,
  hydrateStepRow,
  loadDecisions,
  pruneRemovedDecisionOptions,
  upsertDecisionInTx
} from "./transformationRepoHelpers";

export type { MarketSoundingRecord, ScenarioRecord } from "../../../../shared";
export type { VersionedEntity } from "./transformationRepoHelpers";

async function loadInitiativesInternal(
  db: SqlExecutor,
  initiativeId?: string
): Promise<Array<VersionedEntity<InitiativeRecord>>> {
  const initRes = initiativeId
    ? await db.query<RawInitiativeRow>(
        `SELECT id, name, level, parent_initiative_id, description, effect_goals, status,
                start_quarter, end_quarter, owner_team_id, primary_decision_id, selected_option_id,
                p25_status, p25_reviewer_person_id, p25_reviewer_name, p25_decided_at, p25_comment,
                revision, updated_at
         FROM initiatives WHERE id = $1`,
        [initiativeId]
      )
    : await db.query<RawInitiativeRow>(
        `SELECT id, name, level, parent_initiative_id, description, effect_goals, status,
                start_quarter, end_quarter, owner_team_id, primary_decision_id, selected_option_id,
                p25_status, p25_reviewer_person_id, p25_reviewer_name, p25_decided_at, p25_comment,
                revision, updated_at
         FROM initiatives ORDER BY id ASC`
      );

  if (initRes.rows.length === 0) return [];
  const initIds = initRes.rows.map((r) => r.id);
  const primaryDecIds = Array.from(
    new Set(initRes.rows.map((r) => r.primary_decision_id).filter((id): id is string => id !== null))
  );

  const [
    anchorsRes,
    initDecsRes,
    primaryDecs,
    stepsRes,
    impactsRes,
    impCatsRes,
    impOptsRes,
    rolesRes,
    libSelRes,
    blRes,
    blItemsRes,
    docsRes
  ] = await Promise.all([
    db.query<{ initiative_id: string; anchor_id: string }>(
      `SELECT initiative_id, anchor_id FROM initiative_scope_anchors
       WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, sort_order ASC, anchor_id ASC`,
      [initIds]
    ),
    db.query<{ initiative_id: string; decision_id: string }>(
      `SELECT initiative_id, decision_id FROM initiative_decisions
       WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, sort_order ASC, decision_id ASC`,
      [initIds]
    ),
    loadDecisions(db, { ids: primaryDecIds }),
    db.query<RawInitiativeStepRow>(
      `SELECT id, initiative_id, sort_order, title, description, status, start_date, target_date, ea_board_page_id
       FROM initiative_steps WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, sort_order ASC, id ASC`,
      [initIds]
    ),
    db.query<RawImpactRow>(
      `SELECT id, initiative_id, step_id, option_id, object_id, object_name, object_type,
              change_type, replaces_object_id, has_mastership_change, information_id, rationale
       FROM initiative_impacts WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, sort_order ASC, id ASC`,
      [initIds]
    ),
    db.query<{ impact_id: string; category: string }>(
      `SELECT c.impact_id, c.category
       FROM initiative_impact_categories c
       JOIN initiative_impacts i ON i.id = c.impact_id
       WHERE i.initiative_id = ANY($1::text[]) ORDER BY c.impact_id ASC, c.sort_order ASC`,
      [initIds]
    ),
    db.query<{ impact_id: string; option_id: string }>(
      `SELECT o.impact_id, o.option_id
       FROM initiative_impact_options o
       JOIN initiative_impacts i ON i.id = o.impact_id
       WHERE i.initiative_id = ANY($1::text[]) ORDER BY o.impact_id ASC, o.sort_order ASC`,
      [initIds]
    ),
    db.query<{
      id: string;
      initiative_id: string;
      person_id: string;
      person_name: string;
      role: string;
      conflict_declared: boolean;
      conflict_note: string | null;
    }>(
      `SELECT id, initiative_id, person_id, person_name, role, conflict_declared, conflict_note
       FROM initiative_roles WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, sort_order ASC, id ASC`,
      [initIds]
    ),
    db.query<{ initiative_id: string; req_id: string }>(
      `SELECT initiative_id, req_id FROM initiative_library_selections
       WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, sort_order ASC, req_id ASC`,
      [initIds]
    ),
    db.query<{
      id: string;
      initiative_id: string;
      baseline_version: number;
      frozen_at: unknown;
      frozen_by: string;
      delivery_form: string;
      library_version_number: number;
      sha256_hash: string;
    }>(
      `SELECT id, initiative_id, baseline_version, frozen_at, frozen_by, delivery_form, library_version_number, sha256_hash
       FROM frozen_requirement_baselines WHERE initiative_id = ANY($1::text[]) ORDER BY initiative_id ASC, baseline_version ASC`,
      [initIds]
    ),
    db.query<{
      baseline_id: string;
      req_id: string;
      source_type: string;
      area: string;
      title: string;
      requirement_text: string;
      must_or_should: string;
      rationale_or_origin: string;
    }>(
      `SELECT fbi.baseline_id, fbi.req_id, fbi.source_type, fbi.area, fbi.title,
              fbi.requirement_text, fbi.must_or_should, fbi.rationale_or_origin
       FROM frozen_baseline_items fbi
       JOIN frozen_requirement_baselines frb ON frb.id = fbi.baseline_id
       WHERE frb.initiative_id = ANY($1::text[]) ORDER BY fbi.baseline_id ASC, fbi.sort_order ASC`,
      [initIds]
    ),
    db.query<RawDocumentLinkRow>(
      `SELECT id, title, document_kind, url, initiative_id, decision_id, added_by, added_at
       FROM document_links WHERE initiative_id = ANY($1::text[]) ORDER BY added_at ASC, id ASC`,
      [initIds]
    )
  ]);

  const decById = new Map(primaryDecs.map((d) => [d.record.id, d.record]));
  const anchorsByInit = groupByKey(anchorsRes.rows, (r) => r.initiative_id);
  const decIdsByInit = groupByKey(initDecsRes.rows, (r) => r.initiative_id);
  const stepsByInit = groupByKey(stepsRes.rows, (r) => r.initiative_id);
  const catsByImpact = new Map<string, string[]>();
  for (const r of impCatsRes.rows) {
    const arr = catsByImpact.get(r.impact_id) ?? [];
    arr.push(r.category);
    catsByImpact.set(r.impact_id, arr);
  }
  const optsByImpact = new Map<string, string[]>();
  for (const r of impOptsRes.rows) {
    const arr = optsByImpact.get(r.impact_id) ?? [];
    arr.push(r.option_id);
    optsByImpact.set(r.impact_id, arr);
  }
  const impactsByInit = groupByKey(impactsRes.rows, (r) => r.initiative_id);
  const rolesByInit = groupByKey(rolesRes.rows, (r) => r.initiative_id);
  const libsByInit = groupByKey(libSelRes.rows, (r) => r.initiative_id);
  const itemsByBl = groupByKey(blItemsRes.rows, (r) => r.baseline_id);
  const blsByInit = groupByKey(blRes.rows, (r) => r.initiative_id);
  const docsByInit = groupByKey(docsRes.rows, (r) => r.initiative_id ?? "");

  return initRes.rows.map((row) => {
    const anchorIds = (anchorsByInit.get(row.id) ?? []).map((a) => a.anchor_id);
    const decIds = (decIdsByInit.get(row.id) ?? []).map((d) => d.decision_id);
    const steps = (stepsByInit.get(row.id) ?? []).map(hydrateStepRow);
    const impacts = (impactsByInit.get(row.id) ?? []).map((imp) =>
      hydrateImpactRow(imp, catsByImpact, optsByImpact)
    );
    const roles: InitiativeRoleAssignment[] = (rolesByInit.get(row.id) ?? []).map((r) => ({
      id: r.id,
      personId: r.person_id,
      personName: r.person_name,
      role: r.role as InitiativeRoleKind,
      conflictDeclared: Boolean(r.conflict_declared),
      ...(r.conflict_note !== null ? { conflictNote: r.conflict_note } : {})
    }));
    const libReqs = (libsByInit.get(row.id) ?? []).map((l) => l.req_id);
    const baselines: FrozenRequirementBaseline[] = (blsByInit.get(row.id) ?? []).map((bl) => ({
      baselineVersion: Number(bl.baseline_version),
      frozenAt: toIsoTimestamp(bl.frozen_at),
      frozenBy: bl.frozen_by,
      deliveryForm: bl.delivery_form as FrozenRequirementBaseline["deliveryForm"],
      libraryVersionNumber: Number(bl.library_version_number),
      sha256Hash: bl.sha256_hash,
      items: (itemsByBl.get(bl.id) ?? []).map<FrozenBaselineItem>((it) => ({
        reqId: it.req_id,
        sourceType: it.source_type as FrozenBaselineItem["sourceType"],
        area: it.area,
        title: it.title,
        requirementText: it.requirement_text,
        mustOrShould: it.must_or_should as RequirementSharpness,
        rationaleOrOrigin: it.rationale_or_origin
      }))
    }));
    const docLinks = (docsByInit.get(row.id) ?? []).map(hydrateDocumentLinkRow);

    return {
      record: hydrateInitiativeBase(
        row,
        row.primary_decision_id ? decById.get(row.primary_decision_id) : undefined,
        anchorIds,
        decIds,
        steps,
        impacts,
        roles,
        libReqs,
        baselines,
        docLinks
      ),
      revision: Number(row.revision),
      updatedAt: toIsoTimestamp(row.updated_at)
    };
  });
}

async function loadScenariosInternal(
  db: SqlExecutor,
  scenarioId?: string
): Promise<Array<VersionedEntity<ScenarioRecord>>> {
  const scenRes = scenarioId
    ? await db.query<RawScenarioRow>(
        `SELECT id, name, description, background, status, revision, updated_at FROM scenarios WHERE id = $1`,
        [scenarioId]
      )
    : await db.query<RawScenarioRow>(
        `SELECT id, name, description, background, status, revision, updated_at FROM scenarios ORDER BY id ASC`
      );
  if (scenRes.rows.length === 0) return [];
  const scenIds = scenRes.rows.map((r) => r.id);

  const [sysRes, linkRes] = await Promise.all([
    db.query<{ scenario_id: string; system_name: string }>(
      `SELECT scenario_id, system_name FROM scenario_affected_systems
       WHERE scenario_id = ANY($1::text[]) ORDER BY scenario_id ASC, sort_order ASC, system_name ASC`,
      [scenIds]
    ),
    db.query<{ scenario_id: string; decision_id: string }>(
      `SELECT scenario_id, decision_id FROM scenario_decisions
       WHERE scenario_id = ANY($1::text[]) ORDER BY scenario_id ASC, sort_order ASC, decision_id ASC`,
      [scenIds]
    )
  ]);

  const decIds = Array.from(new Set(linkRes.rows.map((r) => r.decision_id)));
  const decEntries = await loadDecisions(db, { ids: decIds });
  const decById = new Map(decEntries.map((d) => [d.record.id, d.record]));
  const sysByScen = groupByKey(sysRes.rows, (r) => r.scenario_id);
  const linksByScen = groupByKey(linkRes.rows, (r) => r.scenario_id);

  return scenRes.rows.map((row) => {
    const linkedDecIds = (linksByScen.get(row.id) ?? []).map((l) => l.decision_id);
    const decisions: ScenarioDecisionView[] = linkedDecIds
      .map((id) => decById.get(id))
      .filter((d): d is DecisionRecord => Boolean(d))
      .map(hydrateScenarioDecisionView);
    const affectedSystems = (sysByScen.get(row.id) ?? []).map((s) => s.system_name);

    const rec: ScenarioRecord = {
      id: row.id,
      name: row.name,
      description: row.description,
      background: row.background,
      status: row.status,
      affectedSystems,
      decisionIds: linkedDecIds,
      decisions
    };
    return {
      record: rec,
      revision: Number(row.revision),
      updatedAt: toIsoTimestamp(row.updated_at)
    };
  });
}

async function loadProcurementsInternal(
  db: SqlExecutor,
  procurementId?: string
): Promise<Array<VersionedEntity<ProcurementRecord>>> {
  const procRes = procurementId
    ? await db.query<RawProcurementRow>(
        `SELECT id, initiative_id, title, type, description, created_at, created_by,
                library_version_number, stayed_at_version_before, version_decision_rationale,
                kravurval_state, frozen_at, frozen_by, reviewed_at, reviewed_by,
                go_no_go_decision_id, val_decision_id, revision, updated_at
         FROM procurements WHERE id = $1`,
        [procurementId]
      )
    : await db.query<RawProcurementRow>(
        `SELECT id, initiative_id, title, type, description, created_at, created_by,
                library_version_number, stayed_at_version_before, version_decision_rationale,
                kravurval_state, frozen_at, frozen_by, reviewed_at, reviewed_by,
                go_no_go_decision_id, val_decision_id, revision, updated_at
         FROM procurements ORDER BY id ASC`
      );
  if (procRes.rows.length === 0) return [];
  const procIds = procRes.rows.map((r) => r.id);
  const gateDecIds = Array.from(
    new Set(
      procRes.rows
        .flatMap((r) => [r.go_no_go_decision_id, r.val_decision_id])
        .filter((id): id is string => id !== null)
    )
  );

  const [impScopeRes, capScopeRes, reqRes, revObjRes, evtRes, gateDecs] = await Promise.all([
    db.query<{ procurement_id: string; impact_id: string }>(
      `SELECT procurement_id, impact_id FROM procurement_scope_impacts
       WHERE procurement_id = ANY($1::text[]) ORDER BY procurement_id ASC, sort_order ASC, impact_id ASC`,
      [procIds]
    ),
    db.query<{ procurement_id: string; capability_id: string }>(
      `SELECT procurement_id, capability_id FROM procurement_scope_capabilities
       WHERE procurement_id = ANY($1::text[]) ORDER BY procurement_id ASC, sort_order ASC, capability_id ASC`,
      [procIds]
    ),
    db.query<RawProcReqRow>(
      `SELECT id, procurement_id, source, req_key, title, sheet, area, requirement_text,
              catalog_typ, typ, typ_changed, typ_motivering, comment_text, is_driver, acceptance_criterion
       FROM procurement_requirements WHERE procurement_id = ANY($1::text[]) ORDER BY procurement_id ASC, sort_order ASC, id ASC`,
      [procIds]
    ),
    db.query<{
      procurement_id: string;
      object_id: string;
      object_name: string;
      object_type: string;
      trigger_reason: string;
      added_at: unknown;
    }>(
      `SELECT procurement_id, object_id, object_name, object_type, trigger_reason, added_at
       FROM procurement_reviewed_objects WHERE procurement_id = ANY($1::text[]) ORDER BY procurement_id ASC, sort_order ASC, object_id ASC`,
      [procIds]
    ),
    db.query<{
      procurement_id: string;
      event_at: unknown;
      event_name: string;
      actor: string;
      source: string;
      comment_text: string | null;
    }>(
      `SELECT procurement_id, event_at, event_name, actor, source, comment_text
       FROM procurement_events WHERE procurement_id = ANY($1::text[]) ORDER BY procurement_id ASC, sort_order ASC, id ASC`,
      [procIds]
    ),
    loadDecisions(db, { ids: gateDecIds })
  ]);

  const decById = new Map(gateDecs.map((d) => [d.record.id, d.record]));
  const impByProc = groupByKey(impScopeRes.rows, (r) => r.procurement_id);
  const capByProc = groupByKey(capScopeRes.rows, (r) => r.procurement_id);
  const reqByProc = groupByKey(reqRes.rows, (r) => r.procurement_id);
  const revByProc = groupByKey(revObjRes.rows, (r) => r.procurement_id);
  const evtByProc = groupByKey(evtRes.rows, (r) => r.procurement_id);

  return procRes.rows.map((row) => {
    const imps = (impByProc.get(row.id) ?? []).map((i) => i.impact_id);
    const caps = (capByProc.get(row.id) ?? []).map((c) => c.capability_id);
    const reqs = (reqByProc.get(row.id) ?? []).map(hydrateProcurementRequirement);
    const revs: ReviewedInternalObject[] = (revByProc.get(row.id) ?? []).map((r) => ({
      objectId: r.object_id,
      objectName: r.object_name,
      objectType: r.object_type,
      triggerReason: r.trigger_reason,
      addedAt: toIsoTimestamp(r.added_at)
    }));
    const evts: ProcurementAuditEvent[] = (evtByProc.get(row.id) ?? []).map((e) => ({
      timestamp: toIsoTimestamp(e.event_at),
      event: e.event_name,
      actor: e.actor,
      source: e.source,
      ...(e.comment_text !== null ? { comment: e.comment_text } : {})
    }));

    return {
      record: hydrateProcurementBase(
        row,
        imps,
        caps,
        reqs,
        revs,
        row.go_no_go_decision_id ? decById.get(row.go_no_go_decision_id) : undefined,
        row.val_decision_id ? decById.get(row.val_decision_id) : undefined,
        evts
      ),
      revision: Number(row.revision),
      updatedAt: toIsoTimestamp(row.updated_at)
    };
  });
}

async function loadAssessmentsInternal(
  db: SqlExecutor,
  filter: { procurementId?: string; id?: string }
): Promise<Array<VersionedEntity<StoredCellAssessment>>> {
  const assRes = filter.id
    ? await db.query<RawAssessmentRow>(
        `SELECT id, procurement_id, decision_id, option_id, reviewed_object_id, requirement_id,
                varde, lage, atgard, motivering, bedomd_av, bedomd_at, bekraftad_av, bekraftad_at,
                nya_belagg_efter_bekraftelse, revision, updated_at
         FROM assessments WHERE id = $1`,
        [filter.id]
      )
    : await db.query<RawAssessmentRow>(
        `SELECT id, procurement_id, decision_id, option_id, reviewed_object_id, requirement_id,
                varde, lage, atgard, motivering, bedomd_av, bedomd_at, bekraftad_av, bekraftad_at,
                nya_belagg_efter_bekraftelse, revision, updated_at
         FROM assessments WHERE procurement_id = $1 ORDER BY id ASC`,
        [filter.procurementId]
      );
  if (assRes.rows.length === 0) return [];
  const assIds = assRes.rows.map((r) => r.id);
  const evRes = await db.query<RawEvidenceRow>(
    `SELECT id, assessment_id, varde, kalla, citat, url, datum, konfidens, ursprung, kallklass, registered_at
     FROM assessment_evidences WHERE assessment_id = ANY($1::text[]) ORDER BY assessment_id ASC, sort_order ASC, id ASC`,
    [assIds]
  );
  const evByAss = groupByKey(evRes.rows, (r) => r.assessment_id);
  return assRes.rows.map((row) => {
    const evs: AssessmentEvidenceItem[] = (evByAss.get(row.id) ?? []).map((e) => {
      const item: AssessmentEvidenceItem = {
        id: e.id,
        varde: e.varde as AssessmentEvidenceItem["varde"],
        kalla: e.kalla,
        konfidens: e.konfidens as AssessmentEvidenceItem["konfidens"],
        ursprung: e.ursprung as AssessmentEvidenceItem["ursprung"],
        kallklass: e.kallklass as AssessmentEvidenceItem["kallklass"],
        registeredAt: toIsoTimestamp(e.registered_at)
      };
      if (e.citat !== null) item.citat = e.citat;
      if (e.url !== null) item.url = e.url;
      if (e.datum !== null) item.datum = e.datum;
      return item;
    });
    return hydrateAssessmentRow(row, evs);
  });
}

export function createTransformationRepo(db: SqlDatabase) {
  return {
    async listDecisions(filter?: { decisionScope?: DecisionScope }): Promise<Array<VersionedEntity<DecisionRecord>>> {
      return loadDecisions(db, filter);
    },

    async getDecisionById(id: string): Promise<VersionedEntity<DecisionRecord> | null> {
      const list = await loadDecisions(db, { id });
      return list[0] ?? null;
    },

    async upsertDecision(
      decision: DecisionRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<DecisionRecord>> {
      return db.withTransaction(async (tx) => {
        await upsertDecisionInTx(tx, decision, options);
        const list = await loadDecisions(tx, { id: decision.id });
        return list[0];
      });
    },

    async deleteDecision(id: string): Promise<boolean> {
      const res = await db.query(`DELETE FROM decisions WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listInitiatives(): Promise<Array<VersionedEntity<InitiativeRecord>>> {
      return loadInitiativesInternal(db);
    },

    async getInitiativeById(id: string): Promise<VersionedEntity<InitiativeRecord> | null> {
      const list = await loadInitiativesInternal(db, id);
      return list[0] ?? null;
    },

    async upsertInitiative(
      initiative: InitiativeRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<InitiativeRecord>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "initiatives", initiative.id, options?.expectedRevision);

        let primaryDecId = initiative.primaryDecisionId ?? null;
        let keptOptIds: string[] | null = null;
        if (initiative.options.length > 0 || initiative.primaryDecisionId) {
          const decId = initiative.primaryDecisionId ?? `dec-init-${initiative.id}`;
          primaryDecId = decId;
          const upsertedDec = await upsertDecisionInTx(
            tx,
            {
              id: decId,
              title: initiative.name,
              question: "Val av lösningsalternativ för initiativ",
              decisionScope: "Initiative",
              status: initiative.selectedOptionId ? "Beslutat" : "Utredning",
              decidedOptionId: initiative.selectedOptionId,
              options: initiative.options.map((o) => ({
                id: o.id,
                name: o.name,
                deliveryForm: o.deliveryForm,
                summary: o.summary,
                estimatedTcoSekPerYear: o.estimatedTcoSekPerYear,
                estimatedMonths: o.estimatedMonths,
                isRecommended: o.isRecommended,
                isApproved: initiative.selectedOptionId === o.id
              }))
            },
            { deferOptionPrune: true }
          );
          keptOptIds = upsertedDec.optionIds;
        }

        await tx.query(
          `INSERT INTO initiatives (
             id, name, level, parent_initiative_id, description, effect_goals, status,
             start_quarter, end_quarter, owner_team_id, primary_decision_id, selected_option_id,
             p25_status, p25_reviewer_person_id, p25_reviewer_name, p25_decided_at, p25_comment,
             revision, updated_at
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::timestamptz,$17,1,NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             level = EXCLUDED.level,
             parent_initiative_id = EXCLUDED.parent_initiative_id,
             description = EXCLUDED.description,
             effect_goals = EXCLUDED.effect_goals,
             status = EXCLUDED.status,
             start_quarter = EXCLUDED.start_quarter,
             end_quarter = EXCLUDED.end_quarter,
             owner_team_id = EXCLUDED.owner_team_id,
             primary_decision_id = COALESCE(EXCLUDED.primary_decision_id, initiatives.primary_decision_id),
             selected_option_id = EXCLUDED.selected_option_id,
             p25_status = EXCLUDED.p25_status,
             p25_reviewer_person_id = EXCLUDED.p25_reviewer_person_id,
             p25_reviewer_name = EXCLUDED.p25_reviewer_name,
             p25_decided_at = EXCLUDED.p25_decided_at,
             p25_comment = EXCLUDED.p25_comment,
             revision = initiatives.revision + 1,
             updated_at = NOW()`,
          [
            initiative.id,
            initiative.name,
            initiative.level,
            initiative.parentInitiativeId ?? null,
            initiative.description,
            initiative.effectGoals ?? "",
            initiative.status,
            initiative.startQuarter ?? null,
            initiative.endQuarter ?? null,
            initiative.ownerTeamId ?? null,
            primaryDecId,
            initiative.selectedOptionId ?? null,
            initiative.p25Review.status,
            initiative.p25Review.reviewerPersonId ?? null,
            initiative.p25Review.reviewerName ?? null,
            initiative.p25Review.decidedAt ?? null,
            initiative.p25Review.comment ?? null
          ]
        );

        await tx.query(`DELETE FROM initiative_decisions WHERE initiative_id = $1`, [initiative.id]);
        const linkedDecs = Array.from(
          new Set([...(primaryDecId ? [primaryDecId] : []), ...(initiative.decisionIds ?? [])])
        );
        for (let idx = 0; idx < linkedDecs.length; idx += 1) {
          await tx.query(
            `INSERT INTO initiative_decisions (initiative_id, decision_id, sort_order)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [initiative.id, linkedDecs[idx], idx]
          );
        }

        if (initiative.steps !== undefined) {
          const stepIds: string[] = [];
          for (let idx = 0; idx < initiative.steps.length; idx += 1) {
            const st = initiative.steps[idx];
            stepIds.push(st.id);
            await tx.query(
              `INSERT INTO initiative_steps (
                 id, initiative_id, sort_order, title, description, status, start_date, target_date, ea_board_page_id, updated_at
               )
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
               ON CONFLICT (id) DO UPDATE SET
                 initiative_id = EXCLUDED.initiative_id,
                 sort_order = EXCLUDED.sort_order,
                 title = EXCLUDED.title,
                 description = EXCLUDED.description,
                 status = EXCLUDED.status,
                 start_date = EXCLUDED.start_date,
                 target_date = EXCLUDED.target_date,
                 ea_board_page_id = EXCLUDED.ea_board_page_id,
                 updated_at = NOW()`,
              [
                st.id,
                initiative.id,
                st.sortOrder ?? idx,
                st.title,
                st.description ?? "",
                st.status,
                st.startDate ?? null,
                st.targetDate ?? null,
                st.eaBoardPageId ?? null
              ]
            );
          }
          if (stepIds.length === 0) {
            await tx.query(`DELETE FROM initiative_steps WHERE initiative_id = $1`, [initiative.id]);
          } else {
            await tx.query(
              `DELETE FROM initiative_steps WHERE initiative_id = $1 AND NOT (id = ANY($2::text[]))`,
              [initiative.id, stepIds]
            );
          }
        }

        // Scope anchors: lookup ea_objects types so valid anchor types pass and invalid types trigger DB CHECK/FK
        await tx.query(`DELETE FROM initiative_scope_anchors WHERE initiative_id = $1`, [initiative.id]);
        if (initiative.scopeAnchorIds.length > 0) {
          const objRes = await tx.query<{ id: string; object_type: string }>(
            `SELECT id, object_type FROM ea_objects WHERE id = ANY($1::text[])`,
            [initiative.scopeAnchorIds]
          );
          const typeMap = new Map(objRes.rows.map((r) => [r.id, r.object_type]));
          for (let idx = 0; idx < initiative.scopeAnchorIds.length; idx += 1) {
            const anchorId = initiative.scopeAnchorIds[idx];
            const anchorType = typeMap.get(anchorId) ?? "Formaga";
            await tx.query(
              `INSERT INTO initiative_scope_anchors (initiative_id, anchor_id, anchor_type, sort_order)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (initiative_id, anchor_id) DO UPDATE SET sort_order = EXCLUDED.sort_order`,
              [initiative.id, anchorId, anchorType, idx]
            );
          }
        }

        // Impacts + categories + options (upsert/prune impacts BEFORE pruning decision_options)
        const keptImpactIds: string[] = [];
        for (let idx = 0; idx < initiative.impacts.length; idx += 1) {
          const imp = initiative.impacts[idx];
          keptImpactIds.push(imp.id);
          const normChange = normalizeImpactChangeType(imp.changeType);
          const primaryOptId = imp.optionId ?? imp.optionIds?.[0] ?? null;
          const hasMastership = Boolean(
            imp.hasMastershipChange || imp.changeCategories.includes("Masterskap")
          );

          await tx.query(
            `INSERT INTO initiative_impacts (
               id, initiative_id, step_id, option_id, object_id, object_name, object_type,
               change_type, replaces_object_id, has_mastership_change, information_id, rationale,
               sort_order, updated_at
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
             ON CONFLICT (id) DO UPDATE SET
               initiative_id = EXCLUDED.initiative_id,
               step_id = EXCLUDED.step_id,
               option_id = EXCLUDED.option_id,
               object_id = EXCLUDED.object_id,
               object_name = EXCLUDED.object_name,
               object_type = EXCLUDED.object_type,
               change_type = EXCLUDED.change_type,
               replaces_object_id = EXCLUDED.replaces_object_id,
               has_mastership_change = EXCLUDED.has_mastership_change,
               information_id = EXCLUDED.information_id,
               rationale = EXCLUDED.rationale,
               sort_order = EXCLUDED.sort_order,
               updated_at = NOW()`,
            [
              imp.id,
              initiative.id,
              imp.stepId ?? null,
              primaryOptId,
              imp.objectId,
              imp.objectName,
              imp.objectType,
              normChange,
              imp.replacesObjectId ?? null,
              hasMastership,
              imp.informationId ?? null,
              imp.rationale ?? null,
              idx
            ]
          );

          await tx.query(`DELETE FROM initiative_impact_categories WHERE impact_id = $1`, [imp.id]);
          for (let cIdx = 0; cIdx < imp.changeCategories.length; cIdx += 1) {
            await tx.query(
              `INSERT INTO initiative_impact_categories (impact_id, category, sort_order)
               VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
              [imp.id, imp.changeCategories[cIdx], cIdx]
            );
          }

          await tx.query(`DELETE FROM initiative_impact_options WHERE impact_id = $1`, [imp.id]);
          const optList = imp.optionIds ?? (imp.optionId ? [imp.optionId] : []);
          for (let oIdx = 0; oIdx < optList.length; oIdx += 1) {
            await tx.query(
              `INSERT INTO initiative_impact_options (impact_id, option_id, sort_order)
               VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
              [imp.id, optList[oIdx], oIdx]
            );
          }
        }
        if (keptImpactIds.length === 0) {
          await tx.query(`DELETE FROM initiative_impacts WHERE initiative_id = $1`, [initiative.id]);
        } else {
          await tx.query(
            `DELETE FROM initiative_impacts WHERE initiative_id = $1 AND NOT (id = ANY($2::text[]))`,
            [initiative.id, keptImpactIds]
          );
        }

        if (primaryDecId && keptOptIds !== null) {
          await pruneRemovedDecisionOptions(tx, primaryDecId, keptOptIds);
        }

        await tx.query(`DELETE FROM initiative_roles WHERE initiative_id = $1`, [initiative.id]);
        for (let idx = 0; idx < initiative.roles.length; idx += 1) {
          const r = initiative.roles[idx];
          await tx.query(
            `INSERT INTO initiative_roles (
               id, initiative_id, person_id, person_name, role, conflict_declared, conflict_note, sort_order
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [r.id, initiative.id, r.personId, r.personName, r.role, r.conflictDeclared, r.conflictNote ?? null, idx]
          );
        }

        await tx.query(`DELETE FROM initiative_library_selections WHERE initiative_id = $1`, [initiative.id]);
        for (let idx = 0; idx < initiative.selectedLibraryReqIds.length; idx += 1) {
          await tx.query(
            `INSERT INTO initiative_library_selections (initiative_id, req_id, sort_order)
             VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [initiative.id, initiative.selectedLibraryReqIds[idx], idx]
          );
        }

        await tx.query(`DELETE FROM frozen_requirement_baselines WHERE initiative_id = $1`, [initiative.id]);
        for (const bl of initiative.frozenBaselines) {
          const blId = `${initiative.id}-bl-${bl.baselineVersion}`;
          await tx.query(
            `INSERT INTO frozen_requirement_baselines (
               id, initiative_id, baseline_version, frozen_at, frozen_by, delivery_form, library_version_number, sha256_hash
             )
             VALUES ($1,$2,$3,$4::timestamptz,$5,$6,$7,$8)`,
            [
              blId,
              initiative.id,
              bl.baselineVersion,
              bl.frozenAt,
              bl.frozenBy,
              bl.deliveryForm,
              bl.libraryVersionNumber,
              bl.sha256Hash
            ]
          );
          for (let iIdx = 0; iIdx < bl.items.length; iIdx += 1) {
            const it = bl.items[iIdx];
            await tx.query(
              `INSERT INTO frozen_baseline_items (
                 baseline_id, sort_order, req_id, source_type, area, title, requirement_text, must_or_should, rationale_or_origin
               )
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
              [blId, iIdx, it.reqId, it.sourceType, it.area, it.title, it.requirementText, it.mustOrShould, it.rationaleOrOrigin]
            );
          }
        }

        if (initiative.documentLinks !== undefined) {
          await tx.query(`DELETE FROM document_links WHERE initiative_id = $1`, [initiative.id]);
          for (const doc of initiative.documentLinks) {
            await tx.query(
              `INSERT INTO document_links (id, title, document_kind, url, initiative_id, decision_id, added_by, added_at)
               VALUES ($1,$2,$3,$4,$5,NULL,$6,$7::timestamptz)`,
              [doc.id, doc.title, doc.documentKind, doc.url, initiative.id, doc.addedBy, doc.addedAt]
            );
          }
        }

        const list = await loadInitiativesInternal(tx, initiative.id);
        return list[0];
      });
    },

    async listImpactsForObject(objectId: string): Promise<Array<{ initiativeId: string; impact: InitiativeImpactRow }>> {
      const impRes = await db.query<RawImpactRow>(
        `SELECT id, initiative_id, step_id, option_id, object_id, object_name, object_type,
                change_type, replaces_object_id, has_mastership_change, information_id, rationale
         FROM initiative_impacts WHERE object_id = $1 ORDER BY initiative_id ASC, sort_order ASC, id ASC`,
        [objectId]
      );
      if (impRes.rows.length === 0) return [];
      const impIds = impRes.rows.map((r) => r.id);
      const [catsRes, optsRes] = await Promise.all([
        db.query<{ impact_id: string; category: string }>(
          `SELECT impact_id, category FROM initiative_impact_categories WHERE impact_id = ANY($1::text[]) ORDER BY sort_order ASC`,
          [impIds]
        ),
        db.query<{ impact_id: string; option_id: string }>(
          `SELECT impact_id, option_id FROM initiative_impact_options WHERE impact_id = ANY($1::text[]) ORDER BY sort_order ASC`,
          [impIds]
        )
      ]);
      const catsMap = new Map<string, string[]>();
      for (const r of catsRes.rows) {
        const arr = catsMap.get(r.impact_id) ?? [];
        arr.push(r.category);
        catsMap.set(r.impact_id, arr);
      }
      const optsMap = new Map<string, string[]>();
      for (const r of optsRes.rows) {
        const arr = optsMap.get(r.impact_id) ?? [];
        arr.push(r.option_id);
        optsMap.set(r.impact_id, arr);
      }
      return impRes.rows.map((row) => ({
        initiativeId: row.initiative_id,
        impact: hydrateImpactRow(row, catsMap, optsMap)
      }));
    },

    async deleteInitiative(id: string): Promise<boolean> {
      const result = await db.query(`DELETE FROM initiatives WHERE id = $1`, [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listInitiativeSteps(initiativeId: string): Promise<InitiativeStepRecord[]> {
      const res = await db.query<RawInitiativeStepRow>(
        `SELECT id, initiative_id, sort_order, title, description, status, start_date, target_date, ea_board_page_id
         FROM initiative_steps WHERE initiative_id = $1 ORDER BY sort_order ASC, id ASC`,
        [initiativeId]
      );
      return res.rows.map(hydrateStepRow);
    },

    async upsertInitiativeStep(step: InitiativeStepRecord): Promise<InitiativeStepRecord> {
      const res = await db.query<RawInitiativeStepRow>(
        `INSERT INTO initiative_steps (
           id, initiative_id, sort_order, title, description, status, start_date, target_date, ea_board_page_id, updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
         ON CONFLICT (id) DO UPDATE SET
           initiative_id = EXCLUDED.initiative_id,
           sort_order = EXCLUDED.sort_order,
           title = EXCLUDED.title,
           description = EXCLUDED.description,
           status = EXCLUDED.status,
           start_date = EXCLUDED.start_date,
           target_date = EXCLUDED.target_date,
           ea_board_page_id = EXCLUDED.ea_board_page_id,
           updated_at = NOW()
         RETURNING id, initiative_id, sort_order, title, description, status, start_date, target_date, ea_board_page_id`,
        [
          step.id,
          step.initiativeId,
          step.sortOrder,
          step.title,
          step.description ?? "",
          step.status,
          step.startDate ?? null,
          step.targetDate ?? null,
          step.eaBoardPageId ?? null
        ]
      );
      return hydrateStepRow(res.rows[0]);
    },

    async deleteInitiativeStep(id: string): Promise<boolean> {
      const res = await db.query(`DELETE FROM initiative_steps WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listDocumentLinks(filter?: {
      initiativeId?: string;
      decisionId?: string;
    }): Promise<DocumentLinkRecord[]> {
      const res = filter?.initiativeId
        ? await db.query<RawDocumentLinkRow>(
            `SELECT id, title, document_kind, url, initiative_id, decision_id, added_by, added_at
             FROM document_links WHERE initiative_id = $1 ORDER BY added_at ASC, id ASC`,
            [filter.initiativeId]
          )
        : filter?.decisionId
        ? await db.query<RawDocumentLinkRow>(
            `SELECT id, title, document_kind, url, initiative_id, decision_id, added_by, added_at
             FROM document_links WHERE decision_id = $1 ORDER BY added_at ASC, id ASC`,
            [filter.decisionId]
          )
        : await db.query<RawDocumentLinkRow>(
            `SELECT id, title, document_kind, url, initiative_id, decision_id, added_by, added_at
             FROM document_links ORDER BY added_at ASC, id ASC`
          );
      return res.rows.map(hydrateDocumentLinkRow);
    },

    async upsertDocumentLink(link: DocumentLinkRecord): Promise<DocumentLinkRecord> {
      const res = await db.query<RawDocumentLinkRow>(
        `INSERT INTO document_links (id, title, document_kind, url, initiative_id, decision_id, added_by, added_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           document_kind = EXCLUDED.document_kind,
           url = EXCLUDED.url,
           initiative_id = EXCLUDED.initiative_id,
           decision_id = EXCLUDED.decision_id
         RETURNING id, title, document_kind, url, initiative_id, decision_id, added_by, added_at`,
        [
          link.id,
          link.title,
          link.documentKind,
          link.url,
          link.initiativeId ?? null,
          link.decisionId ?? null,
          link.addedBy,
          link.addedAt || new Date().toISOString()
        ]
      );
      return hydrateDocumentLinkRow(res.rows[0]);
    },

    async deleteDocumentLink(id: string): Promise<boolean> {
      const res = await db.query(`DELETE FROM document_links WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listScenarios(): Promise<Array<VersionedEntity<ScenarioRecord>>> {
      return loadScenariosInternal(db);
    },

    async getScenarioById(id: string): Promise<VersionedEntity<ScenarioRecord> | null> {
      const list = await loadScenariosInternal(db, id);
      return list[0] ?? null;
    },

    async upsertScenario(
      scenario: ScenarioRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<ScenarioRecord>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "scenarios", scenario.id, options?.expectedRevision);
        await tx.query(
          `INSERT INTO scenarios (id, name, description, background, status, revision, updated_at)
           VALUES ($1,$2,$3,$4,$5,1,NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             background = EXCLUDED.background,
             status = EXCLUDED.status,
             revision = scenarios.revision + 1,
             updated_at = NOW()`,
          [scenario.id, scenario.name, scenario.description, scenario.background ?? "", scenario.status]
        );

        await tx.query(`DELETE FROM scenario_affected_systems WHERE scenario_id = $1`, [scenario.id]);
        const systems = scenario.affectedSystems ?? [];
        for (let idx = 0; idx < systems.length; idx += 1) {
          await tx.query(
            `INSERT INTO scenario_affected_systems (scenario_id, system_name, sort_order)
             VALUES ($1,$2,$3) ON CONFLICT (scenario_id, system_name) DO UPDATE SET sort_order = EXCLUDED.sort_order`,
            [scenario.id, systems[idx], idx]
          );
        }

        const linkedDecIds: string[] = [];
        for (const dec of scenario.decisions ?? []) {
          linkedDecIds.push(dec.id);
          const approvedAlt = dec.alternatives.find((a) => a.isApproved);
          await upsertDecisionInTx(tx, {
            id: dec.id,
            title: dec.title,
            question: dec.question,
            decisionScope: "Scenario",
            status: normalizeDecisionStatus(dec.status),
            decidedOptionId: approvedAlt?.id,
            criteria: dec.criteria,
            options: dec.alternatives.map((a) => ({
              id: a.id,
              name: a.name,
              deliveryForm: a.deliveryForm,
              summary: a.description,
              vendorId: a.vendorId,
              targetObjectId: a.targetObjectId,
              isRecommended: a.isRecommended,
              isApproved: a.isApproved,
              bedomningar: a.bedomningar
            }))
          });
        }
        const finalDecIds = linkedDecIds.length > 0 ? linkedDecIds : scenario.decisionIds ?? [];
        await tx.query(`DELETE FROM scenario_decisions WHERE scenario_id = $1`, [scenario.id]);
        for (let idx = 0; idx < finalDecIds.length; idx += 1) {
          await tx.query(
            `INSERT INTO scenario_decisions (scenario_id, decision_id, sort_order) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [scenario.id, finalDecIds[idx], idx]
          );
        }

        const list = await loadScenariosInternal(tx, scenario.id);
        return list[0];
      });
    },

    async deleteScenario(id: string): Promise<boolean> {
      const res = await db.query(`DELETE FROM scenarios WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async upsertRequirementLibraryVersion(
      version: RequirementLibraryVersion
    ): Promise<RequirementLibraryVersion> {
      return db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO requirement_library_versions (
             version_number, version_label, published_at, published_by, change_summary
           )
           VALUES ($1,$2,$3::timestamptz,$4,$5)
           ON CONFLICT (version_number) DO UPDATE SET
             version_label = EXCLUDED.version_label,
             published_at = EXCLUDED.published_at,
             published_by = EXCLUDED.published_by,
             change_summary = EXCLUDED.change_summary`,
          [
            version.versionNumber,
            version.versionLabel,
            version.publishedAt,
            version.publishedBy,
            version.changeSummary
          ]
        );
        await tx.query(`DELETE FROM library_requirements WHERE version_number = $1`, [version.versionNumber]);
        for (let idx = 0; idx < version.requirements.length; idx += 1) {
          const req = version.requirements[idx];
          const forms = req.deliveryForms ?? req.leveransformer ?? [];
          const equivs = req.equivalents ?? req.motsvarigheter ?? [];
          await tx.query(
            `INSERT INTO library_requirements (
               version_number, req_id, area, title, requirement_text, must_or_should, weight,
               plan_dependency, previous_req_id, delivery_forms, equivalents, ai_screenable,
               verification_evidence, ai_prompt_hint, disqualifying_if_missing, sort_order
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text[],$11::text[],$12,$13,$14,$15,$16)`,
            [
              version.versionNumber,
              req.id,
              req.area,
              req.title,
              req.requirementText,
              req.mustOrShould,
              req.weight ?? null,
              req.planDependency ?? null,
              req.previousReqId ?? null,
              forms,
              equivs,
              req.aiScreenable,
              req.verificationEvidence,
              req.aiPromptHint,
              req.disqualifyingIfMissing,
              idx
            ]
          );
        }

        const versions = await listLibVersionsInternal(tx, version.versionNumber);
        return versions[0];
      });
    },

    async listRequirementLibraryVersions(): Promise<RequirementLibraryVersion[]> {
      return listLibVersionsInternal(db);
    },

    async upsertCustomRequirement(req: CustomRequirementRecord): Promise<CustomRequirementRecord> {
      const deliveryForms = req.deliveryForms ?? req.leveransformer ?? [];
      const res = await db.query<RawCustomReqRow>(
        `INSERT INTO custom_requirements (
           id, initiative_id, area, title, requirement_text, must_or_should,
           status, catalog_req_id, weight, plan_dependency, delivery_forms, created_by, created_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::text[],$12,$13::timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           initiative_id = EXCLUDED.initiative_id,
           area = EXCLUDED.area,
           title = EXCLUDED.title,
           requirement_text = EXCLUDED.requirement_text,
           must_or_should = EXCLUDED.must_or_should,
           status = EXCLUDED.status,
           catalog_req_id = EXCLUDED.catalog_req_id,
           weight = EXCLUDED.weight,
           plan_dependency = EXCLUDED.plan_dependency,
           delivery_forms = EXCLUDED.delivery_forms
         RETURNING id, initiative_id, area, title, requirement_text, must_or_should,
                   status, catalog_req_id, weight, plan_dependency, delivery_forms, created_by, created_at`,
        [
          req.id,
          req.initiativeId ?? null,
          req.area,
          req.title,
          req.requirementText,
          req.mustOrShould,
          req.status ?? "Local",
          req.catalogReqId ?? null,
          req.weight ?? null,
          req.planDependency ?? null,
          deliveryForms,
          req.createdBy,
          req.createdAt || new Date().toISOString()
        ]
      );
      return hydrateCustomReqRow(res.rows[0]);
    },

    async listCustomRequirements(filter?: { initiativeId?: string }): Promise<CustomRequirementRecord[]> {
      const res = filter?.initiativeId
        ? await db.query<RawCustomReqRow>(
            `SELECT id, initiative_id, area, title, requirement_text, must_or_should,
                    status, catalog_req_id, weight, plan_dependency, delivery_forms, created_by, created_at
             FROM custom_requirements WHERE initiative_id = $1 ORDER BY id ASC`,
            [filter.initiativeId]
          )
        : await db.query<RawCustomReqRow>(
            `SELECT id, initiative_id, area, title, requirement_text, must_or_should,
                    status, catalog_req_id, weight, plan_dependency, delivery_forms, created_by, created_at
             FROM custom_requirements ORDER BY id ASC`
          );
      return res.rows.map(hydrateCustomReqRow);
    },

    async listProcurements(): Promise<Array<VersionedEntity<ProcurementRecord>>> {
      return loadProcurementsInternal(db);
    },

    async getProcurementById(id: string): Promise<VersionedEntity<ProcurementRecord> | null> {
      const list = await loadProcurementsInternal(db, id);
      return list[0] ?? null;
    },

    async upsertProcurement(
      procurement: ProcurementRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<ProcurementRecord>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "procurements", procurement.id, options?.expectedRevision);

        const gng = procurement.goNoGoDecision;
        const val = procurement.valDecision;

        const gngState = await upsertDecisionInTx(
          tx,
          {
            id: gng.id,
            title: gng.title,
            question: "",
            decisionScope: "ProcurementGoNoGo",
            status: gng.status,
            decidedOptionId: gng.selectedOptionId,
            decidedBy: gng.decidedBy,
            decidedAt: gng.decidedAt,
            options: gng.options
          },
          { deferOptionPrune: true }
        );

        const valState = await upsertDecisionInTx(
          tx,
          {
            id: val.id,
            title: val.title,
            question: "",
            decisionScope: "ProcurementSelection",
            status: val.status,
            decidedOptionId: val.selectedOptionId,
            decidedBy: val.decidedBy,
            decidedAt: val.decidedAt,
            options: val.options
          },
          { deferOptionPrune: true }
        );

        await tx.query(
          `INSERT INTO procurements (
             id, initiative_id, title, type, description, created_at, created_by,
             library_version_number, stayed_at_version_before, version_decision_rationale,
             kravurval_state, frozen_at, frozen_by, reviewed_at, reviewed_by,
             go_no_go_decision_id, val_decision_id, revision, updated_at
           )
           VALUES ($1,$2,$3,$4,$5,$6::timestamptz,$7,$8,$9,$10,$11,$12::timestamptz,$13,$14::timestamptz,$15,$16,$17,1,NOW())
           ON CONFLICT (id) DO UPDATE SET
             initiative_id = EXCLUDED.initiative_id,
             title = EXCLUDED.title,
             type = EXCLUDED.type,
             description = EXCLUDED.description,
             library_version_number = EXCLUDED.library_version_number,
             stayed_at_version_before = EXCLUDED.stayed_at_version_before,
             version_decision_rationale = EXCLUDED.version_decision_rationale,
             kravurval_state = EXCLUDED.kravurval_state,
             frozen_at = EXCLUDED.frozen_at,
             frozen_by = EXCLUDED.frozen_by,
             reviewed_at = EXCLUDED.reviewed_at,
             reviewed_by = EXCLUDED.reviewed_by,
             go_no_go_decision_id = EXCLUDED.go_no_go_decision_id,
             val_decision_id = EXCLUDED.val_decision_id,
             revision = procurements.revision + 1,
             updated_at = NOW()`,
          [
            procurement.id,
            procurement.initiativeId,
            procurement.title,
            procurement.type,
            procurement.description,
            procurement.createdAt || new Date().toISOString(),
            procurement.createdBy,
            procurement.libraryVersionNumber,
            procurement.stayedAtVersionBefore ?? null,
            procurement.versionDecisionRationale ?? null,
            procurement.kravurvalState,
            procurement.frozenAt ?? null,
            procurement.frozenBy ?? null,
            procurement.reviewedAt ?? null,
            procurement.reviewedBy ?? null,
            gng.id,
            val.id
          ]
        );

        await pruneRemovedDecisionOptions(tx, gng.id, gngState.optionIds);
        await pruneRemovedDecisionOptions(tx, val.id, valState.optionIds);

        await tx.query(`DELETE FROM procurement_scope_impacts WHERE procurement_id = $1`, [procurement.id]);
        for (let idx = 0; idx < procurement.selectedImpactIds.length; idx += 1) {
          await tx.query(
            `INSERT INTO procurement_scope_impacts (procurement_id, impact_id, sort_order) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [procurement.id, procurement.selectedImpactIds[idx], idx]
          );
        }

        await tx.query(`DELETE FROM procurement_scope_capabilities WHERE procurement_id = $1`, [procurement.id]);
        for (let idx = 0; idx < procurement.selectedCapabilityIds.length; idx += 1) {
          await tx.query(
            `INSERT INTO procurement_scope_capabilities (procurement_id, capability_id, sort_order) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [procurement.id, procurement.selectedCapabilityIds[idx], idx]
          );
        }

        await tx.query(`DELETE FROM procurement_requirements WHERE procurement_id = $1`, [procurement.id]);
        for (let idx = 0; idx < procurement.requirements.length; idx += 1) {
          const req = procurement.requirements[idx];
          await tx.query(
            `INSERT INTO procurement_requirements (
               id, procurement_id, sort_order, source, req_key, title, sheet, area,
               requirement_text, catalog_typ, typ, typ_changed, typ_motivering, comment_text,
               is_driver, acceptance_criterion
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
              req.id,
              procurement.id,
              idx,
              req.source,
              req.key ?? null,
              req.title,
              req.sheet,
              req.area,
              req.requirementText,
              req.catalogType ?? req.catalogTyp ?? null,
              req.requirementType ?? req.typ,
              Boolean(req.typeChanged ?? req.typChanged),
              req.typeOverrideRationale ?? req.typMotivering ?? null,
              req.comment ?? null,
              Boolean(req.isDriver),
              req.acceptanceCriterion ?? null
            ]
          );
        }

        await tx.query(`DELETE FROM procurement_reviewed_objects WHERE procurement_id = $1`, [procurement.id]);
        for (let idx = 0; idx < procurement.reviewedObjects.length; idx += 1) {
          const rev = procurement.reviewedObjects[idx];
          await tx.query(
            `INSERT INTO procurement_reviewed_objects (
               procurement_id, object_id, object_name, object_type, trigger_reason, added_at, sort_order
             )
             VALUES ($1,$2,$3,$4,$5,$6::timestamptz,$7)`,
            [
              procurement.id,
              rev.objectId,
              rev.objectName,
              rev.objectType,
              rev.triggerReason,
              rev.addedAt || new Date().toISOString(),
              idx
            ]
          );
        }

        await tx.query(`DELETE FROM procurement_events WHERE procurement_id = $1`, [procurement.id]);
        for (let idx = 0; idx < procurement.events.length; idx += 1) {
          const evt = procurement.events[idx];
          await tx.query(
            `INSERT INTO procurement_events (
               id, procurement_id, sort_order, event_at, event_name, actor, source, comment_text
             )
             VALUES ($1,$2,$3,$4::timestamptz,$5,$6,$7,$8)`,
            [
              `${procurement.id}-evt-${idx}`,
              procurement.id,
              idx,
              evt.timestamp,
              evt.event,
              evt.actor,
              evt.source,
              evt.comment ?? null
            ]
          );
        }

        const list = await loadProcurementsInternal(tx, procurement.id);
        return list[0];
      });
    },

    async deleteProcurement(id: string): Promise<boolean> {
      const result = await db.query(`DELETE FROM procurements WHERE id = $1`, [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listAssessmentsForProcurement(
      procurementId: string
    ): Promise<Array<VersionedEntity<StoredCellAssessment>>> {
      return loadAssessmentsInternal(db, { procurementId });
    },

    async upsertAssessment(
      assessment: StoredCellAssessment,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<StoredCellAssessment>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "assessments", assessment.id, options?.expectedRevision);
        const optId = assessment.optionId.trim() || null;
        const revObjId = assessment.reviewedObjectId?.trim() || null;

        await tx.query(
          `INSERT INTO assessments (
             id, procurement_id, decision_id, option_id, reviewed_object_id, requirement_id,
             varde, lage, atgard, motivering, bedomd_av, bedomd_at, bekraftad_av, bekraftad_at,
             nya_belagg_efter_bekraftelse, revision, updated_at
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13,$14::timestamptz,$15,1,NOW())
           ON CONFLICT (id) DO UPDATE SET
             decision_id = EXCLUDED.decision_id,
             option_id = EXCLUDED.option_id,
             reviewed_object_id = EXCLUDED.reviewed_object_id,
             varde = EXCLUDED.varde,
             lage = EXCLUDED.lage,
             atgard = EXCLUDED.atgard,
             motivering = EXCLUDED.motivering,
             bedomd_av = EXCLUDED.bedomd_av,
             bedomd_at = EXCLUDED.bedomd_at,
             bekraftad_av = EXCLUDED.bekraftad_av,
             bekraftad_at = EXCLUDED.bekraftad_at,
             nya_belagg_efter_bekraftelse = EXCLUDED.nya_belagg_efter_bekraftelse,
             revision = assessments.revision + 1,
             updated_at = NOW()`,
          [
            assessment.id,
            assessment.procurementId,
            assessment.decisionId.trim() || null,
            optId,
            revObjId,
            assessment.requirementId,
            assessment.varde,
            assessment.lage,
            assessment.atgard ?? null,
            assessment.motivering ?? null,
            assessment.bedomdAv ?? null,
            assessment.bedomdAt ?? null,
            assessment.bekraftadAv ?? null,
            assessment.bekraftadAt ?? null,
            assessment.nyaBelaggEfterBekraftelse ?? 0
          ]
        );

        await tx.query(`DELETE FROM assessment_evidences WHERE assessment_id = $1`, [assessment.id]);
        for (let idx = 0; idx < assessment.belagg.length; idx += 1) {
          const b = assessment.belagg[idx];
          await tx.query(
            `INSERT INTO assessment_evidences (
               id, assessment_id, sort_order, varde, kalla, citat, url, datum,
               konfidens, ursprung, kallklass, registered_at
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz)`,
            [
              b.id,
              assessment.id,
              idx,
              b.varde,
              b.kalla,
              b.citat ?? null,
              b.url ?? null,
              b.datum ?? null,
              b.konfidens,
              b.ursprung,
              b.kallklass,
              b.registeredAt || new Date().toISOString()
            ]
          );
        }

        const list = await loadAssessmentsInternal(tx, { id: assessment.id });
        return list[0];
      });
    },

    async recordMarketSounding(
      sounding: Omit<MarketSoundingRecord, "createdAt">
    ): Promise<MarketSoundingRecord> {
      const result = await db.query<RawSoundingRow>(
        `INSERT INTO market_soundings (
           id, procurement_id, decision_id, option_name, vendor_name, legal_name, vendor_domain,
           parent_vendor_id, infra_owner_id, status, note, source_url, assessment_count
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO UPDATE SET
           decision_id = EXCLUDED.decision_id,
           option_name = EXCLUDED.option_name,
           vendor_name = EXCLUDED.vendor_name,
           legal_name = EXCLUDED.legal_name,
           vendor_domain = EXCLUDED.vendor_domain,
           parent_vendor_id = EXCLUDED.parent_vendor_id,
           infra_owner_id = EXCLUDED.infra_owner_id,
           status = EXCLUDED.status,
           note = EXCLUDED.note,
           source_url = EXCLUDED.source_url,
           assessment_count = EXCLUDED.assessment_count
         RETURNING id, procurement_id, decision_id, option_name, vendor_name, legal_name, vendor_domain,
                   parent_vendor_id, infra_owner_id, status, note, source_url, assessment_count, created_at`,
        [
          sounding.id,
          sounding.procurementId,
          sounding.decisionId ?? null,
          sounding.optionName,
          sounding.vendorName,
          sounding.legalName ?? null,
          sounding.vendorDomain ?? null,
          sounding.parentVendorId ?? null,
          sounding.infraOwnerId ?? null,
          sounding.status,
          sounding.note ?? null,
          sounding.sourceUrl ?? null,
          sounding.assessmentCount ?? 0
        ]
      );
      return hydrateSoundingRow(result.rows[0]);
    },

    async listMarketSoundings(procurementId: string): Promise<MarketSoundingRecord[]> {
      const result = await db.query<RawSoundingRow>(
        `SELECT id, procurement_id, decision_id, option_name, vendor_name, legal_name, vendor_domain,
                parent_vendor_id, infra_owner_id, status, note, source_url, assessment_count, created_at
         FROM market_soundings WHERE procurement_id = $1 ORDER BY created_at DESC, id ASC`,
        [procurementId]
      );
      return result.rows.map(hydrateSoundingRow);
    }
  };
}

async function listLibVersionsInternal(
  db: SqlExecutor,
  versionNumber?: number
): Promise<RequirementLibraryVersion[]> {
  const verRes = versionNumber !== undefined
    ? await db.query<RawLibVersionRow>(
        `SELECT version_number, version_label, published_at, published_by, change_summary
         FROM requirement_library_versions WHERE version_number = $1`,
        [versionNumber]
      )
    : await db.query<RawLibVersionRow>(
        `SELECT version_number, version_label, published_at, published_by, change_summary
         FROM requirement_library_versions ORDER BY version_number ASC`
      );
  if (verRes.rows.length === 0) return [];
  const vers = verRes.rows.map((r) => Number(r.version_number));
  const reqRes = await db.query<RawLibReqRow>(
    `SELECT version_number, req_id, area, title, requirement_text, must_or_should, weight,
            plan_dependency, previous_req_id, delivery_forms, equivalents, ai_screenable,
            verification_evidence, ai_prompt_hint, disqualifying_if_missing
     FROM library_requirements
     WHERE version_number = ANY($1::integer[])
     ORDER BY version_number ASC, sort_order ASC, req_id ASC`,
    [vers]
  );
  const reqsByVer = groupByKey(reqRes.rows, (r) => String(r.version_number));
  return verRes.rows.map((row) => ({
    versionNumber: Number(row.version_number),
    versionLabel: row.version_label,
    publishedAt: toIsoTimestamp(row.published_at),
    publishedBy: row.published_by,
    immutable: true,
    changeSummary: row.change_summary,
    requirements: (reqsByVer.get(String(row.version_number)) ?? []).map(hydrateLibraryRequirementRow)
  }));
}

export type TransformationRepo = ReturnType<typeof createTransformationRepo>;
