import { createRepositories, createSqlGraphStoreAdapter } from "../../db";
import { buildCapabilityPortfolioMap } from "../../services/capabilityMapEngine";
import { buildInformationHierarchyReport } from "../../services/dataQualityEngine";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP,
  type EntraAppDumpEntry
} from "../../services/entraIngestEngine";
import {
  runEcosystemHorizonScanInDb,
  type HorizonSeverity,
  type RawEcosystemSignal
} from "../../services/horizonEngine";
import { analyzeIntegrationsAndExternalFlows } from "../../services/integrationAnalysis";
import { buildLifecycleHorizonReport, syncEndOfLifeProducts } from "../../services/lifecycleEngine";
import { buildCrossMatrix, type MatrixPresetId } from "../../services/matrixEngine";
import {
  buildCrossDomainSeamsAndOverlap,
  buildProductDomainPortfolio
} from "../../services/productDomainEngine";
import { buildStewardshipAndQualitySummary } from "../../services/sealEngine";
import {
  scanAndIngestVersions,
  type CloudRuntimeSpecInput,
  type ManifestArtifactInput
} from "../../services/versionDiscoveryEngine";
import type {
  CapabilityCategory,
  CapabilityPerspective,
  EANode,
  GraphStoreAdapter
} from "../../types/coreTypes";
import { requireMcpSqlDb, resolveMcpGraph, type McpContext, type McpToolHandler } from "../mcpContext";

function resolveIngestAdapter(
  context: McpContext,
  fallbackGraph: { nodes: EANode[]; edges: import("../../types/coreTypes").EAEdge[] }
): GraphStoreAdapter {
  if (context.graphStoreAdapter) {
    return context.graphStoreAdapter;
  }
  if (context.sqlDb) {
    return createSqlGraphStoreAdapter(context.sqlDb);
  }
  return {
    getGraph: async () => fallbackGraph,
    upsertNode: async n => n,
    deleteNode: async () => {},
    upsertEdge: async e => e,
    deleteEdge: async () => {}
  };
}

