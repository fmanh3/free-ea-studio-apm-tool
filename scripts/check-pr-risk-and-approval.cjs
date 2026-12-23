"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const STATUS_CONTEXT = "Risk & Human Approval Gate";
const MAX_LOW_RISK_LINES = 400;
const MAX_LOW_RISK_FILES = 12;
const EXEMPT_TEST_FIRST_LABEL = "skip-test-first";

const HIGH_RISK_PREFIXES = [
  "shared/",
  "backend/src/db/migrations/",
  "backend/src/adapters/",
  "fleet-control/src/db/migrations/",
  "fleet-control/src/adapters/",
  ".github/",
  "terraform/",
  "scripts/"
];

const HIGH_RISK_EXACT = new Set([
  "backend/src/routes/authRoutes.ts",
  "backend/src/server.ts",
  "fleet-control/src/routes/controlRoutes.ts",
  "fleet-control/src/server.ts",
  "Dockerfile",
  "fleet-control/Dockerfile",
  "architecture-boundaries.json",
  "any-baseline.json"
]);

function isHighRiskPath(filePath) {
  if (HIGH_RISK_EXACT.has(filePath)) return true;
  return HIGH_RISK_PREFIXES.some(prefix => filePath.startsWith(prefix));
}

function isLockfilePath(filePath) {
  return /(?:^|\/)package-lock\.json$/.test(filePath);
}

function isAgentOrBotHandle(login) {
  return /(?:-agent|-bot|\[bot\])$/i.test(String(login || "").trim());
}

function truncateStatus(text, maxLen = 140) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

function parseCodeownersHumans(codeownersContent) {
  const owners = new Set();
  for (const rawLine of String(codeownersContent || "").split(/\r?\n/)) {
    const codePart = rawLine.split("#")[0].trim();
    if (!codePart) continue;
    const matches = codePart.matchAll(/(?:^|\s)@([A-Za-z0-9][A-Za-z0-9_-]*)(?=$|\s)/g);
    for (const m of matches) {
      const handle = m[1].toLowerCase();
      if (!isAgentOrBotHandle(handle)) {
        owners.add(handle);
      }
    }
  }
  return Array.from(owners).sort();
}

