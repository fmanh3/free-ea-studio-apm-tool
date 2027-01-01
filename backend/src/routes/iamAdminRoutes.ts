import crypto from "crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { normalizeIamEmail, type AccessMode, type IamRoleScope, type IamUserStatus } from "../../../shared";
import { HttpDomainError, type SqlDatabase } from "../db/database";
import { createSessionRepo } from "../db/repos/sessionRepo";
import {
  type BulkIamRolePatchMode,
  type BulkIamUsersInput,
  bulkMutateIamUsersInDb,
  createCustomIamRoleGroupInDb,
  createCustomIamRoleInDb,
  deleteCustomIamRoleGroupInDb,
  deleteCustomIamRoleInDb,
  deleteIamUserInDb,
  duplicateIamRoleGroupInDb,
  duplicateIamRoleInDb,
  getIamAdminSummaryInDb,
  updateCustomIamRoleGroupInDb,
  updateCustomIamRoleInDb,
  updateIamAccessPolicyInDb,
  updateIamUserInDb,
  upsertIamUserInDb
} from "../services/iamEngine";
import { authorizeHumanGovernanceDecision, createApiRateLimiter } from "../services/securityEngine";
import { type AuthenticatedRequest, requirePermission, sendRouteError } from "./routeContext";

export interface IamAuditEventInput {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  actorName: string;
  actorEmail?: string;
  authMethod?: string;
  source: string;
  payload?: Record<string, unknown>;
}

export interface IamAdminRouteContext {
  requireDb: () => SqlDatabase;
  nodeEnv?: string;
  ensureIamBootstrapped: () => Promise<void>;
  appendAuditEvent?: (event: IamAuditEventInput) => Promise<void>;
}

function normalizeEmailOr400(raw: unknown): string {
  try {
    return normalizeIamEmail(typeof raw === "string" ? raw : "");
  } catch (err: unknown) {
    throw new HttpDomainError(400, err instanceof Error ? err.message : "Ogiltig e-postadress.");
  }
}

/**
 * Modul 7: Plattform — API för instanslokal behörighetshantering (IAM/RBAC), åtkomstpolicy & inbjudningar.
 */