export const portfolioAndIngestHandlers: Record<string, McpToolHandler> = {
  get_matrix: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [versions, bindings] = repos
      ? await Promise.all([repos.portfolio.listComponentVersions(), repos.portfolio.listObjectComponentVersions()])
      : [undefined, undefined];
    const matrix = buildCrossMatrix(graph.nodes, graph.edges, {
      preset: (args.preset || "app_x_capability") as MatrixPresetId,
      rowType: args.rowType,
      colType: args.colType,
      transpose: Boolean(args.transpose),
      gapsFirst: args.gapsFirst !== false,
      domainId: args.domainId,
      versions,
      bindings
    });
    return JSON.stringify(matrix, null, 2);
  },

  get_data_quality: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [versions, bindings] = repos
      ? await Promise.all([repos.portfolio.listComponentVersions(), repos.portfolio.listObjectComponentVersions()])
      : [undefined, undefined];
    const stewardship = buildStewardshipAndQualitySummary(graph.nodes, graph.edges, args.teamId, {
      versions,
      bindings
    });
    const lifecycle = buildLifecycleHorizonReport(graph.nodes, graph.edges, new Date(), versions, bindings);
    const infoMatrix = buildCrossMatrix(graph.nodes, graph.edges, {
      preset: "app_x_information",
      versions,
      bindings
    });
    const infoHierarchy = buildInformationHierarchyReport(graph.nodes, graph.edges);
    const integrations = analyzeIntegrationsAndExternalFlows(graph.nodes, graph.edges);

    return JSON.stringify(
      {
        stewardship: {
          totalTracked: stewardship.totalTracked,
          confirmedCount: stewardship.confirmedCount,
          needsReviewCount: stewardship.needsReviewCount,
          unconfirmedCount: stewardship.unconfirmedCount,
          orphanObjects: stewardship.orphanObjects,
          byTeam: stewardship.byTeam
        },
        lifecycleGaps: {
          unknownVersionGaps: lifecycle.unknownVersionGaps,
          timeToReview: lifecycle.timeToReview.map(t => ({
            objectId: t.objectId,
            objectType: t.objectType,
            appId: t.appId,
            appName: t.appName,
            timeAction: t.timeAction,
            riskLevel: t.riskLevel,
            governingComponent: t.governingComponent
          })),
          alreadyExpiredCount: lifecycle.alreadyExpired.length
        },
        informationHierarchy: {
          totalNodes: infoHierarchy.totalNodes,
          unassessedTriStateCount: infoHierarchy.unassessedTriStateCount,
          nodesWithUnassessedFlagsCount: infoHierarchy.nodesWithUnassessedFlagsCount
        },
        informationMasterAnomalies: infoMatrix.anomalies,
        externalPersonalDataFlows: integrations.externalPersonalDataFlows.map(f => ({
          id: f.id,
          name: f.name,
          counterpartOrgType: f.counterpartOrgType,
          dpaMissingWarning: f.dpaMissingWarning
        }))
      },
      null,
      2
    );
  },

  get_capability_map: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [initiatives, replacementCandidates, versions, bindings, unmappedFindings] = repos
      ? await Promise.all([
          repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
          repos.portfolio.listReplacementCandidates(),
          repos.portfolio.listComponentVersions(),
          repos.portfolio.listObjectComponentVersions(),
          repos.graph.listUnmappedCapabilityFindings()
        ])
      : [undefined, undefined, undefined, undefined, undefined];
    const levelNum = typeof args.level === "number" && Number.isInteger(args.level) && args.level >= 1 ? args.level : undefined;
    const report = buildCapabilityPortfolioMap({
      nodes: graph.nodes,
      edges: graph.edges,
      initiatives,
      replacementCandidates,
      versions,
      bindings,
      unmappedFindings,
      filters: {
        domainId: typeof args.domainId === "string" ? args.domainId : undefined,
        level: levelNum,
        perspective:
          args.perspective === "Business" || args.perspective === "Platform"
            ? (args.perspective as CapabilityPerspective)
            : undefined,
        capabilityCategory:
          args.capabilityCategory === "Core" ||
          args.capabilityCategory === "Supporting" ||
          args.capabilityCategory === "Management"
            ? (args.capabilityCategory as CapabilityCategory)
            : undefined,
        isDraft: typeof args.isDraft === "boolean" ? args.isDraft : undefined,
        coverageStatus:
          args.coverageStatus === "covered" ||
          args.coverageStatus === "phase_out_risk" ||
          args.coverageStatus === "uncovered"
            ? args.coverageStatus
            : undefined,
        q: typeof args.q === "string" ? args.q : undefined
      }
    });
    return JSON.stringify(report, null, 2);
  },

  get_lifecycle_horizon: async (_args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [versions, bindings] = repos
      ? await Promise.all([repos.portfolio.listComponentVersions(), repos.portfolio.listObjectComponentVersions()])
      : [undefined, undefined];
    const report = buildLifecycleHorizonReport(graph.nodes, graph.edges, new Date(), versions, bindings);
    return JSON.stringify(report, null, 2);
  },

  sync_component_eol: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const existingVersions = repos ? await repos.portfolio.listComponentVersions() : undefined;
    const synced = await syncEndOfLifeProducts(graph.nodes, args.slug, existingVersions);
    if (repos && synced.updatedCount > 0) {
      await repos.portfolio.upsertComponentVersionsBatch(synced.versions);
    }
    return JSON.stringify(synced, null, 2);
  },

  scan_ecosystem_horizon_changes: async (args, context) => {
    const scanReport = await runEcosystemHorizonScanInDb(requireMcpSqlDb(context), {
      minSeverity: args.minSeverity as HorizonSeverity | undefined,
      applyGovernanceEffects: args.applyGovernanceEffects !== false,
      customSignals: args.customSignals as RawEcosystemSignal[] | undefined
    });
    return JSON.stringify(scanReport, null, 2);
  },

  get_entra_sso_compliance: async (_args, context) => {
    const graph = await resolveMcpGraph(context);
    return JSON.stringify(buildEntraSsoOverview(graph.nodes), null, 2);
  },

  ingest_entra_applications: async (args, context) => {
    const fallbackGraph = await resolveMcpGraph(context);
    const adapter = resolveIngestAdapter(context, fallbackGraph);
    const entries = (Array.isArray(args.entries) && args.entries.length > 0
      ? args.entries
      : SAMPLE_ENTRA_APP_DUMP) as EntraAppDumpEntry[];
    const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
    const res = await ingestEntraApplications(adapter, entries, {
      dryRun,
      agentSource: args.agentSource || "MCP Entra Ingest",
      sqlDb: context.sqlDb
    });
    return JSON.stringify(res, null, 2);
  },

  scan_repo_versions: async (args, context) => {
    const fallbackGraph = await resolveMcpGraph(context);
    const adapter = resolveIngestAdapter(context, fallbackGraph);
    const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
    const res = await scanAndIngestVersions(adapter, {
      targetObjectId: String(args.targetObjectId),
      artifacts: args.artifacts as ManifestArtifactInput[] | undefined,
      cloudRuntime: args.cloudRuntime as CloudRuntimeSpecInput | undefined,
      dryRun,
      sqlDb: context.sqlDb
    });
    return JSON.stringify(res, null, 2);
  },

  get_product_domain_portfolio: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [inits, versions, bindings] = repos
      ? await Promise.all([
          repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
          repos.portfolio.listComponentVersions(),
          repos.portfolio.listObjectComponentVersions()
        ])
      : [undefined, undefined, undefined];
    const res = buildProductDomainPortfolio(graph.nodes, graph.edges, {
      domainId: args.domainId ? String(args.domainId) : undefined,
      includeDescendants: args.includeDescendants !== false,
      initiatives: inits,
      versions,
      bindings
    });
    return JSON.stringify(res, null, 2);
  },

  get_cross_domain_seams: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const res = buildCrossDomainSeamsAndOverlap(
      graph.nodes,
      graph.edges,
      args.domainId ? String(args.domainId) : undefined
    );
    return JSON.stringify(res, null, 2);
  }
};
