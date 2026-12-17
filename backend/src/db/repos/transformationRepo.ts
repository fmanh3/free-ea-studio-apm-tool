import type { StoredCellAssessment } from "../../services/assessmentEngine";
import type { InitiativeImpactRow, InitiativeRecord } from "../../services/initiativesEngine";
import type { ProcurementRecord } from "../../services/procurementEngine";
import type { CustomRequirementRecord, RequirementLibraryVersion } from "../../services/requirementsEngine";
import {
  OptimisticLockConflictError,
  type SqlDatabase,
  parseJsonColumn,
  toIsoTimestamp
} from "../database";

export interface VersionedEntity<T> {
  record: T;
  revision: number;
  updatedAt: string;
}

export interface ScenarioRecord {
  id: string;
  name: string;
  description: string;
  status: string;
  [key: string]: unknown;
}

export interface MarketSoundingRecord {
  id: string;
  procurementId: string;
  decisionId?: string;
  optionName: string;
  vendorName: string;
  vendorDomain?: string;
  status: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface RawRevisionPayloadRow extends Record<string, unknown> {
  id: string;
  payload: unknown;
  revision: number;
  updated_at: unknown;
}

interface RawScenarioRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  status: string;
  payload: unknown;
  revision: number;
  updated_at: unknown;
}

interface RawLibraryRow extends Record<string, unknown> {
  version_number: number;
  version_label: string;
  published_at: unknown;
  published_by: string;
  change_summary: string;
  requirements: unknown;
}

interface RawCustomReqRow extends Record<string, unknown> {
  id: string;
  initiative_id: string | null;
  area: string;
  title: string;
  requirement_text: string;
  must_or_should: "Skall" | "Bör";
  delivery_forms: unknown;
  created_by: string;
  created_at: unknown;
}

interface RawSoundingRow extends Record<string, unknown> {
  id: string;
  procurement_id: string;
  decision_id: string | null;
  option_name: string;
  vendor_name: string;
  vendor_domain: string | null;
  status: string;
  payload: unknown;
  created_at: unknown;
}

function hydrateSoundingRow(row: RawSoundingRow): MarketSoundingRecord {
  const rec: MarketSoundingRecord = {
    id: row.id,
    procurementId: row.procurement_id,
    optionName: row.option_name,
    vendorName: row.vendor_name,
    status: row.status,
    payload: parseJsonColumn<Record<string, unknown>>(row.payload, {}),
    createdAt: toIsoTimestamp(row.created_at)
  };
  if (row.decision_id !== null) rec.decisionId = row.decision_id;
  if (row.vendor_domain !== null) rec.vendorDomain = row.vendor_domain;
  return rec;
}

