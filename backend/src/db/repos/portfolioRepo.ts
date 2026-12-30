import type { AppComponentVersionBinding, ComponentVersionRecord } from "../../services/lifecycleEngine";
import type { HorizonSignalCategory, HorizonSeverity, RawEcosystemSignal } from "../../services/horizonEngine";
import { type SqlDatabase, type SqlExecutor, toIsoTimestamp } from "../database";
import { parseTextArray } from "./graphRepoNodes";

export interface PortfolioObsolescenceRecord {
  id: string;
  name: string;
  category?: string;
  version?: string;
  eolDate?: string;
  status?: string;
  affectedSystems?: Array<{ id: string; name: string }>;
  suggestedUpgrade?: string;
}

export interface PortfolioReplacementCandidateRecord {
  id: string;
  targetId?: string;
  name: string;
  domain?: string;
  currentCost?: number;
  techDebtYears?: number;
  criticality?: string;
  replacementSystemId?: string;
  replacementSystemName?: string;
  targetCost?: number;
  status?: string;
  rationale?: string;
}

export interface ObjectComponentVersionRecord {
  id: string;
  objectId: string;
  objectType: "Applikation" | "Service";
  componentId: string;
  versionId?: string;
  replacementTargetId?: string;
  notes?: string;
  updatedAt: string;
}

export interface ReplacementRecord extends AppComponentVersionBinding {
  objectType?: "Applikation" | "Service";
  replacementTargetId?: string;
  updatedAt: string;
}

export interface StoredHorizonSignalRecord
  extends Required<
    Pick<
      RawEcosystemSignal,
      | "id"
      | "title"
      | "category"
      | "severity"
      | "sourceName"
      | "publishedAt"
      | "targetKeywords"
      | "summary"
      | "recommendedAction"
    >
  > {
  sourceUrl?: string;
  alertStatus: "open" | "acknowledged";
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  acknowledgedNote?: string;
}

interface RawLifecycleRow extends Record<string, unknown> {
  id: string;
  component_id: string;
  component_name: string;
  eol_product_slug: string;
  version_cycle: string;
  full_version: string;
  release_date: string | null;
  eol_date: string | null;
  extended_support_date: string | null;
  lts: boolean | null;
  source: "endoflife.date" | "manual";
  last_synced_at: unknown;
}

function hydrateLifecycleRow(row: RawLifecycleRow): ComponentVersionRecord {
  const rec: ComponentVersionRecord = {
    id: row.id,
    componentId: row.component_id,
    componentName: row.component_name,
    eolProductSlug: row.eol_product_slug,
    versionCycle: row.version_cycle,
    fullVersion: row.full_version,
    source: row.source,
    lastSyncedAt: toIsoTimestamp(row.last_synced_at)
  };
  if (row.release_date !== null) rec.releaseDate = row.release_date;
  if (row.eol_date !== null) rec.eolDate = row.eol_date;
  if (row.extended_support_date !== null) rec.extendedSupportDate = row.extended_support_date;
  if (row.lts !== null) rec.lts = Boolean(row.lts);
  return rec;
}

interface RawObjectComponentVersionRow extends Record<string, unknown> {
  id: string;
  object_id: string;
  object_type: "Applikation" | "Service";
  component_id: string;
  version_id: string | null;
  replacement_target_id: string | null;
  notes: string | null;
  updated_at: unknown;
}

function hydrateObjectComponentVersionRow(row: RawObjectComponentVersionRow): ObjectComponentVersionRecord {
  const rec: ObjectComponentVersionRecord = {
    id: row.id,
    objectId: row.object_id,
    objectType: row.object_type,
    componentId: row.component_id,
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.version_id !== null) rec.versionId = row.version_id;
  if (row.replacement_target_id !== null) rec.replacementTargetId = row.replacement_target_id;
  if (row.notes !== null) rec.notes = row.notes;
  return rec;
}

