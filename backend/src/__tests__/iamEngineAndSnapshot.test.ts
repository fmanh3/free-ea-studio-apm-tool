import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  ACCESS_MODES,
  APP_PERMISSIONS,
  FLEET_PERMISSIONS,
  IAM_ROLE_SCOPES,
  IAM_USER_STATUSES,
  METAMODEL_VERSION,
  SYSTEM_DEFAULT_READER_GROUP_ID,
  SYSTEM_IAM_ROLES,
  SYSTEM_IAM_ROLE_GROUPS,
  isAppPermission,
  isFleetPermission,
  normalizeIamEmail
} from "../../../shared";
import {
  HttpDomainError,
  IAM_SNAPSHOT_TABLES,
  SNAPSHOT_EXCLUDED_TABLES,
  SNAPSHOT_SESSION_EXCLUDED_TABLES,
  SnapshotIntegrityError,
  checkDatabaseReadiness,
  createPgliteDatabase,
  createRepositories,
  encodeSnapshotGzip,
  exportPortableSnapshot,
  restorePortableSnapshot,
  runPendingMigrations,
  seedDatabase,
  seedInitialTargetRootInDb
} from "../db";
import {
  bootstrapRootEmailsInDb,
  computeEffectivePermissions,
  createCustomIamRoleGroupInDb,
  createCustomIamRoleInDb,
  deleteCustomIamRoleGroupInDb,
  deleteCustomIamRoleInDb,
  deleteIamUserInDb,
  duplicateIamRoleGroupInDb,
  duplicateIamRoleInDb,
  evaluateIamLoginInDb,
  getIamAdminSummaryInDb,
  syncSystemIamDefaultsInDb,
  updateCustomIamRoleGroupInDb,
  updateCustomIamRoleInDb,
  updateIamAccessPolicyInDb,
  updateIamUserInDb,
  upsertIamUserInDb
} from "../services/iamEngine";

test("closed IAM permission constants and 0011_iam_rbac migration preserve METAMODEL_VERSION = 4 (#306)", async () => {
  assert.deepEqual(APP_PERMISSIONS, [
    "apm.read",
    "apm.write",
    "apm.govern",
    "apm.mcp",
    "studio.read",
    "studio.write",
    "instance.admin"
  ]);
  assert.deepEqual(FLEET_PERMISSIONS, [
    "fleet.read",
    "fleet.ephemeral.manage",
    "fleet.customer.manage",
    "fleet.rollout.execute",
    "fleet.iam.admin"
  ]);
  assert.deepEqual(ACCESS_MODES, ["invite_only", "domain_open"]);
  assert.deepEqual(IAM_USER_STATUSES, ["invited", "active", "disabled"]);
  assert.deepEqual(IAM_ROLE_SCOPES, ["apm", "studio", "shared"]);
  assert.equal(SYSTEM_DEFAULT_READER_GROUP_ID, "sys-grp-readers");
  assert.equal(SYSTEM_IAM_ROLES.length, 6);
  assert.equal(SYSTEM_IAM_ROLE_GROUPS.length, 4);

  assert.equal(isAppPermission("apm.govern"), true);
  assert.equal(isAppPermission("fleet.read"), false);
  assert.equal(isFleetPermission("fleet.ephemeral.manage"), true);
  assert.equal(isFleetPermission("apm.read"), false);
  assert.equal(normalizeIamEmail("  Lead.Architect@Example.ORG "), "lead.architect@example.org");
  assert.throws(() => normalizeIamEmail("invalid-email"));

  const db = createPgliteDatabase(new PGlite());
  try {
    await runPendingMigrations(db);
    const readiness = await checkDatabaseReadiness(db);
    assert.equal(readiness.ready, true);
    assert.equal(readiness.metamodelVersion, METAMODEL_VERSION);
    assert.equal(readiness.metamodelVersion, 4);

    const repos = createRepositories(db);
    const policy = await repos.iam.getAccessPolicy();
    assert.equal(policy.accessMode, "invite_only");
    assert.equal(policy.defaultGroupId, "sys-grp-readers");
  } finally {
    await db.close();
  }
});