async function assertExpectedRevision(
  tx: Pick<SqlDatabase, "query">,
  table: "initiatives" | "scenarios" | "procurements" | "assessments",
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

export function createTransformationRepo(db: SqlDatabase) {
  return {
    async listInitiatives(): Promise<Array<VersionedEntity<InitiativeRecord>>> {
      const result = await db.query<RawRevisionPayloadRow>(
        "SELECT id, payload, revision, updated_at FROM initiatives ORDER BY id ASC"
      );
      return result.rows.map((row) => ({
        record: parseJsonColumn<InitiativeRecord>(row.payload, {} as InitiativeRecord),
        revision: Number(row.revision),
        updatedAt: toIsoTimestamp(row.updated_at)
      }));
    },

    async getInitiativeById(id: string): Promise<VersionedEntity<InitiativeRecord> | null> {
      const result = await db.query<RawRevisionPayloadRow>(
        "SELECT id, payload, revision, updated_at FROM initiatives WHERE id = $1",
        [id]
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        record: parseJsonColumn<InitiativeRecord>(row.payload, {} as InitiativeRecord),
        revision: Number(row.revision),
        updatedAt: toIsoTimestamp(row.updated_at)
      };
    },

    async upsertInitiative(
      initiative: InitiativeRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<InitiativeRecord>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "initiatives", initiative.id, options?.expectedRevision);
        const saved = await tx.query<RawRevisionPayloadRow>(
          `INSERT INTO initiatives (
             id, name, level, parent_initiative_id, status, owner_team_id, payload, revision, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             level = EXCLUDED.level,
             parent_initiative_id = EXCLUDED.parent_initiative_id,
             status = EXCLUDED.status,
             owner_team_id = EXCLUDED.owner_team_id,
             payload = EXCLUDED.payload,
             revision = initiatives.revision + 1,
             updated_at = NOW()
           RETURNING id, payload, revision, updated_at`,
          [
            initiative.id,
            initiative.name,
            initiative.level,
            initiative.parentInitiativeId ?? null,
            initiative.status,
            initiative.ownerTeamId ?? null,
            JSON.stringify(initiative)
          ]
        );

        await tx.query("DELETE FROM initiative_impacts WHERE initiative_id = $1", [initiative.id]);
        for (const impact of initiative.impacts) {
          await tx.query(
            `INSERT INTO initiative_impacts (
               id, initiative_id, object_id, object_name, object_type, change_type, payload, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())`,
            [
              impact.id,
              initiative.id,
              impact.objectId,
              impact.objectName,
              impact.objectType,
              impact.changeType,
              JSON.stringify(impact)
            ]
          );
        }

        const row = saved.rows[0];
        return {
          record: parseJsonColumn<InitiativeRecord>(row.payload, initiative),
          revision: Number(row.revision),
          updatedAt: toIsoTimestamp(row.updated_at)
        };
      });
    },

    async listImpactsForObject(objectId: string): Promise<Array<{ initiativeId: string; impact: InitiativeImpactRow }>> {
      const result = await db.query<{ initiative_id: string; payload: unknown }>(
        "SELECT initiative_id, payload FROM initiative_impacts WHERE object_id = $1 ORDER BY initiative_id ASC, id ASC",
        [objectId]
      );
      return result.rows.map((row) => ({
        initiativeId: row.initiative_id,
        impact: parseJsonColumn<InitiativeImpactRow>(row.payload, {} as InitiativeImpactRow)
      }));
    },

    async deleteInitiative(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM initiatives WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listScenarios(): Promise<Array<VersionedEntity<ScenarioRecord>>> {
      const result = await db.query<RawScenarioRow>(
        "SELECT id, name, description, status, payload, revision, updated_at FROM scenarios ORDER BY id ASC"
      );
      return result.rows.map((row) => {
        const extra = parseJsonColumn<Record<string, unknown>>(row.payload, {});
        return {
          record: { ...extra, id: row.id, name: row.name, description: row.description, status: row.status },
          revision: Number(row.revision),
          updatedAt: toIsoTimestamp(row.updated_at)
        };
      });
    },

    async upsertScenario(
      scenario: ScenarioRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<ScenarioRecord>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "scenarios", scenario.id, options?.expectedRevision);
        const result = await tx.query<RawScenarioRow>(
          `INSERT INTO scenarios (id, name, description, status, payload, revision, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             status = EXCLUDED.status,
             payload = EXCLUDED.payload,
             revision = scenarios.revision + 1,
             updated_at = NOW()
           RETURNING id, name, description, status, payload, revision, updated_at`,
          [scenario.id, scenario.name, scenario.description, scenario.status, JSON.stringify(scenario)]
        );
        const row = result.rows[0];
        return {
          record: parseJsonColumn<ScenarioRecord>(row.payload, scenario),
          revision: Number(row.revision),
          updatedAt: toIsoTimestamp(row.updated_at)
        };
      });
    },

    async upsertRequirementLibraryVersion(
      version: RequirementLibraryVersion
    ): Promise<RequirementLibraryVersion> {
      const result = await db.query<RawLibraryRow>(
        `INSERT INTO requirement_libraries (
           version_number, version_label, published_at, published_by, change_summary, requirements
         )
         VALUES ($1, $2, $3::timestamptz, $4, $5, $6::jsonb)
         ON CONFLICT (version_number) DO UPDATE SET
           version_label = EXCLUDED.version_label,
           published_at = EXCLUDED.published_at,
           published_by = EXCLUDED.published_by,
           change_summary = EXCLUDED.change_summary,
           requirements = EXCLUDED.requirements
         RETURNING version_number, version_label, published_at, published_by, change_summary, requirements`,
        [
          version.versionNumber,
          version.versionLabel,
          version.publishedAt,
          version.publishedBy,
          version.changeSummary,
          JSON.stringify(version.requirements)
        ]
      );
      const row = result.rows[0];
      return {
        versionNumber: Number(row.version_number),
        versionLabel: row.version_label,
        publishedAt: toIsoTimestamp(row.published_at),
        publishedBy: row.published_by,
        immutable: true,
        changeSummary: row.change_summary,
        requirements: parseJsonColumn(row.requirements, [])
      };
    },

    async listRequirementLibraryVersions(): Promise<RequirementLibraryVersion[]> {
      const result = await db.query<RawLibraryRow>(
        `SELECT version_number, version_label, published_at, published_by, change_summary, requirements
         FROM requirement_libraries ORDER BY version_number ASC`
      );
      return result.rows.map((row) => ({
        versionNumber: Number(row.version_number),
        versionLabel: row.version_label,
        publishedAt: toIsoTimestamp(row.published_at),
        publishedBy: row.published_by,
        immutable: true,
        changeSummary: row.change_summary,
        requirements: parseJsonColumn(row.requirements, [])
      }));
    },

    async upsertCustomRequirement(req: CustomRequirementRecord): Promise<CustomRequirementRecord> {
      const deliveryForms = req.deliveryForms ?? req.leveransformer ?? [];
      const result = await db.query<RawCustomReqRow>(
        `INSERT INTO custom_requirements (
           id, initiative_id, area, title, requirement_text, must_or_should,
           delivery_forms, created_by, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::timestamptz)
         ON CONFLICT (id) DO UPDATE SET
           initiative_id = EXCLUDED.initiative_id,
           area = EXCLUDED.area,
           title = EXCLUDED.title,
           requirement_text = EXCLUDED.requirement_text,
           must_or_should = EXCLUDED.must_or_should,
           delivery_forms = EXCLUDED.delivery_forms
         RETURNING id, initiative_id, area, title, requirement_text, must_or_should,
                   delivery_forms, created_by, created_at`,
        [
          req.id,
          req.initiativeId ?? null,
          req.area,
          req.title,
          req.requirementText,
          req.mustOrShould,
          JSON.stringify(deliveryForms),
          req.createdBy,
          req.createdAt || new Date().toISOString()
        ]
      );
      const row = result.rows[0];
      const forms = parseJsonColumn<CustomRequirementRecord["leveransformer"]>(row.delivery_forms, []);
      return {
        id: row.id,
        initiativeId: row.initiative_id ?? undefined,
        area: row.area,
        title: row.title,
        requirementText: row.requirement_text,
        mustOrShould: row.must_or_should,
        deliveryForms: forms,
        leveransformer: forms,
        createdBy: row.created_by,
        createdAt: toIsoTimestamp(row.created_at)
      };
    },

    async listCustomRequirements(filter?: { initiativeId?: string }): Promise<CustomRequirementRecord[]> {
      const result = filter?.initiativeId
        ? await db.query<RawCustomReqRow>(
            `SELECT id, initiative_id, area, title, requirement_text, must_or_should,
                    delivery_forms, created_by, created_at
             FROM custom_requirements WHERE initiative_id = $1 ORDER BY id ASC`,
            [filter.initiativeId]
          )
        : await db.query<RawCustomReqRow>(
            `SELECT id, initiative_id, area, title, requirement_text, must_or_should,
                    delivery_forms, created_by, created_at
             FROM custom_requirements ORDER BY id ASC`
          );
      return result.rows.map((row) => {
        const forms = parseJsonColumn<CustomRequirementRecord["leveransformer"]>(row.delivery_forms, []);
        return {
          id: row.id,
          initiativeId: row.initiative_id ?? undefined,
          area: row.area,
          title: row.title,
          requirementText: row.requirement_text,
          mustOrShould: row.must_or_should,
          deliveryForms: forms,
          leveransformer: forms,
          createdBy: row.created_by,
          createdAt: toIsoTimestamp(row.created_at)
        };
      });
    },

    async listProcurements(): Promise<Array<VersionedEntity<ProcurementRecord>>> {
      const result = await db.query<RawRevisionPayloadRow>(
        "SELECT id, payload, revision, updated_at FROM procurements ORDER BY id ASC"
      );
      return result.rows.map((row) => ({
        record: parseJsonColumn<ProcurementRecord>(row.payload, {} as ProcurementRecord),
        revision: Number(row.revision),
        updatedAt: toIsoTimestamp(row.updated_at)
      }));
    },

    async getProcurementById(id: string): Promise<VersionedEntity<ProcurementRecord> | null> {
      const result = await db.query<RawRevisionPayloadRow>(
        "SELECT id, payload, revision, updated_at FROM procurements WHERE id = $1",
        [id]
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        record: parseJsonColumn<ProcurementRecord>(row.payload, {} as ProcurementRecord),
        revision: Number(row.revision),
        updatedAt: toIsoTimestamp(row.updated_at)
      };
    },

    async upsertProcurement(
      procurement: ProcurementRecord,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<ProcurementRecord>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "procurements", procurement.id, options?.expectedRevision);
        const result = await tx.query<RawRevisionPayloadRow>(
          `INSERT INTO procurements (
             id, initiative_id, title, type, kravurval_state, library_version_number,
             payload, revision, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             initiative_id = EXCLUDED.initiative_id,
             title = EXCLUDED.title,
             type = EXCLUDED.type,
             kravurval_state = EXCLUDED.kravurval_state,
             library_version_number = EXCLUDED.library_version_number,
             payload = EXCLUDED.payload,
             revision = procurements.revision + 1,
             updated_at = NOW()
           RETURNING id, payload, revision, updated_at`,
          [
            procurement.id,
            procurement.initiativeId,
            procurement.title,
            procurement.type,
            procurement.kravurvalState,
            procurement.libraryVersionNumber,
            JSON.stringify(procurement)
          ]
        );
        const row = result.rows[0];
        return {
          record: parseJsonColumn<ProcurementRecord>(row.payload, procurement),
          revision: Number(row.revision),
          updatedAt: toIsoTimestamp(row.updated_at)
        };
      });
    },

    async deleteProcurement(id: string): Promise<boolean> {
      const result = await db.query("DELETE FROM procurements WHERE id = $1", [id]);
      return (result.rowCount ?? 0) > 0;
    },

    async listAssessmentsForProcurement(
      procurementId: string
    ): Promise<Array<VersionedEntity<StoredCellAssessment>>> {
      const result = await db.query<RawRevisionPayloadRow>(
        "SELECT id, payload, revision, updated_at FROM assessments WHERE procurement_id = $1 ORDER BY id ASC",
        [procurementId]
      );
      return result.rows.map((row) => ({
        record: parseJsonColumn<StoredCellAssessment>(row.payload, {} as StoredCellAssessment),
        revision: Number(row.revision),
        updatedAt: toIsoTimestamp(row.updated_at)
      }));
    },

    async upsertAssessment(
      assessment: StoredCellAssessment,
      options?: { expectedRevision?: number }
    ): Promise<VersionedEntity<StoredCellAssessment>> {
      return db.withTransaction(async (tx) => {
        await assertExpectedRevision(tx, "assessments", assessment.id, options?.expectedRevision);
        const result = await tx.query<RawRevisionPayloadRow>(
          `INSERT INTO assessments (
             id, procurement_id, decision_id, option_id, requirement_id, varde, lage,
             payload, revision, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 1, NOW())
           ON CONFLICT (id) DO UPDATE SET
             varde = EXCLUDED.varde,
             lage = EXCLUDED.lage,
             payload = EXCLUDED.payload,
             revision = assessments.revision + 1,
             updated_at = NOW()
           RETURNING id, payload, revision, updated_at`,
          [
            assessment.id,
            assessment.procurementId,
            assessment.decisionId,
            assessment.optionId,
            assessment.requirementId,
            assessment.varde,
            assessment.lage,
            JSON.stringify(assessment)
          ]
        );
        const row = result.rows[0];
        return {
          record: parseJsonColumn<StoredCellAssessment>(row.payload, assessment),
          revision: Number(row.revision),
          updatedAt: toIsoTimestamp(row.updated_at)
        };
      });
    },

    async recordMarketSounding(
      sounding: Omit<MarketSoundingRecord, "createdAt">
    ): Promise<MarketSoundingRecord> {
      const result = await db.query<RawSoundingRow>(
        `INSERT INTO market_soundings (
           id, procurement_id, decision_id, option_name, vendor_name, vendor_domain, status, payload
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           decision_id = EXCLUDED.decision_id,
           option_name = EXCLUDED.option_name,
           vendor_name = EXCLUDED.vendor_name,
           vendor_domain = EXCLUDED.vendor_domain,
           status = EXCLUDED.status,
           payload = EXCLUDED.payload
         RETURNING id, procurement_id, decision_id, option_name, vendor_name, vendor_domain, status, payload, created_at`,
        [
          sounding.id,
          sounding.procurementId,
          sounding.decisionId ?? null,
          sounding.optionName,
          sounding.vendorName,
          sounding.vendorDomain ?? null,
          sounding.status,
          JSON.stringify(sounding.payload)
        ]
      );
      return hydrateSoundingRow(result.rows[0]);
    },

    async listMarketSoundings(procurementId: string): Promise<MarketSoundingRecord[]> {
      const result = await db.query<RawSoundingRow>(
        `SELECT id, procurement_id, decision_id, option_name, vendor_name, vendor_domain, status, payload, created_at
         FROM market_soundings WHERE procurement_id = $1 ORDER BY created_at DESC, id ASC`,
        [procurementId]
      );
      return result.rows.map(hydrateSoundingRow);
    }
  };
}

export type TransformationRepo = ReturnType<typeof createTransformationRepo>;
