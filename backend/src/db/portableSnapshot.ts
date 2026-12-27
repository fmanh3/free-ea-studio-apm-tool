import crypto from "crypto";
import zlib from "zlib";
import { METAMODEL_VERSION } from "../../../shared";
import {
  type SqlDatabase,
  type SqlExecutor,
  parseJsonColumn,
  toIsoTimestamp
} from "./database";
import { checkDatabaseReadiness } from "./migrator";

export const SNAPSHOT_FORMAT = "free-apm-portable-snapshot-v1" as const;
export const SNAPSHOT_EXCLUDED_TABLES = ["user_sessions", "ws_tickets", "broker_ticket_nonces"] as const;
const MAX_DECOMPRESSED_SNAPSHOT_BYTES = 100 * 1024 * 1024;

type ColumnKind = "scalar" | "jsonb" | "timestamptz" | "bytea";

interface SnapshotColumnSpec {
  name: string;
  kind: ColumnKind;
}

interface SnapshotTableSpec {
  name: string;
  orderBy: string;
  columns: readonly SnapshotColumnSpec[];
  selfReferencingParentColumn?: string;
  serialSequenceColumn?: string;
}

const c = (name: string, kind: ColumnKind = "scalar"): SnapshotColumnSpec => ({ name, kind });

/**
 * Topologically ordered domain tables for lossless, version-independent PostgreSQL backup & restore.
 * Excludes transient auth/WS state (`user_sessions`, `ws_tickets`) by design (ADR 0021, ADR 0023).
 */
