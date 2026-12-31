import {
  type AccessMode,
  type AppPermission,
  type IamAccessPolicyDto,
  type IamRoleDto,
  type IamRoleGroupDto,
  type IamRoleScope,
  type IamUserStatus,
  SYSTEM_DEFAULT_READER_GROUP_ID,
  SYSTEM_IAM_ROLE_GROUPS,
  SYSTEM_IAM_ROLES,
  isAccessMode,
  isAppPermission,
  isIamRoleScope,
  isIamUserStatus,
  normalizeIamEmail
} from "../../../../shared";
import { type SqlDatabase, bindTransactionAsDatabase, parseJsonColumn, toIsoTimestamp } from "../database";

export interface StoredIamUserRecord {
  email: string;
  displayName: string | null;
  status: IamUserStatus;
  isRoot: boolean;
  isEnvBootstrappedRoot: boolean;
  groupIds: string[];
  directRoleIds: string[];
  invitedBy: string | null;
  invitedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertIamUserRowInput {
  email: string;
  displayName?: string | null;
  status?: IamUserStatus;
  isRoot?: boolean;
  isEnvBootstrappedRoot?: boolean;
  groupIds?: readonly string[];
  directRoleIds?: readonly string[];
  invitedBy?: string | null;
  invitedAt?: string | null;
  lastLoginAt?: string | null;
}

interface RawIamRoleRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  app_scope: string;
  permissions: unknown;
  is_system: boolean;
  created_at: unknown;
  updated_at: unknown;
}

interface RawIamRoleGroupRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  role_ids: unknown;
  is_system: boolean;
  created_at: unknown;
  updated_at: unknown;
}

interface RawIamAccessPolicyRow extends Record<string, unknown> {
  access_mode: string;
  default_group_id: string;
  updated_by: string | null;
  updated_at: unknown;
}

interface RawIamUserRow extends Record<string, unknown> {
  email: string;
  display_name: string | null;
  status: string;
  is_root: boolean;
  is_env_bootstrapped_root: boolean;
  group_ids: unknown;
  direct_role_ids: unknown;
  invited_by: string | null;
  invited_at: unknown;
  last_login_at: unknown;
  created_at: unknown;
  updated_at: unknown;
}

function parseStringArray(raw: unknown): string[] {
  const arr = parseJsonColumn<unknown[]>(raw, []);
  return Array.isArray(arr) ? arr.map(v => String(v)) : [];
}

function mapRoleRow(row: RawIamRoleRow): IamRoleDto {
  const scopeRaw = String(row.app_scope || "shared");
  const appScope: IamRoleScope = isIamRoleScope(scopeRaw) ? scopeRaw : "shared";
  const permissions = parseStringArray(row.permissions).filter(isAppPermission);
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ""),
    appScope,
    permissions,
    isSystem: Boolean(row.is_system),
    createdAt: toIsoTimestamp(row.created_at) || new Date(0).toISOString(),
    updatedAt: toIsoTimestamp(row.updated_at) || new Date(0).toISOString()
  };
}

function mapRoleGroupRow(row: RawIamRoleGroupRow): IamRoleGroupDto {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ""),
    roleIds: parseStringArray(row.role_ids),
    isSystem: Boolean(row.is_system),
    createdAt: toIsoTimestamp(row.created_at) || new Date(0).toISOString(),
    updatedAt: toIsoTimestamp(row.updated_at) || new Date(0).toISOString()
  };
}

function mapUserRow(row: RawIamUserRow): StoredIamUserRecord {
  const rawStatus = String(row.status || "invited");
  const status: IamUserStatus = isIamUserStatus(rawStatus) ? rawStatus : "invited";
  return {
    email: String(row.email),
    displayName: row.display_name !== null ? String(row.display_name) : null,
    status,
    isRoot: Boolean(row.is_root),
    isEnvBootstrappedRoot: Boolean(row.is_env_bootstrapped_root),
    groupIds: parseStringArray(row.group_ids),
    directRoleIds: parseStringArray(row.direct_role_ids),
    invitedBy: row.invited_by !== null ? String(row.invited_by) : null,
    invitedAt: row.invited_at ? toIsoTimestamp(row.invited_at) : null,
    lastLoginAt: row.last_login_at ? toIsoTimestamp(row.last_login_at) : null,
    createdAt: toIsoTimestamp(row.created_at) || new Date(0).toISOString(),
    updatedAt: toIsoTimestamp(row.updated_at) || new Date(0).toISOString()
  };
}

