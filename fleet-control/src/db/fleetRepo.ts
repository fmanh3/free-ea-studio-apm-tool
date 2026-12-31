import crypto from "crypto";
import { parseJsonColumn, toIsoTimestamp, type SqlDatabase } from "./database";
import type {
  FleetAuditEventRecord,
  FleetInstanceRecord,
  FleetReleaseChannelRecord,
  InstanceAppEnv,
  InstanceKind,
  InstanceStatus,
  ReleaseChannel,
  DatabaseDriverType
} from "../ports/fleetPorts";

interface RawInstanceRow extends Record<string, unknown> {
  instance_id: string;
  kind: InstanceKind;
  display_name: string;
  status: InstanceStatus;
  app_env: InstanceAppEnv;
  release_channel: ReleaseChannel;
  current_release_sha: string;
  previous_release_sha: string | null;
  service_url: string | null;
  allowed_domains: unknown;
  db_driver: DatabaseDriverType;
  db_provider_meta: unknown;
  expires_at: unknown;
  archive_gcs_uri: string | null;
  archive_sha256: string | null;
  created_by: string;
  created_at: unknown;
  updated_at: unknown;
}

interface RawAuditRow extends Record<string, unknown> {
  id: string;
  instance_id: string;
  event_type: string;
  actor_email: string;
  details: unknown;
  created_at: unknown;
}

interface RawChannelRow extends Record<string, unknown> {
  channel: "canary" | "stable";
  target_release_sha: string;
  updated_by: string;
  updated_at: unknown;
}

export interface FleetAdminSessionRecord {
  email: string;
  name: string;
  picture?: string;
  expiresAt: string;
}

/**
 * Derives a non-reversible HKDF-SHA256 lookup digest for admin bearer session tokens.
 */
export function deriveAdminSessionHash(rawToken: string): string {
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(rawToken, "utf8"),
    Buffer.from("free-apm-control-admin-session-v1", "utf8"),
    Buffer.from("admin-session-lookup", "utf8"),
    32
  );
  return Buffer.from(derived).toString("hex");
}

interface RawAdminSessionRow extends Record<string, unknown> {
  token_hash: string;
  email: string;
  name: string;
  picture: string | null;
  expires_at: unknown;
}

