import crypto from "crypto";
import { EANodeByType, isTechnicalEANode } from "../types/coreTypes";
import { SqlDatabase, bindTransactionAsDatabase } from "../db/database";
import { createGraphRepo } from "../db/repos/graphRepo";
import { createPortfolioRepo, StoredHorizonSignalRecord } from "../db/repos/portfolioRepo";
import {
  buildLifecycleHorizonReport,
  resolveBindingObjectId,
  syncEndOfLifeProducts
} from "./lifecycleEngine";
import { computeCapabilityCoverage } from "./capabilityRealisation";
import { findOtherInitiativesTouchingObject, listInitiativesRecordsInDb } from "./initiativesEngine";
import { submitStructuralProposalsBatchInDb } from "./proposalsEngine";
import { breakQualitySealInDb } from "./sealEngine";

export type HorizonSignalCategory =
  | "M&A / Förvärv"
  | "Konkurs / Finansiell obeståndsrisk"
  | "Licens- & Prisskifte"
  | "EOL / Roadmap-avbrott"
  | "Säkerhetsbulletin (CERT-SE / CISA KEV)";

export type HorizonSeverity = "Critical" | "High" | "Medium" | "Low";

export interface RawEcosystemSignal {
  id?: string;
  title: string;
  category: HorizonSignalCategory;
  severity: HorizonSeverity;
  sourceName: string;
  sourceUrl?: string;
  publishedAt?: string;
  targetKeywords: string[]; // Matches Leverantor, Produkt, Komponent or Applikation names/slugs
  summary: string;
  recommendedAction: "Migrate" | "Eliminate" | "Tolerate" | "ReviewContract" | "PatchImmediately";
}

export interface HorizonAlertRecord {
  id: string;
  signalId: string;
  title: string;
  category: HorizonSignalCategory;
  severity: HorizonSeverity;
  sourceName: string;
  publishedAt: string;
  summary: string;
  recommendedAction: string;
  matchedTargets: Array<{ id: string; name: string; type: string }>;
  affectedApplications: Array<{ id: string; name: string; criticality?: string; currentAction?: string }>;
  exposedCapabilities: Array<{ id: string; name: string; downtimeImpactPerHourSek: number }>;
  totalDowntimeExposureSekPerHour: number;
  brokenSealsCount: number;
  queuedProposalsCount: number;
  status: "open" | "acknowledged";
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  acknowledgedNote?: string;
}

const BASELINE_ECOSYSTEM_FEED: RawEcosystemSignal[] = [
  {
    id: "sig-sap-ecc-eol",
    title: "SAP ECC / Legacy Faktureringsmoduler — Mainstream Maintenance upphör & utökad avgift (+2 %)",
    category: "EOL / Roadmap-avbrott",
    severity: "Critical",
    sourceName: "SAP Release & Maintenance Strategy / Gartner",
    publishedAt: "2026-11-15",
    targetKeywords: ["sap", "sap invoice", "sap se"],
    summary:
      "Mainstream-underhåll för äldre SAP-faktureringsmoduler löper ut 2027 med kraftigt höjd avgift för Extended Maintenance. Påverkar direkt tidplanen för utfasning.",
    recommendedAction: "Migrate"
  },
  {
    id: "sig-mainframe-cobol-vendor",
    title: "Stordator- & COBOL-driftpartner aviserar 38 % prisökning vid avtalsförlängning",
    category: "Licens- & Prisskifte",
    severity: "Critical",
    sourceName: "Leverantörsbulletin / IT-Inköpsbevakning",
    publishedAt: "2026-12-01",
    targetKeywords: ["mainframe", "cobol", "ibm", "reskontra"],
    summary:
      "Kraftigt höjda MIPS- och licensavgifter för äldre stordatorkapacitet från Q1 nästa år om inte workloads migreras enligt plan.",
    recommendedAction: "Eliminate"
  },
  {
    id: "sig-kafka-cve",
    title: "CISA KEV / CERT-SE varning för äldre Apache Kafka 3.5.x klient- och broker-versioner",
    category: "Säkerhetsbulletin (CERT-SE / CISA KEV)",
    severity: "High",
    sourceName: "CERT-SE / Apache Security Advisory",
    publishedAt: "2026-12-10",
    targetKeywords: ["kafka", "event broker", "confluent"],
    summary:
      "Säkerhetsbulletin och aktiv EOL på Kafka 3.5-grenen kräver uppgradering till supporterad 3.8/3.9 LTS-version i delad händelsebuss.",
    recommendedAction: "PatchImmediately"
  },
  {
    id: "sig-postgres-13-eol",
    title: "PostgreSQL 13 End-of-Life passerad — inga fler säkerhetspatchar publiceras",
    category: "EOL / Roadmap-avbrott",
    severity: "High",
    sourceName: "endoflife.date / PostgreSQL Global Development Group",
    publishedAt: "2026-11-20",
    targetKeywords: ["postgresql", "postgres"],
    summary:
      "PostgreSQL 13 nådde slutet på sin 5-åriga livscykel. Applikationer bundna till v13 saknar nu officiella säkerhetsrättningar.",
    recommendedAction: "PatchImmediately"
  },
  {
    id: "sig-crm-acquisition",
    title: "Konsolidering & paketändring hos molnbaserad CRM-leverantör (AI-tillägg låser API-kvoter)",
    category: "M&A / Förvärv",
    severity: "Medium",
    sourceName: "TechMarket M&A Monitor",
    publishedAt: "2026-12-05",
    targetKeywords: ["salesforce", "crm", "kundportal"],
    summary:
      "Förvärv av integrationsmodul medför nya API-rate-limits i standardlicensen vid nästa avtalsrevision.",
    recommendedAction: "ReviewContract"
  }
];

