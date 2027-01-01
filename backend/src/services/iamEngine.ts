import crypto from "crypto";
import {
  APP_PERMISSIONS,
  type AccessMode,
  type AppPermission,
  type IamAccessPolicyDto,
  type IamAdminSummaryDto,
  type IamRoleDto,
  type IamRoleGroupDto,
  type IamRoleScope,
  type IamUserDto,
  type IamUserStatus,
  SYSTEM_DEFAULT_READER_GROUP_ID,
  isAccessMode,
  isAppPermission,
  isIamRoleScope,
  isIamUserStatus,
  normalizeIamEmail
} from "../../../shared";
import { HttpDomainError, type SqlDatabase, bindTransactionAsDatabase } from "../db/database";
import { type IamRepo, type StoredIamUserRecord, createIamRepo } from "../db/repos/iamRepo";
import { createSessionRepo } from "../db/repos/sessionRepo";

export function parseRootEmailsList(raw: string | readonly string[] | undefined): string[] {
  if (!raw) return [];
  const rawItems = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
  const normalized: string[] = [];
  for (const item of rawItems) {
    const trimmed = String(item || "").trim();
    if (!trimmed) continue;
    const email = normalizeIamEmail(trimmed);
    if (!normalized.includes(email)) normalized.push(email);
  }
  return normalized;
}

export function computeEffectivePermissions(
  user: Pick<StoredIamUserRecord, "isRoot" | "status" | "groupIds" | "directRoleIds">,
  rolesById: ReadonlyMap<string, Pick<IamRoleDto, "id" | "permissions">>,
  groupsById: ReadonlyMap<string, Pick<IamRoleGroupDto, "id" | "roleIds">>
): AppPermission[] {
  if (user.status === "disabled") return [];
  if (user.isRoot) return [...APP_PERMISSIONS];

  const collected = new Set<AppPermission>();
  const addRole = (roleId: string) => {
    const role = rolesById.get(roleId);
    if (!role) return;
    for (const perm of role.permissions) {
      if (isAppPermission(perm)) collected.add(perm);
    }
  };

  for (const groupId of user.groupIds) {
    const group = groupsById.get(groupId);
    if (!group) continue;
    for (const roleId of group.roleIds) {
      addRole(roleId);
    }
  }
  for (const roleId of user.directRoleIds) {
    addRole(roleId);
  }

  return APP_PERMISSIONS.filter(p => collected.has(p));
}

function hydrateUserDto(
  user: StoredIamUserRecord,
  rolesById: ReadonlyMap<string, IamRoleDto>,
  groupsById: ReadonlyMap<string, IamRoleGroupDto>
): IamUserDto {
  return {
    ...user,
    effectivePermissions: computeEffectivePermissions(user, rolesById, groupsById)
  };
}

export async function syncSystemIamDefaultsInDb(db: SqlDatabase): Promise<void> {
  await db.withTransaction(async tx => {
    const txRepo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    await txRepo.syncSystemDefaults();
  });
}

export async function bootstrapRootEmailsInDb(
  db: SqlDatabase,
  rawEmails: string | readonly string[] | undefined
): Promise<IamUserDto[]> {
  const emails = parseRootEmailsList(rawEmails);
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    await repo.syncSystemDefaults();
    const nowIso = new Date().toISOString();
    for (const email of emails) {
      const existing = await repo.getUserByEmail(email);
      await repo.upsertUser({
        email,
        displayName: existing?.displayName ?? null,
        status: existing?.status === "active" ? "active" : "invited",
        isRoot: true,
        isEnvBootstrappedRoot: true,
        groupIds: existing?.groupIds ?? [],
        directRoleIds: existing?.directRoleIds ?? [],
        invitedBy: existing?.invitedBy ?? "env:ROOT_ADMIN_EMAILS",
        invitedAt: existing?.invitedAt ?? nowIso,
        lastLoginAt: existing?.lastLoginAt ?? null
      });
    }
    const [roles, groups, users] = await Promise.all([repo.listRoles(), repo.listRoleGroups(), repo.listUsers()]);
    const rolesById = new Map(roles.map(r => [r.id, r]));
    const groupsById = new Map(groups.map(g => [g.id, g]));
    return users
      .filter(u => emails.includes(u.email))
      .map(u => hydrateUserDto(u, rolesById, groupsById));
  });
}

