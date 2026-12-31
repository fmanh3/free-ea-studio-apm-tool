import crypto from "crypto";
import type { FleetRepo } from "../db/fleetRepo";
import type { FleetIamRepo } from "../db/fleetIamRepo";
import {
  FLEET_PERMISSIONS,
  FLEET_PERMISSION_CATALOG,
  FleetIamError,
  type FleetEffectiveAuthz,
  type FleetIamRoleGroupRecord,
  type FleetIamRoleRecord,
  type FleetIamSummaryPayload,
  type FleetIamUserRecord,
  type FleetIamUserStatus,
  type FleetPermission
} from "../ports/fleetIamTypes";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_PERMISSION_SET = new Set<string>(FLEET_PERMISSIONS);

function normalizeStringArray(raw: unknown, fieldName: string): string[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new FleetIamError(`${fieldName} måste vara en lista.`);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim()) {
      throw new FleetIamError(`${fieldName} innehåller ett ogiltigt värde.`);
    }
    const clean = item.trim();
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function validatePermissionList(raw: unknown): FleetPermission[] {
  const list = normalizeStringArray(raw, "permissions");
  if (list.length === 0) {
    throw new FleetIamError("Minst en behörighet måste anges för rollen.");
  }
  const valid: FleetPermission[] = [];
  for (const key of list) {
    if (!VALID_PERMISSION_SET.has(key)) {
      throw new FleetIamError(`Okänd Fleet-behörighet: ${key}`);
    }
    valid.push(key as FleetPermission);
  }
  return valid;
}

function requireNonEmptyName(raw: unknown, label: string): string {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new FleetIamError(`${label} saknas.`);
  }
  return raw.trim();
}

function normalizeDescription(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new FleetIamError("E-postadress saknas.");
  }
  const normalized = raw.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalized)) {
    throw new FleetIamError("Ogiltig e-postadress.");
  }
  return normalized;
}

export interface FleetIamEngineOptions {
  iamRepo: FleetIamRepo;
  fleetRepo: FleetRepo;
  adminAllowlist: Set<string>;
  now?: () => Date;
}

