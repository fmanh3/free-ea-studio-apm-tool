import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "os";
import path from "path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, "../../..");
const AGENT_GATE = path.join(REPO_ROOT, "scripts", "check-agent-instructions.cjs");
const CODEOWNERS_GATE = path.join(REPO_ROOT, "scripts", "check-codeowners.cjs");
const DCO_GATE = path.join(REPO_ROOT, "scripts", "check-dco.cjs");
const TEST_FIRST_GATE = path.join(REPO_ROOT, "scripts", "check-test-first-commits.cjs");

async function runNodeScript(
  scriptPath: string,
  args: string[],
  env: Record<string, string | undefined> = {}
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [scriptPath, ...args], {
      env: { ...process.env, ...env }
    });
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

function git(repoDir: string, args: string[]): string {
  return execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8" }).trim();
}

describe("Prio:2 Styrnings- och CI-grindar (#201, #207, #218, #259)", () => {
  it("verifies AGENTS.md pointers and references pass on live repo and fail on drifted pointer or broken links (#201)", async () => {
    const live = await runNodeScript(AGENT_GATE, ["--root", REPO_ROOT]);
    assert.equal(live.code, 0, `Expected agent gate pass on live repo, got stderr:\n${live.stderr}`);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-agent-gate-"));
    try {
      await fs.mkdir(path.join(tmpDir, ".github"), { recursive: true });
      await fs.mkdir(path.join(tmpDir, "backend"), { recursive: true });
      await fs.mkdir(path.join(tmpDir, "frontend"), { recursive: true });
      await fs.mkdir(path.join(tmpDir, "shared"), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, "AGENTS.md"),
        "# AGENTS\nSe [saknad](docs/saknas.md).\n",
        "utf8"
      );
      await fs.writeFile(path.join(tmpDir, "CLAUDE.md"), "# CLAUDE\nSe [AGENTS.md](AGENTS.md).\n", "utf8");
      await fs.writeFile(
        path.join(tmpDir, "GEMINI.md"),
        "# GEMINI\n@AGENTS.md\n## Egen regel\n- Gör något eget\n",
        "utf8"
      );
      await fs.writeFile(
        path.join(tmpDir, ".github", "copilot-instructions.md"),
        "# Copilot\n@AGENTS.md\n",
        "utf8"
      );
      await fs.writeFile(path.join(tmpDir, "backend", "AGENTS.md"), "# Backend\n", "utf8");
      await fs.writeFile(path.join(tmpDir, "frontend", "AGENTS.md"), "# Frontend\n", "utf8");
      await fs.writeFile(path.join(tmpDir, "shared", "AGENTS.md"), "# Shared\n", "utf8");

      const bad = await runNodeScript(AGENT_GATE, ["--root", tmpDir]);
      assert.notEqual(bad.code, 0, "Expected failure on drifted GEMINI.md and broken Markdown link");
      assert.ok(bad.stderr.includes("GEMINI.md"), `Expected GEMINI.md error in:\n${bad.stderr}`);
      assert.ok(bad.stderr.includes("docs/saknas.md"), `Expected broken link error in:\n${bad.stderr}`);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces DCO Signed-off-by across commits or PR body and exempts bots (#207)", async () => {
    const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-dco-"));
    try {
      git(tmpRepo, ["init"]);
      git(tmpRepo, ["config", "user.name", "Test Utvecklare"]);
      git(tmpRepo, ["config", "user.email", "test@example.org"]);

      await fs.writeFile(path.join(tmpRepo, "README.md"), "base\n", "utf8");
      git(tmpRepo, ["add", "README.md"]);
      git(tmpRepo, ["commit", "-s", "-m", "chore: base"]);
      const baseSha = git(tmpRepo, ["rev-parse", "HEAD"]);

      await fs.writeFile(path.join(tmpRepo, "README.md"), "unsigned change\n", "utf8");
      git(tmpRepo, ["add", "README.md"]);
      git(tmpRepo, ["commit", "-m", "feat: missing dco"]);
      const headUnsigned = git(tmpRepo, ["rev-parse", "HEAD"]);

      const failRes = await runNodeScript(DCO_GATE, [
        "--repo",
        tmpRepo,
        "--pr-author",
        "contributor",
        "--base-sha",
        baseSha,
        "--head-sha",
        headUnsigned
      ]);
      assert.notEqual(failRes.code, 0, "Unsigned commit without PR body sign-off must fail DCO gate");

      const passByBody = await runNodeScript(DCO_GATE, [
        "--repo",
        tmpRepo,
        "--pr-author",
        "contributor",
        "--pr-body",
        "Ändring.\n\nSigned-off-by: Test Utvecklare <test@example.org>",
        "--base-sha",
        baseSha,
        "--head-sha",
        headUnsigned
      ]);
      assert.equal(passByBody.code, 0, `Expected pass with PR body DCO:\n${passByBody.stderr}`);

      const passBot = await runNodeScript(DCO_GATE, [
        "--repo",
        tmpRepo,
        "--pr-author",
        "dependabot[bot]",
        "--base-sha",
        baseSha,
        "--head-sha",
        headUnsigned
      ]);
      assert.equal(passBot.code, 0);

      git(tmpRepo, ["checkout", baseSha]);
      await fs.writeFile(path.join(tmpRepo, "README.md"), "signed change\n", "utf8");
      git(tmpRepo, ["add", "README.md"]);
      git(tmpRepo, ["commit", "-s", "-m", "feat: signed commit"]);
      const headSigned = git(tmpRepo, ["rev-parse", "HEAD"]);

      const passByCommit = await runNodeScript(DCO_GATE, [
        "--repo",
        tmpRepo,
        "--pr-author",
        "contributor",
        "--base-sha",
        baseSha,
        "--head-sha",
        headSigned
      ]);
      assert.equal(passByCommit.code, 0, `Expected pass with signed commit:\n${passByCommit.stderr}`);
    } finally {
      await fs.rm(tmpRepo, { recursive: true, force: true });
    }
  });

  it("enforces test-first two-commit discipline on production src changes regardless of labels (#218, #248)", async () => {
    const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-tdd-"));
    try {
      git(tmpRepo, ["init"]);
      git(tmpRepo, ["config", "user.name", "Test Utvecklare"]);
      git(tmpRepo, ["config", "user.email", "test@example.org"]);

      await fs.mkdir(path.join(tmpRepo, "backend", "src", "__tests__"), { recursive: true });
      await fs.mkdir(path.join(tmpRepo, "frontend", "src"), { recursive: true });
      await fs.mkdir(path.join(tmpRepo, "shared", "src"), { recursive: true });
      await fs.mkdir(path.join(tmpRepo, "docs"), { recursive: true });
      await fs.writeFile(path.join(tmpRepo, "backend", "src", "math.js"), "exports.add = (a, b) => a + b;\n", "utf8");
      await fs.writeFile(
        path.join(tmpRepo, "backend", "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.add(1,2), 3);\n",
        "utf8"
      );
      await fs.writeFile(path.join(tmpRepo, "frontend", "src", "widget.ts"), "export const v = 1;\n", "utf8");
      await fs.writeFile(path.join(tmpRepo, "shared", "src", "contract.ts"), "export type Id = string;\n", "utf8");
      await fs.writeFile(path.join(tmpRepo, "docs", "guide.md"), "# Guide\n", "utf8");
      git(tmpRepo, ["add", "."]);
      git(tmpRepo, ["commit", "-s", "-m", "chore: base"]);
      const baseSha = git(tmpRepo, ["rev-parse", "HEAD"]);

      // 1) Docs-only or test-only change without labels -> skipped and passes
      await fs.writeFile(path.join(tmpRepo, "docs", "guide.md"), "# Guide\nUpdated\n", "utf8");
      git(tmpRepo, ["add", "docs/guide.md"]);
      git(tmpRepo, ["commit", "-s", "-m", "docs: update guide"]);
      const docsOnlyHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const docsSkipped = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        "[]",
        "--base-sha",
        baseSha,
        "--head-sha",
        docsOnlyHead,
        "--test-cmd",
        "node backend/src/__tests__/math.test.js"
      ]);
      assert.equal(docsSkipped.code, 0, `Docs-only PR should skip test-first gate:\n${docsSkipped.stderr}`);

      git(tmpRepo, ["checkout", baseSha]);
      await fs.writeFile(
        path.join(tmpRepo, "backend", "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.add(2,2), 4);\n",
        "utf8"
      );
      git(tmpRepo, ["add", "backend/src/__tests__/math.test.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "test: strengthen add check"]);
      const testOnlyHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const testOnlySkipped = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        "[]",
        "--base-sha",
        baseSha,
        "--head-sha",
        testOnlyHead,
        "--test-cmd",
        "node backend/src/__tests__/math.test.js"
      ]);
      assert.equal(testOnlySkipped.code, 0, `Test-only PR should pass without 2 commits:\n${testOnlySkipped.stderr}`);

      // 2) Unlabeled single-commit production change in backend/src, frontend/src or shared/src -> MUST FAIL
      for (const [relPath, content] of [
        ["backend/src/math.js", "exports.add = (a, b) => a + b;\nexports.sub = (a, b) => a - b;\n"],
        ["frontend/src/widget.ts", "export const v = 2;\n"],
        ["shared/src/contract.ts", "export type Id = string;\nexport type Name = string;\n"]
      ]) {
        git(tmpRepo, ["checkout", baseSha]);
        await fs.writeFile(path.join(tmpRepo, relPath), content, "utf8");
        git(tmpRepo, ["add", relPath]);
        git(tmpRepo, ["commit", "-s", "-m", `feat: unlabeled single commit touching ${relPath}`]);
        const singleProdHead = git(tmpRepo, ["rev-parse", "HEAD"]);

        const singleProdFail = await runNodeScript(TEST_FIRST_GATE, [
          "--repo",
          tmpRepo,
          "--labels-json",
          "[]",
          "--base-sha",
          baseSha,
          "--head-sha",
          singleProdHead,
          "--test-cmd",
          "node backend/src/__tests__/math.test.js"
        ]);
        assert.notEqual(
          singleProdFail.code,
          0,
          `Unlabeled PR modifying production file ${relPath} in 1 commit must fail test-first gate`
        );
      }

      // 3) Explicit skip-test-first label exempts single-commit structural change & logs skip-test-first
      git(tmpRepo, ["checkout", baseSha]);
      await fs.writeFile(path.join(tmpRepo, "frontend", "src", "widget.ts"), "export const v = 3;\n", "utf8");
      git(tmpRepo, ["add", "frontend/src/widget.ts"]);
      git(tmpRepo, ["commit", "-s", "-m", "refactor: structural extract"]);
      const skipHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const exemptedPass = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        '["skip-test-first"]',
        "--base-sha",
        baseSha,
        "--head-sha",
        skipHead,
        "--test-cmd",
        "node backend/src/__tests__/math.test.js"
      ]);
      assert.equal(exemptedPass.code, 0, `Expected skip-test-first to exempt gate:\n${exemptedPass.stderr}`);
      assert.ok(
        exemptedPass.stdout.includes("skip-test-first"),
        `Expected skip-test-first mention in stdout:\n${exemptedPass.stdout}`
      );

      // 4) Unlabeled 2-commit test-first (red test first -> green prod impl) -> PASSES
      git(tmpRepo, ["checkout", baseSha]);
      await fs.writeFile(
        path.join(tmpRepo, "backend", "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.mul(2,3), 6);\n",
        "utf8"
      );
      git(tmpRepo, ["add", "backend/src/__tests__/math.test.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "test: add red test for mul"]);

      await fs.writeFile(
        path.join(tmpRepo, "backend", "src", "math.js"),
        "exports.add = (a, b) => a + b;\nexports.mul = (a, b) => a * b;\n",
        "utf8"
      );
      git(tmpRepo, ["add", "backend/src/math.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "feat: implement mul"]);
      const twoCommitHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const unlabeledValidPass = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        "[]",
        "--base-sha",
        baseSha,
        "--head-sha",
        twoCommitHead,
        "--test-cmd",
        "node backend/src/__tests__/math.test.js"
      ]);
      assert.equal(
        unlabeledValidPass.code,
        0,
        `Expected valid unlabeled 2-commit test-first PR to pass:\n${unlabeledValidPass.stderr}`
      );

      // 5) Negative check: unlabeled PR where first commit mixes production + test files -> MUST FAIL
      git(tmpRepo, ["checkout", baseSha]);
      await fs.writeFile(
        path.join(tmpRepo, "backend", "src", "math.js"),
        "exports.add = (a, b) => a + b;\nexports.mul = (a, b) => a * b;\n",
        "utf8"
      );
      await fs.writeFile(
        path.join(tmpRepo, "backend", "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.mul(2,3), 6);\n",
        "utf8"
      );
      git(tmpRepo, ["add", "backend/src/math.js", "backend/src/__tests__/math.test.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "feat: mixed first commit"]);
      await fs.writeFile(path.join(tmpRepo, "backend", "src", "__tests__", "extra.test.js"), "/* extra */\n", "utf8");
      git(tmpRepo, ["add", "backend/src/__tests__/extra.test.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "test: second commit"]);
      const mixedHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const mixedFail = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        "[]",
        "--base-sha",
        baseSha,
        "--head-sha",
        mixedHead,
        "--test-cmd",
        "node backend/src/__tests__/math.test.js"
      ]);
      assert.notEqual(mixedFail.code, 0, "Unlabeled mixed first commit (prod + test) must fail test-first gate");
    } finally {
      await fs.rm(tmpRepo, { recursive: true, force: true });
    }
  });

  it("validates domain-structured .github/CODEOWNERS paths, 7-module coverage, bot exclusion, and multi-owner threshold (#259)", async () => {
    const buildSyntheticCodeowners = (
      ownersByModule: Record<number, string>,
      options: { omitModule?: number; extraRules?: string; fallbackOwners?: string } = {}
    ): string => {
      const moduleAnchors: Array<{ num: number; title: string; paths: string[] }> = [
        {
          num: 1,
          title: "Metamodell & graf",
          paths: ["/shared/", "/backend/src/db/repos/graphRepo.ts", "/backend/src/routes/graphRoutes.ts"]
        },
        {
          num: 2,
          title: "Portfölj & livscykel",
          paths: ["/backend/src/db/repos/portfolioRepo.ts", "/backend/src/routes/stewardshipAndLifecycleRoutes.ts"]
        },
        {
          num: 3,
          title: "Förvaltning & kvalitet",
          paths: [
            "/backend/src/db/repos/governanceRepo.ts",
            "/backend/src/services/proposalsEngine.ts",
            "/backend/src/routes/governanceRoutes.ts"
          ]
        },
        {
          num: 4,
          title: "Initiativ, krav & upphandling",
          paths: [
            "/backend/src/db/repos/transformationRepo.ts",
            "/backend/src/services/transformationProposalEffects.ts",
            "/backend/src/routes/procurementRoutes.ts"
          ]
        },
        {
          num: 5,
          title: "Ritmiljö EA Studio",
          paths: [
            "/backend/src/db/repos/workspaceRepo.ts",
            "/backend/src/routes/workspaceRoutes.ts",
            "/frontend/src/ea-studio/"
          ]
        },
        {
          num: 6,
          title: "AI- och agentgränssnitt",
          paths: ["/backend/src/mcp/", "/backend/src/adapters/llmProvider.ts"]
        },
        {
          num: 7,
          title: "Plattform, säkerhet & CI/CD",
          paths: ["/backend/src/db/repos/sessionRepo.ts", "/backend/src/routes/authRoutes.ts"]
        }
      ];

      const lines: string[] = [
        "# Övergripande fallback",
        `* ${options.fallbackOwners ?? "@fmanh3"}`,
        ""
      ];
      for (const mod of moduleAnchors) {
        if (options.omitModule === mod.num) continue;
        lines.push(`# Modul ${mod.num}: ${mod.title}`);
        const owners = ownersByModule[mod.num] ?? "@fmanh3";
        for (const p of mod.paths) {
          lines.push(`${p} ${owners}`);
        }
        if (mod.num === 1 && options.extraRules) {
          lines.push(options.extraRules);
        }
        lines.push("");
      }
      return lines.join("\n");
    };

    const soloOwners = { 1: "@fmanh3", 2: "@fmanh3", 3: "@fmanh3", 4: "@fmanh3", 5: "@fmanh3", 6: "@fmanh3", 7: "@fmanh3" };
    const multiOwners = {
      1: "@fmanh3 @colleague",
      2: "@fmanh3 @colleague",
      3: "@fmanh3 @colleague",
      4: "@fmanh3 @colleague",
      5: "@fmanh3 @colleague",
      6: "@fmanh3 @colleague",
      7: "@fmanh3 @colleague"
    };

    // 1. Live repo passes in solo-owner mode with all 7 domain modules covered
    const live = await runNodeScript(CODEOWNERS_GATE, ["--root", REPO_ROOT, "--json"]);
    assert.equal(live.code, 0, `Expected CODEOWNERS gate pass on live repo, got stderr:\n${live.stderr}`);
    const liveParsed = JSON.parse(live.stdout) as {
      ok: boolean;
      mode: string;
      humanOwners: string[];
      coveredModules: number[];
    };
    assert.equal(liveParsed.ok, true);
    assert.equal(liveParsed.mode, "solo-owner");
    assert.deepEqual(liveParsed.humanOwners, ["fmanh3"]);
    assert.deepEqual(liveParsed.coveredModules, [1, 2, 3, 4, 5, 6, 7]);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-codeowners-gate-"));
    try {
      const writeAndRun = async (name: string, content: string, extraArgs: string[] = []) => {
        const filePath = path.join(tmpDir, name);
        await fs.writeFile(filePath, content, "utf8");
        return runNodeScript(CODEOWNERS_GATE, ["--root", REPO_ROOT, "--codeowners", filePath, ...extraArgs]);
      };

      // 2. Missing disk path fails
      const missingPathRes = await writeAndRun(
        "CODEOWNERS.missing-path",
        buildSyntheticCodeowners(soloOwners, {
          extraRules: "/backend/src/services/nonExistentDomainEngine.ts @fmanh3"
        })
      );
      assert.notEqual(missingPathRes.code, 0, "Missing file path in CODEOWNERS must fail");
      assert.ok(
        missingPathRes.stderr.includes("nonExistentDomainEngine.ts"),
        `Expected missing path error in stderr:\n${missingPathRes.stderr}`
      );

      // 3. Horizontal layer sweep fails
      const layerSweepRes = await writeAndRun(
        "CODEOWNERS.layer-sweep",
        buildSyntheticCodeowners(soloOwners, {
          extraRules: "/backend/src/services/ @fmanh3"
        })
      );
      assert.notEqual(layerSweepRes.code, 0, "Horizontal layer rule /backend/src/services/ must fail");
      assert.ok(
        layerSweepRes.stderr.includes("/backend/src/services/"),
        `Expected layer sweep error in stderr:\n${layerSweepRes.stderr}`
      );

      // 4. Missing domain module fails
      const missingModuleRes = await writeAndRun(
        "CODEOWNERS.missing-mod4",
        buildSyntheticCodeowners(soloOwners, { omitModule: 4 })
      );
      assert.notEqual(missingModuleRes.code, 0, "Omitting Modul 4 from CODEOWNERS must fail");
      assert.ok(
        missingModuleRes.stderr.includes("Modul 4"),
        `Expected Modul 4 coverage error in stderr:\n${missingModuleRes.stderr}`
      );

      // 5. Agent or bot handle fails
      const agentOwnerRes = await writeAndRun(
        "CODEOWNERS.agent-owner",
        buildSyntheticCodeowners({ ...soloOwners, 1: "@fmanh3 @fmanh3-agent" })
      );
      assert.notEqual(agentOwnerRes.code, 0, "-agent handle in CODEOWNERS must fail");
      assert.ok(
        agentOwnerRes.stderr.includes("fmanh3-agent"),
        `Expected fmanh3-agent rejection in stderr:\n${agentOwnerRes.stderr}`
      );

      const botOwnerRes = await writeAndRun(
        "CODEOWNERS.bot-owner",
        buildSyntheticCodeowners({ ...soloOwners, 2: "@fmanh3 @dependabot[bot]" })
      );
      assert.notEqual(botOwnerRes.code, 0, "[bot] handle in CODEOWNERS must fail");

      // 6. Multi-owner threshold (>= 2 human owners per module when >= 2 human owners exist or --require-two-owners)
      const partialMultiRes = await writeAndRun(
        "CODEOWNERS.partial-multi",
        buildSyntheticCodeowners({ ...soloOwners, 1: "@fmanh3 @colleague" })
      );
      assert.notEqual(
        partialMultiRes.code,
        0,
        "Once >= 2 human owners exist in CODEOWNERS, single-owner module rules must fail"
      );

      const forcedTwoOwnersOnSoloRes = await writeAndRun(
        "CODEOWNERS.solo-forced",
        buildSyntheticCodeowners(soloOwners),
        ["--require-two-owners"]
      );
      assert.notEqual(
        forcedTwoOwnersOnSoloRes.code,
        0,
        "--require-two-owners must fail when CODEOWNERS only has 1 human owner"
      );

      const fullMultiRes = await writeAndRun(
        "CODEOWNERS.full-multi",
        buildSyntheticCodeowners(multiOwners, { fallbackOwners: "@fmanh3 @colleague" }),
        ["--require-two-owners", "--json"]
      );
      assert.equal(fullMultiRes.code, 0, `Expected full multi-owner CODEOWNERS to pass:\n${fullMultiRes.stderr}`);
      const fullMultiParsed = JSON.parse(fullMultiRes.stdout) as { mode: string; humanOwners: string[] };
      assert.equal(fullMultiParsed.mode, "multi-owner");
      assert.deepEqual(fullMultiParsed.humanOwners, ["colleague", "fmanh3"]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
