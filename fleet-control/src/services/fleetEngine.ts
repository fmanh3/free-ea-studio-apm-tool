import crypto from "crypto";
import type { FleetRepo } from "../db/fleetRepo";
import {
  getInstanceSecretIds,
  type ArchiveStoragePort,
  type ComputeProvisionerPort,
  type DatabaseProvisionerPort,
  type FleetAuditEventRecord,
  type FleetInstanceRecord,
  type InstanceAppEnv,
  type InstanceKind,
  type ReleaseChannel,
  type SecretStorePort,
  type SeedMode,
  type TargetInstanceDbOperatorPort
} from "../ports/fleetPorts";

export const RESERVED_INSTANCE_IDS = new Set(["dev", "prod", "control"]);
export const MIN_EPHEMERAL_TTL_HOURS = 0.25;
export const DEFAULT_EPHEMERAL_TTL_HOURS = 8;
export const MAX_EPHEMERAL_TTL_HOURS = 168;

export class FleetValidationError extends Error {
  readonly statusCode = 400 as const;

  constructor(message: string) {
    super(message);
    this.name = "FleetValidationError";
  }
}

export function isValidFleetInstanceSlug(raw: string): boolean {
  if (typeof raw !== "string") return false;
  if (raw.length < 1 || raw.length > 18) return false;
  if (raw.startsWith("-") || raw.endsWith("-") || raw.includes("--")) return false;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const ok = (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 45;
    if (!ok) return false;
  }
  return true;
}

export function isValidCommitSha(raw: string): boolean {
  if (typeof raw !== "string" || raw.length !== 40) return false;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isHex = (code >= 48 && code <= 57) || (code >= 97 && code <= 102);
    if (!isHex) return false;
  }
  return true;
}

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmailOrNull(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !SIMPLE_EMAIL_REGEX.test(normalized)) return null;
  return normalized;
}

function normalizeDomains(domains: string[]): string[] {
  return domains
    .map(d => d.trim().toLowerCase())
    .filter(d => d.length > 0 && !d.includes(" "));
}

function formatArchiveStamp(now: Date): string {
  return now.toISOString().replace(/[:.]/g, "-");
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function trimChar(raw: string, ch: string): string {
  const code = ch.charCodeAt(0);
  let start = 0;
  let end = raw.length;
  while (start < end && raw.charCodeAt(start) === code) start += 1;
  while (end > start && raw.charCodeAt(end - 1) === code) end -= 1;
  return raw.slice(start, end);
}

function trimEndChar(raw: string, ch: string): string {
  const code = ch.charCodeAt(0);
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === code) end -= 1;
  return raw.slice(0, end);
}

export interface FleetEngineConfig {
  imageRepo: string;
  runtimeServiceAccountEmail: string;
  authBrokerUrl: string;
  authBrokerPublicKey: string;
  archiveBucketPrefix?: string;
  readinessMaxAttempts?: number;
  readinessDelayMs?: number;
}

export interface FleetEngineDeps {
  repo: FleetRepo;
  dbProvisioner: DatabaseProvisionerPort;
  secretStore: SecretStorePort;
  computeProvisioner: ComputeProvisionerPort;
  archiveStorage: ArchiveStoragePort;
  targetDbOperator: TargetInstanceDbOperatorPort;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  config: FleetEngineConfig;
}

export interface ProvisionInstanceInput {
  instanceId: string;
  kind: InstanceKind;
  displayName: string;
  allowedDomains: string[];
  releaseSha: string;
  releaseChannel?: ReleaseChannel;
  ttlHours?: number;
  seedMode?: SeedMode;
  snapshotGzBuffer?: Buffer;
  enableTestPassword?: boolean;
  minInstances?: number;
  maxInstances?: number;
  actorEmail: string;
  rootAdminEmail?: string;
}

export interface ProvisionInstanceResult {
  instance: FleetInstanceRecord;
  generatedTestPassword: string | null;
  rootAdminEmail: string;
}

export interface RolloutChannelInput {
  channel: "canary" | "stable";
  targetSha: string;
  actorEmail: string;
  batchSize?: number;
}

export interface RolloutChannelResult {
  channel: "canary" | "stable";
  targetSha: string;
  updated: string[];
  rolledBack: string[];
  haltedRemaining: string[];
}

