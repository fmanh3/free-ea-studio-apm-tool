import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { createAppBundle } from "../app";
import {
  createPgliteDatabase,
  decodeSnapshotBuffer,
  seedDatabase,
  type SqlDatabase
} from "../db";

interface RecordedCommand {
  bin: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
}

interface PromotionModule {
  resolveTerraformBackendPrefix: (instanceId: string) => string;
  validatePromotionOptions: (opts: {
    instanceId?: string;
    appEnv?: string;
    imageSha?: string;
    backupGcsUri?: string;
  }) => {
    instanceId: string;
    appEnv: string;
    imageSha: string;
    statePrefix: string;
    backupGcsUri: string | null;
  };
  pollInstanceReadiness: (opts: {
    serviceUrl: string;
    expectedAppEnv: string;
    expectedInstanceId: string;
    expectedReleaseSha: string;
    maxAttempts?: number;
    retryDelayMs?: number;
  }) => Promise<{ ready: boolean; appEnv: string; instanceId: string; releaseSha: string | null }>;
  executePromotion: (opts: {
    instanceId: string;
    appEnv: string;
    imageSha: string;
    backupGcsUri?: string;
    backupDir?: string;
    terraformDir?: string;
    minInstances?: string;
    maxInstances?: string;
    sqlDb?: SqlDatabase;
    runCommand?: (
      bin: string,
      args: string[],
      cmdOpts?: { cwd?: string; env?: Record<string, string | undefined> }
    ) => string;
  }) => Promise<{
    instanceId: string;
    appEnv: string;
    imageSha: string;
    statePrefix: string;
    backupCreated: boolean;
    backupFilePath: string | null;
    backupGcsObjectUri: string | null;
    migrationsApplied: string[];
    serviceUrl: string;
  }>;
}

const VALID_SHA_A = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const VALID_SHA_B = "fedcba98765432100123456789abcdef01234567";

function loadPromoteModule(): PromotionModule {
  const req = createRequire(__filename);
  const scriptPath = path.resolve(__dirname, "../../..", "scripts", "promote-instance.cjs");
  return req(scriptPath) as PromotionModule;
}

test("validatePromotionOptions & resolveTerraformBackendPrefix enforce immutable SHAs and isolated state prefixes (#271)", () => {
  const mod = loadPromoteModule();

  assert.equal(mod.resolveTerraformBackendPrefix("dev"), "free-apm-tool");
  assert.equal(mod.resolveTerraformBackendPrefix("prod"), "free-apm-tool/prod");
  assert.equal(mod.resolveTerraformBackendPrefix("kund-nord"), "free-apm-tool/kund-nord");

  const valid = mod.validatePromotionOptions({
    instanceId: "prod",
    appEnv: "production",
    imageSha: VALID_SHA_A,
    backupGcsUri: "gs://example-tfstate/free-apm-backups/prod"
  });
  assert.equal(valid.statePrefix, "free-apm-tool/prod");

  assert.throws(
    () => mod.validatePromotionOptions({ instanceId: "prod", appEnv: "production", imageSha: "latest" }),
    /40-teckens/i
  );
  assert.throws(
    () => mod.validatePromotionOptions({ instanceId: "prod", appEnv: "production", imageSha: "ABCDEF1234" }),
    /40-teckens/i
  );
  assert.throws(
    () => mod.validatePromotionOptions({ instanceId: "dev", appEnv: "production", imageSha: VALID_SHA_A }),
    /instanceId/i
  );
  assert.throws(
    () =>
      mod.validatePromotionOptions({
        instanceId: "very-long-customer-instance-id",
        appEnv: "production",
        imageSha: VALID_SHA_A
      }),
    /instanceId/i
  );
  assert.throws(
    () =>
      mod.validatePromotionOptions({
        instanceId: "prod",
        appEnv: "production",
        imageSha: VALID_SHA_A,
        backupGcsUri: "https://not-gcs.example.org"
      }),
    /gs:\/\//i
  );
});

