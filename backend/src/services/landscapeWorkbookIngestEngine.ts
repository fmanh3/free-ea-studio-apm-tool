import type {
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  EAEdge,
  EAEdgeType,
  EANode,
  EAObjectType,
  LifecycleState,
  OperationalState,
  TimeAction,
  WorkState
} from "../../../shared";
import { validateEAEdgePayload, validateEANodePayload } from "../../../shared";
import { bindTransactionAsDatabase, type SqlDatabase, type SqlExecutor } from "../db/database";
import { createGovernanceRepo } from "../db/repos/governanceRepo";
import { createGraphRepo } from "../db/repos/graphRepo";
import { submitStructuralProposalsBatchInDb, type SubmitStructuralBatchInput } from "./proposalsEngine";
import type {
  LandscapeWorkbookAnomaly,
  LandscapeWorkbookBeforeCounts,
  LandscapeWorkbookExecutionReport,
  LandscapeWorkbookPlanResult,
  LandscapeWorkbookProfile,
  SystemClassificationTarget,
  TrefoilTargetType
} from "./landscapeWorkbookTypes";
import { columnLetterToIndex, indexToColumnLetter, type ParsedXlsxWorkbook } from "./xlsxGridReader";

const DEFAULT_UNKNOWN_TOKENS = [
  "vet ej",
  "okänt",
  "ej angivet",
  "ej fastställt",
  "ej fastställd",
  "?",
  "-"
];

const DEFAULT_HOSTING_MAP: Record<string, { deliveryModel?: DeliveryModel; deployModel?: DeployModel }> = {
  "Extern SaaS": { deliveryModel: "SaaS", deployModel: "SaaS" },
  "Microsoft (M365/Azure)": { deliveryModel: "PaaSBased", deployModel: "ManagedWebApp" },
  "Google (Workspace/GCP)": { deliveryModel: "PaaSBased", deployModel: "ManagedWebApp" },
  AWS: { deliveryModel: "PaaSBased", deployModel: "ManagedWebApp" },
  "Extern infra/hosting": { deliveryModel: "PurchasedOnPrem", deployModel: "VM" },
  "Egen drift (on-prem)": { deliveryModel: "PurchasedOnPrem", deployModel: "OnPremServer" },
  Nordlo: { deliveryModel: "PurchasedOnPrem", deployModel: "VM" }
};

const NODE_TYPE_ORDER: readonly EAObjectType[] = [
  "Person",
  "Team",
  "Leverantor",
  "Produktomrade",
  "Produkt",
  "Formaga",
  "Process",
  "Information",
  "Komponent",
  "Service",
  "Applikation",
  "Integration",
  "Avvikelse"
];

function slugifyToken(raw: string): string {
  const ascii = raw
    .trim()
    .toLowerCase()
    .replaceAll("å", "a")
    .replaceAll("ä", "a")
    .replaceAll("ö", "o")
    .replaceAll("é", "e")
    .replaceAll("ü", "u")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || "obj";
}

function normalizeMatchKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replaceAll("-", "")
    .replaceAll("\u00ad", "")
    .replaceAll("\n", "")
    .replaceAll("\r", "")
    .replace(/[^a-z0-9åäö]+/g, "");
}

function createUnknownCleaner(tokens?: readonly string[]) {
  const unknownSet = new Set((tokens ?? DEFAULT_UNKNOWN_TOKENS).map(t => t.trim().toLowerCase()));
  return (raw: string | undefined): string | undefined => {
    if (raw === undefined) return undefined;
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const lower = trimmed.toLowerCase();
    if (unknownSet.has(lower)) return undefined;
    if (trimmed.startsWith("(") && trimmed.endsWith(")")) return undefined;
    return trimmed;
  };
}

function sortedRowNumbers(sheetGrid: Record<number, Record<string, string>> | undefined, minRow: number): number[] {
  if (!sheetGrid) return [];
  return Object.keys(sheetGrid)
    .map(Number)
    .filter(r => Number.isInteger(r) && r >= minRow)
    .sort((a, b) => a - b);
}

function iterateColRange(startCol: string, endCol: string): string[] {
  const startIdx = columnLetterToIndex(startCol);
  const endIdx = columnLetterToIndex(endCol);
  if (startIdx < 0 || endIdx < startIdx) return [];
  const cols: string[] = [];
  for (let i = startIdx; i <= endIdx; i += 1) {
    cols.push(indexToColumnLetter(i));
  }
  return cols;
}

function mapStatusFields(rawStatus: string | undefined): {
  lifecycleState?: LifecycleState;
  operationalState?: OperationalState;
  workState?: WorkState;
  portfolioAction?: TimeAction;
} {
  if (!rawStatus) return {};
  const lower = rawStatus.trim().toLowerCase();
  if (lower === "i drift") {
    return { lifecycleState: "Live", operationalState: "Active", workState: "NoChange" };
  }
  if (lower === "under införande") {
    return { lifecycleState: "Planned", operationalState: "Inactive", workState: "InProgress", portfolioAction: "Invest" };
  }
  if (lower === "under avveckling") {
    return { lifecycleState: "Sunset", operationalState: "Active", workState: "InProgress", portfolioAction: "Eliminate" };
  }
  if (lower === "används inte") {
    return { lifecycleState: "Sunset", operationalState: "Inactive", workState: "NoChange", portfolioAction: "Eliminate" };
  }
  return {};
}

function mapCriticality(raw: string | undefined): CriticalityLevel | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === "affärskritiskt" || lower === "kritisk" || lower === "critical") return "Critical";
  if (lower === "hög" || lower === "high") return "High";
  if (lower === "medel" || lower === "medium") return "Medium";
  if (lower === "låg" || lower === "low") return "Low";
  return undefined;
}

function mapSsoStatus(raw: string | undefined): "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked" | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === "ja") return "VerifiedEntraSso";
  if (lower === "delvis" || lower.startsWith("ja (")) return "RegisteredNoSso";
  if (lower === "nej") return "Unlinked";
  return undefined;
}

function mapPersonalDataFlag(raw: string | undefined): boolean | null | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === "nej") return false;
  if (lower === "ja" || lower.startsWith("ja ") || lower === "delvis") return true;
  return undefined;
}

function mapConceptualEdgeType(relationText: string): EAEdgeType {
  const lower = relationText.trim().toLowerCase();
  if (lower.startsWith("har") || lower.startsWith("består av") || lower.startsWith("utgörs av")) {
    return "COMPOSED_OF";
  }
  if (lower.startsWith("ingår i") || lower.startsWith("kan ingå i")) {
    return "BELONGS_TO";
  }
  return "DEPENDS_ON";
}

function parseCrudLetters(raw: string): { creates?: boolean; reads?: boolean; updates?: boolean } {
  const upper = raw.trim().toUpperCase();
  return {
    ...(upper.includes("C") ? { creates: true } : {}),
    ...(upper.includes("R") ? { reads: true } : {}),
    ...(upper.includes("U") ? { updates: true } : {})
  };
}

