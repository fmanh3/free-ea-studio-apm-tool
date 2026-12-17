import { AGENT_GUIDE, MODEL_GUIDE } from "../guides";
import type { WorkspaceCanvasNode } from "../../services/eaWorkspaceEngine";
import { resolveEdgeContract } from "../../types/coreTypes";
import {
  getActiveBoards,
  resolveBoardAndPage,
  resolveMcpGraph,
  type McpToolHandler
} from "../mcpContext";

export const guidesAndModelHandlers: Record<string, McpToolHandler> = {
  get_agent_guide: async () => AGENT_GUIDE,

  get_model_guide: async () => MODEL_GUIDE,

  get_vocabulary: async () =>
    JSON.stringify(
      {
        objectTypes: [
          { kind: "process", label: "Process", layer: "business" },
          { kind: "actor", label: "Aktör", layer: "business" },
          { kind: "team", label: "Team", layer: "business" },
          { kind: "person", label: "Person", layer: "business" },
          { kind: "vendor", label: "Leverantör", layer: "business" },
          { kind: "role", label: "Roll", layer: "business" },
          { kind: "service", label: "Verksamhetstjänst", layer: "business" },
          { kind: "application", label: "Applikation", layer: "application" },
          { kind: "integration", label: "Integration", layer: "application" },
          { kind: "applicationService", label: "Applikationstjänst", layer: "application" },
          { kind: "component", label: "Komponent", layer: "application" },
          { kind: "information", label: "Informationsobjekt", layer: "business" },
          { kind: "technology", label: "Tekniknod", layer: "technology" },
          { kind: "productArea", label: "Produktområde (Domän)", layer: "strategy" },
          { kind: "capability", label: "Förmåga", layer: "strategy" },
          { kind: "goal", label: "Mål", layer: "strategy" },
          { kind: "outcome", label: "Utfall", layer: "strategy" }
        ],
        relationTypes: [
          { kind: "precedes", label: "Kommer före" },
          { kind: "serves", label: "Betjänar" },
          { kind: "realizes", label: "Realiserar" },
          { kind: "supports", label: "Stödjer" },
          { kind: "dependsOn", label: "Kritiskt beroende (Blast Radius)" },
          { kind: "dataFlow", label: "Dataflöde / Integration" },
          { kind: "composition", label: "Består av" },
          { kind: "replaces", label: "Ersätts av (Generationsväxling)" },
          { kind: "association", label: "Relaterar till" }
        ]
      },
      null,
      2
    ),

  find_apm: async (args, context) => {
    const graphData = await resolveMcpGraph(context);
    const q = String(args.query || "").toLowerCase();
    const typeFilter = args.type ? String(args.type).trim().toLowerCase() : "";

    const normalizeType = (t: string) => {
      const lower = t.toLowerCase();
      if (lower === "tjänst" || lower === "tjanst") return "service";
      if (lower === "förmåga" || lower === "formaga") return "capability";
      return lower;
    };

    const matches = (graphData.nodes || []).filter(item => {
      const itemName = String(item.name || "").toLowerCase();
      const itemId = String(item.id || "").toLowerCase();
      const itemDesc = String(item.description || (item as { desc?: string }).desc || "").toLowerCase();
      const itemType = String(item.type || "").toLowerCase();

      const queryMatch = !q || itemName.includes(q) || itemId.includes(q) || itemDesc.includes(q);
      const typeMatch =
        !typeFilter || normalizeType(itemType) === normalizeType(typeFilter) || itemType.includes(typeFilter);
      return queryMatch && typeMatch;
    });

    return JSON.stringify(matches, null, 2);
  },

  compare_apm: async (args, context) => {
    const activeBoards = await getActiveBoards(context);
    const { page } = resolveBoardAndPage(activeBoards, args.boardId, args.pageId);
    const graphData = await resolveMcpGraph(context);

    const apmIdToNodeMap = new Map<string, WorkspaceCanvasNode>();
    (page.nodes || []).forEach(n => {
      const ref = n.data?.reference || n.data?.apmId;
      if (ref) apmIdToNodeMap.set(String(ref), n);
    });

    const drawnPairs = new Set<string>();
    (page.edges || []).forEach(e => {
      const src = (page.nodes || []).find(n => n.id === e.source);
      const tgt = (page.nodes || []).find(n => n.id === e.target);
      const srcRef = src?.data?.reference || src?.data?.apmId;
      const tgtRef = tgt?.data?.reference || tgt?.data?.apmId;
      if (srcRef && tgtRef) drawnPairs.add(`${srcRef}->${tgtRef}`);
    });

    const missing: Array<{ sourceApmId: string; targetApmId: string; type: string; label: string }> = [];
    const canonicalPairs = new Set<string>();
    (graphData.edges || []).forEach(r => {
      canonicalPairs.add(`${r.sourceId}->${r.targetId}`);
      if (apmIdToNodeMap.has(r.sourceId) && apmIdToNodeMap.has(r.targetId)) {
        if (!drawnPairs.has(`${r.sourceId}->${r.targetId}`)) {
          missing.push({
            sourceApmId: r.sourceId,
            targetApmId: r.targetId,
            type: r.type || "INTEGRATES",
            label: resolveEdgeContract(r) || r.type || "Koppling"
          });
        }
      }
    });

    const sketchOnly = Array.from(drawnPairs)
      .filter(pair => !canonicalPairs.has(pair))
      .map(pair => ({ pair }));

    return JSON.stringify(
      {
        linkedCanvasNodesCount: apmIdToNodeMap.size,
        missingCanonicalRelations: missing,
        sketchOnlyRelations: sketchOnly,
        diffCount: missing.length + sketchOnly.length
      },
      null,
      2
    );
  },

  propose_field_value: async (args, context) => {
    if (!context.createProposal) {
      throw new Error("Förslags-API (createProposal) är inte aktiverat i denna MCP-kontext.");
    }
    const created = await context.createProposal({
      objectId: String(args.objectId),
      fieldName: String(args.fieldName),
      proposedValue: String(args.proposedValue),
      source: args.source ? String(args.source) : "MCP Agent",
      rationale: args.rationale ? String(args.rationale) : "Föreslaget via MCP propose_field_value",
      confidence: typeof args.confidence === "number" ? args.confidence : 85,
      agentSource: "MCP Agent (propose_field_value)"
    });
    return JSON.stringify(created, null, 2);
  }
};
