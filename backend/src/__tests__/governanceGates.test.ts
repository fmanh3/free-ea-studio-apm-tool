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

  it("enforces test-first two-commit discipline on enhancement PRs (#218)", async () => {
    const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-tdd-"));
    try {
      git(tmpRepo, ["init"]);
      git(tmpRepo, ["config", "user.name", "Test Utvecklare"]);
      git(tmpRepo, ["config", "user.email", "test@example.org"]);

      await fs.mkdir(path.join(tmpRepo, "src", "__tests__"), { recursive: true });
      await fs.writeFile(path.join(tmpRepo, "src", "math.js"), "exports.add = (a, b) => a + b;\n", "utf8");
      await fs.writeFile(
        path.join(tmpRepo, "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.add(1,2), 3);\n",
        "utf8"
      );
      git(tmpRepo, ["add", "."]);
      git(tmpRepo, ["commit", "-s", "-m", "chore: base"]);
      const baseSha = git(tmpRepo, ["rev-parse", "HEAD"]);

      // Commit 1: test only (expected to fail against base)
      await fs.writeFile(
        path.join(tmpRepo, "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.mul(2,3), 6);\n",
        "utf8"
      );
      git(tmpRepo, ["add", "src/__tests__/math.test.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "test: add red test for mul"]);
      const oneCommitHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      // Without enhancement label -> skipped even with 1 commit
      const skipped = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        '["bug"]',
        "--base-sha",
        baseSha,
        "--head-sha",
        oneCommitHead,
        "--test-cmd",
        "node src/__tests__/math.test.js"
      ]);
      assert.equal(skipped.code, 0);

      // Enhancement with only 1 commit -> must fail
      const oneCommitFail = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        '["enhancement"]',
        "--base-sha",
        baseSha,
        "--head-sha",
        oneCommitHead,
        "--test-cmd",
        "node src/__tests__/math.test.js"
      ]);
      assert.notEqual(oneCommitFail.code, 0, "Single-commit enhancement PR must fail test-first gate");

      // Commit 2: implementation makes test green
      await fs.writeFile(
        path.join(tmpRepo, "src", "math.js"),
        "exports.add = (a, b) => a + b;\nexports.mul = (a, b) => a * b;\n",
        "utf8"
      );
      git(tmpRepo, ["add", "src/math.js"]);
      git(tmpRepo, ["commit", "-s", "-m", "feat: implement mul"]);
      const twoCommitHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const validPass = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        '["enhancement"]',
        "--base-sha",
        baseSha,
        "--head-sha",
        twoCommitHead,
        "--test-cmd",
        "node src/__tests__/math.test.js"
      ]);
      assert.equal(validPass.code, 0, `Expected valid 2-commit test-first PR to pass:\n${validPass.stderr}`);

      // Negative check: first commit modifies production file directly -> must fail
      git(tmpRepo, ["checkout", baseSha]);
      await fs.writeFile(
        path.join(tmpRepo, "src", "math.js"),
        "exports.add = (a, b) => a + b;\nexports.mul = (a, b) => a * b;\n",
        "utf8"
      );
      await fs.writeFile(
        path.join(tmpRepo, "src", "__tests__", "math.test.js"),
        "const assert = require('assert'); const m = require('../math'); assert.strictEqual(m.mul(2,3), 6);\n",
        "utf8"
      );
      git(tmpRepo, ["add", "."]);
      git(tmpRepo, ["commit", "-s", "-m", "feat: mixed first commit"]);
      await fs.writeFile(path.join(tmpRepo, "src", "__tests__", "extra.test.js"), "/* extra */\n", "utf8");
      git(tmpRepo, ["add", "."]);
      git(tmpRepo, ["commit", "-s", "-m", "test: second commit"]);
      const mixedHead = git(tmpRepo, ["rev-parse", "HEAD"]);

      const mixedFail = await runNodeScript(TEST_FIRST_GATE, [
        "--repo",
        tmpRepo,
        "--labels-json",
        '["enhancement"]',
        "--base-sha",
        baseSha,
        "--head-sha",
        mixedHead,
        "--test-cmd",
        "node src/__tests__/math.test.js"
      ]);
      assert.notEqual(mixedFail.code, 0, "Mixed first commit (non-test files) must fail test-first gate");
    } finally {
      await fs.rm(tmpRepo, { recursive: true, force: true });
    }
  });
});
