"use strict";

const { execFileSync } = require("child_process");
const path = require("path");

const EXEMPT_AUTHORS = new Set([
  "dependabot[bot]",
  "app/dependabot",
  "github-actions[bot]",
  "app/github-actions"
]);

const DCO_REGEX = /^Signed-off-by:[ \t]+[^\r\n<>]+[ \t]+<[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+>[ \t]*$/im;

function hasSignedOffBy(text) {
  return typeof text === "string" && DCO_REGEX.test(text);
}

function checkDco({ repoDir, prAuthor = "", prBody = "", baseSha = "", headSha = "" }) {
  if (EXEMPT_AUTHORS.has(String(prAuthor).trim())) {
    return { ok: true, skipped: true, reason: `Automatiserat konto (${prAuthor}) är undantaget DCO-kontroll.`, missingCommits: [] };
  }

  if (hasSignedOffBy(prBody)) {
    return { ok: true, skipped: false, reason: "PR-beskrivningen innehåller giltig Signed-off-by-rad.", missingCommits: [] };
  }

  if (!baseSha || !headSha) {
    return {
      ok: false,
      skipped: false,
      reason: "Saknar BASE_SHA/HEAD_SHA eller Signed-off-by i PR-beskrivningen.",
      missingCommits: []
    };
  }

  const resolvedRepo = path.resolve(repoDir || process.cwd());
  const rawLog = execFileSync(
    "git",
    ["-C", resolvedRepo, "log", "--no-merges", "--format=%H%x00%B%x1e", `${baseSha}..${headSha}`],
    { encoding: "utf8" }
  );

  const entries = rawLog
    .split("\x1e")
    .map(chunk => chunk.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    return {
      ok: false,
      skipped: false,
      reason: "Inga commits hittades och PR-beskrivningen saknar Signed-off-by.",
      missingCommits: []
    };
  }

  const missingCommits = [];
  for (const entry of entries) {
    const sepIdx = entry.indexOf("\x00");
    const sha = sepIdx >= 0 ? entry.slice(0, sepIdx).trim() : entry.slice(0, 12);
    const message = sepIdx >= 0 ? entry.slice(sepIdx + 1) : "";
    if (!hasSignedOffBy(message)) {
      missingCommits.push(sha.slice(0, 12));
    }
  }

  if (missingCommits.length > 0) {
    return {
      ok: false,
      skipped: false,
      reason: `Saknar DCO-signatur (Signed-off-by) i commit(s): ${missingCommits.join(", ")}. Kör 'git commit -s' eller ange 'Signed-off-by: Namn <epost>' i PR-beskrivningen.`,
      missingCommits
    };
  }

  return {
    ok: true,
    skipped: false,
    reason: `Alla ${entries.length} commit(s) är DCO-signerade.`,
    missingCommits: []
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let repoDir = process.cwd();
  let prAuthor = process.env.PR_AUTHOR || "";
  let prBody = process.env.PR_BODY || "";
  let baseSha = process.env.BASE_SHA || "";
  let headSha = process.env.HEAD_SHA || "";

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--repo" && args[i + 1]) {
      repoDir = args[i + 1];
      i += 1;
    } else if (args[i] === "--pr-author" && args[i + 1] !== undefined) {
      prAuthor = args[i + 1];
      i += 1;
    } else if (args[i] === "--pr-body" && args[i + 1] !== undefined) {
      prBody = args[i + 1];
      i += 1;
    } else if (args[i] === "--base-sha" && args[i + 1]) {
      baseSha = args[i + 1];
      i += 1;
    } else if (args[i] === "--head-sha" && args[i + 1]) {
      headSha = args[i + 1];
      i += 1;
    }
  }

  const result = checkDco({ repoDir, prAuthor, prBody, baseSha, headSha });
  if (!result.ok) {
    console.error(`[DCO GATE] ${result.reason}`);
    process.exit(1);
  }
  console.log(`[DCO GATE] ${result.reason}`);
}

module.exports = { checkDco, hasSignedOffBy };
