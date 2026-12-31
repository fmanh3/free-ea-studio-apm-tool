import { Router, type NextFunction, type Request, type Response } from "express";
import { type AppPermission, WS_TICKET_TTL_MS } from "../../../shared";
import type { LlmProviderMode } from "../adapters/llmProvider";
import {
  OidcVerificationError,
  createOidcJwksVerifier,
  type OidcTokenVerifier
} from "../adapters/oidcJwksVerifier";
import {
  BrokerVerificationError,
  verifyBrokerAssertion
} from "../adapters/brokerTicketVerifier";
import type { SqlDatabase } from "../db/database";
import { checkDatabaseReadiness } from "../db/migrator";
import { createSessionRepo } from "../db/repos/sessionRepo";
import {
  bootstrapRootEmailsInDb,
  evaluateIamLoginInDb,
  resolveSessionPermissionsInDb,
  syncSystemIamDefaultsInDb
} from "../services/iamEngine";
import {
  type UserSession,
  createApiRateLimiter,
  createFixedWindowRateLimiter,
  createSignedSessionToken,
  isValidMcpApiKeyHeader,
  resolveInstanceMetadata,
  resolveMcpTokenTtlMs,
  resolveSessionSecret,
  resolveSharedPassword,
  timingSafeSecretEquals,
  verifySignedSessionToken
} from "../services/securityEngine";
import { type AuthenticatedRequest, requirePermission, sendRouteError } from "./routeContext";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface AuthBundleOptions {
  nodeEnv?: string;
  appEnv?: string;
  instanceId?: string;
  releaseSha?: string;
  sessionSecret?: string;
  sharedPassword?: string | null;
  allowedDomains?: string[];
  rootAdminEmails?: string | readonly string[];
  mcpApiKey?: string;
  googleClientId?: string;
  oidcIssuer?: string;
  oidcAudience?: string;
  oidcJwksUri?: string;
  oidcVerifier?: OidcTokenVerifier;
  authBrokerUrl?: string;
  authBrokerPublicKey?: string;
  authBrokerIssuer?: string;
  llmProviderMode?: LlmProviderMode;
  sqlDb?: SqlDatabase;
  migrationsDir?: string;
  requireDb: () => SqlDatabase;
}

export interface WsSessionAuthz {
  allowed: boolean;
  canReadStudio: boolean;
  canWriteStudio: boolean;
}

export interface AuthBundle {
  publicRouter: Router;
  protectedRouter: Router;
  authMiddleware: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  verifySessionToken: (token?: string | null) => Promise<UserSession | null>;
  consumeWsTicket: (ticket?: string | null) => Promise<UserSession | null>;
  ensureIamBootstrapped: () => Promise<void>;
  resolveWsSessionAuthz: (session: UserSession) => Promise<WsSessionAuthz>;
}

/**
 * Modul 7: Plattform — Autentisering, sessionsvalidering i PostgreSQL och hälsoprobes.
 */
