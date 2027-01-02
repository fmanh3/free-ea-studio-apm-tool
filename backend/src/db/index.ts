export {
  DatabaseUnavailableError,
  HttpDomainError,
  OptimisticLockConflictError,
  bindTransactionAsDatabase,
  createPgDatabase,
  createPgliteDatabase,
  parseJsonColumn,
  toIsoTimestamp,
  type CreatePgDatabaseOptions,
  type PGliteLike,
  type SqlDatabase,
  type SqlExecutor,
  type SqlQueryResult
} from "./database";

export {
  DEFAULT_MIGRATIONS_DIR,
  MigrationChecksumMismatchError,
  checkDatabaseReadiness,
  computeMigrationChecksum,
  ensureMigrationTables,
  listMigrationFiles,
  runPendingMigrations,
  type AppliedMigrationsResult,
  type DatabaseReadinessReport,
  type MigrationFile
} from "./migrator";

export {
  createGraphRepo,
  createSqlGraphStoreAdapter,
  type BlastRadiusResult,
  type CapabilityRollupRow,
  type GraphRepo,
  type UpsertTechnicalRelationReviewInput,
  type VersionedEdgeRecord,
  type VersionedNodeRecord
} from "./repos/graphRepo";

export {
  createPortfolioRepo,
  type ObjectComponentVersionRecord,
  type PortfolioObsolescenceRecord,
  type PortfolioRepo,
  type PortfolioReplacementCandidateRecord,
  type ReplacementRecord,
  type StoredHorizonSignalRecord
} from "./repos/portfolioRepo";

export {
  createGovernanceRepo,
  type AuditEventInput,
  type AuditEventRecord,
  type GovernanceRepo,
  type QualitySealRecord,
  type StoredProposal
} from "./repos/governanceRepo";

export {
  createTransformationRepo,
  type MarketSoundingRecord,
  type ScenarioRecord,
  type TransformationRepo,
  type VersionedEntity
} from "./repos/transformationRepo";

export {
  createWorkspaceRepo,
  type BoardRecord,
  type FolderRecord,
  type WorkspaceRepo
} from "./repos/workspaceRepo";

export {
  createSessionRepo,
  deriveSessionTokenHash,
  type SessionRepo
} from "./repos/sessionRepo";

export {
  createIamRepo,
  seedInitialTargetRootInDb,
  type IamRepo,
  type StoredIamUserRecord,
  type UpsertIamUserRowInput
} from "./repos/iamRepo";

import type { SqlDatabase } from "./database";
import { createGraphRepo } from "./repos/graphRepo";
import { createPortfolioRepo } from "./repos/portfolioRepo";
import { createGovernanceRepo } from "./repos/governanceRepo";
import { createTransformationRepo } from "./repos/transformationRepo";
import { createWorkspaceRepo } from "./repos/workspaceRepo";
import { createSessionRepo } from "./repos/sessionRepo";
import { createIamRepo } from "./repos/iamRepo";

export function createRepositories(db: SqlDatabase) {
  return {
    graph: createGraphRepo(db),
    portfolio: createPortfolioRepo(db),
    governance: createGovernanceRepo(db),
    transformation: createTransformationRepo(db),
    workspace: createWorkspaceRepo(db),
    session: createSessionRepo(db),
    iam: createIamRepo(db)
  };
}

export {
  seedDatabase,
  type SeedDatabaseOptions,
  createDefaultScenarios,
  createDefaultObsolescenceRecords,
  createDefaultReplacementCandidates
} from "./seed";

export {
  IAM_SNAPSHOT_TABLES,
  LEGACY_SNAPSHOT_FORMAT_V1,
  SNAPSHOT_EXCLUDED_TABLES,
  SNAPSHOT_FORMAT,
  SNAPSHOT_SESSION_EXCLUDED_TABLES,
  SNAPSHOT_TABLE_SPECS,
  SnapshotIntegrityError,
  computeSnapshotPayloadSha256,
  decodeSnapshotBuffer,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  restorePortableSnapshot,
  getDomainSnapshotTableNames,
  clearAllDomainDataPreservingIamInTx,
  inspectDomainVsIamCounts,
  type ExportPortableSnapshotOptions,
  type PortableSnapshotEnvelope,
  type PortableSnapshotManifest,
  type RestorePortableSnapshotOptions,
  type RestorePortableSnapshotResult
} from "./portableSnapshot";

export type DbRepositories = ReturnType<typeof createRepositories>;
