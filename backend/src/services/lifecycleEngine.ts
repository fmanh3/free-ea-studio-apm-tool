import {
  EANode,
  EANodeByType,
  EAEdge,
  TimeAction,
  type TechnicalLifecycleRiskLevelDto
} from "../types/coreTypes";
import type { SqlDatabase } from "../db/database";
import { createPortfolioRepo } from "../db/repos/portfolioRepo";

export type TechnicalLifecycleRiskLevel = TechnicalLifecycleRiskLevelDto;

export interface ComponentVersionRecord {
  id: string;
  componentId: string;
  componentName: string;
  eolProductSlug: string;
  versionCycle: string;
  fullVersion: string;
  releaseDate?: string;
  eolDate?: string;
  extendedSupportDate?: string;
  lts?: boolean;
  source: "endoflife.date" | "manual";
  lastSyncedAt: string;
}

export interface AppComponentVersionBinding {
  id: string;
  appId?: string;
  objectId?: string;
  objectType?: "Applikation" | "Service";
  componentId: string;
  versionId?: string; // undefined = Okänd (lucka!) på livscykelspårad komponent
  notes?: string;
}

export type ObjectComponentVersionBinding = AppComponentVersionBinding;

export function resolveBindingObjectId(
  binding: Pick<AppComponentVersionBinding, "objectId" | "appId">
): string {
  return binding.objectId || binding.appId || "";
}

export interface AppLifecycleComponentDetail {
  componentId: string;
  componentName: string;
  versionId?: string;
  versionLabel: string;
  eolDate?: string;
  daysToEol?: number;
  riskLevel: TechnicalLifecycleRiskLevel;
}

export interface AppLifecycleEvaluation {
  objectId: string;
  objectName: string;
  objectType: "Applikation" | "Service";
  appId: string;
  appName: string;
  portfolioAction: TimeAction | null;
  timeAction: string;
  criticality: string;
  riskLevel: TechnicalLifecycleRiskLevel;
  riskRank: number;
  governingComponent?: string;
  governingVersion?: string;
  governingEolDate?: string;
  timeMismatchWarning: boolean; // "TIME att se över": Invest/Tolerate men EOL utgången eller <6 mån
  details: AppLifecycleComponentDetail[];
}

export interface LcmContractWarning {
  objectId: string;
  objectName: string;
  objectType: "Applikation" | "Service" | "Komponent";
  architectureState: "Transition" | "Target";
  operationalState: "Active";
  reason: string;
}

/**
 * Kontrollerar LCM-kontrakt över Treklövern: Transition/Target bör inte samtidigt vara Active i produktionsdrift (#314).
 */
export function evaluateLcmContractWarnings(nodes: readonly EANode[]): LcmContractWarning[] {
  const warnings: LcmContractWarning[] = [];
  for (const node of nodes) {
    if (node.type !== "Applikation" && node.type !== "Service" && node.type !== "Komponent") continue;
    if (
      (node.architectureState === "Transition" || node.architectureState === "Target") &&
      node.operationalState === "Active"
    ) {
      warnings.push({
        objectId: node.id,
        objectName: node.name,
        objectType: node.type,
        architectureState: node.architectureState,
        operationalState: "Active",
        reason: `${node.type} '${node.name}' har architectureState='${node.architectureState}' men operationalState='Active' — verifiera övergångs-/målbildskontrakt.`
      });
    }
  }
  return warnings;
}

const RISK_RANK: Record<TechnicalLifecycleRiskLevel, number> = {
  "Utgången (EOL)": 6,
  "Inom 6 mån": 5,
  "Okänd": 4,
  "Inom 12 mån": 3,
  "Inom 24 mån": 2,
  "Aktivt stöd": 1,
  "Ej spårad": 0
};

