import {
  EDGE_TYPE_LABELS,
  FIELD_CATALOG_SECTIONS,
  OBJECT_TYPE_LABELS,
  deriveTechnicalObjectSecurity,
  formatFieldDisplayValue,
  getFieldCatalogEntry,
  getFieldCatalogForType,
  isDomainScopedEANode,
  isEAObjectType,
  isFieldValueEmpty,
  isLifecycleEANode,
  isTeamOwnedEANode,
  isTechnicalEANode,
  type BulkSetFieldRequestDto,
  type BulkSetFieldResponseDto,
  type EAEdge,
  type EANode,
  type ExplorerFieldCondition,
  type ExplorerListItemDto,
  type ExplorerSearchResponseDto,
  type ObjectDetailAttributeDto,
  type ObjectDetailResponseDto,
  type ObjectDetailSectionDto,
  type ObjectRelationGroupDto,
  type TechnicalRelationReviewDto
} from "../types/coreTypes";
import { HttpDomainError, bindTransactionAsDatabase, type SqlDatabase } from "../db/database";
import { createGraphRepo } from "../db/repos/graphRepo";
import { validateFieldProposalAgainstNode } from "./proposableFieldsCatalog";
import { isSafeUpdatableNodeField } from "./securityEngine";
import {
  computeTechnicalRelationFingerprint,
  evaluateRelationReviewStatus,
  isTechnicalPortfolioObjectType
} from "./technicalPortfolioEngine";

const TECHNICAL_DERIVED_SECURITY_TYPES = new Set<string>([
  "Applikation",
  "Service",
  "Komponent",
  "Integration"
]);

export function getExplorerFieldsForType(objectTypeRaw: string) {
  if (!isEAObjectType(objectTypeRaw)) {
    throw new HttpDomainError(400, `Ogiltig objekttyp '${objectTypeRaw}'.`);
  }
  return {
    objectType: objectTypeRaw,
    typeLabel: OBJECT_TYPE_LABELS[objectTypeRaw],
    sections: [...FIELD_CATALOG_SECTIONS],
    fields: getFieldCatalogForType(objectTypeRaw)
  };
}

export interface ExplorerSearchParams {
  type?: string;
  q?: string;
  field?: string;
  condition?: ExplorerFieldCondition;
  value?: string;
  page?: number;
  pageSize?: number;
}

function resolveFieldRawValue(
  node: EANode,
  field: string,
  nodeMap: ReadonlyMap<string, EANode>
): { rawValue: unknown; resolvedRefName?: string } {
  const propMap = new Map<string, unknown>(Object.entries(node));
  const rawValue = propMap.get(field);
  if (typeof rawValue === "string" && rawValue.trim().length > 0 && nodeMap.has(rawValue)) {
    return { rawValue, resolvedRefName: nodeMap.get(rawValue)?.name };
  }
  return { rawValue };
}

function matchesFieldCondition(
  node: EANode,
  field: string,
  condition: ExplorerFieldCondition,
  targetValue: string | undefined,
  nodeMap: ReadonlyMap<string, EANode>
): boolean {
  const { rawValue, resolvedRefName } = resolveFieldRawValue(node, field, nodeMap);
  const empty = isFieldValueEmpty(rawValue);

  if (condition === "empty") return empty;
  if (condition === "notempty") return !empty;

  const targetLower = String(targetValue ?? "").trim().toLowerCase();
  const candidates = [
    ...(Array.isArray(rawValue) ? rawValue.map(v => String(v)) : rawValue !== undefined && rawValue !== null ? [String(rawValue)] : []),
    ...(resolvedRefName ? [resolvedRefName] : [])
  ].map(s => s.toLowerCase());

  if (condition === "equals") {
    return candidates.some(c => c === targetLower);
  }
  return candidates.some(c => c.includes(targetLower));
}