export type EvaluateIamLoginResult =
  | {
      allowed: true;
      user: IamUserDto;
      permissions: AppPermission[];
      accessMode: AccessMode;
    }
  | {
      allowed: false;
      status: 403;
      reason: string;
      accessMode: AccessMode;
    };

export type SessionAuthzResult =
  | {
      allowed: true;
      permissions: AppPermission[];
      isRoot: boolean;
      accessMode: AccessMode;
    }
  | {
      allowed: false;
      status: 403;
      reason: string;
      accessMode: AccessMode;
    };

export async function resolveSessionPermissionsInDb(
  db: SqlDatabase,
  session: { email: string; authMethod?: string },
  options: { nodeEnv?: string; allowedDomains?: readonly string[] } = {}
): Promise<SessionAuthzResult> {
  const repo = createIamRepo(db);
  if (session.authMethod === "dev_password") {
    const policy = await repo.getAccessPolicy();
    if (options.nodeEnv === "production") {
      return {
        allowed: true,
        permissions: ["apm.read", "apm.write", "apm.mcp", "studio.read", "studio.write"],
        isRoot: false,
        accessMode: policy.accessMode
      };
    }
    return {
      allowed: true,
      permissions: [...APP_PERMISSIONS],
      isRoot: true,
      accessMode: policy.accessMode
    };
  }

  const normalizedEmail = normalizeIamEmail(session.email);
  const emailDomain = normalizedEmail.slice(normalizedEmail.indexOf("@") + 1);
  const allowedDomains = (options.allowedDomains ?? [])
    .map(d => String(d || "").trim().toLowerCase())
    .filter(Boolean);

  const [policy, roles, groups, existingUser] = await Promise.all([
    repo.getAccessPolicy(),
    repo.listRoles(),
    repo.listRoleGroups(),
    repo.getUserByEmail(normalizedEmail)
  ]);
  const rolesById = new Map(roles.map(r => [r.id, r]));
  const groupsById = new Map(groups.map(g => [g.id, g]));

  if (existingUser?.status === "disabled") {
    return {
      allowed: false,
      status: 403,
      reason: `Användarkontot '${normalizedEmail}' är spärrat i denna miljö.`,
      accessMode: policy.accessMode
    };
  }

  if (existingUser) {
    const unionGroupIds =
      policy.accessMode === "domain_open" &&
      allowedDomains.includes(emailDomain) &&
      !existingUser.groupIds.includes(policy.defaultGroupId)
        ? [...existingUser.groupIds, policy.defaultGroupId]
        : existingUser.groupIds;
    const permissions = computeEffectivePermissions(
      { ...existingUser, groupIds: unionGroupIds },
      rolesById,
      groupsById
    );
    if (permissions.length === 0) {
      return {
        allowed: false,
        status: 403,
        reason: `Användaren '${normalizedEmail}' saknar aktiva behörighetsroller.`,
        accessMode: policy.accessMode
      };
    }
    return {
      allowed: true,
      permissions,
      isRoot: existingUser.isRoot,
      accessMode: policy.accessMode
    };
  }

  if (policy.accessMode === "domain_open" && allowedDomains.includes(emailDomain)) {
    const virtualRecord: StoredIamUserRecord = {
      email: normalizedEmail,
      displayName: null,
      status: "active",
      isRoot: false,
      isEnvBootstrappedRoot: false,
      groupIds: [policy.defaultGroupId || SYSTEM_DEFAULT_READER_GROUP_ID],
      directRoleIds: [],
      invitedBy: null,
      invitedAt: null,
      lastLoginAt: null,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString()
    };
    const permissions = computeEffectivePermissions(virtualRecord, rolesById, groupsById);
    if (permissions.length === 0) {
      return {
        allowed: false,
        status: 403,
        reason: `Standardgruppen '${policy.defaultGroupId}' saknar giltiga behörigheter.`,
        accessMode: policy.accessMode
      };
    }
    return {
      allowed: true,
      permissions,
      isRoot: false,
      accessMode: policy.accessMode
    };
  }

  return {
    allowed: false,
    status: 403,
    reason: `Åtkomst nekad: miljön är i läge '${policy.accessMode}' och '${normalizedEmail}' saknar aktivt medlemskap.`,
    accessMode: policy.accessMode
  };
}

