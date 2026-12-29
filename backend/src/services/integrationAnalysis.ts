import { EANode, EANodeByType, EAEdge, GraphStoreAdapter } from "../types/coreTypes";

export interface EnrichedIntegrationFlow {
  id: string;
  name: string;
  sourceId: string;
  sourceName: string;
  sourceType: string;
  targetId: string;
  targetName: string;
  targetType: string;
  protocol: string;
  pattern: string;
  initiation: string;
  implementedIn: string;
  clientScriptWarning: boolean;
  viaComponents: Array<{ order: number; id: string; name: string; componentType: string }>;
  transportedInformation: Array<{
    id: string;
    name: string;
    gdpr: boolean;
    article9Sensitive: boolean;
    confidentiality: string;
  }>;
  isExternalCounterpart: boolean;
  counterpartOrgType?: string;
  sendsPersonalDataExternal: boolean;
  sendsArticle9External: boolean;
  dpaMissingWarning: boolean;
  coupling: number;
}

export function analyzeIntegrationsAndExternalFlows(nodes: EANode[], edges: EAEdge[]) {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const flows: EnrichedIntegrationFlow[] = [];

  // 1. Explicit Integration nodes (Zon 2)
  const integrationNodes = nodes.filter((n): n is EANodeByType<"Integration"> => n.type === "Integration");
  for (const integ of integrationNodes) {
    const expEdge = edges.find(e => e.type === "EXPOSED_BY" && e.targetId === integ.id);
    const flowEdge = edges.find(e => e.type === "FLOWS_TO" && e.sourceId === integ.id);
    const src = expEdge ? nodeMap.get(expEdge.sourceId) : undefined;
    const tgt = flowEdge ? nodeMap.get(flowEdge.targetId) : undefined;

    const transpInfos = edges
      .filter(e => e.type === "TRANSPORTS" && e.sourceId === integ.id)
      .map(e => nodeMap.get(e.targetId))
      .filter((n): n is EANodeByType<"Information"> => Boolean(n && n.type === "Information"));

    const viaIds = integ.viaComponentIds || [];
    const viaComponents = viaIds
      .map((cid, idx) => {
        const c = nodeMap.get(cid);
        const componentType = c?.type === "Komponent" ? c.componentType || "Middleware" : "Middleware";
        return c ? { order: idx + 1, id: c.id, name: c.name, componentType } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const isExternal = tgt?.type === "Leverantor" || src?.type === "Leverantor" || integ.networkExposure === "External_Partner";
    const counterpart = tgt?.type === "Leverantor" ? tgt : src?.type === "Leverantor" ? src : undefined;
    const hasPii = transpInfos.some(i => Boolean(i.gdpr));
    const hasArt9 = transpInfos.some(i => Boolean(i.article9Sensitive));
    const implementedIn = integ.implementedIn || "BackendService";

    flows.push({
      id: integ.id,
      name: integ.name,
      sourceId: src?.id || integ.id,
      sourceName: src?.name || "Okänd avsändare",
      sourceType: src?.type || "Applikation",
      targetId: tgt?.id || integ.id,
      targetName: tgt?.name || "Intern konsument",
      targetType: tgt?.type || "Applikation",
      protocol: integ.protocol || "HTTPS",
      pattern: integ.integrationPattern || integ.integrationType || "Sync_REST_API",
      initiation: integ.initiation || "EventDriven",
      implementedIn,
      clientScriptWarning: implementedIn === "ClientScript",
      viaComponents,
      transportedInformation: transpInfos.map(i => ({
        id: i.id,
        name: i.name,
        gdpr: Boolean(i.gdpr),
        article9Sensitive: Boolean(i.article9Sensitive),
        confidentiality: i.confidentiality || "K2"
      })),
      isExternalCounterpart: isExternal,
      counterpartOrgType: counterpart?.organisationType || (isExternal ? "Partner" : undefined),
      sendsPersonalDataExternal: isExternal && hasPii,
      sendsArticle9External: isExternal && hasArt9,
      dpaMissingWarning: isExternal && hasPii && counterpart?.dpaSigned === false,
      coupling: integ.couplingFactor ?? 0.35
    });
  }

  // Group external flows by counterpart organisationType
  const externalByOrgType: Record<string, EnrichedIntegrationFlow[]> = {};
  for (const f of flows.filter(fl => fl.isExternalCounterpart)) {
    const key = f.counterpartOrgType || "Övrig extern part";
    if (!externalByOrgType[key]) externalByOrgType[key] = [];
    externalByOrgType[key].push(f);
  }

  return {
    flows,
    externalPersonalDataFlows: flows.filter(f => f.sendsPersonalDataExternal),
    clientScriptFlows: flows.filter(f => f.clientScriptWarning),
    externalByOrgType
  };
}

export async function ingestDiscoveredNetworkFlow(
  store: GraphStoreAdapter,
  payload: {
    sourceName: string;
    targetName: string;
    protocol?: string;
    pattern?: string;
    viaComponentNames?: string[];
    implementedIn?: string;
    isSingleAppPrivateResource?: boolean;
  }
) {
  if (payload.isSingleAppPrivateResource) {
    return {
      ingested: false,
      skippedBy1To1Rule: true,
      message: `Exkluderad enligt Beslut 1A (1:1-regel): Privat resurs '${payload.targetName}' som enbart nås av '${payload.sourceName}' tillhör applikationens inre kapsling och skapas ej som egen Komponent/Integration.`
    };
  }

  const { nodes } = await store.getGraph();
  const findByName = (name: string) =>
    nodes.find(n => n.name.toLowerCase() === name.toLowerCase() || n.id.toLowerCase() === name.toLowerCase());

  const src = findByName(payload.sourceName);
  const tgt = findByName(payload.targetName);
  const viaIds = (payload.viaComponentNames || [])
    .map(vn => findByName(vn))
    .filter((n): n is EANode => Boolean(n && n.type === "Komponent"))
    .map(n => n.id);

  const integId = `integ-disc-${Date.now()}`;
  const integNode: EANode = {
    id: integId,
    type: "Integration",
    name: `${payload.sourceName} → ${payload.targetName} (${payload.protocol || "HTTPS"})`,
    description: `Maskinellt upptäckt integrationsflöde från nätverks-/gateway-telemetri.`,
    protocol: payload.protocol || "HTTPS",
    integrationPattern: payload.pattern || "Sync_REST_API",
    initiation: "Sync_Request",
    implementedIn: payload.implementedIn || "BackendService",
    viaComponentIds: viaIds,
    couplingFactor: 0.40,
    needsReview: true,
    needsReviewReason: "Maskinellt upptäckt flöde – inväntar arkitektbekräftelse"
  };

  await store.upsertNode(integNode);
  if (src) {
    await store.upsertEdge({ id: `edge-${src.id}-exp-${integId}`, sourceId: src.id, targetId: integId, type: "EXPOSED_BY" });
  }
  if (tgt) {
    await store.upsertEdge({ id: `edge-${integId}-to-${tgt.id}`, sourceId: integId, targetId: tgt.id, type: "FLOWS_TO" });
  }

  return {
    ingested: true,
    skippedBy1To1Rule: false,
    integration: integNode,
    matchedSourceId: src?.id,
    matchedTargetId: tgt?.id,
    matchedViaComponentIds: viaIds
  };
}