export const SNAPSHOT_TABLE_SPECS: readonly SnapshotTableSpec[] = [
  {
    name: "ea_nodes",
    orderBy: "id ASC",
    columns: [c("id"), c("type"), c("name"), c("description"), c("props", "jsonb"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")]
  },
  {
    name: "ea_edges",
    orderBy: "id ASC",
    columns: [
      c("id"), c("source_id"), c("target_id"), c("type"), c("coupling"), c("contract"), c("move"),
      c("creates"), c("reads"), c("updates"), c("via_component_ids", "jsonb"), c("props", "jsonb"),
      c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "quality_seals",
    orderBy: "node_id ASC",
    columns: [
      c("node_id"), c("status"), c("confirmed_by"), c("confirmed_by_email"), c("confirmed_at", "timestamptz"),
      c("needs_review"), c("needs_review_reason"), c("flagged_by"), c("flagged_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "technical_relation_reviews",
    orderBy: "object_id ASC",
    columns: [
      c("object_id"), c("object_type"), c("fingerprint"), c("reviewed_by"), c("reviewed_at", "timestamptz"), c("note")
    ]
  },
  {
    name: "lifecycle_records",
    orderBy: "id ASC",
    columns: [
      c("id"), c("component_id"), c("component_name"), c("eol_product_slug"), c("version_cycle"),
      c("full_version"), c("release_date"), c("eol_date"), c("extended_support_date"), c("lts"),
      c("source"), c("last_synced_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "replacements",
    orderBy: "id ASC",
    columns: [c("id"), c("app_id"), c("component_id"), c("version_id"), c("replacement_target_id"), c("notes"), c("updated_at", "timestamptz")]
  },
  {
    name: "horizon_signals",
    orderBy: "id ASC",
    columns: [
      c("id"), c("title"), c("category"), c("severity"), c("source_name"), c("source_url"), c("published_at"),
      c("target_keywords", "jsonb"), c("summary"), c("recommended_action"), c("alert_status"),
      c("acknowledged_by"), c("acknowledged_at", "timestamptz"), c("acknowledged_note"),
      c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "portfolio_obsolescence",
    orderBy: "id ASC",
    columns: [c("id"), c("name"), c("category"), c("version"), c("eol_date"), c("status"), c("payload", "jsonb"), c("updated_at", "timestamptz")]
  },
  {
    name: "portfolio_replacement_candidates",
    orderBy: "id ASC",
    columns: [c("id"), c("target_id"), c("name"), c("status"), c("payload", "jsonb"), c("updated_at", "timestamptz")]
  },
  {
    name: "proposals",
    orderBy: "id ASC",
    columns: [
      c("id"), c("proposal_category"), c("proposal_kind"), c("batch_id"), c("dedup_key"), c("status"),
      c("agent_source"), c("confidence"), c("payload", "jsonb"), c("reviewed_by"), c("reviewed_by_email"),
      c("reviewed_at", "timestamptz"), c("review_comment"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "ignored_dedup_keys",
    orderBy: "dedup_key ASC",
    columns: [c("dedup_key"), c("ignored_by"), c("reason"), c("created_at", "timestamptz")]
  },
  {
    name: "audit_events",
    orderBy: "created_at ASC, id ASC",
    columns: [
      c("id"), c("event_type"), c("entity_type"), c("entity_id"), c("actor_name"), c("actor_email"),
      c("auth_method"), c("source"), c("payload", "jsonb"), c("created_at", "timestamptz")
    ]
  },
  {
    name: "initiatives",
    orderBy: "id ASC",
    columns: [
      c("id"), c("name"), c("level"), c("parent_initiative_id"), c("status"), c("owner_team_id"),
      c("payload", "jsonb"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "initiative_impacts",
    orderBy: "id ASC",
    columns: [
      c("id"), c("initiative_id"), c("object_id"), c("object_name"), c("object_type"),
      c("change_type"), c("payload", "jsonb"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "scenarios",
    orderBy: "id ASC",
    columns: [c("id"), c("name"), c("description"), c("status"), c("payload", "jsonb"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")]
  },
  {
    name: "requirement_libraries",
    orderBy: "version_number ASC",
    columns: [c("version_number"), c("version_label"), c("published_at", "timestamptz"), c("published_by"), c("change_summary"), c("requirements", "jsonb")]
  },
  {
    name: "custom_requirements",
    orderBy: "id ASC",
    columns: [
      c("id"), c("initiative_id"), c("area"), c("title"), c("requirement_text"), c("must_or_should"),
      c("delivery_forms", "jsonb"), c("created_by"), c("created_at", "timestamptz")
    ]
  },
  {
    name: "procurements",
    orderBy: "id ASC",
    columns: [
      c("id"), c("initiative_id"), c("title"), c("type"), c("kravurval_state"),
      c("library_version_number"), c("payload", "jsonb"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "assessments",
    orderBy: "id ASC",
    columns: [
      c("id"), c("procurement_id"), c("decision_id"), c("option_id"), c("requirement_id"),
      c("varde"), c("lage"), c("payload", "jsonb"), c("revision"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "market_soundings",
    orderBy: "id ASC",
    columns: [
      c("id"), c("procurement_id"), c("decision_id"), c("option_name"), c("vendor_name"),
      c("vendor_domain"), c("status"), c("payload", "jsonb"), c("created_at", "timestamptz")
    ]
  },
  {
    name: "folders",
    orderBy: "id ASC",
    selfReferencingParentColumn: "parent_id",
    columns: [c("id"), c("name"), c("parent_id"), c("sort_order"), c("props", "jsonb"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")]
  },
  {
    name: "boards",
    orderBy: "id ASC",
    columns: [
      c("id"), c("folder_id"), c("name"), c("description"), c("pages", "jsonb"), c("props", "jsonb"),
      c("yjs_state", "bytea"), c("revision"), c("created_at", "timestamptz"), c("updated_at", "timestamptz")
    ]
  },
  {
    name: "page_versions",
    orderBy: "board_id ASC, page_id ASC, version_number ASC",
    columns: [
      c("id"), c("board_id"), c("page_id"), c("version_number"), c("page_name"), c("label"),
      c("saved_by"), c("saved_at", "timestamptz"), c("revision"), c("nodes", "jsonb"), c("edges", "jsonb")
    ]
  },
  {
    name: "yjs_room_updates",
    orderBy: "seq ASC",
    serialSequenceColumn: "seq",
    columns: [c("seq"), c("room_key"), c("instance_id"), c("update_bytes", "bytea"), c("created_at", "timestamptz")]
  }
];

export class SnapshotIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotIntegrityError";
  }
}

export interface PortableSnapshotManifest {
  format: typeof SNAPSHOT_FORMAT;
  exportedAt: string;
  sourceDialect: SqlDatabase["dialect"];
  sourceInstanceId: string | null;
  schemaVersion: string | null;
  appliedMigrations: string[];
  metamodelVersion: number;
  excludedTables: readonly string[];
  rowCounts: Record<string, number>;
  sha256: string;
}

export interface PortableSnapshotEnvelope {
  manifest: PortableSnapshotManifest;
  systemMetadata: Record<string, string>;
  tables: Record<string, Array<Record<string, unknown>>>;
}

export interface ExportPortableSnapshotOptions {
  sourceInstanceId?: string | null;
  migrationsDir?: string;
}

export interface RestorePortableSnapshotOptions {
  mode?: "empty-only" | "replace";
  appEnv?: string | null;
  confirmProductionReplace?: boolean;
  migrationsDir?: string;
}

export interface RestorePortableSnapshotResult {
  restoredTables: string[];
  totalRowsRestored: number;
  rowCounts: Record<string, number>;
  sourceInstanceId: string | null;
  metamodelVersion: number;
}

function encodeByteaValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Uint8Array) {
    return Buffer.from(raw).toString("base64");
  }
  if (typeof raw === "string") {
    if (raw.startsWith("\\x")) {
      return Buffer.from(raw.slice(2), "hex").toString("base64");
    }
    return raw;
  }
  throw new SnapshotIntegrityError("Oväntat format för binär BYTEA-kolumn vid export.");
}

function serializeColumnValue(raw: unknown, kind: ColumnKind): unknown {
  if (raw === null || raw === undefined) return null;
  if (kind === "jsonb") {
    return parseJsonColumn<unknown>(raw, {});
  }
  if (kind === "timestamptz") {
    return toIsoTimestamp(raw);
  }
  if (kind === "bytea") {
    return encodeByteaValue(raw);
  }
  return typeof raw === "bigint" ? Number(raw) : raw;
}

function deserializeColumnValue(raw: unknown, kind: ColumnKind): unknown {
  if (raw === null || raw === undefined) return null;
  if (kind === "jsonb") {
    return typeof raw === "string" ? raw : JSON.stringify(raw);
  }
  if (kind === "bytea") {
    if (typeof raw !== "string") {
      throw new SnapshotIntegrityError("Ogiltig base64-sträng för BYTEA-kolumn i snapshot.");
    }
    return Buffer.from(raw, "base64");
  }
  return raw;
}

function sortCanonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortCanonicalValue);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortCanonicalValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeSnapshotPayloadSha256(
  systemMetadata: Record<string, string>,
  tables: Record<string, Array<Record<string, unknown>>>
): string {
  const canonical = JSON.stringify(sortCanonicalValue({ systemMetadata, tables }));
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function encodeSnapshotGzip(snapshot: PortableSnapshotEnvelope): Buffer {
  return zlib.gzipSync(Buffer.from(JSON.stringify(snapshot), "utf8"));
}

export function decodeSnapshotBuffer(rawBuffer: Buffer | Uint8Array | string): PortableSnapshotEnvelope {
  let jsonText: string;
  if (typeof rawBuffer === "string") {
    jsonText = rawBuffer;
  } else {
    const buf = Buffer.from(rawBuffer);
    const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
    const uncompressed = isGzip
      ? zlib.gunzipSync(buf, { maxOutputLength: MAX_DECOMPRESSED_SNAPSHOT_BYTES })
      : buf;
    jsonText = uncompressed.toString("utf8");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new SnapshotIntegrityError(
      `Snapshot kunde inte tolkas som JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new SnapshotIntegrityError("Ogiltigt snapshot-format (saknar rot-objekt).");
  }
  const envelope = parsed as Partial<PortableSnapshotEnvelope>;
  if (!envelope.manifest || envelope.manifest.format !== SNAPSHOT_FORMAT || !envelope.tables || !envelope.systemMetadata) {
    throw new SnapshotIntegrityError(`Ogiltigt eller okänt snapshot-format (förväntade ${SNAPSHOT_FORMAT}).`);
  }
  return envelope as PortableSnapshotEnvelope;
}

export async function exportPortableSnapshot(
  db: SqlDatabase,
  options: ExportPortableSnapshotOptions = {}
): Promise<PortableSnapshotEnvelope> {
  const readiness = await checkDatabaseReadiness(db, { migrationsDir: options.migrationsDir });
  if (!readiness.databaseConnected || readiness.metamodelVersion === null) {
    throw new SnapshotIntegrityError(
      readiness.reason || "Databasen är inte redo för portabel snapshot-export."
    );
  }

  return db.withTransaction(async tx => {
    const migRows = await tx.query<{ version: string }>(
      "SELECT version FROM schema_migrations ORDER BY version ASC"
    );
    const metaRows = await tx.query<{ key: string; value: string }>(
      "SELECT key, value FROM system_metadata ORDER BY key ASC"
    );

    const systemMetadata: Record<string, string> = {};
    for (const row of metaRows.rows) {
      systemMetadata[row.key] = String(row.value);
    }

    const tables: Record<string, Array<Record<string, unknown>>> = {};
    const rowCounts: Record<string, number> = {};

    for (const spec of SNAPSHOT_TABLE_SPECS) {
      const colList = spec.columns.map(col => col.name).join(", ");
      const res = await tx.query<Record<string, unknown>>(
        `SELECT ${colList} FROM ${spec.name} ORDER BY ${spec.orderBy}`
      );
      const serializedRows = res.rows.map(row => {
        const out: Record<string, unknown> = {};
        for (const col of spec.columns) {
          out[col.name] = serializeColumnValue(row[col.name], col.kind);
        }
        return out;
      });
      tables[spec.name] = serializedRows;
      rowCounts[spec.name] = serializedRows.length;
    }

    const sha256 = computeSnapshotPayloadSha256(systemMetadata, tables);
    return {
      manifest: {
        format: SNAPSHOT_FORMAT,
        exportedAt: new Date().toISOString(),
        sourceDialect: db.dialect,
        sourceInstanceId: options.sourceInstanceId ? String(options.sourceInstanceId) : null,
        schemaVersion: readiness.schemaVersion,
        appliedMigrations: migRows.rows.map(r => r.version),
        metamodelVersion: readiness.metamodelVersion ?? METAMODEL_VERSION,
        excludedTables: [...SNAPSHOT_EXCLUDED_TABLES],
        rowCounts,
        sha256
      },
      systemMetadata,
      tables
    };
  });
}

async function insertSnapshotRow(
  tx: SqlExecutor,
  spec: SnapshotTableSpec,
  row: Record<string, unknown>,
  overrideNullColumn?: string
): Promise<void> {
  const cols = spec.columns.map(col => col.name).join(", ");
  const placeholders = spec.columns
    .map((col, idx) => {
      const n = idx + 1;
      if (col.kind === "jsonb") return `$${n}::jsonb`;
      if (col.kind === "timestamptz") return `$${n}::timestamptz`;
      return `$${n}`;
    })
    .join(", ");
  const params = spec.columns.map(col => {
    if (overrideNullColumn && col.name === overrideNullColumn) return null;
    return deserializeColumnValue(row[col.name], col.kind);
  });

  await tx.query(`INSERT INTO ${spec.name} (${cols}) VALUES (${placeholders})`, params);
}

export async function restorePortableSnapshot(
  db: SqlDatabase,
  snapshotOrBuffer: PortableSnapshotEnvelope | Buffer | Uint8Array | string,
  options: RestorePortableSnapshotOptions = {}
): Promise<RestorePortableSnapshotResult> {
  const envelope =
    snapshotOrBuffer instanceof Uint8Array || typeof snapshotOrBuffer === "string"
      ? decodeSnapshotBuffer(snapshotOrBuffer)
      : snapshotOrBuffer;

  const { manifest, systemMetadata, tables } = envelope;
  if (!manifest || manifest.format !== SNAPSHOT_FORMAT || !tables || !systemMetadata) {
    throw new SnapshotIntegrityError(`Ogiltigt snapshot-format (förväntade ${SNAPSHOT_FORMAT}).`);
  }

  for (const excluded of SNAPSHOT_EXCLUDED_TABLES) {
    if (Object.hasOwn(tables, excluded)) {
      throw new SnapshotIntegrityError(`Snapshot innehåller förbjuden sessionstabell '${excluded}'.`);
    }
  }

  if (manifest.metamodelVersion !== METAMODEL_VERSION) {
    throw new SnapshotIntegrityError(
      `Metamodellversion i snapshot (${manifest.metamodelVersion}) matchar inte applikationens version (${METAMODEL_VERSION}).`
    );
  }

  const expectedSha = computeSnapshotPayloadSha256(systemMetadata, tables);
  if (manifest.sha256 !== expectedSha) {
    throw new SnapshotIntegrityError(
      `SHA-256-kontrollsumma stämmer inte för snapshot (förväntade ${expectedSha}, fick ${manifest.sha256}).`
    );
  }

  const mode = options.mode ?? "empty-only";
  const rawAppEnv = (options.appEnv ?? "").trim().toLowerCase();
  if (mode === "replace" && (rawAppEnv === "production" || rawAppEnv === "prod") && !options.confirmProductionReplace) {
    throw new Error(
      "Återställning med mode='replace' i produktionsmiljö kräver uttrycklig confirmProductionReplace=true (ADR 0023)."
    );
  }

  const readiness = await checkDatabaseReadiness(db, { migrationsDir: options.migrationsDir });
  if (!readiness.ready) {
    throw new SnapshotIntegrityError(
      readiness.reason || "Måldatabasen måste vara migrerad och redo innan återställning."
    );
  }

  const missingMigrations = manifest.appliedMigrations.filter(
    ver => readiness.expectedSchemaVersion !== null && ver > readiness.expectedSchemaVersion
  );
  if (missingMigrations.length > 0) {
    throw new SnapshotIntegrityError(
      `Snapshot kommer från nyare schemamigrering (${missingMigrations.join(", ")}) än måldatabasen.`
    );
  }

  return db.withTransaction(async tx => {
    if (mode === "empty-only") {
      for (const spec of SNAPSHOT_TABLE_SPECS) {
        const cntRes = await tx.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM ${spec.name}`);
        if (Number(cntRes.rows[0]?.cnt ?? 0) > 0) {
          throw new Error(
            `Måldatabasen är inte tom (tabellen '${spec.name}' innehåller rader). Använd mode='replace' om överskrivning är avsiktlig.`
          );
        }
      }
    } else {
      const truncateList = SNAPSHOT_TABLE_SPECS.map(spec => spec.name).join(", ");
      await tx.exec(`TRUNCATE TABLE ${truncateList} RESTART IDENTITY CASCADE`);
    }

    for (const [key, value] of Object.entries(systemMetadata)) {
      await tx.query(
        `INSERT INTO system_metadata (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, String(value)]
      );
    }

    const restoredTables: string[] = [];
    const rowCounts: Record<string, number> = {};
    let totalRowsRestored = 0;

    for (const spec of SNAPSHOT_TABLE_SPECS) {
      const rows = Array.isArray(tables[spec.name]) ? tables[spec.name] : [];
      for (const row of rows) {
        await insertSnapshotRow(tx, spec, row, spec.selfReferencingParentColumn);
      }

      if (spec.selfReferencingParentColumn) {
        const parentCol = spec.selfReferencingParentColumn;
        for (const row of rows) {
          const parentVal = row[parentCol];
          if (parentVal !== null && parentVal !== undefined) {
            await tx.query(`UPDATE ${spec.name} SET ${parentCol} = $2 WHERE id = $1`, [row.id, parentVal]);
          }
        }
      }

      if (spec.serialSequenceColumn) {
        const seqCol = spec.serialSequenceColumn;
        await tx.query(
          `SELECT setval(
             pg_get_serial_sequence('${spec.name}', '${seqCol}'),
             COALESCE((SELECT MAX(${seqCol}) FROM ${spec.name}), 1),
             (SELECT COUNT(*) > 0 FROM ${spec.name})
           )`
        );
      }

      restoredTables.push(spec.name);
      rowCounts[spec.name] = rows.length;
      totalRowsRestored += rows.length;
    }

    return {
      restoredTables,
      totalRowsRestored,
      rowCounts,
      sourceInstanceId: manifest.sourceInstanceId,
      metamodelVersion: manifest.metamodelVersion
    };
  });
}