function splitOwnerString(raw: string): { roleTitle?: string; personNames: string[] } {
  const trimmed = raw.trim();
  const slashIdx = trimmed.indexOf("/");
  let roleTitle: string | undefined;
  let namesPart = trimmed;
  if (slashIdx > 0) {
    roleTitle = trimmed.slice(0, slashIdx).trim() || undefined;
    namesPart = trimmed.slice(slashIdx + 1).trim();
  }
  const personNames = namesPart
    .split(/[,;&]/)
    .map(p => p.trim())
    .filter(p => p.length > 0);
  return { roleTitle, personNames };
}

class IngestPlanBuilder {
  private readonly nodesById = new Map<string, EANode>();
  private readonly edgesByKey = new Map<string, EAEdge>();
  private readonly proposalItems: SubmitStructuralBatchInput["items"] = [];
  private readonly anomalies: LandscapeWorkbookAnomaly[] = [];
  private readonly personByNormName = new Map<string, string>();
  private readonly vendorByNormName = new Map<string, string>();
  private readonly teamByNormName = new Map<string, string>();
  private readonly domainByNormName = new Map<string, string>();
  private readonly capabilityBySourceId = new Map<string, string>();
  private readonly capabilityByNormName = new Map<string, string>();
  private readonly execNodeIdBySourceId = new Map<string, string>();
  private readonly execNodeIdByNormName = new Map<string, string>();
  private readonly infoIdBySourceId = new Map<string, string>();
  private readonly infoIdByNormName = new Map<string, string>();
  private readonly infoNameBySourceId = new Map<string, string>();
  private readonly domainOwnerByDomainId = new Map<string, string>();
  private readonly skipTokens: Set<string>;
  private readonly clean: (raw: string | undefined) => string | undefined;
  public skippedRows = 0;

  constructor(private readonly profile: LandscapeWorkbookProfile) {
    this.clean = createUnknownCleaner(profile.unknownTokens);
    this.skipTokens = new Set((profile.skipFirstColValues ?? ["EXEMPEL"]).map(s => s.trim().toUpperCase()));
  }

  private addNode(node: EANode): EANode {
    const existing = this.nodesById.get(node.id);
    if (existing) return existing;
    this.nodesById.set(node.id, node);
    if (node.type === "Team") {
      this.teamByNormName.set(normalizeMatchKey(node.name), node.id);
    }
    return node;
  }

  private addEdge(edge: EAEdge): void {
    const dedup = `${edge.sourceId}|${edge.type}|${edge.targetId}`;
    if (!this.edgesByKey.has(dedup)) {
      this.edgesByKey.set(dedup, edge);
    }
  }

  private shouldSkipRow(firstCell: string | undefined): boolean {
    if (!firstCell) return false;
    return this.skipTokens.has(firstCell.trim().toUpperCase());
  }

  private ensurePerson(rawName: string, roleTitle?: string, sourceRef?: string): string | undefined {
    const cleaned = this.clean(rawName);
    if (!cleaned) return undefined;
    const norm = normalizeMatchKey(cleaned);
    if (!norm) return undefined;
    const existingId = this.personByNormName.get(norm);
    if (existingId) {
      const existing = this.nodesById.get(existingId);
      if (existing && existing.type === "Person" && roleTitle && !existing.roleTitle) {
        existing.roleTitle = roleTitle;
      }
      return existingId;
    }
    const id = `per-${slugifyToken(cleaned)}`;
    const personNode: EANode = {
      id,
      type: "Person",
      name: cleaned,
      description: roleTitle ? `${roleTitle}` : "",
      ...(roleTitle ? { roleTitle } : {}),
      sourceOfTruth: "Import",
      evidenceLevel: "Declared",
      ...(sourceRef ? { sourceRef } : {})
    };
    this.addNode(personNode);
    this.personByNormName.set(norm, id);
    return id;
  }

  private ensureVendor(rawName: string, sourceRef?: string): string | undefined {
    const cleaned = this.clean(rawName);
    if (!cleaned) return undefined;
    const norm = normalizeMatchKey(cleaned);
    if (!norm) return undefined;
    const existing = this.vendorByNormName.get(norm);
    if (existing) return existing;
    const id = `ven-${slugifyToken(cleaned)}`;
    this.addNode({
      id,
      type: "Leverantor",
      name: cleaned,
      description: "",
      organisationType: "Leverantor",
      sourceOfTruth: "Import",
      evidenceLevel: "Declared",
      ...(sourceRef ? { sourceRef } : {})
    });
    this.vendorByNormName.set(norm, id);
    return id;
  }

  private resolveTeamFromDecisionLevel(rawDecision: string | undefined): string | undefined {
    const cleaned = this.clean(rawDecision);
    if (!cleaned) return undefined;
    if (this.profile.decisionLevelTeamMap?.[cleaned]) {
      return this.profile.decisionLevelTeamMap[cleaned];
    }
    return this.teamByNormName.get(normalizeMatchKey(cleaned));
  }

  public run(workbook: ParsedXlsxWorkbook): LandscapeWorkbookPlanResult {
    this.seedStaticTeams();
    this.ingestDomains(workbook);
    this.ingestCapabilities(workbook);
    this.ingestCapabilityDomainMatrix(workbook);
    this.ingestSystems(workbook);
    this.ingestSystemOrgMatrix(workbook);
    this.ingestSystemCapabilityMatrix(workbook);
    this.ingestIntegrations(workbook);
    this.ingestInformation(workbook);
    this.ingestInformationRelations(workbook);
    this.ingestWorkshopInformation(workbook);
    this.ingestProcessMatrix(workbook);
    this.checkSystemInfoMatrixAndAddProposals(workbook);

    const nodes = this.validateAndSortNodes();
    const edges = this.validateEdges();

    return {
      nodes,
      edges,
      structuralProposalItems: this.proposalItems,
      anomalies: this.anomalies,
      summary: this.buildSummary(nodes, edges)
    };
  }

  private seedStaticTeams(): void {
    for (const st of this.profile.staticTeams ?? []) {
      this.addNode({
        id: st.id,
        type: "Team",
        name: st.name,
        description: st.description ?? "",
        ...(st.department ? { department: st.department } : {}),
        ...(st.teamType ? { teamType: st.teamType } : {}),
        ...(st.domainId ? { domainId: st.domainId } : {}),
        sourceOfTruth: "Import",
        evidenceLevel: "Declared"
      });
    }
  }