test("idempotent system IAM sync, custom duplication, and system protection in iamEngine (#306)", async () => {
  const db = createPgliteDatabase(new PGlite());
  try {
    await runPendingMigrations(db);
    await syncSystemIamDefaultsInDb(db);

    const customRole = await createCustomIamRoleInDb(db, {
      name: "Kataloggranskare (Egen)",
      description: "Läs + granskning utan MCP",
      appScope: "apm",
      permissions: ["apm.read", "apm.govern"]
    });
    assert.equal(customRole.isSystem, false);

    const customGroup = await createCustomIamRoleGroupInDb(db, {
      name: "Kvalitetsgrupp",
      description: "Egen rollgrupp",
      roleIds: [customRole.id, "sys-role-studio-reader"]
    });
    assert.equal(customGroup.isSystem, false);

    await bootstrapRootEmailsInDb(db, ["root@example.org"]);
    await updateIamAccessPolicyInDb(db, {
      accessMode: "domain_open",
      defaultGroupId: SYSTEM_DEFAULT_READER_GROUP_ID,
      actorEmail: "root@example.org"
    });

    // Re-running system sync must preserve custom roles/groups and space access_policy
    await syncSystemIamDefaultsInDb(db);
    const summary = await getIamAdminSummaryInDb(db);
    assert.equal(summary.roles.filter(r => r.isSystem).length, 6);
    assert.equal(summary.groups.filter(g => g.isSystem).length, 4);
    assert.equal(summary.roles.some(r => r.id === customRole.id && r.name === "Kataloggranskare (Egen)"), true);
    assert.equal(summary.groups.some(g => g.id === customGroup.id), true);
    assert.equal(summary.policy.accessMode, "domain_open");

    // System roles/groups cannot be edited or deleted
    await assert.rejects(
      () => updateCustomIamRoleInDb(db, "sys-role-apm-reader", { name: "Manipulerad" }),
      (err: unknown) => err instanceof HttpDomainError && err.statusCode === 403
    );
    await assert.rejects(
      () => deleteCustomIamRoleInDb(db, "sys-role-apm-reader"),
      (err: unknown) => err instanceof HttpDomainError && err.statusCode === 403
    );
    await assert.rejects(
      () => updateCustomIamRoleGroupInDb(db, "sys-grp-readers", { name: "Manipulerad" }),
      (err: unknown) => err instanceof HttpDomainError && err.statusCode === 403
    );
    await assert.rejects(
      () => deleteCustomIamRoleGroupInDb(db, "sys-grp-readers"),
      (err: unknown) => err instanceof HttpDomainError && err.statusCode === 403
    );

    // Duplicating a system role/group yields an editable isSystem=false clone
    const dupRole = await duplicateIamRoleInDb(db, "sys-role-apm-architect", "APM Skribent (Klon)");
    assert.equal(dupRole.isSystem, false);
    assert.deepEqual(dupRole.permissions, ["apm.read", "apm.write", "apm.mcp"]);

    const dupGroup = await duplicateIamRoleGroupInDb(db, "sys-grp-architects", "Arkitektteam (Klon)");
    assert.equal(dupGroup.isSystem, false);
    await updateCustomIamRoleGroupInDb(db, dupGroup.id, { roleIds: [dupRole.id] });
    await deleteCustomIamRoleGroupInDb(db, dupGroup.id);
    await deleteCustomIamRoleInDb(db, dupRole.id);
  } finally {
    await db.close();
  }
});

