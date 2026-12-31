import { parseJsonColumn, toIsoTimestamp, type SqlDatabase } from "./database";
import type {
  FleetIamRoleGroupRecord,
  FleetIamRoleRecord,
  FleetIamUserRecord,
  FleetIamUserStatus,
  FleetPermission
} from "../ports/fleetIamTypes";

interface RawRoleRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  permissions: unknown;
  is_system: boolean;
  created_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

interface RawGroupRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  role_ids: unknown;
  is_system: boolean;
  created_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

interface RawUserRow extends Record<string, unknown> {
  id: string;
  email: string;
  display_name: string | null;
  status: FleetIamUserStatus;
  group_ids: unknown;
  direct_role_ids: unknown;
  oidc_subject: string | null;
  last_login_at: unknown;
  invited_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

function mapRoleRow(row: RawRoleRow): FleetIamRoleRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: parseJsonColumn<FleetPermission[]>(row.permissions, []),
    isSystem: Boolean(row.is_system),
    createdBy: row.created_by ?? null,
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

function mapGroupRow(row: RawGroupRow): FleetIamRoleGroupRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    roleIds: parseJsonColumn<string[]>(row.role_ids, []),
    isSystem: Boolean(row.is_system),
    createdBy: row.created_by ?? null,
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

function mapUserRow(row: RawUserRow): FleetIamUserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name ?? null,
    status: row.status,
    groupIds: parseJsonColumn<string[]>(row.group_ids, []),
    directRoleIds: parseJsonColumn<string[]>(row.direct_role_ids, []),
    oidcSubject: row.oidc_subject ?? null,
    lastLoginAt: row.last_login_at ? toIsoTimestamp(row.last_login_at) : null,
    invitedBy: row.invited_by ?? null,
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at)
  };
}