export function createFleetIamEngine(options: FleetIamEngineOptions) {
  const nowFn = options.now ?? (() => new Date());

  function isRootEmail(email: string): boolean {
    return options.adminAllowlist.has(email.trim().toLowerCase());
  }

  function ensureNotRootEmail(email: string): void {
    if (isRootEmail(email)) {
      throw new FleetIamError(
        "Kontot finns i CONTROL_ADMIN_EMAILS (Root) och kan inte skuggas eller ändras som brukskonto.",
        409
      );
    }
  }

  async function recordAudit(eventType: string, actorEmail: string, details: Record<string, unknown>): Promise<void> {
    await options.fleetRepo.appendAuditEvent({
      instanceId: "fleet-iam",
      eventType,
      actorEmail,
      details,
      nowIso: nowFn().toISOString()
    });
  }

  async function ensureRoleIdsExist(roleIds: string[]): Promise<void> {
    if (roleIds.length === 0) return;
    const allRoles = await options.iamRepo.listRoles();
    const known = new Set(allRoles.map((r) => r.id));
    for (const id of roleIds) {
      if (!known.has(id)) {
        throw new FleetIamError(`Okänd roll: ${id}`, 400);
      }
    }
  }

  async function ensureGroupIdsExist(groupIds: string[]): Promise<void> {
    if (groupIds.length === 0) return;
    const allGroups = await options.iamRepo.listRoleGroups();
    const known = new Set(allGroups.map((g) => g.id));
    for (const id of groupIds) {
      if (!known.has(id)) {
        throw new FleetIamError(`Okänd rollgrupp: ${id}`, 400);
      }
    }
  }

  async function resolveUserAuthz(user: FleetIamUserRecord): Promise<FleetEffectiveAuthz> {
    const [roles, groups] = await Promise.all([
      options.iamRepo.listRoles(),
      options.iamRepo.listRoleGroups()
    ]);
    const roleMap = new Map(roles.map((r) => [r.id, r]));
    const groupMap = new Map(groups.map((g) => [g.id, g]));

    const permSet = new Set<FleetPermission>();
    const roleLabels: string[] = [];

    for (const groupId of user.groupIds) {
      const grp = groupMap.get(groupId);
      if (!grp) continue;
      roleLabels.push(grp.name);
      for (const roleId of grp.roleIds) {
        const role = roleMap.get(roleId);
        if (!role) continue;
        for (const perm of role.permissions) {
          permSet.add(perm);
        }
      }
    }

    for (const roleId of user.directRoleIds) {
      const role = roleMap.get(roleId);
      if (!role) continue;
      if (!roleLabels.includes(role.name)) {
        roleLabels.push(role.name);
      }
      for (const perm of role.permissions) {
        permSet.add(perm);
      }
    }

    const permissions = FLEET_PERMISSIONS.filter((perm) => permSet.has(perm));
    return {
      isRoot: false,
      status: user.status,
      permissions,
      roleLabels: roleLabels.length > 0 ? roleLabels : ["Inga roller"]
    };
  }

  return {
    async resolveEffectivePermissions(email: string): Promise<FleetEffectiveAuthz | null> {
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail) return null;

      if (isRootEmail(normalizedEmail)) {
        return {
          isRoot: true,
          status: "root",
          permissions: [...FLEET_PERMISSIONS],
          roleLabels: ["Root"]
        };
      }

      const user = await options.iamRepo.getUserByEmail(normalizedEmail);
      if (!user || user.status === "disabled") {
        return null;
      }

      return resolveUserAuthz(user);
    },

    async activateAccountOnOidcLogin(input: {
      email: string;
      oidcSubject: string;
      displayName?: string | null;
    }): Promise<FleetEffectiveAuthz | null> {
      const normalizedEmail = input.email.trim().toLowerCase();
      if (isRootEmail(normalizedEmail)) {
        return {
          isRoot: true,
          status: "root",
          permissions: [...FLEET_PERMISSIONS],
          roleLabels: ["Root"]
        };
      }

      const existing = await options.iamRepo.getUserByEmail(normalizedEmail);
      if (!existing || existing.status === "disabled") {
        return null;
      }

      const nowIso = nowFn().toISOString();
      const updated = await options.iamRepo.updateUser(existing.id, {
        displayName: existing.displayName ?? (input.displayName?.trim() || null),
        status: "active",
        groupIds: existing.groupIds,
        directRoleIds: existing.directRoleIds,
        oidcSubject: input.oidcSubject,
        lastLoginAt: nowIso,
        nowIso
      });

      await recordAudit("iam.user.login", normalizedEmail, {
        userId: existing.id,
        previousStatus: existing.status,
        nextStatus: "active"
      });

      return resolveUserAuthz(updated ?? existing);
    },

    async getSummary(): Promise<FleetIamSummaryPayload> {
      const [roles, roleGroups, users] = await Promise.all([
        options.iamRepo.listRoles(),
        options.iamRepo.listRoleGroups(),
        options.iamRepo.listUsers()
      ]);
      return {
        permissions: FLEET_PERMISSION_CATALOG,
        roles,
        roleGroups,
        users
      };
    },

    async createRole(input: {
      name: unknown;
      description?: unknown;
      permissions: unknown;
      actorEmail: string;
    }): Promise<FleetIamRoleRecord> {
      const name = requireNonEmptyName(input.name, "Rollnamn");
      const description = normalizeDescription(input.description);
      const permissions = validatePermissionList(input.permissions);
      const conflict = await options.iamRepo.getRoleByName(name);
      if (conflict) {
        throw new FleetIamError(`En roll med namnet "${name}" finns redan.`, 409);
      }
      const role = await options.iamRepo.createRole({
        id: `role-${crypto.randomUUID()}`,
        name,
        description,
        permissions,
        createdBy: input.actorEmail,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.role.created", input.actorEmail, { roleId: role.id, name: role.name });
      return role;
    },

    async updateRole(
      id: string,
      input: {
        name?: unknown;
        description?: unknown;
        permissions?: unknown;
        actorEmail: string;
      }
    ): Promise<FleetIamRoleRecord> {
      const existing = await options.iamRepo.getRoleById(id);
      if (!existing) {
        throw new FleetIamError("Rollen hittades inte.", 404);
      }
      if (existing.isSystem) {
        throw new FleetIamError("Systemroller kan inte ändras. Duplicera rollen i stället.", 403);
      }
      const name = input.name !== undefined ? requireNonEmptyName(input.name, "Rollnamn") : existing.name;
      const description =
        input.description !== undefined ? normalizeDescription(input.description) : existing.description;
      const permissions =
        input.permissions !== undefined ? validatePermissionList(input.permissions) : existing.permissions;

      if (name.toLowerCase() !== existing.name.toLowerCase()) {
        const conflict = await options.iamRepo.getRoleByName(name);
        if (conflict) {
          throw new FleetIamError(`En roll med namnet "${name}" finns redan.`, 409);
        }
      }

      const updated = await options.iamRepo.updateRole(id, {
        name,
        description,
        permissions,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.role.updated", input.actorEmail, { roleId: id, name });
      return updated!;
    },

    async duplicateRole(
      sourceId: string,
      input: { name?: unknown; actorEmail: string }
    ): Promise<FleetIamRoleRecord> {
      const source = await options.iamRepo.getRoleById(sourceId);
      if (!source) {
        throw new FleetIamError("Källrollen hittades inte.", 404);
      }
      let targetName: string;
      if (typeof input.name === "string" && input.name.trim()) {
        targetName = input.name.trim();
        const conflict = await options.iamRepo.getRoleByName(targetName);
        if (conflict) {
          throw new FleetIamError(`En roll med namnet "${targetName}" finns redan.`, 409);
        }
      } else {
        targetName = `${source.name} (kopia)`;
        const conflict = await options.iamRepo.getRoleByName(targetName);
        if (conflict) {
          targetName = `${source.name} (kopia ${crypto.randomBytes(2).toString("hex")})`;
        }
      }

      const role = await options.iamRepo.createRole({
        id: `role-${crypto.randomUUID()}`,
        name: targetName,
        description: source.description,
        permissions: [...source.permissions],
        createdBy: input.actorEmail,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.role.duplicated", input.actorEmail, {
        sourceRoleId: source.id,
        roleId: role.id,
        name: role.name
      });
      return role;
    },

    async deleteRole(id: string, actorEmail: string): Promise<void> {
      const existing = await options.iamRepo.getRoleById(id);
      if (!existing) {
        throw new FleetIamError("Rollen hittades inte.", 404);
      }
      if (existing.isSystem) {
        throw new FleetIamError("Systemroller är skrivskyddade och kan inte tas bort.", 403);
      }
      const [groups, users] = await Promise.all([
        options.iamRepo.listRoleGroups(),
        options.iamRepo.listUsers()
      ]);
      if (groups.some((g) => g.roleIds.includes(id))) {
        throw new FleetIamError("Rollen används i en rollgrupp och kan inte tas bort.", 409);
      }
      if (users.some((u) => u.directRoleIds.includes(id))) {
        throw new FleetIamError("Rollen är direkt tilldelad ett brukskonto och kan inte tas bort.", 409);
      }
      await options.iamRepo.deleteRole(id);
      await recordAudit("iam.role.deleted", actorEmail, { roleId: id, name: existing.name });
    },

    async createRoleGroup(input: {
      name: unknown;
      description?: unknown;
      roleIds: unknown;
      actorEmail: string;
    }): Promise<FleetIamRoleGroupRecord> {
      const name = requireNonEmptyName(input.name, "Gruppnamn");
      const description = normalizeDescription(input.description);
      const roleIds = normalizeStringArray(input.roleIds, "roleIds");
      if (roleIds.length === 0) {
        throw new FleetIamError("Minst en roll måste ingå i rollgruppen.");
      }
      await ensureRoleIdsExist(roleIds);
      const conflict = await options.iamRepo.getRoleGroupByName(name);
      if (conflict) {
        throw new FleetIamError(`En rollgrupp med namnet "${name}" finns redan.`, 409);
      }
      const group = await options.iamRepo.createRoleGroup({
        id: `grp-${crypto.randomUUID()}`,
        name,
        description,
        roleIds,
        createdBy: input.actorEmail,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.group.created", input.actorEmail, { groupId: group.id, name: group.name });
      return group;
    },

    async updateRoleGroup(
      id: string,
      input: {
        name?: unknown;
        description?: unknown;
        roleIds?: unknown;
        actorEmail: string;
      }
    ): Promise<FleetIamRoleGroupRecord> {
      const existing = await options.iamRepo.getRoleGroupById(id);
      if (!existing) {
        throw new FleetIamError("Rollgruppen hittades inte.", 404);
      }
      if (existing.isSystem) {
        throw new FleetIamError("Systemrollgrupper kan inte ändras. Duplicera gruppen i stället.", 403);
      }
      const name = input.name !== undefined ? requireNonEmptyName(input.name, "Gruppnamn") : existing.name;
      const description =
        input.description !== undefined ? normalizeDescription(input.description) : existing.description;
      const roleIds =
        input.roleIds !== undefined ? normalizeStringArray(input.roleIds, "roleIds") : existing.roleIds;
      if (roleIds.length === 0) {
        throw new FleetIamError("Minst en roll måste ingå i rollgruppen.");
      }
      await ensureRoleIdsExist(roleIds);

      if (name.toLowerCase() !== existing.name.toLowerCase()) {
        const conflict = await options.iamRepo.getRoleGroupByName(name);
        if (conflict) {
          throw new FleetIamError(`En rollgrupp med namnet "${name}" finns redan.`, 409);
        }
      }

      const updated = await options.iamRepo.updateRoleGroup(id, {
        name,
        description,
        roleIds,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.group.updated", input.actorEmail, { groupId: id, name });
      return updated!;
    },

    async duplicateRoleGroup(
      sourceId: string,
      input: { name?: unknown; actorEmail: string }
    ): Promise<FleetIamRoleGroupRecord> {
      const source = await options.iamRepo.getRoleGroupById(sourceId);
      if (!source) {
        throw new FleetIamError("Källrollgruppen hittades inte.", 404);
      }
      let targetName: string;
      if (typeof input.name === "string" && input.name.trim()) {
        targetName = input.name.trim();
        const conflict = await options.iamRepo.getRoleGroupByName(targetName);
        if (conflict) {
          throw new FleetIamError(`En rollgrupp med namnet "${targetName}" finns redan.`, 409);
        }
      } else {
        targetName = `${source.name} (kopia)`;
        const conflict = await options.iamRepo.getRoleGroupByName(targetName);
        if (conflict) {
          targetName = `${source.name} (kopia ${crypto.randomBytes(2).toString("hex")})`;
        }
      }

      const group = await options.iamRepo.createRoleGroup({
        id: `grp-${crypto.randomUUID()}`,
        name: targetName,
        description: source.description,
        roleIds: [...source.roleIds],
        createdBy: input.actorEmail,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.group.duplicated", input.actorEmail, {
        sourceGroupId: source.id,
        groupId: group.id,
        name: group.name
      });
      return group;
    },

    async deleteRoleGroup(id: string, actorEmail: string): Promise<void> {
      const existing = await options.iamRepo.getRoleGroupById(id);
      if (!existing) {
        throw new FleetIamError("Rollgruppen hittades inte.", 404);
      }
      if (existing.isSystem) {
        throw new FleetIamError("Systemrollgrupper är skrivskyddade och kan inte tas bort.", 403);
      }
      const users = await options.iamRepo.listUsers();
      if (users.some((u) => u.groupIds.includes(id))) {
        throw new FleetIamError("Rollgruppen används av ett brukskonto och kan inte tas bort.", 409);
      }
      await options.iamRepo.deleteRoleGroup(id);
      await recordAudit("iam.group.deleted", actorEmail, { groupId: id, name: existing.name });
    },

    async inviteUser(input: {
      email: unknown;
      displayName?: unknown;
      groupIds?: unknown;
      directRoleIds?: unknown;
      actorEmail: string;
    }): Promise<FleetIamUserRecord> {
      const email = normalizeEmail(input.email);
      ensureNotRootEmail(email);

      const existing = await options.iamRepo.getUserByEmail(email);
      if (existing) {
        throw new FleetIamError(`Brukskonto för ${email} finns redan.`, 409);
      }

      const groupIds = normalizeStringArray(input.groupIds, "groupIds");
      const directRoleIds = normalizeStringArray(input.directRoleIds, "directRoleIds");
      if (groupIds.length === 0 && directRoleIds.length === 0) {
        throw new FleetIamError("Minst en rollgrupp eller direktroll måste tilldelas.");
      }
      await Promise.all([ensureGroupIdsExist(groupIds), ensureRoleIdsExist(directRoleIds)]);

      const displayName =
        typeof input.displayName === "string" && input.displayName.trim()
          ? input.displayName.trim()
          : null;

      const user = await options.iamRepo.createUser({
        id: `usr-${crypto.randomUUID()}`,
        email,
        displayName,
        status: "invited",
        groupIds,
        directRoleIds,
        invitedBy: input.actorEmail,
        nowIso: nowFn().toISOString()
      });
      await recordAudit("iam.user.invited", input.actorEmail, {
        userId: user.id,
        email: user.email,
        groupIds,
        directRoleIds
      });
      return user;
    },

    async updateUser(
      id: string,
      input: {
        displayName?: unknown;
        status?: unknown;
        groupIds?: unknown;
        directRoleIds?: unknown;
        actorEmail: string;
      }
    ): Promise<FleetIamUserRecord> {
      const existing = await options.iamRepo.getUserById(id);
      if (!existing) {
        throw new FleetIamError("Brukskontot hittades inte.", 404);
      }
      ensureNotRootEmail(existing.email);

      const groupIds =
        input.groupIds !== undefined
          ? normalizeStringArray(input.groupIds, "groupIds")
          : existing.groupIds;
      const directRoleIds =
        input.directRoleIds !== undefined
          ? normalizeStringArray(input.directRoleIds, "directRoleIds")
          : existing.directRoleIds;

      await Promise.all([ensureGroupIdsExist(groupIds), ensureRoleIdsExist(directRoleIds)]);

      let nextStatus: FleetIamUserStatus = existing.status;
      if (input.status !== undefined) {
        if (input.status !== "invited" && input.status !== "active" && input.status !== "disabled") {
          throw new FleetIamError("Ogiltig kontostatus. Måste vara invited, active eller disabled.");
        }
        if (input.status === "invited" && existing.status !== "invited") {
          throw new FleetIamError("Ett redan aktiverat eller inaktiverat konto kan inte återgå till invited.");
        }
        nextStatus = input.status;
      }

      const displayName =
        input.displayName !== undefined
          ? typeof input.displayName === "string" && input.displayName.trim()
            ? input.displayName.trim()
            : null
          : existing.displayName;

      const updated = await options.iamRepo.updateUser(id, {
        displayName,
        status: nextStatus,
        groupIds,
        directRoleIds,
        oidcSubject: existing.oidcSubject,
        lastLoginAt: existing.lastLoginAt,
        nowIso: nowFn().toISOString()
      });

      if (nextStatus === "disabled") {
        await options.fleetRepo.revokeAdminSessionsForEmail(existing.email);
      }

      await recordAudit(
        nextStatus === "disabled" && existing.status !== "disabled"
          ? "iam.user.disabled"
          : "iam.user.updated",
        input.actorEmail,
        {
          userId: id,
          email: existing.email,
          status: nextStatus,
          groupIds,
          directRoleIds
        }
      );

      return updated!;
    },

    async deleteUser(id: string, actorEmail: string): Promise<void> {
      const existing = await options.iamRepo.getUserById(id);
      if (!existing) {
        throw new FleetIamError("Brukskontot hittades inte.", 404);
      }
      ensureNotRootEmail(existing.email);
      await options.fleetRepo.revokeAdminSessionsForEmail(existing.email);
      await options.iamRepo.deleteUser(id);
      await recordAudit("iam.user.deleted", actorEmail, { userId: id, email: existing.email });
    }
  };
}

export type FleetIamEngine = ReturnType<typeof createFleetIamEngine>;
