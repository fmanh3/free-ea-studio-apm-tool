import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "os";
import path from "path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts", "check-module-boundaries.cjs");
const CONFIG_PATH = path.join(REPO_ROOT, "architecture-boundaries.json");

async function runBoundaryCheck(targetRoot: string): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      SCRIPT_PATH,
      "--root",
      targetRoot,
      "--config",
      CONFIG_PATH
    ]);
    return { code: 0, stdout, stderr };
  } catch (err: unknown) {
    const execErr = err as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof execErr.code === "number" ? execErr.code : 1,
      stdout: execErr.stdout ?? "",
      stderr: execErr.stderr ?? ""
    };
  }
}

describe("Epic: Modulgränser (#209) — CI AST Module Boundary Gate", () => {
  it("passes with zero boundary violations across the live repository", async () => {
    const res = await runBoundaryCheck(REPO_ROOT);
    assert.equal(res.code, 0, `Expected 0 boundary violations, got stderr:\n${res.stderr}`);
    assert.ok(res.stdout.includes("0 violations"), `Unexpected output: ${res.stdout}`);
  });

  it("detects cross-layer violations across shared, frontend, services, db, and routes while allowing type-only db->services imports", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-boundaries-"));
    try {
      const files: Record<string, string> = {
        "shared/src/badShared.ts": `import type { EANode } from "../../backend/src/types/coreTypes";\nexport const x: EANode | null = null;\n`,
        "frontend/src/badUi.tsx": `import { calculatePolymorphicSeams } from "../../backend/src/services/seamsEngine";\nexport const fn = calculatePolymorphicSeams;\n`,
        "backend/src/services/badService.ts": `import { createGraphRouter } from "../routes/graphRoutes";\nexport const r = createGraphRouter;\n`,
        "backend/src/routes/badRoute.ts": `import { Pool } from "pg";\nimport { createGraphRouter } from "./graphRoutes";\nexport { Pool, createGraphRouter };\n`,
        "backend/src/db/repos/badRepo.ts": `import { evaluateSealFreshness } from "../../services/sealEngine";\nexport const check = evaluateSealFreshness;\n`,
        "backend/src/db/repos/okRepo.ts": `import type { SealEvaluation } from "../../services/sealEngine";\nexport type { SealEvaluation };\n`
      };

      for (const [relPath, content] of Object.entries(files)) {
        const full = path.join(tmpRoot, relPath);
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(full, content, "utf8");
      }

      const res = await runBoundaryCheck(tmpRoot);
      assert.notEqual(res.code, 0, "Synthetic cross-layer imports must fail the boundary gate");

      const expectedRules = [
        "shared-no-outer-deps",
        "frontend-no-backend-imports",
        "backend-services-no-transport-or-adapters",
        "backend-routes-no-sibling-routes-or-raw-pg",
        "backend-db-no-transport-or-service-runtime"
      ];
      for (const ruleId of expectedRules) {
        assert.ok(res.stderr.includes(`[${ruleId}]`), `Expected violation for [${ruleId}] in:\n${res.stderr}`);
      }
      assert.equal(
        res.stderr.includes("okRepo.ts"),
        false,
        "Type-only import in db/repos from services/ must remain allowed"
      );
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("enforces per-domain repository boundaries across Modules 1-7 and forbids omnibus db barrel in services/routes (#258)", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-domain-boundaries-"));
    try {
      const files: Record<string, string> = {
        "backend/src/services/seamsEngine.ts": `import { createPortfolioRepo } from "../db/repos/portfolioRepo";\nexport { createPortfolioRepo };\n`,
        "backend/src/services/horizonEngine.ts": `import { createGovernanceRepo } from "../db/repos/governanceRepo";\nexport { createGovernanceRepo };\n`,
        "backend/src/services/proposalsEngine.ts": `import { createTransformationRepo } from "../db/repos/transformationRepo";\nimport { normalizeVendorDomain } from "./procurementEngine";\nexport { createTransformationRepo, normalizeVendorDomain };\n`,
        "backend/src/routes/initiativesAndRequirementsRoutes.ts": `import { createGovernanceRepo } from "../db/repos/governanceRepo";\nexport { createGovernanceRepo };\n`,
        "backend/src/routes/workspaceRoutes.ts": `import { createRepositories } from "../db";\nexport { createRepositories };\n`,
        "backend/src/mcp/handlers/badMcpHandler.ts": `import { createSessionRepo } from "../../db/repos/sessionRepo";\nexport { createSessionRepo };\n`,
        "backend/src/routes/authRoutes.ts": `import { createGraphRepo } from "../db/repos/graphRepo";\nexport { createGraphRepo };\n`
      };

      for (const [relPath, content] of Object.entries(files)) {
        const full = path.join(tmpRoot, relPath);
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(full, content, "utf8");
      }

      const res = await runBoundaryCheck(tmpRoot);
      assert.notEqual(res.code, 0, "Synthetic cross-domain repository imports must fail the boundary gate");

      const expectedDomainRules = [
        "domain-1-graph-repos",
        "domain-2-portfolio-repos",
        "domain-3-governance-repos",
        "domain-3-proposals-no-modul4-cycle",
        "domain-4-transformation-repos",
        "domain-5-workspace-repos",
        "domain-6-mcp-no-session-repo",
        "domain-7-platform-repos"
      ];
      for (const ruleId of expectedDomainRules) {
        assert.ok(res.stderr.includes(`[${ruleId}]`), `Expected violation for [${ruleId}] in:\n${res.stderr}`);
      }
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("enforces hexagonal boundaries for fleet-control/src and forbids core <-> fleet-control cross-imports (#283)", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-fleet-boundaries-"));
    try {
      const files: Record<string, string> = {
        "fleet-control/src/ports/badPort.ts": `import express from "express";\nexport { express };\n`,
        "fleet-control/src/db/badDb.ts": `import { createFleetEngine } from "../services/fleetEngine";\nexport { createFleetEngine };\n`,
        "fleet-control/src/adapters/badAdapter.ts": `import { createPgDatabase } from "../db/database";\nimport { createFleetEngine } from "../services/fleetEngine";\nexport { createPgDatabase, createFleetEngine };\n`,
        "fleet-control/src/services/badEngine.ts": `import { Pool } from "pg";\nimport { createNeonProjectAdapter } from "../adapters/neonProjectAdapter";\nexport { Pool, createNeonProjectAdapter };\n`,
        "fleet-control/src/routes/badRoute.ts": `import { Pool } from "pg";\nimport "../server";\nexport { Pool };\n`,
        "fleet-control/src/services/badCoreImport.ts": `import { calculatePolymorphicSeams } from "../../../backend/src/services/seamsEngine";\nexport { calculatePolymorphicSeams };\n`,
        "backend/src/services/badFleetImport.ts": `import { createFleetEngine } from "../../../fleet-control/src/services/fleetEngine";\nexport { createFleetEngine };\n`,
        "fleet-control/src/services/okEngine.ts": `import type { FleetRepo } from "../db/fleetRepo";\nexport type { FleetRepo };\n`
      };

      for (const [relPath, content] of Object.entries(files)) {
        const full = path.join(tmpRoot, relPath);
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(full, content, "utf8");
      }

      const res = await runBoundaryCheck(tmpRoot);
      assert.notEqual(res.code, 0, "Synthetic fleet-control boundary violations must fail the gate");

      const expectedRules = [
        "fleet-ports-pure",
        "fleet-db-isolated",
        "fleet-adapters-isolated",
        "fleet-services-no-transport-or-adapters",
        "fleet-routes-no-raw-pg-or-entrypoints",
        "fleet-no-core-src-coupling",
        "backend-services-no-transport-or-adapters"
      ];
      for (const ruleId of expectedRules) {
        assert.ok(res.stderr.includes(`[${ruleId}]`), `Expected violation for [${ruleId}] in:\n${res.stderr}`);
      }
      assert.equal(
        res.stderr.includes("okEngine.ts"),
        false,
        "Type-only import from fleet-control/src/services/ to db/ must remain allowed"
      );
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