// Offline-resilient baseline catalog mirroring endoflife.date cycles
const OFFLINE_EOL_CATALOG: Record<string, Array<{ cycle: string; latest: string; releaseDate: string; eol: string | boolean; lts?: boolean }>> = {
  "postgresql": [
    { cycle: "17", latest: "17.2", releaseDate: "2024-09-26", eol: "2029-11-08", lts: true },
    { cycle: "16", latest: "16.6", releaseDate: "2023-09-14", eol: "2028-11-09", lts: true },
    { cycle: "14", latest: "14.15", releaseDate: "2021-09-30", eol: "2026-11-12", lts: true },
    { cycle: "13", latest: "13.18", releaseDate: "2020-09-24", eol: "2025-11-13", lts: true }
  ],
  "apache-kafka": [
    { cycle: "3.9", latest: "3.9.0", releaseDate: "2024-11-05", eol: "2027-11-05", lts: true },
    { cycle: "3.7", latest: "3.7.1", releaseDate: "2024-02-27", eol: "2027-02-27" },
    { cycle: "3.6", latest: "3.6.2", releaseDate: "2023-10-04", eol: "2026-10-15" }
  ],
  "nodejs": [
    { cycle: "22", latest: "22.12.0", releaseDate: "2024-04-24", eol: "2027-04-30", lts: true },
    { cycle: "20", latest: "20.18.1", releaseDate: "2023-04-18", eol: "2026-04-30", lts: true },
    { cycle: "18", latest: "18.20.5", releaseDate: "2022-04-19", eol: "2025-04-30", lts: true }
  ],
  "ibm-db2": [
    { cycle: "13.1", latest: "13.1.0", releaseDate: "2022-05-31", eol: "2029-09-30", lts: true },
    { cycle: "12.0", latest: "12.0.0", releaseDate: "2016-10-21", eol: "2025-09-30", lts: true }
  ],
  "dotnet": [
    { cycle: "9.0", latest: "9.0.1", releaseDate: "2024-11-12", eol: "2026-05-12", lts: false },
    { cycle: "8.0", latest: "8.0.12", releaseDate: "2023-11-14", eol: "2026-11-10", lts: true },
    { cycle: "6.0", latest: "6.0.36", releaseDate: "2021-11-08", eol: "2024-11-12", lts: true }
  ],
  "java": [
    { cycle: "21", latest: "21.0.5", releaseDate: "2023-09-19", eol: "2031-09-30", lts: true },
    { cycle: "17", latest: "17.0.13", releaseDate: "2021-09-14", eol: "2029-09-30", lts: true },
    { cycle: "11", latest: "11.0.25", releaseDate: "2018-09-25", eol: "2026-09-30", lts: true },
    { cycle: "8", latest: "8u432", releaseDate: "2014-03-18", eol: "2025-03-31", lts: true }
  ],
  "python": [
    { cycle: "3.13", latest: "3.13.1", releaseDate: "2024-10-07", eol: "2029-10-31", lts: false },
    { cycle: "3.12", latest: "3.12.8", releaseDate: "2023-10-02", eol: "2028-10-31", lts: false },
    { cycle: "3.9", latest: "3.9.21", releaseDate: "2020-10-05", eol: "2025-10-31", lts: false },
    { cycle: "3.8", latest: "3.8.20", releaseDate: "2019-10-14", eol: "2024-10-07", lts: false }
  ],
  "react": [
    { cycle: "19", latest: "19.0.0", releaseDate: "2024-12-05", eol: "2028-12-31", lts: true },
    { cycle: "18", latest: "18.3.1", releaseDate: "2022-03-29", eol: "2027-03-31", lts: true },
    { cycle: "17", latest: "17.0.2", releaseDate: "2020-10-20", eol: "2025-10-20", lts: false }
  ],
  "spring-boot": [
    { cycle: "3.4", latest: "3.4.1", releaseDate: "2024-11-21", eol: "2026-12-31", lts: false },
    { cycle: "3.2", latest: "3.2.12", releaseDate: "2023-11-23", eol: "2025-11-23", lts: false },
    { cycle: "2.7", latest: "2.7.18", releaseDate: "2022-05-19", eol: "2023-11-24", lts: false }
  ]
};

export function lookupOfflineEolCycle(slug: string, versionCycle: string): {
  cycle: string;
  latest: string;
  releaseDate: string;
  eolDate?: string;
  lts?: boolean;
} | undefined {
  const entries = OFFLINE_EOL_CATALOG[slug.toLowerCase()];
  if (!entries) return undefined;
  const exact = entries.find(e => e.cycle === versionCycle);
  const prefix = exact || entries.find(e => versionCycle.startsWith(e.cycle) || e.cycle.startsWith(versionCycle.split(".")[0]));
  if (!prefix) return undefined;
  return {
    cycle: prefix.cycle,
    latest: prefix.latest,
    releaseDate: prefix.releaseDate,
    eolDate: typeof prefix.eol === "string" ? prefix.eol : undefined,
    lts: prefix.lts
  };
}

