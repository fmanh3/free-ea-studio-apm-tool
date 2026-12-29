import crypto from "crypto";
import {
  OBJECT_TYPE_LABELS,
  deriveTechnicalObjectSecurity,
  type EAEdge,
  type EANode,
  type TechnicalPortfolioCapabilityRefDto,
  type TechnicalPortfolioItemDto,
  type TechnicalPortfolioRefDto,
  type TechnicalPortfolioResponseDto,
  type TechnicalRelationReviewDto,
  type TechnicalRelationReviewStatusDto
} from "../types/coreTypes";
import { computeCapabilityCoverage } from "./capabilityRealisation";
import { HttpDomainError, type SqlDatabase } from "../db/database";
import { createGraphRepo } from "../db/repos/graphRepo";

export type TechnicalPortfolioObjectType = "Applikation" | "Service" | "Komponent";

const TREFOIL_TYPE_SET = new Set<string>(["Applikation", "Service", "Komponent"]);

export function isTechnicalPortfolioObjectType(type: string): type is TechnicalPortfolioObjectType {
  return TREFOIL_TYPE_SET.has(type);
}

/**
 * Beräknar ett deterministiskt SHA-256-fingeravtryck över samtliga in- och utgående
 * grafrelationer för ett tekniskt objekt så att ändrade kopplingar flaggar tidigare granskning.
 */
export function computeTechnicalRelationFingerprint(objectId: string, edges: readonly EAEdge[]): string {
  const tuples = new Set<string>();
  for (const e of edges) {
    if (e.sourceId === objectId) {
      tuples.add(`OUT:${e.type}:${e.targetId}`);
    }
    if (e.targetId === objectId) {
      tuples.add(`IN:${e.type}:${e.sourceId}`);
    }
  }
  const canonical = Array.from(tuples).sort((a, b) => a.localeCompare(b, "en")).join("\n");
  return crypto.createHash("sha256").update(`trefoil-rel-v1\n${canonical}`, "utf8").digest("hex");
}

export function evaluateRelationReviewStatus(
  currentFingerprint: string,
  savedReview?: TechnicalRelationReviewDto | null
): TechnicalRelationReviewStatusDto {
  if (!savedReview) {
    return {
      status: "NotReviewed",
      statusLabel: "Ej granskad",
      currentFingerprint,
      savedFingerprint: null
    };
  }
  if (savedReview.fingerprint === currentFingerprint) {
    return {
      status: "Current",
      statusLabel: "Aktuell",
      currentFingerprint,
      savedFingerprint: savedReview.fingerprint,
      reviewedBy: savedReview.reviewedBy,
      reviewedAt: savedReview.reviewedAt,
      note: savedReview.note
    };
  }
  return {
    status: "Changed",
    statusLabel: "Ändrad sedan granskning",
    currentFingerprint,
    savedFingerprint: savedReview.fingerprint,
    reviewedBy: savedReview.reviewedBy,
    reviewedAt: savedReview.reviewedAt,
    note: savedReview.note
  };
}

export interface TechnicalPortfolioFilterParams {
  type?: string;
  q?: string;
  reviewStatus?: string;
  capabilitySupport?: "all" | "with" | "without";
  domainId?: string;
  portfolioAction?: string;
  deliveryModel?: string;
  technicalControl?: string;
}