  private ingestDomains(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.domainsSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.idCol]);
      const name = this.clean(row[cfg.nameCol]);
      if (this.shouldSkipRow(sourceId)) {
        this.skippedRows += 1;
        continue;
      }
      if (!sourceId || !name) continue;

      const description = cfg.descriptionCol ? this.clean(row[cfg.descriptionCol]) ?? "" : "";
      let ownerPersonId: string | undefined;
      const rawOwner = cfg.ownerCol ? this.clean(row[cfg.ownerCol]) : undefined;
      if (rawOwner) {
        const parsed = splitOwnerString(rawOwner);
        for (const pName of parsed.personNames) {
          const pid = this.ensurePerson(pName, parsed.roleTitle, `${cfg.sheet}!R${r}`);
          if (pid && !ownerPersonId) ownerPersonId = pid;
        }
      }

      const id = `dom-${slugifyToken(sourceId)}`;
      this.addNode({
        id,
        type: "Produktomrade",
        name,
        description,
        externalKey: `workbook:${sourceId}`,
        sourceOfTruth: "Import",
        sourceRef: `${cfg.sheet}!R${r}`,
        evidenceLevel: "Declared",
        ...(ownerPersonId ? { domainOwnerPersonId: ownerPersonId } : {}),
        ...(this.profile.defaultOwnerTeamId ? { ownerTeamId: this.profile.defaultOwnerTeamId } : {})
      });
      this.domainByNormName.set(normalizeMatchKey(name), id);
      if (ownerPersonId) {
        this.domainOwnerByDomainId.set(id, ownerPersonId);
      }
    }
  }

  private ingestCapabilities(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.capabilitiesSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.idCol]);
      const name = this.clean(row[cfg.nameCol]);
      if (this.shouldSkipRow(sourceId)) {
        this.skippedRows += 1;
        continue;
      }
      if (!sourceId || !name) continue;

      const description = cfg.descriptionCol ? this.clean(row[cfg.descriptionCol]) ?? "" : "";
      const rawLayer = cfg.layerCol ? this.clean(row[cfg.layerCol]) : undefined;
      const layerSpec = rawLayer ? cfg.layerMap?.[rawLayer] : undefined;

      const id = `cap-${slugifyToken(sourceId)}`;
      this.addNode({
        id,
        type: "Formaga",
        name,
        description,
        code: sourceId,
        level: 1,
        perspective: "Business",
        ...(layerSpec?.capabilityCategory ? { capabilityCategory: layerSpec.capabilityCategory } : {}),
        ...(layerSpec?.domainCategory ?? rawLayer
          ? { domainCategory: layerSpec?.domainCategory ?? rawLayer }
          : {}),
        ...(this.profile.defaultOwnerTeamId ? { ownerTeamId: this.profile.defaultOwnerTeamId } : {}),
        externalKey: `workbook:${sourceId}`,
        sourceOfTruth: "Import",
        sourceRef: `${cfg.sheet}!R${r}`,
        evidenceLevel: "Declared"
      });
      this.capabilityBySourceId.set(sourceId, id);
      this.capabilityByNormName.set(normalizeMatchKey(name), id);
    }
  }

  private ingestCapabilityDomainMatrix(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.capabilityDomainMatrix;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const colNameRow = grid[cfg.colNameRow] ?? {};
    const ownerValues = new Set(cfg.ownerCellValues.map(v => v.trim().toLowerCase()));
    const cols = iterateColRange(cfg.startCol, cfg.endCol);

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceCapId = this.clean(row[cfg.rowIdCol]);
      if (!sourceCapId) continue;
      const capId = this.capabilityBySourceId.get(sourceCapId);
      if (!capId) continue;
      const capNode = this.nodesById.get(capId);
      if (!capNode || capNode.type !== "Formaga") continue;

      for (const col of cols) {
        const cellVal = this.clean(row[col]);
        if (!cellVal) continue;
        const domName = this.clean(colNameRow[col]);
        if (!domName) continue;
        const domId = this.domainByNormName.get(normalizeMatchKey(domName));
        if (!domId) continue;

        if (ownerValues.has(cellVal.toLowerCase())) {
          if (!capNode.domainId) {
            capNode.domainId = domId;
          }
          this.addEdge({
            id: `edge-cap-dom-${capId}-${domId}`,
            sourceId: capId,
            targetId: domId,
            type: "BELONGS_TO_DOMAIN",
            contract: cellVal
          });
        }
      }
    }
  }

  private ingestSystems(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.systemsSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const hostingMap = { ...DEFAULT_HOSTING_MAP, ...cfg.hostingMap };
    const internalVendors = new Set((cfg.internalVendorTokens ?? ["internt", "intern", "egen", "in-house"]).map(s => s.toLowerCase()));
    const reviewRulesById = new Map((cfg.reviewRules ?? []).map(rr => [rr.sourceId, rr]));

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.idCol]);
      if (this.shouldSkipRow(sourceId)) {
        this.skippedRows += 1;
        continue;
      }
      const name = this.clean(row[cfg.nameCol]);
      if (!sourceId || !name) continue;

      const rawType = cfg.typeCol ? this.clean(row[cfg.typeCol]) : undefined;
      const reviewRule = reviewRulesById.get(sourceId);
      const isUnknownType = !rawType && !cfg.typeOverridesBySourceId?.[sourceId];

      const rawHosting = cfg.hostingCol ? this.clean(row[cfg.hostingCol]) : undefined;
      const rawPurpose = cfg.purposeCol ? this.clean(row[cfg.purposeCol]) : undefined;
      const rawStatus = cfg.statusCol ? this.clean(row[cfg.statusCol]) : undefined;
      const rawOwner = cfg.ownerCol ? this.clean(row[cfg.ownerCol]) : undefined;
      const rawDecision = cfg.decisionLevelCol ? this.clean(row[cfg.decisionLevelCol]) : undefined;
      const rawManager = cfg.managerCol ? this.clean(row[cfg.managerCol]) : undefined;
      const rawVendor = cfg.vendorCol ? this.clean(row[cfg.vendorCol]) : undefined;
      const rawSso = cfg.ssoCol ? this.clean(row[cfg.ssoCol]) : undefined;
      const rawAnnualCostTkr = cfg.annualCostTkrCol ? this.clean(row[cfg.annualCostTkrCol]) : undefined;
      const rawDocUrl = cfg.docUrlCol ? this.clean(row[cfg.docUrlCol]) : undefined;
      const rawSource = cfg.sourceCol ? this.clean(row[cfg.sourceCol]) : undefined;
      const rawComment = cfg.commentCol ? this.clean(row[cfg.commentCol]) : undefined;
      const rawExtId = cfg.externalIdCol ? this.clean(row[cfg.externalIdCol]) : undefined;
      const rawExtName = cfg.externalNameCol ? this.clean(row[cfg.externalNameCol]) : undefined;

      const classification: SystemClassificationTarget =
        cfg.typeOverridesBySourceId?.[sourceId] ??
        (rawType ? cfg.defaultTypeBySourceType[rawType] : undefined) ?? {
          targetType: reviewRule?.proposedType ?? "Applikation",
          applicationRole: reviewRule?.applicationRole ?? "Business",
          serviceKind: reviewRule?.serviceKind,
          componentType: reviewRule?.componentType
        };

      const ownerNames = rawOwner ? splitOwnerString(rawOwner).personNames : [];
      const managerNames = rawManager ? splitOwnerString(rawManager).personNames : [];
      const ownerPersonId = ownerNames[0] ? this.ensurePerson(ownerNames[0], "Produktägare", `${cfg.sheet}!R${r}`) : undefined;
      const managerPersonId = managerNames[0]
        ? this.ensurePerson(managerNames[0], "Systemförvaltare", `${cfg.sheet}!R${r}`)
        : undefined;
      for (const extraOwner of ownerNames.slice(1)) {
        this.ensurePerson(extraOwner, "Produktägare", `${cfg.sheet}!R${r}`);
      }
      for (const extraMgr of managerNames.slice(1)) {
        this.ensurePerson(extraMgr, "Systemförvaltare", `${cfg.sheet}!R${r}`);
      }

      const vendorIsExternal = Boolean(rawVendor && !internalVendors.has(rawVendor.toLowerCase()));
      const vendorId = vendorIsExternal && rawVendor ? this.ensureVendor(rawVendor, `${cfg.sheet}!R${r}`) : undefined;

      const statusFields = mapStatusFields(rawStatus);
      const hostingFields = rawHosting ? hostingMap[rawHosting] : undefined;
      const externalKey = rawExtId ? `cmdb:${rawExtId}` : `workbook:${sourceId}`;
      const sourceOfTruth = rawExtId || rawExtName ? "CMDB" : "Import";
      const sourceRefParts = [rawSource, rawExtName ? `CMDB: ${rawExtName}` : undefined].filter(Boolean);
      const sourceRef = sourceRefParts.length > 0 ? sourceRefParts.join(" | ") : `${cfg.sheet}!R${r}`;
      const description = [rawPurpose, rawComment ? `Notering: ${rawComment}` : undefined].filter(Boolean).join(" — ");

      const operatedByTeamId = this.resolveTeamFromDecisionLevel(rawDecision);
      const execId = this.buildExecNodeId(classification.targetType, sourceId);

      // Build commercial product if applicable and we are not excluding the row
      let productId: string | undefined;
      const wantsProduct =
        vendorId &&
        (classification.createCommercialProduct ??
          (classification.targetType === "Applikation" && rawHosting?.toLowerCase().includes("saas")));
      if (wantsProduct && vendorId && !(reviewRule?.excludeFromDirectGraph || (isUnknownType && cfg.reviewUnknownTypeRows))) {
        productId = `prod-${slugifyToken(sourceId)}`;
        this.addNode({
          id: productId,
          type: "Produkt",
          name: rawExtName && !rawExtName.includes(";") ? rawExtName : name,
          description: rawPurpose ?? "",
          vendorId,
          ...(this.profile.defaultOwnerTeamId ? { ownerTeamId: this.profile.defaultOwnerTeamId } : {}),
          externalKey: `product:${sourceId}`,
          sourceOfTruth,
          sourceRef,
          evidenceLevel: "Declared"
        });
        this.addEdge({
          id: `edge-prod-ven-${productId}-${vendorId}`,
          sourceId: productId,
          targetId: vendorId,
          type: "SUPPLIED_BY"
        });
      }

      const node = this.buildExecNode({
        id: execId,
        name,
        description,
        classification,
        statusFields,
        hostingFields,
        ownerPersonId,
        managerPersonId,
        operatedByTeamId,
        productId,
        rawSso,
        rawAnnualCostTkr,
        rawDocUrl,
        rawVendor,
        needsReview: Boolean(isUnknownType || reviewRule),
        needsReviewReason: reviewRule?.reason ?? (isUnknownType ? "Typ saknas eller är markerad som 'Vet ej' i källbladet." : undefined),
        externalKey,
        sourceOfTruth,
        sourceRef
      });

      if (reviewRule?.excludeFromDirectGraph || (isUnknownType && cfg.reviewUnknownTypeRows)) {
        this.proposalItems.push({
          proposalKind: "NyttObjekt",
          confidence: reviewRule ? 75 : 55,
          rationale:
            reviewRule?.reason ??
            `Rad '${sourceId}' (${name}) har oklar typ (${rawType || "tom"}) i fliken '${cfg.sheet}'. Granska föreslagen klassificering som '${node.type}'.`,
          sourceRef: `${cfg.sheet}!R${r}`,
          nodePayload: node
        });
        continue;
      }

      this.addNode(node);
      this.execNodeIdBySourceId.set(sourceId, node.id);
      this.execNodeIdByNormName.set(normalizeMatchKey(name), node.id);

      if (productId) {
        this.addEdge({
          id: `edge-comm-${node.id}-${productId}`,
          sourceId: node.id,
          targetId: productId,
          type: "COMMERCIALIZED_AS"
        });
      }
      if (this.profile.defaultOwnerTeamId) {
        this.addEdge({
          id: `edge-own-team-${node.id}-${this.profile.defaultOwnerTeamId}`,
          sourceId: node.id,
          targetId: this.profile.defaultOwnerTeamId,
          type: "OWNED_BY"
        });
      }
      if (operatedByTeamId && operatedByTeamId !== this.profile.defaultOwnerTeamId) {
        this.addEdge({
          id: `edge-op-team-${node.id}-${operatedByTeamId}`,
          sourceId: node.id,
          targetId: operatedByTeamId,
          type: "OPERATED_BY"
        });
      }
    }
  }

  private buildExecNodeId(targetType: TrefoilTargetType, sourceId: string): string {
    const prefix = targetType === "Applikation" ? "app" : targetType === "Service" ? "srv" : "comp";
    return `${prefix}-${slugifyToken(sourceId)}`;
  }

  private buildExecNode(params: {
    id: string;
    name: string;
    description: string;
    classification: SystemClassificationTarget;
    statusFields: ReturnType<typeof mapStatusFields>;
    hostingFields?: { deliveryModel?: DeliveryModel; deployModel?: DeployModel };
    ownerPersonId?: string;
    managerPersonId?: string;
    operatedByTeamId?: string;
    productId?: string;
    rawSso?: string;
    rawAnnualCostTkr?: string;
    rawDocUrl?: string;
    rawVendor?: string;
    needsReview: boolean;
    needsReviewReason?: string;
    externalKey: string;
    sourceOfTruth: "CMDB" | "Import";
    sourceRef: string;
  }): EANode {
    const commonBase = {
      id: params.id,
      name: params.name,
      description: params.description,
      architectureState: (params.statusFields.lifecycleState === "Planned" ? "Transition" : "AsIs") as "AsIs" | "Transition",
      ...(params.statusFields.lifecycleState ? { lifecycleState: params.statusFields.lifecycleState } : {}),
      ...(params.statusFields.operationalState ? { operationalState: params.statusFields.operationalState } : {}),
      ...(params.statusFields.workState ? { workState: params.statusFields.workState } : {}),
      ...(params.statusFields.portfolioAction ? { portfolioAction: params.statusFields.portfolioAction } : {}),
      ...(params.productId ? { commercialProductId: params.productId } : {}),
      ...(this.profile.defaultOwnerTeamId ? { ownerTeamId: this.profile.defaultOwnerTeamId } : {}),
      ...(params.operatedByTeamId ? { operatedByTeamId: params.operatedByTeamId } : {}),
      ...(params.needsReview ? { needsReview: true, needsReviewReason: params.needsReviewReason } : {}),
      externalKey: params.externalKey,
      sourceOfTruth: params.sourceOfTruth,
      sourceRef: params.sourceRef,
      evidenceLevel: "Declared" as const
    };

    if (params.classification.targetType === "Service") {
      return {
        ...commonBase,
        type: "Service",
        ...(params.classification.serviceKind ? { serviceKind: params.classification.serviceKind } : {})
      };
    }

    if (params.classification.targetType === "Komponent") {
      return {
        ...commonBase,
        type: "Komponent",
        ...(params.classification.componentType ? { componentType: params.classification.componentType } : {}),
        ...(params.rawVendor ? { vendorOrSource: params.rawVendor } : {})
      };
    }

    const ssoStatus = mapSsoStatus(params.rawSso);
    const parsedTkr = params.rawAnnualCostTkr ? Number.parseFloat(params.rawAnnualCostTkr.replace(",", ".")) : Number.NaN;
    const annualTcoSek = Number.isFinite(parsedTkr) && parsedTkr >= 0 ? Math.round(parsedTkr * 1000) : undefined;
    const semanticClassificationStatus = params.needsReview ? "NeedsReview" : "Classified";

    return {
      ...commonBase,
      type: "Applikation",
      applicationType: params.classification.applicationType ?? "Other",
      applicationRole: params.classification.applicationRole ?? "Business",
      ...(params.hostingFields?.deliveryModel ? { deliveryModel: params.hostingFields.deliveryModel } : {}),
      ...(params.hostingFields?.deployModel ? { deployModel: params.hostingFields.deployModel } : {}),
      ...(params.ownerPersonId ? { systemOwnerPersonId: params.ownerPersonId } : {}),
      ...(params.managerPersonId ? { systemManagerPersonId: params.managerPersonId } : {}),
      ...(ssoStatus ? { ssoStatus } : {}),
      ...(annualTcoSek !== undefined ? { annualTcoSek } : {}),
      ...(params.rawDocUrl ? { documentationUrl: params.rawDocUrl } : {}),
      semanticClassificationStatus,
      ...(params.classification.classificationComment
        ? { classificationComment: params.classification.classificationComment }
        : {})
    };
  }

  private ingestSystemOrgMatrix(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.systemOrgMatrix;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const activeSet = new Set(cfg.activeValues.map(v => v.trim().toLowerCase()));
    const critSet = new Set(cfg.criticalValues.map(v => v.trim().toLowerCase()));

    for (const unit of cfg.unitColumns) {
      if (!this.nodesById.has(unit.teamId)) {
        this.addNode({
          id: unit.teamId,
          type: "Team",
          name: unit.teamName,
          description: "Organisatorisk enhet från systemmatris",
          department: "Koncernbolag",
          sourceOfTruth: "Import",
          evidenceLevel: "Declared"
        });
      }
    }

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.rowIdCol]);
      if (!sourceId) continue;
      const execId = this.execNodeIdBySourceId.get(sourceId);
      if (!execId) continue;
      const execNode = this.nodesById.get(execId);
      if (!execNode || (execNode.type !== "Applikation" && execNode.type !== "Service" && execNode.type !== "Komponent")) {
        continue;
      }

      let hasCritical = false;
      let activeCount = 0;

      for (const unit of cfg.unitColumns) {
        const val = this.clean(row[unit.col]);
        if (!val) continue;
        const lower = val.toLowerCase();
        if (!activeSet.has(lower) && !critSet.has(lower)) continue;

        activeCount += 1;
        if (critSet.has(lower)) hasCritical = true;

        this.addEdge({
          id: `edge-org-sup-${execId}-${unit.teamId}`,
          sourceId: execId,
          targetId: unit.teamId,
          type: "SUPPORTS",
          contract: val
        });
      }

      if (hasCritical) {
        execNode.criticality = "Critical";
      } else if (activeCount >= 4 && !execNode.criticality) {
        execNode.criticality = "High";
      } else if (activeCount >= 1 && !execNode.criticality) {
        execNode.criticality = "Medium";
      }
    }
  }

  private ingestSystemCapabilityMatrix(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.systemCapabilityMatrix;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const hdrRow = grid[cfg.headerRow] ?? {};
    const truthy = new Set(cfg.truthyValues.map(v => v.trim().toLowerCase()));
    const cols = iterateColRange(cfg.startCol, cfg.endCol);

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.rowIdCol]);
      if (!sourceId) continue;
      const execId = this.execNodeIdBySourceId.get(sourceId);
      if (!execId) continue;

      for (const col of cols) {
        const val = this.clean(row[col]);
        if (!val || !truthy.has(val.toLowerCase())) continue;
        const capHeader = this.clean(hdrRow[col]);
        if (!capHeader) continue;
        const capId = this.capabilityByNormName.get(normalizeMatchKey(capHeader));
        if (!capId) {
          this.anomalies.push({
            code: "UNMATCHED_CAPABILITY_HEADER",
            sheet: cfg.sheet,
            message: `Kolumnrubriken '${capHeader}' (${col}) kunde inte matchas mot någon förmåga.`
          });
          continue;
        }
        this.addEdge({
          id: `edge-realises-${execId}-${capId}`,
          sourceId: execId,
          targetId: capId,
          type: "REALISES"
        });
      }
    }
  }

  private ingestIntegrations(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.integrationsSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.idCol]);
      if (this.shouldSkipRow(sourceId)) {
        this.skippedRows += 1;
        continue;
      }
      const fromName = this.clean(row[cfg.fromSystemCol]);
      const toName = this.clean(row[cfg.toSystemCol]);
      if (!sourceId || !fromName || !toName) continue;

      const fromId = this.execNodeIdByNormName.get(normalizeMatchKey(fromName));
      const toId = this.execNodeIdByNormName.get(normalizeMatchKey(toName));
      if (!fromId || !toId) {
        this.anomalies.push({
          code: "UNMATCHED_INTEGRATION_ENDPOINT",
          sheet: cfg.sheet,
          message: `Integration '${sourceId}' (${fromName} -> ${toName}) saknar matchning i System-registret.`,
          details: { sourceId, fromName, toName }
        });
        continue;
      }

      const rawDirection = cfg.directionCol ? this.clean(row[cfg.directionCol]) : undefined;
      const rawMethod = cfg.methodCol ? this.clean(row[cfg.methodCol]) : undefined;
      const rawFreq = cfg.frequencyCol ? this.clean(row[cfg.frequencyCol]) : undefined;
      const rawTool = cfg.toolCol ? this.clean(row[cfg.toolCol]) : undefined;
      const rawOwner = cfg.ownerCol ? this.clean(row[cfg.ownerCol]) : undefined;
      const rawCrit = cfg.criticalityCol ? this.clean(row[cfg.criticalityCol]) : undefined;
      const rawIssues = cfg.knownIssuesCol ? this.clean(row[cfg.knownIssuesCol]) : undefined;
      const rawComment = cfg.commentCol ? this.clean(row[cfg.commentCol]) : undefined;

      const toolId = rawTool ? this.execNodeIdByNormName.get(normalizeMatchKey(rawTool)) : undefined;
      const toolNode = toolId ? this.nodesById.get(toolId) : undefined;
      const viaComponentIds = toolNode?.type === "Komponent" ? [toolNode.id] : undefined;

      const ownerTeamId = this.resolveTeamFromDecisionLevel(rawOwner) ?? this.profile.defaultOwnerTeamId;
      const criticality = mapCriticality(rawCrit);
      const isBidirectional = Boolean(rawDirection && rawDirection.toLowerCase().includes("tvåvägs"));
      const arrow = isBidirectional ? "↔" : "→";
      const intId = `int-${slugifyToken(sourceId)}`;

      const descParts = [
        rawDirection ? `Riktning: ${rawDirection}` : undefined,
        rawIssues ? `Kända problem: ${rawIssues}` : undefined,
        rawComment
      ].filter(Boolean);

      this.addNode({
        id: intId,
        type: "Integration",
        name: `${fromName} ${arrow} ${toName}`,
        description: descParts.join(" — "),
        architectureState: "AsIs",
        lifecycleState: "Live",
        operationalState: "Active",
        ...(criticality ? { criticality } : {}),
        ...(rawMethod ? { protocol: rawMethod, integrationPattern: rawMethod } : {}),
        ...(rawFreq ? { initiation: rawFreq } : {}),
        ...(rawTool ? { implementedIn: rawTool } : {}),
        ...(viaComponentIds ? { viaComponentIds } : {}),
        ...(ownerTeamId ? { ownerTeamId } : {}),
        externalKey: `workbook:${sourceId}`,
        sourceOfTruth: "Import",
        sourceRef: `${cfg.sheet}!R${r}`,
        evidenceLevel: "Declared"
      });

      this.addEdge({
        id: `edge-int-src-${sourceId}`,
        sourceId: fromId,
        targetId: intId,
        type: "INTEGRATES",
        ...(rawMethod ? { contract: rawMethod } : {})
      });
      this.addEdge({
        id: `edge-int-tgt-${sourceId}`,
        sourceId: intId,
        targetId: toId,
        type: "INTEGRATES",
        ...(rawDirection ? { contract: rawDirection } : {})
      });

      if (toolNode && toolNode.type !== "Komponent") {
        this.addEdge({
          id: `edge-int-tool-${sourceId}-${toolNode.id}`,
          sourceId: intId,
          targetId: toolNode.id,
          type: "DEPENDS_ON",
          contract: `Verktyg: ${rawTool}`
        });
      }
    }
  }

  private ingestInformation(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.informationSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceId = this.clean(row[cfg.idCol]);
      const name = this.clean(row[cfg.nameCol]);
      if (this.shouldSkipRow(sourceId)) {
        this.skippedRows += 1;
        continue;
      }
      if (!sourceId || !name) continue;

      const definition = cfg.definitionCol ? this.clean(row[cfg.definitionCol]) : undefined;
      const domName = cfg.domainCol ? this.clean(row[cfg.domainCol]) : undefined;
      const attrs = cfg.attributesCol ? this.clean(row[cfg.attributesCol]) : undefined;
      const treatment = cfg.treatmentCol ? this.clean(row[cfg.treatmentCol]) : undefined;
      const comment = cfg.commentCol ? this.clean(row[cfg.commentCol]) : undefined;
      const gdpr = cfg.personalDataCol ? mapPersonalDataFlag(this.clean(row[cfg.personalDataCol])) : undefined;

      const domId = domName ? this.domainByNormName.get(normalizeMatchKey(domName)) : undefined;
      const dataOwnerPersonId = domId ? this.domainOwnerByDomainId.get(domId) : undefined;

      const infoId = `info-${slugifyToken(sourceId)}`;
      const description = [
        definition,
        attrs ? `Attributexempel: ${attrs}` : undefined,
        treatment ? `Behandling: ${treatment}` : undefined,
        comment
      ]
        .filter(Boolean)
        .join(" — ");

      this.addNode({
        id: infoId,
        type: "Information",
        name,
        description,
        ...(domName ? { domain: domName } : {}),
        ...(gdpr !== undefined ? { gdpr } : {}),
        ...(dataOwnerPersonId ? { dataOwnerPersonId } : {}),
        externalKey: `workbook:${sourceId}`,
        sourceOfTruth: "Import",
        sourceRef: `${cfg.sheet}!R${r}`,
        evidenceLevel: "Declared"
      });

      this.infoIdBySourceId.set(sourceId, infoId);
      this.infoNameBySourceId.set(sourceId, name);
      this.infoIdByNormName.set(normalizeMatchKey(name), infoId);

      if (domId) {
        this.addEdge({
          id: `edge-info-dom-${infoId}-${domId}`,
          sourceId: infoId,
          targetId: domId,
          type: "BELONGS_TO_DOMAIN"
        });
      }
    }
  }

  private ingestInformationRelations(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.informationRelationsMatrix;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const hdrRow = grid[cfg.headerRow] ?? {};
    const cols = iterateColRange(cfg.startCol, cfg.endCol);

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceIoId = this.clean(row[cfg.rowIdCol]);
      if (!sourceIoId) continue;
      const srcInfoId = this.infoIdBySourceId.get(sourceIoId);
      if (!srcInfoId) continue;

      for (const col of cols) {
        const relText = this.clean(row[col]);
        if (!relText) continue;
        const targetHeader = this.clean(hdrRow[col]);
        if (!targetHeader) continue;
        const tgtInfoId = this.infoIdByNormName.get(normalizeMatchKey(targetHeader));
        if (!tgtInfoId) continue;

        const edgeType = mapConceptualEdgeType(relText);
        this.addEdge({
          id: `edge-info-rel-${srcInfoId}-${tgtInfoId}`,
          sourceId: srcInfoId,
          targetId: tgtInfoId,
          type: edgeType,
          contract: relText
        });
      }
    }
  }

  private ingestWorkshopInformation(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.workshopInformationSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const collisionSamples: Array<{ id: string; baselineName: string; workshopName: string }> = [];

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const wsId = this.clean(row[cfg.idCol]);
      const name = this.clean(row[cfg.nameCol]);
      if (!wsId || !name) continue;

      const baselineName = this.infoNameBySourceId.get(wsId);
      if (baselineName && normalizeMatchKey(baselineName) !== normalizeMatchKey(name)) {
        collisionSamples.push({ id: wsId, baselineName, workshopName: name });
      }

      const normName = normalizeMatchKey(name);
      if (this.infoIdByNormName.has(normName)) {
        continue;
      }

      const definition = cfg.definitionCol ? this.clean(row[cfg.definitionCol]) : undefined;
      const domName = cfg.domainCol ? this.clean(row[cfg.domainCol]) : undefined;
      const attrs = cfg.attributesCol ? this.clean(row[cfg.attributesCol]) : undefined;
      const comment = cfg.commentCol ? this.clean(row[cfg.commentCol]) : undefined;

      const infoId = `info-ws-${slugifyToken(wsId)}-${slugifyToken(name)}`;
      const description = [definition, attrs ? `Attribut: ${attrs}` : undefined, comment].filter(Boolean).join(" — ");

      this.proposalItems.push({
        proposalKind: "NyttObjekt",
        confidence: wsId.toLowerCase().startsWith("förslag") ? 78 : 88,
        rationale: `Nytt/workshop-förslag '${wsId}: ${name}' från fliken '${cfg.sheet}'. Matchad via begreppsnamn efter ID-avstämning.`,
        sourceRef: `${cfg.sheet}!R${r}`,
        nodePayload: {
          id: infoId,
          type: "Information",
          name,
          description,
          ...(domName ? { domain: domName } : {}),
          externalKey: `workshop:${wsId}:${slugifyToken(name)}`,
          sourceOfTruth: "Import",
          sourceRef: `${cfg.sheet}!R${r}`,
          evidenceLevel: "Declared"
        }
      });
    }

    if (collisionSamples.length > 0) {
      this.anomalies.push({
        code: "WORKSHOP_ID_COLLISION",
        sheet: cfg.sheet,
        message: `${collisionSamples.length} ID-kollision(er) mellan baslinje-Informationsobjekt och workshopfliken detekterades; importen matchade säkert på begreppsnamn i stället för ID.`,
        details: { samples: collisionSamples.slice(0, 5) }
      });
    }
  }

  private ingestProcessMatrix(workbook: ParsedXlsxWorkbook): void {
    const cfg = this.profile.processMatrixSheet;
    if (!cfg) return;
    const grid = workbook.sheets[cfg.sheet];
    if (!grid) return;

    const groupRow = cfg.parentGroupRow !== undefined ? grid[cfg.parentGroupRow] ?? {} : {};
    const hdrRow = grid[cfg.headerRow] ?? {};
    const cols = iterateColRange(cfg.startCol, cfg.endCol);
    const parentIdByGroup = new Map<string, string>();
    const procIdByCol = new Map<string, string>();

    for (const col of cols) {
      const stepName = this.clean(hdrRow[col]);
      if (!stepName) continue;
      const groupName = this.clean(groupRow[col]);
      const category = groupName ? cfg.processCategoryByGroup?.[groupName] ?? "Core" : "Core";

      let parentProcessId: string | undefined;
      if (groupName) {
        parentProcessId = parentIdByGroup.get(groupName);
        if (!parentProcessId) {
          parentProcessId = `proc-grp-${slugifyToken(groupName)}`;
          this.addNode({
            id: parentProcessId,
            type: "Process",
            name: groupName,
            description: `Överordnad processgrupp från '${cfg.sheet}'`,
            processCategory: category,
            sourceOfTruth: "Import",
            sourceRef: `${cfg.sheet}!R${cfg.parentGroupRow}`,
            evidenceLevel: "Declared"
          });
          parentIdByGroup.set(groupName, parentProcessId);
        }
      }

      const stepId = `proc-${slugifyToken(stepName)}`;
      this.addNode({
        id: stepId,
        type: "Process",
        name: stepName,
        description: groupName ? `Processteg under ${groupName}` : "",
        processCategory: category,
        ...(parentProcessId ? { parentProcessId } : {}),
        sourceOfTruth: "Import",
        sourceRef: `${cfg.sheet}!${col}${cfg.headerRow}`,
        evidenceLevel: "Declared"
      });
      procIdByCol.set(col, stepId);
    }

    for (const r of sortedRowNumbers(grid, cfg.dataStartRow)) {
      const row = grid[r];
      const sourceIoId = this.clean(row[cfg.rowIdCol]);
      const rowName = cfg.rowNameCol ? this.clean(row[cfg.rowNameCol]) : undefined;
      if (!sourceIoId) continue;

      const infoId =
        (rowName ? this.infoIdByNormName.get(normalizeMatchKey(rowName)) : undefined) ??
        this.infoIdBySourceId.get(sourceIoId);
      if (!infoId) continue;

      for (const col of cols) {
        const crudRaw = this.clean(row[col]);
        if (!crudRaw) continue;
        const procId = procIdByCol.get(col);
        if (!procId) continue;

        const crud = parseCrudLetters(crudRaw);
        const edge: EAEdge = {
          id: `edge-proc-info-${procId}-${infoId}`,
          sourceId: procId,
          targetId: infoId,
          type: "USES_INFORMATION",
          contract: crudRaw,
          ...crud
        };

        if (cfg.routeCellsToReviewQueue) {
          this.proposalItems.push({
            proposalKind: "NyRelation",
            confidence: 70,
            rationale: `Processtegsmarkering '${crudRaw}' från '${cfg.sheet}!${col}${r}' för granskning.`,
            sourceRef: `${cfg.sheet}!${col}${r}`,
            edgePayload: edge
          });
        } else {
          this.addEdge(edge);
        }
      }
    }
  }

  private checkSystemInfoMatrixAndAddProposals(workbook: ParsedXlsxWorkbook): void {
    const checkCfg = this.profile.systemInfoMatrixCheck;
    if (checkCfg && workbook.sheets[checkCfg.sheet]) {
      const grid = workbook.sheets[checkCfg.sheet];
      const hdrRow = grid[checkCfg.headerRow] ?? {};
      const cols = iterateColRange(checkCfg.startCol, checkCfg.endCol);
      let suspiciousCount = 0;

      for (const r of sortedRowNumbers(grid, checkCfg.dataStartRow)) {
        const row = grid[r];
        const sourceId = this.clean(row[checkCfg.rowIdCol]);
        if (!sourceId) continue;
        for (const col of cols) {
          const val = this.clean(row[col]);
          const hdr = this.clean(hdrRow[col]);
          if (val && hdr && normalizeMatchKey(val) !== normalizeMatchKey(hdr) && val.length > 4) {
            suspiciousCount += 1;
          }
        }
      }

      if (suspiciousCount > 0) {
        this.anomalies.push({
          code: "SYSTEM_INFO_MATRIX_COLUMN_SHIFT",
          sheet: checkCfg.sheet,
          message: `Upptäckte ${suspiciousCount} cell(er) där källbegreppet avviker från kolumnrubrikens namn (indikerar förskjuten INDEX/MATCH-rubrik); direktimport hoppas över till förmån för rättade förslag i Granskningskön.`,
          details: { suspiciousCellCount: suspiciousCount }
        });
      }
    }

    for (const item of this.profile.curatedSystemInfoProposals ?? []) {
      const execId = this.execNodeIdBySourceId.get(item.systemSourceId);
      const infoId = this.infoIdByNormName.get(normalizeMatchKey(item.infoName));
      if (!execId || !infoId) {
        this.anomalies.push({
          code: "CURATED_PROPOSAL_UNRESOLVED",
          sheet: checkCfg?.sheet ?? "curatedSystemInfoProposals",
          message: `Korrigerat förslag '${item.systemSourceId}' -> '${item.infoName}' kunde inte lösas upp.`
        });
        continue;
      }

      this.proposalItems.push({
        proposalKind: "NyRelation",
        confidence: 86,
        rationale: `${item.rationale} (Källterm: '${item.rawEntityLabel}')`,
        sourceRef: `${checkCfg?.sheet ?? "System_Information"}`,
        edgePayload: {
          id: `edge-sys-info-${execId}-${infoId}`,
          sourceId: execId,
          targetId: infoId,
          type: "ACCESSES",
          contract: item.rawEntityLabel,
          ...(item.creates ? { creates: true } : {}),
          ...(item.reads ? { reads: true } : {}),
          ...(item.updates ? { updates: true } : {})
        }
      });
    }
  }

  private validateAndSortNodes(): EANode[] {
    const orderByType = new Map<EAObjectType, number>(NODE_TYPE_ORDER.map((t, i) => [t, i]));
    const sorted = Array.from(this.nodesById.values()).sort((a, b) => {
      const oa = orderByType.get(a.type) ?? 99;
      const ob = orderByType.get(b.type) ?? 99;
      if (oa !== ob) return oa - ob;
      // Ensure Process parent nodes come before child steps
      if (a.type === "Process" && b.type === "Process") {
        const aIsChild = Boolean(a.parentProcessId);
        const bIsChild = Boolean(b.parentProcessId);
        if (aIsChild !== bIsChild) return aIsChild ? 1 : -1;
      }
      return a.id.localeCompare(b.id);
    });

    const validated: EANode[] = [];
    for (const node of sorted) {
      const check = validateEANodePayload(node);
      if (!check.valid) {
        throw new Error(`Valideringsfel på nod '${node.id}' (${node.type}): ${check.errors.join("; ")}`);
      }
      validated.push(check.value);
    }
    return validated;
  }

  private validateEdges(): EAEdge[] {
    const validated: EAEdge[] = [];
    for (const edge of this.edgesByKey.values()) {
      const check = validateEAEdgePayload(edge);
      if (!check.valid) {
        throw new Error(`Valideringsfel på relation '${edge.id}': ${check.errors.join("; ")}`);
      }
      validated.push(check.value);
    }
    return validated;
  }

  private buildSummary(nodes: readonly EANode[], edges: readonly EAEdge[]) {
    const nodeCountsByType: Record<string, number> = {};
    for (const n of nodes) {
      nodeCountsByType[n.type] = (nodeCountsByType[n.type] ?? 0) + 1;
    }
    const edgeCountsByType: Record<string, number> = {};
    for (const e of edges) {
      edgeCountsByType[e.type] = (edgeCountsByType[e.type] ?? 0) + 1;
    }
    const proposalCountsByKind: Record<string, number> = {};
    for (const p of this.proposalItems) {
      proposalCountsByKind[p.proposalKind] = (proposalCountsByKind[p.proposalKind] ?? 0) + 1;
    }
    return {
      nodeCountsByType,
      edgeCountsByType,
      proposalCountsByKind,
      totalNodes: nodes.length,
      totalEdges: edges.length,
      totalProposals: this.proposalItems.length,
      totalAnomalies: this.anomalies.length,
      skippedRows: this.skippedRows
    };
  }
}