function toReplacementRecord(ocv: ObjectComponentVersionRecord): ReplacementRecord {
  const rec: ReplacementRecord = {
    id: ocv.id,
    appId: ocv.objectId,
    objectType: ocv.objectType,
    componentId: ocv.componentId,
    updatedAt: ocv.updatedAt
  };
  if (ocv.versionId !== undefined) rec.versionId = ocv.versionId;
  if (ocv.replacementTargetId !== undefined) rec.replacementTargetId = ocv.replacementTargetId;
  if (ocv.notes !== undefined) rec.notes = ocv.notes;
  return rec;
}

interface RawHorizonRow extends Record<string, unknown> {
  id: string;
  title: string;
  category: HorizonSignalCategory;
  severity: HorizonSeverity;
  source_name: string;
  source_url: string | null;
  published_at: string;
  target_keywords: unknown;
  summary: string;
  recommended_action: RawEcosystemSignal["recommendedAction"];
  alert_status: "open" | "acknowledged";
  acknowledged_by: string | null;
  acknowledged_at: unknown;
  acknowledged_note: string | null;
}

function hydrateHorizonRow(row: RawHorizonRow): StoredHorizonSignalRecord {
  const rec: StoredHorizonSignalRecord = {
    id: row.id,
    title: row.title,
    category: row.category,
    severity: row.severity,
    sourceName: row.source_name,
    publishedAt: row.published_at,
    targetKeywords: parseTextArray(row.target_keywords) ?? [],
    summary: row.summary,
    recommendedAction: row.recommended_action,
    alertStatus: row.alert_status
  };
  if (row.source_url !== null) rec.sourceUrl = row.source_url;
  if (row.acknowledged_by !== null) rec.acknowledgedBy = row.acknowledged_by;
  if (row.acknowledged_at !== null) rec.acknowledgedAt = toIsoTimestamp(row.acknowledged_at);
  if (row.acknowledged_note !== null) rec.acknowledgedNote = row.acknowledged_note;
  return rec;
}

interface RawObsolescenceRow extends Record<string, unknown> {
  id: string;
  name: string;
  category: string;
  version: string;
  eol_date: string | null;
  status: string;
  suggested_upgrade: string | null;
}

function hydrateObsolescenceRow(
  row: RawObsolescenceRow,
  affected: Array<{ id: string; name: string }>
): PortfolioObsolescenceRecord {
  const rec: PortfolioObsolescenceRecord = {
    id: row.id,
    name: row.name,
    category: row.category,
    version: row.version,
    status: row.status
  };
  if (row.eol_date !== null) rec.eolDate = row.eol_date;
  if (row.suggested_upgrade !== null) rec.suggestedUpgrade = row.suggested_upgrade;
  if (affected.length > 0) rec.affectedSystems = affected;
  return rec;
}

interface RawReplacementAnalysisRow extends Record<string, unknown> {
  id: string;
  target_object_id: string | null;
  name: string;
  domain: string | null;
  current_cost_sek: number | null;
  tech_debt_years: number | null;
  criticality: string | null;
  replacement_object_id: string | null;
  replacement_system_name: string | null;
  target_cost_sek: number | null;
  status: string;
  rationale: string | null;
}

function hydrateReplacementAnalysisRow(row: RawReplacementAnalysisRow): PortfolioReplacementCandidateRecord {
  const rec: PortfolioReplacementCandidateRecord = {
    id: row.id,
    name: row.name,
    status: row.status
  };
  if (row.target_object_id !== null) rec.targetId = row.target_object_id;
  if (row.domain !== null) rec.domain = row.domain;
  if (row.current_cost_sek !== null) rec.currentCost = Number(row.current_cost_sek);
  if (row.tech_debt_years !== null) rec.techDebtYears = Number(row.tech_debt_years);
  if (row.criticality !== null) rec.criticality = row.criticality;
  if (row.replacement_object_id !== null) rec.replacementSystemId = row.replacement_object_id;
  if (row.replacement_system_name !== null) rec.replacementSystemName = row.replacement_system_name;
  if (row.target_cost_sek !== null) rec.targetCost = Number(row.target_cost_sek);
  if (row.rationale !== null) rec.rationale = row.rationale;
  return rec;
}

