import { createRepositories } from "../../db";
import {
  createDefaultInitiatives,
  detectPortfolioIntersections,
  findOtherInitiativesTouchingObject,
  getDerivedImpactBfs,
  getInitiativeCapabilityOverlap,
  listInitiatives
} from "../../services/initiativesEngine";
import {
  buildStructuralProposalsBatch,
  createDefaultStructuralProposals,
  submitStructuralProposalsBatchInDb
} from "../../services/proposalsEngine";
import {
  compareRequirementVersions,
  getRequirementsForVersion,
  listRequirementLibraryVersions,
  type DeliveryForm
} from "../../services/requirementsEngine";
import type { EAEdge, EANode } from "../../types/coreTypes";
import { requireMcpSqlDb, resolveMcpGraph, type McpToolHandler } from "../mcpContext";

export const initiativesAndGovernanceHandlers: Record<string, McpToolHandler> = {
  list_initiatives: async (_args, context) => {
    const inits = context.sqlDb
      ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
      : undefined;
    return JSON.stringify(listInitiatives(undefined, inits), null, 2);
  },

  list_intersections: async (_args, context) => {
    const graph = await resolveMcpGraph(context);
    const inits = context.sqlDb
      ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
      : undefined;
    return JSON.stringify(
      { intersections: detectPortfolioIntersections(graph.nodes, graph.edges, inits) },
      null,
      2
    );
  },

  get_initiative_overlap: async (_args, context) => {
    const graph = await resolveMcpGraph(context);
    const inits = context.sqlDb
      ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
      : undefined;
    return JSON.stringify(
      { overlap: getInitiativeCapabilityOverlap(graph.nodes, graph.edges, inits) },
      null,
      2
    );
  },

  get_derived_impact: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const inits = context.sqlDb
      ? (await createRepositories(context.sqlDb).transformation.listInitiatives()).map(i => i.record)
      : undefined;
    const derived = getDerivedImpactBfs(
      String(args.initiativeId || ""),
      graph.nodes,
      graph.edges,
      {
        maxHops: args.maxHops !== undefined ? Number(args.maxHops) : undefined,
        optionId: args.optionId ? String(args.optionId) : undefined
      },
      inits
    );
    return JSON.stringify(derived, null, 2);
  },

  list_requirement_libraries: async (_args, context) => {
    const versions = context.sqlDb
      ? await createRepositories(context.sqlDb).transformation.listRequirementLibraryVersions()
      : undefined;
    return JSON.stringify(
      listRequirementLibraryVersions(versions && versions.length > 0 ? versions : undefined),
      null,
      2
    );
  },

  get_requirements: async (args, context) => {
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [versions, custom] = repos
      ? await Promise.all([
          repos.transformation.listRequirementLibraryVersions(),
          repos.transformation.listCustomRequirements()
        ])
      : [undefined, undefined];
    return JSON.stringify(
      getRequirementsForVersion(
        {
          versionNumber: args.versionNumber !== undefined ? Number(args.versionNumber) : undefined,
          area: args.area ? String(args.area) : undefined,
          deliveryForm: (args.deliveryForm ?? args.leveransform) as DeliveryForm | undefined,
          initiativeId: args.initiativeId ? String(args.initiativeId) : undefined
        },
        versions && versions.length > 0 ? versions : undefined,
        custom
      ),
      null,
      2
    );
  },

  compare_requirement_versions: async (args, context) => {
    const versions = context.sqlDb
      ? await createRepositories(context.sqlDb).transformation.listRequirementLibraryVersions()
      : undefined;
    return JSON.stringify(
      compareRequirementVersions(
        Number(args.fromVersion),
        Number(args.toVersion),
        versions && versions.length > 0 ? versions : undefined
      ),
      null,
      2
    );
  },

  list_proposals: async (args, context) => {
    if (context.sqlDb || context.requireDatabase) {
      const repos = createRepositories(requireMcpSqlDb(context));
      const allEntries = await repos.governance.listProposals({
        category: "structural",
        status:
          args.status === "pending" || args.status === "accepted" || args.status === "rejected"
            ? args.status
            : undefined
      });
      const entries = args.batchId
        ? allEntries.filter(e => e.category === "structural" && e.record.batchId === args.batchId)
        : allEntries;
      const ignored = await repos.governance.listIgnoredDedupKeys();
      return JSON.stringify(
        {
          proposals: entries.map(e => e.record),
          ignoredKeys: ignored.map(dedupKey => ({ dedupKey }))
        },
        null,
        2
      );
    }
    return JSON.stringify({ proposals: createDefaultStructuralProposals(), ignoredKeys: [] }, null, 2);
  },

  propose_relation: async (args, context) => {
    const kind = args.action === "TaBortRelation" ? "TaBortRelation" : "NyRelation";
    const batchInput = {
      batchId: args.batchId,
      batchTitle: args.batchTitle || "MCP Relationsförslag",
      agentSource: "MCP Agent",
      dryRun: Boolean(args.dryRun),
      items: [
        {
          proposalKind: kind as "NyRelation" | "TaBortRelation",
          confidence: args.confidence !== undefined ? Number(args.confidence) : 85,
          rationale: String(args.rationale || "MCP-förslag"),
          targetEdgeId: args.targetEdgeId ? String(args.targetEdgeId) : undefined,
          edgePayload:
            kind === "NyRelation"
              ? {
                  id: `edge-mcp-${Date.now()}`,
                  sourceId: String(args.sourceId || ""),
                  targetId: String(args.targetId || ""),
                  type: (args.edgeType ? String(args.edgeType) : "INTEGRATES") as EAEdge["type"],
                  coupling: args.coupling !== undefined ? Number(args.coupling) : undefined,
                  contract: (args.contract ?? args.kontrakt) as EAEdge["contract"],
                  kontrakt: (args.contract ?? args.kontrakt) as EAEdge["kontrakt"]
                }
              : undefined
        }
      ]
    };
    const res =
      context.sqlDb || context.requireDatabase
        ? await submitStructuralProposalsBatchInDb(requireMcpSqlDb(context), batchInput)
        : buildStructuralProposalsBatch(batchInput);
    return JSON.stringify(res, null, 2);
  },

  propose_object: async (args, context) => {
    const batchInput = {
      batchId: args.batchId,
      batchTitle: args.batchTitle || "MCP Objektförslag",
      agentSource: "MCP Agent",
      dryRun: Boolean(args.dryRun),
      items: [
        {
          proposalKind: "NyttObjekt" as const,
          confidence: args.confidence !== undefined ? Number(args.confidence) : 85,
          rationale: String(args.rationale || "MCP-förslag"),
          nodePayload: {
            id: `node-mcp-${Date.now()}`,
            type: (args.type ? String(args.type) : "Applikation") as EANode["type"],
            name: String(args.name || "Namnlöst objekt"),
            description: args.description ? String(args.description) : ""
          }
        }
      ]
    };
    const res =
      context.sqlDb || context.requireDatabase
        ? await submitStructuralProposalsBatchInDb(requireMcpSqlDb(context), batchInput)
        : buildStructuralProposalsBatch(batchInput);
    return JSON.stringify(res, null, 2);
  },

  propose_impacts: async (args, context) => {
    const inits =
      context.sqlDb || context.requireDatabase
        ? (await createRepositories(requireMcpSqlDb(context)).transformation.listInitiatives()).map(i => i.record)
        : createDefaultInitiatives();
    const batchInput = {
      batchId: args.batchId,
      batchTitle: args.batchTitle || `Påverkansförslag för ${args.initiativeId}`,
      agentSource: "MCP Impact Agent",
      dryRun: Boolean(args.dryRun),
      alsoAffectedLookup: (objId: string, excludeId: string) =>
        findOtherInitiativesTouchingObject(objId, excludeId, inits),
      items: (args.impacts || []).map((imp: Record<string, unknown>) => ({
        proposalKind: "Paverkan" as const,
        confidence: 88,
        rationale: String(imp.rationale || `Föreslagen påverkan (${String(imp.changeType || "")})`),
        impactPayload: {
          initiativeId: String(args.initiativeId || ""),
          objectId: String(imp.objectId || ""),
          objectName: String(imp.objectName || ""),
          objectType: String(imp.objectType || "Applikation"),
          changeType: String(imp.changeType || "Förändras") as
            | "Införs"
            | "Förändras"
            | "Avvecklas"
            | "Tar över"
            | "Ej påverkad",
          changeCategories: imp.changeCategories as string[] | undefined,
          optionIds: imp.optionIds as string[] | undefined,
          replacesObjectId: imp.replacesObjectId as string | undefined
        }
      }))
    };
    const res = context.sqlDb
      ? await submitStructuralProposalsBatchInDb(context.sqlDb, batchInput)
      : buildStructuralProposalsBatch(batchInput);
    return JSON.stringify(res, null, 2);
  }
};