export function planLandscapeWorkbookIngest(
  workbook: ParsedXlsxWorkbook,
  profile: LandscapeWorkbookProfile
): LandscapeWorkbookPlanResult {
  return new IngestPlanBuilder(profile).run(workbook);
}

export interface ExecuteLandscapeWorkbookIngestOptions {
  dryRun?: boolean;
  mode?: "merge" | "replace_domain_keep_iam";
  appEnv?: string | null;
  confirmProductionReplace?: boolean;
  batchTitle?: string;
  agentSource?: string;
  inspectBeforeCounts?: (db: SqlDatabase) => Promise<LandscapeWorkbookBeforeCounts>;
  clearDomainInTx?: (
    tx: SqlExecutor,
    options?: { appEnv?: string | null; confirmProductionReplace?: boolean }
  ) => Promise<{ clearedTables: string[] }>;
}

async function defaultInspectBeforeCounts(db: SqlDatabase): Promise<LandscapeWorkbookBeforeCounts> {
  const [nRes, eRes, pRes] = await Promise.all([
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM ea_objects"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM v_ea_edges"),
    db.query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM proposals")
  ]);
  return {
    graphNodes: Number(nRes.rows[0]?.cnt ?? 0),
    graphEdges: Number(eRes.rows[0]?.cnt ?? 0),
    proposals: Number(pRes.rows[0]?.cnt ?? 0)
  };
}

