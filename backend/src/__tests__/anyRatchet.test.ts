import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "os";
import path from "path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts", "check-any-ratchet.cjs");
const CONFIG_PATH = path.join(REPO_ROOT, "any-baseline.json");

async function runRatchet(rootDir: string, configPath: string): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      SCRIPT_PATH,
      "--root",
      rootDir,
      "--config",
      configPath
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

describe("Explicit 'any' Ratchet Gate (#213)", () => {
  it("passes on live repository at or below the configured baseline cap", async () => {
    const res = await runRatchet(REPO_ROOT, CONFIG_PATH);
    assert.equal(res.code, 0, `Expected any ratchet to pass, got stderr:\n${res.stderr}`);
    assert.ok(res.stdout.includes("Any ratchet passed:"), `Unexpected stdout: ${res.stdout}`);
  });

  it("fails when explicit 'any' count exceeds package or total cap", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-any-ratchet-"));
    try {
      await fs.mkdir(path.join(tmpRoot, "backend", "src"), { recursive: true });
      await fs.writeFile(
        path.join(tmpRoot, "backend", "src", "sample.ts"),
        "export const leak = (x: any, y: any): any => [x, y];\n",
        "utf8"
      );
      const tmpConfig = path.join(tmpRoot, "any-baseline.json");
      await fs.writeFile(
        tmpConfig,
        JSON.stringify({
          baselineReference: 1,
          maxTotalAny: 1,
          packages: { "backend/src": 1 }
        }),
        "utf8"
      );

      const res = await runRatchet(tmpRoot, tmpConfig);
      assert.notEqual(res.code, 0, "Ratchet must fail when AnyKeyword count exceeds configured limit");
      assert.ok(res.stderr.includes("[ANY RATCHET VIOLATION]"), `Expected violation in stderr:\n${res.stderr}`);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
