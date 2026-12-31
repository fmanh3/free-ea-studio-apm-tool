import crypto from "crypto";
import path from "path";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { SqlDatabase } from "../db/database";
import { FleetDatabaseError } from "../db/database";
import { checkFleetDatabaseReadiness } from "../db/migrator";
import type { FleetAdminSessionRecord, FleetRepo } from "../db/fleetRepo";
import { createFleetIamRepo } from "../db/fleetIamRepo";
import type { DatabaseDriverType, FleetInstanceRecord, InstanceKind, ReleaseChannel, SeedMode } from "../ports/fleetPorts";
import { FLEET_PERMISSIONS, type FleetEffectiveAuthz, type FleetPermission } from "../ports/fleetIamTypes";
import {
  DEFAULT_EPHEMERAL_TTL_HOURS,
  FleetValidationError,
  RESERVED_INSTANCE_IDS,
  isValidCommitSha,
  isValidFleetInstanceSlug,
  type FleetEngine
} from "../services/fleetEngine";
import { createFleetIamEngine, type FleetIamEngine } from "../services/fleetIamEngine";
import {
  DEFAULT_BROKER_ISSUER,
  DEFAULT_BROKER_TICKET_TTL_SEC,
  signBrokerAssertion,
  timingSafeSecretEquals
} from "../adapters/brokerSigner";
import { OidcVerificationError, type OidcTokenVerifier } from "../adapters/oidcJwksVerifier";
import { isFleetIamError, mountFleetIamRoutes } from "./fleetIamRoutes";

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface FleetAuthenticatedRequest extends Request {
  adminUser?: FleetAdminSessionRecord;
  fleetAuthz?: FleetEffectiveAuthz;
}

export interface FleetControlRoutesOptions {
  sqlDb: SqlDatabase | null;
  repo: FleetRepo | null;
  engine: FleetEngine | null;
  oidcVerifier: OidcTokenVerifier;
  adminEmails: string[];
  brokerPrivateKey: string;
  brokerIssuer?: string;
  reaperBearerToken?: string;
  defaultReleaseSha?: string;
  dbDriver?: DatabaseDriverType;
  publicDir: string;
  migrationsDir?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

class BrokerTargetError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "BrokerTargetError";
    this.statusCode = statusCode;
  }
}

interface VerifiedBrokerTarget {
  instance: FleetInstanceRecord;
  trustedOrigin: string;
  buildTicketRedirectUrl: (ticket: string) => string;
}

function trimEndChar(raw: string, ch: string): string {
  const code = ch.charCodeAt(0);
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === code) {
    end -= 1;
  }
  return raw.slice(0, end);
}

/**
 * Resolves an active fleet instance solely from PostgreSQL and rejects open redirects
 * by ensuring any client-supplied return_origin strictly equals the DB-registered origin.
 */
async function resolveVerifiedBrokerTarget(
  repo: FleetRepo | null,
  rawInstanceId: unknown,
  rawReturnOrigin: unknown
): Promise<VerifiedBrokerTarget> {
  if (!repo) {
    throw new BrokerTargetError("Kontrollplanets databas är inte tillgänglig.", 503);
  }
  const instanceId = typeof rawInstanceId === "string" ? rawInstanceId.trim().toLowerCase() : "";
  if (!instanceId || RESERVED_INSTANCE_IDS.has(instanceId) || !isValidFleetInstanceSlug(instanceId)) {
    throw new BrokerTargetError("Ogiltigt instanceId för SSO-broker.", 400);
  }

  const inst = await repo.getInstance(instanceId);
  if (!inst) {
    throw new BrokerTargetError(`Instansen '${instanceId}' hittades inte i registret.`, 404);
  }
  if (inst.status !== "active") {
    throw new BrokerTargetError(`Instansen '${instanceId}' är inte aktiv (status: ${inst.status}).`, 403);
  }
  if (!inst.serviceUrl) {
    throw new BrokerTargetError(`Instansen '${instanceId}' saknar registrerad serviceUrl.`, 503);
  }

  let trustedUrl: URL;
  try {
    trustedUrl = new URL("/", inst.serviceUrl);
  } catch {
    throw new BrokerTargetError("Ogiltig lagrad serviceUrl i registret.", 500);
  }
  if (trustedUrl.protocol !== "https:" && trustedUrl.protocol !== "http:") {
    throw new BrokerTargetError("Registrerad serviceUrl använder ej tillåtet protokoll.", 500);
  }

  if (typeof rawReturnOrigin === "string" && rawReturnOrigin.trim()) {
    let candidate: URL;
    try {
      candidate = new URL(rawReturnOrigin.trim());
    } catch {
      throw new BrokerTargetError("Ogiltigt format på return_origin.", 403);
    }
    if (candidate.origin !== trustedUrl.origin) {
      throw new BrokerTargetError(
        `Otillåten return_origin '${candidate.origin}' (förväntade '${trustedUrl.origin}').`,
        403
      );
    }
  }

  const trustedOrigin = trustedUrl.origin;
  return {
    instance: inst,
    trustedOrigin,
    buildTicketRedirectUrl(ticket: string): string {
      const out = new URL("/", trustedOrigin);
      out.hash = `broker_ticket=${encodeURIComponent(ticket)}`;
      return out.toString();
    }
  };
}