const DEFAULT_COMPONENT_VERSIONS: ComponentVersionRecord[] = [
  {
    id: "cver-pg-16",
    componentId: "comp-0",
    componentName: "PostgreSQL Relationsdatabas",
    eolProductSlug: "postgresql",
    versionCycle: "16",
    fullVersion: "16.2",
    releaseDate: "2023-09-14",
    eolDate: "2028-11-09",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  },
  {
    id: "cver-pg-14",
    componentId: "comp-0",
    componentName: "PostgreSQL Relationsdatabas",
    eolProductSlug: "postgresql",
    versionCycle: "14",
    fullVersion: "14.15",
    releaseDate: "2021-09-30",
    eolDate: "2026-11-12",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  },
  {
    id: "cver-kafka-39",
    componentId: "comp-1",
    componentName: "Kafka Event Broker",
    eolProductSlug: "apache-kafka",
    versionCycle: "3.9",
    fullVersion: "3.9.0",
    releaseDate: "2024-11-05",
    eolDate: "2029-11-05",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  },
  {
    id: "cver-kafka-36",
    componentId: "comp-1",
    componentName: "Kafka Event Broker",
    eolProductSlug: "apache-kafka",
    versionCycle: "3.6",
    fullVersion: "3.6.0",
    releaseDate: "2023-10-04",
    eolDate: "2026-10-15",
    lts: false,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  },
  {
    id: "cver-node-22",
    componentId: "comp-2",
    componentName: "Corporate Auth OIDC SDK",
    eolProductSlug: "nodejs",
    versionCycle: "22",
    fullVersion: "22.12.0 (SDK 2.1)",
    releaseDate: "2024-04-24",
    eolDate: "2027-04-30",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  },
  {
    id: "cver-node-18",
    componentId: "comp-2",
    componentName: "Corporate Auth OIDC SDK",
    eolProductSlug: "nodejs",
    versionCycle: "18",
    fullVersion: "18.20.5 (SDK 1.x)",
    releaseDate: "2022-04-19",
    eolDate: "2025-04-30",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  },
  {
    id: "cver-db2-12",
    componentId: "comp-3",
    componentName: "Mainframe DB2 Engine",
    eolProductSlug: "ibm-db2",
    versionCycle: "12.0",
    fullVersion: "12.0",
    releaseDate: "2016-10-21",
    eolDate: "2025-09-30",
    lts: true,
    source: "endoflife.date",
    lastSyncedAt: "2026-03-01T08:00:00.000Z"
  }
];

const DEFAULT_APP_VERSION_BINDINGS: AppComponentVersionBinding[] = [
  { id: "bind-app0-pg", appId: "app-0", objectId: "app-0", objectType: "Applikation", componentId: "comp-0", versionId: "cver-pg-16" },
  { id: "bind-app0-sdk", appId: "app-0", objectId: "app-0", objectType: "Applikation", componentId: "comp-2", versionId: "cver-node-18", notes: "Äldre SDK-gren i webbportalen (EOL passerad -> TIME att se över!)" },
  { id: "bind-app1-pg", appId: "app-1", objectId: "app-1", objectType: "Applikation", componentId: "comp-0", versionId: undefined, notes: "Databasversion ej verifierad i CMDB (Okänd-lucka)" },
  { id: "bind-app2-kafka", appId: "app-2", objectId: "app-2", objectType: "Applikation", componentId: "comp-1", versionId: "cver-kafka-36" },
  { id: "bind-app3-db2", appId: "app-3", objectId: "app-3", objectType: "Applikation", componentId: "comp-3", versionId: "cver-db2-12" },
  { id: "bind-app4-db2", appId: "app-4", objectId: "app-4", objectType: "Applikation", componentId: "comp-3", versionId: "cver-db2-12" },
  { id: "bind-app5-kafka", appId: "app-5", objectId: "app-5", objectType: "Applikation", componentId: "comp-1", versionId: "cver-kafka-39" },
  { id: "bind-app6-sdk", appId: "app-6", objectId: "app-6", objectType: "Applikation", componentId: "comp-2", versionId: "cver-node-22" },
  { id: "bind-app7-pg", appId: "app-7", objectId: "app-7", objectType: "Applikation", componentId: "comp-0", versionId: "cver-pg-16" },
  { id: "bind-srv3-pg", appId: "srv-3", objectId: "srv-3", objectType: "Service", componentId: "comp-0", versionId: undefined, notes: "Tjänst använder PostgreSQL-klient utan angiven körd version (Okänd)" }
];