export async function evaluateIamLoginInDb(
  db: SqlDatabase,
  input: {
    email: string;
    displayName?: string | null;
    allowedDomains?: readonly string[];
    now?: Date;
  }
): Promise<EvaluateIamLoginResult> {
  const normalizedEmail = normalizeIamEmail(input.email);
  const emailDomain = normalizedEmail.slice(normalizedEmail.indexOf("@") + 1);
  const allowedDomains = (input.allowedDomains ?? [])
    .map(d => String(d || "").trim().toLowerCase())
    .filter(Boolean);
  const nowIso = (input.now ?? new Date()).toISOString();

  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const [policy, roles, groups, existingUser] = await Promise.all([
      repo.getAccessPolicy(),
      repo.listRoles(),
      repo.listRoleGroups(),
      repo.getUserByEmail(normalizedEmail)
    ]);
    const rolesById = new Map(roles.map(r => [r.id, r]));
    const groupsById = new Map(groups.map(g => [g.id, g]));

    if (existingUser?.status === "disabled") {
      return {
        allowed: false,
        status: 403,
        reason: `Användarkontot '${normalizedEmail}' är spärrat i denna miljö.`,
        accessMode: policy.accessMode
      };
    }

    if (existingUser) {
      const updated = await repo.upsertUser({
        ...existingUser,
        displayName: input.displayName?.trim() || existingUser.displayName,
        status: "active",
        lastLoginAt: nowIso
      });
      const unionGroupIds =
        policy.accessMode === "domain_open" &&
        allowedDomains.includes(emailDomain) &&
        !updated.groupIds.includes(policy.defaultGroupId)
          ? [...updated.groupIds, policy.defaultGroupId]
          : updated.groupIds;
      const permissions = computeEffectivePermissions(
        { ...updated, groupIds: unionGroupIds },
        rolesById,
        groupsById
      );
      if (permissions.length === 0) {
        return {
          allowed: false,
          status: 403,
          reason: `Användaren '${normalizedEmail}' saknar aktiva behörighetsroller.`,
          accessMode: policy.accessMode
        };
      }
      return {
        allowed: true,
        user: { ...updated, effectivePermissions: permissions },
        permissions,
        accessMode: policy.accessMode
      };
    }

    if (policy.accessMode === "domain_open" && allowedDomains.includes(emailDomain)) {
      const virtualRecord: StoredIamUserRecord = {
        email: normalizedEmail,
        displayName: input.displayName?.trim() || null,
        status: "active",
        isRoot: false,
        isEnvBootstrappedRoot: false,
        groupIds: [policy.defaultGroupId || SYSTEM_DEFAULT_READER_GROUP_ID],
        directRoleIds: [],
        invitedBy: null,
        invitedAt: null,
        lastLoginAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      const permissions = computeEffectivePermissions(virtualRecord, rolesById, groupsById);
      if (permissions.length === 0) {
        return {
          allowed: false,
          status: 403,
          reason: `Standardgruppen '${policy.defaultGroupId}' saknar giltiga behörigheter.`,
          accessMode: policy.accessMode
        };
      }
      return {
        allowed: true,
        user: { ...virtualRecord, effectivePermissions: permissions },
        permissions,
        accessMode: policy.accessMode
      };
    }

    return {
      allowed: false,
      status: 403,
      reason: `Åtkomst nekad: miljön är i läge '${policy.accessMode}' och '${normalizedEmail}' är inte inbjuden.`,
      accessMode: policy.accessMode
    };
  });
}

