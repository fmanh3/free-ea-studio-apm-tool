import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import {
  clearAllDomainDataPreservingIamInTx,
  createPgDatabase,
  inspectDomainVsIamCounts,
  runPendingMigrations
} from "../db";
import {
  executeLandscapeWorkbookIngestInDb,
  planLandscapeWorkbookIngest
} from "../services/landscapeWorkbookIngestEngine";
import type {
  LandscapeWorkbookExecutionReport,
  LandscapeWorkbookProfile
} from "../services/landscapeWorkbookTypes";
import { parseXlsxWorkbook } from "../services/xlsxGridReader";

interface CliOptions {
  xlsxPath: string;
  profilePath: string;
  dryRun: boolean;
  offlinePlan: boolean;
  mode: "merge" | "replace_domain_keep_iam";
  confirmProductionReplace: boolean;
  apiUrl: string;
  bearerToken: string;
  sessionCookie: string;
  outReportPath: string;
  batchTitle: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  let xlsxPath = "";
  let profilePath = "";
  let dryRun = true;
  let offlinePlan = false;
  let mode: "merge" | "replace_domain_keep_iam" = "merge";
  let confirmProductionReplace = false;
  let apiUrl = "";
  let bearerToken = process.env.APM_BEARER_TOKEN || "";
  let sessionCookie = process.env.APM_SESSION_COOKIE || "";
  let outReportPath = "";
  let batchTitle = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--xlsx" && argv[i + 1]) {
      xlsxPath = argv[i + 1];
      i += 1;
    } else if (arg === "--profile" && argv[i + 1]) {
      profilePath = argv[i + 1];
      i += 1;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--apply") {
      dryRun = false;
    } else if (arg === "--offline-plan") {
      offlinePlan = true;
    } else if (arg === "--mode" && argv[i + 1]) {
      const m = argv[i + 1];
      mode = m === "replace_domain_keep_iam" ? "replace_domain_keep_iam" : "merge";
      i += 1;
    } else if (arg === "--confirm-production-replace") {
      confirmProductionReplace = true;
    } else if (arg === "--api-url" && argv[i + 1]) {
      apiUrl = argv[i + 1];
      i += 1;
    } else if (arg === "--bearer-token" && argv[i + 1]) {
      bearerToken = argv[i + 1];
      i += 1;
    } else if (arg === "--session-cookie" && argv[i + 1]) {
      sessionCookie = argv[i + 1];
      i += 1;
    } else if (arg === "--out-report" && argv[i + 1]) {
      outReportPath = argv[i + 1];
      i += 1;
    } else if (arg === "--batch-title" && argv[i + 1]) {
      batchTitle = argv[i + 1];
      i += 1;
    }
  }

  return {
    xlsxPath,
    profilePath,
    dryRun,
    offlinePlan,
    mode,
    confirmProductionReplace,
    apiUrl,
    bearerToken,
    sessionCookie,
    outReportPath,
    batchTitle
  };
}

function sanitizeForLog(raw: string): string {
  return String(raw ?? "").replace(/[\r\n]/g, " ");
}

function printSummary(report: LandscapeWorkbookExecutionReport): void {
  const modeLabel = report.dryRun ? "DRY-RUN" : "APPLY";
  console.log(`[ingest:workbook] ${modeLabel} (mode=${sanitizeForLog(report.mode)})`);
  console.log(
    `  Plan: ${report.summary.totalNodes} noder, ${report.summary.totalEdges} relationer, ${report.summary.totalProposals} förslag till Granskningskön, ${report.summary.totalAnomalies} anomalier, ${report.summary.skippedRows} hoppade rader`
  );
  console.log("  Noder per typ:", JSON.stringify(report.summary.nodeCountsByType));
  console.log("  Relationer per typ:", JSON.stringify(report.summary.edgeCountsByType));
  if (report.beforeCounts) {
    console.log("  Före-läge i DB:", JSON.stringify(report.beforeCounts));
  }
  if (report.applied) {
    console.log("  Applicerat:", JSON.stringify(report.applied));
  }
}

export async function runLandscapeWorkbookCli(argv: string[]): Promise<LandscapeWorkbookExecutionReport> {
  dotenv.config({ quiet: true });
  const opts = parseCliArgs(argv);
  if (!opts.xlsxPath || !opts.profilePath) {
    throw new Error("Ange både --xlsx <fil.xlsx> och --profile <profil.json>.");
  }

  const [xlsxBuf, profileRaw] = await Promise.all([
    fs.readFile(path.resolve(opts.xlsxPath)),
    fs.readFile(path.resolve(opts.profilePath), "utf8")
  ]);
  const profile = JSON.parse(profileRaw) as LandscapeWorkbookProfile;
  const workbook = parseXlsxWorkbook(xlsxBuf);

  let report: LandscapeWorkbookExecutionReport;

  if (opts.offlinePlan) {
    const plan = planLandscapeWorkbookIngest(workbook, profile);
    report = {
      dryRun: true,
      mode: opts.mode,
      summary: plan.summary,
      anomalies: plan.anomalies
    };
  } else if (opts.apiUrl) {
    let baseApiUrl = opts.apiUrl.trim();
    while (baseApiUrl.endsWith("/")) {
      baseApiUrl = baseApiUrl.slice(0, -1);
    }
    const targetUrl = `${baseApiUrl}/api/ingest/landscape-workbook`;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (opts.bearerToken) {
      headers.Authorization = `Bearer ${opts.bearerToken}`;
    } else if (opts.sessionCookie) {
      headers.Cookie = opts.sessionCookie;
    }

    const res = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        xlsxBase64: xlsxBuf.toString("base64"),
        profile,
        dryRun: opts.dryRun,
        mode: opts.mode,
        confirmProductionReplace: opts.confirmProductionReplace,
        ...(opts.batchTitle ? { batchTitle: opts.batchTitle } : {})
      })
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} från ${sanitizeForLog(targetUrl)}: ${sanitizeForLog(text)}`);
    }
    report = JSON.parse(text) as LandscapeWorkbookExecutionReport;
  } else {
    const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL_UNPOOLED, DATABASE_URL, --api-url eller --offline-plan krävs.");
    }
    const sqlDb = createPgDatabase({ connectionString: databaseUrl });
    try {
      await runPendingMigrations(sqlDb);
      report = await executeLandscapeWorkbookIngestInDb(sqlDb, workbook, profile, {
        dryRun: opts.dryRun,
        mode: opts.mode,
        appEnv: process.env.APP_ENV || process.env.NODE_ENV,
        confirmProductionReplace:
          opts.confirmProductionReplace || process.env.CONFIRM_PRODUCTION_REPLACE === "true",
        ...(opts.batchTitle ? { batchTitle: opts.batchTitle } : {}),
        inspectBeforeCounts: inspectDomainVsIamCounts,
        clearDomainInTx: clearAllDomainDataPreservingIamInTx
      });
    } finally {
      await sqlDb.close();
    }
  }

  if (opts.outReportPath) {
    const absOut = path.resolve(opts.outReportPath);
    await fs.mkdir(path.dirname(absOut), { recursive: true });
    await fs.writeFile(absOut, JSON.stringify(report, null, 2), "utf8");
  }

  printSummary(report);
  return report;
}

if (require.main === module) {
  runLandscapeWorkbookCli(process.argv.slice(2)).catch(err => {
    console.error("[ingest:workbook] Failed:", sanitizeForLog(err instanceof Error ? err.message : String(err)));
    process.exit(1);
  });
}