function evaluatePrRiskAndApproval(input) {
  const files = Array.isArray(input.files)
    ? input.files.map(f =>
        typeof f === "string"
          ? { filename: f, additions: 0, deletions: 0 }
          : {
              filename: String(f.filename || ""),
              additions: Number(f.additions || 0),
              deletions: Number(f.deletions || 0)
            }
      )
    : [];

  const matchedHighRisk = files.map(f => f.filename).filter(isHighRiskPath);
  const changedFilesCount = files.length;
  const nonLockfileChangedLines = files.reduce((sum, f) => {
    if (isLockfilePath(f.filename)) return sum;
    return sum + f.additions + f.deletions;
  }, 0);

  const currentLabels = Array.isArray(input.currentLabels)
    ? input.currentLabels.map(l => String(l))
    : [];
  const normalizedLabelsLower = currentLabels.map(l => l.trim().toLowerCase());
  const eventActionLower = String(input.eventAction || "").trim().toLowerCase();
  const unlabeledNameLower = String(input.unlabeledName || "").trim().toLowerCase();
  const wasHighRemoved =
    eventActionLower === "unlabeled" && unlabeledNameLower === "risk:high";
  const hasSkipTestFirst =
    normalizedLabelsLower.includes(EXEMPT_TEST_FIRST_LABEL) ||
    (eventActionLower === "unlabeled" && unlabeledNameLower === EXEMPT_TEST_FIRST_LABEL);
  const lineSizeTriggered = nonLockfileChangedLines > MAX_LOW_RISK_LINES;
  const fileCountTriggered = changedFilesCount > MAX_LOW_RISK_FILES;

  const reasons = [];
  if (matchedHighRisk.length > 0) {
    reasons.push(`känsliga sökvägar (${matchedHighRisk.length} st)`);
  }
  if (lineSizeTriggered) {
    reasons.push(`diff ${nonLockfileChangedLines} > ${MAX_LOW_RISK_LINES} rader`);
  }
  if (fileCountTriggered) {
    reasons.push(`${changedFilesCount} > ${MAX_LOW_RISK_FILES} filer`);
  }
  if (hasSkipTestFirst) {
    reasons.push(`undantag ${EXEMPT_TEST_FIRST_LABEL}`);
  }
  if ((currentLabels.includes("risk:high") || wasHighRemoved) && reasons.length === 0) {
    reasons.push("befintlig risk:high (sticky)");
  }

  const targetRisk = reasons.length > 0 ? "risk:high" : "risk:low";
  const humanOwners = parseCodeownersHumans(input.codeownersContent || "");
  const humanOwnerSet = new Set(humanOwners);
  const headSha = String(input.headSha || "").trim();
  const prAuthorLower = String(input.prAuthor || "").trim().toLowerCase();
  const reviews = Array.isArray(input.reviews) ? input.reviews : [];

  const decisionByReviewer = new Map();
  for (const rev of reviews) {
    const reviewerLogin = String(rev?.user?.login || "").trim().toLowerCase();
    const reviewerType = String(rev?.user?.type || "User");
    if (!reviewerLogin || reviewerType !== "User") continue;
    if (isAgentOrBotHandle(reviewerLogin) || !humanOwnerSet.has(reviewerLogin)) continue;
    if (!headSha || String(rev?.commit_id || "").trim() !== headSha) continue;

    const state = String(rev?.state || "").toUpperCase();
    const body = String(rev?.body || "");
    const isSoloOwnerEscape =
      humanOwners.length === 1 &&
      reviewerLogin === prAuthorLower &&
      body.includes("/approve-solo");

    if (state === "APPROVED" && (reviewerLogin !== prAuthorLower || isSoloOwnerEscape)) {
      decisionByReviewer.set(reviewerLogin, "APPROVED");
    } else if (state === "CHANGES_REQUESTED") {
      decisionByReviewer.set(reviewerLogin, "CHANGES_REQUESTED");
    } else if (state === "DISMISSED") {
      decisionByReviewer.delete(reviewerLogin);
    } else if (state === "COMMENTED" && isSoloOwnerEscape) {
      decisionByReviewer.set(reviewerLogin, "APPROVED");
    }
  }

  const approvedBy = Array.from(decisionByReviewer.entries())
    .filter(([, st]) => st === "APPROVED")
    .map(([login]) => login)
    .sort();

  const shortSha = headSha ? headSha.slice(0, 7) : "okänd";
  let statusState = "success";
  let statusDescription = "risk:low – inom gränsvärden; ingen extra CODEOWNERS-spärr krävs.";

  if (targetRisk === "risk:high") {
    if (approvedBy.length > 0) {
      statusState = "success";
      statusDescription = truncateStatus(
        `risk:high godkänd av @${approvedBy.join(", @")} på ${shortSha}.`
      );
    } else {
      statusState = "failure";
      statusDescription = truncateStatus(
        `Kräver mänskligt CODEOWNERS-godkännande på ${shortSha} (${reasons.join("; ")}).`
      );
    }
  }

  return {
    targetRisk,
    statusContext: STATUS_CONTEXT,
    statusState,
    statusDescription,
    approvedBy,
    humanOwners,
    matchedHighRisk,
    nonLockfileChangedLines,
    changedFilesCount,
    reasons
  };
}

function ghApi(endpoint, method = "GET", payload = null) {
  const args = ["api", "-X", method, endpoint];
  let input;
  if (payload !== null) {
    args.push("--input", "-");
    input = JSON.stringify(payload);
  }
  const out = execFileSync("gh", args, { input, encoding: "utf8" });
  return out.trim() ? JSON.parse(out) : null;
}