export function createAuthBundle(options: AuthBundleOptions): AuthBundle {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  const instanceMetadata = resolveInstanceMetadata({
    appEnv: options.appEnv ?? process.env.APP_ENV,
    instanceId: options.instanceId ?? process.env.INSTANCE_ID,
    releaseSha: options.releaseSha ?? process.env.APP_RELEASE_SHA,
    nodeEnv
  });
  const { password: APP_SHARED_PASSWORD, isGeneratedDevPassword } =
    options.sharedPassword === null
      ? { password: null, isGeneratedDevPassword: false }
      : resolveSharedPassword(
          options.sharedPassword !== undefined ? options.sharedPassword : process.env.APP_SHARED_PASSWORD,
          nodeEnv
        );

  if (isGeneratedDevPassword && APP_SHARED_PASSWORD) {
    console.log(
      `[AUTH] Local dev password generated for this run: ${APP_SHARED_PASSWORD} (set APP_SHARED_PASSWORD in .env to pin)`
    );
  }

  const { secret: SESSION_SECRET, isEphemeral: isEphemeralSessionSecret } = resolveSessionSecret(
    options.sessionSecret ?? process.env.SESSION_SECRET
  );
  if (nodeEnv === "production" && isEphemeralSessionSecret) {
    console.warn(
      "[AUTH] SESSION_SECRET is not set; using ephemeral cryptographic secret per instance. Configure SESSION_SECRET for multi-instance continuity."
    );
  }

  const ALLOWED_DOMAINS = (
    options.allowedDomains ??
    (process.env.ALLOWED_DOMAINS || "example.org")
      .split(",")
      .map(d => d.trim().toLowerCase())
      .filter(Boolean)
  ).map(d => d.trim().toLowerCase());
  const MCP_API_KEY = options.mcpApiKey !== undefined ? options.mcpApiKey : process.env.MCP_API_KEY || "";
  if (nodeEnv === "production" && MCP_API_KEY) {
    console.warn(
      "[AUTH MCP] Static MCP_API_KEY is ignored for /api/mcp in production (ADR 0022); issue short-lived tokens via POST /api/auth/mcp-token."
    );
  }
  const GOOGLE_CLIENT_ID =
    options.googleClientId !== undefined ? options.googleClientId : process.env.GOOGLE_CLIENT_ID || "";
  const oidcVerifier =
    options.oidcVerifier ??
    createOidcJwksVerifier({
      issuer: options.oidcIssuer,
      audience: options.oidcAudience ?? GOOGLE_CLIENT_ID,
      jwksUri: options.oidcJwksUri
    });

  const rawBrokerUrl = (
    options.authBrokerUrl !== undefined ? options.authBrokerUrl : process.env.AUTH_BROKER_URL || ""
  ).trim();
  const AUTH_BROKER_PUBLIC_KEY = (
    options.authBrokerPublicKey !== undefined
      ? options.authBrokerPublicKey
      : process.env.AUTH_BROKER_PUBLIC_KEY || ""
  ).trim();
  const AUTH_BROKER_ISSUER = (
    options.authBrokerIssuer !== undefined
      ? options.authBrokerIssuer
      : process.env.AUTH_BROKER_ISSUER || ""
  ).trim();

  let effectiveAuthBrokerUrl: string | null = null;
  if (rawBrokerUrl && AUTH_BROKER_PUBLIC_KEY) {
    try {
      const parsedBroker = new URL(rawBrokerUrl);
      if (parsedBroker.protocol === "https:" || parsedBroker.protocol === "http:") {
        let normalized = parsedBroker.toString();
        while (normalized.endsWith("/")) {
          normalized = normalized.slice(0, -1);
        }
        effectiveAuthBrokerUrl = normalized;
      }
    } catch {
      console.warn("[AUTH BROKER] Ignoring invalid AUTH_BROKER_URL.");
    }
  }
  const authRateLimiter = createFixedWindowRateLimiter({ windowMs: 60_000, maxAttempts: 15 });
  const configuredRootEmails =
    options.rootAdminEmails !== undefined ? options.rootAdminEmails : process.env.ROOT_ADMIN_EMAILS;
  let iamBootstrapPromise: Promise<void> | null = null;

  async function ensureIamBootstrapped(): Promise<void> {
    if (!iamBootstrapPromise) {
      const db = options.requireDb();
      const rawRoots =
        options.rootAdminEmails !== undefined ? options.rootAdminEmails : process.env.ROOT_ADMIN_EMAILS;
      const hasRoots = Array.isArray(rawRoots)
        ? rawRoots.some(r => String(r).trim().length > 0)
        : typeof rawRoots === "string" && rawRoots.trim().length > 0;
      const run = hasRoots
        ? bootstrapRootEmailsInDb(db, rawRoots).then(() => undefined)
        : syncSystemIamDefaultsInDb(db);
      iamBootstrapPromise = run.catch(err => {
        iamBootstrapPromise = null;
        throw err;
      });
    } else if (configuredRootEmails === undefined && process.env.ROOT_ADMIN_EMAILS?.trim()) {
      await iamBootstrapPromise;
      await bootstrapRootEmailsInDb(options.requireDb(), process.env.ROOT_ADMIN_EMAILS);
      return;
    }
    return iamBootstrapPromise;
  }

  async function verifySessionToken(token?: string | null): Promise<UserSession | null> {
    if (!token) return null;
    const verified = verifySignedSessionToken(token, SESSION_SECRET);
    if (!verified) return null;
    const active = await createSessionRepo(options.requireDb()).verifyActiveSession(token);
    if (!active) return null;
    return verified.scope ? { ...active, scope: verified.scope } : active;
  }

  async function consumeWsTicket(ticket?: string | null): Promise<UserSession | null> {
    if (!ticket) return null;
    return createSessionRepo(options.requireDb()).consumeWsTicket(ticket);
  }

  async function resolveWsSessionAuthz(session: UserSession): Promise<WsSessionAuthz> {
    if (session.scope === "mcp") {
      return { allowed: false, canReadStudio: false, canWriteStudio: false };
    }
    await ensureIamBootstrapped();
    const resolved = await resolveSessionPermissionsInDb(options.requireDb(), session, {
      nodeEnv,
      allowedDomains: ALLOWED_DOMAINS
    });
    if (!resolved.allowed) {
      return { allowed: false, canReadStudio: false, canWriteStudio: false };
    }
    const permSet = new Set(resolved.permissions);
    const canReadStudio = resolved.isRoot || permSet.has("studio.read");
    const canWriteStudio = resolved.isRoot || permSet.has("studio.write");
    return {
      allowed: true,
      canReadStudio,
      canWriteStudio
    };
  }

  type McpAuthCheckResult =
    | { authorized: true; user?: UserSession; permissions: AppPermission[]; isRoot: boolean; accessMode: "invite_only" | "domain_open" }
    | { authorized: false; status: 401 | 403; message: string };

  async function authorizeMcpRequest(req: Request): Promise<McpAuthCheckResult> {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const headerApiKey =
      typeof req.headers["x-mcp-api-key"] === "string" ? req.headers["x-mcp-api-key"].trim() : "";

    // Statisk MCP_API_KEY är avstängd i publik produktion (ADR 0022 Alternativ B); tillåts endast lokalt/test
    if (
      nodeEnv !== "production" &&
      isValidMcpApiKeyHeader({
        authorizationHeader: authHeader,
        mcpApiKeyHeader: headerApiKey || undefined,
        configuredMcpApiKey: MCP_API_KEY
      })
    ) {
      return {
        authorized: true,
        permissions: ["apm.read", "apm.write", "apm.mcp", "studio.read", "studio.write"],
        isRoot: false,
        accessMode: "invite_only"
      };
    }

    const session = await verifySessionToken(bearerToken);
    if (!session) {
      return {
        authorized: false,
        status: 401,
        message: "Oauktoriserad MCP-åtkomst. Ange giltig kortlivad MCP-token (POST /api/auth/mcp-token) eller aktiv sessionstoken."
      };
    }

    await ensureIamBootstrapped();
    const resolved = await resolveSessionPermissionsInDb(options.requireDb(), session, {
      nodeEnv,
      allowedDomains: ALLOWED_DOMAINS
    });
    if (!resolved.allowed) {
      return { authorized: false, status: 403, message: resolved.reason };
    }
    if (!resolved.isRoot && !resolved.permissions.includes("apm.mcp")) {
      return {
        authorized: false,
        status: 403,
        message: "Åtkomst nekad: behörigheten 'apm.mcp' krävs för MCP-åtkomst."
      };
    }
    return {
      authorized: true,
      user: session,
      permissions: resolved.permissions,
      isRoot: resolved.isRoot,
      accessMode: resolved.accessMode
    };
  }

  const publicRouter = Router();
  publicRouter.use(createApiRateLimiter());

  publicRouter.get("/livez", (_req, res) => {
    res.status(200).json({ status: "OK", probe: "livez" });
  });

  publicRouter.get("/readyz", async (_req, res) => {
    const report = await checkDatabaseReadiness(options.sqlDb, {
      migrationsDir: options.migrationsDir
    });
    res.status(report.ready ? 200 : 503).json({
      ...report,
      appEnv: instanceMetadata.appEnv,
      instanceId: instanceMetadata.instanceId,
      releaseSha: instanceMetadata.releaseSha
    });
  });

  publicRouter.get("/healthz", async (_req, res) => {
    res.status(200).json({
      status: "OK",
      probe: "livez",
      database: options.sqlDb ? "PostgreSQL configured (see /readyz)" : "No SQL DB configured"
    });
  });

  publicRouter.get("/api/config", (_req, res) => {
    res.json({
      googleClientId: GOOGLE_CLIENT_ID,
      oidcIssuer: oidcVerifier.issuer,
      oidcClientId: oidcVerifier.audience || GOOGLE_CLIENT_ID,
      llmProvider: options.llmProviderMode ?? "disabled",
      passwordLoginEnabled: Boolean(APP_SHARED_PASSWORD),
      authBrokerUrl: effectiveAuthBrokerUrl,
      appEnv: instanceMetadata.appEnv,
      instanceId: instanceMetadata.instanceId,
      releaseSha: instanceMetadata.releaseSha
    });
  });

  publicRouter.post("/api/auth/login", async (req, res) => {
    const clientIp = req.ip || "unknown";
    const rateCheck = authRateLimiter.consume(`login:${clientIp}`);
    if (!rateCheck.allowed) {
      res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error: "För många inloggningsförsök. Vänta en stund och försök igen."
      });
    }

    if (!APP_SHARED_PASSWORD) {
      return res.status(503).json({
        success: false,
        error: "Lösenordsinloggning är inte aktiverad i denna miljö. Logga in med Google SSO."
      });
    }

    const body = (req.body || {}) as { password?: unknown };
    if (typeof body.password === "string" && timingSafeSecretEquals(body.password, APP_SHARED_PASSWORD)) {
      try {
        const db = options.requireDb();
        await ensureIamBootstrapped();
        const sessionRepo = createSessionRepo(db);
        const userSession: UserSession = {
          name: "Team Medlem",
          email: "dev@example.org",
          authMethod: "dev_password"
        };
        const resolved = await resolveSessionPermissionsInDb(db, userSession, {
          nodeEnv,
          allowedDomains: ALLOWED_DOMAINS
        });
        if (!resolved.allowed) {
          return res.status(403).json({ success: false, error: resolved.reason });
        }
        const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);
        await sessionRepo.createSession(
          sessionToken,
          userSession,
          new Date(Date.now() + SESSION_TTL_MS).toISOString()
        );
        authRateLimiter.reset(`login:${clientIp}`);
        res.json({
          success: true,
          token: sessionToken,
          accessMode: resolved.accessMode,
          user: {
            ...userSession,
            isRoot: resolved.isRoot,
            permissions: resolved.permissions
          }
        });
      } catch (err: unknown) {
        sendRouteError(res, err, "POST /api/auth/login");
      }
    } else {
      res.status(401).json({ success: false, error: "Felaktigt lösenord." });
    }
  });

  async function handleOidcTokenLogin(req: Request, res: Response, routeLabel: string): Promise<void> {
    const clientIp = req.ip || "unknown";
    const rateCheck = authRateLimiter.consume(`oidc:${clientIp}`);
    if (!rateCheck.allowed) {
      res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        success: false,
        error: "För många autentiseringsförsök. Vänta en stund och försök igen."
      });
      return;
    }

    const body = (req.body || {}) as { idToken?: unknown; id_token?: unknown };
    const rawIdToken = typeof body.idToken === "string" && body.idToken.trim()
      ? body.idToken
      : typeof body.id_token === "string" && body.id_token.trim()
      ? body.id_token
      : "";
    if (!rawIdToken) {
      res.status(400).json({ success: false, error: "idToken / id_token saknas." });
      return;
    }

    try {
      const claims = await oidcVerifier.verifyIdToken(rawIdToken);
      const email = claims.email;
      const db = options.requireDb();
      await ensureIamBootstrapped();
      const iamDecision = await evaluateIamLoginInDb(db, {
        email,
        displayName: claims.name || null,
        allowedDomains: ALLOWED_DOMAINS
      });
      if (!iamDecision.allowed) {
        res.status(iamDecision.status).json({
          success: false,
          error: iamDecision.reason,
          accessMode: iamDecision.accessMode
        });
        return;
      }

      const sessionRepo = createSessionRepo(db);
      const userSession: UserSession = {
        name: claims.name || iamDecision.user.displayName || "Namnlös användare",
        email: iamDecision.user.email,
        authMethod: "oidc",
        picture: claims.picture
      };
      const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);
      await sessionRepo.createSession(
        sessionToken,
        userSession,
        new Date(Date.now() + SESSION_TTL_MS).toISOString()
      );

      authRateLimiter.reset(`oidc:${clientIp}`);
      const safeEmail = iamDecision.user.email.replace(/[\r\n]/g, " ");
      const safeName = userSession.name.replace(/[\r\n]/g, " ");
      console.log("[AUTH OIDC] Successful SSO login:", { email: safeEmail, name: safeName });

      res.json({
        success: true,
        token: sessionToken,
        accessMode: iamDecision.accessMode,
        user: {
          ...userSession,
          isRoot: iamDecision.user.isRoot,
          permissions: iamDecision.permissions
        }
      });
    } catch (err: unknown) {
      if (err instanceof OidcVerificationError) {
        res.status(err.statusCode).json({ success: false, error: err.message });
        return;
      }
      sendRouteError(res, err, routeLabel);
    }
  }

  publicRouter.post("/api/auth/oidc", (req, res) => {
    void handleOidcTokenLogin(req, res, "POST /api/auth/oidc");
  });

  publicRouter.post("/api/auth/google", (req, res) => {
    void handleOidcTokenLogin(req, res, "POST /api/auth/google");
  });

  publicRouter.post("/api/auth/broker-exchange", async (req, res) => {
    const clientIp = req.ip || "unknown";
    const rateCheck = authRateLimiter.consume(`broker:${clientIp}`);
    if (!rateCheck.allowed) {
      res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error: "För många SSO-försök. Vänta en stund och försök igen."
      });
    }

    if (!AUTH_BROKER_PUBLIC_KEY) {
      return res.status(503).json({
        success: false,
        error: "Central SSO-broker är inte konfigurerad för denna instans."
      });
    }

    const body = (req.body || {}) as { ticket?: unknown; brokerTicket?: unknown };
    const rawTicket =
      typeof body.ticket === "string" && body.ticket.trim()
        ? body.ticket.trim()
        : typeof body.brokerTicket === "string" && body.brokerTicket.trim()
        ? body.brokerTicket.trim()
        : "";
    if (!rawTicket) {
      return res.status(400).json({ success: false, error: "SSO-biljett saknas." });
    }

    try {
      const claims = verifyBrokerAssertion(rawTicket, {
        publicKey: AUTH_BROKER_PUBLIC_KEY,
        expectedAudience: instanceMetadata.instanceId,
        expectedIssuer: AUTH_BROKER_ISSUER || undefined
      });

      const db = options.requireDb();
      await ensureIamBootstrapped();
      const sessionRepo = createSessionRepo(db);
      const consumed = await sessionRepo.consumeBrokerNonce(
        claims.jti,
        new Date(claims.exp * 1000).toISOString()
      );
      if (!consumed) {
        return res.status(401).json({
          success: false,
          error: "SSO-biljetten har redan förbrukats eller är ogiltig."
        });
      }

      const iamDecision = await evaluateIamLoginInDb(db, {
        email: claims.email,
        displayName: claims.name || null,
        allowedDomains: ALLOWED_DOMAINS
      });
      if (!iamDecision.allowed) {
        return res.status(iamDecision.status).json({
          success: false,
          error: iamDecision.reason,
          accessMode: iamDecision.accessMode
        });
      }

      const userSession: UserSession = {
        name: claims.name || iamDecision.user.displayName || "Namnlös användare",
        email: iamDecision.user.email,
        authMethod: "oidc",
        picture: claims.picture
      };
      const sessionToken = createSignedSessionToken(userSession, SESSION_SECRET);
      await sessionRepo.createSession(
        sessionToken,
        userSession,
        new Date(Date.now() + SESSION_TTL_MS).toISOString()
      );

      authRateLimiter.reset(`broker:${clientIp}`);
      const safeEmail = iamDecision.user.email.replace(/[\r\n]/g, " ");
      const safeName = userSession.name.replace(/[\r\n]/g, " ");
      console.log("[AUTH BROKER] Successful SSO exchange:", {
        email: safeEmail,
        name: safeName,
        instanceId: instanceMetadata.instanceId
      });

      return res.json({
        success: true,
        token: sessionToken,
        accessMode: iamDecision.accessMode,
        user: {
          ...userSession,
          isRoot: iamDecision.user.isRoot,
          permissions: iamDecision.permissions
        }
      });
    } catch (err: unknown) {
      if (err instanceof BrokerVerificationError) {
        return res.status(err.statusCode).json({ success: false, error: err.message });
      }
      sendRouteError(res, err, "POST /api/auth/broker-exchange");
    }
  });

  const authMiddleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (
      req.path === "/healthz" ||
      req.path === "/livez" ||
      req.path === "/readyz" ||
      req.path === "/api/auth/login" ||
      req.path === "/api/auth/oidc" ||
      req.path === "/api/auth/google" ||
      req.path === "/api/auth/broker-exchange" ||
      req.path === "/api/config" ||
      (req.path === "/api/mcp" && req.method === "GET") ||
      !req.path.startsWith("/api/")
    ) {
      next();
      return;
    }

    try {
      if (req.path.startsWith("/api/mcp")) {
        const clientIp = req.ip || "unknown";
        const mcpAuth = await authorizeMcpRequest(req);
        if (mcpAuth.authorized) {
          authRateLimiter.reset(`mcp:${clientIp}`);
          const authReq = req as AuthenticatedRequest;
          if (mcpAuth.user) authReq.user = mcpAuth.user;
          authReq.authz = {
            permissions: new Set(mcpAuth.permissions),
            permissionsList: mcpAuth.permissions,
            isRoot: mcpAuth.isRoot,
            accessMode: mcpAuth.accessMode
          };
          next();
          return;
        }
        if (mcpAuth.status === 403) {
          res.status(403).json({
            jsonrpc: "2.0",
            id: (req.body as { id?: unknown } | undefined)?.id ?? null,
            error: {
              code: -32003,
              message: mcpAuth.message,
              data: { statusCode: 403 }
            }
          });
          return;
        }
        const rateCheck = authRateLimiter.consume(`mcp:${clientIp}`);
        if (!rateCheck.allowed) {
          res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
          res.status(429).json({
            jsonrpc: "2.0",
            id: (req.body as { id?: unknown } | undefined)?.id ?? null,
            error: {
              code: -32001,
              message: "För många misslyckade autentiseringsförsök mot MCP. Vänta en stund och försök igen."
            }
          });
          return;
        }
        console.warn("[AUTH FAIL MCP] Unauthorized MCP request.");
        res.status(401).json({
          jsonrpc: "2.0",
          id: (req.body as { id?: unknown } | undefined)?.id ?? null,
          error: {
            code: -32001,
            message: mcpAuth.message
          }
        });
        return;
      }

      const authHeader = req.headers.authorization;
      const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : undefined;
      const session = await verifySessionToken(token);

      if (
        !session &&
        isValidMcpApiKeyHeader({
          authorizationHeader: authHeader,
          mcpApiKeyHeader: typeof req.headers["x-mcp-api-key"] === "string" ? req.headers["x-mcp-api-key"] : undefined,
          configuredMcpApiKey: MCP_API_KEY
        })
      ) {
        res.status(403).json({
          success: false,
          error: "Maskinnyckel (MCP_API_KEY) har endast åtkomst till /api/mcp och får inte anropa mänskliga API- eller beslutsendpoints (ADR 0009)."
        });
        return;
      }

      if (session) {
        if (req.path === "/api/auth/logout" && req.method === "POST") {
          (req as AuthenticatedRequest).user = session;
          next();
          return;
        }
        if (session.scope === "mcp") {
          res.status(403).json({
            success: false,
            error: "Kortlivad MCP-token har endast åtkomst till /api/mcp och får inte anropa mänskliga API- eller beslutsendpoints (ADR 0009, ADR 0022)."
          });
          return;
        }
        await ensureIamBootstrapped();
        const resolved = await resolveSessionPermissionsInDb(options.requireDb(), session, {
          nodeEnv,
          allowedDomains: ALLOWED_DOMAINS
        });
        if (!resolved.allowed) {
          res.status(403).json({ success: false, error: resolved.reason });
          return;
        }
        const authReq = req as AuthenticatedRequest;
        authReq.user = session;
        authReq.authz = {
          permissions: new Set(resolved.permissions),
          permissionsList: resolved.permissions,
          isRoot: resolved.isRoot,
          accessMode: resolved.accessMode
        };
        next();
      } else {
        console.warn("[AUTH FAIL] Unauthorized API request.");
        res.status(401).json({ success: false, error: "Oauktoriserad. Vänligen logga in." });
      }
    } catch (err: unknown) {
      sendRouteError(res, err, "authMiddleware");
    }
  };

  const protectedRouter = Router();
  protectedRouter.use(createApiRateLimiter());

  protectedRouter.get("/api/auth/me", (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const currentUser = authReq.user;
    const authz = authReq.authz;
    if (!currentUser || !authz) {
      return res.status(401).json({ success: false, error: "Oauktoriserad. Vänligen logga in." });
    }
    return res.json({
      success: true,
      accessMode: authz.accessMode,
      user: {
        name: currentUser.name,
        email: currentUser.email,
        picture: currentUser.picture,
        authMethod: currentUser.authMethod,
        isRoot: authz.isRoot,
        permissions: authz.permissionsList
      }
    });
  });

  protectedRouter.post("/api/auth/mcp-token", requirePermission("apm.mcp"), async (req, res) => {
    try {
      const currentUser = (req as AuthenticatedRequest).user;
      if (!currentUser || currentUser.scope === "mcp") {
        return res.status(403).json({
          success: false,
          error: "Endast en fullvärdig användarsession kan utfärda en kortlivad MCP-token (ADR 0022)."
        });
      }

      const body = (req.body || {}) as { ttlMinutes?: unknown };
      const ttlMs = resolveMcpTokenTtlMs(body.ttlMinutes);
      if (ttlMs === null) {
        return res.status(400).json({
          success: false,
          error: "ttlMinutes måste vara ett tal mellan 5 och 120 minuter."
        });
      }

      const mcpSession: UserSession = {
        name: currentUser.name,
        email: currentUser.email,
        authMethod: currentUser.authMethod,
        scope: "mcp",
        picture: currentUser.picture
      };
      const mcpToken = createSignedSessionToken(mcpSession, SESSION_SECRET, ttlMs);
      await createSessionRepo(options.requireDb()).createSession(
        mcpToken,
        mcpSession,
        new Date(Date.now() + ttlMs).toISOString()
      );

      res.json({
        success: true,
        token: mcpToken,
        scope: "mcp",
        expiresInSeconds: Math.round(ttlMs / 1000),
        endpoint: "/api/mcp"
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/auth/mcp-token");
    }
  });

  protectedRouter.post("/api/auth/ws-ticket", requirePermission("studio.read"), async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ success: false, error: "Autentiseringstoken saknas." });
      }
      const issued = await createSessionRepo(options.requireDb()).issueWsTicket(token, WS_TICKET_TTL_MS);
      if (!issued) {
        return res.status(401).json({ success: false, error: "Ogiltig eller återkallad session." });
      }
      res.json(issued);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/auth/ws-ticket");
    }
  });

  protectedRouter.post("/api/auth/logout", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        return res.status(401).json({ success: false, error: "Autentiseringstoken saknas." });
      }
      const revoked = await createSessionRepo(options.requireDb()).revokeSession(token);
      res.json({ success: true, status: "logged_out", revoked });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/auth/logout");
    }
  });

  return {
    publicRouter,
    protectedRouter,
    authMiddleware,
    verifySessionToken,
    consumeWsTicket,
    ensureIamBootstrapped,
    resolveWsSessionAuthz
  };
}