test("evaluates groupIds union directRoleIds logins (invite_only vs domain_open) and blocks last Root removal with 409 (#306)", async () => {
  const db = createPgliteDatabase(new PGlite());
  try {
    await runPendingMigrations(db);
    await syncSystemIamDefaultsInDb(db);
    await bootstrapRootEmailsInDb(db, "env-root@example.org");

    // 1. Invite external consultant outside ALLOWED_DOMAINS with groupIds + directRoleIds union
    const invited = await upsertIamUserInDb(db, {
      email: "Consultant@Partner.Example.org",
      displayName: "Exten Konsult",
      groupIds: [SYSTEM_DEFAULT_READER_GROUP_ID],
      directRoleIds: ["sys-role-studio-modeler"],
      invitedBy: "env-root@example.org"
    });
    assert.equal(invited.email, "consultant@partner.example.org");
    assert.equal(invited.status, "invited");
    assert.deepEqual(invited.effectivePermissions.sort(), ["apm.read", "studio.read", "studio.write"].sort());

    const repos = createRepositories(db);
    const allRoles = await repos.iam.listRoles();
    const allGroups = await repos.iam.listRoleGroups();
    const unionCheck = computeEffectivePermissions(
      invited,
      new Map(allRoles.map(r => [r.id, r])),
      new Map(allGroups.map(g => [g.id, g]))
    );
    assert.deepEqual(unionCheck.sort(), ["apm.read", "studio.read", "studio.write"].sort());

    // invite_only: uninvited colleague@example.org is denied (403)
    const deniedUninvited = await evaluateIamLoginInDb(db, {
      email: "colleague@example.org",
      allowedDomains: ["example.org"]
    });
    assert.equal(deniedUninvited.allowed, false);
    if (!deniedUninvited.allowed) assert.equal(deniedUninvited.status, 403);

    // invite_only: invited external consultant succeeds and moves invited -> active
    const okExternal = await evaluateIamLoginInDb(db, {
      email: "consultant@partner.example.org",
      displayName: "Extern Konsult UPPD",
      allowedDomains: ["example.org"]
    });
    assert.equal(okExternal.allowed, true);
    if (okExternal.allowed) {
      assert.equal(okExternal.user.status, "active");
      assert.ok(okExternal.user.lastLoginAt);
      assert.deepEqual(okExternal.permissions.sort(), ["apm.read", "studio.read", "studio.write"].sort());
    }

    // Root always gets all 7 permissions
    const okRoot = await evaluateIamLoginInDb(db, {
      email: "env-root@example.org",
      allowedDomains: ["example.org"]
    });
    assert.equal(okRoot.allowed, true);
    if (okRoot.allowed) {
      assert.deepEqual([...okRoot.permissions].sort(), [...APP_PERMISSIONS].sort());
    }

    // domain_open: uninvited colleague@example.org gets defaultReaderGroup, disabled user stays blocked
    await updateIamAccessPolicyInDb(db, {
      accessMode: "domain_open",
      defaultGroupId: SYSTEM_DEFAULT_READER_GROUP_ID,
      actorEmail: "env-root@example.org"
    });
    const okDomainOpen = await evaluateIamLoginInDb(db, {
      email: "colleague@example.org",
      allowedDomains: ["example.org"]
    });
    assert.equal(okDomainOpen.allowed, true);
    if (okDomainOpen.allowed) {
      assert.deepEqual(okDomainOpen.permissions.sort(), ["apm.read", "studio.read"].sort());
    }

    await upsertIamUserInDb(db, {
      email: "blocked@example.org",
      status: "disabled",
      groupIds: [SYSTEM_DEFAULT_READER_GROUP_ID]
    });
    const deniedDisabled = await evaluateIamLoginInDb(db, {
      email: "blocked@example.org",
      allowedDomains: ["example.org"]
    });
    assert.equal(deniedDisabled.allowed, false);

    // Env-bootstrapped Root cannot be deleted/disabled/demoted (409)
    await assert.rejects(
      () => deleteIamUserInDb(db, "env-root@example.org"),
      (err: unknown) => err instanceof HttpDomainError && err.statusCode === 409
    );

    // Anti-lockout on DB-seeded non-env Root (last active Root cannot be deleted, disabled or stripped of isRoot)
    const dbOnlyRootDb = createPgliteDatabase(new PGlite());
    try {
      await runPendingMigrations(dbOnlyRootDb);
      await seedInitialTargetRootInDb(dbOnlyRootDb, "db-root@partner.example.org");

      await assert.rejects(
        () => deleteIamUserInDb(dbOnlyRootDb, "db-root@partner.example.org"),
        (err: unknown) => err instanceof HttpDomainError && err.statusCode === 409
      );
      await assert.rejects(
        () => updateIamUserInDb(dbOnlyRootDb, "db-root@partner.example.org", { status: "disabled" }),
        (err: unknown) => err instanceof HttpDomainError && err.statusCode === 409
      );
      await assert.rejects(
        () => updateIamUserInDb(dbOnlyRootDb, "db-root@partner.example.org", { isRoot: false }),
        (err: unknown) => err instanceof HttpDomainError && err.statusCode === 409
      );

      // Adding a second active Root allows demoting the first non-env Root
      await upsertIamUserInDb(dbOnlyRootDb, {
        email: "second-root@partner.example.org",
        isRoot: true,
        status: "active"
      });
      const demoted = await updateIamUserInDb(dbOnlyRootDb, "db-root@partner.example.org", {
        isRoot: false,
        groupIds: [SYSTEM_DEFAULT_READER_GROUP_ID]
      });
      assert.equal(demoted.isRoot, false);
    } finally {
      await dbOnlyRootDb.close();
    }
  } finally {
    await db.close();
  }
});