function mapInstanceRow(row: RawInstanceRow): FleetInstanceRecord {
  return {
    instanceId: row.instance_id,
    kind: row.kind,
    displayName: row.display_name,
    status: row.status,
    appEnv: row.app_env,
    releaseChannel: row.release_channel,
    currentReleaseSha: row.current_release_sha,
    previousReleaseSha: row.previous_release_sha ?? null,
    serviceUrl: row.service_url ?? null,
    allowedDomains: parseJsonColumn<string[]>(row.allowed_domains, []),
    dbDriver: row.db_driver,
    dbProviderMeta: parseJsonColumn<Record<string, unknown>>(row.db_provider_meta, {}),
    expiresAt: row.expires_at ? toIsoTimestamp(row.expires_at) : null,
    archiveGcsUri: row.archive_gcs_uri ?? null,
    archiveSha256: row.archive_sha256 ?? null,
    createdBy: row.created_by,
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

export function createFleetRepo(db: SqlDatabase) {
  return {
    async upsertInstance(record: Omit<FleetInstanceRecord, "createdAt" | "updatedAt"> & { nowIso: string }): Promise<FleetInstanceRecord> {
      const res = await db.query<RawInstanceRow>(
        `INSERT INTO fleet_instances (
           instance_id, kind, display_name, status, app_env, release_channel,
           current_release_sha, previous_release_sha, service_url, allowed_domains,
           db_driver, db_provider_meta, expires_at, archive_gcs_uri, archive_sha256,
           created_by, created_at, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10::jsonb,
           $11, $12::jsonb, $13::timestamptz, $14, $15,
           $16, $17::timestamptz, $17::timestamptz
         )
         ON CONFLICT (instance_id) DO UPDATE SET
           kind = EXCLUDED.kind,
           display_name = EXCLUDED.display_name,
           status = EXCLUDED.status,
           app_env = EXCLUDED.app_env,
           release_channel = EXCLUDED.release_channel,
           current_release_sha = EXCLUDED.current_release_sha,
           previous_release_sha = EXCLUDED.previous_release_sha,
           service_url = EXCLUDED.service_url,
           allowed_domains = EXCLUDED.allowed_domains,
           db_driver = EXCLUDED.db_driver,
           db_provider_meta = EXCLUDED.db_provider_meta,
           expires_at = EXCLUDED.expires_at,
           archive_gcs_uri = EXCLUDED.archive_gcs_uri,
           archive_sha256 = EXCLUDED.archive_sha256,
           updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          record.instanceId,
          record.kind,
          record.displayName,
          record.status,
          record.appEnv,
          record.releaseChannel,
          record.currentReleaseSha,
          record.previousReleaseSha,
          record.serviceUrl,
          JSON.stringify(record.allowedDomains),
          record.dbDriver,
          JSON.stringify(record.dbProviderMeta),
          record.expiresAt,
          record.archiveGcsUri,
          record.archiveSha256,
          record.createdBy,
          record.nowIso
        ]
      );
      return mapInstanceRow(res.rows[0]);
    },

    async getInstance(instanceId: string): Promise<FleetInstanceRecord | null> {
      const res = await db.query<RawInstanceRow>(
        "SELECT * FROM fleet_instances WHERE instance_id = $1",
        [instanceId]
      );
      return res.rows[0] ? mapInstanceRow(res.rows[0]) : null;
    },

    async listInstances(filter?: {
      kind?: InstanceKind;
      status?: InstanceStatus;
      channel?: ReleaseChannel;
    }): Promise<FleetInstanceRecord[]> {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (filter?.kind) {
        params.push(filter.kind);
        clauses.push(`kind = $${params.length}`);
      }
      if (filter?.status) {
        params.push(filter.status);
        clauses.push(`status = $${params.length}`);
      }
      if (filter?.channel) {
        params.push(filter.channel);
        clauses.push(`release_channel = $${params.length}`);
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const res = await db.query<RawInstanceRow>(
        `SELECT * FROM fleet_instances ${whereSql} ORDER BY created_at DESC, instance_id ASC`,
        params
      );
      return res.rows.map(mapInstanceRow);
    },

    async listExpiredEphemeral(nowIso: string): Promise<FleetInstanceRecord[]> {
      const res = await db.query<RawInstanceRow>(
        `SELECT * FROM fleet_instances
         WHERE kind = 'ephemeral'
           AND status IN ('active', 'suspended')
           AND expires_at IS NOT NULL
           AND expires_at <= $1::timestamptz
         ORDER BY expires_at ASC`,
        [nowIso]
      );
      return res.rows.map(mapInstanceRow);
    },

    async upsertReleaseChannel(input: {
      channel: "canary" | "stable";
      targetReleaseSha: string;
      updatedBy: string;
      nowIso: string;
    }): Promise<FleetReleaseChannelRecord> {
      const res = await db.query<RawChannelRow>(
        `INSERT INTO fleet_release_channels (channel, target_release_sha, updated_by, updated_at)
         VALUES ($1, $2, $3, $4::timestamptz)
         ON CONFLICT (channel) DO UPDATE SET
           target_release_sha = EXCLUDED.target_release_sha,
           updated_by = EXCLUDED.updated_by,
           updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [input.channel, input.targetReleaseSha, input.updatedBy, input.nowIso]
      );
      return {
        channel: res.rows[0].channel,
        targetReleaseSha: res.rows[0].target_release_sha,
        updatedBy: res.rows[0].updated_by,
        updatedAt: toIsoTimestamp(res.rows[0].updated_at)
      };
    },

    async listReleaseChannels(): Promise<FleetReleaseChannelRecord[]> {
      const res = await db.query<RawChannelRow>(
        "SELECT * FROM fleet_release_channels ORDER BY channel ASC"
      );
      return res.rows.map(r => ({
        channel: r.channel,
        targetReleaseSha: r.target_release_sha,
        updatedBy: r.updated_by,
        updatedAt: toIsoTimestamp(r.updated_at)
      }));
    },

    async appendAuditEvent(input: {
      instanceId: string;
      eventType: string;
      actorEmail: string;
      details?: Record<string, unknown>;
      nowIso: string;
    }): Promise<FleetAuditEventRecord> {
      const id = `evt_${crypto.randomBytes(10).toString("hex")}`;
      const res = await db.query<RawAuditRow>(
        `INSERT INTO fleet_audit_events (id, instance_id, event_type, actor_email, details, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz)
         RETURNING *`,
        [id, input.instanceId, input.eventType, input.actorEmail, JSON.stringify(input.details ?? {}), input.nowIso]
      );
      return {
        id: res.rows[0].id,
        instanceId: res.rows[0].instance_id,
        eventType: res.rows[0].event_type,
        actorEmail: res.rows[0].actor_email,
        details: parseJsonColumn<Record<string, unknown>>(res.rows[0].details, {}),
        createdAt: toIsoTimestamp(res.rows[0].created_at)
      };
    },

    async listAuditEvents(instanceId?: string, limit = 100): Promise<FleetAuditEventRecord[]> {
      const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
      const res = instanceId
        ? await db.query<RawAuditRow>(
            `SELECT * FROM fleet_audit_events WHERE instance_id = $1 ORDER BY created_at DESC LIMIT $2`,
            [instanceId, safeLimit]
          )
        : await db.query<RawAuditRow>(
            `SELECT * FROM fleet_audit_events ORDER BY created_at DESC LIMIT $1`,
            [safeLimit]
          );
      return res.rows.map(r => ({
        id: r.id,
        instanceId: r.instance_id,
        eventType: r.event_type,
        actorEmail: r.actor_email,
        details: parseJsonColumn<Record<string, unknown>>(r.details, {}),
        createdAt: toIsoTimestamp(r.created_at)
      }));
    },

    async createAdminSession(input: {
      rawToken: string;
      email: string;
      name: string;
      picture?: string;
      expiresAtIso: string;
      nowIso: string;
    }): Promise<FleetAdminSessionRecord> {
      const tokenHash = deriveAdminSessionHash(input.rawToken);
      await db.query("DELETE FROM fleet_admin_sessions WHERE expires_at <= $1::timestamptz", [
        input.nowIso
      ]);
      const res = await db.query<RawAdminSessionRow>(
        `INSERT INTO fleet_admin_sessions (token_hash, email, name, picture, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz)
         ON CONFLICT (token_hash) DO UPDATE SET
           email = EXCLUDED.email,
           name = EXCLUDED.name,
           picture = EXCLUDED.picture,
           expires_at = EXCLUDED.expires_at
         RETURNING *`,
        [tokenHash, input.email, input.name, input.picture ?? null, input.expiresAtIso, input.nowIso]
      );
      return {
        email: res.rows[0].email,
        name: res.rows[0].name,
        ...(res.rows[0].picture ? { picture: res.rows[0].picture } : {}),
        expiresAt: toIsoTimestamp(res.rows[0].expires_at)
      };
    },

    async verifyAdminSession(rawToken: string | undefined | null, nowIso: string): Promise<FleetAdminSessionRecord | null> {
      if (typeof rawToken !== "string" || !rawToken.trim()) {
        return null;
      }
      const tokenHash = deriveAdminSessionHash(rawToken);
      const res = await db.query<RawAdminSessionRow>(
        `SELECT * FROM fleet_admin_sessions
         WHERE token_hash = $1 AND expires_at > $2::timestamptz`,
        [tokenHash, nowIso]
      );
      if (!res.rows[0]) return null;
      return {
        email: res.rows[0].email,
        name: res.rows[0].name,
        ...(res.rows[0].picture ? { picture: res.rows[0].picture } : {}),
        expiresAt: toIsoTimestamp(res.rows[0].expires_at)
      };
    },

    async revokeAdminSession(rawToken: string): Promise<boolean> {
      const tokenHash = deriveAdminSessionHash(rawToken);
      const res = await db.query(
        "DELETE FROM fleet_admin_sessions WHERE token_hash = $1",
        [tokenHash]
      );
      return (res.rowCount ?? 0) > 0;
    },

    async revokeAdminSessionsForEmail(email: string): Promise<number> {
      const normalizedEmail = email.trim().toLowerCase();
      const res = await db.query(
        "DELETE FROM fleet_admin_sessions WHERE LOWER(email) = $1",
        [normalizedEmail]
      );
      return res.rowCount ?? 0;
    }
  };
}

export type FleetRepo = ReturnType<typeof createFleetRepo>;
