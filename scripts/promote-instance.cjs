"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ALLOWED_APP_ENVS = new Set(["local", "development", "staging", "production"]);
const VALID_COMMIT_SHA = /^[0-9a-f]{40}$/;

function isValidInstanceId(raw) {
  if (typeof raw !== "string") return false;
  if (raw.length < 1 || raw.length > 18) return false;
  if (raw.startsWith("-") || raw.endsWith("-") || raw.includes("--")) return false;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isLowerAlphaNum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (!isLowerAlphaNum && code !== 45) {
      return false;
    }
  }
  return true;
}

function isValidGcsPrefixUri(raw) {
  if (typeof raw !== "string") return false;
  if (!raw.startsWith("gs://") || raw.length < 6 || raw.length > 256) return false;
  if (raw.includes("..")) return false;
  const rest = raw.slice(5);
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    const isAllowed =
      (ch >= "a" && ch <= "z") ||
      (ch >= "A" && ch <= "Z") ||
      (ch >= "0" && ch <= "9") ||
      ch === "." ||
      ch === "_" ||
      ch === "-" ||
      ch === "/";
    if (!isAllowed) return false;
  }
  return !rest.startsWith("/");
}

function resolveTerraformBackendPrefix(instanceId) {
  if (!isValidInstanceId(instanceId)) {
    throw new Error(`Ogiltigt instanceId '${String(instanceId)}'.`);
  }
  return instanceId === "dev" ? "free-apm-tool" : `free-apm-tool/${instanceId}`;
}

function validatePromotionOptions(options = {}) {
  const instanceId = String(options.instanceId || "").trim().toLowerCase();
  const appEnv = String(options.appEnv || "").trim().toLowerCase();
  const imageSha = String(options.imageSha || "").trim();
  const rawBackupGcsUri = String(options.backupGcsUri || "").trim();

  if (!isValidInstanceId(instanceId)) {
    throw new Error(
      `Ogiltigt instanceId '${instanceId}': måste vara 1–18 gemena tecken [a-z0-9-] (ADR 0023).`
    );
  }
  if (!ALLOWED_APP_ENVS.has(appEnv)) {
    throw new Error(
      `Ogiltig appEnv '${appEnv}': måste vara local, development, staging eller production.`
    );
  }
  if (instanceId === "dev" && appEnv === "production") {
    throw new Error("instanceId='dev' får inte kombineras med appEnv='production'.");
  }
  if (!VALID_COMMIT_SHA.test(imageSha)) {
    throw new Error(
      `Ogiltig imageSha '${imageSha}': kräver exakt 40-teckens gemen hex-commit-SHA (aldrig 'latest').`
    );
  }

  let backupGcsUri = null;
  if (rawBackupGcsUri) {
    const trimmedUri = rawBackupGcsUri.endsWith("/")
      ? rawBackupGcsUri.slice(0, -1)
      : rawBackupGcsUri;
    if (!isValidGcsPrefixUri(trimmedUri)) {
      throw new Error(`Ogiltig backupGcsUri '${rawBackupGcsUri}': måste börja med gs://<bucket>.`);
    }
    backupGcsUri = trimmedUri;
  }

  return {
    instanceId,
    appEnv,
    imageSha,
    statePrefix: resolveTerraformBackendPrefix(instanceId),
    backupGcsUri
  };
}

