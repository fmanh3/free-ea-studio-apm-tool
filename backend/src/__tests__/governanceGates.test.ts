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

describe("Prio:2 Styrnings- och CI-grindar (#201, #207, #218)", () => {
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
});