export async function getIamAdminSummaryInDb(db: SqlDatabase): Promise<IamAdminSummaryDto> {
  const repo = createIamRepo(db);
  const [policy, roles, groups, users] = await Promise.all([
    repo.getAccessPolicy(),
    repo.listRoles(),
    repo.listRoleGroups(),
    repo.listUsers()
  ]);
  const rolesById = new Map(roles.map(r => [r.id, r]));
  const groupsById = new Map(groups.map(g => [g.id, g]));
  return {
    policy,
    roles,
    groups,
    users: users.map(u => hydrateUserDto(u, rolesById, groupsById))
  };
}

export async function updateIamAccessPolicyInDb(
  db: SqlDatabase,
  input: { accessMode: AccessMode; defaultGroupId: string; actorEmail: string }
): Promise<IamAccessPolicyDto> {
  if (!isAccessMode(input.accessMode)) {
    throw new HttpDomainError(400, `Ogiltigt accessMode: '${input.accessMode}'.`);
  }
  const actorEmail = normalizeIamEmail(input.actorEmail);
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const targetGroup = await repo.getRoleGroupById(input.defaultGroupId);
    if (!targetGroup) {
      throw new HttpDomainError(400, `Standard-rollgruppen '${input.defaultGroupId}' finns inte.`);
    }
    return repo.updateAccessPolicy({
      accessMode: input.accessMode,
      defaultGroupId: input.defaultGroupId,
      updatedBy: actorEmail
    });
  });
}

async function assertReferencesExist(
  repo: IamRepo,
  groupIds: readonly string[],
  directRoleIds: readonly string[]
): Promise<{ groupIds: string[]; directRoleIds: string[] }> {
  const [roles, groups] = await Promise.all([repo.listRoles(), repo.listRoleGroups()]);
  const roleSet = new Set(roles.map(r => r.id));
  const groupSet = new Set(groups.map(g => g.id));
  const cleanGroups = Array.from(new Set(groupIds.map(g => String(g).trim()).filter(Boolean)));
  const cleanRoles = Array.from(new Set(directRoleIds.map(r => String(r).trim()).filter(Boolean)));
  for (const gid of cleanGroups) {
    if (!groupSet.has(gid)) {
      throw new HttpDomainError(400, `Okänd rollgrupp '${gid}'.`);
    }
  }
  for (const rid of cleanRoles) {
    if (!roleSet.has(rid)) {
      throw new HttpDomainError(400, `Okänd roll '${rid}'.`);
    }
  }
  return { groupIds: cleanGroups, directRoleIds: cleanRoles };
}

export async function upsertIamUserInDb(
  db: SqlDatabase,
  input: {
    email: string;
    displayName?: string | null;
    status?: IamUserStatus;
    isRoot?: boolean;
    groupIds?: readonly string[];
    directRoleIds?: readonly string[];
    invitedBy?: string | null;
  }
): Promise<IamUserDto> {
  const email = normalizeIamEmail(input.email);
  if (input.status && !isIamUserStatus(input.status)) {
    throw new HttpDomainError(400, `Ogiltig användarstatus '${input.status}'.`);
  }

  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getUserByEmail(email);
    const refs = await assertReferencesExist(
      repo,
      input.groupIds ?? existing?.groupIds ?? [],
      input.directRoleIds ?? existing?.directRoleIds ?? []
    );

    const nextIsRoot = input.isRoot !== undefined ? Boolean(input.isRoot) : existing?.isRoot ?? false;
    const nextStatus: IamUserStatus = input.status ?? existing?.status ?? "invited";

    if (existing?.isEnvBootstrappedRoot && (!nextIsRoot || nextStatus === "disabled")) {
      throw new HttpDomainError(
        409,
        `Root-kontot '${email}' är låst via miljövariabeln ROOT_ADMIN_EMAILS och kan inte nedgraderas eller spärras.`
      );
    }

    const losingRootPower = existing?.isRoot && (!nextIsRoot || nextStatus === "disabled");
    if (losingRootPower) {
      const activeRoots = await repo.listActiveRootEmailsForUpdate();
      if (activeRoots.length <= 1 && activeRoots.some(r => r.email === email)) {
        throw new HttpDomainError(
          409,
          `Det sista aktiva Root-kontot ('${email}') kan inte spärras eller förlora sin Root-behörighet.`
        );
      }
    }

    const nowIso = new Date().toISOString();
    const saved = await repo.upsertUser({
      email,
      displayName: input.displayName !== undefined ? input.displayName : existing?.displayName ?? null,
      status: nextStatus,
      isRoot: nextIsRoot,
      isEnvBootstrappedRoot: existing?.isEnvBootstrappedRoot ?? false,
      groupIds: refs.groupIds,
      directRoleIds: refs.directRoleIds,
      invitedBy: input.invitedBy ?? existing?.invitedBy ?? null,
      invitedAt: existing?.invitedAt ?? nowIso,
      lastLoginAt: existing?.lastLoginAt ?? null
    });

    const [roles, groups] = await Promise.all([repo.listRoles(), repo.listRoleGroups()]);
    return hydrateUserDto(saved, new Map(roles.map(r => [r.id, r])), new Map(groups.map(g => [g.id, g])));
  });
}