export function createIamAdminRouter(ctx: IamAdminRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  const requireHumanInstanceAdmin = [
    requirePermission("instance.admin"),
    (req: Request, res: Response, next: NextFunction): void => {
      const authReq = req as AuthenticatedRequest;
      const humanAuth = authorizeHumanGovernanceDecision({
        user: authReq.user,
        nodeEnv: ctx.nodeEnv ?? process.env.NODE_ENV
      });
      if (!humanAuth.allowed) {
        res.status(humanAuth.statusCode).json({ error: humanAuth.error });
        return;
      }
      next();
    }
  ];

  async function recordIamAudit(
    req: AuthenticatedRequest,
    eventType: string,
    entityType: string,
    entityId: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    if (!ctx.appendAuditEvent) return;
    await ctx.appendAuditEvent({
      id: `audit-${crypto.randomUUID()}`,
      eventType,
      entityType,
      entityId,
      actorName: req.user?.name || "Miljöadministratör",
      actorEmail: req.user?.email,
      authMethod: req.user?.authMethod,
      source: "IAM_ADMIN_API",
      payload
    });
  }

  router.get("/api/admin/iam/summary", ...requireHumanInstanceAdmin, async (_req, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      res.json(await getIamAdminSummaryInDb(db));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/admin/iam/summary");
    }
  });

  router.put("/api/admin/iam/policy", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as { accessMode?: AccessMode; defaultGroupId?: string };
      const actorEmail = req.user?.email || "admin@example.org";
      const policy = await updateIamAccessPolicyInDb(db, {
        accessMode: body.accessMode as AccessMode,
        defaultGroupId: String(body.defaultGroupId || "").trim(),
        actorEmail
      });
      await recordIamAudit(req, "IAM_ACCESS_POLICY_UPDATED", "iam_access_policy", "default", {
        accessMode: policy.accessMode,
        defaultGroupId: policy.defaultGroupId
      });
      res.json({ success: true, policy });
    } catch (err: unknown) {
      sendRouteError(res, err, "PUT /api/admin/iam/policy");
    }
  });

  router.post("/api/admin/iam/users", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as {
        email?: unknown;
        displayName?: string | null;
        status?: IamUserStatus;
        isRoot?: boolean;
        groupIds?: readonly string[];
        directRoleIds?: readonly string[];
      };
      const email = normalizeEmailOr400(body.email);
      const isCallerRoot = Boolean(req.authz?.isRoot);
      const currentSummary = await getIamAdminSummaryInDb(db);
      const existing = currentSummary.users.find(u => u.email === email);

      if (!isCallerRoot && (Boolean(body.isRoot) || existing?.isRoot)) {
        return res.status(403).json({
          error: "Endast ett Root-konto kan skapa, uppgradera eller ändra Root-behörigheter."
        });
      }

      const saved = await upsertIamUserInDb(db, {
        email,
        displayName: body.displayName,
        status: body.status,
        isRoot: body.isRoot,
        groupIds: Array.isArray(body.groupIds) ? body.groupIds : undefined,
        directRoleIds: Array.isArray(body.directRoleIds) ? body.directRoleIds : undefined,
        invitedBy: req.user?.email || null
      });

      let revokedSessions = 0;
      if (saved.status === "disabled") {
        revokedSessions = await createSessionRepo(db).revokeSessionsForEmail(saved.email);
      }

      await recordIamAudit(req, "IAM_USER_UPSERTED", "iam_user", saved.email, {
        status: saved.status,
        isRoot: saved.isRoot,
        groupIds: saved.groupIds,
        directRoleIds: saved.directRoleIds,
        revokedSessions
      });

      res.status(201).json({ success: true, user: saved, revokedSessions });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/admin/iam/users");
    }
  });

  router.post("/api/admin/iam/users/bulk", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as {
        emails?: unknown;
        action?: BulkIamUsersInput["action"];
        rolePatchMode?: BulkIamRolePatchMode;
        status?: "disabled" | "active";
        groupIds?: readonly string[];
        directRoleIds?: readonly string[];
      };
      const emails = Array.isArray(body.emails) ? body.emails.map(e => String(e ?? "")) : [];
      const callerIsRoot = Boolean(req.authz?.isRoot);
      let bulkInput: BulkIamUsersInput;
      if (body.action === "update_roles") {
        bulkInput = {
          emails,
          callerIsRoot,
          action: "update_roles",
          rolePatchMode: body.rolePatchMode as BulkIamRolePatchMode,
          groupIds: Array.isArray(body.groupIds) ? body.groupIds : [],
          directRoleIds: Array.isArray(body.directRoleIds) ? body.directRoleIds : []
        };
      } else if (body.action === "set_status") {
        bulkInput = { emails, callerIsRoot, action: "set_status", status: body.status as "disabled" | "active" };
      } else if (body.action === "delete") {
        bulkInput = { emails, callerIsRoot, action: "delete" };
      } else {
        return res.status(400).json({ error: "Ogiltig bulk-åtgärd (kräver update_roles, set_status eller delete)." });
      }
      const result = await bulkMutateIamUsersInDb(db, bulkInput);
      await recordIamAudit(
        req,
        result.action === "delete" ? "IAM_USERS_BULK_DELETED" : "IAM_USERS_BULK_UPDATED",
        "iam_user",
        `bulk:${result.affectedCount}`,
        { action: result.action, affectedCount: result.affectedCount, revokedSessions: result.revokedSessions }
      );
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/admin/iam/users/bulk");
    }
  });

  const handlePatchUser = async (req: AuthenticatedRequest<{ email: string }>, res: Response) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const email = normalizeEmailOr400(decodeURIComponent(req.params.email));
      const body = (req.body || {}) as {
        displayName?: string | null;
        status?: IamUserStatus;
        isRoot?: boolean;
        groupIds?: readonly string[];
        directRoleIds?: readonly string[];
      };

      const isCallerRoot = Boolean(req.authz?.isRoot);
      const currentSummary = await getIamAdminSummaryInDb(db);
      const existing = currentSummary.users.find(u => u.email === email);
      if (!existing) {
        return res.status(404).json({ error: `Användaren '${email}' hittades inte.` });
      }
      if (!isCallerRoot && (existing.isRoot || body.isRoot !== undefined)) {
        return res.status(403).json({
          error: "Endast ett Root-konto kan modifiera eller tilldela Root-behörigheter."
        });
      }

      const updated = await updateIamUserInDb(db, email, {
        displayName: body.displayName,
        status: body.status,
        isRoot: body.isRoot,
        groupIds: Array.isArray(body.groupIds) ? body.groupIds : undefined,
        directRoleIds: Array.isArray(body.directRoleIds) ? body.directRoleIds : undefined
      });

      let revokedSessions = 0;
      if (updated.status === "disabled") {
        revokedSessions = await createSessionRepo(db).revokeSessionsForEmail(updated.email);
      }

      await recordIamAudit(req, "IAM_USER_UPDATED", "iam_user", updated.email, {
        status: updated.status,
        isRoot: updated.isRoot,
        groupIds: updated.groupIds,
        directRoleIds: updated.directRoleIds,
        revokedSessions
      });

      res.json({ success: true, user: updated, revokedSessions });
    } catch (err: unknown) {
      sendRouteError(res, err, "PATCH /api/admin/iam/users/:email");
    }
  };

  router.patch("/api/admin/iam/users/:email", ...requireHumanInstanceAdmin, handlePatchUser);
  router.put("/api/admin/iam/users/:email", ...requireHumanInstanceAdmin, handlePatchUser);

  router.delete("/api/admin/iam/users/:email", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest<{ email: string }>, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const email = normalizeEmailOr400(decodeURIComponent(req.params.email));
      const isCallerRoot = Boolean(req.authz?.isRoot);
      const currentSummary = await getIamAdminSummaryInDb(db);
      const existing = currentSummary.users.find(u => u.email === email);
      if (!existing) {
        return res.status(404).json({ error: `Användaren '${email}' hittades inte.` });
      }
      if (!isCallerRoot && existing.isRoot) {
        return res.status(403).json({ error: "Endast ett Root-konto kan radera ett Root-konto." });
      }

      const deleted = await deleteIamUserInDb(db, email);
      if (!deleted) {
        return res.status(404).json({ error: `Användaren '${email}' hittades inte.` });
      }
      const revokedSessions = await createSessionRepo(db).revokeSessionsForEmail(email);

      await recordIamAudit(req, "IAM_USER_DELETED", "iam_user", email, { revokedSessions });
      res.json({ success: true, deletedEmail: email, revokedSessions });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/admin/iam/users/:email");
    }
  });

  router.post("/api/admin/iam/roles", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as {
        id?: string;
        name?: string;
        description?: string;
        appScope?: IamRoleScope;
        permissions?: readonly string[];
      };
      const role = await createCustomIamRoleInDb(db, {
        id: body.id,
        name: String(body.name || ""),
        description: body.description,
        appScope: body.appScope as IamRoleScope,
        permissions: Array.isArray(body.permissions) ? body.permissions : []
      });
      await recordIamAudit(req, "IAM_ROLE_CREATED", "iam_role", role.id, {
        name: role.name,
        appScope: role.appScope,
        permissions: role.permissions
      });
      res.status(201).json({ success: true, role });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/admin/iam/roles");
    }
  });

  const handleUpdateRole = async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as {
        name?: string;
        description?: string;
        appScope?: IamRoleScope;
        permissions?: readonly string[];
      };
      const role = await updateCustomIamRoleInDb(db, req.params.id, {
        name: body.name,
        description: body.description,
        appScope: body.appScope,
        permissions: Array.isArray(body.permissions) ? body.permissions : undefined
      });
      await recordIamAudit(req, "IAM_ROLE_UPDATED", "iam_role", role.id, {
        name: role.name,
        permissions: role.permissions
      });
      res.json({ success: true, role });
    } catch (err: unknown) {
      sendRouteError(res, err, "PUT /api/admin/iam/roles/:id");
    }
  };

  router.put("/api/admin/iam/roles/:id", ...requireHumanInstanceAdmin, handleUpdateRole);
  router.patch("/api/admin/iam/roles/:id", ...requireHumanInstanceAdmin, handleUpdateRole);

  router.delete("/api/admin/iam/roles/:id", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest<{ id: string }>, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const deleted = await deleteCustomIamRoleInDb(db, req.params.id);
      await recordIamAudit(req, "IAM_ROLE_DELETED", "iam_role", req.params.id, { deleted });
      res.json({ success: true, deleted });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/admin/iam/roles/:id");
    }
  });

  router.post("/api/admin/iam/roles/:id/duplicate", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest<{ id: string }>, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as { name?: string };
      const role = await duplicateIamRoleInDb(db, req.params.id, body.name);
      await recordIamAudit(req, "IAM_ROLE_DUPLICATED", "iam_role", role.id, {
        sourceId: req.params.id,
        name: role.name
      });
      res.status(201).json({ success: true, role });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/admin/iam/roles/:id/duplicate");
    }
  });

  router.post("/api/admin/iam/groups", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as {
        id?: string;
        name?: string;
        description?: string;
        roleIds?: readonly string[];
      };
      const group = await createCustomIamRoleGroupInDb(db, {
        id: body.id,
        name: String(body.name || ""),
        description: body.description,
        roleIds: Array.isArray(body.roleIds) ? body.roleIds : []
      });
      await recordIamAudit(req, "IAM_GROUP_CREATED", "iam_role_group", group.id, {
        name: group.name,
        roleIds: group.roleIds
      });
      res.status(201).json({ success: true, group });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/admin/iam/groups");
    }
  });

  const handleUpdateGroup = async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as {
        name?: string;
        description?: string;
        roleIds?: readonly string[];
      };
      const group = await updateCustomIamRoleGroupInDb(db, req.params.id, {
        name: body.name,
        description: body.description,
        roleIds: Array.isArray(body.roleIds) ? body.roleIds : undefined
      });
      await recordIamAudit(req, "IAM_GROUP_UPDATED", "iam_role_group", group.id, {
        name: group.name,
        roleIds: group.roleIds
      });
      res.json({ success: true, group });
    } catch (err: unknown) {
      sendRouteError(res, err, "PUT /api/admin/iam/groups/:id");
    }
  };

  router.put("/api/admin/iam/groups/:id", ...requireHumanInstanceAdmin, handleUpdateGroup);
  router.patch("/api/admin/iam/groups/:id", ...requireHumanInstanceAdmin, handleUpdateGroup);

  router.delete("/api/admin/iam/groups/:id", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest<{ id: string }>, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const deleted = await deleteCustomIamRoleGroupInDb(db, req.params.id);
      await recordIamAudit(req, "IAM_GROUP_DELETED", "iam_role_group", req.params.id, { deleted });
      res.json({ success: true, deleted });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/admin/iam/groups/:id");
    }
  });

  router.post("/api/admin/iam/groups/:id/duplicate", ...requireHumanInstanceAdmin, async (req: AuthenticatedRequest<{ id: string }>, res) => {
    try {
      const db = ctx.requireDb();
      await ctx.ensureIamBootstrapped();
      const body = (req.body || {}) as { name?: string };
      const group = await duplicateIamRoleGroupInDb(db, req.params.id, body.name);
      await recordIamAudit(req, "IAM_GROUP_DUPLICATED", "iam_role_group", group.id, {
        sourceId: req.params.id,
        name: group.name
      });
      res.status(201).json({ success: true, group });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/admin/iam/groups/:id/duplicate");
    }
  });

  return router;
}
