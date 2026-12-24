import fs from "fs";
import path from "path";
import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import type { SqlDatabase } from "./db/database";
import type { FleetRepo } from "./db/fleetRepo";
import type { DatabaseDriverType } from "./ports/fleetPorts";
import type { FleetEngine } from "./services/fleetEngine";
import type { OidcTokenVerifier } from "./adapters/oidcJwksVerifier";
import { createFleetControlRouter } from "./routes/controlRoutes";

export interface CreateFleetControlAppOptions {
  sqlDb: SqlDatabase | null;
  repo: FleetRepo | null;
  engine: FleetEngine | null;
  oidcVerifier: OidcTokenVerifier;
  adminEmails: string[];
  brokerPrivateKey: string;
  brokerIssuer?: string;
  reaperBearerToken?: string;
  sessionSecret?: string;
  defaultReleaseSha?: string;
  dbDriver?: DatabaseDriverType;
  nodeEnv?: string;
  allowedOriginsEnv?: string;
  fetchImpl?: typeof fetch;
  publicDir?: string;
  migrationsDir?: string;
  now?: () => Date;
}

export interface FleetControlAppBundle {
  app: express.Express;
  repo: FleetRepo | null;
  engine: FleetEngine | null;
}

export function resolveDefaultPublicDir(baseDir: string = __dirname): string {
  const candidates = [
    path.resolve(baseDir, "public"),
    path.resolve(baseDir, "../public"),
    path.resolve(baseDir, "../../public")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "index.html"))) {
      return candidate;
    }
  }
  return candidates[0];
}

function buildControlSecurityHeaders(nodeEnv?: string): Record<string, string> {
  const isProd = nodeEnv === "production";
  const connectSources = isProd
    ? "'self' https://accounts.google.com"
    : "'self' http://localhost:* http://127.0.0.1:* https://accounts.google.com";

  const csp = [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "img-src 'self' data: https://*.googleusercontent.com",
    `connect-src ${connectSources}`,
    "font-src 'self' data:",
    "frame-src https://accounts.google.com",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
  ].join("; ");

  return {
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  };
}

/**
 * Builds the slim Express application for free-apm-control (Admin Web App + Ed25519 SSO Broker + TTL Reaper).
 */
export function createFleetControlApp(options: CreateFleetControlAppOptions): FleetControlAppBundle {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  const publicDir = path.resolve(options.publicDir ?? resolveDefaultPublicDir());
  const allowedOrigins = new Set(
    (options.allowedOriginsEnv ?? process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean)
  );

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  const headers = buildControlSecurityHeaders(nodeEnv);
  app.use((_req, res, next) => {
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
    next();
  });

  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 600,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { success: false, error: "För många anrop mot kontrollplanet. Försök igen om en stund." }
    })
  );

  app.use(
    cors((req, callback) => {
      const origin = req.header("Origin");
      if (!origin) {
        callback(null, { origin: true });
        return;
      }
      const host = req.header("Host");
      if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
        callback(null, { origin: true });
        return;
      }
      if (nodeEnv !== "production" && (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:"))) {
        callback(null, { origin: true });
        return;
      }
      callback(null, { origin: allowedOrigins.has(origin) });
    })
  );

  app.use(express.json({ limit: "20mb" }));
  app.use(express.urlencoded({ extended: false }));

  app.use(
    createFleetControlRouter({
      sqlDb: options.sqlDb,
      repo: options.repo,
      engine: options.engine,
      oidcVerifier: options.oidcVerifier,
      adminEmails: options.adminEmails,
      brokerPrivateKey: options.brokerPrivateKey,
      brokerIssuer: options.brokerIssuer,
      reaperBearerToken: options.reaperBearerToken,
      defaultReleaseSha: options.defaultReleaseSha,
      dbDriver: options.dbDriver,
      publicDir,
      migrationsDir: options.migrationsDir,
      fetchImpl: options.fetchImpl,
      now: options.now
    })
  );

  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  return {
    app,
    repo: options.repo,
    engine: options.engine
  };
}
