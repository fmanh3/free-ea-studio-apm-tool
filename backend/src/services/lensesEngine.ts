import { EANode, EAEdge } from "../types/coreTypes";
import { buildLifecycleHorizonReport, AppLifecycleEvaluation, ComponentVersionRecord, AppComponentVersionBinding } from "./lifecycleEngine";
import { computeNodeQualitySeal } from "./sealEngine";
import { getInitiativeById, listInitiatives, InitiativeRecord } from "./initiativesEngine";
import { resolveEffectiveDomainId } from "./productDomainEngine";

export type LensId =
  | "standard"
  | "time"
  | "lifecycle"
  | "tempo"
  | "seal"
  | "dataclass"
  | "deviation"
  | "domain"
  | "initiative";

export interface LensBucket {
  key: string;
  label: string;
  bg: string;
  border: string;
  text: string;
  count: number;
}

export interface NodeLensStyle {
  nodeId: string;
  bucketKey: string;
  bucketLabel: string;
  bg: string;
  border: string;
  text: string;
  isDerived: boolean;
  detail?: string;
}

export interface LensEvaluationResult {
  lensId: LensId;
  lensName: string;
  scaleType: "ordered" | "categorical" | "none";
  parameterId?: string;
  optionId?: string;
  isDerivedLens: boolean;
  buckets: LensBucket[];
  nodeStyles: Record<string, NodeLensStyle>;
  availableInitiatives: Array<{
    id: string;
    name: string;
    options: Array<{ id: string; name: string }>;
  }>;
}

// ColorBrewer RdYlBu / YlOrRd ordered & Okabe–Ito colorblind-safe dark-mode palettes
const PALETTE = {
  neutral: { bg: "#1e293b", border: "#64748b", text: "#cbd5e1" },
  crimson: { bg: "#4c0519", border: "#f43f5e", text: "#ffe4e6" },
  amber: { bg: "#451a03", border: "#f59e0b", text: "#fef3c7" },
  yellow: { bg: "#422006", border: "#eab308", text: "#fef9c3" },
  sky: { bg: "#082f49", border: "#38bdf8", text: "#e0f2fe" },
  emerald: { bg: "#064e3b", border: "#10b981", text: "#d1fae5" },
  violet: { bg: "#2e1065", border: "#a855f7", text: "#f3e8ff" },
  orange: { bg: "#431407", border: "#fb923c", text: "#ffedd5" }
};

function isDecorNode(type?: string): boolean {
  return (
    type === "swimlaneNode" ||
    type === "swimlane" ||
    type === "groupNode" ||
    type === "group" ||
    type === "stickyNode"
  );
}

interface LensCanvasNodeInput {
  id: string;
  type?: string;
  name?: string;
  data?: {
    reference?: string;
    apmId?: string;
    label?: string;
    action?: string;
    tempo?: number | string;
    security?: string;
    [key: string]: unknown;
  };
}

interface LensCanvasEdgeInput {
  id?: string;
  source?: string;
  target?: string;
  data?: Record<string, unknown>;
}

function resolveApmNode(canvasNode: LensCanvasNodeInput, graphNodes: EANode[]): EANode | undefined {
  const ref = canvasNode.data?.reference || canvasNode.data?.apmId;
  if (ref) {
    const byId = graphNodes.find(g => g.id === ref);
    if (byId) return byId;
  }
  const lbl = String(canvasNode.data?.label || canvasNode.name || "").trim().toLowerCase();
  if (!lbl) return undefined;
  return graphNodes.find(g => String(g.name || "").trim().toLowerCase() === lbl);
}