export function createDefaultComponentVersions(): ComponentVersionRecord[] {
  return JSON.parse(JSON.stringify(DEFAULT_COMPONENT_VERSIONS)) as ComponentVersionRecord[];
}

export function createDefaultAppVersionBindings(): AppComponentVersionBinding[] {
  return JSON.parse(JSON.stringify(DEFAULT_APP_VERSION_BINDINGS)) as AppComponentVersionBinding[];
}

export function buildComponentVersionRecord(
  input: Partial<ComponentVersionRecord> & { componentId: string; versionCycle: string }
): ComponentVersionRecord {
  const id = input.id || `cver-${input.componentId}-${input.versionCycle.replace(/[^a-zA-Z0-9]/g, "")}`;
  return {
    id,
    componentId: input.componentId,
    componentName: input.componentName || input.componentId,
    eolProductSlug: input.eolProductSlug || "custom",
    versionCycle: input.versionCycle,
    fullVersion: input.fullVersion || input.versionCycle,
    releaseDate: input.releaseDate,
    eolDate: input.eolDate,
    extendedSupportDate: input.extendedSupportDate,
    lts: input.lts,
    source: input.source || "manual",
    lastSyncedAt: new Date().toISOString()
  };
}

export function buildAppVersionBindingRecord(
  objectId: string,
  componentId: string,
  versionId?: string,
  notes?: string,
  existingId?: string,
  objectType?: "Applikation" | "Service"
): AppComponentVersionBinding {
  return {
    id: existingId || `bind-${objectId}-${componentId}`,
    appId: objectId,
    objectId,
    ...(objectType ? { objectType } : {}),
    componentId,
    versionId: versionId || undefined,
    notes
  };
}

export function classifyEolDateRisk(eolDate?: string, refDate: Date = new Date()): { riskLevel: TechnicalLifecycleRiskLevel; daysToEol?: number } {
  if (!eolDate) return { riskLevel: "Okänd" };
  const parsed = new Date(eolDate);
  if (Number.isNaN(parsed.getTime())) return { riskLevel: "Okänd" };
  const diffDays = Math.round((parsed.getTime() - refDate.getTime()) / (1000 * 3600 * 24));
  if (diffDays < 0) return { riskLevel: "Utgången (EOL)", daysToEol: diffDays };
  if (diffDays <= 183) return { riskLevel: "Inom 6 mån", daysToEol: diffDays };
  if (diffDays <= 365) return { riskLevel: "Inom 12 mån", daysToEol: diffDays };
  if (diffDays <= 730) return { riskLevel: "Inom 24 mån", daysToEol: diffDays };
  return { riskLevel: "Aktivt stöd", daysToEol: diffDays };
}

export function evaluateAllAppsLifecycle(
  nodes: EANode[],
  edges: EAEdge[],
  refDate: Date = new Date(),
  versions: readonly ComponentVersionRecord[] = DEFAULT_COMPONENT_VERSIONS,
  bindings: readonly AppComponentVersionBinding[] = DEFAULT_APP_VERSION_BINDINGS
): AppLifecycleEvaluation[] {
  const techObjects = nodes.filter(
    (n): n is EANodeByType<"Applikation" | "Service"> =>
      n.type === "Applikation" || n.type === "Service"
  );
  const compMap = new Map(nodes.filter(n => n.type === "Komponent").map(c => [c.id, c]));
  const verMap = new Map(versions.map(v => [v.id, v]));

  return techObjects.map(obj => {
    // Collect all component dependencies for this Applikation/Service (DEPENDS_ON, COMPOSED_OF, RUNS_ON_VERSION and explicit bindings)
    const depCompIds = new Set<string>();
    for (const e of edges) {
      if ((e.type === "DEPENDS_ON" || e.type === "COMPOSED_OF" || e.type === "RUNS_ON_VERSION") && e.sourceId === obj.id && compMap.has(e.targetId)) {
        depCompIds.add(e.targetId);
      }
    }
    for (const b of bindings) {
      if (resolveBindingObjectId(b) === obj.id && compMap.has(b.componentId)) {
        depCompIds.add(b.componentId);
      }
    }

    const details: AppLifecycleComponentDetail[] = [];
    for (const compId of depCompIds) {
      const comp = compMap.get(compId)!;
      if (comp.trackLifecycle === false) {
        details.push({
          componentId: comp.id,
          componentName: comp.name,
          versionLabel: comp.version || "Ej spårad",
          riskLevel: "Ej spårad"
        });
        continue;
      }

      const binding = bindings.find(b => resolveBindingObjectId(b) === obj.id && b.componentId === compId);
      const ver = binding?.versionId ? verMap.get(binding.versionId) : undefined;

      if (!ver) {
        details.push({
          componentId: comp.id,
          componentName: comp.name,
          versionLabel: "Okänd version (Lucka)",
          riskLevel: "Okänd"
        });
      } else {
        const { riskLevel, daysToEol } = classifyEolDateRisk(ver.eolDate, refDate);
        details.push({
          componentId: comp.id,
          componentName: comp.name,
          versionId: ver.id,
          versionLabel: ver.fullVersion,
          eolDate: ver.eolDate,
          daysToEol,
          riskLevel
        });
      }
    }

    details.sort((a, b) => RISK_RANK[b.riskLevel] - RISK_RANK[a.riskLevel]);
    const worst = details[0];
    const overallRisk: TechnicalLifecycleRiskLevel = worst ? worst.riskLevel : "Aktivt stöd";
    const portfolioAction = obj.portfolioAction ?? null;
    const timeAction = portfolioAction || "Ej bedömt";
    const timeMismatchWarning =
      (portfolioAction === "Invest" || portfolioAction === "Tolerate") &&
      (overallRisk === "Utgången (EOL)" || overallRisk === "Inom 6 mån");

    return {
      objectId: obj.id,
      objectName: obj.name,
      objectType: obj.type,
      appId: obj.id,
      appName: obj.name,
      portfolioAction,
      timeAction,
      criticality: obj.criticality || "Ej bedömt",
      riskLevel: overallRisk,
      riskRank: RISK_RANK[overallRisk],
      governingComponent: worst?.componentName,
      governingVersion: worst?.versionLabel,
      governingEolDate: worst?.eolDate,
      timeMismatchWarning,
      details
    };
  });
}