function defaultRunCommand(bin, args, cmdOpts = {}) {
  return execFileSync(bin, args, {
    cwd: cmdOpts.cwd,
    env: cmdOpts.env || process.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
}

function loadBackendDbModule() {
  const distPath = path.resolve(__dirname, "..", "backend", "dist", "db", "index.js");
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Byggd backend-databasmodul saknas på '${distPath}'. Kör 'npm --prefix backend run build' först.`
    );
  }
  return require(distPath);
}

function sleepMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function pollInstanceReadiness({
  serviceUrl,
  expectedAppEnv,
  expectedInstanceId,
  expectedReleaseSha,
  maxAttempts = 12,
  retryDelayMs = 2_000,
  fetchImpl = globalThis.fetch
}) {
  const parsedUrl = new URL(String(serviceUrl || "").trim());
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error(`Ogiltigt protokoll i serviceUrl: ${parsedUrl.protocol}`);
  }
  const readyzUrl = new URL("/readyz", parsedUrl).toString();
  const configUrl = new URL("/api/config", parsedUrl).toString();

  let lastError = "Okänt fel vid readiness-kontroll";
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const readyRes = await fetchImpl(readyzUrl);
      if (readyRes.status === 200) {
        const readyBody = await readyRes.json();
        const cfgRes = await fetchImpl(configUrl);
        if (cfgRes.status !== 200) {
          lastError = `/api/config svarade HTTP ${cfgRes.status}`;
        } else {
          const cfgBody = await cfgRes.json();
          if (readyBody?.ready !== true) {
            lastError = "/readyz returnerade ready !== true";
          } else if (readyBody?.appEnv !== expectedAppEnv || cfgBody?.appEnv !== expectedAppEnv) {
            lastError = `appEnv mismatch: förväntade '${expectedAppEnv}', fick '${cfgBody?.appEnv}'`;
          } else if (
            readyBody?.instanceId !== expectedInstanceId ||
            cfgBody?.instanceId !== expectedInstanceId
          ) {
            lastError = `instanceId mismatch: förväntade '${expectedInstanceId}', fick '${cfgBody?.instanceId}'`;
          } else if (
            readyBody?.releaseSha !== expectedReleaseSha ||
            cfgBody?.releaseSha !== expectedReleaseSha
          ) {
            lastError = `releaseSha mismatch: förväntade '${expectedReleaseSha}', fick '${cfgBody?.releaseSha}'`;
          } else {
            return {
              ready: true,
              appEnv: cfgBody.appEnv,
              instanceId: cfgBody.instanceId,
              releaseSha: cfgBody.releaseSha ?? null
            };
          }
        }
      } else {
        lastError = `/readyz svarade HTTP ${readyRes.status}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt < maxAttempts && retryDelayMs > 0) {
      await sleepMs(retryDelayMs);
    }
  }

  throw new Error(`Instansverifiering misslyckades efter ${maxAttempts} försök (${lastError}).`);
}

async function hasInitializedSchemaMigrations(sqlDb) {
  const regRes = await sqlDb.query("SELECT to_regclass('public.schema_migrations') AS reg");
  const reg = regRes.rows[0]?.reg;
  if (!reg) return false;
  const countRes = await sqlDb.query("SELECT COUNT(*)::int AS cnt FROM schema_migrations");
  return Number(countRes.rows[0]?.cnt ?? 0) > 0;
}