export interface ReapExpiredResult {
  cleanedInstanceIds: string[];
  failed: Array<{ instanceId: string; error: string }>;
}

export function createFleetEngine(deps: FleetEngineDeps) {
  const fetchFn = deps.fetchImpl ?? fetch;
  const nowFn = deps.now ?? (() => new Date());
  const archivePrefix = trimChar(deps.config.archiveBucketPrefix || "customer-archives", "/");
  const readinessMaxAttempts = deps.config.readinessMaxAttempts ?? 12;
  const readinessDelayMs = deps.config.readinessDelayMs ?? 2_000;

  function buildImageUri(sha: string): string {
    return `${trimEndChar(deps.config.imageRepo, ":")}:${sha}`;
  }

  function validateProvisionInput(input: ProvisionInstanceInput): {
    instanceId: string;
    appEnv: InstanceAppEnv;
    releaseChannel: ReleaseChannel;
    allowedDomains: string[];
    expiresAt: string | null;
    seedMode: SeedMode;
    enableTestPassword: boolean;
    rootAdminEmail: string;
  } {
    const instanceId = String(input.instanceId || "").trim().toLowerCase();
    if (RESERVED_INSTANCE_IDS.has(instanceId)) {
      throw new FleetValidationError(
        `Instans-ID '${instanceId}' är reserverat för kanonisk drift och får inte hanteras av Fleet Control Plane (ADR 0024).`
      );
    }
    if (!isValidFleetInstanceSlug(instanceId)) {
      throw new FleetValidationError(
        `Ogiltigt instanceId '${instanceId}': måste vara 1–18 gemena tecken [a-z0-9-].`
      );
    }
    if (!isValidCommitSha(input.releaseSha)) {
      throw new FleetValidationError("releaseSha måste vara en giltig 40-teckens gemen hex-SHA.");
    }
    if (!String(input.displayName || "").trim()) {
      throw new FleetValidationError("displayName får inte vara tomt.");
    }

    const allowedDomains = normalizeDomains(input.allowedDomains || []);
    if (allowedDomains.length === 0) {
      throw new FleetValidationError("Minst en tillåten e-postdomän (allowedDomains) måste anges.");
    }

    const seedMode: SeedMode = input.seedMode ?? "empty";

    if (input.kind === "ephemeral") {
      if (!instanceId.startsWith("ephem-") || instanceId.length <= 6) {
        throw new FleetValidationError("Throwaway-miljöer måste använda prefixet 'ephem-<slug>'.");
      }
      const ttlHours = input.ttlHours ?? DEFAULT_EPHEMERAL_TTL_HOURS;
      if (
        typeof ttlHours !== "number" ||
        !Number.isFinite(ttlHours) ||
        ttlHours < MIN_EPHEMERAL_TTL_HOURS ||
        ttlHours > MAX_EPHEMERAL_TTL_HOURS
      ) {
        throw new FleetValidationError(
          `TTL för ephem-* måste vara mellan ${MIN_EPHEMERAL_TTL_HOURS}h (15 min) och ${MAX_EPHEMERAL_TTL_HOURS}h (7 dygn).`
        );
      }
      const expiresAt = new Date(nowFn().getTime() + ttlHours * 3_600_000).toISOString();
      const rawRoot =
        typeof input.rootAdminEmail === "string" && input.rootAdminEmail.trim()
          ? input.rootAdminEmail
          : input.actorEmail;
      const rootAdminEmail = normalizeEmailOrNull(rawRoot);
      if (!rootAdminEmail) {
        throw new FleetValidationError("rootAdminEmail måste vara en giltig e-postadress.");
      }
      return {
        instanceId,
        appEnv: "staging",
        releaseChannel: input.releaseChannel ?? "pinned",
        allowedDomains,
        expiresAt,
        seedMode,
        enableTestPassword: Boolean(input.enableTestPassword),
        rootAdminEmail
      };
    }

    if (!instanceId.startsWith("cust-") || instanceId.length <= 5) {
      throw new FleetValidationError("Kundinstanser måste använda prefixet 'cust-<slug>'.");
    }
    if (seedMode === "sample-landscape") {
      throw new FleetValidationError(
        "Exempeldata (sample-landscape) är förbjudet för produktionskundinstanser (cust-*, ADR 0023)."
      );
    }
    const customerRootEmail = normalizeEmailOrNull(input.rootAdminEmail);
    if (!customerRootEmail) {
      throw new FleetValidationError(
        "rootAdminEmail måste anges som en giltig e-postadress för kundinstanser (cust-*)."
      );
    }
    return {
      instanceId,
      appEnv: "production",
      releaseChannel: input.releaseChannel ?? "stable",
      allowedDomains,
      expiresAt: null,
      seedMode,
      enableTestPassword: false,
      rootAdminEmail: customerRootEmail
    };
  }

  async function pollReadiness(serviceUrl: string, expectedSha: string): Promise<void> {
    let lastReason = "Ingen kontakt med /readyz";
    for (let attempt = 1; attempt <= readinessMaxAttempts; attempt += 1) {
      try {
        const res = await fetchFn(`${trimEndChar(serviceUrl, "/")}/readyz`);
        if (res.ok) {
          const body = (await res.json()) as { ready?: boolean; releaseSha?: string };
          if (body.ready === true && body.releaseSha === expectedSha) {
            return;
          }
          lastReason = `ready=${String(body.ready)} releaseSha=${String(body.releaseSha)}`;
        } else {
          lastReason = `HTTP ${res.status}`;
        }
      } catch (err) {
        lastReason = err instanceof Error ? err.message : String(err);
      }
      if (attempt < readinessMaxAttempts && readinessDelayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, readinessDelayMs));
      }
    }
    throw new Error(`Instansverifiering misslyckades efter ${readinessMaxAttempts} försök (${lastReason}).`);
  }

  return {
    async provisionInstance(input: ProvisionInstanceInput): Promise<ProvisionInstanceResult> {
      const v = validateProvisionInput(input);
      const existing = await deps.repo.getInstance(v.instanceId);
      if (existing && (existing.status === "active" || existing.status === "suspended")) {
        throw new FleetValidationError(`Instansen '${v.instanceId}' är redan aktiv (${existing.status}).`);
      }

      const startIso = nowFn().toISOString();
      await deps.repo.upsertInstance({
        instanceId: v.instanceId,
        kind: input.kind,
        displayName: input.displayName.trim(),
        status: "provisioning",
        appEnv: v.appEnv,
        releaseChannel: v.releaseChannel,
        currentReleaseSha: input.releaseSha,
        previousReleaseSha: null,
        serviceUrl: null,
        allowedDomains: v.allowedDomains,
        dbDriver: deps.dbProvisioner.driver,
        dbProviderMeta: {},
        expiresAt: v.expiresAt,
        archiveGcsUri: null,
        archiveSha256: null,
        createdBy: input.actorEmail,
        nowIso: startIso
      });

      let provisionedDb: { pooledUrl: string; unpooledUrl: string; providerMeta: Record<string, unknown> } | null = null;
      let secretsCreated = false;
      let serviceCreated = false;

      const generatedTestPassword = v.enableTestPassword
        ? `ephem-${crypto.randomBytes(8).toString("hex")}`
        : null;
      const sessionSecret = crypto.randomBytes(32).toString("hex");

      try {
        provisionedDb = await deps.dbProvisioner.provisionDatabase(v.instanceId);
        await deps.targetDbOperator.initializeSchema({
          unpooledUrl: provisionedDb.unpooledUrl,
          instanceId: v.instanceId,
          appEnv: v.appEnv,
          seedMode: v.seedMode,
          snapshotGzBuffer: input.snapshotGzBuffer,
          rootAdminEmail: v.rootAdminEmail
        });

        const secretRefs = await deps.secretStore.ensureInstanceSecrets({
          instanceId: v.instanceId,
          databaseUrl: provisionedDb.pooledUrl,
          databaseUrlUnpooled: provisionedDb.unpooledUrl,
          sessionSecret,
          sharedPassword: generatedTestPassword,
          accessorServiceAccountEmail: deps.config.runtimeServiceAccountEmail
        });
        secretsCreated = true;

        const deployed = await deps.computeProvisioner.deployService({
          instanceId: v.instanceId,
          appEnv: v.appEnv,
          imageUri: buildImageUri(input.releaseSha),
          releaseSha: input.releaseSha,
          runtimeServiceAccountEmail: deps.config.runtimeServiceAccountEmail,
          allowedDomains: v.allowedDomains,
          authBrokerUrl: deps.config.authBrokerUrl,
          authBrokerPublicKey: deps.config.authBrokerPublicKey,
          secretRefs,
          minInstances: input.minInstances ?? 0,
          maxInstances: input.maxInstances ?? 2,
          allowPublicAccess: true,
          rootAdminEmail: v.rootAdminEmail
        });
        serviceCreated = true;

        await pollReadiness(deployed.serviceUrl, input.releaseSha);

        const doneIso = nowFn().toISOString();
        const saved = await deps.repo.upsertInstance({
          instanceId: v.instanceId,
          kind: input.kind,
          displayName: input.displayName.trim(),
          status: "active",
          appEnv: v.appEnv,
          releaseChannel: v.releaseChannel,
          currentReleaseSha: input.releaseSha,
          previousReleaseSha: null,
          serviceUrl: deployed.serviceUrl,
          allowedDomains: v.allowedDomains,
          dbDriver: deps.dbProvisioner.driver,
          dbProviderMeta: provisionedDb.providerMeta,
          expiresAt: v.expiresAt,
          archiveGcsUri: null,
          archiveSha256: null,
          createdBy: input.actorEmail,
          nowIso: doneIso
        });

        await deps.repo.appendAuditEvent({
          instanceId: v.instanceId,
          eventType: "PROVISIONED",
          actorEmail: input.actorEmail,
          details: {
            kind: input.kind,
            appEnv: v.appEnv,
            releaseSha: input.releaseSha,
            seedMode: v.seedMode,
            serviceUrl: deployed.serviceUrl,
            rootAdminEmail: v.rootAdminEmail
          },
          nowIso: doneIso
        });

        return { instance: saved, generatedTestPassword, rootAdminEmail: v.rootAdminEmail };
      } catch (err) {
        if (serviceCreated) {
          await deps.computeProvisioner.deleteService(v.instanceId).catch(() => {});
        }
        if (secretsCreated) {
          await deps.secretStore.deleteInstanceSecrets(v.instanceId).catch(() => {});
        }
        if (provisionedDb) {
          await deps.dbProvisioner.deprovisionDatabase(v.instanceId, provisionedDb.providerMeta).catch(() => {});
        }
        const failIso = nowFn().toISOString();
        await deps.repo.upsertInstance({
          instanceId: v.instanceId,
          kind: input.kind,
          displayName: input.displayName.trim(),
          status: "failed",
          appEnv: v.appEnv,
          releaseChannel: v.releaseChannel,
          currentReleaseSha: input.releaseSha,
          previousReleaseSha: null,
          serviceUrl: null,
          allowedDomains: v.allowedDomains,
          dbDriver: deps.dbProvisioner.driver,
          dbProviderMeta: {},
          expiresAt: v.expiresAt,
          archiveGcsUri: null,
          archiveSha256: null,
          createdBy: input.actorEmail,
          nowIso: failIso
        });
        await deps.repo.appendAuditEvent({
          instanceId: v.instanceId,
          eventType: "PROVISION_FAILED",
          actorEmail: input.actorEmail,
          details: { error: err instanceof Error ? err.message : String(err) },
          nowIso: failIso
        });
        throw err;
      }
    },

    async extendEphemeralTtl(
      instanceId: string,
      additionalHours: number,
      actorEmail: string
    ): Promise<FleetInstanceRecord> {
      const existing = await deps.repo.getInstance(instanceId);
      if (!existing) {
        throw new FleetValidationError(`Instans '${instanceId}' hittades inte.`);
      }
      if (existing.kind !== "ephemeral") {
        throw new FleetValidationError("Endast throwaway-miljöer (ephem-*) har TTL.");
      }
      if (existing.status !== "active" && existing.status !== "suspended") {
        throw new FleetValidationError(`Kan inte förlänga TTL när status är '${existing.status}'.`);
      }
      if (!Number.isFinite(additionalHours) || additionalHours <= 0) {
        throw new FleetValidationError("additionalHours måste vara större än 0.");
      }

      const now = nowFn();
      const baseMs = Math.max(now.getTime(), existing.expiresAt ? Date.parse(existing.expiresAt) : now.getTime());
      const maxExpiryMs = now.getTime() + MAX_EPHEMERAL_TTL_HOURS * 3_600_000;
      const nextExpiryIso = new Date(Math.min(maxExpiryMs, baseMs + additionalHours * 3_600_000)).toISOString();
      const nowIso = now.toISOString();

      const updated = await deps.repo.upsertInstance({
        ...existing,
        expiresAt: nextExpiryIso,
        nowIso
      });
      await deps.repo.appendAuditEvent({
        instanceId,
        eventType: "EXTENDED_TTL",
        actorEmail,
        details: { previousExpiresAt: existing.expiresAt, expiresAt: nextExpiryIso },
        nowIso
      });
      return updated;
    },

    async suspendInstance(instanceId: string, actorEmail: string): Promise<FleetInstanceRecord> {
      const existing = await deps.repo.getInstance(instanceId);
      if (!existing || existing.status !== "active") {
        throw new FleetValidationError(`Instans '${instanceId}' måste vara active för att pausas.`);
      }
      await deps.computeProvisioner.setPublicInvokerAccess(instanceId, false);
      const nowIso = nowFn().toISOString();
      const updated = await deps.repo.upsertInstance({
        ...existing,
        status: "suspended",
        nowIso
      });
      await deps.repo.appendAuditEvent({
        instanceId,
        eventType: "SUSPENDED",
        actorEmail,
        details: {},
        nowIso
      });
      return updated;
    },

    async resumeInstance(instanceId: string, actorEmail: string): Promise<FleetInstanceRecord> {
      const existing = await deps.repo.getInstance(instanceId);
      if (!existing || existing.status !== "suspended") {
        throw new FleetValidationError(`Instans '${instanceId}' måste vara suspended för att återupptas.`);
      }
      await deps.computeProvisioner.setPublicInvokerAccess(instanceId, true);
      const nowIso = nowFn().toISOString();
      const updated = await deps.repo.upsertInstance({
        ...existing,
        status: "active",
        nowIso
      });
      await deps.repo.appendAuditEvent({
        instanceId,
        eventType: "RESUMED",
        actorEmail,
        details: {},
        nowIso
      });
      return updated;
    },

    async rolloutChannel(input: RolloutChannelInput): Promise<RolloutChannelResult> {
      if (!isValidCommitSha(input.targetSha)) {
        throw new FleetValidationError("targetSha måste vara en giltig 40-teckens hex-SHA.");
      }

      const nowIso = nowFn().toISOString();
      await deps.repo.upsertReleaseChannel({
        channel: input.channel,
        targetReleaseSha: input.targetSha,
        updatedBy: input.actorEmail,
        nowIso
      });

      const targets = await deps.repo.listInstances({ channel: input.channel, status: "active" });
      const batchSize = Math.max(1, Math.min(20, input.batchSize ?? 5));
      const updated: string[] = [];
      const rolledBack: string[] = [];
      let haltRollout = false;

      async function rolloutSingle(inst: FleetInstanceRecord): Promise<void> {
        const prevSha = inst.currentReleaseSha;
        const secretIds = getInstanceSecretIds(inst.instanceId, inst.kind === "ephemeral");
        const hasSharedPw =
          inst.kind === "ephemeral" && secretIds.sharedPasswordSecretId
            ? (await deps.secretStore.readSecretVersion(secretIds.sharedPasswordSecretId)) !== null
            : false;
        const effectiveSecretRefs = getInstanceSecretIds(inst.instanceId, hasSharedPw);
        const unpooledUrl = await deps.secretStore.readSecretVersion(effectiveSecretRefs.databaseUrlUnpooledSecretId);
        if (!unpooledUrl) {
          throw new Error(`Saknar DATABASE_URL_UNPOOLED i Secret Manager för '${inst.instanceId}'.`);
        }

        if (inst.kind === "customer") {
          const snap = await deps.targetDbOperator.exportSnapshotGzip({
            unpooledUrl,
            sourceInstanceId: inst.instanceId,
            includeIamState: true
          });
          const stamp = formatArchiveStamp(nowFn());
          await deps.archiveStorage.uploadArchive(
            `customer-backups/${inst.instanceId}/pre-rollout-${inst.instanceId}-${input.targetSha.slice(0, 7)}-${stamp}.json.gz`,
            snap.gzBuffer
          );
        }

        await deps.targetDbOperator.runMigrations({ unpooledUrl });

        const deployed = await deps.computeProvisioner.deployService({
          instanceId: inst.instanceId,
          appEnv: inst.appEnv,
          imageUri: buildImageUri(input.targetSha),
          releaseSha: input.targetSha,
          runtimeServiceAccountEmail: deps.config.runtimeServiceAccountEmail,
          allowedDomains: inst.allowedDomains,
          authBrokerUrl: deps.config.authBrokerUrl,
          authBrokerPublicKey: deps.config.authBrokerPublicKey,
          secretRefs: effectiveSecretRefs,
          allowPublicAccess: true
        });

        try {
          await pollReadiness(deployed.serviceUrl, input.targetSha);
          const stepIso = nowFn().toISOString();
          await deps.repo.upsertInstance({
            ...inst,
            currentReleaseSha: input.targetSha,
            previousReleaseSha: prevSha,
            serviceUrl: deployed.serviceUrl,
            nowIso: stepIso
          });
          await deps.repo.appendAuditEvent({
            instanceId: inst.instanceId,
            eventType: "PROMOTED",
            actorEmail: input.actorEmail,
            details: { channel: input.channel, fromSha: prevSha, toSha: input.targetSha },
            nowIso: stepIso
          });
          updated.push(inst.instanceId);
        } catch (readyErr) {
          await deps.computeProvisioner.deployService({
            instanceId: inst.instanceId,
            appEnv: inst.appEnv,
            imageUri: buildImageUri(prevSha),
            releaseSha: prevSha,
            runtimeServiceAccountEmail: deps.config.runtimeServiceAccountEmail,
            allowedDomains: inst.allowedDomains,
            authBrokerUrl: deps.config.authBrokerUrl,
            authBrokerPublicKey: deps.config.authBrokerPublicKey,
            secretRefs: effectiveSecretRefs,
            allowPublicAccess: true
          });
          const rbIso = nowFn().toISOString();
          await deps.repo.appendAuditEvent({
            instanceId: inst.instanceId,
            eventType: "ROLLED_BACK",
            actorEmail: input.actorEmail,
            details: {
              channel: input.channel,
              failedSha: input.targetSha,
              restoredSha: prevSha,
              reason: readyErr instanceof Error ? readyErr.message : String(readyErr)
            },
            nowIso: rbIso
          });
          rolledBack.push(inst.instanceId);
          haltRollout = true;
        }
      }

      let processedCount = 0;
      for (let idx = 0; idx < targets.length; idx += batchSize) {
        if (haltRollout) break;
        const batch = targets.slice(idx, idx + batchSize);
        await Promise.all(batch.map(rolloutSingle));
        processedCount += batch.length;
      }

      return {
        channel: input.channel,
        targetSha: input.targetSha,
        updated,
        rolledBack,
        haltedRemaining: targets.slice(processedCount).map(t => t.instanceId)
      };
    },

    async offboardCustomerInstance(instanceId: string, actorEmail: string): Promise<FleetInstanceRecord> {
      const existing = await deps.repo.getInstance(instanceId);
      if (!existing) {
        throw new FleetValidationError(`Instans '${instanceId}' hittades inte.`);
      }
      if (existing.kind !== "customer") {
        throw new FleetValidationError("Endast kundinstanser (cust-*) arkiveras vid avveckling.");
      }
      if (existing.status === "decommissioned") {
        throw new FleetValidationError(`Instans '${instanceId}' är redan avvecklad.`);
      }

      const secretIds = getInstanceSecretIds(instanceId, false);
      const unpooledUrl = await deps.secretStore.readSecretVersion(secretIds.databaseUrlUnpooledSecretId);
      if (!unpooledUrl) {
        throw new Error(`Saknar DATABASE_URL_UNPOOLED i Secret Manager för arkivering av '${instanceId}'.`);
      }

      // 1. Export & upload verified archive BEFORE deleting any cloud or database resources
      const exported = await deps.targetDbOperator.exportSnapshotGzip({
        unpooledUrl,
        sourceInstanceId: instanceId,
        includeIamState: true
      });
      const stamp = formatArchiveStamp(nowFn());
      const objectPath = `${archivePrefix}/${instanceId}/offboard-${instanceId}-${existing.currentReleaseSha.slice(0, 7)}-${stamp}.json.gz`;
      const uploaded = await deps.archiveStorage.uploadArchive(objectPath, exported.gzBuffer);
      if (uploaded.sha256 !== exported.sha256) {
        throw new Error("SHA-256 mismatch efter arkivuppladdning — avbryter radering av kunddata.");
      }

      // 2. Delete Cloud Run service, secrets & database
      await deps.computeProvisioner.deleteService(instanceId);
      await deps.secretStore.deleteInstanceSecrets(instanceId);
      await deps.dbProvisioner.deprovisionDatabase(instanceId, existing.dbProviderMeta);

      const doneIso = nowFn().toISOString();
      const updated = await deps.repo.upsertInstance({
        ...existing,
        status: "decommissioned",
        serviceUrl: null,
        dbProviderMeta: {},
        archiveGcsUri: uploaded.gcsUri,
        archiveSha256: uploaded.sha256,
        nowIso: doneIso
      });
      await deps.repo.appendAuditEvent({
        instanceId,
        eventType: "OFFBOARDED_ARCHIVED",
        actorEmail,
        details: {
          archiveGcsUri: uploaded.gcsUri,
          archiveSha256: uploaded.sha256,
          byteSize: uploaded.byteSize
        },
        nowIso: doneIso
      });
      return updated;
    },

    async rehydrateCustomerInstance(input: {
      instanceId: string;
      releaseSha?: string;
      actorEmail: string;
    }): Promise<FleetInstanceRecord> {
      const existing = await deps.repo.getInstance(input.instanceId);
      if (!existing || existing.kind !== "customer" || existing.status !== "decommissioned") {
        throw new FleetValidationError(`Instans '${input.instanceId}' måste vara en avvecklad cust-*-instans.`);
      }
      if (!existing.archiveGcsUri || !existing.archiveSha256) {
        throw new FleetValidationError(`Instans '${input.instanceId}' saknar verifierat GCS-arkiv.`);
      }

      const targetSha = input.releaseSha || existing.currentReleaseSha;
      if (!isValidCommitSha(targetSha)) {
        throw new FleetValidationError("Ogiltig releaseSha för re-hydrate.");
      }

      const gzBuffer = await deps.archiveStorage.downloadArchive(existing.archiveGcsUri);
      const actualSha256 = sha256Hex(gzBuffer);
      if (actualSha256 !== existing.archiveSha256) {
        throw new Error(
          `Arkivets SHA-256 (${actualSha256}) matchar inte sparat kvitto (${existing.archiveSha256}).`
        );
      }

      const provisionedDb = await deps.dbProvisioner.provisionDatabase(existing.instanceId);
      const sessionSecret = crypto.randomBytes(32).toString("hex");
      let secretsCreated = false;
      let serviceCreated = false;

      try {
        await deps.targetDbOperator.initializeSchema({
          unpooledUrl: provisionedDb.unpooledUrl,
          instanceId: existing.instanceId,
          appEnv: "production",
          seedMode: "archive-snapshot",
          snapshotGzBuffer: gzBuffer
        });

        const secretRefs = await deps.secretStore.ensureInstanceSecrets({
          instanceId: existing.instanceId,
          databaseUrl: provisionedDb.pooledUrl,
          databaseUrlUnpooled: provisionedDb.unpooledUrl,
          sessionSecret,
          sharedPassword: null,
          accessorServiceAccountEmail: deps.config.runtimeServiceAccountEmail
        });
        secretsCreated = true;

        const deployed = await deps.computeProvisioner.deployService({
          instanceId: existing.instanceId,
          appEnv: "production",
          imageUri: buildImageUri(targetSha),
          releaseSha: targetSha,
          runtimeServiceAccountEmail: deps.config.runtimeServiceAccountEmail,
          allowedDomains: existing.allowedDomains,
          authBrokerUrl: deps.config.authBrokerUrl,
          authBrokerPublicKey: deps.config.authBrokerPublicKey,
          secretRefs,
          minInstances: 0,
          maxInstances: 2,
          allowPublicAccess: true
        });
        serviceCreated = true;

        await pollReadiness(deployed.serviceUrl, targetSha);
        const nowIso = nowFn().toISOString();
        const saved = await deps.repo.upsertInstance({
          ...existing,
          status: "active",
          previousReleaseSha: existing.currentReleaseSha,
          currentReleaseSha: targetSha,
          serviceUrl: deployed.serviceUrl,
          dbDriver: deps.dbProvisioner.driver,
          dbProviderMeta: provisionedDb.providerMeta,
          nowIso
        });
        await deps.repo.appendAuditEvent({
          instanceId: existing.instanceId,
          eventType: "REHYDRATED",
          actorEmail: input.actorEmail,
          details: {
            archiveGcsUri: existing.archiveGcsUri,
            archiveSha256: existing.archiveSha256,
            releaseSha: targetSha,
            serviceUrl: deployed.serviceUrl
          },
          nowIso
        });
        return saved;
      } catch (err) {
        if (serviceCreated) {
          await deps.computeProvisioner.deleteService(existing.instanceId).catch(() => {});
        }
        if (secretsCreated) {
          await deps.secretStore.deleteInstanceSecrets(existing.instanceId).catch(() => {});
        }
        await deps.dbProvisioner.deprovisionDatabase(existing.instanceId, provisionedDb.providerMeta).catch(() => {});
        throw err;
      }
    },

    async reapExpiredInstances(actorEmail = "reaper@system"): Promise<ReapExpiredResult> {
      const nowIso = nowFn().toISOString();
      const expired = await deps.repo.listExpiredEphemeral(nowIso);
      const cleanedInstanceIds: string[] = [];
      const failed: Array<{ instanceId: string; error: string }> = [];

      for (const inst of expired) {
        try {
          await deps.computeProvisioner.deleteService(inst.instanceId);
          await deps.secretStore.deleteInstanceSecrets(inst.instanceId);
          await deps.dbProvisioner.deprovisionDatabase(inst.instanceId, inst.dbProviderMeta);

          const doneIso = nowFn().toISOString();
          await deps.repo.upsertInstance({
            ...inst,
            status: "expired_cleaned",
            serviceUrl: null,
            dbProviderMeta: {},
            nowIso: doneIso
          });
          await deps.repo.appendAuditEvent({
            instanceId: inst.instanceId,
            eventType: "TTL_REAPED",
            actorEmail,
            details: { expiredAt: inst.expiresAt },
            nowIso: doneIso
          });
          cleanedInstanceIds.push(inst.instanceId);
        } catch (err) {
          failed.push({
            instanceId: inst.instanceId,
            error: err instanceof Error ? err.message : String(err)
          });
        }
      }

      return { cleanedInstanceIds, failed };
    },

    async deleteEphemeralInstance(instanceId: string, actorEmail: string): Promise<FleetInstanceRecord> {
      const existing = await deps.repo.getInstance(instanceId);
      if (!existing) {
        throw new FleetValidationError(`Instans '${instanceId}' hittades inte.`);
      }
      if (existing.kind !== "ephemeral") {
        throw new FleetValidationError(
          "Endast throwaway-miljöer (ephem-*) får raderas direkt utan arkivering; använd offboardCustomerInstance för cust-*."
        );
      }
      if (existing.status === "expired_cleaned") {
        throw new FleetValidationError(`Instans '${instanceId}' är redan städad.`);
      }

      await deps.computeProvisioner.deleteService(instanceId);
      await deps.secretStore.deleteInstanceSecrets(instanceId);
      await deps.dbProvisioner.deprovisionDatabase(instanceId, existing.dbProviderMeta);

      const doneIso = nowFn().toISOString();
      const updated = await deps.repo.upsertInstance({
        ...existing,
        status: "expired_cleaned",
        serviceUrl: null,
        dbProviderMeta: {},
        nowIso: doneIso
      });
      await deps.repo.appendAuditEvent({
        instanceId,
        eventType: "EPHEMERAL_DELETED",
        actorEmail,
        details: { previousStatus: existing.status, expiresAt: existing.expiresAt },
        nowIso: doneIso
      });
      return updated;
    },

    getInstance: (instanceId: string) => deps.repo.getInstance(instanceId),
    listInstances: () => deps.repo.listInstances(),
    listReleaseChannels: () => deps.repo.listReleaseChannels(),
    listAuditEvents: (instanceId?: string, limit = 100): Promise<FleetAuditEventRecord[]> =>
      deps.repo.listAuditEvents(instanceId, limit)
  };
}

export type FleetEngine = ReturnType<typeof createFleetEngine>;