export async function updateIamUserInDb(
  db: SqlDatabase,
  email: string,
  patch: {
    displayName?: string | null;
    status?: IamUserStatus;
    isRoot?: boolean;
    groupIds?: readonly string[];
    directRoleIds?: readonly string[];
  }
): Promise<IamUserDto> {
  const normalized = normalizeIamEmail(email);
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getUserByEmail(normalized);
    if (!existing) {
      throw new HttpDomainError(404, `Användaren '${normalized}' hittades inte.`);
    }
    return upsertIamUserInDb(bindTransactionAsDatabase(tx, db.dialect), {
      email: normalized,
      displayName: patch.displayName !== undefined ? patch.displayName : existing.displayName,
      status: patch.status !== undefined ? patch.status : existing.status,
      isRoot: patch.isRoot !== undefined ? patch.isRoot : existing.isRoot,
      groupIds: patch.groupIds !== undefined ? patch.groupIds : existing.groupIds,
      directRoleIds: patch.directRoleIds !== undefined ? patch.directRoleIds : existing.directRoleIds,
      invitedBy: existing.invitedBy
    });
  });
}

export async function deleteIamUserInDb(db: SqlDatabase, email: string): Promise<boolean> {
  const normalized = normalizeIamEmail(email);
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getUserByEmail(normalized);
    if (!existing) return false;
    if (existing.isEnvBootstrappedRoot) {
      throw new HttpDomainError(
        409,
        `Root-kontot '${normalized}' är låst via ROOT_ADMIN_EMAILS och kan inte tas bort.`
      );
    }
    if (existing.isRoot && existing.status !== "disabled") {
      const activeRoots = await repo.listActiveRootEmailsForUpdate();
      if (activeRoots.length <= 1 && activeRoots.some(r => r.email === normalized)) {
        throw new HttpDomainError(
          409,
          `Det sista aktiva Root-kontot ('${normalized}') kan inte tas bort.`
        );
      }
    }
    return repo.deleteUser(normalized);
  });
}

function normalizePermissionsInput(permissions: readonly string[]): AppPermission[] {
  const out: AppPermission[] = [];
  for (const p of permissions) {
    if (!isAppPermission(p)) {
      throw new HttpDomainError(400, `Ogiltig kärnbehörighet '${p}'.`);
    }
    if (!out.includes(p)) out.push(p);
  }
  if (out.length === 0) {
    throw new HttpDomainError(400, "En roll måste innehålla minst en giltig behörighet.");
  }
  return out;
}

export async function createCustomIamRoleInDb(
  db: SqlDatabase,
  input: {
    id?: string;
    name: string;
    description?: string;
    appScope: IamRoleScope;
    permissions: readonly string[];
  }
): Promise<IamRoleDto> {
  const name = String(input.name || "").trim();
  if (!name) throw new HttpDomainError(400, "Rollnamn krävs.");
  if (!isIamRoleScope(input.appScope)) throw new HttpDomainError(400, `Ogiltigt appScope '${input.appScope}'.`);
  const permissions = normalizePermissionsInput(input.permissions);
  const id = input.id?.trim() || `role-${crypto.randomUUID().split("-")[0]}`;
  if (id.startsWith("sys-")) {
    throw new HttpDomainError(400, "Egna roller får inte använda prefixet 'sys-'.");
  }
  return createIamRepo(db).upsertCustomRole({
    id,
    name,
    description: String(input.description ?? "").trim(),
    appScope: input.appScope,
    permissions
  });
}