function sendControlRouteError(res: Response, err: unknown, label: string): void {
  if (
    err instanceof FleetValidationError ||
    err instanceof BrokerTargetError ||
    err instanceof OidcVerificationError ||
    isFleetIamError(err)
  ) {
    res.status(err.statusCode).json({ success: false, error: err.message });
    return;
  }
  if (err instanceof FleetDatabaseError) {
    res.status(503).json({ success: false, error: err.message });
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[FLEET CONTROL ERROR] ${label}:`, msg);
  res.status(500).json({ success: false, error: msg || "Internt serverfel i kontrollplanet." });
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return "";
  return header.slice(7).trim();
}

function extractIdTokenFromBody(rawBody: unknown): string {
  const body = (rawBody || {}) as { idToken?: unknown; id_token?: unknown };
  if (typeof body.idToken === "string" && body.idToken.trim()) {
    return body.idToken.trim();
  }
  if (typeof body.id_token === "string" && body.id_token.trim()) {
    return body.id_token.trim();
  }
  return "";
}

function normalizeDomainList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map(item => String(item).trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw === "string") {
    return raw
      .split(",")
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
  }
  return [];
}

/**
 * Builds public probes, Ed25519 SSO broker routes, CONTROL_ADMIN_EMAILS-protected admin API,
 * and internal bearer-protected TTL reaper route.
 */
export function createFleetControlRouter(options: FleetControlRoutesOptions): Router {
  const router = Router();
  const nowFn = options.now ?? (() => new Date());
  const fetchFn = options.fetchImpl ?? fetch;
  const adminAllowlist = new Set(
    (options.adminEmails || []).map(e => String(e).trim().toLowerCase()).filter(Boolean)
  );
  const brokerIssuer = (options.brokerIssuer || DEFAULT_BROKER_ISSUER).trim() || DEFAULT_BROKER_ISSUER;
  const publicDir = path.resolve(options.publicDir);

  function requireEngine(): FleetEngine {
    if (!options.engine || !options.repo) {
      throw new FleetDatabaseError("Kontrollplanets databas och motor är inte initierade.");
    }
    return options.engine;
  }

  function requireRepo(): FleetRepo {
    if (!options.repo) {
      throw new FleetDatabaseError("Kontrollplanets databas är inte initierad.");
    }
    return options.repo;
  }

  let cachedIamEngine: FleetIamEngine | null = null;
  function getIamEngineOrNull(): FleetIamEngine | null {
    if (cachedIamEngine) return cachedIamEngine;
    if (!options.sqlDb || !options.repo) return null;
    cachedIamEngine = createFleetIamEngine({
      iamRepo: createFleetIamRepo(options.sqlDb),
      fleetRepo: options.repo,
      adminAllowlist,
      now: nowFn
    });
    return cachedIamEngine;
  }

  function requireIamEngine(): FleetIamEngine {
    const iam = getIamEngineOrNull();
    if (!iam) {
      throw new FleetDatabaseError("Kontrollplanets databas och IAM-motor är inte initierade.");
    }
    return iam;
  }

  function hasPermission(req: FleetAuthenticatedRequest, permission: FleetPermission): boolean {
    return Boolean(req.fleetAuthz?.permissions.includes(permission));
  }

  function resolveInstancePermission(kind: InstanceKind): FleetPermission {
    return kind === "ephemeral" ? "fleet.ephemeral.manage" : "fleet.customer.manage";
  }

  function requireFleetPermission(permission: FleetPermission) {
    return (req: FleetAuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!hasPermission(req, permission)) {
        res.status(403).json({
          success: false,
          error: `Åtkomst nekad. Behörigheten '${permission}' krävs.`
        });
        return;
      }
      next();
    };
  }

  async function adminAuthMiddleware(
    req: FleetAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const repo = requireRepo();
      const session = await repo.verifyAdminSession(extractBearerToken(req), nowFn().toISOString());
      if (!session) {
        res.status(401).json({ success: false, error: "Oauktoriserad. Ogiltig eller utgången adminsession." });
        return;
      }
      const iamEngine = getIamEngineOrNull();
      const authz: FleetEffectiveAuthz | null = iamEngine
        ? await iamEngine.resolveEffectivePermissions(session.email)
        : adminAllowlist.has(session.email.toLowerCase())
        ? {
            isRoot: true,
            status: "root",
            permissions: [...FLEET_PERMISSIONS],
            roleLabels: ["Root"]
          }
        : null;
      if (!authz) {
        res.status(403).json({
          success: false,
          error: "Kontot saknar aktiv behörighet i CONTROL_ADMIN_EMAILS eller Fleet IAM."
        });
        return;
      }
      req.adminUser = session;
      req.fleetAuthz = authz;
      next();
    } catch (err) {
      sendControlRouteError(res, err, "adminAuthMiddleware");
    }
  }

  // --- Probes & Public Runtime Config ---
  router.get("/livez", (_req, res) => {
    res.status(200).json({ status: "OK", probe: "livez", service: "free-apm-control" });
  });

  router.get("/readyz", async (_req, res) => {
    const report = await checkFleetDatabaseReadiness(options.sqlDb, {
      migrationsDir: options.migrationsDir
    });
    res.status(report.ready ? 200 : 503).json({
      ...report,
      service: "free-apm-control",
      dbDriver: options.dbDriver ?? "neon-project"
    });
  });

  router.get("/api/public/config", (_req, res) => {
    res.json({
      googleClientId: options.oidcVerifier.audience || null,
      oidcIssuer: options.oidcVerifier.issuer || null,
      defaultReleaseSha: options.defaultReleaseSha || null,
      dbDriver: options.dbDriver ?? "neon-project",
      adminAllowlistConfigured: adminAllowlist.size > 0
    });
  });

  // --- Public Ed25519 Central SSO Broker ---
  router.get("/auth/broker/start", async (req, res) => {
    try {
      await resolveVerifiedBrokerTarget(options.repo, req.query.instance, req.query.return_origin);
      res.sendFile(path.join(publicDir, "broker.html"));
    } catch (err) {
      sendControlRouteError(res, err, "GET /auth/broker/start");
    }
  });

  router.get("/api/public/broker-context", async (req, res) => {
    try {
      const target = await resolveVerifiedBrokerTarget(
        options.repo,
        req.query.instance,
        req.query.return_origin
      );
      res.json({
        instanceId: target.instance.instanceId,
        displayName: target.instance.displayName,
        kind: target.instance.kind,
        appEnv: target.instance.appEnv,
        expectedOrigin: target.trustedOrigin,
        googleClientId: options.oidcVerifier.audience || null
      });
    } catch (err) {
      sendControlRouteError(res, err, "GET /api/public/broker-context");
    }
  });

  router.post("/auth/broker/complete", async (req, res) => {
    try {
      if (!options.brokerPrivateKey?.trim()) {
        return res.status(503).json({
          success: false,
          error: "AUTH_BROKER_PRIVATE_KEY är inte konfigurerad i kontrollplanet."
        });
      }

      const body = (req.body || {}) as {
        instanceId?: unknown;
        instance?: unknown;
        idToken?: unknown;
        id_token?: unknown;
        returnOrigin?: unknown;
      };
      const target = await resolveVerifiedBrokerTarget(
        options.repo,
        body.instanceId ?? body.instance,
        body.returnOrigin
      );

      const claims = await options.oidcVerifier.verifyIdToken(extractIdTokenFromBody(req.body));
      const email = claims.email.toLowerCase();
      const domain = email.substring(email.lastIndexOf("@") + 1);
      const allowedDomains = target.instance.allowedDomains.map(d => d.toLowerCase());
      if (!allowedDomains.includes(domain)) {
        return res.status(403).json({
          success: false,
          error: `Inloggning nekad för '${target.instance.instanceId}'. Endast följande domäner tillåts: ${allowedDomains.join(", ")}`
        });
      }

      const now = nowFn();
      const iat = Math.floor(now.getTime() / 1000);
      const exp = iat + DEFAULT_BROKER_TICKET_TTL_SEC;
      const jti = crypto.randomBytes(24).toString("base64url");

      const ticket = signBrokerAssertion(
        {
          iss: brokerIssuer,
          aud: target.instance.instanceId,
          jti,
          sub: claims.sub,
          email: claims.email,
          name: claims.name,
          picture: claims.picture,
          iat,
          exp
        },
        options.brokerPrivateKey
      );

      await requireRepo().appendAuditEvent({
        instanceId: target.instance.instanceId,
        eventType: "BROKER_TICKET_ISSUED",
        actorEmail: claims.email,
        details: { audience: target.instance.instanceId, domain },
        nowIso: now.toISOString()
      });

      const redirectUrl = target.buildTicketRedirectUrl(ticket);
      return res.json({
        success: true,
        instanceId: target.instance.instanceId,
        expiresInSeconds: DEFAULT_BROKER_TICKET_TTL_SEC,
        ticket,
        redirectUrl
      });
    } catch (err) {
      sendControlRouteError(res, err, "POST /auth/broker/complete");
    }
  });

  // --- Admin Auth Endpoints ---
  router.post("/api/admin/auth/oidc", async (req, res) => {
    try {
      const repo = requireRepo();
      const claims = await options.oidcVerifier.verifyIdToken(extractIdTokenFromBody(req.body));
      const normalizedEmail = claims.email.trim().toLowerCase();
      const iamEngine = getIamEngineOrNull();
      const authz: FleetEffectiveAuthz | null = iamEngine
        ? await iamEngine.activateAccountOnOidcLogin({
            email: normalizedEmail,
            oidcSubject: claims.sub,
            displayName: claims.name
          })
        : adminAllowlist.has(normalizedEmail)
        ? {
            isRoot: true,
            status: "root",
            permissions: [...FLEET_PERMISSIONS],
            roleLabels: ["Root"]
          }
        : null;

      if (!authz) {
        return res.status(403).json({
          success: false,
          error: "Åtkomst nekad. E-postadressen saknas i CONTROL_ADMIN_EMAILS eller aktiva brukskonton."
        });
      }

      const now = nowFn();
      const rawToken = crypto.randomBytes(32).toString("base64url");
      const expiresAtIso = new Date(now.getTime() + ADMIN_SESSION_TTL_MS).toISOString();
      const session = await repo.createAdminSession({
        rawToken,
        email: normalizedEmail,
        name: claims.name || normalizedEmail,
        picture: claims.picture,
        expiresAtIso,
        nowIso: now.toISOString()
      });

      return res.json({
        success: true,
        token: rawToken,
        user: {
          email: session.email,
          name: session.name,
          picture: session.picture,
          expiresAt: session.expiresAt,
          isRoot: authz.isRoot,
          status: authz.status,
          permissions: authz.permissions,
          roleLabels: authz.roleLabels
        }
      });
    } catch (err) {
      sendControlRouteError(res, err, "POST /api/admin/auth/oidc");
    }
  });

  router.get("/api/admin/auth/me", adminAuthMiddleware, (req: FleetAuthenticatedRequest, res) => {
    res.json({
      success: true,
      user: {
        ...req.adminUser,
        isRoot: req.fleetAuthz?.isRoot ?? false,
        status: req.fleetAuthz?.status ?? "active",
        permissions: req.fleetAuthz?.permissions ?? [],
        roleLabels: req.fleetAuthz?.roleLabels ?? []
      }
    });
  });

  router.post("/api/admin/auth/logout", adminAuthMiddleware, async (req, res) => {
    try {
      const rawToken = extractBearerToken(req);
      const revoked = await requireRepo().revokeAdminSession(rawToken);
      res.json({ success: true, revoked });
    } catch (err) {
      sendControlRouteError(res, err, "POST /api/admin/auth/logout");
    }
  });

  mountFleetIamRoutes({
    router,
    adminAuthMiddleware,
    requireIamAdmin: requireFleetPermission("fleet.iam.admin"),
    requireIamEngine,
    sendError: sendControlRouteError
  });

  // --- Protected Fleet Admin API ---
  router.get("/api/admin/channels", adminAuthMiddleware, requireFleetPermission("fleet.read"), async (_req, res) => {
    try {
      const channels = await requireEngine().listReleaseChannels();
      res.json({ channels });
    } catch (err) {
      sendControlRouteError(res, err, "GET /api/admin/channels");
    }
  });

  router.get("/api/admin/overview", adminAuthMiddleware, requireFleetPermission("fleet.read"), async (_req, res) => {
    try {
      const engine = requireEngine();
      const [instances, channels, auditEvents] = await Promise.all([
        engine.listInstances(),
        engine.listReleaseChannels(),
        engine.listAuditEvents(undefined, 80)
      ]);
      res.json({
        instances,
        channels,
        auditEvents,
        defaultReleaseSha: options.defaultReleaseSha || null,
        dbDriver: options.dbDriver ?? "neon-project"
      });
    } catch (err) {
      sendControlRouteError(res, err, "GET /api/admin/overview");
    }
  });

  router.get("/api/admin/instances", adminAuthMiddleware, requireFleetPermission("fleet.read"), async (_req, res) => {
    try {
      const instances = await requireEngine().listInstances();
      res.json({ instances });
    } catch (err) {
      sendControlRouteError(res, err, "GET /api/admin/instances");
    }
  });

  router.get("/api/admin/instances/:instanceId", adminAuthMiddleware, requireFleetPermission("fleet.read"), async (req, res) => {
    try {
      const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
      const engine = requireEngine();
      const instance = await engine.getInstance(instanceId);
      if (!instance) {
        return res.status(404).json({ success: false, error: `Instans '${instanceId}' hittades inte.` });
      }
      const auditEvents = await engine.listAuditEvents(instanceId, 50);
      res.json({ instance, auditEvents });
    } catch (err) {
      sendControlRouteError(res, err, "GET /api/admin/instances/:instanceId");
    }
  });

  router.get("/api/admin/instances/:instanceId/health", adminAuthMiddleware, requireFleetPermission("fleet.read"), async (req, res) => {
    try {
      const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
      const inst = await requireEngine().getInstance(instanceId);
      if (!inst) {
        return res.status(404).json({ success: false, error: `Instans '${instanceId}' hittades inte.` });
      }
      if (!inst.serviceUrl || inst.status !== "active") {
        return res.json({
          instanceId,
          ready: false,
          status: inst.status,
          error: "Instansen saknar aktiv serviceUrl."
        });
      }
      const probeUrl = `${trimEndChar(new URL("/", inst.serviceUrl).origin, "/")}/readyz`;
      try {
        const probeRes = await fetchFn(probeUrl);
        const body = (await probeRes.json().catch(() => ({}))) as {
          ready?: boolean;
          releaseSha?: string;
        };
        res.json({
          instanceId,
          statusCode: probeRes.status,
          ready: probeRes.ok && body.ready === true,
          releaseSha: body.releaseSha || null
        });
      } catch (probeErr) {
        res.json({
          instanceId,
          ready: false,
          error: probeErr instanceof Error ? probeErr.message : String(probeErr)
        });
      }
    } catch (err) {
      sendControlRouteError(res, err, "GET /api/admin/instances/:instanceId/health");
    }
  });

  router.post("/api/admin/instances", adminAuthMiddleware, async (req: FleetAuthenticatedRequest, res) => {
    try {
      const engine = requireEngine();
      const body = (req.body || {}) as {
        instanceId?: unknown;
        kind?: unknown;
        displayName?: unknown;
        allowedDomains?: unknown;
        releaseSha?: unknown;
        releaseChannel?: unknown;
        ttlHours?: unknown;
        seedMode?: unknown;
        snapshotBase64?: unknown;
        enableTestPassword?: unknown;
      };

      const kindRaw = String(body.kind || "").trim().toLowerCase();
      if (kindRaw !== "ephemeral" && kindRaw !== "customer") {
        throw new FleetValidationError("kind måste vara 'ephemeral' eller 'customer'.");
      }
      const kind: InstanceKind = kindRaw;
      const requiredPerm = resolveInstancePermission(kind);
      if (!hasPermission(req, requiredPerm)) {
        return res.status(403).json({
          success: false,
          error: `Åtkomst nekad. Behörigheten '${requiredPerm}' krävs.`
        });
      }

      const releaseSha =
        typeof body.releaseSha === "string" && body.releaseSha.trim()
          ? body.releaseSha.trim().toLowerCase()
          : (options.defaultReleaseSha || "").trim().toLowerCase();
      if (!isValidCommitSha(releaseSha)) {
        throw new FleetValidationError("Giltig 40-teckens releaseSha saknas.");
      }

      const channelRaw = body.releaseChannel ? String(body.releaseChannel).trim().toLowerCase() : undefined;
      const releaseChannel: ReleaseChannel | undefined =
        channelRaw === "pinned" || channelRaw === "canary" || channelRaw === "stable"
          ? channelRaw
          : undefined;
      if (channelRaw && !releaseChannel) {
        throw new FleetValidationError("releaseChannel måste vara 'pinned', 'canary' eller 'stable'.");
      }

      const seedRaw = body.seedMode ? String(body.seedMode).trim().toLowerCase() : "empty";
      const seedMode: SeedMode =
        seedRaw === "sample-landscape" || seedRaw === "archive-snapshot" ? seedRaw : "empty";

      let snapshotGzBuffer: Buffer | undefined;
      if (seedMode === "archive-snapshot") {
        if (typeof body.snapshotBase64 !== "string" || !body.snapshotBase64.trim()) {
          throw new FleetValidationError("snapshotBase64 (.json.gz) krävs när seedMode är archive-snapshot.");
        }
        snapshotGzBuffer = Buffer.from(body.snapshotBase64.trim(), "base64");
      }

      const parsedTtl =
        body.ttlHours !== undefined && body.ttlHours !== null && body.ttlHours !== ""
          ? Number(body.ttlHours)
          : kind === "ephemeral"
          ? DEFAULT_EPHEMERAL_TTL_HOURS
          : undefined;

      const result = await engine.provisionInstance({
        instanceId: String(body.instanceId || ""),
        kind,
        displayName: String(body.displayName || ""),
        allowedDomains: normalizeDomainList(body.allowedDomains),
        releaseSha,
        releaseChannel,
        ttlHours: parsedTtl,
        seedMode,
        snapshotGzBuffer,
        enableTestPassword: Boolean(body.enableTestPassword),
        actorEmail: req.adminUser!.email
      });

      res.status(201).json(result);
    } catch (err) {
      sendControlRouteError(res, err, "POST /api/admin/instances");
    }
  });

  router.post(
    "/api/admin/instances/:instanceId/extend-ttl",
    adminAuthMiddleware,
    requireFleetPermission("fleet.ephemeral.manage"),
    async (req: FleetAuthenticatedRequest, res) => {
      try {
        const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
        const body = (req.body || {}) as { additionalHours?: unknown };
        const additionalHours = Number(body.additionalHours ?? 4);
        const instance = await requireEngine().extendEphemeralTtl(
          instanceId,
          additionalHours,
          req.adminUser!.email
        );
        res.json({ success: true, instance });
      } catch (err) {
        sendControlRouteError(res, err, "POST /api/admin/instances/:instanceId/extend-ttl");
      }
    }
  );

  router.post(
    "/api/admin/instances/:instanceId/suspend",
    adminAuthMiddleware,
    async (req: FleetAuthenticatedRequest, res) => {
      try {
        const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
        const existing = await requireRepo().getInstance(instanceId);
        if (!existing) {
          return res.status(404).json({ success: false, error: `Instans '${instanceId}' hittades inte.` });
        }
        const requiredPerm = resolveInstancePermission(existing.kind);
        if (!hasPermission(req, requiredPerm)) {
          return res.status(403).json({
            success: false,
            error: `Åtkomst nekad. Behörigheten '${requiredPerm}' krävs.`
          });
        }
        const instance = await requireEngine().suspendInstance(instanceId, req.adminUser!.email);
        res.json({ success: true, instance });
      } catch (err) {
        sendControlRouteError(res, err, "POST /api/admin/instances/:instanceId/suspend");
      }
    }
  );

  router.post(
    "/api/admin/instances/:instanceId/resume",
    adminAuthMiddleware,
    async (req: FleetAuthenticatedRequest, res) => {
      try {
        const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
        const existing = await requireRepo().getInstance(instanceId);
        if (!existing) {
          return res.status(404).json({ success: false, error: `Instans '${instanceId}' hittades inte.` });
        }
        const requiredPerm = resolveInstancePermission(existing.kind);
        if (!hasPermission(req, requiredPerm)) {
          return res.status(403).json({
            success: false,
            error: `Åtkomst nekad. Behörigheten '${requiredPerm}' krävs.`
          });
        }
        const instance = await requireEngine().resumeInstance(instanceId, req.adminUser!.email);
        res.json({ success: true, instance });
      } catch (err) {
        sendControlRouteError(res, err, "POST /api/admin/instances/:instanceId/resume");
      }
    }
  );

  router.post(
    "/api/admin/instances/:instanceId/delete-ephemeral",
    adminAuthMiddleware,
    requireFleetPermission("fleet.ephemeral.manage"),
    async (req: FleetAuthenticatedRequest, res) => {
      try {
        const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
        const instance = await requireEngine().deleteEphemeralInstance(
          instanceId,
          req.adminUser!.email
        );
        res.json({ success: true, instance });
      } catch (err) {
        sendControlRouteError(res, err, "POST /api/admin/instances/:instanceId/delete-ephemeral");
      }
    }
  );

  router.post(
    "/api/admin/instances/:instanceId/offboard",
    adminAuthMiddleware,
    requireFleetPermission("fleet.customer.manage"),
    async (req: FleetAuthenticatedRequest, res) => {
      try {
        const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
        const instance = await requireEngine().offboardCustomerInstance(
          instanceId,
          req.adminUser!.email
        );
        res.json({ success: true, instance });
      } catch (err) {
        sendControlRouteError(res, err, "POST /api/admin/instances/:instanceId/offboard");
      }
    }
  );

  router.post(
    "/api/admin/instances/:instanceId/rehydrate",
    adminAuthMiddleware,
    requireFleetPermission("fleet.customer.manage"),
    async (req: FleetAuthenticatedRequest, res) => {
      try {
        const instanceId = String(req.params.instanceId || "").trim().toLowerCase();
        const body = (req.body || {}) as { releaseSha?: unknown };
        const releaseSha =
          typeof body.releaseSha === "string" && body.releaseSha.trim()
            ? body.releaseSha.trim().toLowerCase()
            : undefined;
        const instance = await requireEngine().rehydrateCustomerInstance({
          instanceId,
          releaseSha,
          actorEmail: req.adminUser!.email
        });
        res.json({ success: true, instance });
      } catch (err) {
        sendControlRouteError(res, err, "POST /api/admin/instances/:instanceId/rehydrate");
      }
    }
  );

  router.post("/api/admin/rollouts", adminAuthMiddleware, requireFleetPermission("fleet.rollout.execute"), async (req: FleetAuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as {
        channel?: unknown;
        targetSha?: unknown;
        batchSize?: unknown;
      };
      const channel = String(body.channel || "").trim().toLowerCase();
      if (channel !== "canary" && channel !== "stable") {
        throw new FleetValidationError("channel måste vara 'canary' eller 'stable'.");
      }
      const targetSha = String(body.targetSha || "").trim().toLowerCase();
      const batchSize =
        body.batchSize !== undefined && body.batchSize !== null ? Number(body.batchSize) : undefined;
      const result = await requireEngine().rolloutChannel({
        channel,
        targetSha,
        batchSize,
        actorEmail: req.adminUser!.email
      });
      res.json(result);
    } catch (err) {
      sendControlRouteError(res, err, "POST /api/admin/rollouts");
    }
  });

  router.post("/api/admin/reap-expired", adminAuthMiddleware, requireFleetPermission("fleet.ephemeral.manage"), async (req: FleetAuthenticatedRequest, res) => {
    try {
      const result = await requireEngine().reapExpiredInstances(req.adminUser!.email);
      res.json(result);
    } catch (err) {
      sendControlRouteError(res, err, "POST /api/admin/reap-expired");
    }
  });

  // --- Internal Scheduled TTL Reaper ---
  router.post("/api/internal/reap-expired", async (req, res) => {
    try {
      const expected = (options.reaperBearerToken || "").trim();
      if (!expected) {
        return res.status(503).json({
          success: false,
          error: "REAPER_BEARER_TOKEN är inte konfigurerad."
        });
      }
      const candidate = extractBearerToken(req);
      if (!timingSafeSecretEquals(candidate, expected)) {
        return res.status(401).json({ success: false, error: "Ogiltig reaper-token." });
      }
      const result = await requireEngine().reapExpiredInstances("ttl-reaper@system");
      res.json(result);
    } catch (err) {
      sendControlRouteError(res, err, "POST /api/internal/reap-expired");
    }
  });

  return router;
}
