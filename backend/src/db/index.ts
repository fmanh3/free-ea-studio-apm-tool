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
  type VersionedEdgeRecord,
  type VersionedNodeRecord
} from "./repos/graphRepo";

export {
  createPortfolioRepo,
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

import type { SqlDatabase } from "./database";
import { createGraphRepo } from "./repos/graphRepo";
import { createPortfolioRepo } from "./repos/portfolioRepo";
import { createGovernanceRepo } from "./repos/governanceRepo";
import { createTransformationRepo } from "./repos/transformationRepo";
import { createWorkspaceRepo } from "./repos/workspaceRepo";
import { createSessionRepo } from "./repos/sessionRepo";

export function createRepositories(db: SqlDatabase) {
  return {
    graph: createGraphRepo(db),
    portfolio: createPortfolioRepo(db),
    governance: createGovernanceRepo(db),
    transformation: createTransformationRepo(db),
    workspace: createWorkspaceRepo(db),
    session: createSessionRepo(db)
  };
}

export {
  seedDatabase,
  createDefaultScenarios,
  createDefaultObsolescenceRecords,
  createDefaultReplacementCandidates
} from "./seed";

export {
  decodeFirestoreFields,
  decodeFirestoreValue,
  exportFirestoreToSnapshot,
  importFirestoreSnapshotToPostgres,
  verifyFirestoreMigration,
  type ExportFirestoreOptions,
  type FirestoreExportSnapshot,
  type FirestoreRestDocument,
  type FirestoreRestValue,
  type ImportFirestoreOptions,
  type ImportFirestoreResult,
  type MigrationVerificationReport
} from "./firestoreMigration";

export type DbRepositories = ReturnType<typeof createRepositories>;