export function createIamRepo(db: SqlDatabase) {
  return {
    async syncSystemDefaults(): Promise<void> {
      await db.query(
        `INSERT INTO iam_access_policy (id, access_mode, default_group_id, updated_by, updated_at)
         VALUES ('default', 'invite_only', $1, 'system', NOW())
         ON CONFLICT (id) DO NOTHING`,
        [SYSTEM_DEFAULT_READER_GROUP_ID]
      );

      for (const role of SYSTEM_IAM_ROLES) {
        await db.query(
          `INSERT INTO iam_roles (id, name, description, app_scope, permissions, is_system, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, TRUE, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             app_scope = EXCLUDED.app_scope,
             permissions = EXCLUDED.permissions,
             updated_at = NOW()
           WHERE iam_roles.is_system = TRUE`,
          [role.id, role.name, role.description, role.appScope, JSON.stringify(role.permissions)]
        );
      }

      for (const group of SYSTEM_IAM_ROLE_GROUPS) {
        await db.query(
          `INSERT INTO iam_role_groups (id, name, description, role_ids, is_system, created_at, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, TRUE, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             role_ids = EXCLUDED.role_ids,
             updated_at = NOW()
           WHERE iam_role_groups.is_system = TRUE`,
          [group.id, group.name, group.description, JSON.stringify(group.roleIds)]
        );
      }
    },

    async getAccessPolicy(): Promise<IamAccessPolicyDto> {
      const res = await db.query<RawIamAccessPolicyRow>(
        `SELECT access_mode, default_group_id, updated_by, updated_at
         FROM iam_access_policy
         WHERE id = 'default'`
      );
      const row = res.rows[0];
      if (!row) {
        return {
          accessMode: "invite_only",
          defaultGroupId: SYSTEM_DEFAULT_READER_GROUP_ID,
          updatedBy: "system",
          updatedAt: new Date(0).toISOString()
        };
      }
      const modeRaw = String(row.access_mode || "invite_only");
      const accessMode: AccessMode = isAccessMode(modeRaw) ? modeRaw : "invite_only";
      return {
        accessMode,
        defaultGroupId: String(row.default_group_id || SYSTEM_DEFAULT_READER_GROUP_ID),
        updatedBy: row.updated_by !== null ? String(row.updated_by) : null,
        updatedAt: toIsoTimestamp(row.updated_at) || new Date(0).toISOString()
      };
    },

    async updateAccessPolicy(input: {
      accessMode: AccessMode;
      defaultGroupId: string;
      updatedBy: string;
    }): Promise<IamAccessPolicyDto> {
      const res = await db.query<RawIamAccessPolicyRow>(
        `INSERT INTO iam_access_policy (id, access_mode, default_group_id, updated_by, updated_at)
         VALUES ('default', $1, $2, $3, NOW())
         ON CONFLICT (id) DO UPDATE SET
           access_mode = EXCLUDED.access_mode,
           default_group_id = EXCLUDED.default_group_id,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
         RETURNING access_mode, default_group_id, updated_by, updated_at`,
        [input.accessMode, input.defaultGroupId, input.updatedBy]
      );
      const row = res.rows[0];
      return {
        accessMode: (row ? String(row.access_mode) : input.accessMode) as AccessMode,
        defaultGroupId: row ? String(row.default_group_id) : input.defaultGroupId,
        updatedBy: row?.updated_by ?? input.updatedBy,
        updatedAt: (row ? toIsoTimestamp(row.updated_at) : null) || new Date().toISOString()
      };
    },

    async listRoles(): Promise<IamRoleDto[]> {
      const res = await db.query<RawIamRoleRow>(
        `SELECT id, name, description, app_scope, permissions, is_system, created_at, updated_at
         FROM iam_roles
         ORDER BY is_system DESC, name ASC, id ASC`
      );
      return res.rows.map(mapRoleRow);
    },

    async getRoleById(id: string): Promise<IamRoleDto | null> {
      const res = await db.query<RawIamRoleRow>(
        `SELECT id, name, description, app_scope, permissions, is_system, created_at, updated_at
         FROM iam_roles
         WHERE id = $1`,
        [id]
      );
      return res.rows[0] ? mapRoleRow(res.rows[0]) : null;
    },

    async upsertCustomRole(input: {
      id: string;
      name: string;
      description: string;
      appScope: IamRoleScope;
      permissions: readonly AppPermission[];
    }): Promise<IamRoleDto> {
      const res = await db.query<RawIamRoleRow>(
        `INSERT INTO iam_roles (id, name, description, app_scope, permissions, is_system, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, FALSE, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           app_scope = EXCLUDED.app_scope,
           permissions = EXCLUDED.permissions,
           updated_at = NOW()
         WHERE iam_roles.is_system = FALSE
         RETURNING id, name, description, app_scope, permissions, is_system, created_at, updated_at`,
        [input.id, input.name, input.description, input.appScope, JSON.stringify(input.permissions)]
      );
      return mapRoleRow(res.rows[0]);
    },

    async deleteCustomRole(id: string): Promise<boolean> {
      const res = await db.query(`DELETE FROM iam_roles WHERE id = $1 AND is_system = FALSE`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listRoleGroups(): Promise<IamRoleGroupDto[]> {
      const res = await db.query<RawIamRoleGroupRow>(
        `SELECT id, name, description, role_ids, is_system, created_at, updated_at
         FROM iam_role_groups
         ORDER BY is_system DESC, name ASC, id ASC`
      );
      return res.rows.map(mapRoleGroupRow);
    },

    async getRoleGroupById(id: string): Promise<IamRoleGroupDto | null> {
      const res = await db.query<RawIamRoleGroupRow>(
        `SELECT id, name, description, role_ids, is_system, created_at, updated_at
         FROM iam_role_groups
         WHERE id = $1`,
        [id]
      );
      return res.rows[0] ? mapRoleGroupRow(res.rows[0]) : null;
    },

    async upsertCustomRoleGroup(input: {
      id: string;
      name: string;
      description: string;
      roleIds: readonly string[];
    }): Promise<IamRoleGroupDto> {
      const res = await db.query<RawIamRoleGroupRow>(
        `INSERT INTO iam_role_groups (id, name, description, role_ids, is_system, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, FALSE, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           role_ids = EXCLUDED.role_ids,
           updated_at = NOW()
         WHERE iam_role_groups.is_system = FALSE
         RETURNING id, name, description, role_ids, is_system, created_at, updated_at`,
        [input.id, input.name, input.description, JSON.stringify(input.roleIds)]
      );
      return mapRoleGroupRow(res.rows[0]);
    },

    async deleteCustomRoleGroup(id: string): Promise<boolean> {
      const res = await db.query(`DELETE FROM iam_role_groups WHERE id = $1 AND is_system = FALSE`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listUsers(): Promise<StoredIamUserRecord[]> {
      const res = await db.query<RawIamUserRow>(
        `SELECT email, display_name, status, is_root, is_env_bootstrapped_root,
                group_ids, direct_role_ids, invited_by, invited_at, last_login_at, created_at, updated_at
         FROM iam_users
         ORDER BY is_root DESC, email ASC`
      );
      return res.rows.map(mapUserRow);
    },

    async getUserByEmail(email: string): Promise<StoredIamUserRecord | null> {
      const normalized = normalizeIamEmail(email);
      const res = await db.query<RawIamUserRow>(
        `SELECT email, display_name, status, is_root, is_env_bootstrapped_root,
                group_ids, direct_role_ids, invited_by, invited_at, last_login_at, created_at, updated_at
         FROM iam_users
         WHERE email = $1`,
        [normalized]
      );
      return res.rows[0] ? mapUserRow(res.rows[0]) : null;
    },

    async listActiveRootEmailsForUpdate(): Promise<Array<{ email: string; isEnvBootstrappedRoot: boolean }>> {
      const res = await db.query<{ email: string; is_env_bootstrapped_root: boolean }>(
        `SELECT email, is_env_bootstrapped_root
         FROM iam_users
         WHERE is_root = TRUE AND status <> 'disabled'
         ORDER BY email ASC
         FOR UPDATE`
      );
      return res.rows.map(r => ({
        email: String(r.email),
        isEnvBootstrappedRoot: Boolean(r.is_env_bootstrapped_root)
      }));
    },

    async upsertUser(input: UpsertIamUserRowInput): Promise<StoredIamUserRecord> {
      const email = normalizeIamEmail(input.email);
      const res = await db.query<RawIamUserRow>(
        `INSERT INTO iam_users (
           email, display_name, status, is_root, is_env_bootstrapped_root,
           group_ids, direct_role_ids, invited_by, invited_at, last_login_at, created_at, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9::timestamptz, $10::timestamptz, NOW(), NOW()
         )
         ON CONFLICT (email) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           status = EXCLUDED.status,
           is_root = EXCLUDED.is_root,
           is_env_bootstrapped_root = EXCLUDED.is_env_bootstrapped_root,
           group_ids = EXCLUDED.group_ids,
           direct_role_ids = EXCLUDED.direct_role_ids,
           invited_by = EXCLUDED.invited_by,
           invited_at = EXCLUDED.invited_at,
           last_login_at = EXCLUDED.last_login_at,
           updated_at = NOW()
         RETURNING email, display_name, status, is_root, is_env_bootstrapped_root,
                   group_ids, direct_role_ids, invited_by, invited_at, last_login_at, created_at, updated_at`,
        [
          email,
          input.displayName ?? null,
          input.status ?? "invited",
          Boolean(input.isRoot),
          Boolean(input.isEnvBootstrappedRoot),
          JSON.stringify(input.groupIds ?? []),
          JSON.stringify(input.directRoleIds ?? []),
          input.invitedBy ?? null,
          input.invitedAt ?? null,
          input.lastLoginAt ?? null
        ]
      );
      return mapUserRow(res.rows[0]);
    },

    async deleteUser(email: string): Promise<boolean> {
      const normalized = normalizeIamEmail(email);
      const res = await db.query(`DELETE FROM iam_users WHERE email = $1`, [normalized]);
      return (res.rowCount ?? 0) > 0;
    }
  };
}

export type IamRepo = ReturnType<typeof createIamRepo>;

/**
 * Etablerar initial Root-användare och fail-closed 'invite_only'-läge vid provisionering av målinstans (ADR 0028).
 */
export async function seedInitialTargetRootInDb(db: SqlDatabase, rootEmail: string): Promise<StoredIamUserRecord> {
  const email = normalizeIamEmail(rootEmail);
  return db.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, db.dialect);
    const repo = createIamRepo(txDb);
    await repo.syncSystemDefaults();
    const existing = await repo.getUserByEmail(email);
    const nowIso = new Date().toISOString();
    return repo.upsertUser({
      email,
      displayName: existing?.displayName ?? null,
      status: existing?.status === "active" ? "active" : "invited",
      isRoot: true,
      isEnvBootstrappedRoot: existing?.isEnvBootstrappedRoot ?? false,
      groupIds: existing?.groupIds ?? [],
      directRoleIds: existing?.directRoleIds ?? [],
      invitedBy: existing?.invitedBy ?? "fleet-control",
      invitedAt: existing?.invitedAt ?? nowIso,
      lastLoginAt: existing?.lastLoginAt ?? null
    });
  });
}
