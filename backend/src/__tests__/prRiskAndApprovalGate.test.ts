import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SCRIPT_PATH = path.join(REPO_ROOT, "scripts", "check-pr-risk-and-approval.cjs");
const LIVE_CODEOWNERS_PATH = path.join(REPO_ROOT, ".github", "CODEOWNERS");

interface GateFixtureResult {
  targetRisk: "risk:high" | "risk:low";
  statusContext: string;
  statusState: "success" | "failure";
  statusDescription: string;
  approvedBy: string[];
  humanOwners: string[];
  nonLockfileChangedLines: number;
  changedFilesCount: number;
  reasons: string[];
}

async function runGateFixture(fixture: Record<string, unknown>, codeownersText?: string): Promise<GateFixtureResult> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "free-apm-pr-gate-"));
  try {
    const fixturePath = path.join(tmpDir, "fixture.json");
    const codeownersPath = codeownersText !== undefined
      ? path.join(tmpDir, "CODEOWNERS")
      : LIVE_CODEOWNERS_PATH;
    if (codeownersText !== undefined) {
      await fs.writeFile(codeownersPath, codeownersText, "utf8");
    }
    await fs.writeFile(fixturePath, JSON.stringify(fixture), "utf8");

    const { stdout } = await execFileAsync(process.execPath, [
      SCRIPT_PATH,
      "--fixture",
      fixturePath,
      "--codeowners",
      codeownersPath,
      "--json"
    ]);
    return JSON.parse(stdout) as GateFixtureResult;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

describe("PR Risk, Diff-Size & Human Approval Gate (#244)", () => {
  it("flags sensitive paths as risk:high and fails without human approval", async () => {
    const res = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-100",
      files: [{ filename: "shared/src/dto.ts", additions: 12, deletions: 3 }],
      currentLabels: [],
      reviews: []
    });
    assert.equal(res.targetRisk, "risk:high");
    assert.equal(res.statusContext, "Risk & Human Approval Gate");
    assert.equal(res.statusState, "failure");
    assert.deepEqual(res.approvedBy, []);

    const fleetHighRiskPaths = [
      "fleet-control/Dockerfile",
      "fleet-control/src/routes/controlRoutes.ts",
      "fleet-control/src/adapters/neonProjectAdapter.ts",
      "fleet-control/src/db/migrations/0001_fleet_init.sql"
    ];
    for (const filename of fleetHighRiskPaths) {
      const fleetRes = await runGateFixture({
        prAuthor: "fmanh3-agent",
        headSha: "sha-101",
        files: [{ filename, additions: 5, deletions: 1 }],
        currentLabels: [],
        reviews: []
      });
      assert.equal(fleetRes.targetRisk, "risk:high", `Expected '${filename}' to classify as risk:high`);
    }
  });

  it("treats >400 non-lockfile lines or >12 files as risk:high, while large package-lock.json stays risk:low", async () => {
    const largeUi = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-200",
      files: [
        { filename: "frontend/src/apm-lens/BigRefactor.tsx", additions: 310, deletions: 140 }
      ],
      currentLabels: [],
      reviews: []
    });
    assert.equal(largeUi.targetRisk, "risk:high");
    assert.equal(largeUi.nonLockfileChangedLines, 450);
    assert.equal(largeUi.statusState, "failure");

    const manyFiles = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-201",
      files: Array.from({ length: 13 }, (_, idx) => ({
        filename: `frontend/src/ea-studio/mod${idx}.ts`,
        additions: 5,
        deletions: 2
      })),
      currentLabels: [],
      reviews: []
    });
    assert.equal(manyFiles.targetRisk, "risk:high");
    assert.equal(manyFiles.changedFilesCount, 13);
    assert.equal(manyFiles.statusState, "failure");

    const lockfileBump = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-202",
      files: [
        { filename: "backend/package.json", additions: 2, deletions: 2 },
        { filename: "backend/package-lock.json", additions: 420, deletions: 310 }
      ],
      currentLabels: [],
      reviews: []
    });
    assert.equal(lockfileBump.targetRisk, "risk:low");
    assert.equal(lockfileBump.nonLockfileChangedLines, 4);
    assert.equal(lockfileBump.statusState, "success");
  });

  it("keeps risk:high sticky (raise-only) even if manually removed", async () => {
    const res = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-300",
      eventAction: "unlabeled",
      unlabeledName: "risk:high",
      files: [{ filename: "README.md", additions: 2, deletions: 0 }],
      currentLabels: [],
      reviews: []
    });
    assert.equal(res.targetRisk, "risk:high");
    assert.equal(res.statusState, "failure");
  });

  it("rejects approvals from -agent accounts, Bots, the PR author, or stale commit SHAs", async () => {
    const res = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-head",
      files: [{ filename: "backend/src/server.ts", additions: 10, deletions: 2 }],
      currentLabels: ["risk:high"],
      reviews: [
        { user: { login: "fmanh3-agent", type: "User" }, state: "APPROVED", commit_id: "sha-head" },
        { user: { login: "dependabot[bot]", type: "Bot" }, state: "APPROVED", commit_id: "sha-head" },
        { user: { login: "external-random-user", type: "User" }, state: "APPROVED", commit_id: "sha-head" },
        { user: { login: "fmanh3", type: "User" }, state: "APPROVED", commit_id: "sha-stale-old" }
      ]
    });
    assert.equal(res.statusState, "failure");
    assert.deepEqual(res.approvedBy, []);

    const selfApproved = await runGateFixture({
      prAuthor: "fmanh3",
      headSha: "sha-head",
      files: [{ filename: "backend/src/server.ts", additions: 10, deletions: 2 }],
      currentLabels: ["risk:high"],
      reviews: [
        { user: { login: "fmanh3", type: "User" }, state: "APPROVED", commit_id: "sha-head" }
      ]
    });
    assert.equal(selfApproved.statusState, "failure");
    assert.deepEqual(selfApproved.approvedBy, []);
  });

  it("passes once human CODEOWNERS reviewer approves current headSha and invalidates on CHANGES_REQUESTED", async () => {
    const approved = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-head-v2",
      files: [{ filename: "backend/src/routes/authRoutes.ts", additions: 14, deletions: 4 }],
      currentLabels: ["risk:high"],
      reviews: [
        { user: { login: "fmanh3", type: "User" }, state: "APPROVED", commit_id: "sha-head-v2" },
        { user: { login: "fmanh3", type: "User" }, state: "COMMENTED", commit_id: "sha-head-v2", body: "Ser bra ut!" }
      ]
    });
    assert.equal(approved.statusState, "success");
    assert.deepEqual(approved.approvedBy, ["fmanh3"]);

    const rejectedLater = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-head-v2",
      files: [{ filename: "backend/src/routes/authRoutes.ts", additions: 14, deletions: 4 }],
      currentLabels: ["risk:high"],
      reviews: [
        { user: { login: "fmanh3", type: "User" }, state: "APPROVED", commit_id: "sha-head-v2" },
        { user: { login: "fmanh3", type: "User" }, state: "CHANGES_REQUESTED", commit_id: "sha-head-v2" }
      ]
    });
    assert.equal(rejectedLater.statusState, "failure");
    assert.deepEqual(rejectedLater.approvedBy, []);
  });

  it("supports /approve-solo on headSha ONLY when CODEOWNERS has a single human owner", async () => {
    const soloOk = await runGateFixture(
      {
        prAuthor: "fmanh3",
        headSha: "sha-wf-1",
        files: [{ filename: ".github/workflows/pr-risk-classification.yml", additions: 20, deletions: 5 }],
        currentLabels: ["risk:high"],
        reviews: [
          {
            user: { login: "fmanh3", type: "User" },
            state: "COMMENTED",
            commit_id: "sha-wf-1",
            body: "Workflow-uppdatering granskad: /approve-solo"
          }
        ]
      },
      "* @fmanh3\n/.github/ @fmanh3\n"
    );
    assert.equal(soloOk.statusState, "success");

    const multiOwnerDenied = await runGateFixture(
      {
        prAuthor: "fmanh3",
        headSha: "sha-wf-1",
        files: [{ filename: ".github/workflows/pr-risk-classification.yml", additions: 20, deletions: 5 }],
        currentLabels: ["risk:high"],
        reviews: [
          {
            user: { login: "fmanh3", type: "User" },
            state: "COMMENTED",
            commit_id: "sha-wf-1",
            body: "/approve-solo"
          }
        ]
      },
      "* @fmanh3 @colleague\n/.github/ @fmanh3 @colleague\n"
    );
    assert.equal(multiOwnerDenied.statusState, "failure");
  });

  it("escalates skip-test-first label to sticky risk:high requiring human CODEOWNERS approval (#248)", async () => {
    const blocked = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-skip-1",
      files: [{ filename: "frontend/src/apm-lens/SmallCard.tsx", additions: 10, deletions: 2 }],
      currentLabels: ["skip-test-first"],
      reviews: []
    });
    assert.equal(blocked.targetRisk, "risk:high");
    assert.equal(blocked.statusState, "failure");
    assert.ok(blocked.reasons.some(r => r.includes("skip-test-first")));

    const approved = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-skip-1",
      files: [{ filename: "frontend/src/apm-lens/SmallCard.tsx", additions: 10, deletions: 2 }],
      currentLabels: ["skip-test-first"],
      reviews: [
        { user: { login: "fmanh3", type: "User" }, state: "APPROVED", commit_id: "sha-skip-1" }
      ]
    });
    assert.equal(approved.targetRisk, "risk:high");
    assert.equal(approved.statusState, "success");
    assert.deepEqual(approved.approvedBy, ["fmanh3"]);

    const unlabeledSticky = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-skip-1",
      eventAction: "unlabeled",
      unlabeledName: "skip-test-first",
      files: [{ filename: "frontend/src/apm-lens/SmallCard.tsx", additions: 10, deletions: 2 }],
      currentLabels: [],
      reviews: []
    });
    assert.equal(unlabeledSticky.targetRisk, "risk:high");
    assert.equal(unlabeledSticky.statusState, "failure");
  });

  it("caps GitHub commit status description at <= 140 characters even with many high-risk paths", async () => {
    const res = await runGateFixture({
      prAuthor: "fmanh3-agent",
      headSha: "sha-long",
      files: Array.from({ length: 30 }, (_, idx) => ({
        filename: `shared/src/very-long-module-directory-name/contractFile${idx}.ts`,
        additions: 20,
        deletions: 10
      })),
      currentLabels: [],
      reviews: []
    });
    assert.equal(res.targetRisk, "risk:high");
    assert.ok(res.statusDescription.length <= 140, `Expected <=140 chars, got ${res.statusDescription.length}`);
  });
});