function listAllPaginated(endpointPrefix) {
  const all = [];
  for (let page = 1; page <= 20; page += 1) {
    const batch = ghApi(`${endpointPrefix}?per_page=100&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

function runLiveGitHubGate() {
  const repo = process.env.REPO || "";
  const prNumber = process.env.PR_NUMBER || "";
  const headSha = process.env.HEAD_SHA || "";
  const prAuthor = process.env.PR_AUTHOR || "";
  const eventAction = process.env.EVENT_ACTION || "";
  const unlabeledName = process.env.UNLABELED_NAME || "";
  const isSameRepo = process.env.IS_SAME_REPO === "true";

  if (!repo || !prNumber || !headSha) {
    throw new Error("Missing REPO, PR_NUMBER or HEAD_SHA environment variables.");
  }

  const codeownersPath = path.resolve(__dirname, "..", ".github", "CODEOWNERS");
  const codeownersContent = fs.existsSync(codeownersPath)
    ? fs.readFileSync(codeownersPath, "utf8")
    : "";

  const files = listAllPaginated(`repos/${repo}/pulls/${prNumber}/files`).map(f => ({
    filename: String(f.filename || ""),
    additions: Number(f.additions || 0),
    deletions: Number(f.deletions || 0)
  }));
  const currentLabels = (ghApi(`repos/${repo}/issues/${prNumber}/labels`) || []).map(l =>
    String(l.name || "")
  );
  const reviews = listAllPaginated(`repos/${repo}/pulls/${prNumber}/reviews`);

  const evaluation = evaluatePrRiskAndApproval({
    prAuthor,
    headSha,
    eventAction,
    unlabeledName,
    files,
    currentLabels,
    reviews,
    codeownersContent
  });

  const labelSet = new Set(currentLabels);
  if (isSameRepo) {
    if (evaluation.targetRisk === "risk:high") {
      if (!labelSet.has("risk:high")) {
        ghApi(`repos/${repo}/issues/${prNumber}/labels`, "POST", { labels: ["risk:high"] });
      }
      if (labelSet.has("risk:low")) {
        ghApi(
          `repos/${repo}/issues/${prNumber}/labels/${encodeURIComponent("risk:low")}`,
          "DELETE"
        );
      }
    } else if (!labelSet.has("risk:low")) {
      ghApi(`repos/${repo}/issues/${prNumber}/labels`, "POST", { labels: ["risk:low"] });
    }
  }

  ghApi(`repos/${repo}/statuses/${headSha}`, "POST", {
    state: evaluation.statusState,
    context: evaluation.statusContext,
    description: evaluation.statusDescription
  });

  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    const lines = [
      `### ${evaluation.statusContext}: \`${evaluation.statusState.toUpperCase()}\` (\`${evaluation.targetRisk}\`)`,
      `- **PR-författare:** \`@${prAuthor}\` | **Head SHA:** \`${headSha.slice(0, 7)}\``,
      `- **Omfattning:** ${evaluation.changedFilesCount} filer, ${evaluation.nonLockfileChangedLines} ändrade rader (exkl. lockfiler)`,
      `- **Riskskäl:** ${evaluation.reasons.length > 0 ? evaluation.reasons.join(", ") : "Inga högriskkriterier uppfyllda"}`,
      `- **Godkänd av mänsklig CODEOWNERS (på aktuell commit):** ${evaluation.approvedBy.length > 0 ? evaluation.approvedBy.map(u => `@${u}`).join(", ") : "Väntar på godkännande"}`,
      `- **Statusbeskrivning:** ${evaluation.statusDescription}`
    ];
    fs.appendFileSync(summaryFile, `${lines.join("\n")}\n`, "utf8");
  }

  console.log(
    `[PR RISK GATE] #${prNumber} risk=${evaluation.targetRisk} status=${evaluation.statusState} (${evaluation.statusDescription})`
  );
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let fixturePath = "";
  let codeownersPath = path.resolve(__dirname, "..", ".github", "CODEOWNERS");
  let outputJson = false;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--fixture" && args[i + 1]) {
      fixturePath = args[i + 1];
      i += 1;
    } else if (args[i] === "--codeowners" && args[i + 1]) {
      codeownersPath = args[i + 1];
      i += 1;
    } else if (args[i] === "--json") {
      outputJson = true;
    }
  }

  if (fixturePath) {
    const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
    const codeownersContent = fs.existsSync(codeownersPath)
      ? fs.readFileSync(codeownersPath, "utf8")
      : "";
    const result = evaluatePrRiskAndApproval({ ...fixture, codeownersContent });
    if (outputJson) {
      console.log(JSON.stringify(result));
    } else {
      console.log(
        `[PR RISK GATE FIXTURE] risk=${result.targetRisk} status=${result.statusState} (${result.statusDescription})`
      );
    }
  } else {
    runLiveGitHubGate();
  }
}

module.exports = {
  EXEMPT_TEST_FIRST_LABEL,
  MAX_LOW_RISK_FILES,
  MAX_LOW_RISK_LINES,
  STATUS_CONTEXT,
  evaluatePrRiskAndApproval,
  isHighRiskPath,
  parseCodeownersHumans
};