async function executePromotion(options = {}) {
  const validated = validatePromotionOptions(options);
  const runCommand = options.runCommand || defaultRunCommand;
  const terraformDir = path.resolve(
    options.terraformDir || path.resolve(__dirname, "..", "terraform")
  );
  const dbMod = loadBackendDbModule();

  const directDbUrl =
    options.databaseUrlUnpooled ||
    options.databaseUrl ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.DATABASE_URL ||
    "";
  const ownsSqlDb = !options.sqlDb;
  const sqlDb =
    options.sqlDb ||
    (directDbUrl ? dbMod.createPgDatabase({ connectionString: directDbUrl }) : null);

  if (!sqlDb) {
    throw new Error("Saknar DATABASE_URL_UNPOOLED / DATABASE_URL eller sqlDb för promotion.");
  }

  let backupCreated = false;
  let backupFilePath = null;
  let backupGcsObjectUri = null;
  let migrationsApplied = [];

  try {
    // 1. Pre-deploy portabel backup om databasen redan har ett initierat schema
    if (await hasInitializedSchemaMigrations(sqlDb)) {
      const snapshot = await dbMod.exportPortableSnapshot(sqlDb, {
        sourceInstanceId: validated.instanceId
      });
      const gzBuffer = dbMod.encodeSnapshotGzip(snapshot);
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const fileName = `backup-${validated.instanceId}-${validated.imageSha.slice(0, 7)}-${stamp}.json.gz`;
      const targetBackupDir = options.backupDir
        ? path.resolve(options.backupDir)
        : fs.mkdtempSync(path.join(os.tmpdir(), "free-apm-backup-"));
      if (options.backupDir) {
        fs.mkdirSync(targetBackupDir, { recursive: true, mode: 0o700 });
      }
      backupFilePath = path.join(targetBackupDir, fileName);
      fs.writeFileSync(backupFilePath, gzBuffer, { flag: "wx", mode: 0o600 });
      backupCreated = true;

      if (validated.backupGcsUri) {
        backupGcsObjectUri = `${validated.backupGcsUri}/${fileName}`;
        runCommand("gcloud", ["storage", "cp", backupFilePath, backupGcsObjectUri], {
          cwd: terraformDir,
          env: process.env
        });
      }
    }

    // 2. Kör SQL-migreringar före Cloud Run-trafikskifte
    const migResult = await dbMod.runPendingMigrations(sqlDb);
    migrationsApplied = Array.isArray(migResult?.appliedVersions) ? migResult.appliedVersions : [];
  } finally {
    if (ownsSqlDb) {
      await sqlDb.close();
    }
  }

  // 3. Terraform Init (isolerat prefix per instans) & Apply med känsliga variabler i env
  const tfEnv = {
    ...process.env,
    TF_VAR_instance_id: validated.instanceId,
    TF_VAR_app_env: validated.appEnv,
    TF_VAR_image_tag: validated.imageSha
  };
  if (options.minInstances !== undefined) tfEnv.TF_VAR_min_instances = String(options.minInstances);
  if (options.maxInstances !== undefined) tfEnv.TF_VAR_max_instances = String(options.maxInstances);
  if (options.gcpProjectId) tfEnv.TF_VAR_gcp_project_id = String(options.gcpProjectId);
  if (options.gcpRegion) tfEnv.TF_VAR_gcp_region = String(options.gcpRegion);
  if (options.googleClientId) tfEnv.TF_VAR_google_client_id = String(options.googleClientId);
  if (options.allowedDomains) tfEnv.TF_VAR_allowed_domains = String(options.allowedDomains);
  if (options.rootAdminEmails !== undefined) tfEnv.TF_VAR_root_admin_emails = String(options.rootAdminEmails);
  if (options.databaseUrl) tfEnv.TF_VAR_database_url = String(options.databaseUrl);
  if (options.sessionSecret) tfEnv.TF_VAR_session_secret = String(options.sessionSecret);
  if (options.appSharedPassword !== undefined) {
    tfEnv.TF_VAR_app_shared_password = String(options.appSharedPassword);
  }

  runCommand(
    "terraform",
    ["init", "-reconfigure", `-backend-config=prefix=${validated.statePrefix}`],
    { cwd: terraformDir, env: tfEnv }
  );
  runCommand("terraform", ["apply", "-auto-approve"], { cwd: terraformDir, env: tfEnv });

  const serviceUrl = String(
    runCommand("terraform", ["output", "-raw", "api_service_url"], {
      cwd: terraformDir,
      env: tfEnv
    }) || ""
  ).trim();

  // 4. Röktesta /readyz och /api/config mot ny utrullning
  await pollInstanceReadiness({
    serviceUrl,
    expectedAppEnv: validated.appEnv,
    expectedInstanceId: validated.instanceId,
    expectedReleaseSha: validated.imageSha,
    maxAttempts: options.maxAttempts,
    retryDelayMs: options.retryDelayMs,
    fetchImpl: options.fetchImpl
  });

  return {
    instanceId: validated.instanceId,
    appEnv: validated.appEnv,
    imageSha: validated.imageSha,
    statePrefix: validated.statePrefix,
    backupCreated,
    backupFilePath,
    backupGcsObjectUri,
    migrationsApplied,
    serviceUrl
  };
}

function parseCliFlags(argv) {
  const opts = {
    instanceId: process.env.INSTANCE_ID || "",
    appEnv: process.env.APP_ENV || "",
    imageSha: process.env.IMAGE_SHA || "",
    backupGcsUri: process.env.BACKUP_GCS_URI || "",
    rootAdminEmails: process.env.ROOT_ADMIN_EMAILS,
    minInstances: process.env.MIN_INSTANCES,
    maxInstances: process.env.MAX_INSTANCES
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--instance-id" && argv[i + 1]) {
      opts.instanceId = argv[i + 1];
      i += 1;
    } else if (arg === "--app-env" && argv[i + 1]) {
      opts.appEnv = argv[i + 1];
      i += 1;
    } else if (arg === "--image-sha" && argv[i + 1]) {
      opts.imageSha = argv[i + 1];
      i += 1;
    } else if (arg === "--backup-gcs-uri" && argv[i + 1]) {
      opts.backupGcsUri = argv[i + 1];
      i += 1;
    } else if (arg === "--min-instances" && argv[i + 1]) {
      opts.minInstances = argv[i + 1];
      i += 1;
    } else if (arg === "--max-instances" && argv[i + 1]) {
      opts.maxInstances = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

if (require.main === module) {
  const cliOpts = parseCliFlags(process.argv.slice(2));
  executePromotion(cliOpts)
    .then(summary => {
      console.log(
        `[PROMOTE] Instance '${summary.instanceId}' (${summary.appEnv}) updated to ${summary.imageSha.slice(0, 7)} at ${summary.serviceUrl} (backup=${summary.backupCreated}, migrations=${summary.migrationsApplied.length}).`
      );
    })
    .catch(err => {
      console.error("[PROMOTE FAILED]", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}

module.exports = {
  ALLOWED_APP_ENVS,
  executePromotion,
  isValidGcsPrefixUri,
  isValidInstanceId,
  pollInstanceReadiness,
  resolveTerraformBackendPrefix,
  validatePromotionOptions
};
