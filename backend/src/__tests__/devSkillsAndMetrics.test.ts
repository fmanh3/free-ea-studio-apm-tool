import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "os";
import path from "path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_SCRIPT = path.join(REPO_ROOT, "scripts", "verify-dev-skills.cjs");
const METRICS_SCRIPT = path.join(REPO_ROOT, "scripts", "collect-agent-flow-metrics.cjs");

describe("Utvecklingsflödesskills (#222) och Agentnyckeltal (#223)", () => {
  it("verifies skills lock integrity and golden evaluation suite pass on live repository and fail on tampered SKILL.md (#222)", async () => {
    const { stdout } = await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", REPO_ROOT]);
    assert.ok(stdout.includes("Dev skills gate passed:"), `Unexpected stdout: ${stdout}`);
    assert.ok(stdout.includes("7 skills lock-verified"), `Expected all 7 skills verified: ${stdout}`);

    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-skills-"));
    try {
      const skillsDst = path.join(tmpRoot, ".github", "skills");
      await fs.cp(path.join(REPO_ROOT, ".github", "skills"), skillsDst, { recursive: true });
      await fs.appendFile(path.join(skillsDst, "write-issue", "SKILL.md"), "\n# Tampered line\n", "utf8");

      let failed = false;
      try {
        await execFileAsync(process.execPath, [SKILLS_SCRIPT, "--root", tmpRoot]);
      } catch (err: unknown) {
        failed = true;
        const stderr = (err as { stderr?: string }).stderr ?? "";
        assert.ok(stderr.includes("Checksum-avvikelse"), `Expected checksum error in:\n${stderr}`);
      }
      assert.equal(failed, true, "Tampered SKILL.md must fail skills lock gate");
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("computes reverts, issue-to-merge lead time, ready queue time, risk split and audit-findings accurately (#223)", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-metrics-"));
    try {
      const fixturePath = path.join(tmpDir, "fixture.json");
      const jsonOut = path.join(tmpDir, "out.json");
      await fs.writeFile(
        fixturePath,
        JSON.stringify({
          now: "2026-12-17T12:00:00Z",
          issues: [
            { number: 10, state: "CLOSED", createdAt: "2026-12-10T00:00:00Z", labels: [{ name: "ready" }] },
            { number: 11, state: "CLOSED", createdAt: "2026-12-12T00:00:00Z", labels: [{ name: "ready" }, { name: "audit-finding" }] },
            { number: 12, state: "OPEN", createdAt: "2026-12-15T00:00:00Z", labels: [{ name: "audit-finding" }] }
          ],
          readyEventsByIssue: {
            10: "2026-12-10T04:00:00Z",
            11: "2026-12-12T10:00:00Z"
          },
          pullRequests: [
            {
              number: 100,
              title: "feat: feature A",
              body: "Fixes #10",
              mergedAt: "2026-12-10T12:00:00Z",
              closedAt: "2026-12-10T12:00:00Z",
              labels: [{ name: "risk:low" }]
            },
            {
              number: 101,
              title: "feat: feature B",
              body: "Fixes #11",
              mergedAt: "2026-12-13T00:00:00Z",
              closedAt: "2026-12-13T00:00:00Z",
              labels: [{ name: "risk:high" }]
            },
            {
              number: 102,
              title: "Revert \"feat: feature B\"",
              body: "Rollback",
              mergedAt: "2026-12-13T02:00:00Z",
              closedAt: "2026-12-13T02:00:00Z",
              labels: [{ name: "risk:high" }]
            },
            {
              number: 103,
              title: "wip: abandoned",
              body: "",
              mergedAt: null,
              closedAt: "2026-12-14T00:00:00Z",
              labels: []
            }
          ]
        }),
        "utf8"
      );

      await execFileAsync(process.execPath, [
        METRICS_SCRIPT,
        "--fixture",
        fixturePath,
        "--days",
        "30",
        "--json",
        jsonOut
      ]);
      const result = JSON.parse(await fs.readFile(jsonOut, "utf8")) as {
        pullRequests: {
          mergedCount: number;
          closedUnmergedCount: number;
          revertCount: number;
          revertRatePct: number;
          riskHighMerged: number;
          riskLowMerged: number;
        };
        leadTimeHours: { issueToMergeSampleCount: number; issueToMergeMedian: number; readyToMergeMedian: number };
        queueToReadyHours: { sampleCount: number; median: number };
        auditFindings: { issuesTotal: number; issuesOpen: number };
      };

      assert.equal(result.pullRequests.mergedCount, 3);
      assert.equal(result.pullRequests.closedUnmergedCount, 1);
      assert.equal(result.pullRequests.revertCount, 1);
      assert.equal(result.pullRequests.revertRatePct, 33.3);
      assert.equal(result.pullRequests.riskHighMerged, 2);
      assert.equal(result.pullRequests.riskLowMerged, 1);
      assert.equal(result.leadTimeHours.issueToMergeSampleCount, 2);
      assert.equal(result.leadTimeHours.issueToMergeMedian, 18); // (12h + 24h)/2 = 18h
      assert.equal(result.leadTimeHours.readyToMergeMedian, 11); // (8h + 14h)/2 = 11h
      assert.equal(result.queueToReadyHours.sampleCount, 2);
      assert.equal(result.queueToReadyHours.median, 7); // (4h + 10h)/2 = 7h
      assert.equal(result.auditFindings.issuesTotal, 2);
      assert.equal(result.auditFindings.issuesOpen, 1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