export function createDefaultHorizonSignals(): Array<RawEcosystemSignal & { id: string }> {
  return BASELINE_ECOSYSTEM_FEED.map((sig, idx) => ({
    ...sig,
    id: sig.id || `sig-baseline-${idx + 1}`,
    targetKeywords: [...sig.targetKeywords]
  }));
}

export async function ingestCustomHorizonSignalInDb(
  sqlDb: SqlDatabase,
  signal: RawEcosystemSignal
): Promise<StoredHorizonSignalRecord> {
  const portfolioRepo = createPortfolioRepo(sqlDb);
  return portfolioRepo.upsertHorizonSignal({
    ...signal,
    id: signal.id || `sig-custom-${crypto.randomUUID().split("-")[0]}`,
    publishedAt: signal.publishedAt || new Date().toISOString().slice(0, 10)
  });
}

export async function acknowledgeHorizonAlertInDb(
  sqlDb: SqlDatabase,
  alertId: string,
  reviewerName: string,
  note?: string
): Promise<StoredHorizonSignalRecord | null> {
  const portfolioRepo = createPortfolioRepo(sqlDb);
  const sigId = alertId.startsWith("alert-") ? alertId.slice("alert-".length) : alertId;
  const direct = await portfolioRepo.acknowledgeHorizonSignal(sigId, reviewerName, note);
  if (direct) return direct;
  return portfolioRepo.acknowledgeHorizonSignal(alertId, reviewerName, note);
}

function severityRank(sev: HorizonSeverity): number {
  return sev === "Critical" ? 4 : sev === "High" ? 3 : sev === "Medium" ? 2 : 1;
}

/**
 * Correlates ecosystem horizon feeds + endoflife.date advisories against Leverantör, Produkt, Komponent & Applikation,
 * calculates capability SEK/h blast radius, breaks Quality Seals on Critical/High hits, and queues review proposals!
 */