export function searchExplorerObjects(
  nodes: readonly EANode[],
  edges: readonly EAEdge[],
  params: ExplorerSearchParams = {}
): ExplorerSearchResponseDto {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  // Neighbor names index (1-hop) and incident count for fast free-text search
  const neighborsById = new Map<string, Set<string>>();
  const edgeCountById = new Map<string, number>();
  for (const e of edges) {
    edgeCountById.set(e.sourceId, (edgeCountById.get(e.sourceId) ?? 0) + 1);
    edgeCountById.set(e.targetId, (edgeCountById.get(e.targetId) ?? 0) + 1);
    const src = nodeMap.get(e.sourceId);
    const tgt = nodeMap.get(e.targetId);
    if (src && tgt) {
      if (!neighborsById.has(src.id)) neighborsById.set(src.id, new Set());
      if (!neighborsById.has(tgt.id)) neighborsById.set(tgt.id, new Set());
      neighborsById.get(src.id)!.add(tgt.name);
      neighborsById.get(tgt.id)!.add(src.name);
    }
  }

  const requestedType = params.type && params.type !== "ALL" ? params.type : undefined;
  if (requestedType && !isEAObjectType(requestedType)) {
    throw new HttpDomainError(400, `Ogiltig objekttyp '${requestedType}'.`);
  }

  const q = params.q ? params.q.trim().toLowerCase() : "";
  const field = params.field ? params.field.trim() : "";
  const condition: ExplorerFieldCondition = params.condition ?? "empty";

  const textMatched = nodes.filter(node => {
    if (!q) return true;
    const ownerTeamId = isTeamOwnedEANode(node) ? node.ownerTeamId : undefined;
    const domainId = isDomainScopedEANode(node) ? node.domainId : undefined;
    const commercialProductId = isTechnicalEANode(node) ? node.commercialProductId : undefined;
    const owningApplicationId = node.type === "Service" ? node.owningApplicationId : undefined;
    const vendorDomain = node.type === "Leverantor" ? node.vendorDomain ?? "" : "";
    const ownerTeamName = ownerTeamId ? nodeMap.get(ownerTeamId)?.name ?? "" : "";
    const domainName = domainId ? nodeMap.get(domainId)?.name ?? "" : "";
    const productName = commercialProductId ? nodeMap.get(commercialProductId)?.name ?? "" : "";
    const owningAppName = owningApplicationId ? nodeMap.get(owningApplicationId)?.name ?? "" : "";
    const neighborNames = Array.from(neighborsById.get(node.id) ?? []).join(" ");
    const aliases = node.type === "Applikation" && Array.isArray(node.aliases) ? node.aliases.join(" ") : "";
    const haystack = [
      node.id,
      node.name,
      node.description,
      node.externalKey ?? "",
      vendorDomain,
      aliases,
      ownerTeamName,
      domainName,
      productName,
      owningAppName,
      neighborNames
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  const typeCounts: Record<string, number> = {};
  for (const n of textMatched) {
    typeCounts[n.type] = (typeCounts[n.type] ?? 0) + 1;
  }

  const filtered = textMatched
    .filter(node => {
      if (requestedType && node.type !== requestedType) return false;
      if (field && !matchesFieldCondition(node, field, condition, params.value, nodeMap)) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));

  const pageSize = Math.min(Math.max(1, Math.trunc(params.pageSize ?? 25)), 200);
  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(params.page ?? 1)), totalPages);
  const start = (page - 1) * pageSize;
  const pageNodes = filtered.slice(start, start + pageSize);

  const items: ExplorerListItemDto[] = pageNodes.map(node => {
    const ownerTeamId = isTeamOwnedEANode(node) ? node.ownerTeamId : undefined;
    const domainId = isDomainScopedEANode(node) ? node.domainId : undefined;
    const ownerTeamName = ownerTeamId ? nodeMap.get(ownerTeamId)?.name : undefined;
    const domainName = domainId ? nodeMap.get(domainId)?.name : undefined;
    const derivedSec = TECHNICAL_DERIVED_SECURITY_TYPES.has(node.type)
      ? deriveTechnicalObjectSecurity(node.id, [...nodes], [...edges])
      : null;

    let filteredFieldValue: string | undefined;
    if (field) {
      const entry = getFieldCatalogEntry(node.type, field);
      const { rawValue, resolvedRefName } = resolveFieldRawValue(node, field, nodeMap);
      filteredFieldValue = formatFieldDisplayValue(entry, rawValue, resolvedRefName);
    }

    return {
      id: node.id,
      type: node.type,
      typeLabel: OBJECT_TYPE_LABELS[node.type],
      name: node.name,
      description: node.description,
      externalKey: node.externalKey,
      ownerTeamId,
      ownerTeamName,
      domainId,
      domainName,
      architectureState: isLifecycleEANode(node) ? node.architectureState : undefined,
      portfolioAction: isLifecycleEANode(node) ? node.portfolioAction : undefined,
      operationalState: isTechnicalEANode(node) ? node.operationalState : undefined,
      lifecycleState: isTechnicalEANode(node) ? node.lifecycleState : undefined,
      workState: isTechnicalEANode(node) ? node.workState : undefined,
      deliveryModel: node.type === "Applikation" ? node.deliveryModel : undefined,
      deployModel: node.type === "Applikation" ? node.deployModel : undefined,
      technicalControl: node.type === "Applikation" ? node.technicalControl : undefined,
      sourceOfTruth: node.sourceOfTruth,
      evidenceLevel: node.evidenceLevel,
      confidence: node.confidence,
      lastVerifiedAt: node.lastVerifiedAt,
      derivedSecurity: derivedSec
        ? {
            derivedSecurity: derivedSec.derivedSecurity,
            derivedConfidentiality: derivedSec.derivedConfidentiality,
            handlesGdpr: derivedSec.handlesGdpr,
            hasArticle9: derivedSec.hasArticle9,
            linkedInformationNames: derivedSec.linkedInformationNames
          }
        : null,
      relationCount: edgeCountById.get(node.id) ?? 0,
      ...(filteredFieldValue !== undefined ? { filteredFieldValue } : {})
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    totalCount,
    page,
    pageSize,
    totalPages,
    typeCounts,
    items
  };
}

export function buildExplorerObjectDetail(
  nodes: readonly EANode[],
  edges: readonly EAEdge[],
  objectTypeRaw: string,
  id: string,
  relationReviews: readonly TechnicalRelationReviewDto[] = []
): ObjectDetailResponseDto {
  if (!isEAObjectType(objectTypeRaw)) {
    throw new HttpDomainError(400, `Ogiltig objekttyp '${objectTypeRaw}'.`);
  }
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const node = nodeMap.get(id);
  if (!node || node.type !== objectTypeRaw) {
    throw new HttpDomainError(404, `Objekt '${id}' av typ '${objectTypeRaw}' hittades inte.`);
  }

  const entries = getFieldCatalogForType(node.type);
  const propMap = new Map<string, unknown>(Object.entries(node));

  const sections: ObjectDetailSectionDto[] = FIELD_CATALOG_SECTIONS.map(section => {
    const attributes: ObjectDetailAttributeDto[] = entries
      .filter(entry => entry.section === section)
      .map(entry => {
        const rawValue = propMap.get(entry.fieldName);
        const refNode =
          entry.valueType === "reference" && typeof rawValue === "string"
            ? nodeMap.get(rawValue)
            : undefined;
        return {
          fieldName: entry.fieldName,
          label: entry.label,
          section: entry.section,
          valueType: entry.valueType,
          rawValue: rawValue ?? null,
          displayValue: formatFieldDisplayValue(entry, rawValue, refNode?.name),
          isEmpty: isFieldValueEmpty(rawValue),
          helpText: entry.helpText,
          ...(refNode ? { resolvedReferenceId: refNode.id, resolvedReferenceType: refNode.type } : {})
        };
      });
    return { section, attributes };
  });

  const derivedSecurity = TECHNICAL_DERIVED_SECURITY_TYPES.has(node.type)
    ? deriveTechnicalObjectSecurity(node.id, [...nodes], [...edges])
    : null;

  const groupMap = new Map<string, ObjectRelationGroupDto>();
  for (const e of edges) {
    let direction: "outgoing" | "incoming" | null = null;
    let peer: EANode | undefined;
    if (e.sourceId === node.id) {
      direction = "outgoing";
      peer = nodeMap.get(e.targetId);
    } else if (e.targetId === node.id) {
      direction = "incoming";
      peer = nodeMap.get(e.sourceId);
    }
    if (!direction || !peer) continue;

    const key = `${direction}:${e.type}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        edgeType: e.type,
        edgeLabel: EDGE_TYPE_LABELS[e.type] || e.type,
        direction,
        count: 0,
        targets: []
      });
    }
    const grp = groupMap.get(key)!;
    grp.targets.push({
      edgeId: e.id,
      targetId: peer.id,
      targetName: peer.name,
      targetType: peer.type,
      contract: e.contract ?? e.kontrakt
    });
    grp.count = grp.targets.length;
  }

  for (const grp of groupMap.values()) {
    grp.targets.sort((a, b) => a.targetName.localeCompare(b.targetName, "sv"));
  }

  let relationReview: ObjectDetailResponseDto["relationReview"] = null;
  if (isTechnicalPortfolioObjectType(node.type)) {
    const fp = computeTechnicalRelationFingerprint(node.id, edges);
    const saved = relationReviews.find(r => r.objectId === node.id) ?? null;
    relationReview = evaluateRelationReviewStatus(fp, saved);
  }

  return {
    id: node.id,
    type: node.type,
    typeLabel: OBJECT_TYPE_LABELS[node.type],
    name: node.name,
    description: node.description,
    sections,
    derivedSecurity,
    relationGroups: Array.from(groupMap.values()).sort((a, b) =>
      `${a.direction}:${a.edgeLabel}`.localeCompare(`${b.direction}:${b.edgeLabel}`, "sv")
    ),
    relationReview
  };
}

function serializeBulkValueForValidation(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify(value);
  if (value === null || value === undefined) return "";
  return String(value);
}

export async function bulkSetFieldInDb(
  sqlDb: SqlDatabase,
  input: BulkSetFieldRequestDto
): Promise<BulkSetFieldResponseDto> {
  if (!Array.isArray(input.objectIds) || input.objectIds.length === 0) {
    throw new HttpDomainError(400, "Minst ett objectId krävs för massberikning.");
  }
  const uniqueIds = Array.from(new Set(input.objectIds.map(String).filter(Boolean)));
  const fieldName = String(input.fieldName || "").trim();
  if (!fieldName) {
    throw new HttpDomainError(400, "fieldName krävs för massberikning.");
  }
  if (!isSafeUpdatableNodeField(fieldName)) {
    throw new HttpDomainError(400, `Fältet '${fieldName}' får inte massredigeras.`);
  }
  if (input.value === undefined) {
    throw new HttpDomainError(400, "value krävs för massberikning.");
  }

  const overwriteExisting = Boolean(input.overwriteExisting);
  const rawStrValue = serializeBulkValueForValidation(input.value);
  const nowIso = new Date().toISOString();

  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const graphRepo = createGraphRepo(txDb);
    const { nodes } = await graphRepo.getGraph();
    const nodeMap = new Map(nodes.map(n => [n.id, n]));

    const pendingUpdates: EANode[] = [];
    const skippedObjectIds: string[] = [];

    for (const id of uniqueIds) {
      const target = nodeMap.get(id);
      if (!target) {
        throw new HttpDomainError(404, `Objekt '${id}' hittades inte i grafen.`);
      }

      const catalogEntry = getFieldCatalogEntry(target.type, fieldName);
      if (catalogEntry?.readOnlyInBulk) {
        throw new HttpDomainError(400, `Fältet '${fieldName}' får inte massredigeras (${catalogEntry.label}).`);
      }

      const { coercedValue } = validateFieldProposalAgainstNode(fieldName, rawStrValue, target);
      if (!catalogEntry) {
        throw new HttpDomainError(400, `Fältet '${fieldName}' saknas i fältkatalogen för '${target.type}'.`);
      }

      const canonicalFieldName = catalogEntry.fieldName;
      const fieldMap = new Map<string, unknown>(Object.entries(target));
      const currentVal = fieldMap.get(canonicalFieldName);

      if (!overwriteExisting && !isFieldValueEmpty(currentVal)) {
        skippedObjectIds.push(id);
        continue;
      }

      fieldMap.set(canonicalFieldName, coercedValue);
      const nextNode = Object.fromEntries(fieldMap) as unknown as EANode;

      if (TECHNICAL_DERIVED_SECURITY_TYPES.has(target.type)) {
        if (canonicalFieldName !== "confidence") {
          nextNode.confidence = Math.max(target.confidence ?? 0, 75);
        }
        if (canonicalFieldName !== "evidenceLevel") {
          nextNode.evidenceLevel = target.evidenceLevel === "Observed" ? "Observed" : "Declared";
        }
        if (canonicalFieldName !== "lastVerifiedAt") {
          nextNode.lastVerifiedAt = nowIso;
        }
        if (canonicalFieldName !== "sourceOfTruth" && !target.sourceOfTruth) {
          nextNode.sourceOfTruth = "APM";
        }
      }

      pendingUpdates.push(nextNode);
    }

    if (pendingUpdates.length > 0) {
      await graphRepo.upsertNodesBatch(pendingUpdates);
    }

    return {
      fieldName,
      updatedCount: pendingUpdates.length,
      skippedNotEmptyCount: skippedObjectIds.length,
      updatedObjectIds: pendingUpdates.map(n => n.id),
      skippedObjectIds
    };
  });
}