export async function updateCustomIamRoleInDb(
  db: SqlDatabase,
  id: string,
  patch: {
    name?: string;
    description?: string;
    appScope?: IamRoleScope;
    permissions?: readonly string[];
  }
): Promise<IamRoleDto> {
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getRoleById(id);
    if (!existing) throw new HttpDomainError(404, `Rollen '${id}' hittades inte.`);
    if (existing.isSystem) {
      throw new HttpDomainError(403, `Systemrollen '${existing.name}' är skrivskyddad. Duplicera den för att skapa en egen.`);
    }
    const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!name) throw new HttpDomainError(400, "Rollnamn får inte vara tomt.");
    const appScope = patch.appScope ?? existing.appScope;
    if (!isIamRoleScope(appScope)) throw new HttpDomainError(400, `Ogiltigt appScope '${appScope}'.`);
    const permissions = patch.permissions ? normalizePermissionsInput(patch.permissions) : existing.permissions;
    return repo.upsertCustomRole({
      id: existing.id,
      name,
      description: patch.description !== undefined ? String(patch.description).trim() : existing.description,
      appScope,
      permissions
    });
  });
}

export async function deleteCustomIamRoleInDb(db: SqlDatabase, id: string): Promise<boolean> {
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getRoleById(id);
    if (!existing) throw new HttpDomainError(404, `Rollen '${id}' hittades inte.`);
    if (existing.isSystem) {
      throw new HttpDomainError(403, `Systemrollen '${existing.name}' kan inte raderas.`);
    }
    const [groups, users] = await Promise.all([repo.listRoleGroups(), repo.listUsers()]);
    for (const grp of groups) {
      if (!grp.isSystem && grp.roleIds.includes(id)) {
        await repo.upsertCustomRoleGroup({
          id: grp.id,
          name: grp.name,
          description: grp.description,
          roleIds: grp.roleIds.filter(r => r !== id)
        });
      }
    }
    for (const user of users) {
      if (user.directRoleIds.includes(id)) {
        await repo.upsertUser({
          ...user,
          directRoleIds: user.directRoleIds.filter(r => r !== id)
        });
      }
    }
    return repo.deleteCustomRole(id);
  });
}

export async function duplicateIamRoleInDb(
  db: SqlDatabase,
  sourceId: string,
  newName?: string
): Promise<IamRoleDto> {
  const repo = createIamRepo(db);
  const source = await repo.getRoleById(sourceId);
  if (!source) throw new HttpDomainError(404, `Källrollen '${sourceId}' hittades inte.`);
  return createCustomIamRoleInDb(db, {
    name: newName?.trim() || `${source.name} (Kopia)`,
    description: source.description,
    appScope: source.appScope,
    permissions: source.permissions
  });
}

export async function createCustomIamRoleGroupInDb(
  db: SqlDatabase,
  input: { id?: string; name: string; description?: string; roleIds: readonly string[] }
): Promise<IamRoleGroupDto> {
  const name = String(input.name || "").trim();
  if (!name) throw new HttpDomainError(400, "Rollgruppens namn krävs.");
  const id = input.id?.trim() || `grp-${crypto.randomUUID().split("-")[0]}`;
  if (id.startsWith("sys-")) {
    throw new HttpDomainError(400, "Egna rollgrupper får inte använda prefixet 'sys-'.");
  }
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const refs = await assertReferencesExist(repo, [], input.roleIds);
    return repo.upsertCustomRoleGroup({
      id,
      name,
      description: String(input.description ?? "").trim(),
      roleIds: refs.directRoleIds
    });
  });
}