test("executePromotion handles first-time empty DB init -> SQL migrations -> Terraform apply -> live /readyz + /api/config check (#271)", async () => {
  const mod = loadPromoteModule();
  const sqlDb = createPgliteDatabase(new PGlite());
  const bundle = createAppBundle({
    nodeEnv: "production",
    appEnv: "production",
    instanceId: "prod",
    releaseSha: VALID_SHA_A,
    sessionSecret: "0123456789abcdef0123456789abcdef0123456789abcdef",
    sharedPassword: null,
    sqlDb,
    requireDatabase: true
  });
  const server = await new Promise<ReturnType<typeof bundle.app.listen>>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const serviceUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const calls: RecordedCommand[] = [];

    const result = await mod.executePromotion({
      instanceId: "prod",
      appEnv: "production",
      imageSha: VALID_SHA_A,
      minInstances: "0",
      maxInstances: "2",
      sqlDb,
      runCommand: (bin, args, cmdOpts) => {
        calls.push({ bin, args, cwd: cmdOpts?.cwd, env: cmdOpts?.env });
        if (bin === "terraform" && args[0] === "output") {
          return `${serviceUrl}\n`;
        }
        return "";
      }
    });

    assert.equal(result.backupCreated, false);
    assert.equal(result.migrationsApplied.length >= 3, true);
    assert.equal(result.statePrefix, "free-apm-tool/prod");
    assert.equal(result.serviceUrl, serviceUrl);

    const tfInit = calls.find(c => c.bin === "terraform" && c.args[0] === "init");
    assert.ok(tfInit, "Expected terraform init call");
    assert.equal(tfInit.args.includes("-backend-config=prefix=free-apm-tool/prod"), true);

    const tfApply = calls.find(c => c.bin === "terraform" && c.args[0] === "apply");
    assert.ok(tfApply, "Expected terraform apply call");
    assert.equal(tfApply.env?.TF_VAR_instance_id, "prod");
    assert.equal(tfApply.env?.TF_VAR_app_env, "production");
    assert.equal(tfApply.env?.TF_VAR_image_tag, VALID_SHA_A);
    assert.equal(tfApply.env?.TF_VAR_max_instances, "2");
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await sqlDb.close();
  }
});

test("executePromotion exports pre-deploy .json.gz snapshot on populated DB, uploads to GCS, and pollInstanceReadiness rejects SHA mismatch (#271)", async () => {
  const mod = loadPromoteModule();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-promote-"));
  const sqlDb = createPgliteDatabase(new PGlite());
  const bundle = createAppBundle({
    nodeEnv: "production",
    appEnv: "production",
    instanceId: "prod",
    releaseSha: VALID_SHA_B,
    sessionSecret: "0123456789abcdef0123456789abcdef0123456789abcdef",
    sharedPassword: null,
    sqlDb,
    requireDatabase: true
  });
  const server = await new Promise<ReturnType<typeof bundle.app.listen>>(resolve => {
    const s = bundle.app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const serviceUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // Initialize + seed source DB
    const { runPendingMigrations } = await import("../db");
    await runPendingMigrations(sqlDb);
    await seedDatabase(sqlDb, { appEnv: "production", allowProductionSeed: true });

    const calls: RecordedCommand[] = [];
    const result = await mod.executePromotion({
      instanceId: "prod",
      appEnv: "production",
      imageSha: VALID_SHA_B,
      backupGcsUri: "gs://example-tfstate/free-apm-backups/prod",
      backupDir: tmpDir,
      sqlDb,
      runCommand: (bin, args, cmdOpts) => {
        calls.push({ bin, args, cwd: cmdOpts?.cwd, env: cmdOpts?.env });
        if (bin === "terraform" && args[0] === "output") {
          return `${serviceUrl}\n`;
        }
        return "";
      }
    });

    assert.equal(result.backupCreated, true);
    assert.ok(result.backupFilePath && result.backupFilePath.endsWith(".json.gz"));
    const gzBytes = await fs.readFile(result.backupFilePath);
    const decoded = decodeSnapshotBuffer(gzBytes);
    assert.equal(decoded.manifest.sourceInstanceId, "prod");
    assert.equal(decoded.tables.ea_objects.length > 0, true);

    const gcsUpload = calls.find(c => c.bin === "gcloud" && c.args[0] === "storage" && c.args[1] === "cp");
    assert.ok(gcsUpload, "Expected gcloud storage cp invocation for pre-deploy snapshot");
    assert.equal(gcsUpload.args[2], result.backupFilePath);
    assert.equal(gcsUpload.args[3].startsWith("gs://example-tfstate/free-apm-backups/prod/"), true);

    // Readiness check must fail closed if the running instance serves a different SHA
    await assert.rejects(
      () =>
        mod.pollInstanceReadiness({
          serviceUrl,
          expectedAppEnv: "production",
          expectedInstanceId: "prod",
          expectedReleaseSha: VALID_SHA_A,
          maxAttempts: 2,
          retryDelayMs: 10
        }),
      /releaseSha/i
    );
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await sqlDb.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
