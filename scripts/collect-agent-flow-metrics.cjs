"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return null;
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1));
  return Number(sortedValues[idx].toFixed(2));
}

function median(sortedValues) {
  if (sortedValues.length === 0) return null;
  const mid = Math.floor(sortedValues.length / 2);
  if (sortedValues.length % 2 === 1) return Number(sortedValues[mid].toFixed(2));
  return Number(((sortedValues[mid - 1] + sortedValues[mid]) / 2).toFixed(2));
}

function extractLinkedIssueNumbers(text) {
  const nums = new Set();
  const re = /(?:fixes|closes|resolves)\s+#(\d+)/gi;
  let match;
  while ((match = re.exec(String(text || ""))) !== null) {
    nums.add(Number(match[1]));
  }
  return Array.from(nums);
}

function hoursBetween(startIso, endIso) {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return (end - start) / 3_600_000;
}

function isRevertPullRequest(pr) {
  const title = String(pr.title || "");
  const body = String(pr.body || "");
  return /^revert\b/i.test(title) || /Revert "/.test(body);
}

function hasLabel(item, targetName) {
  const lower = targetName.toLowerCase();
  return Array.isArray(item.labels) && item.labels.some(l => String(l.name || l).toLowerCase() === lower);
}

function computeAgentFlowMetrics({
  issues = [],
  pullRequests = [],
  readyEventsByIssue = {},
  windowDays = 30,
  now = new Date()
}) {
  const cutoffMs = now.getTime() - windowDays * 86_400_000;
  const inWindow = iso => {
    const t = Date.parse(iso);
    return Number.isFinite(t) && t >= cutoffMs;
  };

  const issueByNumber = new Map(issues.map(i => [Number(i.number), i]));
  const mergedPrs = pullRequests.filter(pr => pr.mergedAt && inWindow(pr.mergedAt));
  const closedUnmergedPrs = pullRequests.filter(
    pr => !pr.mergedAt && pr.closedAt && inWindow(pr.closedAt)
  );

  const revertPrs = mergedPrs.filter(isRevertPullRequest);
  const revertRatePct = mergedPrs.length > 0 ? Number(((revertPrs.length / mergedPrs.length) * 100).toFixed(1)) : 0;

  const issueToMergeHours = [];
  const readyToMergeHours = [];
  let riskHighMerged = 0;
  let riskLowMerged = 0;

  for (const pr of mergedPrs) {
    if (hasLabel(pr, "risk:high")) riskHighMerged += 1;
    else if (hasLabel(pr, "risk:low")) riskLowMerged += 1;

    for (const issueNum of extractLinkedIssueNumbers(pr.body)) {
      const issue = issueByNumber.get(issueNum);
      if (!issue) continue;
      const totalH = hoursBetween(issue.createdAt, pr.mergedAt);
      if (totalH !== null) issueToMergeHours.push(totalH);
      const readyAt = readyEventsByIssue[issueNum];
      if (readyAt) {
        const execH = hoursBetween(readyAt, pr.mergedAt);
        if (execH !== null) readyToMergeHours.push(execH);
      }
    }
  }

  const queueToReadyHours = [];
  for (const issue of issues) {
    if (!inWindow(issue.createdAt)) continue;
    const readyAt = readyEventsByIssue[Number(issue.number)];
    if (!readyAt) continue;
    const qH = hoursBetween(issue.createdAt, readyAt);
    if (qH !== null) queueToReadyHours.push(qH);
  }

  issueToMergeHours.sort((a, b) => a - b);
  readyToMergeHours.sort((a, b) => a - b);
  queueToReadyHours.sort((a, b) => a - b);

  const auditFindingIssues = issues.filter(i => hasLabel(i, "audit-finding"));
  const auditFindingPrs = pullRequests.filter(pr => hasLabel(pr, "audit-finding"));

  return {
    generatedAt: now.toISOString(),
    windowDays,
    pullRequests: {
      mergedCount: mergedPrs.length,
      closedUnmergedCount: closedUnmergedPrs.length,
      revertCount: revertPrs.length,
      revertRatePct,
      riskHighMerged,
      riskLowMerged
    },
    leadTimeHours: {
      issueToMergeSampleCount: issueToMergeHours.length,
      issueToMergeMedian: median(issueToMergeHours),
      issueToMergeP90: percentile(issueToMergeHours, 90),
      readyToMergeSampleCount: readyToMergeHours.length,
      readyToMergeMedian: median(readyToMergeHours)
    },
    queueToReadyHours: {
      sampleCount: queueToReadyHours.length,
      median: median(queueToReadyHours),
      p90: percentile(queueToReadyHours, 90)
    },
    auditFindings: {
      issuesTotal: auditFindingIssues.length,
      issuesOpen: auditFindingIssues.filter(i => String(i.state || "").toUpperCase() === "OPEN").length,
      pullRequestsTotal: auditFindingPrs.length
    }
  };
}

function fmtHours(val) {
  return val === null || val === undefined ? "N/A" : `${val} h`;
}