export function createFleetIamRepo(db: SqlDatabase) {
  return {
    async listRoles(): Promise<FleetIamRoleRecord[]> {
      const res = await db.query<RawRoleRow>(
        "SELECT * FROM fleet_iam_roles ORDER BY is_system DESC, name ASC"
      );
      return res.rows.map(mapRoleRow);
    },

    async getRoleById(id: string): Promise<FleetIamRoleRecord | null> {
      const res = await db.query<RawRoleRow>("SELECT * FROM fleet_iam_roles WHERE id = $1", [id]);
      return res.rows[0] ? mapRoleRow(res.rows[0]) : null;
    },

    async getRoleByName(name: string): Promise<FleetIamRoleRecord | null> {
      const res = await db.query<RawRoleRow>(
        "SELECT * FROM fleet_iam_roles WHERE LOWER(name) = LOWER($1)",
        [name]
      );
      return res.rows[0] ? mapRoleRow(res.rows[0]) : null;
    },

    async createRole(input: {
      id: string;
      name: string;
      description: string;
      permissions: FleetPermission[];
      createdBy: string | null;
      nowIso: string;
    }): Promise<FleetIamRoleRecord> {
      const res = await db.query<RawRoleRow>(
        `INSERT INTO fleet_iam_roles (id, name, description, permissions, is_system, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, FALSE, $5, $6::timestamptz, $6::timestamptz)
         RETURNING *`,
        [
          input.id,
          input.name,
          input.description,
          JSON.stringify(input.permissions),
          input.createdBy,
          input.nowIso
        ]
      );
      return mapRoleRow(res.rows[0]);
    },

    async updateRole(
      id: string,
      input: {
        name: string;
        description: string;
        permissions: FleetPermission[];
        nowIso: string;
      }
    ): Promise<FleetIamRoleRecord | null> {
      const res = await db.query<RawRoleRow>(
        `UPDATE fleet_iam_roles
         SET name = $2, description = $3, permissions = $4::jsonb, updated_at = $5::timestamptz
         WHERE id = $1
         RETURNING *`,
        [id, input.name, input.description, JSON.stringify(input.permissions), input.nowIso]
      );
      return res.rows[0] ? mapRoleRow(res.rows[0]) : null;
    },

    async deleteRole(id: string): Promise<boolean> {
      const res = await db.query("DELETE FROM fleet_iam_roles WHERE id = $1 AND is_system = FALSE", [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listRoleGroups(): Promise<FleetIamRoleGroupRecord[]> {
      const res = await db.query<RawGroupRow>(
        "SELECT * FROM fleet_iam_role_groups ORDER BY is_system DESC, name ASC"
      );
      return res.rows.map(mapGroupRow);
    },

    async getRoleGroupById(id: string): Promise<FleetIamRoleGroupRecord | null> {
      const res = await db.query<RawGroupRow>(
        "SELECT * FROM fleet_iam_role_groups WHERE id = $1",
        [id]
      );
      return res.rows[0] ? mapGroupRow(res.rows[0]) : null;
    },

    async getRoleGroupByName(name: string): Promise<FleetIamRoleGroupRecord | null> {
      const res = await db.query<RawGroupRow>(
        "SELECT * FROM fleet_iam_role_groups WHERE LOWER(name) = LOWER($1)",
        [name]
      );
      return res.rows[0] ? mapGroupRow(res.rows[0]) : null;
    },

    async createRoleGroup(input: {
      id: string;
      name: string;
      description: string;
      roleIds: string[];
      createdBy: string | null;
      nowIso: string;
    }): Promise<FleetIamRoleGroupRecord> {
      const res = await db.query<RawGroupRow>(
        `INSERT INTO fleet_iam_role_groups (id, name, description, role_ids, is_system, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, FALSE, $5, $6::timestamptz, $6::timestamptz)
         RETURNING *`,
        [
          input.id,
          input.name,
          input.description,
          JSON.stringify(input.roleIds),
          input.createdBy,
          input.nowIso
        ]
      );
      return mapGroupRow(res.rows[0]);
    },

    async updateRoleGroup(
      id: string,
      input: {
        name: string;
        description: string;
        roleIds: string[];
        nowIso: string;
      }
    ): Promise<FleetIamRoleGroupRecord | null> {
      const res = await db.query<RawGroupRow>(
        `UPDATE fleet_iam_role_groups
         SET name = $2, description = $3, role_ids = $4::jsonb, updated_at = $5::timestamptz
         WHERE id = $1
         RETURNING *`,
        [id, input.name, input.description, JSON.stringify(input.roleIds), input.nowIso]
      );
      return res.rows[0] ? mapGroupRow(res.rows[0]) : null;
    },

    async deleteRoleGroup(id: string): Promise<boolean> {
      const res = await db.query(
        "DELETE FROM fleet_iam_role_groups WHERE id = $1 AND is_system = FALSE",
        [id]
      );
      return (res.rowCount ?? 0) > 0;
    },

    async listUsers(): Promise<FleetIamUserRecord[]> {
      const res = await db.query<RawUserRow>(
        "SELECT * FROM fleet_iam_users ORDER BY created_at ASC, email ASC"
      );
      return res.rows.map(mapUserRow);
    },

    async getUserById(id: string): Promise<FleetIamUserRecord | null> {
      const res = await db.query<RawUserRow>("SELECT * FROM fleet_iam_users WHERE id = $1", [id]);
      return res.rows[0] ? mapUserRow(res.rows[0]) : null;
    },

    async getUserByEmail(email: string): Promise<FleetIamUserRecord | null> {
      const normalizedEmail = email.trim().toLowerCase();
      const res = await db.query<RawUserRow>(
        "SELECT * FROM fleet_iam_users WHERE LOWER(email) = $1",
        [normalizedEmail]
      );
      return res.rows[0] ? mapUserRow(res.rows[0]) : null;
    },

    async createUser(input: {
      id: string;
      email: string;
      displayName: string | null;
      status: FleetIamUserStatus;
      groupIds: string[];
      directRoleIds: string[];
      invitedBy: string | null;
      nowIso: string;
    }): Promise<FleetIamUserRecord> {
      const res = await db.query<RawUserRow>(
        `INSERT INTO fleet_iam_users (id, email, display_name, status, group_ids, direct_role_ids, invited_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::timestamptz, $8::timestamptz)
         RETURNING *`,
        [
          input.id,
          input.email.trim().toLowerCase(),
          input.displayName,
          input.status,
          JSON.stringify(input.groupIds),
          JSON.stringify(input.directRoleIds),
          input.invitedBy,
          input.nowIso
        ]
      );
      return mapUserRow(res.rows[0]);
    },

    async updateUser(
      id: string,
      input: {
        displayName: string | null;
        status: FleetIamUserStatus;
        groupIds: string[];
        directRoleIds: string[];
        oidcSubject: string | null;
        lastLoginAt: string | null;
        nowIso: string;
      }
    ): Promise<FleetIamUserRecord | null> {
      const res = await db.query<RawUserRow>(
        `UPDATE fleet_iam_users
         SET display_name = $2,
             status = $3,
             group_ids = $4::jsonb,
             direct_role_ids = $5::jsonb,
             oidc_subject = $6,
             last_login_at = $7::timestamptz,
             updated_at = $8::timestamptz
         WHERE id = $1
         RETURNING *`,
        [
          id,
          input.displayName,
          input.status,
          JSON.stringify(input.groupIds),
          JSON.stringify(input.directRoleIds),
          input.oidcSubject,
          input.lastLoginAt,
          input.nowIso
        ]
      );
      return res.rows[0] ? mapUserRow(res.rows[0]) : null;
    },

    async deleteUser(id: string): Promise<boolean> {
      const res = await db.query("DELETE FROM fleet_iam_users WHERE id = $1", [id]);
      return (res.rowCount ?? 0) > 0;
    }
  };
}

export type FleetIamRepo = ReturnType<typeof createFleetIamRepo>;
