import fs from "fs/promises";
import path from "path";
import type { FleetEngine } from "./services/fleetEngine";
import type { InstanceKind, ReleaseChannel, SeedMode } from "./ports/fleetPorts";

export interface FleetCliDeps {
  engine: FleetEngine;
  defaultActorEmail?: string;
  defaultReleaseSha?: string;
}

export interface FleetCliOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function parseFlags(args: string[]): { positional: string[]; flags: Map<string, string | boolean> } {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx > 2) {
        flags.set(token.slice(2, eqIdx), token.slice(eqIdx + 1));
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags.set(key, next);
          i += 1;
        } else {
          flags.set(key, true);
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function getStringFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
  const val = flags.get(key);
  return typeof val === "string" ? val : undefined;
}

function getBoolFlag(flags: Map<string, string | boolean>, key: string): boolean {
  return flags.get(key) === true || flags.get(key) === "true";
}

function printUsage(): string {
  return [
    "Användning: npm --prefix fleet-control run fleet -- <kommando> [flaggor]",
    "Kommandon:",
    "  create        --id <ephem-x|cust-x> --kind <ephemeral|customer> --name <namn> --domains <example.org> [--root-email <epost>] [--sha <40-hex>] [--ttl <timmar>] [--channel <pinned|canary|stable>] [--seed <empty|sample-landscape|archive-snapshot>] [--snapshot <fil.json.gz>] [--test-password]",
    "  list          [--kind <ephemeral|customer>] [--status <...>] [--channel <...>] [--json]",
    "  rollout       --channel <canary|stable> --sha <40-hex> [--batch <n>] [--json]",
    "  extend-ttl    --id <ephem-x> [--hours <n>] [--json]",
    "  suspend       --id <id> [--json]",
    "  resume        --id <id> [--json]",
    "  delete        --id <ephem-x> [--json]",
    "  offboard      --id <cust-x> [--json]",
    "  rehydrate     --id <cust-x> [--sha <40-hex>] [--json]",
    "  reap-expired  [--json]"
  ].join("\n");
}

/**
 * Executes Fleet CLI commands cleanly against an injected FleetEngine without printing secrets.
 */
