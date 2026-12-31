import type { DecisionScope } from "../../../../shared";
import { createRepositories } from "../../db";
import { HttpDomainError } from "../../db/database";
import {
  getEnrichedDecisionInDb,
  listEnrichedDecisionsInDb
} from "../../services/decisionsEngine";
import {
  isEAObjectType,
  QUALITY_EXCEPTION_SCOPES,
  type QualityExceptionScope
} from "../../types/coreTypes";
import {
  applyDecisionAssessmentsSubmission,
  buildDecisionComparisonMatrix,
  createDefaultAssessments,
  findProcurementAndDecision,
  submitDecisionAssessmentsInDb
} from "../../services/assessmentEngine";
import { getObjectContractTemplate, listObjectContractTemplates } from "../../services/dataQualityEngine";
import {
  buildMarketCandidateProposalInput,
  getProcurementDetail,
  listProcurements,
  prepareRequirementProposalInput,
  proposeMarketCandidateInDb,
  proposeProcurementReviewsForRoleChangesInDb,
  proposeRequirementsWithChecksInDb
} from "../../services/procurementEngine";
import { buildStructuralProposalsBatch } from "../../services/proposalsEngine";
import {
  buildDataQualityAndLeverageReport,
  buildQuestionRegistryReport,
  getQuestionDetailById
} from "../../services/questionRegistryEngine";
import { requireMcpSqlDb, resolveMcpGraph, type McpToolHandler } from "../mcpContext";

const proposeMarketSoundingHandler: McpToolHandler = async (args, context) => {
  const input = {
    procurementId: String(args.procurementId),
    optionName: String(args.optionName),
    vendorName: String(args.vendorName),
    legalName: args.legalName ? String(args.legalName) : undefined,
    domain: String(args.vendorDomain ?? args.domain ?? ""),
    parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
    infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
    assessments: (Array.isArray(args.assessments) ? args.assessments : []) as NonNullable<
      Parameters<typeof proposeMarketCandidateInDb>[1]["assessments"]
    >,
    dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
  };
  const res =
    context.sqlDb || context.requireDatabase
      ? await proposeMarketCandidateInDb(requireMcpSqlDb(context), input)
      : buildStructuralProposalsBatch(buildMarketCandidateProposalInput(input));
  return JSON.stringify(res, null, 2);
};