export async function executeLandscapeWorkbookIngestInDb(
  db: SqlDatabase,
  workbook: ParsedXlsxWorkbook,
  profile: LandscapeWorkbookProfile,
  options: ExecuteLandscapeWorkbookIngestOptions = {}
): Promise<LandscapeWorkbookExecutionReport> {
  const dryRun = options.dryRun !== undefined ? options.dryRun : true;
  const mode = options.mode ?? "merge";
  const plan = planLandscapeWorkbookIngest(workbook, profile);

  const beforeCounts = options.inspectBeforeCounts
    ? await options.inspectBeforeCounts(db)
    : await defaultInspectBeforeCounts(db);

  if (dryRun) {
    return {
      dryRun: true,
      mode,
      summary: plan.summary,
      anomalies: plan.anomalies,
      beforeCounts
    };
  }

  return db.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, db.dialect);
    let clearedDomainTables: string[] = [];

    if (mode === "replace_domain_keep_iam") {
      if (!options.clearDomainInTx) {
        throw new Error("clearDomainInTx krävs för mode='replace_domain_keep_iam'.");
      }
      const cleared = await options.clearDomainInTx(tx, {
        appEnv: options.appEnv,
        confirmProductionReplace: options.confirmProductionReplace
      });
      clearedDomainTables = cleared.clearedTables;
    }

    const graphRepo = createGraphRepo(txDb);
    const savedNodes = await graphRepo.upsertNodesBatch(plan.nodes);
    const savedEdges = await graphRepo.upsertEdgesBatch(plan.edges);

    let proposalBatchId: string | null = null;
    let proposalsCreatedCount = 0;

    if (plan.structuralProposalItems.length > 0) {
      const govRepo = createGovernanceRepo(txDb);
      const batch = await submitStructuralProposalsBatchInDb(txDb, {
        batchTitle:
          options.batchTitle ??
          `Landskapsimport (${profile.profileName}) — granskningsförslag`,
        agentSource: options.agentSource ?? "Landscape Workbook Ingest",
        dryRun: false,
        items: plan.structuralProposalItems
      });
      proposalBatchId = batch.batchId;
      proposalsCreatedCount = batch.createdCount;

      await govRepo.appendAuditEvent({
        id: `audit-ingest-${Date.now()}`,
        eventType: "landscape_workbook.ingested",
        entityType: "graph",
        entityId: profile.profileName,
        actorName: options.agentSource ?? "Landscape Workbook Ingest",
        source: "LandscapeWorkbookIngestEngine",
        payload: {
          mode,
          upsertedNodes: savedNodes.length,
          upsertedEdges: savedEdges.length,
          proposalsCreatedCount,
          clearedTablesCount: clearedDomainTables.length
        }
      });
    }

    return {
      dryRun: false,
      mode,
      summary: plan.summary,
      anomalies: plan.anomalies,
      beforeCounts,
      applied: {
        upsertedNodes: savedNodes.length,
        upsertedEdges: savedEdges.length,
        proposalBatchId,
        proposalsCreatedCount,
        clearedDomainTables
      }
    };
  });
}