test("portableSnapshot excludes IAM tables during dev->prod promotion by default, and round-trips IAM cleanly with opt-in archive flags (#306)", async () => {
  for (const t of [...SNAPSHOT_SESSION_EXCLUDED_TABLES, ...IAM_SNAPSHOT_TABLES]) {
    assert.equal(SNAPSHOT_EXCLUDED_TABLES.includes(t), true);
  }

  const devDb = createPgliteDatabase(new PGlite());
  const prodDb = createPgliteDatabase(new PGlite());
  const rehydratedDb = createPgliteDatabase(new PGlite());

  try {
    await runPendingMigrations(devDb);
    await seedDatabase(devDb);
    await syncSystemIamDefaultsInDb(devDb);
    await upsertIamUserInDb(devDb, {
      email: "dev-tester@example.org",
      status: "active",
      isRoot: true
    });

    await runPendingMigrations(prodDb);
    await seedDatabase(prodDb);
    await syncSystemIamDefaultsInDb(prodDb);
    await upsertIamUserInDb(prodDb, {
      email: "prod-owner@customer.example.org",
      status: "active",
      isRoot: true
    });
    const prodCustomRole = await createCustomIamRoleInDb(prodDb, {
      name: "Prod Compliance Role",
      appScope: "apm",
      permissions: ["apm.read", "apm.govern"]
    });
    await updateIamAccessPolicyInDb(prodDb, {
      accessMode: "domain_open",
      defaultGroupId: SYSTEM_DEFAULT_READER_GROUP_ID,
      actorEmail: "prod-owner@customer.example.org"
    });

    // 1. Default export/restore (dev -> prod): must EXCLUDE iam_* and preserve prodDb's IAM intact
    const devSnapshot = await exportPortableSnapshot(devDb, { sourceInstanceId: "dev" });
    for (const iamTable of IAM_SNAPSHOT_TABLES) {
      assert.equal(Object.hasOwn(devSnapshot.tables, iamTable), false);
    }

    await restorePortableSnapshot(prodDb, encodeSnapshotGzip(devSnapshot), {
      mode: "replace",
      appEnv: "production",
      confirmProductionReplace: true
    });

    const prodSummaryAfter = await getIamAdminSummaryInDb(prodDb);
    assert.equal(prodSummaryAfter.policy.accessMode, "domain_open");
    assert.equal(prodSummaryAfter.roles.some(r => r.id === prodCustomRole.id), true);
    assert.equal(prodSummaryAfter.users.some(u => u.email === "prod-owner@customer.example.org"), true);
    assert.equal(prodSummaryAfter.users.some(u => u.email === "dev-tester@example.org"), false);

    // 2. Opt-in archive export & rehydrate restore: preserves custom IAM roles, users & policy losslessly
    const customerArchive = await exportPortableSnapshot(prodDb, {
      sourceInstanceId: "cust-nord",
      includeIamState: true
    });
    for (const iamTable of IAM_SNAPSHOT_TABLES) {
      assert.equal(Object.hasOwn(customerArchive.tables, iamTable), true);
    }
    assert.equal(Object.hasOwn(customerArchive.tables, "user_sessions"), false);

    // Tampered session table in archive is still rejected
    const badSessionArchive = structuredClone(customerArchive);
    badSessionArchive.tables.user_sessions = [{ token_hash: "bad" }];
    await assert.rejects(
      () => restorePortableSnapshot(rehydratedDb, badSessionArchive, { restoreIamState: true }),
      SnapshotIntegrityError
    );

    await runPendingMigrations(rehydratedDb);
    await seedInitialTargetRootInDb(rehydratedDb, "fallback@example.org");
    const emptySeededDb = createPgliteDatabase(new PGlite());
    try {
      await runPendingMigrations(emptySeededDb);
      await restorePortableSnapshot(emptySeededDb, encodeSnapshotGzip(customerArchive), {
        mode: "empty-only",
        restoreIamState: true
      });
      const rehydratedSummary = await getIamAdminSummaryInDb(emptySeededDb);
      assert.equal(rehydratedSummary.policy.accessMode, "domain_open");
      assert.equal(rehydratedSummary.roles.some(r => r.id === prodCustomRole.id), true);
      assert.equal(rehydratedSummary.users.some(u => u.email === "prod-owner@customer.example.org" && u.isRoot), true);
    } finally {
      await emptySeededDb.close();
    }
  } finally {
    await devDb.close();
    await prodDb.close();
    await rehydratedDb.close();
  }
});