export async function runFleetCli(argv: string[], deps: FleetCliDeps): Promise<FleetCliOutput> {
  const { positional, flags } = parseFlags(argv);
  const cmd = (positional[0] || "").trim().toLowerCase();
  const asJson = getBoolFlag(flags, "json");
  const actorEmail =
    getStringFlag(flags, "actor") || deps.defaultActorEmail || "cli@example.org";

  if (!cmd || cmd === "help" || getBoolFlag(flags, "help")) {
    return { exitCode: 0, stdout: `${printUsage()}\n`, stderr: "" };
  }

  try {
    if (cmd === "create") {
      const id = getStringFlag(flags, "id") || "";
      const kindRaw = (getStringFlag(flags, "kind") || "").trim().toLowerCase();
      if (kindRaw !== "ephemeral" && kindRaw !== "customer") {
        return { exitCode: 1, stdout: "", stderr: "Fel: --kind måste vara 'ephemeral' eller 'customer'.\n" };
      }
      const kind: InstanceKind = kindRaw;
      const displayName = getStringFlag(flags, "name") || id;
      const domainsRaw = getStringFlag(flags, "domains") || "";
      const allowedDomains = domainsRaw
        .split(",")
        .map(d => d.trim().toLowerCase())
        .filter(Boolean);
      const releaseSha =
        getStringFlag(flags, "sha") || deps.defaultReleaseSha || process.env.FLEET_DEFAULT_RELEASE_SHA || "";
      const channelRaw = getStringFlag(flags, "channel") as ReleaseChannel | undefined;
      const ttlStr = getStringFlag(flags, "ttl");
      const ttlHours = ttlStr !== undefined ? Number(ttlStr) : undefined;
      const seedRaw = (getStringFlag(flags, "seed") || "empty") as SeedMode;
      const snapshotPath = getStringFlag(flags, "snapshot");
      const snapshotGzBuffer = snapshotPath
        ? await fs.readFile(path.resolve(snapshotPath))
        : undefined;

      const rootAdminEmail = getStringFlag(flags, "root-email");

      const result = await deps.engine.provisionInstance({
        instanceId: id,
        kind,
        displayName,
        allowedDomains,
        releaseSha,
        releaseChannel: channelRaw,
        ttlHours,
        seedMode: seedRaw,
        snapshotGzBuffer,
        enableTestPassword: getBoolFlag(flags, "test-password"),
        actorEmail,
        rootAdminEmail
      });

      const payload = {
        instanceId: result.instance.instanceId,
        kind: result.instance.kind,
        status: result.instance.status,
        serviceUrl: result.instance.serviceUrl,
        releaseSha: result.instance.currentReleaseSha,
        expiresAt: result.instance.expiresAt,
        rootAdminEmail: result.rootAdminEmail,
        ...(result.generatedTestPassword
          ? { generatedTestPassword: result.generatedTestPassword }
          : {})
      };
      return {
        exitCode: 0,
        stdout: asJson
          ? `${JSON.stringify(payload, null, 2)}\n`
          : `Skapade ${payload.instanceId} (${payload.status}) → ${payload.serviceUrl}\n`,
        stderr: ""
      };
    }

    if (cmd === "list") {
      const kindFilter = getStringFlag(flags, "kind");
      const statusFilter = getStringFlag(flags, "status");
      const channelFilter = getStringFlag(flags, "channel");
      const all = await deps.engine.listInstances();
      const filtered = all.filter(item => {
        if (kindFilter && item.kind !== kindFilter) return false;
        if (statusFilter && item.status !== statusFilter) return false;
        if (channelFilter && item.releaseChannel !== channelFilter) return false;
        return true;
      });
      if (asJson) {
        return { exitCode: 0, stdout: `${JSON.stringify(filtered, null, 2)}\n`, stderr: "" };
      }
      const lines = filtered.map(
        i => `${i.instanceId}\t${i.kind}\t${i.status}\t${i.currentReleaseSha.slice(0, 7)}\t${i.serviceUrl || "-"}`
      );
      return { exitCode: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
    }

    if (cmd === "rollout") {
      const channelRaw = (getStringFlag(flags, "channel") || "").trim().toLowerCase();
      if (channelRaw !== "canary" && channelRaw !== "stable") {
        return { exitCode: 1, stdout: "", stderr: "Fel: --channel måste vara 'canary' eller 'stable'.\n" };
      }
      const targetSha = getStringFlag(flags, "sha") || "";
      const batchStr = getStringFlag(flags, "batch");
      const result = await deps.engine.rolloutChannel({
        channel: channelRaw,
        targetSha,
        batchSize: batchStr ? Number(batchStr) : undefined,
        actorEmail
      });
      return {
        exitCode: 0,
        stdout: asJson
          ? `${JSON.stringify(result, null, 2)}\n`
          : `Rollout ${result.channel}: uppdaterade=${result.updated.length}, återställda=${result.rolledBack.length}\n`,
        stderr: ""
      };
    }

    if (cmd === "extend-ttl") {
      const id = getStringFlag(flags, "id") || "";
      const hours = Number(getStringFlag(flags, "hours") || "4");
      const inst = await deps.engine.extendEphemeralTtl(id, hours, actorEmail);
      return {
        exitCode: 0,
        stdout: asJson ? `${JSON.stringify(inst, null, 2)}\n` : `TTL förlängd till ${inst.expiresAt}\n`,
        stderr: ""
      };
    }

    if (cmd === "suspend") {
      const id = getStringFlag(flags, "id") || "";
      const inst = await deps.engine.suspendInstance(id, actorEmail);
      return {
        exitCode: 0,
        stdout: asJson ? `${JSON.stringify(inst, null, 2)}\n` : `Pausade ${inst.instanceId}\n`,
        stderr: ""
      };
    }

    if (cmd === "resume") {
      const id = getStringFlag(flags, "id") || "";
      const inst = await deps.engine.resumeInstance(id, actorEmail);
      return {
        exitCode: 0,
        stdout: asJson ? `${JSON.stringify(inst, null, 2)}\n` : `Återupptog ${inst.instanceId}\n`,
        stderr: ""
      };
    }

    if (cmd === "delete") {
      const id = getStringFlag(flags, "id") || "";
      const inst = await deps.engine.deleteEphemeralInstance(id, actorEmail);
      return {
        exitCode: 0,
        stdout: asJson ? `${JSON.stringify(inst, null, 2)}\n` : `Raderade throwaway-miljö ${inst.instanceId}\n`,
        stderr: ""
      };
    }

    if (cmd === "offboard") {
      const id = getStringFlag(flags, "id") || "";
      const inst = await deps.engine.offboardCustomerInstance(id, actorEmail);
      return {
        exitCode: 0,
        stdout: asJson
          ? `${JSON.stringify(inst, null, 2)}\n`
          : `Avvecklade ${inst.instanceId} → arkiv ${inst.archiveGcsUri}\n`,
        stderr: ""
      };
    }

    if (cmd === "rehydrate") {
      const id = getStringFlag(flags, "id") || "";
      const releaseSha = getStringFlag(flags, "sha");
      const inst = await deps.engine.rehydrateCustomerInstance({
        instanceId: id,
        releaseSha,
        actorEmail
      });
      return {
        exitCode: 0,
        stdout: asJson
          ? `${JSON.stringify(inst, null, 2)}\n`
          : `Återöppnade ${inst.instanceId} → ${inst.serviceUrl}\n`,
        stderr: ""
      };
    }

    if (cmd === "reap-expired") {
      const result = await deps.engine.reapExpiredInstances(actorEmail);
      return {
        exitCode: 0,
        stdout: asJson
          ? `${JSON.stringify(result, null, 2)}\n`
          : `TTL-städning klar: ${result.cleanedInstanceIds.length} städade, ${result.failed.length} fel\n`,
        stderr: ""
      };
    }

    return {
      exitCode: 1,
      stdout: "",
      stderr: `Okänt kommando '${cmd}'.\n${printUsage()}\n`
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { exitCode: 1, stdout: "", stderr: `Fel: ${msg}\n` };
  }
}

async function main(): Promise<void> {
  const { createFleetRuntimeFromEnv } = await import("./runtimeFactory");
  const runtime = await createFleetRuntimeFromEnv();
  if (!runtime.engine || !runtime.sqlDb) {
    console.error("Fel: CONTROL_DATABASE_URL / DATABASE_URL måste vara konfigurerad för Fleet CLI.");
    process.exit(1);
  }
  try {
    const res = await runFleetCli(process.argv.slice(2), {
      engine: runtime.engine,
      defaultActorEmail: process.env.FLEET_CLI_ACTOR || "cli@example.org",
      defaultReleaseSha: process.env.FLEET_DEFAULT_RELEASE_SHA
    });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    process.exitCode = res.exitCode;
  } finally {
    await runtime.sqlDb.close();
  }
}

if (require.main === module) {
  void main();
}
