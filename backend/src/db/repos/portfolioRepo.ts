import type { AppComponentVersionBinding, ComponentVersionRecord } from "../../services/lifecycleEngine";
import type { HorizonSignalCategory, HorizonSeverity, RawEcosystemSignal } from "../../services/horizonEngine";
import { type SqlDatabase, type SqlExecutor, parseJsonColumn, toIsoTimestamp } from "../database";

export interface PortfolioObsolescenceRecord {
  id: string;
  name: string;
  category?: string;
  version?: string;
  eolDate?: string;
  status?: string;
  affectedSystems?: Array<{ id: string; name: string }>;
  suggestedUpgrade?: string;
  [key: string]: unknown;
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
  [key: string]: unknown;
}

export interface ReplacementRecord extends AppComponentVersionBinding {
  replacementTargetId?: string;
  updatedAt: string;
}

export interface StoredHorizonSignalRecord extends Required<Pick<RawEcosystemSignal, "id" | "title" | "category" | "severity" | "sourceName" | "publishedAt" | "targetKeywords" | "summary" | "recommendedAction">> {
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

interface RawReplacementRow extends Record<string, unknown> {
  id: string;
  app_id: string;
  component_id: string;
  version_id: string | null;
  replacement_target_id: string | null;
  notes: string | null;
  updated_at: unknown;
}

function hydrateReplacementRow(row: RawReplacementRow): ReplacementRecord {
  const rec: ReplacementRecord = {
    id: row.id,
    appId: row.app_id,
    componentId: row.component_id,
    updatedAt: toIsoTimestamp(row.updated_at)
  };
  if (row.version_id !== null) rec.versionId = row.version_id;
  if (row.replacement_target_id !== null) rec.replacementTargetId = row.replacement_target_id;
  if (row.notes !== null) rec.notes = row.notes;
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
    targetKeywords: parseJsonColumn<string[]>(row.target_keywords, []),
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

    async listReplacements(filter?: { appId?: string }): Promise<ReplacementRecord[]> {
      const result = filter?.appId
        ? await db.query<RawReplacementRow>(
            `SELECT id, app_id, component_id, version_id, replacement_target_id, notes, updated_at
             FROM replacements WHERE app_id = $1 ORDER BY id ASC`,
            [filter.appId]
          )
        : await db.query<RawReplacementRow>(
            `SELECT id, app_id, component_id, version_id, replacement_target_id, notes, updated_at
             FROM replacements ORDER BY id ASC`
          );
      return result.rows.map(hydrateReplacementRow);
    },

    async upsertReplacement(
      binding: AppComponentVersionBinding & { replacementTargetId?: string }
    ): Promise<ReplacementRecord> {
      const result = await db.query<RawReplacementRow>(
        `INSERT INTO replacements (id, app_id, component_id, version_id, replacement_target_id, notes, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (id) DO UPDATE SET
           app_id = EXCLUDED.app_id,
           component_id = EXCLUDED.component_id,
           version_id = EXCLUDED.version_id,
           replacement_target_id = EXCLUDED.replacement_target_id,
           notes = EXCLUDED.notes,
           updated_at = NOW()
         RETURNING id, app_id, component_id, version_id, replacement_target_id, notes, updated_at`,
        [
          binding.id,
          binding.appId,
          binding.componentId,
          binding.versionId ?? null,
          binding.replacementTargetId ?? null,
          binding.notes ?? null
        ]
      );
      return hydrateReplacementRow(result.rows[0]);
    },

    async deleteReplacement(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM replacements WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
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
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, NOW())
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
          JSON.stringify(signal.targetKeywords ?? []),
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
      const result = await db.query<{ payload: unknown }>(
        "SELECT payload FROM portfolio_obsolescence ORDER BY id ASC"
      );
      return result.rows.map((row) =>
        parseJsonColumn<PortfolioObsolescenceRecord>(row.payload, {} as PortfolioObsolescenceRecord)
      );
    },

    async upsertObsolescenceRecord(
      item: PortfolioObsolescenceRecord
    ): Promise<PortfolioObsolescenceRecord> {
      const result = await db.query<{ payload: unknown }>(
        `INSERT INTO portfolio_obsolescence (id, name, category, version, eol_date, status, payload, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           category = EXCLUDED.category,
           version = EXCLUDED.version,
           eol_date = EXCLUDED.eol_date,
           status = EXCLUDED.status,
           payload = EXCLUDED.payload,
           updated_at = NOW()
         RETURNING payload`,
        [
          item.id,
          item.name,
          item.category ?? "Komponent",
          item.version ?? "",
          item.eolDate ?? null,
          item.status ?? "EOL_APPROACHING",
          JSON.stringify(item)
        ]
      );
      return parseJsonColumn<PortfolioObsolescenceRecord>(result.rows[0].payload, item);
    },

    async listReplacementCandidates(): Promise<PortfolioReplacementCandidateRecord[]> {
      const result = await db.query<{ payload: unknown }>(
        "SELECT payload FROM portfolio_replacement_candidates ORDER BY id ASC"
      );
      return result.rows.map((row) =>
        parseJsonColumn<PortfolioReplacementCandidateRecord>(
          row.payload,
          {} as PortfolioReplacementCandidateRecord
        )
      );
    },

    async upsertReplacementCandidate(
      item: PortfolioReplacementCandidateRecord
    ): Promise<PortfolioReplacementCandidateRecord> {
      const result = await db.query<{ payload: unknown }>(
        `INSERT INTO portfolio_replacement_candidates (id, target_id, name, status, payload, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET
           target_id = EXCLUDED.target_id,
           name = EXCLUDED.name,
           status = EXCLUDED.status,
           payload = EXCLUDED.payload,
           updated_at = NOW()
         RETURNING payload`,
        [
          item.id,
          item.targetId ?? item.id,
          item.name,
          item.status ?? "Analyseras",
          JSON.stringify(item)
        ]
      );
      return parseJsonColumn<PortfolioReplacementCandidateRecord>(result.rows[0].payload, item);
    }
  };
}

export type PortfolioRepo = ReturnType<typeof createPortfolioRepo>;
