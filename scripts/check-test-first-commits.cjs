"use strict";

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const PROD_SRC_PREFIXES = ["backend/src/", "frontend/src/", "shared/src/", "fleet-control/src/"];
const EXEMPT_LABEL = "skip-test-first";

function isTestFilePath(relPath) {
  const normalized = String(relPath).replace(/\\/g, "/");
  return (
    /(?:^|\/)(?:__tests__|tests)\//.test(normalized) ||
    /\.(?:test|spec)\.(?:ts|tsx|js|mjs|cjs)$/.test(normalized)
  );
}

function isProductionSourcePath(relPath) {
  const normalized = String(relPath).replace(/\\/g, "/").replace(/^\.\//, "");
  if (isTestFilePath(normalized)) return false;
  return PROD_SRC_PREFIXES.some(prefix => normalized.startsWith(prefix));
}

function listRangeChangedFiles(repoDir, baseSha, headSha) {
  const raw = execFileSync(
    "git",
    ["-C", repoDir, "diff", "--name-only", "-z", `${baseSha}..${headSha}`],
    { encoding: "utf8" }
  );
  return raw.split("\0").map(s => s.trim()).filter(Boolean);
}

function parseDiffStatus(repoDir, commitSha) {
  const raw = execFileSync(
    "git",
    ["-C", repoDir, "diff-tree", "--no-commit-id", "--name-status", "-r", "-z", commitSha],
    { encoding: "utf8" }
  );
  const tokens = raw.split("\0").filter(Boolean);
  const changes = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const status = tokens[i];
    if (status.startsWith("R") || status.startsWith("C")) {
      const oldPath = tokens[i + 1];
      const newPath = tokens[i + 2];
      i += 2;
      changes.push({ status: status[0], oldPath, filePath: newPath });
    } else {
      const filePath = tokens[i + 1];
      i += 1;
      changes.push({ status: status[0], filePath });
    }
  }
  return changes;
}

function symlinkIfExists(srcDir, dstDir) {
  if (fs.existsSync(srcDir) && fs.existsSync(path.dirname(dstDir)) && !fs.existsSync(dstDir)) {
    fs.symlinkSync(srcDir, dstDir, "dir");
  }
}