export function buildTechnicalObjectPortfolio(
  nodes: readonly EANode[],
  edges: readonly EAEdge[],
  reviews: readonly TechnicalRelationReviewDto[] = [],
  filters: TechnicalPortfolioFilterParams = {}
): TechnicalPortfolioResponseDto {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const reviewMap = new Map(reviews.map(r => [r.objectId, r]));
  const coverageList = computeCapabilityCoverage([...nodes], [...edges]);

  // Index direct and inherited capabilities per technical object ID
  const directCapsByObj = new Map<string, TechnicalPortfolioCapabilityRefDto[]>();
  const inheritedCapsByObj = new Map<string, TechnicalPortfolioCapabilityRefDto[]>();
  for (const capCov of coverageList) {
    for (const r of capCov.directRealisers) {
      if (!directCapsByObj.has(r.nodeId)) directCapsByObj.set(r.nodeId, []);
      directCapsByObj.get(r.nodeId)!.push({
        id: capCov.capabilityId,
        name: capCov.name,
        level: capCov.level,
        direct: true
      });
    }
    for (const r of capCov.inheritedRealisers) {
      if (!inheritedCapsByObj.has(r.nodeId)) inheritedCapsByObj.set(r.nodeId, []);
      inheritedCapsByObj.get(r.nodeId)!.push({
        id: capCov.capabilityId,
        name: capCov.name,
        level: capCov.level,
        direct: false,
        viaCapabilityName: r.viaCapabilityName
      });
    }
  }

  const allTechnicalNodes = nodes.filter((n): n is EANode & { type: TechnicalPortfolioObjectType } =>
    isTechnicalPortfolioObjectType(n.type)
  );

  const allItems: TechnicalPortfolioItemDto[] = allTechnicalNodes.map(node => {
    const ownerTeamName = node.ownerTeamId ? nodeMap.get(node.ownerTeamId)?.name : undefined;
    const domainName = node.domainId ? nodeMap.get(node.domainId)?.name : undefined;

    let commercialProductId = node.commercialProductId;
    if (!commercialProductId) {
      const commEdge = edges.find(
        e => e.sourceId === node.id && (e.type === "COMMERCIALIZED_AS" || e.type === "USES_PRODUCT")
      );
      if (commEdge) {
        const prod = nodeMap.get(commEdge.targetId);
        if (prod?.type === "Produkt") {
          commercialProductId = prod.id;
        }
      }
    }
    const commercialProductName = commercialProductId
      ? nodeMap.get(commercialProductId)?.name
      : undefined;

    const composedMap = new Map<string, TechnicalPortfolioRefDto>();
    const dependsMap = new Map<string, TechnicalPortfolioRefDto>();
    const exposedMap = new Map<string, TechnicalPortfolioRefDto>();
    const consumedMap = new Map<string, TechnicalPortfolioRefDto>();

    for (const e of edges) {
      if (e.sourceId === node.id) {
        const tgt = nodeMap.get(e.targetId);
        if (!tgt) continue;
        if (e.type === "COMPOSED_OF" && tgt.type === "Komponent") {
          composedMap.set(tgt.id, { id: tgt.id, name: tgt.name, version: tgt.version });
        } else if (e.type === "DEPENDS_ON" && tgt.type === "Komponent") {
          dependsMap.set(tgt.id, { id: tgt.id, name: tgt.name, version: tgt.version });
        } else if (e.type === "EXPOSES_SERVICE" && tgt.type === "Service") {
          exposedMap.set(tgt.id, { id: tgt.id, name: tgt.name });
        } else if (e.type === "CONSUMES_SERVICE" && tgt.type === "Service") {
          consumedMap.set(tgt.id, { id: tgt.id, name: tgt.name });
        }
      } else if (e.targetId === node.id) {
        const src = nodeMap.get(e.sourceId);
        if (!src) continue;
        if (e.type === "EXPOSED_BY" && src.type === "Service") {
          exposedMap.set(src.id, { id: src.id, name: src.name });
        }
      }
    }

    if (node.type === "Applikation") {
      for (const candidate of allTechnicalNodes) {
        if (
          candidate.type === "Service" &&
          (candidate.owningApplicationId === node.id || candidate.exposedByAppId === node.id)
        ) {
          exposedMap.set(candidate.id, { id: candidate.id, name: candidate.name });
        }
      }
    }

    const directCapabilities = (directCapsByObj.get(node.id) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, "sv")
    );
    const inheritedCapabilities = (inheritedCapsByObj.get(node.id) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, "sv")
    );
    const allCapIds = new Set([...directCapabilities.map(c => c.id), ...inheritedCapabilities.map(c => c.id)]);

    const currentFingerprint = computeTechnicalRelationFingerprint(node.id, edges);
    const relationReview = evaluateRelationReviewStatus(currentFingerprint, reviewMap.get(node.id));
    const derivedSec = deriveTechnicalObjectSecurity(node.id, [...nodes], [...edges]);

    return {
      id: node.id,
      type: node.type,
      typeLabel: OBJECT_TYPE_LABELS[node.type],
      name: node.name,
      description: node.description,
      externalKey: node.externalKey,
      ownerTeamId: node.ownerTeamId,
      ownerTeamName,
      domainId: node.domainId,
      domainName,
      commercialProductId,
      commercialProductName,
      applicationRole: node.type === "Applikation" ? node.applicationRole : undefined,
      deliveryModel: node.type === "Applikation" ? node.deliveryModel : undefined,
      deployModel: node.type === "Applikation" ? node.deployModel : undefined,
      technicalControl: node.type === "Applikation" ? node.technicalControl : undefined,
      architectureState: node.architectureState,
      portfolioAction: node.portfolioAction,
      operationalState: node.operationalState,
      lifecycleState: node.lifecycleState,
      workState: node.workState,
      directCapabilities,
      inheritedCapabilities,
      allCapabilitiesCount: allCapIds.size,
      composedOfComponents: Array.from(composedMap.values()).sort((a, b) => a.name.localeCompare(b.name, "sv")),
      dependsOnComponents: Array.from(dependsMap.values()).sort((a, b) => a.name.localeCompare(b.name, "sv")),
      exposedServices: Array.from(exposedMap.values()).sort((a, b) => a.name.localeCompare(b.name, "sv")),
      consumedServices: Array.from(consumedMap.values()).sort((a, b) => a.name.localeCompare(b.name, "sv")),
      derivedSecurity: derivedSec.derivedSecurity,
      relationReview
    };
  });

  const summary = {
    totalCount: allItems.length,
    byType: {
      Applikation: allItems.filter(i => i.type === "Applikation").length,
      Service: allItems.filter(i => i.type === "Service").length,
      Komponent: allItems.filter(i => i.type === "Komponent").length
    },
    withCapabilitiesCount: allItems.filter(i => i.allCapabilitiesCount > 0).length,
    withoutCapabilitiesCount: allItems.filter(i => i.allCapabilitiesCount === 0).length,
    relationsNeedsAttentionCount: allItems.filter(i => i.relationReview.status !== "Current").length,
    relationsCurrentCount: allItems.filter(i => i.relationReview.status === "Current").length
  };

  const q = filters.q ? filters.q.trim().toLowerCase() : "";
  const filtered = allItems
    .filter(item => {
      if (filters.type && filters.type !== "ALL" && item.type !== filters.type) return false;
      if (filters.reviewStatus && filters.reviewStatus !== "ALL") {
        if (filters.reviewStatus === "NEEDS_ATTENTION") {
          if (item.relationReview.status === "Current") return false;
        } else if (item.relationReview.status !== filters.reviewStatus) {
          return false;
        }
      }
      if (filters.capabilitySupport === "with" && item.allCapabilitiesCount === 0) return false;
      if (filters.capabilitySupport === "without" && item.allCapabilitiesCount > 0) return false;
      if (filters.domainId && item.domainId !== filters.domainId) return false;
      if (filters.portfolioAction && item.portfolioAction !== filters.portfolioAction) return false;
      if (filters.deliveryModel && item.deliveryModel !== filters.deliveryModel) return false;
      if (filters.technicalControl && item.technicalControl !== filters.technicalControl) return false;

      if (q) {
        const haystack = [
          item.id,
          item.name,
          item.description,
          item.externalKey ?? "",
          item.ownerTeamName ?? "",
          item.domainName ?? "",
          item.commercialProductName ?? "",
          ...item.directCapabilities.map(c => c.name),
          ...item.inheritedCapabilities.map(c => c.name),
          ...item.composedOfComponents.map(c => c.name),
          ...item.dependsOnComponents.map(c => c.name),
          ...item.exposedServices.map(s => s.name),
          ...item.consumedServices.map(s => s.name)
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));

  return {
    generatedAt: new Date().toISOString(),
    summary,
    items: filtered
  };
}

export async function reviewTechnicalObjectRelationsInDb(
  sqlDb: SqlDatabase,
  params: {
    objectId: string;
    reviewedBy: string;
    note?: string | null;
  }
): Promise<{ review: TechnicalRelationReviewDto; relationReview: TechnicalRelationReviewStatusDto }> {
  const graphRepo = createGraphRepo(sqlDb);
  const { nodes, edges } = await graphRepo.getGraph();
  const target = nodes.find(n => n.id === params.objectId);
  if (!target) {
    throw new HttpDomainError(404, `Tekniskt objekt '${params.objectId}' hittades inte.`);
  }
  if (!isTechnicalPortfolioObjectType(target.type)) {
    throw new HttpDomainError(
      400,
      `Endast objekt i exekveringstreklövern (Applikation, Service, Komponent) kan relationsgranskas; '${target.type}' stöds inte.`
    );
  }

  const fingerprint = computeTechnicalRelationFingerprint(target.id, edges);
  const review = await graphRepo.upsertRelationReview({
    objectId: target.id,
    objectType: target.type,
    fingerprint,
    reviewedBy: params.reviewedBy,
    note: params.note ?? null
  });
  return {
    review,
    relationReview: evaluateRelationReviewStatus(fingerprint, review)
  };
}