async function upsertComponentVersionWithExecutor(
  tx: SqlExecutor,
  record: ComponentVersionRecord
): Promise<ComponentVersionRecord> {
  const result = await tx.query<RawLifecycleRow>(
    `INSERT INTO lifecycle_records (
       id, component_id, component_name, eol_product_slug, version_cycle, full_version,
       release_date, eol_date, extended_support_date, lts, source, last_synced_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, NOW())
     ON CONFLICT (id) DO UPDATE SET
       component_id = EXCLUDED.component_id,
       component_name = EXCLUDED.component_name,
       eol_product_slug = EXCLUDED.eol_product_slug,
       version_cycle = EXCLUDED.version_cycle,
       full_version = EXCLUDED.full_version,
       release_date = EXCLUDED.release_date,
       eol_date = EXCLUDED.eol_date,
       extended_support_date = EXCLUDED.extended_support_date,
       lts = EXCLUDED.lts,
       source = EXCLUDED.source,
       last_synced_at = EXCLUDED.last_synced_at,
       updated_at = NOW()
     RETURNING id, component_id, component_name, eol_product_slug, version_cycle, full_version,
               release_date, eol_date, extended_support_date, lts, source, last_synced_at`,
    [
      record.id,
      record.componentId,
      record.componentName,
      record.eolProductSlug,
      record.versionCycle,
      record.fullVersion,
      record.releaseDate ?? null,
      record.eolDate ?? null,
      record.extendedSupportDate ?? null,
      record.lts ?? null,
      record.source,
      record.lastSyncedAt || new Date().toISOString()
    ]
  );
  return hydrateLifecycleRow(result.rows[0]);
}

async function upsertObjectComponentVersionWithExecutor(
  tx: SqlExecutor,
  input: Omit<ObjectComponentVersionRecord, "updatedAt">
): Promise<ObjectComponentVersionRecord> {
  const result = await tx.query<RawObjectComponentVersionRow>(
    `INSERT INTO object_component_versions (
       id, object_id, object_type, component_id, version_id, replacement_target_id, notes, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (id) DO UPDATE SET
       object_id = EXCLUDED.object_id,
       object_type = EXCLUDED.object_type,
       component_id = EXCLUDED.component_id,
       version_id = EXCLUDED.version_id,
       replacement_target_id = EXCLUDED.replacement_target_id,
       notes = EXCLUDED.notes,
       updated_at = NOW()
     RETURNING id, object_id, object_type, component_id, version_id, replacement_target_id, notes, updated_at`,
    [
      input.id,
      input.objectId,
      input.objectType,
      input.componentId,
      input.versionId ?? null,
      input.replacementTargetId ?? null,
      input.notes ?? null
    ]
  );
  return hydrateObjectComponentVersionRow(result.rows[0]);
}