export async function updateCustomIamRoleGroupInDb(
  db: SqlDatabase,
  id: string,
  patch: { name?: string; description?: string; roleIds?: readonly string[] }
): Promise<IamRoleGroupDto> {
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getRoleGroupById(id);
    if (!existing) throw new HttpDomainError(404, `Rollgruppen '${id}' hittades inte.`);
    if (existing.isSystem) {
      throw new HttpDomainError(403, `Systemgruppen '${existing.name}' är skrivskyddad. Duplicera den för att skapa en egen.`);
    }
    const name = patch.name !== undefined ? String(patch.name).trim() : existing.name;
    if (!name) throw new HttpDomainError(400, "Rollgruppens namn får inte vara tomt.");
    const roleIds = patch.roleIds
      ? (await assertReferencesExist(repo, [], patch.roleIds)).directRoleIds
      : existing.roleIds;
    return repo.upsertCustomRoleGroup({
      id: existing.id,
      name,
      description: patch.description !== undefined ? String(patch.description).trim() : existing.description,
      roleIds
    });
  });
}

export async function deleteCustomIamRoleGroupInDb(db: SqlDatabase, id: string): Promise<boolean> {
  return db.withTransaction(async tx => {
    const repo = createIamRepo(bindTransactionAsDatabase(tx, db.dialect));
    const existing = await repo.getRoleGroupById(id);
    if (!existing) throw new HttpDomainError(404, `Rollgruppen '${id}' hittades inte.`);
    if (existing.isSystem) {
      throw new HttpDomainError(403, `Systemgruppen '${existing.name}' kan inte raderas.`);
    }
    const policy = await repo.getAccessPolicy();
    if (policy.defaultGroupId === id) {
      throw new HttpDomainError(
        409,
        `Rollgruppen '${existing.name}' används som basgrupp i åtkomstpolicyn och kan inte raderas.`
      );
    }
    const users = await repo.listUsers();
    for (const user of users) {
      if (user.groupIds.includes(id)) {
        await repo.upsertUser({
          ...user,
          groupIds: user.groupIds.filter(g => g !== id)
        });
      }
    }
    return repo.deleteCustomRoleGroup(id);
  });
}

export async function duplicateIamRoleGroupInDb(
  db: SqlDatabase,
  sourceId: string,
  newName?: string
): Promise<IamRoleGroupDto> {
  const repo = createIamRepo(db);
  const source = await repo.getRoleGroupById(sourceId);
  if (!source) throw new HttpDomainError(404, `Källgruppen '${sourceId}' hittades inte.`);
  return createCustomIamRoleGroupInDb(db, {
    name: newName?.trim() || `${source.name} (Kopia)`,
    description: source.description,
    roleIds: source.roleIds
  });
}

export type BulkIamRolePatchMode = "add" | "remove" | "replace";

export type BulkIamUsersInput = {
  emails: readonly string[];
  callerIsRoot: boolean;
} & (
  | { action: "update_roles"; rolePatchMode: BulkIamRolePatchMode; groupIds?: readonly string[]; directRoleIds?: readonly string[] }
  | { action: "set_status"; status: "disabled" | "active" }
  | { action: "delete" }
);

export interface BulkIamUsersResult {
  action: BulkIamUsersInput["action"];
  affectedCount: number;
  users: IamUserDto[];
  deletedEmails: string[];
  revokedSessions: number;
}