export const procurementAndQualityHandlers: Record<string, McpToolHandler> = {
  list_decisions: async (args, context) => {
    const db = requireMcpSqlDb(context);
    const items = await listEnrichedDecisionsInDb(db, {
      scope: args.scope ? (String(args.scope) as DecisionScope) : undefined,
      initiativeId: args.initiativeId ? String(args.initiativeId) : undefined
    });
    return JSON.stringify({ decisions: items.map(i => i.decision), items }, null, 2);
  },

  get_decision: async (args, context) => {
    const db = requireMcpSqlDb(context);
    const id = String(args.id || "").trim();
    if (!id) throw new HttpDomainError(400, "id krävs.");
    const detail = await getEnrichedDecisionInDb(db, id);
    if (!detail) throw new HttpDomainError(404, `Beslut '${id}' hittades inte.`);
    return JSON.stringify(detail, null, 2);
  },

  get_procurement: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [procs, inits, versions] = repos
      ? await Promise.all([
          repos.transformation.listProcurements().then(l => l.map(p => p.record)),
          repos.transformation.listInitiatives().then(l => l.map(i => i.record)),
          repos.transformation.listRequirementLibraryVersions()
        ])
      : [undefined, undefined, undefined];
    if (args.procurementId) {
      return JSON.stringify(
        getProcurementDetail(
          String(args.procurementId),
          graph.nodes,
          procs,
          inits,
          versions && versions.length > 0 ? versions : undefined
        ),
        null,
        2
      );
    }
    return JSON.stringify(
      {
        procurements: listProcurements(
          args.initiativeId ? String(args.initiativeId) : undefined,
          graph.nodes,
          procs,
          inits,
          versions && versions.length > 0 ? versions : undefined
        )
      },
      null,
      2
    );
  },

  propose_requirements: async (args, context) => {
    const input = {
      initiativeId: String(args.initiativeId),
      procurementId: args.procurementId ? String(args.procurementId) : undefined,
      dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
      items: (Array.isArray(args.items) ? args.items : []) as Parameters<
        typeof proposeRequirementsWithChecksInDb
      >[1]["items"]
    };
    if (context.sqlDb || context.requireDatabase) {
      const res = await proposeRequirementsWithChecksInDb(requireMcpSqlDb(context), input);
      return JSON.stringify(res, null, 2);
    }
    const prep = prepareRequirementProposalInput(input);
    const batch = buildStructuralProposalsBatch({
      batchTitle: `Kravförslag: ${input.procurementId || input.initiativeId}`,
      agentSource: "Kravurval Agent",
      dryRun: input.dryRun,
      items: prep.proposalItems
    });
    return JSON.stringify(
      {
        dryRun: input.dryRun,
        procurementId: input.procurementId,
        duplicateWarnings: prep.duplicateWarnings,
        versionAdvice: prep.versionNotice?.summaryText || "Upphandlingen använder senaste kravbiblioteksversion.",
        conflictGuardActive: Boolean(prep.guard?.conflictDeclared),
        batch
      },
      null,
      2
    );
  },

  propose_procurement_reviews: async (args, context) => {
    const initiativeId = String(args.initiativeId);
    const opts = {
      procurementId: args.procurementId ? String(args.procurementId) : undefined,
      dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
    };
    if (context.sqlDb || context.requireDatabase) {
      const res = await proposeProcurementReviewsForRoleChangesInDb(
        requireMcpSqlDb(context),
        initiativeId,
        opts
      );
      return JSON.stringify(res, null, 2);
    }
    return JSON.stringify({ dryRun: opts.dryRun, createdCount: 0, proposals: [] }, null, 2);
  },

  propose_candidate: async (args, context) => {
    const input = {
      procurementId: String(args.procurementId),
      optionName: String(args.optionName),
      vendorName: String(args.vendorName),
      legalName: args.legalName ? String(args.legalName) : undefined,
      domain: String(args.vendorDomain ?? args.domain ?? ""),
      parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
      infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
      productName: args.productName ? String(args.productName) : undefined,
      dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
    };
    const res =
      context.sqlDb || context.requireDatabase
        ? await proposeMarketCandidateInDb(requireMcpSqlDb(context), input)
        : buildStructuralProposalsBatch(buildMarketCandidateProposalInput(input));
    return JSON.stringify(res, null, 2);
  },

  propose_market_sounding: proposeMarketSoundingHandler,
  propose_sondering: proposeMarketSoundingHandler,

  get_decision_assessment: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    let procs;
    let inits;
    let assessments;
    let versions;
    let customReqs;
    if (repos) {
      const [pList, iList, vList, cList] = await Promise.all([
        repos.transformation.listProcurements(),
        repos.transformation.listInitiatives(),
        repos.transformation.listRequirementLibraryVersions(),
        repos.transformation.listCustomRequirements()
      ]);
      procs = pList.map(p => p.record);
      inits = iList.map(i => i.record);
      versions = vList;
      customReqs = cList;
      const target = findProcurementAndDecision(
        String(args.decisionOrProcId),
        args.procurementId ? String(args.procurementId) : undefined,
        procs
      );
      assessments = (await repos.transformation.listAssessmentsForProcurement(target.proc.id)).map(
        a => a.record
      );
    }
    const matrix = buildDecisionComparisonMatrix(
      String(args.decisionOrProcId),
      graph.nodes,
      args.procurementId ? String(args.procurementId) : undefined,
      procs,
      assessments,
      inits,
      versions,
      customReqs
    );
    return JSON.stringify(matrix, null, 2);
  },

  submit_decision_assessment: async (args, context) => {
    const input = {
      decisionOrProcId: String(args.decisionOrProcId),
      optionId: args.optionId ? String(args.optionId) : undefined,
      reviewedObjectId: args.reviewedObjectId ? String(args.reviewedObjectId) : undefined,
      actor: args.actor ? String(args.actor) : "MCP Bedömningsagent",
      dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
      rows: (Array.isArray(args.rows) ? args.rows : []) as Parameters<
        typeof submitDecisionAssessmentsInDb
      >[1]["rows"]
    };
    if (context.sqlDb || context.requireDatabase) {
      const out = await submitDecisionAssessmentsInDb(requireMcpSqlDb(context), input);
      return JSON.stringify(out, null, 2);
    }
    const { proc, decision } = findProcurementAndDecision(input.decisionOrProcId);
    const out = applyDecisionAssessmentsSubmission(
      proc,
      decision,
      createDefaultAssessments(),
      input
    ).summary;
    return JSON.stringify(out, null, 2);
  },

  list_questions: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const report = buildQuestionRegistryReport(graph.nodes, graph.edges, {
      personas: args.persona ? [String(args.persona)] : undefined,
      themeId: args.themeId ? String(args.themeId) : undefined
    });
    return JSON.stringify(report, null, 2);
  },

  get_question_readiness: async (args, context) => {
    const graph = await resolveMcpGraph(context);
    const det = getQuestionDetailById(String(args.questionId), graph.nodes, graph.edges);
    if (!det) throw new Error(`Fråga '${args.questionId}' hittades inte.`);
    return JSON.stringify(det, null, 2);
  },

  get_data_quality_leverage: async (_args, context) => {
    const graph = await resolveMcpGraph(context);
    const repos = context.sqlDb ? createRepositories(context.sqlDb) : null;
    const [relationReviews, qualityExceptions] = repos
      ? await Promise.all([
          repos.graph.listRelationReviews(),
          repos.governance.listQualityExceptions()
        ])
      : [undefined, undefined];
    return JSON.stringify(
      buildDataQualityAndLeverageReport(graph.nodes, graph.edges, {
        relationReviews,
        qualityExceptions
      }),
      null,
      2
    );
  },

  list_quality_exceptions: async (args, context) => {
    const db = requireMcpSqlDb(context);
    const objectId = args.objectId ? String(args.objectId) : undefined;
    const objectType =
      args.objectType && isEAObjectType(String(args.objectType))
        ? (String(args.objectType) as import("../../types/coreTypes").EAObjectType)
        : undefined;
    const rawScope = args.exceptionScope ? String(args.exceptionScope) : "";
    const exceptionScope = (QUALITY_EXCEPTION_SCOPES as readonly string[]).includes(rawScope)
      ? (rawScope as QualityExceptionScope)
      : undefined;
    const exceptions = await createRepositories(db).governance.listQualityExceptions({
      objectId,
      objectType,
      exceptionScope
    });
    return JSON.stringify({ exceptions }, null, 2);
  },

  get_contract_template: async args => {
    if (args.objectType) {
      const tpl = getObjectContractTemplate(String(args.objectType));
      if (!tpl) throw new Error(`Okänd objekttyp '${args.objectType}'.`);
      return JSON.stringify(tpl, null, 2);
    }
    return JSON.stringify({ templates: listObjectContractTemplates() }, null, 2);
  }
};