export const evaluateTechnicalObjectsLifecycle = evaluateAllAppsLifecycle;

export async function syncEndOfLifeProducts(
  nodes: EANode[],
  targetSlug?: string,
  existingVersions: readonly ComponentVersionRecord[] = DEFAULT_COMPONENT_VERSIONS
): Promise<{
  syncedSlugs: string[];
  updatedCount: number;
  mode: "live_api" | "offline_catalog";
  versions: ComponentVersionRecord[];
  upsertedRecords: ComponentVersionRecord[];
}> {
  const components = nodes.filter(
    (n): n is EANodeByType<"Komponent"> => n.type === "Komponent" && Boolean(n.eolProductSlug)
  );
  const slugs = targetSlug
    ? [targetSlug]
    : Array.from(new Set(components.map(c => c.eolProductSlug!).filter(Boolean)));

  const versionsMap = new Map(existingVersions.map(v => [v.id, v]));
  const upsertedRecords: ComponentVersionRecord[] = [];
  let updatedCount = 0;
  let usedLiveApi = false;

  for (const slug of slugs) {
    let cycles: Array<{ cycle: string; latest?: string; releaseDate?: string; eol?: string | boolean; lts?: boolean }> | null = null;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`https://endoflife.date/api/${encodeURIComponent(slug)}.json`, {
        signal: controller.signal,
        headers: { Accept: "application/json" }
      });
      clearTimeout(timeout);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json)) {
          cycles = json.slice(0, 6);
          usedLiveApi = true;
        }
      }
    } catch (fetchErr) {
      const offlineReason = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      if (offlineReason) {
        cycles = null;
      }
    }

    if (!cycles && OFFLINE_EOL_CATALOG[slug]) {
      cycles = OFFLINE_EOL_CATALOG[slug];
    }
    if (!cycles) continue;

    const matchingComps = components.filter(c => c.eolProductSlug === slug);
    for (const comp of matchingComps.length > 0 ? matchingComps : [{ id: `comp-${slug}`, name: slug } as EANode]) {
      for (const c of cycles) {
        const eolStr = typeof c.eol === "string" ? c.eol : undefined;
        const rec = buildComponentVersionRecord({
          componentId: comp.id,
          componentName: comp.name,
          eolProductSlug: slug,
          versionCycle: String(c.cycle),
          fullVersion: c.latest ? `${c.latest}` : String(c.cycle),
          releaseDate: c.releaseDate,
          eolDate: eolStr,
          lts: Boolean(c.lts),
          source: "endoflife.date"
        });
        versionsMap.set(rec.id, rec);
        upsertedRecords.push(rec);
        updatedCount++;
      }
    }
  }

  return {
    syncedSlugs: slugs,
    updatedCount,
    mode: usedLiveApi ? "live_api" : "offline_catalog",
    versions: Array.from(versionsMap.values()),
    upsertedRecords
  };
}

