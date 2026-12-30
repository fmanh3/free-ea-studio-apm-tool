import {
  EANode,
  EANodeByType,
  EAEdge,
  isDomainScopedEANode,
  isLifecycleEANode,
  isTechnicalEANode,
  resolveEdgeContract
} from "../types/coreTypes";
import { computeCapabilityCoverage } from "./capabilityRealisation";
import {
  AppComponentVersionBinding,
  ComponentVersionRecord,
  evaluateAllAppsLifecycle
} from "./lifecycleEngine";

export type MatrixPresetId =
  | "app_x_capability"
  | "app_x_information"
  | "app_x_component"
  | "team_x_app"
  | "app_x_vendor"
  | "process_x_capability"
  | "process_x_information"
  | "process_x_app"
  | "custom";

export interface MatrixCell {
  rowId: string;
  colId: string;
  value: string;
  badgeTone: "emerald" | "sky" | "amber" | "rose" | "purple" | "slate";
  detail?: string;
  isInherited?: boolean;
  isConflict?: boolean;
}

export interface MatrixAxisItem {
  id: string;
  name: string;
  type: string;
  subtitle?: string;
  hasGap: boolean;
  anomalyWarning?: string;
}

export interface CrossMatrixResult {
  preset: MatrixPresetId;
  title: string;
  rowType: string;
  colType: string;
  transposed: boolean;
  gapsFirst: boolean;
  rows: MatrixAxisItem[];
  cols: MatrixAxisItem[];
  cells: MatrixCell[];
  unlinkedRows: MatrixAxisItem[];
  unlinkedCols: MatrixAxisItem[];
  raderUtanKoppling: MatrixAxisItem[];
  kolumnerUtanKoppling: MatrixAxisItem[];
  anomalies: Array<{ severity: "critical" | "warning"; title: string; description: string; targetId: string }>;
}

export interface MatrixQueryOptions {
  preset?: MatrixPresetId;
  rowType?: string;
  colType?: string;
  transpose?: boolean;
  gapsFirst?: boolean;
  domainId?: string;
  versions?: readonly ComponentVersionRecord[];
  bindings?: readonly AppComponentVersionBinding[];
}

