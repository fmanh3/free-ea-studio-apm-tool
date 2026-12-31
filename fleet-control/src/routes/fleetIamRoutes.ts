import { Router, type NextFunction, type Request, type Response } from "express";
import type { FleetAdminSessionRecord } from "../db/fleetRepo";
import { FleetIamError, type FleetEffectiveAuthz } from "../ports/fleetIamTypes";
import type { FleetIamEngine } from "../services/fleetIamEngine";

export interface FleetIamRequest extends Request {
  adminUser?: FleetAdminSessionRecord;
  fleetAuthz?: FleetEffectiveAuthz;
}

export type FleetIamMiddleware = (
  req: FleetIamRequest,
  res: Response,
  next: NextFunction
) => void | Promise<void>;

export interface MountFleetIamRoutesOptions {
  router: Router;
  adminAuthMiddleware: FleetIamMiddleware;
  requireIamAdmin: FleetIamMiddleware;
  requireIamEngine: () => FleetIamEngine;
  sendError: (res: Response, err: unknown, label: string) => void;
}

export function mountFleetIamRoutes(options: MountFleetIamRoutesOptions): void {
  const { router, adminAuthMiddleware, requireIamAdmin, requireIamEngine, sendError } = options;
  const guards = [adminAuthMiddleware, requireIamAdmin];

  router.get("/api/admin/iam/summary", ...guards, async (_req, res) => {
    try {
      const summary = await requireIamEngine().getSummary();
      res.json({ success: true, ...summary });
    } catch (err) {
      sendError(res, err, "GET /api/admin/iam/summary");
    }
  });

  router.post("/api/admin/iam/roles", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const body = (req.body || {}) as { name?: unknown; description?: unknown; permissions?: unknown };
      const role = await requireIamEngine().createRole({
        name: body.name,
        description: body.description,
        permissions: body.permissions,
        actorEmail: req.adminUser!.email
      });
      res.status(201).json({ success: true, role });
    } catch (err) {
      sendError(res, err, "POST /api/admin/iam/roles");
    }
  });

  router.patch("/api/admin/iam/roles/:roleId", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const roleId = String(req.params.roleId || "").trim();
      const body = (req.body || {}) as { name?: unknown; description?: unknown; permissions?: unknown };
      const role = await requireIamEngine().updateRole(roleId, {
        name: body.name,
        description: body.description,
        permissions: body.permissions,
        actorEmail: req.adminUser!.email
      });
      res.json({ success: true, role });
    } catch (err) {
      sendError(res, err, "PATCH /api/admin/iam/roles/:roleId");
    }
  });

  router.post("/api/admin/iam/roles/:roleId/duplicate", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const roleId = String(req.params.roleId || "").trim();
      const body = (req.body || {}) as { name?: unknown };
      const role = await requireIamEngine().duplicateRole(roleId, {
        name: body.name,
        actorEmail: req.adminUser!.email
      });
      res.status(201).json({ success: true, role });
    } catch (err) {
      sendError(res, err, "POST /api/admin/iam/roles/:roleId/duplicate");
    }
  });

  router.delete("/api/admin/iam/roles/:roleId", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const roleId = String(req.params.roleId || "").trim();
      await requireIamEngine().deleteRole(roleId, req.adminUser!.email);
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /api/admin/iam/roles/:roleId");
    }
  });

  router.post("/api/admin/iam/groups", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const body = (req.body || {}) as { name?: unknown; description?: unknown; roleIds?: unknown };
      const group = await requireIamEngine().createRoleGroup({
        name: body.name,
        description: body.description,
        roleIds: body.roleIds,
        actorEmail: req.adminUser!.email
      });
      res.status(201).json({ success: true, group });
    } catch (err) {
      sendError(res, err, "POST /api/admin/iam/groups");
    }
  });

  router.patch("/api/admin/iam/groups/:groupId", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const groupId = String(req.params.groupId || "").trim();
      const body = (req.body || {}) as { name?: unknown; description?: unknown; roleIds?: unknown };
      const group = await requireIamEngine().updateRoleGroup(groupId, {
        name: body.name,
        description: body.description,
        roleIds: body.roleIds,
        actorEmail: req.adminUser!.email
      });
      res.json({ success: true, group });
    } catch (err) {
      sendError(res, err, "PATCH /api/admin/iam/groups/:groupId");
    }
  });

  router.post("/api/admin/iam/groups/:groupId/duplicate", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const groupId = String(req.params.groupId || "").trim();
      const body = (req.body || {}) as { name?: unknown };
      const group = await requireIamEngine().duplicateRoleGroup(groupId, {
        name: body.name,
        actorEmail: req.adminUser!.email
      });
      res.status(201).json({ success: true, group });
    } catch (err) {
      sendError(res, err, "POST /api/admin/iam/groups/:groupId/duplicate");
    }
  });

  router.delete("/api/admin/iam/groups/:groupId", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const groupId = String(req.params.groupId || "").trim();
      await requireIamEngine().deleteRoleGroup(groupId, req.adminUser!.email);
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /api/admin/iam/groups/:groupId");
    }
  });

  router.post("/api/admin/iam/users", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const body = (req.body || {}) as {
        email?: unknown;
        displayName?: unknown;
        groupIds?: unknown;
        directRoleIds?: unknown;
      };
      const user = await requireIamEngine().inviteUser({
        email: body.email,
        displayName: body.displayName,
        groupIds: body.groupIds,
        directRoleIds: body.directRoleIds,
        actorEmail: req.adminUser!.email
      });
      res.status(201).json({ success: true, user });
    } catch (err) {
      sendError(res, err, "POST /api/admin/iam/users");
    }
  });

  router.patch("/api/admin/iam/users/:userId", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const userId = String(req.params.userId || "").trim();
      const body = (req.body || {}) as {
        displayName?: unknown;
        status?: unknown;
        groupIds?: unknown;
        directRoleIds?: unknown;
      };
      const user = await requireIamEngine().updateUser(userId, {
        displayName: body.displayName,
        status: body.status,
        groupIds: body.groupIds,
        directRoleIds: body.directRoleIds,
        actorEmail: req.adminUser!.email
      });
      res.json({ success: true, user });
    } catch (err) {
      sendError(res, err, "PATCH /api/admin/iam/users/:userId");
    }
  });

  router.delete("/api/admin/iam/users/:userId", ...guards, async (req: FleetIamRequest, res) => {
    try {
      const userId = String(req.params.userId || "").trim();
      await requireIamEngine().deleteUser(userId, req.adminUser!.email);
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /api/admin/iam/users/:userId");
    }
  });
}

export function isFleetIamError(err: unknown): err is FleetIamError {
  return err instanceof FleetIamError;
}