export function createPortfolioRepo(db: SqlDatabase) {
  return {
    async listComponentVersions(filter?: { componentId?: string }): Promise<ComponentVersionRecord[]> {
      const result = filter?.componentId
        ? await db.query<RawLifecycleRow>(
            `SELECT id, component_id, component_name, eol_product_slug, version_cycle, full_version,
                    release_date, eol_date, extended_support_date, lts, source, last_synced_at
             FROM lifecycle_records WHERE component_id = $1 ORDER BY id ASC`,
            [filter.componentId]
          )
        : await db.query<RawLifecycleRow>(
            `SELECT id, component_id, component_name, eol_product_slug, version_cycle, full_version,
                    release_date, eol_date, extended_support_date, lts, source, last_synced_at
             FROM lifecycle_records ORDER BY id ASC`
          );
      return result.rows.map(hydrateLifecycleRow);
    },

    async getComponentVersionById(id: string): Promise<ComponentVersionRecord | null> {
      const result = await db.query<RawLifecycleRow>(
        `SELECT id, component_id, component_name, eol_product_slug, version_cycle, full_version,
                release_date, eol_date, extended_support_date, lts, source, last_synced_at
         FROM lifecycle_records WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateLifecycleRow(result.rows[0]) : null;
    },

    async upsertComponentVersion(record: ComponentVersionRecord): Promise<ComponentVersionRecord> {
      return upsertComponentVersionWithExecutor(db, record);
    },

    async upsertComponentVersionsBatch(records: ComponentVersionRecord[]): Promise<ComponentVersionRecord[]> {
      return db.withTransaction(async (tx) => {
        const saved: ComponentVersionRecord[] = [];
        for (const rec of records) {
          saved.push(await upsertComponentVersionWithExecutor(tx, rec));
        }
        return saved;
      });
    },

    async deleteComponentVersion(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM lifecycle_records WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listObjectComponentVersions(filter?: {
      objectId?: string;
      objectType?: "Applikation" | "Service";
      componentId?: string;
    }): Promise<ObjectComponentVersionRecord[]> {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (filter?.objectId) {
        params.push(filter.objectId);
        clauses.push(`object_id = $${params.length}`);
      }
      if (filter?.objectType) {
        params.push(filter.objectType);
        clauses.push(`object_type = $${params.length}`);
      }
      if (filter?.componentId) {
        params.push(filter.componentId);
        clauses.push(`component_id = $${params.length}`);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const result = await db.query<RawObjectComponentVersionRow>(
        `SELECT id, object_id, object_type, component_id, version_id, replacement_target_id, notes, updated_at
         FROM object_component_versions
         ${whereSql}
         ORDER BY id ASC`,
        params
      );
      return result.rows.map(hydrateObjectComponentVersionRow);
    },

    async upsertObjectComponentVersion(
      input: Omit<ObjectComponentVersionRecord, "updatedAt" | "objectType"> & {
        objectType?: "Applikation" | "Service";
      }
    ): Promise<ObjectComponentVersionRecord> {
      let resolvedType = input.objectType;
      if (!resolvedType) {
        const objRes = await db.query<{ object_type: string }>(
          "SELECT object_type FROM ea_objects WHERE id = $1",
          [input.objectId]
        );
        const foundType = objRes.rows[0]?.object_type;
        if (foundType === "Applikation" || foundType === "Service") {
          resolvedType = foundType;
        } else {
          throw new Error(
            `Objekt '${input.objectId}' måste vara av typen Applikation eller Service för versionsbindning.`
          );
        }
      }
      return upsertObjectComponentVersionWithExecutor(db, {
        ...input,
        objectType: resolvedType
      });
    },

    async deleteObjectComponentVersion(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM object_component_versions WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listReplacements(filter?: { appId?: string }): Promise<ReplacementRecord[]> {
      const rows = await this.listObjectComponentVersions(filter?.appId ? { objectId: filter.appId } : undefined);
      return rows.map(toReplacementRecord);
    },

    async upsertReplacement(
      binding: AppComponentVersionBinding & {
        objectType?: "Applikation" | "Service";
        replacementTargetId?: string;
      }
    ): Promise<ReplacementRecord> {
      const targetObjectId = binding.objectId || binding.appId || "";
      let objectType = binding.objectType;
      if (!objectType) {
        const objRes = await db.query<{ object_type: string }>(
          "SELECT object_type FROM ea_objects WHERE id = $1",
          [targetObjectId]
        );
        const foundType = objRes.rows[0]?.object_type;
        objectType = foundType === "Service" ? "Service" : "Applikation";
      }
      const saved = await upsertObjectComponentVersionWithExecutor(db, {
        id: binding.id,
        objectId: targetObjectId,
        objectType,
        componentId: binding.componentId,
        versionId: binding.versionId,
        replacementTargetId: binding.replacementTargetId,
        notes: binding.notes
      });
      return toReplacementRecord(saved);
    },

    async deleteReplacement(id: string): Promise<boolean> {
      return this.deleteObjectComponentVersion(id);
    },

    async listHorizonSignals(): Promise<StoredHorizonSignalRecord[]> {
      const result = await db.query<RawHorizonRow>(
        `SELECT id, title, category, severity, source_name, source_url, published_at,
                target_keywords, summary, recommended_action, alert_status,
                acknowledged_by, acknowledged_at, acknowledged_note
         FROM horizon_signals ORDER BY published_at DESC, id ASC`
      );
      return result.rows.map(hydrateHorizonRow);
    },

    async getHorizonSignalById(id: string): Promise<StoredHorizonSignalRecord | null> {
      const result = await db.query<RawHorizonRow>(
        `SELECT id, title, category, severity, source_name, source_url, published_at,
                target_keywords, summary, recommended_action, alert_status,
                acknowledged_by, acknowledged_at, acknowledged_note
         FROM horizon_signals WHERE id = $1`,
        [id]
      );
      return result.rows[0] ? hydrateHorizonRow(result.rows[0]) : null;
    },

    async upsertHorizonSignal(
      signal: RawEcosystemSignal & { id: string }
    ): Promise<StoredHorizonSignalRecord> {
      const result = await db.query<RawHorizonRow>(
        `INSERT INTO horizon_signals (
           id, title, category, severity, source_name, source_url, published_at,
           target_keywords, summary, recommended_action, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           category = EXCLUDED.category,
           severity = EXCLUDED.severity,
           source_name = EXCLUDED.source_name,
           source_url = EXCLUDED.source_url,
           published_at = EXCLUDED.published_at,
           target_keywords = EXCLUDED.target_keywords,
           summary = EXCLUDED.summary,
           recommended_action = EXCLUDED.recommended_action,
           updated_at = NOW()
         RETURNING id, title, category, severity, source_name, source_url, published_at,
                   target_keywords, summary, recommended_action, alert_status,
                   acknowledged_by, acknowledged_at, acknowledged_note`,
        [
          signal.id,
          signal.title,
          signal.category,
          signal.severity,
          signal.sourceName,
          signal.sourceUrl ?? null,
          signal.publishedAt || new Date().toISOString().slice(0, 10),
          signal.targetKeywords ?? [],
          signal.summary,
          signal.recommendedAction
        ]
      );
      return hydrateHorizonRow(result.rows[0]);
    },

    async acknowledgeHorizonSignal(
      id: string,
      reviewerName: string,
      note?: string
    ): Promise<StoredHorizonSignalRecord | null> {
      const result = await db.query<RawHorizonRow>(
        `UPDATE horizon_signals
         SET alert_status = 'acknowledged',
             acknowledged_by = $2,
             acknowledged_at = NOW(),
             acknowledged_note = $3,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, title, category, severity, source_name, source_url, published_at,
                   target_keywords, summary, recommended_action, alert_status,
                   acknowledged_by, acknowledged_at, acknowledged_note`,
        [id, reviewerName, note ?? null]
      );
      return result.rows[0] ? hydrateHorizonRow(result.rows[0]) : null;
    },

    async deleteHorizonSignal(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM horizon_signals WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listObsolescenceRecords(): Promise<PortfolioObsolescenceRecord[]> {
      const [obsRes, affRes] = await Promise.all([
        db.query<RawObsolescenceRow>(
          `SELECT id, name, category, version, eol_date, status, suggested_upgrade
           FROM portfolio_obsolescence ORDER BY id ASC`
        ),
        db.query<{ obsolescence_id: string; system_id: string; system_name: string }>(
          `SELECT obsolescence_id, system_id, system_name
           FROM obsolescence_affected_objects ORDER BY sort_order ASC, system_id ASC`
        )
      ]);

      const affectedById = new Map<string, Array<{ id: string; name: string }>>();
      for (const row of affRes.rows) {
        const list = affectedById.get(row.obsolescence_id) ?? [];
        list.push({ id: row.system_id, name: row.system_name });
        affectedById.set(row.obsolescence_id, list);
      }

      return obsRes.rows.map((row) => hydrateObsolescenceRow(row, affectedById.get(row.id) ?? []));
    },

    async upsertObsolescenceRecord(
      item: PortfolioObsolescenceRecord
    ): Promise<PortfolioObsolescenceRecord> {
      return db.withTransaction(async (tx) => {
        const res = await tx.query<RawObsolescenceRow>(
          `INSERT INTO portfolio_obsolescence (
             id, name, category, version, eol_date, status, suggested_upgrade, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             category = EXCLUDED.category,
             version = EXCLUDED.version,
             eol_date = EXCLUDED.eol_date,
             status = EXCLUDED.status,
             suggested_upgrade = EXCLUDED.suggested_upgrade,
             updated_at = NOW()
           RETURNING id, name, category, version, eol_date, status, suggested_upgrade`,
          [
            item.id,
            item.name,
            item.category ?? "Komponent",
            item.version ?? "",
            item.eolDate ?? null,
            item.status ?? "EOL_APPROACHING",
            item.suggestedUpgrade ?? null
          ]
        );

        await tx.query("DELETE FROM obsolescence_affected_objects WHERE obsolescence_id = $1", [item.id]);
        const affected = Array.isArray(item.affectedSystems) ? item.affectedSystems : [];
        for (let i = 0; i < affected.length; i += 1) {
          const sys = affected[i];
          await tx.query(
            `INSERT INTO obsolescence_affected_objects (obsolescence_id, sort_order, system_id, system_name)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (obsolescence_id, system_id) DO UPDATE SET
               sort_order = EXCLUDED.sort_order,
               system_name = EXCLUDED.system_name`,
            [item.id, i, sys.id || sys.name, sys.name || sys.id]
          );
        }

        return hydrateObsolescenceRow(res.rows[0], affected);
      });
    },

    async listReplacementCandidates(): Promise<PortfolioReplacementCandidateRecord[]> {
      const result = await db.query<RawReplacementAnalysisRow>(
        `SELECT id, target_object_id, name, domain, current_cost_sek, tech_debt_years, criticality,
                replacement_object_id, replacement_system_name, target_cost_sek, status, rationale
         FROM replacement_analyses ORDER BY id ASC`
      );
      return result.rows.map(hydrateReplacementAnalysisRow);
    },

    async upsertReplacementCandidate(
      item: PortfolioReplacementCandidateRecord
    ): Promise<PortfolioReplacementCandidateRecord> {
      const result = await db.query<RawReplacementAnalysisRow>(
        `INSERT INTO replacement_analyses (
           id, target_object_id, name, domain, current_cost_sek, tech_debt_years, criticality,
           replacement_object_id, replacement_system_name, target_cost_sek, status, rationale, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
         ON CONFLICT (id) DO UPDATE SET
           target_object_id = EXCLUDED.target_object_id,
           name = EXCLUDED.name,
           domain = EXCLUDED.domain,
           current_cost_sek = EXCLUDED.current_cost_sek,
           tech_debt_years = EXCLUDED.tech_debt_years,
           criticality = EXCLUDED.criticality,
           replacement_object_id = EXCLUDED.replacement_object_id,
           replacement_system_name = EXCLUDED.replacement_system_name,
           target_cost_sek = EXCLUDED.target_cost_sek,
           status = EXCLUDED.status,
           rationale = EXCLUDED.rationale,
           updated_at = NOW()
         RETURNING id, target_object_id, name, domain, current_cost_sek, tech_debt_years, criticality,
                   replacement_object_id, replacement_system_name, target_cost_sek, status, rationale`,
        [
          item.id,
          item.targetId ?? null,
          item.name,
          item.domain ?? null,
          item.currentCost ?? null,
          item.techDebtYears ?? null,
          item.criticality ?? null,
          item.replacementSystemId ?? null,
          item.replacementSystemName ?? null,
          item.targetCost ?? null,
          item.status ?? "Analyseras",
          item.rationale ?? null
        ]
      );
      return hydrateReplacementAnalysisRow(result.rows[0]);
    }
  };
}

export type PortfolioRepo = ReturnType<typeof createPortfolioRepo>;