export async function bulkMutateIamUsersInDb(db: SqlDatabase, input: BulkIamUsersInput): Promise<BulkIamUsersResult> {
  if (!Array.isArray(input.emails)) throw new HttpDomainError(400, "emails måste vara en lista.");
  const emails: string[] = [];
  for (const raw of input.emails) {
    const clean = normalizeIamEmail(String(raw ?? ""));
    if (!emails.includes(clean)) emails.push(clean);
  }
  if (emails.length === 0) throw new HttpDomainError(400, "Minst en e-postadress krävs för massåtgärd.");
  if (emails.length > 500) throw new HttpDomainError(400, "Max 500 konton kan hanteras per massåtgärd.");
  if (input.action === "update_roles" && !["add", "remove", "replace"].includes(input.rolePatchMode)) {
    throw new HttpDomainError(400, "Ogiltigt rolePatchMode (kräver add, remove eller replace).");
  }
  if (input.action === "set_status" && input.status !== "disabled" && input.status !== "active") {
    throw new HttpDomainError(400, "Ogiltig bulk-status (kräver disabled eller active).");
  }

  return db.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, db.dialect);
    const repo = createIamRepo(txDb);
    const sessions = createSessionRepo(txDb);
    const activeRoots = await repo.listActiveRootEmailsForUpdate();
    const refs =
      input.action === "update_roles"
        ? await assertReferencesExist(repo, input.groupIds ?? [], input.directRoleIds ?? [])
        : null;

    const targets: StoredIamUserRecord[] = [];
    for (const email of emails) {
      const existing = await repo.getUserByEmail(email);
      if (!existing) throw new HttpDomainError(404, `Användaren '${email}' hittades inte.`);
      if (!input.callerIsRoot && existing.isRoot) {
        throw new HttpDomainError(403, "Endast ett Root-konto kan hantera Root-konton.");
      }
      if (existing.isEnvBootstrappedRoot) {
        throw new HttpDomainError(409, `Root-kontot '${email}' är låst via ROOT_ADMIN_EMAILS och kan inte ändras via massåtgärd.`);
      }
      targets.push(existing);
    }

    const removesRootAccess = input.action === "delete" || (input.action === "set_status" && input.status === "disabled");
    if (removesRootAccess && targets.some(t => t.isRoot && t.status !== "disabled")) {
      const targetSet = new Set(emails);
      if (activeRoots.filter(r => !targetSet.has(r.email)).length === 0) {
        throw new HttpDomainError(409, "Det sista aktiva Root-kontot i miljön kan inte spärras eller tas bort.");
      }
    }

    const [roles, groups] = await Promise.all([repo.listRoles(), repo.listRoleGroups()]);
    const rolesById = new Map(roles.map(r => [r.id, r]));
    const groupsById = new Map(groups.map(g => [g.id, g]));
    const updatedUsers: IamUserDto[] = [];
    const deletedEmails: string[] = [];
    let revokedSessions = 0;

    for (const existing of targets) {
      if (input.action === "delete") {
        await repo.deleteUser(existing.email);
        deletedEmails.push(existing.email);
        revokedSessions += await sessions.revokeSessionsForEmail(existing.email);
        continue;
      }

      let nextGroupIds = existing.groupIds;
      let nextDirectRoleIds = existing.directRoleIds;
      let nextStatus = existing.status;

      if (input.action === "update_roles" && refs) {
        if (input.rolePatchMode === "add") {
          nextGroupIds = Array.from(new Set([...existing.groupIds, ...refs.groupIds]));
          nextDirectRoleIds = Array.from(new Set([...existing.directRoleIds, ...refs.directRoleIds]));
        } else if (input.rolePatchMode === "remove") {
          const dropGroups = new Set(refs.groupIds);
          const dropRoles = new Set(refs.directRoleIds);
          nextGroupIds = existing.groupIds.filter(id => !dropGroups.has(id));
          nextDirectRoleIds = existing.directRoleIds.filter(id => !dropRoles.has(id));
        } else {
          nextGroupIds = refs.groupIds;
          nextDirectRoleIds = refs.directRoleIds;
        }
      } else if (input.action === "set_status") {
        nextStatus = input.status === "disabled" ? "disabled" : existing.lastLoginAt ? "active" : "invited";
      }

      const saved = await repo.upsertUser({
        ...existing,
        status: nextStatus,
        groupIds: nextGroupIds,
        directRoleIds: nextDirectRoleIds
      });
      if (nextStatus === "disabled") {
        revokedSessions += await sessions.revokeSessionsForEmail(saved.email);
      }
      updatedUsers.push(hydrateUserDto(saved, rolesById, groupsById));
    }

    return { action: input.action, affectedCount: emails.length, users: updatedUsers, deletedEmails, revokedSessions };
  });
}