export async function runEcosystemHorizonScanInDb(
  sqlDb: SqlDatabase,
  options?: {
    categories?: HorizonSignalCategory[];
    minSeverity?: HorizonSeverity;
    applyGovernanceEffects?: boolean;
    customSignals?: RawEcosystemSignal[];
  }
): Promise<{
  scannedAt: string;
  eolSyncedCount: number;
  totalSignalsEvaluated: number;
  matchedAlertsCount: number;
  brokenSealsTotal: number;
  queuedProposalsTotal: number;
  alerts: HorizonAlertRecord[];
}> {
  const portfolioRepo = createPortfolioRepo(sqlDb);
  if (Array.isArray(options?.customSignals)) {
    for (const cs of options.customSignals) {
      await ingestCustomHorizonSignalInDb(sqlDb, cs);
    }
  }

  const graphRepo = createGraphRepo(sqlDb);

  const { nodes, edges } = await graphRepo.getGraph();
  const existingVersions = await portfolioRepo.listComponentVersions();
  const existingBindings = await portfolioRepo.listObjectComponentVersions();

  const eolSync = await syncEndOfLifeProducts(nodes, undefined, existingVersions);
  if (eolSync.updatedCount > 0) {
    for (const v of eolSync.versions) {
      await portfolioRepo.upsertComponentVersion(v);
    }
  }

  const lifecycle = buildLifecycleHorizonReport(
    nodes,
    edges,
    new Date(),
    eolSync.versions,
    existingBindings
  );
  const capCoverage = computeCapabilityCoverage(nodes, edges);
  const capCoverageMap = new Map(capCoverage.map(c => [c.capabilityId, c]));

  const storedSignals = await portfolioRepo.listHorizonSignals();
  const storedById = new Map(storedSignals.map(s => [s.id, s]));
  const combinedSignals: Array<StoredHorizonSignalRecord | (RawEcosystemSignal & { id: string })> = [
    ...storedSignals,
    ...createDefaultHorizonSignals().filter(b => !storedById.has(b.id))
  ];

  const minRank = options?.minSeverity ? severityRank(options.minSeverity) : 1;
  const allSignals = combinedSignals.filter(sig => {
    if (severityRank(sig.severity) < minRank) return false;
    if (options?.categories && options.categories.length > 0 && !options.categories.includes(sig.category)) {
      return false;
    }
    return true;
  });

  const initiatives = await listInitiativesRecordsInDb(sqlDb);
  const defaultInit = initiatives[0];
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const alerts: HorizonAlertRecord[] = [];
  let brokenSealsTotal = 0;
  let queuedProposalsTotal = 0;

  for (const sig of allSignals) {
    const kwLower = (sig.targetKeywords || []).map(k => k.trim().toLowerCase()).filter(Boolean);
    if (kwLower.length === 0) continue;

    // 1. Match Leverantor, Produkt, Komponent, or Applikation in graph
    const matchedNodes = nodes.filter(n => {
      if (!["Leverantor", "Produkt", "Komponent", "Applikation"].includes(n.type)) return false;
      const hay = `${n.name || ""} ${n.description || ""} ${(n as { eolProductSlug?: string }).eolProductSlug || ""}`.toLowerCase();
      return kwLower.some(kw => hay.includes(kw));
    });

    if (matchedNodes.length === 0) continue;

    // 2. Traverse upward to affected Applikation nodes
    const affectedAppIds = new Set<string>();
    const matchedIds = new Set(matchedNodes.map(m => m.id));

    for (const m of matchedNodes) {
      if (m.type === "Applikation") affectedAppIds.add(m.id);
    }

    // Leverantor -> Produkt -> Komponent / Applikation (1–2 hops)
    const intermediateIds = new Set<string>(matchedIds);
    for (let hop = 0; hop < 2; hop++) {
      for (const e of edges) {
        if (intermediateIds.has(e.targetId)) {
          const src = nodeById.get(e.sourceId);
          if (src) {
            intermediateIds.add(src.id);
            if (src.type === "Applikation") affectedAppIds.add(src.id);
          }
        }
        if (intermediateIds.has(e.sourceId)) {
          const tgt = nodeById.get(e.targetId);
          if (tgt && (e.type === "SUPPLIES" || e.type === "USES_PRODUCT" || e.type === "COMMERCIALIZED_AS")) {
            intermediateIds.add(tgt.id);
            if (tgt.type === "Applikation") affectedAppIds.add(tgt.id);
          }
        }
      }
      for (const n of nodes) {
        if (isTechnicalEANode(n) && n.commercialProductId && intermediateIds.has(n.commercialProductId)) {
          intermediateIds.add(n.id);
          if (n.type === "Applikation") affectedAppIds.add(n.id);
        }
      }
    }

    // Also check lifecycle bindings for matched components
    for (const b of lifecycle.bindings) {
      if (matchedIds.has(b.componentId)) {
        const boundId = resolveBindingObjectId(b);
        if (boundId) affectedAppIds.add(boundId);
      }
    }

    const affectedApps = Array.from(affectedAppIds)
      .map(id => nodeById.get(id))
      .filter((n): n is EANodeByType<"Applikation"> => Boolean(n && n.type === "Applikation"));

    // 3. Find exposed Capabilities (Formaga) realized by affected applications
    const exposedCapMap = new Map<string, { id: string; name: string; downtimeImpactPerHourSek: number }>();
    for (const cov of capCoverageMap.values()) {
      const touches = cov.allRealisers.some(r => affectedAppIds.has(r.nodeId));
      if (touches) {
        exposedCapMap.set(cov.capabilityId, {
          id: cov.capabilityId,
          name: cov.name,
          downtimeImpactPerHourSek: Number(cov.downtimeImpactPerHourSek || 0)
        });
      }
    }

    const exposedCapabilities = Array.from(exposedCapMap.values());
    const totalExposure = exposedCapabilities.reduce((sum, c) => sum + c.downtimeImpactPerHourSek, 0);

    let brokenSeals = 0;
    let queuedProposals = 0;

    // 4. Governance side-effects: break Quality Seal on Critical/High & queue review proposals (respecting ignore-list!)
    const shouldApply =
      options?.applyGovernanceEffects !== false && (sig.severity === "Critical" || sig.severity === "High");
    if (shouldApply) {
      await sqlDb.withTransaction(async tx => {
        const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
        const txGraph = createGraphRepo(txDb);
        const reason = `Omvärldsbevakning [${sig.category}]: ${sig.title}`;
        const nowIso = new Date().toISOString();

        for (const target of matchedNodes.slice(0, 3)) {
          if (!target.needsReview) {
            await txGraph.upsertNode({
              ...target,
              needsReview: true,
              needsReviewReason: reason,
              flaggedBy: "AI-Horizon Scanner",
              flaggedAt: nowIso
            });
            await breakQualitySealInDb(txDb, target.id, "AI-Horizon Scanner", reason);
            brokenSeals++;
          }
        }
      });

      if (defaultInit && affectedApps.length > 0) {
        const batchRes = await submitStructuralProposalsBatchInDb(sqlDb, {
          batchTitle: `Horizon Alert: ${sig.title.slice(0, 56)}`,
          agentSource: "AI-Horizon Scanner (#70)",
          alsoAffectedLookup: (objectId, excludeInitiativeId) =>
            findOtherInitiativesTouchingObject(objectId, excludeInitiativeId, initiatives),
          items: affectedApps.slice(0, 3).map(app => ({
            proposalKind: "Paverkan" as const,
            confidence: sig.severity === "Critical" ? 94 : 86,
            rationale: `[${sig.category} • ${sig.sourceName}] ${sig.summary}`,
            impactPayload: {
              initiativeId: defaultInit.id,
              objectId: app.id,
              objectName: app.name,
              objectType: "Applikation",
              changeType: sig.recommendedAction === "Eliminate" ? "Avvecklas" : "Förändras",
              changeCategories:
                sig.category === "Licens- & Prisskifte" ? ["Licensavveckling"] : ["Konfiguration"]
            }
          }))
        });
        queuedProposals += batchRes.createdCount;
      }
    }

    brokenSealsTotal += brokenSeals;
    queuedProposalsTotal += queuedProposals;

    const signalId = sig.id || crypto.createHash("sha256").update(sig.title).digest("hex").slice(0, 12);
    const alertId = `alert-${signalId}`;
    const storedMeta = storedById.get(signalId);

    alerts.push({
      id: alertId,
      signalId,
      title: sig.title,
      category: sig.category,
      severity: sig.severity,
      sourceName: sig.sourceName,
      publishedAt: sig.publishedAt || new Date().toISOString().slice(0, 10),
      summary: sig.summary,
      recommendedAction: sig.recommendedAction,
      matchedTargets: matchedNodes.map(m => ({ id: m.id, name: m.name, type: m.type })),
      affectedApplications: affectedApps.map(a => ({
        id: a.id,
        name: a.name,
        criticality: a.criticality,
        currentAction: a.portfolioAction
      })),
      exposedCapabilities,
      totalDowntimeExposureSekPerHour: totalExposure,
      brokenSealsCount: brokenSeals,
      queuedProposalsCount: queuedProposals,
      status: storedMeta?.alertStatus || "open",
      acknowledgedBy: storedMeta?.acknowledgedBy,
      acknowledgedAt: storedMeta?.acknowledgedAt,
      acknowledgedNote: storedMeta?.acknowledgedNote
    });
  }

  alerts.sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      b.totalDowntimeExposureSekPerHour - a.totalDowntimeExposureSekPerHour
  );

  return {
    scannedAt: new Date().toISOString(),
    eolSyncedCount: eolSync.updatedCount,
    totalSignalsEvaluated: allSignals.length,
    matchedAlertsCount: alerts.length,
    brokenSealsTotal,
    queuedProposalsTotal,
    alerts
  };
}

export async function getHorizonAlertsSnapshotInDb(sqlDb: SqlDatabase) {
  return runEcosystemHorizonScanInDb(sqlDb, { applyGovernanceEffects: false });
}