export function buildLifecycleHorizonReport(
  nodes: EANode[],
  edges: EAEdge[],
  refDate: Date = new Date(),
  versions: readonly ComponentVersionRecord[] = DEFAULT_COMPONENT_VERSIONS,
  bindings: readonly AppComponentVersionBinding[] = DEFAULT_APP_VERSION_BINDINGS
) {
  const appEvaluations = evaluateAllAppsLifecycle(nodes, edges, refDate, versions, bindings);
  const lcmContractWarnings = evaluateLcmContractWarnings(nodes);
  const startYear = refDate.getFullYear();
  const startQuarter = Math.floor(refDate.getMonth() / 3) + 1;

  const quarters: Array<{
    key: string;
    startDate: string;
    endDate: string;
    expiringVersions: Array<{
      versionId: string;
      componentName: string;
      fullVersion: string;
      eolDate: string;
      affectedApps: Array<{ id: string; name: string; objectType?: "Applikation" | "Service"; action: string }>;
    }>;
  }> = [];

  for (let i = 0; i < 8; i++) {
    const qIndex = (startQuarter - 1 + i);
    const y = startYear + Math.floor(qIndex / 4);
    const q = (qIndex % 4) + 1;
    const qStartMonth = (q - 1) * 3;
    const start = new Date(Date.UTC(y, qStartMonth, 1));
    const end = new Date(Date.UTC(y, qStartMonth + 3, 0));
    quarters.push({
      key: `${y}-Q${q}`,
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
      expiringVersions: []
    });
  }

  const alreadyExpired: Array<{
    versionId: string;
    componentName: string;
    fullVersion: string;
    eolDate: string;
    affectedApps: Array<{ id: string; name: string; objectType?: "Applikation" | "Service"; action: string }>;
  }> = [];

  const techObjMap = new Map(
    nodes
      .filter((n): n is EANodeByType<"Applikation" | "Service"> => n.type === "Applikation" || n.type === "Service")
      .map(a => [a.id, a])
  );

  for (const ver of versions) {
    if (!ver.eolDate) continue;
    const affectedApps = bindings
      .filter(b => b.versionId === ver.id)
      .map(b => techObjMap.get(resolveBindingObjectId(b)))
      .filter((a): a is EANodeByType<"Applikation" | "Service"> => Boolean(a))
      .map(a => ({ id: a.id, name: a.name, objectType: a.type, action: a.portfolioAction || "Ej bedömt" }));

    if (ver.eolDate < quarters[0].startDate) {
      alreadyExpired.push({
        versionId: ver.id,
        componentName: ver.componentName,
        fullVersion: ver.fullVersion,
        eolDate: ver.eolDate,
        affectedApps
      });
      continue;
    }

    const bucket = quarters.find(q => ver.eolDate! >= q.startDate && ver.eolDate! <= q.endDate);
    if (bucket) {
      bucket.expiringVersions.push({
        versionId: ver.id,
        componentName: ver.componentName,
        fullVersion: ver.fullVersion,
        eolDate: ver.eolDate,
        affectedApps
      });
    }
  }

  const unknownVersionGaps = appEvaluations.flatMap(ev =>
    ev.details
      .filter(d => d.riskLevel === "Okänd")
      .map(d => ({
        objectId: ev.objectId,
        objectName: ev.objectName,
        objectType: ev.objectType,
        appId: ev.appId,
        appName: ev.appName,
        componentId: d.componentId,
        componentName: d.componentName
      }))
  );

  const timeToReview = appEvaluations.filter(ev => ev.timeMismatchWarning);

  return {
    generatedAt: refDate.toISOString(),
    appEvaluations,
    alreadyExpired,
    quarters,
    unknownVersionGaps,
    timeToReview,
    lcmContractWarnings,
    versions: [...versions],
    bindings: [...bindings]
  };
}

export async function loadLifecycleVersionsAndBindingsInDb(sqlDb: SqlDatabase): Promise<{
  versions: ComponentVersionRecord[];
  bindings: AppComponentVersionBinding[];
}> {
  const repo = createPortfolioRepo(sqlDb);
  const [versions, bindings] = await Promise.all([
    repo.listComponentVersions(),
    repo.listObjectComponentVersions()
  ]);
  return { versions, bindings };
}
