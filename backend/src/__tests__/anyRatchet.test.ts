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
const SIZE_SCRIPT_PATH = path.join(REPO_ROOT, "scripts", "check-component-size.cjs");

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
    assert.ok(res.stdout.includes('"fleet-control/src":0'), `Expected fleet-control/src in ratchet output: ${res.stdout}`);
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

  it("enforces frontend .tsx and .ts module max-lines gate (#212, #253)", async () => {
    const { stdout: okOut } = await execFileAsync(process.execPath, [SIZE_SCRIPT_PATH, "--root", REPO_ROOT]);
    assert.ok(okOut.includes("Component size check passed:"), `Unexpected output: ${okOut}`);

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-size-gate-"));
    try {
      await fs.mkdir(path.join(tmpRoot, "frontend", "src"), { recursive: true });
      await fs.writeFile(
        path.join(tmpRoot, "frontend", "src", "Oversized.tsx"),
        Array.from({ length: 820 }, (_, i) => `// line ${i + 1}`).join("\n"),
        "utf8"
      );
      let failed = false;
      try {
        await execFileAsync(process.execPath, [SIZE_SCRIPT_PATH, "--root", tmpRoot, "--max-lines", "800"]);
      } catch (err: unknown) {
        failed = true;
        const stderr = (err as { stderr?: string }).stderr ?? "";
        assert.ok(stderr.includes("[COMPONENT SIZE VIOLATION]"), `Expected violation message in:\n${stderr}`);
      }
      assert.equal(failed, true, "Oversized .tsx component must fail component size gate");
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }

    const tmpTsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-ts-size-gate-"));
    try {
      await fs.mkdir(path.join(tmpTsRoot, "frontend", "src", "ea-studio"), { recursive: true });
      await fs.writeFile(
        path.join(tmpTsRoot, "frontend", "src", "ea-studio", "OversizedHook.ts"),
        Array.from({ length: 820 }, (_, i) => `// hook line ${i + 1}`).join("\n"),
        "utf8"
      );
      let tsFailed = false;
      try {
        await execFileAsync(process.execPath, [SIZE_SCRIPT_PATH, "--root", tmpTsRoot, "--max-lines", "800"]);
      } catch (err: unknown) {
        tsFailed = true;
        const stderr = (err as { stderr?: string }).stderr ?? "";
        assert.ok(stderr.includes("[COMPONENT SIZE VIOLATION]"), `Expected .ts violation message in:\n${stderr}`);
        assert.ok(stderr.includes("OversizedHook.ts"), `Expected filename in:\n${stderr}`);
      }
      assert.equal(tsFailed, true, "Oversized .ts hook must fail component size gate");
    } finally {
      await fs.rm(tmpTsRoot, { recursive: true, force: true });
    }

    const tmpDtsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-dts-size-gate-"));
    try {
      await fs.mkdir(path.join(tmpDtsRoot, "frontend", "src"), { recursive: true });
      await fs.writeFile(
        path.join(tmpDtsRoot, "frontend", "src", "types.d.ts"),
        Array.from({ length: 820 }, (_, i) => `declare const _t${i}: number;`).join("\n"),
        "utf8"
      );
      const { stdout: dtsOut } = await execFileAsync(process.execPath, [
        SIZE_SCRIPT_PATH,
        "--root",
        tmpDtsRoot,
        "--max-lines",
        "800"
      ]);
      assert.ok(dtsOut.includes("Component size check passed:"), `Declaration .d.ts should be ignored: ${dtsOut}`);
    } finally {
      await fs.rm(tmpDtsRoot, { recursive: true, force: true });
    }
  });
});
