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
import { HttpDomainError } from "../../db/database";
import { requireMcpSqlDb, resolveMcpGraph, type McpToolArgs, type McpToolHandler } from "../mcpContext";

async function submitImpactProposalsViaMcp(
  args: McpToolArgs,
  context: Parameters<McpToolHandler>[1],
  options: { defaultDryRun: boolean }
) {
  const graph = await resolveMcpGraph(context);
  const nodesById = new Map(graph.nodes.map(n => [n.id, n]));
  const inits =
    context.sqlDb || context.requireDatabase
      ? (await createRepositories(requireMcpSqlDb(context)).transformation.listInitiatives()).map(i => i.record)
      : createDefaultInitiatives();

  const rawList: Array<Record<string, unknown>> = Array.isArray(args.impacts)
    ? (args.impacts as Array<Record<string, unknown>>)
    : [
        {
          objectId: args.objectId,
          objectName: args.objectName,
          objectType: args.objectType,
          changeType: args.changeType,
          changeCategories: args.changeCategories,
          stepId: args.stepId,
          optionId: args.optionId,
          optionIds: args.optionIds,
          replacesObjectId: args.replacesObjectId,
          hasMastershipChange: args.hasMastershipChange,
          informationId: args.informationId,
          rationale: args.rationale
        }
      ];

  const items = rawList.map((imp) => {
    const objectId = String(imp.objectId || "");
    const gNode = nodesById.get(objectId);
    const categories = Array.isArray(imp.changeCategories) ? (imp.changeCategories as string[]) : undefined;
    const hasMastership = Boolean(imp.hasMastershipChange || categories?.includes("Masterskap"));
    const infoId = imp.informationId ? String(imp.informationId) : undefined;
    if (hasMastership) {
      const infoNode = infoId ? nodesById.get(infoId) : undefined;
      if (!infoNode || infoNode.type !== "Information") {
        throw new HttpDomainError(
          400,
          "Påverkan med 'Masterskap' (eller hasMastershipChange: true) måste ange ett giltigt informationId till ett Informationsobjekt."
        );
      }
    }
    return {
      proposalKind: "Paverkan" as const,
      confidence: 88,
      rationale: String(imp.rationale || `Föreslagen påverkan (${String(imp.changeType || "")})`),
      impactPayload: {
        initiativeId: String(args.initiativeId || ""),
        objectId,
        objectName: String(imp.objectName || gNode?.name || objectId),
        objectType: String(imp.objectType || gNode?.type || "Applikation"),
        changeType: String(imp.changeType || "Förändras") as
          | "Införs"
          | "Förändras"
          | "Avvecklas"
          | "Tar över"
          | "Ej påverkad",
        changeCategories: categories,
        stepId: imp.stepId ? String(imp.stepId) : undefined,
        optionId: imp.optionId ? String(imp.optionId) : undefined,
        optionIds: imp.optionIds as string[] | undefined,
        replacesObjectId: imp.replacesObjectId ? String(imp.replacesObjectId) : undefined,
        ...(hasMastership ? { hasMastershipChange: true } : {}),
        ...(infoId ? { informationId: infoId } : {})
      }
    };
  });

  const batchInput = {
    batchId: args.batchId ? String(args.batchId) : undefined,
    batchTitle: args.batchTitle ? String(args.batchTitle) : `Påverkansförslag för ${String(args.initiativeId || "")}`,
    agentSource: "MCP Impact Agent",
    dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : options.defaultDryRun,
    alsoAffectedLookup: (objId: string, excludeId: string) =>
      findOtherInitiativesTouchingObject(objId, excludeId, inits),
    items
  };
  const res = context.sqlDb
    ? await submitStructuralProposalsBatchInDb(context.sqlDb, batchInput)
    : buildStructuralProposalsBatch(batchInput);
  return JSON.stringify({ ...res, created: res.proposals }, null, 2);
}

export const initiativesAndGovernanceHandlers: Record<string, McpToolHandler> = {
  list_initiatives: async (_args, context) => {
    const repo = context.sqlDb ? createRepositories(context.sqlDb).transformation : null;
    const [inits, decs] = repo
      ? await Promise.all([
          repo.listInitiatives().then(l => l.map(i => i.record)),
          repo.listDecisions().then(l => new Map(l.map(d => [d.record.id, d.record])))
        ])
      : [undefined, undefined];
    return JSON.stringify(listInitiatives(undefined, inits, decs), null, 2);
  },

  list_initiative_steps: async (args, context) => {
    const db = requireMcpSqlDb(context);
    const initiativeId = String(args.initiativeId || "").trim();
    if (!initiativeId) throw new HttpDomainError(400, "initiativeId krävs.");
    const steps = await createRepositories(db).transformation.listInitiativeSteps(initiativeId);
    return JSON.stringify({ initiativeId, steps }, null, 2);
  },

  list_document_links: async (args, context) => {
    const db = requireMcpSqlDb(context);
    const documentLinks = await createRepositories(db).transformation.listDocumentLinks({
      initiativeId: args.initiativeId ? String(args.initiativeId) : undefined,
      decisionId: args.decisionId ? String(args.decisionId) : undefined
    });
    return JSON.stringify({ documentLinks }, null, 2);
  },

  list_intersections: async (_args, context) => {
    const graph = await resolveMcpGraph(context);
    const repo = context.sqlDb ? createRepositories(context.sqlDb).transformation : null;
    const [inits, decs] = repo
      ? await Promise.all([
          repo.listInitiatives().then(l => l.map(i => i.record)),
          repo.listDecisions().then(l => new Map(l.map(d => [d.record.id, d.record])))
        ])
      : [undefined, undefined];
    return JSON.stringify(
      { intersections: detectPortfolioIntersections(graph.nodes, graph.edges, inits, decs) },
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

  propose_impacts: async (args, context) =>
    submitImpactProposalsViaMcp(args, context, { defaultDryRun: false }),

  propose_initiative_impact: async (args, context) =>
    submitImpactProposalsViaMcp(args, context, { defaultDryRun: true })
};