function renderAgentFlowMetricsMarkdown(metrics) {
  return [
    `## Nyckeltal för agentflödet (#223) — senaste ${metrics.windowDays} dagarna`,
    `_Genererad ${metrics.generatedAt}_`,
    "",
    "| Nyckeltal | Värde | Detaljer |",
    "|---|---|---|",
    `| Mergade PR:er | **${metrics.pullRequests.mergedCount}** | Stängda utan merge: ${metrics.pullRequests.closedUnmergedCount} |`,
    `| Reverts | **${metrics.pullRequests.revertCount}** (${metrics.pullRequests.revertRatePct}%) | Andel återställda PR:er |`,
    `| Ledtid \`issue → merge\` | Median **${fmtHours(metrics.leadTimeHours.issueToMergeMedian)}** (P90: ${fmtHours(metrics.leadTimeHours.issueToMergeP90)}) | Baserad på ${metrics.leadTimeHours.issueToMergeSampleCount} länkade issues (\`ready → merge\` median: ${fmtHours(metrics.leadTimeHours.readyToMergeMedian)}) |`,
    `| Kötid till \`ready\` | Median **${fmtHours(metrics.queueToReadyHours.median)}** (P90: ${fmtHours(metrics.queueToReadyHours.p90)}) | Baserad på ${metrics.queueToReadyHours.sampleCount} \`ready\`-märkta issues |`,
    `| Riskprofil (mergade PR:er) | \`risk:high\`: **${metrics.pullRequests.riskHighMerged}** / \`risk:low\`: **${metrics.pullRequests.riskLowMerged}** | Sökvägsbaserad riskklassning (#221) |`,
    `| Stickprovsfynd (\`audit-finding\`) | **${metrics.auditFindings.issuesTotal}** issues (${metrics.auditFindings.issuesOpen} öppna), **${metrics.auditFindings.pullRequestsTotal}** PR:er | Märk stickprovsfynd med etiketten \`audit-finding\` |`
  ].join("\n");
}

function fetchGithubMetricsInputs(repo, days) {
  const issuesRaw = execFileSync(
    "gh",
    [
      "issue",
      "list",
      "--repo",
      repo,
      "--state",
      "all",
      "--limit",
      "100",
      "--json",
      "number,state,createdAt,closedAt,labels"
    ],
    { encoding: "utf8" }
  );
  const prsRaw = execFileSync(
    "gh",
    [
      "pr",
      "list",
      "--repo",
      repo,
      "--state",
      "all",
      "--limit",
      "100",
      "--json",
      "number,title,body,state,createdAt,closedAt,mergedAt,labels"
    ],
    { encoding: "utf8" }
  );

  const issues = JSON.parse(issuesRaw);
  const pullRequests = JSON.parse(prsRaw);
  const readyEventsByIssue = {};
  const cutoffMs = Date.now() - days * 86_400_000;

  for (const issue of issues) {
    if (!hasLabel(issue, "ready")) continue;
    const createdMs = Date.parse(issue.createdAt);
    if (Number.isFinite(createdMs) && createdMs < cutoffMs - 30 * 86_400_000) continue;
    try {
      const eventsRaw = execFileSync(
        "gh",
        ["api", `repos/${repo}/issues/${issue.number}/events?per_page=100`],
        { encoding: "utf8" }
      );
      const events = JSON.parse(eventsRaw);
      const readyEv = events.find(e => e.event === "labeled" && e.label && e.label.name === "ready");
      if (readyEv && readyEv.created_at) {
        readyEventsByIssue[Number(issue.number)] = readyEv.created_at;
      }
    } catch {
      // Skip event lookup if rate-limited or inaccessible
    }
  }

  return { issues, pullRequests, readyEventsByIssue };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let repo = process.env.REPO || "";
  let days = Number(process.env.DAYS || "30") || 30;
  let fixturePath = "";
  let markdownOut = "";
  let jsonOut = "";

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--repo" && args[i + 1]) {
      repo = args[i + 1];
      i += 1;
    } else if (args[i] === "--days" && args[i + 1]) {
      days = Number(args[i + 1]) || 30;
      i += 1;
    } else if (args[i] === "--fixture" && args[i + 1]) {
      fixturePath = args[i + 1];
      i += 1;
    } else if (args[i] === "--markdown" && args[i + 1]) {
      markdownOut = args[i + 1];
      i += 1;
    } else if (args[i] === "--json" && args[i + 1]) {
      jsonOut = args[i + 1];
      i += 1;
    }
  }

  let metrics;
  if (fixturePath) {
    const raw = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
    metrics = computeAgentFlowMetrics({
      issues: raw.issues || [],
      pullRequests: raw.pullRequests || [],
      readyEventsByIssue: raw.readyEventsByIssue || {},
      windowDays: days,
      now: raw.now ? new Date(raw.now) : new Date()
    });
  } else if (repo) {
    const inputs = fetchGithubMetricsInputs(repo, days);
    metrics = computeAgentFlowMetrics({ ...inputs, windowDays: days });
  } else {
    console.error("Ange --repo <owner/repo> eller --fixture <json-fil>.");
    process.exit(1);
  }

  const md = renderAgentFlowMetricsMarkdown(metrics);
  if (markdownOut) {
    fs.writeFileSync(markdownOut, md + "\n", "utf8");
  }
  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify(metrics, null, 2) + "\n", "utf8");
  }
  console.log(md);
}

module.exports = {
  computeAgentFlowMetrics,
  extractLinkedIssueNumbers,
  isRevertPullRequest,
  renderAgentFlowMetricsMarkdown
};
