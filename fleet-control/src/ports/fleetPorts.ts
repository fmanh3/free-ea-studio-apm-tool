export type InstanceKind = "ephemeral" | "customer";
export type InstanceAppEnv = "staging" | "production";
export type ReleaseChannel = "pinned" | "canary" | "stable";
export type InstanceStatus =
  | "provisioning"
  | "active"
  | "suspended"
  | "failed"
  | "decommissioned"
  | "expired_cleaned";
export type DatabaseDriverType = "neon-project" | "postgres-logical-db";
export type SeedMode = "empty" | "sample-landscape" | "archive-snapshot";

export interface FleetInstanceRecord {
  instanceId: string;
  kind: InstanceKind;
  displayName: string;
  status: InstanceStatus;
  appEnv: InstanceAppEnv;
  releaseChannel: ReleaseChannel;
  currentReleaseSha: string;
  previousReleaseSha: string | null;
  serviceUrl: string | null;
  allowedDomains: string[];
  dbDriver: DatabaseDriverType;
  dbProviderMeta: Record<string, unknown>;
  expiresAt: string | null;
  archiveGcsUri: string | null;
  archiveSha256: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FleetAuditEventRecord {
  id: string;
  instanceId: string;
  eventType: string;
  actorEmail: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface FleetReleaseChannelRecord {
  channel: "canary" | "stable";
  targetReleaseSha: string;
  updatedBy: string;
  updatedAt: string;
}

export interface ProvisionedDatabase {
  driver: DatabaseDriverType;
  pooledUrl: string;
  unpooledUrl: string;
  providerMeta: Record<string, unknown>;
}

export interface DatabaseProvisionerPort {
  readonly driver: DatabaseDriverType;
  provisionDatabase(instanceId: string): Promise<ProvisionedDatabase>;
  deprovisionDatabase(instanceId: string, providerMeta: Record<string, unknown>): Promise<void>;
}

export interface InstanceSecretRefs {
  databaseUrlSecretId: string;
  databaseUrlUnpooledSecretId: string;
  sessionSecretId: string;
  sharedPasswordSecretId?: string;
}

export function getInstanceSecretIds(
  instanceId: string,
  includeSharedPassword = false
): InstanceSecretRefs {
  return {
    databaseUrlSecretId: `apm-inst-${instanceId}-db-url`,
    databaseUrlUnpooledSecretId: `apm-inst-${instanceId}-db-url-unpooled`,
    sessionSecretId: `apm-inst-${instanceId}-session-secret`,
    ...(includeSharedPassword ? { sharedPasswordSecretId: `apm-inst-${instanceId}-shared-pw` } : {})
  };
}

export interface SecretStorePort {
  ensureInstanceSecrets(input: {
    instanceId: string;
    databaseUrl: string;
    databaseUrlUnpooled: string;
    sessionSecret: string;
    sharedPassword?: string | null;
    accessorServiceAccountEmail: string;
  }): Promise<InstanceSecretRefs>;
  readSecretVersion(secretId: string): Promise<string | null>;
  deleteInstanceSecrets(instanceId: string): Promise<void>;
}

export interface DeployedServiceInfo {
  serviceName: string;
  serviceUrl: string;
}

export interface ComputeProvisionerPort {
  deployService(input: {
    instanceId: string;
    appEnv: InstanceAppEnv;
    imageUri: string;
    releaseSha: string;
    runtimeServiceAccountEmail: string;
    allowedDomains: string[];
    authBrokerUrl: string;
    authBrokerPublicKey: string;
    secretRefs: InstanceSecretRefs;
    minInstances?: number;
    maxInstances?: number;
    allowPublicAccess: boolean;
    rootAdminEmail?: string;
  }): Promise<DeployedServiceInfo>;
  setPublicInvokerAccess(instanceId: string, enabled: boolean): Promise<void>;
  deleteService(instanceId: string): Promise<void>;
}

export interface UploadedArchiveInfo {
  gcsUri: string;
  sha256: string;
  byteSize: number;
}

export interface ArchiveStoragePort {
  uploadArchive(objectPath: string, gzBuffer: Buffer): Promise<UploadedArchiveInfo>;
  downloadArchive(gcsUri: string): Promise<Buffer>;
}

export interface TargetInstanceDbOperatorPort {
  initializeSchema(input: {
    unpooledUrl: string;
    instanceId: string;
    appEnv: InstanceAppEnv;
    seedMode: SeedMode;
    snapshotGzBuffer?: Buffer;
    rootAdminEmail?: string;
  }): Promise<{ appliedMigrations: string[] }>;
  exportSnapshotGzip(input: {
    unpooledUrl: string;
    sourceInstanceId: string;
    includeIamState?: boolean;
  }): Promise<{ gzBuffer: Buffer; sha256: string }>;
  runMigrations(input: { unpooledUrl: string }): Promise<{ appliedMigrations: string[] }>;
}

export * from "./fleetIamTypes";