export function buildCrossMatrix(
  nodes: EANode[],
  edges: EAEdge[],
  options: MatrixQueryOptions = {}
): CrossMatrixResult {
  const preset: MatrixPresetId = options.preset || "app_x_capability";
  const gapsFirst = options.gapsFirst !== false;
  const transpose = Boolean(options.transpose);

  let baseRowType = options.rowType || "Applikation";
  let baseColType = options.colType || "Formaga";
  let title = "Korsmatris";

  if (preset === "app_x_capability") {
    baseRowType = "Applikation";
    baseColType = "Formaga";
    title = "Applikation × Förmåga (Direkt & Uppåthärledd Realisering)";
  } else if (preset === "app_x_information") {
    baseRowType = "Applikation";
    baseColType = "Information";
    title = "Applikation × Information (S/L/Ä & Härledd Master / SoR)";
  } else if (preset === "app_x_component") {
    baseRowType = "Applikation";
    baseColType = "Komponent";
    title = "Applikation × Komponent (EOL-värmekarta & Styrande Versioner)";
  } else if (preset === "team_x_app") {
    baseRowType = "Team";
    baseColType = "Applikation";
    title = "Team × Applikation (Multi-team Ansvarsroller)";
  } else if (preset === "app_x_vendor") {
    baseRowType = "Applikation";
    baseColType = "Leverantor";
    title = "Applikation × Leverantör/Motpart (Licenser & Externa Flöden)";
  } else if (preset === "process_x_capability") {
    baseRowType = "Process";
    baseColType = "Formaga";
    title = "Process × Förmåga (Värdeflöden & Uppåthärledd Realisering)";
  } else if (preset === "process_x_information") {
    baseRowType = "Process";
    baseColType = "Information";
    title = "Process × Information (Informationsanvändning & GDPR)";
  } else if (preset === "process_x_app") {
    baseRowType = "Process";
    baseColType = "Applikation";
    title = "Process × Applikation (Tekniskt Processtöd)";
  } else {
    title = `${baseRowType} × ${baseColType}`;
  }

  let rawRows = nodes.filter(n => n.type === baseRowType);
  let rawCols = nodes.filter(n => n.type === baseColType);

  if (options.domainId && options.domainId !== "ALL") {
    const belongsToSelectedDomain = (node: EANode) =>
      (isDomainScopedEANode(node) && node.domainId === options.domainId) ||
      edges.some(e => e.sourceId === node.id && e.type === "BELONGS_TO_DOMAIN" && e.targetId === options.domainId);
    if (baseRowType === "Applikation" || baseRowType === "Formaga" || baseRowType === "Process") {
      rawRows = rawRows.filter(belongsToSelectedDomain);
    }
    if (baseColType === "Applikation" || baseColType === "Formaga" || baseColType === "Process") {
      rawCols = rawCols.filter(belongsToSelectedDomain);
    }
  }

  const rawCells: MatrixCell[] = [];
  const anomalies: Array<{ severity: "critical" | "warning"; title: string; description: string; targetId: string }> = [];
  const colAnomalyMap = new Map<string, string>();

  if (preset === "app_x_capability") {
    const coverage = computeCapabilityCoverage(nodes, edges);
    for (const cov of coverage) {
      if (cov.isUncovered && (cov.criticality === "Critical" || cov.criticality === "High")) {
        const msg = `Kritisk förmåga saknar digital realisering`;
        colAnomalyMap.set(cov.capabilityId, msg);
        anomalies.push({
          severity: "critical",
          title: `Förmågelucka: ${cov.name}`,
          description: `${cov.name} (L${cov.level}, ${cov.criticality}) har varken direkt eller ärvd applikationsrealisering.`,
          targetId: cov.capabilityId
        });
      }
      for (const rel of cov.directRealisers) {
        if (rel.nodeType !== "Applikation") continue;
        rawCells.push({
          rowId: rel.nodeId,
          colId: cov.capabilityId,
          value: "Direkt",
          badgeTone: "emerald",
          detail: `${rel.nodeName} realiserar ${cov.name} direkt.`
        });
      }
      for (const inh of cov.inheritedRealisers) {
        if (inh.nodeType !== "Applikation") continue;
        rawCells.push({
          rowId: inh.nodeId,
          colId: cov.capabilityId,
          value: "Ärvd ↑",
          badgeTone: "sky",
          isInherited: true,
          detail: `Uppåthärledd från underförmågan '${inh.viaCapabilityName}'.`
        });
      }
    }
  } else if (preset === "app_x_information") {
    // S/L/Ä qualification & automatic Master (SoR) conflict detection
    for (const info of rawCols) {
      const infoEdges = edges.filter(
        e => e.targetId === info.id && ["MASTER_OF", "READS", "WRITES"].includes(e.type)
      );
      const creators: string[] = [];

      for (const e of infoEdges) {
        const creates = e.creates ?? e.type === "MASTER_OF";
        const reads = e.reads ?? true;
        const updates = e.updates ?? (e.type === "MASTER_OF" || e.type === "WRITES");
        if (creates) creators.push(e.sourceId);

        const flags = [creates ? "S" : "", reads ? "L" : "", updates ? "Ä" : ""].filter(Boolean).join("·");
        rawCells.push({
          rowId: e.sourceId,
          colId: info.id,
          value: creates ? `${flags} (Master)` : flags || "L",
          badgeTone: creates ? "purple" : updates ? "amber" : "sky",
          detail: `Åtkomst: ${creates ? "Skapar (Master/SoR), " : ""}${reads ? "Läser" : ""}${updates ? ", Ändrar" : ""}`
        });
      }

      const uniqueCreators = Array.from(new Set(creators));
      if (uniqueCreators.length === 0) {
        colAnomalyMap.set(info.id, "Master (Skapare) saknas!");
        anomalies.push({
          severity: "warning",
          title: `Master saknas: ${info.name}`,
          description: `Ingen applikation har 'Skapar (S)' för ${info.name}. System of Record är odefinierat.`,
          targetId: info.id
        });
      } else if (uniqueCreators.length > 1) {
        colAnomalyMap.set(info.id, `Masterkonflikt (${uniqueCreators.length} skapare)!`);
        anomalies.push({
          severity: "critical",
          title: `Masterkonflikt: ${info.name}`,
          description: `${uniqueCreators.length} applikationer gör anspråk på 'Skapar (S)' för ${info.name}. Endast 1 Master (SoR) är tillåten utan domänklyvning.`,
          targetId: info.id
        });
        for (const c of rawCells) {
          if (c.colId === info.id && c.value.includes("Master")) {
            c.badgeTone = "rose";
            c.isConflict = true;
          }
        }
      }
    }
  } else if (preset === "app_x_component") {
    const lifecycleEvals = evaluateAllAppsLifecycle(
      nodes,
      edges,
      new Date(),
      options.versions,
      options.bindings
    );
    for (const ev of lifecycleEvals) {
      if (ev.objectType !== "Applikation") continue;
      for (const det of ev.details) {
        const tone =
          det.riskLevel === "Utgången (EOL)" ? "rose" :
          det.riskLevel === "Inom 6 mån" || det.riskLevel === "Okänd" ? "amber" :
          det.riskLevel === "Inom 12 mån" ? "sky" : "emerald";
        rawCells.push({
          rowId: ev.appId,
          colId: det.componentId,
          value: det.riskLevel === "Okänd" ? "? Okänd ver." : det.versionLabel,
          badgeTone: tone,
          detail: `${det.riskLevel}${det.eolDate ? ` (EOL: ${det.eolDate})` : ""}`
        });
      }
      if (ev.timeMismatchWarning) {
        anomalies.push({
          severity: "critical",
          title: `TIME att se över: ${ev.appName}`,
          description: `${ev.appName} har TIME='${ev.timeAction}' men styrande komponent (${ev.governingComponent}) är '${ev.riskLevel}'.`,
          targetId: ev.appId
        });
      }
    }
  } else if (preset === "team_x_app") {
    const ROLE_LABELS: Record<string, string> = {
      OWNED_BY: "Ägare",
      DEVELOPED_BY: "Utv",
      OPERATED_BY: "Drift",
      SECURED_BY: "Säk",
      INTEGRATED_BY: "Integ",
      SUPPORTED_BY: "Support"
    };
    for (const app of rawCols) {
      if (app.type !== "Applikation") continue;
      const byTeam = new Map<string, Set<string>>();
      const addRole = (teamId: string | undefined, label: string) => {
        if (!teamId) return;
        if (!byTeam.has(teamId)) byTeam.set(teamId, new Set());
        byTeam.get(teamId)!.add(label);
      };
      addRole(app.ownerTeamId, "Ägare");
      addRole(app.developedByTeamId, "Utv");
      addRole(app.operatedByTeamId, "Drift");
      addRole(app.securedByTeamId, "Säk");
      addRole(app.integratedByTeamId, "Integ");
      addRole(app.supportedByTeamId, "Support");

      for (const e of edges) {
        if (e.sourceId === app.id && ROLE_LABELS[e.type]) {
          addRole(e.targetId, ROLE_LABELS[e.type]);
        }
      }

      for (const [teamId, roles] of byTeam.entries()) {
        const list = Array.from(roles);
        rawCells.push({
          rowId: teamId,
          colId: app.id,
          value: list.join(" / "),
          badgeTone: list.includes("Ägare") ? "purple" : "sky",
          detail: `Ansvarsroller: ${list.join(", ")}`
        });
      }
    }
  } else if (preset === "app_x_vendor") {
    const prodMap = new Map(
      nodes.filter((n): n is EANodeByType<"Produkt"> => n.type === "Produkt").map(p => [p.id, p])
    );
    const seenVendorPairs = new Set<string>();
    const addProductVendorCell = (sourceId: string, prodId: string) => {
      const prod = prodMap.get(prodId);
      if (!prod?.vendorId) return;
      const pairKey = `${sourceId}::${prod.vendorId}::${prod.id}`;
      if (seenVendorPairs.has(pairKey)) return;
      seenVendorPairs.add(pairKey);
      rawCells.push({
        rowId: sourceId,
        colId: prod.vendorId,
        value: prod.name,
        badgeTone: "emerald",
        detail: `Licensnyttjande: ${prod.name} (SLA ${prod.slaAvailability || "-"})`
      });
    };
    for (const e of edges) {
      if (e.type === "COMMERCIALIZED_AS" || e.type === "USES_PRODUCT") {
        addProductVendorCell(e.sourceId, e.targetId);
      }
    }
    for (const n of nodes) {
      if (isTechnicalEANode(n) && n.commercialProductId) {
        addProductVendorCell(n.id, n.commercialProductId);
      }
    }
    // External integration flows to vendors/authorities
    for (const integ of nodes.filter((n): n is EANodeByType<"Integration"> => n.type === "Integration")) {
      const exp = edges.find(e => e.type === "EXPOSED_BY" && e.targetId === integ.id);
      const flw = edges.find(e => e.type === "FLOWS_TO" && e.sourceId === integ.id);
      if (exp && flw) {
        const tgt = nodes.find(n => n.id === flw.targetId);
        if (tgt?.type === "Leverantor") {
          rawCells.push({
            rowId: exp.sourceId,
            colId: tgt.id,
            value: `Dataflöde (${integ.protocol || "API"})`,
            badgeTone: "amber",
            detail: `${integ.name} mot ${tgt.organisationType || "Extern part"}`
          });
        }
      }
    }
  } else if (preset === "process_x_capability") {
    const capMap = new Map(
      nodes.filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga").map(c => [c.id, c])
    );
    const parentByCap = new Map<string, string>();
    for (const c of capMap.values()) {
      if (c.parentId) parentByCap.set(c.id, c.parentId);
    }
    for (const e of edges) {
      if (e.type === "CHILD_OF" && capMap.has(e.sourceId) && capMap.has(e.targetId)) {
        parentByCap.set(e.sourceId, e.targetId);
      }
    }
    const seenPairs = new Set<string>();
    for (const e of edges) {
      if (e.type !== "SUPPORTS_CAPABILITY") continue;
      const directCap = capMap.get(e.targetId);
      if (!directCap) continue;
      const directKey = `${e.sourceId}::${directCap.id}`;
      if (!seenPairs.has(directKey)) {
        seenPairs.add(directKey);
        rawCells.push({
          rowId: e.sourceId,
          colId: directCap.id,
          value: "Stödjer",
          badgeTone: "emerald",
          detail: `Processen stödjer förmågan '${directCap.name}' direkt.`
        });
      }
      let currId = parentByCap.get(directCap.id);
      const visited = new Set<string>([directCap.id]);
      while (currId && !visited.has(currId)) {
        visited.add(currId);
        const parentCap = capMap.get(currId);
        if (!parentCap) break;
        const inhKey = `${e.sourceId}::${parentCap.id}`;
        if (!seenPairs.has(inhKey)) {
          seenPairs.add(inhKey);
          rawCells.push({
            rowId: e.sourceId,
            colId: parentCap.id,
            value: "Stödjer ↑",
            badgeTone: "sky",
            isInherited: true,
            detail: `Uppåthärledd via delförmågan '${directCap.name}'.`
          });
        }
        currId = parentByCap.get(currId);
      }
    }
  } else if (preset === "process_x_information") {
    const infoMap = new Map(
      nodes.filter((n): n is EANodeByType<"Information"> => n.type === "Information").map(i => [i.id, i])
    );
    for (const e of edges) {
      if (!["USES_INFORMATION", "READS", "WRITES", "MASTER_OF"].includes(e.type)) continue;
      const info = infoMap.get(e.targetId);
      if (!info) continue;
      rawCells.push({
        rowId: e.sourceId,
        colId: info.id,
        value: info.gdpr ? "Använder (GDPR)" : "Använder",
        badgeTone: info.gdpr ? "purple" : "sky",
        detail: `${info.name}${info.confidentiality ? ` (${info.confidentiality})` : ""}`
      });
    }
  } else if (preset === "process_x_app") {
    const appSet = new Set(nodes.filter(n => n.type === "Applikation").map(a => a.id));
    const serviceOwnerByService = new Map<string, string>();
    for (const n of nodes) {
      if (n.type === "Service") {
        const owner = n.owningApplicationId || n.exposedByAppId;
        if (owner) serviceOwnerByService.set(n.id, owner);
      }
    }
    for (const e of edges) {
      if (e.type === "EXPOSES_SERVICE" && appSet.has(e.sourceId)) {
        serviceOwnerByService.set(e.targetId, e.sourceId);
      }
    }
    const seenPairs = new Set<string>();
    for (const e of edges) {
      if (e.type !== "SUPPORTED_BY_TECH") continue;
      if (appSet.has(e.targetId)) {
        const k = `${e.sourceId}::${e.targetId}`;
        if (!seenPairs.has(k)) {
          seenPairs.add(k);
          rawCells.push({
            rowId: e.sourceId,
            colId: e.targetId,
            value: "Stöds av",
            badgeTone: "emerald",
            detail: resolveEdgeContract(e) || "Direkt tekniskt processtöd"
          });
        }
      } else if (serviceOwnerByService.has(e.targetId)) {
        const appId = serviceOwnerByService.get(e.targetId)!;
        const k = `${e.sourceId}::${appId}`;
        if (!seenPairs.has(k)) {
          seenPairs.add(k);
          rawCells.push({
            rowId: e.sourceId,
            colId: appId,
            value: "Via Service",
            badgeTone: "sky",
            isInherited: true,
            detail: `Stöds via exponerad tjänst (${e.targetId})`
          });
        }
      }
    }
  } else {
    for (const e of edges) {
      rawCells.push({
        rowId: e.sourceId,
        colId: e.targetId,
        value: e.type,
        badgeTone: "sky",
        detail: resolveEdgeContract(e) || e.type
      });
    }
  }

  // Filter cells to active rows & cols
  const rowIdSet = new Set(rawRows.map(r => r.id));
  const colIdSet = new Set(rawCols.map(c => c.id));
  const validCells = rawCells.filter(c => rowIdSet.has(c.rowId) && colIdSet.has(c.colId));

  const linkedRowIds = new Set(validCells.map(c => c.rowId));
  const linkedColIds = new Set(validCells.map(c => c.colId));

  let rowItems: MatrixAxisItem[] = rawRows.map(r => ({
    id: r.id,
    name: r.name,
    type: r.type,
    subtitle:
      r.type === "Formaga"
        ? `L${r.level || 1}`
        : r.type === "Process"
        ? [r.code, r.processCategory].filter(Boolean).join(" · ") || "Process"
        : isLifecycleEANode(r)
        ? r.portfolioAction
        : r.type === "Team"
        ? r.teamType
        : r.type === "Leverantor"
        ? r.organisationType
        : undefined,
    hasGap: !linkedRowIds.has(r.id)
  }));

  let colItems: MatrixAxisItem[] = rawCols.map(c => ({
    id: c.id,
    name: c.name,
    type: c.type,
    subtitle:
      c.type === "Formaga"
        ? `L${c.level || 1}`
        : c.type === "Information"
        ? c.confidentiality
        : c.type === "Komponent"
        ? c.version
        : c.type === "Produkt"
        ? c.architectureState
        : c.type === "Leverantor"
        ? c.organisationType
        : undefined,
    hasGap: !linkedColIds.has(c.id),
    anomalyWarning: colAnomalyMap.get(c.id)
  }));

  if (gapsFirst) {
    rowItems.sort((a, b) => Number(b.hasGap) - Number(a.hasGap) || a.name.localeCompare(b.name, "sv"));
    colItems.sort((a, b) => Number(Boolean(b.anomalyWarning) || b.hasGap) - Number(Boolean(a.anomalyWarning) || a.hasGap) || a.name.localeCompare(b.name, "sv"));
  }

  if (transpose) {
    const flippedCells = validCells.map(c => ({ ...c, rowId: c.colId, colId: c.rowId }));
    const unlinkedRows = colItems.filter(c => c.hasGap);
    const unlinkedCols = rowItems.filter(r => r.hasGap);
    return {
      preset,
      title: `${title} (Transponerad)`,
      rowType: baseColType,
      colType: baseRowType,
      transposed: true,
      gapsFirst,
      rows: colItems,
      cols: rowItems,
      cells: flippedCells,
      unlinkedRows,
      unlinkedCols,
      raderUtanKoppling: unlinkedRows,
      kolumnerUtanKoppling: unlinkedCols,
      anomalies
    };
  }

  const unlinkedRows = rowItems.filter(r => r.hasGap);
  const unlinkedCols = colItems.filter(c => c.hasGap);
  return {
    preset,
    title,
    rowType: baseRowType,
    colType: baseColType,
    transposed: false,
    gapsFirst,
    rows: rowItems,
    cols: colItems,
    cells: validCells,
    unlinkedRows,
    unlinkedCols,
    raderUtanKoppling: unlinkedRows,
    kolumnerUtanKoppling: unlinkedCols,
    anomalies
  };
}