export function evaluatePageLens(
  pageNodes: LensCanvasNodeInput[],
  pageEdges: LensCanvasEdgeInput[],
  graphNodes: EANode[],
  graphEdges: EAEdge[],
  options: {
    lensId: LensId;
    parameterId?: string;
    optionId?: string;
    initiatives?: readonly InitiativeRecord[];
    versions?: readonly ComponentVersionRecord[];
    bindings?: readonly AppComponentVersionBinding[];
  }
): LensEvaluationResult {
  const initiativesList = listInitiatives(undefined, options.initiatives);
  const initiativesSummary = initiativesList.map(i => ({
    id: i.id,
    name: i.name,
    options: (i.options || []).map(o => ({ id: o.id, name: o.name }))
  }));

  if (!options.lensId || options.lensId === "standard") {
    return {
      lensId: "standard",
      lensName: "Standard (ArchiMate-lager)",
      scaleType: "none",
      isDerivedLens: false,
      buckets: [],
      nodeStyles: {},
      availableInitiatives: initiativesSummary
    };
  }

  const nodeStylesMap = new Map<string, NodeLensStyle>();
  const bucketDefs = new Map<string, LensBucket>();

  const registerBucket = (key: string, label: string, color: { bg: string; border: string; text: string }) => {
    if (!bucketDefs.has(key)) {
      bucketDefs.set(key, { key, label, ...color, count: 0 });
    }
  };

  const assignStyle = (
    nodeId: string,
    bucketKey: string,
    isDerived = false,
    detail?: string
  ) => {
    if (nodeId === "__proto__" || nodeId === "constructor" || nodeId === "prototype") return;
    const b = bucketDefs.get(bucketKey)!;
    b.count += 1;
    nodeStylesMap.set(nodeId, {
      nodeId,
      bucketKey,
      bucketLabel: b.label,
      bg: b.bg,
      border: b.border,
      text: b.text,
      isDerived,
      detail
    });
  };

  const archNodes = (pageNodes || []).filter(n => !isDecorNode(n.type));

  // 1. TIME Portfolio Lens (Categorical Okabe-Ito)
  if (options.lensId === "time") {
    registerBucket("Invest", "Invest (Satsa)", PALETTE.emerald);
    registerBucket("Tolerate", "Tolerate (Behåll)", PALETTE.sky);
    registerBucket("Migrate", "Migrate (Migrera)", PALETTE.amber);
    registerBucket("Eliminate", "Eliminate (Avveckla)", PALETTE.crimson);
    registerBucket("Unclassified", "Saknar TIME-beslut", PALETTE.neutral);

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      const rawAction = String(n.data?.action || apm?.action || "").trim();
      let bucket = "Unclassified";
      if (["Invest", "Tolerate", "Migrate", "Eliminate"].includes(rawAction)) {
        bucket = rawAction;
      } else if (apm?.type === "Applikation" || n.type === "appNode" || n.type === "apmRefNode") {
        const tempo = Number(n.data?.tempo ?? apm?.tempo ?? NaN);
        if (Number.isFinite(tempo)) {
          bucket = tempo <= 3 ? "Invest" : tempo <= 12 ? "Tolerate" : tempo <= 24 ? "Migrate" : "Eliminate";
        }
      }
      assignStyle(
        n.id,
        bucket,
        !rawAction && bucket !== "Unclassified",
        rawAction ? `Portföljbeslut: ${rawAction}` : bucket !== "Unclassified" ? `Härledd ur tempo τ=${n.data?.tempo ?? apm?.tempo}m` : "Ej TIME-klassad"
      );
    }

    return {
      lensId: "time",
      lensName: "TIME-portföljlins",
      scaleType: "categorical",
      isDerivedLens: false,
      buckets: Array.from(bucketDefs.values()),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 2. Technical Lifecycle / EOL Lens (Ordered YlOrRd + Unknown Version Gap)
  if (options.lensId === "lifecycle") {
    registerBucket("expired", "Utgången (EOL passerad)", PALETTE.crimson);
    registerBucket("imminent", "Kritisk (< 6 mån till EOL)", PALETTE.orange);
    registerBucket("approaching", "Planera byte (6–18 mån)", PALETTE.amber);
    registerBucket("unknown_version", "Okänd version (Lucka)", PALETTE.violet);
    registerBucket("healthy", "Aktivt stöd (> 18 mån)", PALETTE.emerald);
    registerBucket("not_applicable", "Ej teknikberoende", PALETTE.neutral);

    const horizon = buildLifecycleHorizonReport(graphNodes, graphEdges, new Date(), options.versions, options.bindings);
    const appRiskMap = new Map<string, AppLifecycleEvaluation>(
      horizon.appEvaluations.map(r => [r.appId, r])
    );
    const todayIso = new Date().toISOString().slice(0, 10);

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      const risk = apm ? appRiskMap.get(apm.id) : undefined;
      if (risk) {
        const bKey =
          risk.riskLevel === "Utgången (EOL)"
            ? "expired"
            : risk.riskLevel === "Inom 6 mån"
            ? "imminent"
            : risk.riskLevel === "Inom 12 mån" || risk.riskLevel === "Inom 24 mån"
            ? "approaching"
            : risk.riskLevel === "Okänd version"
            ? "unknown_version"
            : "healthy";
        assignStyle(
          n.id,
          bKey,
          true,
          `Härledd via ${risk.governingComponent || "komponent"}${
            risk.governingVersion ? ` ${risk.governingVersion}` : ""
          }${risk.governingEolDate ? ` (EOL ${risk.governingEolDate})` : ""}`
        );
      } else if (apm?.type === "Komponent" || n.type === "componentNode") {
        const compVers = horizon.versions.filter(v => v.componentId === apm?.id);
        const hasEol = compVers.some(v => Boolean(v.eolDate && v.eolDate < todayIso));
        assignStyle(
          n.id,
          hasEol ? "expired" : compVers.length > 0 ? "healthy" : "unknown_version",
          false,
          compVers.length > 0 ? `Komponentcykler: ${compVers.map(v => v.versionCycle).join(", ")}` : "Inga registrerade versioner"
        );
      } else {
        assignStyle(n.id, "not_applicable", false, "Ingen komponentkoppling");
      }
    }

    return {
      lensId: "lifecycle",
      lensName: "Teknisk livscykellins (EOL)",
      scaleType: "ordered",
      isDerivedLens: true,
      buckets: Array.from(bucketDefs.values()),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 3. Shearing Layers / Pace Tempo Lens (Ordered RdYlBu)
  if (options.lensId === "tempo") {
    registerBucket("fast", "Snabbrörlig (τ ≤ 3 mån)", PALETTE.sky);
    registerBucket("medium", "Medeltempo (4–12 mån)", PALETTE.emerald);
    registerBucket("slow", "Trögrörlig (13–24 mån)", PALETTE.amber);
    registerBucket("glacial", "Kärn-/Legacytempo (τ > 24 mån)", PALETTE.crimson);
    registerBucket("no_tempo", "Ej temposatt", PALETTE.neutral);

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      const rawTempo = n.data?.tempo ?? apm?.tempo;
      const tempo = rawTempo !== undefined ? Number(rawTempo) : NaN;
      if (!Number.isFinite(tempo)) {
        assignStyle(n.id, "no_tempo", false, "Saknar förändringstempo (τ)");
      } else if (tempo <= 3) {
        assignStyle(n.id, "fast", false, `Förändringstempo τ = ${tempo} mån`);
      } else if (tempo <= 12) {
        assignStyle(n.id, "medium", false, `Förändringstempo τ = ${tempo} mån`);
      } else if (tempo <= 24) {
        assignStyle(n.id, "slow", false, `Förändringstempo τ = ${tempo} mån`);
      } else {
        assignStyle(n.id, "glacial", false, `Förändringstempo τ = ${tempo} mån (Hög skjuvningsrisk mot snabbrörliga lager)`);
      }
    }

    return {
      lensId: "tempo",
      lensName: "Skjuvnings- & Tempolins (τ)",
      scaleType: "ordered",
      isDerivedLens: false,
      buckets: Array.from(bucketDefs.values()),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 4. Stewardship Quality Seal Lens (#92)
  if (options.lensId === "seal") {
    registerBucket("Bekräftad", "Bekräftad (≤ 180 dgr)", PALETTE.emerald);
    registerBucket("Behöver kontroll", "Behöver kontroll (Brutet sigill)", PALETTE.amber);
    registerBucket("Ej bekräftad", "Ej bekräftad / Lokal skiss", PALETTE.crimson);

    const teamMap = new Map(graphNodes.filter(g => g.type === "Team").map(t => [t.id, t]));
    const horizon = buildLifecycleHorizonReport(graphNodes, graphEdges, new Date(), options.versions, options.bindings);
    const appRiskMap = new Map(horizon.appEvaluations.map(r => [r.appId, r.riskLevel]));

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      if (!apm) {
        assignStyle(n.id, "Ej bekräftad", false, "Lokal skiss på canvas (ej knuten till APM-registret)");
      } else {
        const seal = computeNodeQualitySeal(apm, teamMap, appRiskMap.get(apm.id));
        assignStyle(n.id, seal.status, false, seal.reason);
      }
    }

    return {
      lensId: "seal",
      lensName: "Kvalitetssigill-lins",
      scaleType: "ordered",
      isDerivedLens: false,
      buckets: Array.from(bucketDefs.values()),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 5. Data Classification K-R-T / GDPR Lens (Derived upward to Applications)
  if (options.lensId === "dataclass") {
    registerBucket("k4", "K4 / Strängt konfidentiell", PALETTE.crimson);
    registerBucket("gdpr_k3", "K3 / Personuppgifter (GDPR)", PALETTE.amber);
    registerBucket("internal", "K1–K2 / Intern data", PALETTE.sky);
    registerBucket("unclassified", "Ingen klassad information", PALETTE.neutral);

    const infoNodes = new Map(graphNodes.filter(g => g.type === "Information").map(g => [g.id, g]));

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      if (apm?.type === "Information") {
        const extra = apm as unknown as { confidentiality?: unknown; containsPersonalData?: unknown };
        const k = Number(extra.confidentiality ?? 2);
        const personal = Boolean(extra.containsPersonalData || String(apm.security || "").includes("GDPR"));
        const key = k >= 4 ? "k4" : k >= 3 || personal ? "gdpr_k3" : "internal";
        assignStyle(n.id, key, false, `Direkt informationsklassning: K${k}${personal ? " • Personuppgifter" : ""}`);
      } else if (apm) {
        const linkedInfos = graphEdges
          .filter(e => e.sourceId === apm.id && infoNodes.has(e.targetId))
          .map(e => infoNodes.get(e.targetId)!);
        if (linkedInfos.length > 0) {
          let maxK = 1;
          let hasGdpr = false;
          for (const inf of linkedInfos) {
            const infExtra = inf as unknown as { confidentiality?: unknown; containsPersonalData?: unknown };
            maxK = Math.max(maxK, Number(infExtra.confidentiality ?? 2));
            if (infExtra.containsPersonalData || String(inf.security || "").includes("GDPR")) hasGdpr = true;
          }
          const key = maxK >= 4 ? "k4" : maxK >= 3 || hasGdpr ? "gdpr_k3" : "internal";
          assignStyle(
            n.id,
            key,
            true,
            `Härledd ur ${linkedInfos.map(i => i.name).join(", ")} (Max K${maxK}${hasGdpr ? ", GDPR" : ""})`
          );
        } else {
          const sec = String(n.data?.security || apm.security || "").toLowerCase();
          if (sec.includes("restricted") || sec.includes("k4")) assignStyle(n.id, "k4", false, `Säkerhetsklass: ${apm.security}`);
          else if (sec.includes("conf") || sec.includes("gdpr") || sec.includes("k3")) assignStyle(n.id, "gdpr_k3", false, `Säkerhetsklass: ${apm.security}`);
          else assignStyle(n.id, "unclassified", false, "Inga S/L/Ä-kopplade informationsobjekt");
        }
      } else {
        assignStyle(n.id, "unclassified", false, "Lokal skiss utan dataklassning");
      }
    }

    return {
      lensId: "dataclass",
      lensName: "Dataklassningslins (K-R-T & GDPR)",
      scaleType: "ordered",
      isDerivedLens: true,
      buckets: Array.from(bucketDefs.values()),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 6. Deviation Lens: Canvas vs APM Master Truth (#80)
  if (options.lensId === "deviation") {
    registerBucket("missing_rel", "Dolt APM-beroende saknas på duken", PALETTE.crimson);
    registerBucket("sketch_rel", "Har lokal skissrelation (ej i APM)", PALETTE.amber);
    registerBucket("unlinked", "Lokal skissnod (ej i APM)", PALETTE.violet);
    registerBucket("verified", "Synkad med APM-registret", PALETTE.emerald);

    const apmNodeOnPage = new Map<string, string>();
    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      if (apm) apmNodeOnPage.set(apm.id, n.id);
    }

    const drawnPairs = new Set<string>();
    const nodeHasSketchEdge = new Set<string>();
    const canonicalPairs = new Set(graphEdges.map(e => `${e.sourceId}->${e.targetId}`));

    for (const e of pageEdges || []) {
      const sNode = archNodes.find(n => n.id === e.source);
      const tNode = archNodes.find(n => n.id === e.target);
      const sApm = sNode ? resolveApmNode(sNode, graphNodes) : undefined;
      const tApm = tNode ? resolveApmNode(tNode, graphNodes) : undefined;
      if (sApm && tApm) {
        const key = `${sApm.id}->${tApm.id}`;
        const revKey = `${tApm.id}->${sApm.id}`;
        drawnPairs.add(key);
        if (!canonicalPairs.has(key) && !canonicalPairs.has(revKey)) {
          nodeHasSketchEdge.add(sNode!.id);
          nodeHasSketchEdge.add(tNode!.id);
        }
      }
    }

    const nodeMissingCanonical = new Map<string, string[]>();
    for (const ge of graphEdges) {
      const sCanvasId = apmNodeOnPage.get(ge.sourceId);
      const tCanvasId = apmNodeOnPage.get(ge.targetId);
      if (sCanvasId && tCanvasId) {
        const drawn = drawnPairs.has(`${ge.sourceId}->${ge.targetId}`) || drawnPairs.has(`${ge.targetId}->${ge.sourceId}`);
        if (!drawn) {
          const tgtName = graphNodes.find(g => g.id === ge.targetId)?.name || ge.targetId;
          const srcName = graphNodes.find(g => g.id === ge.sourceId)?.name || ge.sourceId;
          nodeMissingCanonical.set(sCanvasId, [...(nodeMissingCanonical.get(sCanvasId) || []), `${ge.type} -> ${tgtName}`]);
          nodeMissingCanonical.set(tCanvasId, [...(nodeMissingCanonical.get(tCanvasId) || []), `${srcName} -> ${ge.type}`]);
        }
      }
    }

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      if (!apm) {
        assignStyle(n.id, "unlinked", false, "Ej länkad till APM-registret");
      } else if (nodeMissingCanonical.has(n.id)) {
        assignStyle(
          n.id,
          "missing_rel",
          true,
          `Saknar på duken: ${nodeMissingCanonical.get(n.id)!.slice(0, 2).join("; ")}`
        );
      } else if (nodeHasSketchEdge.has(n.id)) {
        assignStyle(n.id, "sketch_rel", true, "Har ritad pil på duken som ännu inte finns i APM-registret");
      } else {
        assignStyle(n.id, "verified", false, `Verifierad mot APM (${apm.id})`);
      }
    }

    return {
      lensId: "deviation",
      lensName: "Avvikelselins (Canvas vs APM)",
      scaleType: "categorical",
      isDerivedLens: true,
      buckets: Array.from(bucketDefs.values()),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 6.5. Product Domain Categorical Lens (#118)
  if (options.lensId === "domain") {
    const domainNodes = graphNodes.filter(g => g.type === "Produktomrade");
    const graphNodeMap = new Map(graphNodes.map(g => [g.id, g]));
    const domainColors = [
      PALETTE.sky,
      PALETTE.emerald,
      PALETTE.amber,
      PALETTE.orange,
      PALETTE.crimson,
      PALETTE.yellow
    ];
    domainNodes.forEach((d, idx) => {
      registerBucket(d.id, d.name, domainColors[idx % domainColors.length]);
    });
    registerBucket("cross_domain_platform", "Gemensam plattform (Områdesoberoende)", PALETTE.violet);
    registerBucket("unassigned_domain", "Utan kopplat produktområde", PALETTE.neutral);

    for (const n of archNodes) {
      const apm = resolveApmNode(n, graphNodes);
      if (apm?.intentionallyCrossDomain) {
        assignStyle(n.id, "cross_domain_platform", true, "Medvetet områdesoberoende plattformskomponent");
        continue;
      }
      const domId = apm ? resolveEffectiveDomainId(apm, graphNodeMap, graphEdges) : undefined;
      if (domId && bucketDefs.has(domId)) {
        const domName = bucketDefs.get(domId)!.label;
        assignStyle(n.id, domId, domId !== apm?.domainId, `Produktområde: ${domName}`);
      } else {
        assignStyle(n.id, "unassigned_domain", false, "Saknar kopplat produktområde");
      }
    }

    return {
      lensId: "domain",
      lensName: "Produktområdeslins (Domängränser)",
      scaleType: "categorical",
      isDerivedLens: true,
      buckets: Array.from(bucketDefs.values()).filter(b => b.count > 0 || b.key.startsWith("dom-")),
      nodeStyles: Object.fromEntries(nodeStylesMap),
      availableInitiatives: initiativesSummary
    };
  }

  // 7. Parameterized Initiative Lens (#80 & #81)
  registerBucket("Införs", "Införs (+ Ny)", PALETTE.emerald);
  registerBucket("Förändras", "Förändras (~ Ändras)", PALETTE.amber);
  registerBucket("Tar över", "Tar över ansvar", PALETTE.sky);
  registerBucket("Avvecklas", "Avvecklas (− Utgår)", PALETTE.crimson);
  registerBucket("Ej påverkad", "Aktivt avgränsad (Ej påverkad)", PALETTE.violet);
  registerBucket("outside", "Utanför valt initiativ", PALETTE.neutral);

  const chosenInitId = options.parameterId || initiativesSummary[0]?.id;
  let initDetail: ReturnType<typeof getInitiativeById> | null = null;
  if (chosenInitId && initiativesList.some(i => i.id === chosenInitId)) {
    initDetail = getInitiativeById(chosenInitId, options.optionId, initiativesList);
  }

  const impactByObjectId = new Map<string, { changeType: string; lage: string; categories: string[] }>();
  if (initDetail) {
    for (const imp of initDetail.impacts) {
      if (imp.lage === "Bortvald") continue;
      impactByObjectId.set(imp.objectId, {
        changeType: imp.changeType,
        lage: imp.lage,
        categories: imp.changeCategories || []
      });
    }
  }

  for (const n of archNodes) {
    const apm = resolveApmNode(n, graphNodes);
    const localChange = n.data?.changeStatus as string | undefined;
    const matchedImpact = apm ? impactByObjectId.get(apm.id) : undefined;

    if (matchedImpact && bucketDefs.has(matchedImpact.changeType)) {
      assignStyle(
        n.id,
        matchedImpact.changeType,
        false,
        `${initDetail?.name}: ${matchedImpact.changeType} (${matchedImpact.lage})${
          matchedImpact.categories.length ? ` • ${matchedImpact.categories.join(", ")}` : ""
        }`
      );
    } else if (localChange && ["Införs", "Förändras", "Avvecklas"].includes(localChange)) {
      assignStyle(n.id, localChange, false, `Lokal förändringsstatus på fliken: ${localChange}`);
    } else {
      assignStyle(n.id, "outside", false, initDetail ? `Berörs ej i ${initDetail.name}` : "Inget initiativ valt");
    }
  }

  return {
    lensId: "initiative",
    lensName: initDetail ? `Initiativlins: ${initDetail.name}` : "Initiativlins",
    scaleType: "categorical",
    parameterId: chosenInitId,
    optionId: options.optionId,
    isDerivedLens: false,
    buckets: Array.from(bucketDefs.values()),
    nodeStyles: Object.fromEntries(nodeStylesMap),
    availableInitiatives: initiativesSummary
  };
}