function runRedCheckInWorktree(repoDir, baseSha, firstCommit, changes, customTestCmd) {
  const tmpParent = fs.mkdtempSync(path.join(os.tmpdir(), "test-first-wt-"));
  const worktreeDir = path.join(tmpParent, "wt");

  try {
    execFileSync("git", ["-C", repoDir, "worktree", "add", "--detach", worktreeDir, baseSha], {
      stdio: ["ignore", "pipe", "pipe"]
    });

    for (const ch of changes) {
      if (ch.status === "D") {
        fs.rmSync(path.join(worktreeDir, ch.filePath), { force: true });
      } else {
        if (ch.oldPath) {
          fs.rmSync(path.join(worktreeDir, ch.oldPath), { force: true });
        }
        execFileSync("git", ["-C", worktreeDir, "checkout", firstCommit, "--", ch.filePath], {
          stdio: ["ignore", "pipe", "pipe"]
        });
      }
    }

    symlinkIfExists(path.join(repoDir, "backend", "node_modules"), path.join(worktreeDir, "backend", "node_modules"));
    symlinkIfExists(path.join(repoDir, "frontend", "node_modules"), path.join(worktreeDir, "frontend", "node_modules"));
    symlinkIfExists(path.join(repoDir, "fleet-control", "node_modules"), path.join(worktreeDir, "fleet-control", "node_modules"));

    if (customTestCmd) {
      const res = spawnSync("sh", ["-c", customTestCmd], { cwd: worktreeDir, encoding: "utf8" });
      return { passedOnBase: res.status === 0, suitesRun: [customTestCmd] };
    }

    const touchedBackend = changes.some(
      c => c.filePath.startsWith("backend/") || c.filePath.startsWith("shared/")
    );
    const touchedFrontend = changes.some(c => c.filePath.startsWith("frontend/"));
    const touchedFleetControl = changes.some(c => c.filePath.startsWith("fleet-control/"));
    const commands = [];
    if (touchedBackend || (!touchedFrontend && !touchedFleetControl)) {
      commands.push(["npm", ["--prefix", "backend", "test"]]);
    }
    if (touchedFrontend) {
      commands.push(["npm", ["--prefix", "frontend", "test"]]);
    }
    if (touchedFleetControl) {
      commands.push(["npm", ["--prefix", "fleet-control", "test"]]);
    }

    let anyFailed = false;
    const suitesRun = [];
    for (const [bin, cmdArgs] of commands) {
      suitesRun.push(`${bin} ${cmdArgs.join(" ")}`);
      const res = spawnSync(bin, cmdArgs, { cwd: worktreeDir, encoding: "utf8", env: process.env });
      if (res.status !== 0) {
        anyFailed = true;
        break;
      }
    }

    return { passedOnBase: !anyFailed, suitesRun };
  } finally {
    try {
      execFileSync("git", ["-C", repoDir, "worktree", "remove", "--force", worktreeDir], {
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch {
      // ignore worktree cleanup error before rmSync
    }
    fs.rmSync(tmpParent, { recursive: true, force: true });
  }
}

function checkTestFirstCommits({ repoDir, labels = [], baseSha = "", headSha = "", testCmd = "" }) {
  const normalizedLabels = labels.map(l => String(l).trim().toLowerCase());
  if (normalizedLabels.includes(EXEMPT_LABEL)) {
    return {
      ok: true,
      skipped: true,
      exempted: true,
      reason: `Undantag beviljat via etiketten '${EXEMPT_LABEL}' — PR eskaleras till risk:high och kräver mänsklig CODEOWNERS-granskning.`
    };
  }

  if (!baseSha || !headSha) {
    return { ok: false, skipped: false, reason: "Saknar BASE_SHA eller HEAD_SHA för test-first-kontroll." };
  }

  const resolvedRepo = path.resolve(repoDir || process.cwd());
  const rangeChangedFiles = listRangeChangedFiles(resolvedRepo, baseSha, headSha);
  const touchedProdFiles = rangeChangedFiles.filter(isProductionSourcePath);
  const hasEnhancementLabel = normalizedLabels.includes("enhancement");

  if (touchedProdFiles.length === 0 && !hasEnhancementLabel) {
    return {
      ok: true,
      skipped: true,
      exempted: false,
      reason: "Inga produktionsfiler under backend/src/, frontend/src/, shared/src/ eller fleet-control/src/ ändrades — två-commit-kontroll hoppas över."
    };
  }

  const triggerScope =
    touchedProdFiles.length > 0
      ? `ändrade produktionskod (${touchedProdFiles.slice(0, 3).join(", ")}${touchedProdFiles.length > 3 ? ` m.fl., totalt ${touchedProdFiles.length} st` : ""})`
      : "etiketten 'enhancement'";

  const commitsRaw = execFileSync(
    "git",
    ["-C", resolvedRepo, "rev-list", "--reverse", "--no-merges", `${baseSha}..${headSha}`],
    { encoding: "utf8" }
  ).trim();
  const commits = commitsRaw ? commitsRaw.split(/\r?\n/).filter(Boolean) : [];

  if (commits.length < 2) {
    return {
      ok: false,
      skipped: false,
      reason: `PR som berör ${triggerScope} måste ha minst 2 commits (först röd testcommit, sedan implementation) eller uttrycklig '${EXEMPT_LABEL}'-etikett (risk:high), hittade ${commits.length}.`
    };
  }

  const firstCommit = commits[0];
  const changes = parseDiffStatus(resolvedRepo, firstCommit);
  if (changes.length === 0) {
    return {
      ok: false,
      skipped: false,
      reason: `Första commiten (${firstCommit.slice(0, 12)}) innehåller inga filändringar.`
    };
  }

  const nonTestFiles = changes.filter(c => !isTestFilePath(c.filePath)).map(c => c.filePath);
  if (nonTestFiles.length > 0) {
    return {
      ok: false,
      skipped: false,
      reason: `Första commiten (${firstCommit.slice(0, 12)}) får enbart ändra testfiler, men ändrade: ${nonTestFiles.join(", ")}.`
    };
  }

  const redCheck = runRedCheckInWorktree(resolvedRepo, baseSha, firstCommit, changes, testCmd);
  if (redCheck.passedOnBase) {
    return {
      ok: false,
      skipped: false,
      reason: `Första testcommiten (${firstCommit.slice(0, 12)}) passerade redan mot basgrenen (${baseSha.slice(0, 12)}) — tester för ${triggerScope} ska vara röda före implementation (#218, #248).`
    };
  }

  return {
    ok: true,
    skipped: false,
    exempted: false,
    reason: `Test-first verifierat (#218, #248): commit ${firstCommit.slice(0, 12)} ändrade enbart tester (${changes.length} st) som var röda mot ${baseSha.slice(0, 12)} (${redCheck.suitesRun.join(", ")}).`
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let repoDir = process.cwd();
  let labelsJson = process.env.PR_LABELS_JSON || "[]";
  let baseSha = process.env.BASE_SHA || "";
  let headSha = process.env.HEAD_SHA || "";
  let testCmd = "";

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--repo" && args[i + 1]) {
      repoDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--labels-json" && args[i + 1]) {
      labelsJson = args[i + 1];
      i += 1;
    } else if (args[i] === "--base-sha" && args[i + 1]) {
      baseSha = args[i + 1];
      i += 1;
    } else if (args[i] === "--head-sha" && args[i + 1]) {
      headSha = args[i + 1];
      i += 1;
    } else if (args[i] === "--test-cmd" && args[i + 1]) {
      testCmd = args[i + 1];
      i += 1;
    }
  }

  let labels = [];
  try {
    const parsed = JSON.parse(labelsJson);
    labels = Array.isArray(parsed) ? parsed : [];
  } catch {
    labels = [];
  }

  const result = checkTestFirstCommits({ repoDir, labels, baseSha, headSha, testCmd });
  if (!result.ok) {
    console.error(`[TEST-FIRST GATE] ${result.reason}`);
    process.exit(1);
  }
  console.log(`[TEST-FIRST GATE] ${result.reason}`);
}

module.exports = {
  EXEMPT_LABEL,
  checkTestFirstCommits,
  isProductionSourcePath,
  isTestFilePath
};
