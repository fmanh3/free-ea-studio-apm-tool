export type EAObjectType =
  | "Produktomrade"
  | "Formaga"
  | "Applikation"
  | "Service"
  | "Komponent"
  | "Integration"
  | "Produkt"
  | "Information"
  | "Team"
  | "Leverantor"
  | "Person";

export type CriticalityLevel = "Low" | "Medium" | "High" | "Critical";
export type TimeAction = "Tolerate" | "Invest" | "Migrate" | "Eliminate";
export type ArchitectureState = "AsIs" | "Transition" | "Target";
export type SecurityClassification = "Public" | "Internal" | "Confidential" | "Restricted";

export interface EANode {
  id: string;
  type: EAObjectType;
  name: string;
  description: string;

  tempo?: number;
  criticality?: CriticalityLevel | (string & {});
  techDebt?: CriticalityLevel | (string & {});
  state?: ArchitectureState | (string & {});
  action?: TimeAction | (string & {});
  security?: SecurityClassification | (string & {});

  ownerTeamId?: string;
  developedByTeamId?: string;
  operatedByTeamId?: string;
  securedByTeamId?: string;
  integratedByTeamId?: string;
  supportedByTeamId?: string;

  // Produktområde / Domän (Beslut 1B & Spår C #117)
  parentDomainId?: string;
  domainOwnerPersonId?: string;
  cloudDomainTag?: string;
  intentionallyCrossDomain?: boolean;

  // Team
  teamType?: "Stream-aligned" | "Platform" | "Enabling" | "Complicated-subsystem";
  slackChannel?: string;
  wikiUrl?: string;
  costCenter?: string;
  department?: string;
  deliveryModel?: string;
  leadPersonId?: string;
  productOwnerId?: string;
  externalIds?: Record<string, string>;

  // Person
  email?: string;
  roleTitle?: string;
  employmentType?: "Anställd" | "Konsult" | "Partner";
  entraId?: string;
  githubUsername?: string;

  // Information
  gdpr?: boolean;
  dataOwnerPersonId?: string;
  domain?: string;
  formatType?: "Structured" | "SemiStructured" | "Unstructured";
  confidentiality?: "K1" | "K2" | "K3" | "K4";
  integrity?: "R1" | "R2" | "R3" | "R4";
  availability?: "T1" | "T2" | "T3" | "T4";
  article9Sensitive?: boolean;
  hasFreeTextFields?: boolean;
  retentionRequirement?: string;
  purgingCapability?: "Automated" | "Manual" | "NotSupported";
  dataResidency?: "EU_EEA" | "ThirdCountry";
  nis2Scope?: boolean;
  rpoHours?: number;
  rtoHours?: number;
  encryptionAtRest?: boolean;
  encryptionInTransit?: boolean;
  auditLoggingRequired?: boolean;

  // Applikation & Driftsprofil (Beslut 1A)
  aliases?: string[];
  domainId?: string;
  systemOwnerPersonId?: string;
  systemManagerPersonId?: string;
  hostingLocation?: string;
  targetAvailabilitySlo?: string;
  targetLatencyP99Ms?: number;
  serviceWindow?: string;
  operationalStatus?: string;
  decommissionTargetYear?: string;
  annualTcoSek?: number;
  documentationUrl?: string;
  gitRepoUrl?: string;
  subpath?: string;
  defaultBranch?: string;
  ciPipelineUrl?: string;
  primaryLanguage?: string;
  runtimeFramework?: string;
  runtimeEnvironment?: string;
  containerImage?: string;
  deploymentFrequency?: string;
  techDebtDescription?: string;
  sbomArtifactUrl?: string;
  // Entra ID & IAM-styrning (Spår D - Issue #119)
  entraAppIds?: string[];
  accessOwnerTeamId?: string;
  ssoStatus?: "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked";
  credentialExpiryDate?: string;

  // Service / Glidlager (Beslut 1A)
  serviceType?: "REST_API" | "gRPC" | "GraphQL" | "SOAP" | "EventTopic" | "BatchQueue" | "MCP_Tool" | string;
  contractRef?: string;
  exposedByAppId?: string;

  // Integration
  protocol?: string;
  integrationType?: string;
  integrationPattern?: string;
  dataFormat?: string;
  version?: string;
  hasBreakingChanges?: boolean;
  couplingFactor?: number;
  networkExposure?: string;
  authMethod?: string;
  avgThroughputRps?: number;
  peakThroughputRps?: number;
  initiation?: string;
  implementedIn?: string;
  viaComponentIds?: string[];

  // Komponent (Beslut 1A)
  componentType?: string;
  vendorOrSource?: string;
  endOfLifeDate?: string;
  eolProductSlug?: string;
  trackLifecycle?: boolean;
  techRadarStatus?: string;
  licenseType?: string;
  hasKnownVulnerabilities?: boolean;
  cveSeverityMax?: string;
  purl?: string;
  hostingEnvironment?: string;
  sharedConsumerCount?: number;

  // Produkt & Leverantör
  vendorId?: string;
  slaAvailability?: string;
  contractUrl?: string;
  externalContractRef?: string;
  productCategory?: string;
  licenseModel?: string;
  supportTier?: string;
  orgNumber?: string;
  organisationType?: string;
  countryOfOrigin?: string;
  supplierRiskLevel?: string;
  dpaSigned?: boolean;
  nis2Audited?: boolean;
  // Kandidatobjekt, Leverantörsidentitet & Koncern-/Infraberoende (Spår A - Issue #112 & #128)
  isCandidate?: boolean;
  legalName?: string;
  vendorDomain?: string;
  parentVendorId?: string;
  infraOwnerId?: string;

  // Förmåga (Beslut 1B)
  level?: number;
  parentId?: string;
  domainCategory?: string;
  strategicType?: string;
  maturityNow?: number;
  maturityTarget?: number;
  businessOwnerPersonId?: string;
  downtimeImpactPerHourSek?: number;
  impactNote?: string;

  // Kvalitetssigill
  confirmedAt?: string;
  confirmedBy?: string;
  needsReview?: boolean;
  needsReviewReason?: string;
  flaggedBy?: string;
  flaggedAt?: string;
}

export type EAEdgeType =
  | "REALISES"
  | "BELONGS_TO_DOMAIN"
  | "BELONGS_TO"
  | "EXPOSES_SERVICE"
  | "CONSUMES_SERVICE"
  | "COMMERCIALIZED_AS"
  | "INTEGRATES"
  | "MASTERED_BY"
  | "OWNED_BY"
  | "SUPPLIED_BY"
  | "MEMBER_OF"
  | "EXPOSED_BY"
  | "FLOWS_TO"
  | "HOLDS_ROLE"
  | "CHILD_OF"
  | "DEPENDS_ON"
  | "RUNS_ON_VERSION"
  | "HOSTED_ON"
  | "TRANSPORTS"
  | "MASTER_OF"
  | "READS"
  | "WRITES"
  | "PERSISTS"
  | "BACKS_UP"
  | "USES_PRODUCT"
  | "OPERATED_BY"
  | "DEVELOPED_BY"
  | "SECURED_BY"
  | "INTEGRATED_BY"
  | "SUPPORTED_BY";

export interface EAEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: EAEdgeType | string;
  coupling?: number;
  contract?: string;
  move?: string;
  kontrakt?: string;
  drag?: string;
  creates?: boolean;
  reads?: boolean;
  updates?: boolean;
  viaComponentIds?: string[];
}

export type SeamCategory =
  | "Integrationsskjuvning"
  | "Kontraktsskjuvning (Glidlager)"
  | "Beroendeskjuvning (Plattform)";

export interface ClientCalculatedSeam {
  id: string;
  edgeType: string;
  seamCategory: SeamCategory;
  sourceId: string;
  srcName: string;
  srcType: string;
  srcTempo: number;
  targetId: string;
  tgtName: string;
  tgtType: string;
  tgtTempo: number;
  coupling: number;
  delta: number;
  shear: number;
  kontrakt: string;
  drag?: string;
}

const SHEAR_ELIGIBLE_TYPES = new Set(["Applikation", "Service", "Komponent"]);
const SHEAR_EDGE_TYPES = new Set(["INTEGRATES", "EXPOSES_SERVICE", "CONSUMES_SERVICE", "DEPENDS_ON"]);

export function calculateClientPolymorphicSeams(nodes: EANode[], edges: EAEdge[]): ClientCalculatedSeam[] {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const result: ClientCalculatedSeam[] = [];

  for (const edge of edges) {
    if (!SHEAR_EDGE_TYPES.has(edge.type)) continue;
    const src = nodeMap.get(edge.sourceId);
    const tgt = nodeMap.get(edge.targetId);
    if (!src || !tgt) continue;
    if (!SHEAR_ELIGIBLE_TYPES.has(src.type) || !SHEAR_ELIGIBLE_TYPES.has(tgt.type)) continue;

    const srcTempo = src.tempo || (src.type === "Komponent" ? 24 : 12);
    const tgtTempo = tgt.tempo || (tgt.type === "Komponent" ? 24 : 12);
    const coupling = edge.coupling ?? (
      edge.type === "EXPOSES_SERVICE" ? 0.20 :
      edge.type === "CONSUMES_SERVICE" ? 0.25 :
      edge.type === "DEPENDS_ON" ? 0.40 : 0.50
    );
    const delta = Number(Math.abs(Math.log10(srcTempo) - Math.log10(tgtTempo)).toFixed(2));
    const shear = Number((coupling * delta).toFixed(2));

    let seamCategory: SeamCategory = "Integrationsskjuvning";
    if (edge.type === "EXPOSES_SERVICE" || edge.type === "CONSUMES_SERVICE" || src.type === "Service" || tgt.type === "Service") {
      seamCategory = "Kontraktsskjuvning (Glidlager)";
    } else if (edge.type === "DEPENDS_ON" || src.type === "Komponent" || tgt.type === "Komponent") {
      seamCategory = "Beroendeskjuvning (Plattform)";
    }

    const kontrakt = edge.kontrakt
      || (tgt.type === "Service" ? (tgt.contractRef || `${tgt.serviceType || "API"}-kontrakt`) :
          tgt.type === "Komponent" ? `Plattformsberoende (${tgt.componentType || "Infrastruktur"})` :
          "Direktkoppling");

    result.push({
      id: edge.id,
      edgeType: edge.type,
      seamCategory,
      sourceId: src.id,
      srcName: src.name,
      srcType: src.type,
      srcTempo,
      targetId: tgt.id,
      tgtName: tgt.name,
      tgtType: tgt.type,
      tgtTempo,
      coupling: Number(coupling.toFixed(2)),
      delta,
      shear,
      kontrakt,
      drag: edge.drag
    });
  }

  return result.sort((a, b) => b.shear - a.shear);
}

export function computeClientCapabilityRealisers(
  capabilityId: string,
  nodes: EANode[],
  edges: EAEdge[]
): { direct: EANode[]; inherited: Array<{ node: EANode; viaCapName: string }> } {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const childrenByParent = new Map<string, Set<string>>();

  for (const n of nodes) {
    if (n.type === "Formaga" && n.parentId) {
      if (!childrenByParent.has(n.parentId)) childrenByParent.set(n.parentId, new Set());
      childrenByParent.get(n.parentId)!.add(n.id);
    }
  }
  for (const e of edges) {
    if (e.type === "CHILD_OF") {
      const child = nodeMap.get(e.sourceId);
      const parent = nodeMap.get(e.targetId);
      if (child?.type === "Formaga" && parent?.type === "Formaga") {
        if (!childrenByParent.has(parent.id)) childrenByParent.set(parent.id, new Set());
        childrenByParent.get(parent.id)!.add(child.id);
      }
    }
  }

  const direct: EANode[] = [];
  const directIds = new Set<string>();
  for (const e of edges) {
    if (e.type === "REALISES" && e.targetId === capabilityId) {
      const src = nodeMap.get(e.sourceId);
      if (src && !directIds.has(src.id)) {
        direct.push(src);
        directIds.add(src.id);
      }
    }
  }

  const descendants: string[] = [];
  const visited = new Set<string>([capabilityId]);
  const queue = Array.from(childrenByParent.get(capabilityId) || []);
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    descendants.push(curr);
    for (const ch of childrenByParent.get(curr) || []) queue.push(ch);
  }

  const inherited: Array<{ node: EANode; viaCapName: string }> = [];
  const seenInherited = new Set<string>();
  for (const descId of descendants) {
    const descNode = nodeMap.get(descId);
    for (const e of edges) {
      if (e.type === "REALISES" && e.targetId === descId) {
        const src = nodeMap.get(e.sourceId);
        if (src && !directIds.has(src.id) && !seenInherited.has(src.id)) {
          seenInherited.add(src.id);
          inherited.push({ node: src, viaCapName: descNode?.name || descId });
        }
      }
    }
  }

  return { direct, inherited };
}

export function generateDecoupledLandscape(): { nodes: EANode[]; edges: EAEdge[] } {
  const seedNodes: EANode[] = [];
  const seedEdges: EAEdge[] = [];

  const teams = [
    { id: "team-0", name: "Team Customer Portal", type: "Stream-aligned" as const, slack: "#team-portal", cc: "CC-1010", dept: "Digital Kundupplevelse", dom: "dom-0" },
    { id: "team-1", name: "Team Billing Hub", type: "Stream-aligned" as const, slack: "#team-billing", cc: "CC-1020", dept: "Finans & Betalning", dom: "dom-1" },
    { id: "team-2", name: "Team Logistics Core", type: "Stream-aligned" as const, slack: "#team-logistics", cc: "CC-1030", dept: "Supply Chain", dom: "dom-2" },
    { id: "team-3", name: "Team Finance Ledger", type: "Complicated-subsystem" as const, slack: "#team-ledger", cc: "CC-1040", dept: "Koncernekonomi", dom: "dom-3" },
    { id: "team-4", name: "Team HR & People", type: "Stream-aligned" as const, slack: "#team-hr", cc: "CC-1050", dept: "People & Culture", dom: "dom-3" },
    { id: "team-5", name: "Team Security & SecOps", type: "Enabling" as const, slack: "#team-secops", cc: "CC-1060", dept: "CISO Office", dom: "dom-4" },
    { id: "team-6", name: "Team Cloud Platform", type: "Platform" as const, slack: "#team-cloud-platform", cc: "CC-1070", dept: "Infrastruktur & Drift", dom: "dom-4" }
  ];
  teams.forEach(t => {
    seedNodes.push({
      id: t.id,
      type: "Team",
      name: t.name,
      description: `Agilt team (${t.type}) med leverans- och förvaltningsansvar inom ${t.dept.toLowerCase()}.`,
      teamType: t.type,
      slackChannel: t.slack,
      wikiUrl: `https://wiki.internal.org/teams/${t.id}`,
      costCenter: t.cc,
      department: t.dept,
      deliveryModel: "Inhouse",
      leadPersonId: "person-1",
      externalIds: { jiraTeam: `JIRA-${t.id.toUpperCase()}`, entraGroup: `grp-entra-${t.id}` }
    });
  });

  const domains = [
    { id: "dom-0", name: "Kund & Digitala Kanaler", tag: "domain:customer-channels", cc: "CC-1010", owner: "person-1", team: "team-0", parent: undefined },
    { id: "dom-1", name: "Betalning & Fakturering", tag: "domain:payments-billing", cc: "CC-1020", owner: "person-3", team: "team-1", parent: undefined },
    { id: "dom-1a", name: "Realtidsclearing & Kort", tag: "domain:realtime-clearing", cc: "CC-1025", owner: "person-3", team: "team-1", parent: "dom-1" },
    { id: "dom-2", name: "Supply Chain & Order", tag: "domain:supply-logistics", cc: "CC-1030", owner: "person-1", team: "team-2", parent: undefined },
    { id: "dom-3", name: "Koncernekonomi & Reskontra", tag: "domain:core-finance", cc: "CC-1040", owner: "person-3", team: "team-3", parent: undefined },
    { id: "dom-4", name: "Säkerhet & Molnplattform", tag: "domain:platform-security", cc: "CC-1060", owner: "person-0", team: "team-6", parent: undefined }
  ];
  domains.forEach(d => {
    seedNodes.push({
      id: d.id,
      type: "Produktomrade",
      name: d.name,
      description: `Organisatoriskt och tekniskt produktområde (molntagg ${d.tag}).`,
      parentDomainId: d.parent,
      cloudDomainTag: d.tag,
      costCenter: d.cc,
      domainOwnerPersonId: d.owner,
      ownerTeamId: d.team,
      externalIds: { cloudTag: d.tag, finOpsUnit: d.cc }
    });
    if (d.parent) {
      seedEdges.push({ id: `edge-${d.id}-child-${d.parent}`, sourceId: d.id, targetId: d.parent, type: "CHILD_OF" });
    }
  });
  teams.forEach(t => {
    seedEdges.push({ id: `edge-${t.id}-dom-${t.dom}`, sourceId: t.id, targetId: t.dom, type: "BELONGS_TO_DOMAIN" });
  });

  const vendors = [
    { id: "vendor-0", name: "SAP Svenska AB", vDom: "sap.com", country: "Tyskland", org: "556000-0001", risk: "Low", orgType: "Leverantor" },
    { id: "vendor-1", name: "Microsoft Corporation", vDom: "microsoft.com", country: "USA", org: "US-91-1144442", risk: "Low", orgType: "Leverantor" },
    { id: "vendor-2", name: "Salesforce Inc", vDom: "salesforce.com", country: "USA", org: "US-94-3320693", risk: "Medium", orgType: "Leverantor" },
    { id: "vendor-3", name: "Okta Inc", vDom: "okta.com", country: "USA", org: "US-26-4179438", risk: "Low", orgType: "Leverantor" },
    { id: "vendor-4", name: "Skatteverket", vDom: "skatteverket.se", country: "Sverige", org: "202100-5448", risk: "Low", orgType: "Myndighet" },
    { id: "vendor-5", name: "Amazon Web Services EMEA", vDom: "aws.amazon.com", country: "Irland", org: "IE-9672880W", risk: "Low", orgType: "Leverantor" }
  ];
  vendors.forEach(v => {
    seedNodes.push({
      id: v.id,
      type: "Leverantor",
      name: v.name,
      description: `Extern motpart / leverantör (${v.orgType}): ${v.name}.`,
      vendorDomain: v.vDom,
      contractUrl: `https://procurement.internal.org/vendors/${v.id}`,
      externalContractRef: `DEAL-${v.id.toUpperCase()}`,
      countryOfOrigin: v.country,
      orgNumber: v.org,
      organisationType: v.orgType,
      supplierRiskLevel: v.risk,
      dpaSigned: true,
      nis2Audited: true
    });
  });

  const formagor = [
    { id: "cap-0", name: "Kundrelationer & Självbetjäning", level: 1, type: "Core_Operational", crit: "High", impactSek: 250000, dom: "dom-0", now: 3, tgt: 5 },
    { id: "cap-1", name: "Fakturering & Betalning", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 3, tgt: 5 },
    { id: "cap-2", name: "Supply Chain & Orderflöde", level: 1, type: "Core_Operational", crit: "High", impactSek: 150000, dom: "dom-2", now: 3, tgt: 4 },
    { id: "cap-3", name: "Finansiell Redovisning & Bokslut", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 300000, dom: "dom-3", now: 2, tgt: 4 },
    { id: "cap-4", name: "Digital Plattform & Identitet", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 400000, dom: "dom-4", now: 4, tgt: 5 },
    { id: "cap-10", name: "Kreditbedömning & Kundonboarding", level: 2, parent: "cap-0", type: "Differentiating", crit: "High", impactSek: 220000, dom: "dom-0", now: 3, tgt: 5 },
    { id: "cap-11", name: "Realtidsbetalningar", level: 2, parent: "cap-1", type: "Differentiating", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 4, tgt: 5 },
    { id: "cap-12", name: "Automatiserad Fakturering", level: 2, parent: "cap-1", type: "Core_Operational", crit: "High", impactSek: 240000, dom: "dom-1", now: 2, tgt: 4 },
    { id: "cap-13", name: "Identitets- & Åtkomsthantering (IAM)", level: 2, parent: "cap-4", type: "Core_Operational", crit: "Critical", impactSek: 400000, dom: "dom-4", now: 4, tgt: 5 },
    { id: "cap-20", name: "BankID- & OIDC-autentisering", level: 3, parent: "cap-13", type: "Core_Operational", crit: "Critical", impactSek: 400000, dom: "dom-4", now: 4, tgt: 5 },
    { id: "cap-21", name: "SEPA / ISO 20022 Betalningsclearing", level: 3, parent: "cap-11", type: "Differentiating", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 3, tgt: 5 }
  ];
  formagor.forEach(f => {
    seedNodes.push({
      id: f.id,
      type: "Formaga",
      name: f.name,
      description: `Verksamhetsförmåga (Nivå L${f.level}) med direkt avbrottskonsekvens och mognadsmätning.`,
      level: f.level,
      parentId: f.parent,
      strategicType: f.type,
      criticality: f.crit,
      downtimeImpactPerHourSek: f.impactSek,
      impactNote: `Avbrott påverkar ${f.name.toLowerCase()} med ca ${(f.impactSek / 1000).toFixed(0)} kSEK/h.`,
      maturityNow: f.now,
      maturityTarget: f.tgt,
      tempo: f.type === "Differentiating" ? 3 : 12,
      businessOwnerPersonId: "person-2",
      domainId: f.dom
    });
    if (f.parent) {
      seedEdges.push({ id: `edge-${f.id}-child-${f.parent}`, sourceId: f.id, targetId: f.parent, type: "CHILD_OF" });
    }
    if (f.dom) {
      seedEdges.push({ id: `edge-${f.id}-dom-${f.dom}`, sourceId: f.id, targetId: f.dom, type: "BELONGS_TO_DOMAIN" });
    }
  });

  const components = [
    { id: "comp-0", name: "PostgreSQL Aurora Kluster", type: "Database_RDBMS", ver: "16.2", slug: "postgresql", eol: "2028-11-09", tempo: 12, radar: "Adopt", host: "AWS RDS eu-north-1", team: "team-6", consumers: 3 },
    { id: "comp-1", name: "Kafka Event Broker", type: "MessageBroker", ver: "3.6.0", slug: "apache-kafka", eol: "2026-10-15", tempo: 12, radar: "Adopt", host: "Confluent Cloud AWS", team: "team-6", consumers: 3 },
    { id: "comp-2", name: "Corporate Auth OIDC SDK", type: "SharedLibrary", ver: "2.1.0", slug: "nodejs", eol: "2027-04-30", tempo: 6, radar: "Adopt", host: "GitHub Package Registry", team: "team-5", consumers: 2 },
    { id: "comp-3", name: "IBM DB2 z/OS Mainframe Engine", type: "Database_RDBMS", ver: "12.0", slug: "ibm-db2", eol: "2025-09-30", tempo: 60, radar: "Hold", host: "OnPrem Hall A", team: "team-3", consumers: 2 }
  ];
  components.forEach(c => {
    seedNodes.push({
      id: c.id,
      type: "Komponent",
      name: c.name,
      description: `Delad plattformskomponent / styrt ramverk (${c.consumers} konsumenter): ${c.name}.`,
      componentType: c.type,
      version: c.ver,
      eolProductSlug: c.slug,
      endOfLifeDate: c.eol,
      trackLifecycle: true,
      tempo: c.tempo,
      criticality: c.radar === "Hold" ? "Critical" : "High",
      techRadarStatus: c.radar,
      hostingEnvironment: c.host,
      vendorOrSource: c.name.includes("Corporate") ? "InHouse_Internal" : c.name.includes("IBM") ? "Commercial" : "OpenSource",
      licenseType: c.name.includes("IBM") ? "Commercial" : "Apache-2.0",
      purl: `pkg:generic/${c.slug}@${c.ver}`,
      sharedConsumerCount: c.consumers,
      ownerTeamId: c.team,
      operatedByTeamId: "team-6"
    });
    seedEdges.push({ id: `edge-${c.id}-team`, sourceId: c.id, targetId: c.team, type: "OPERATED_BY" });
  });

  const commercialProducts = [
    { id: "prod-0", name: "Salesforce Customer Cloud", vendor: "vendor-2", sla: "99.9%", cat: "SaaS_Application", lic: "Named_User_Seats" },
    { id: "prod-1", name: "SAP S/4 & NetWeaver Pack", vendor: "vendor-0", sla: "99.95%", cat: "COTS_Software", lic: "Enterprise_Flat" },
    { id: "prod-2", name: "AWS EKS & Cloud Container Suite", vendor: "vendor-5", sla: "99.99%", cat: "Platform_PaaS", lic: "Consumption_Usage" },
    { id: "prod-3", name: "Okta Workforce Identity", vendor: "vendor-3", sla: "99.99%", cat: "SaaS_Application", lic: "Named_User_Seats" },
    { id: "prod-4", name: "Microsoft Entra & M365 E5", vendor: "vendor-1", sla: "99.9%", cat: "SaaS_Application", lic: "Named_User_Seats" }
  ];
  commercialProducts.forEach(cp => {
    seedNodes.push({
      id: cp.id,
      type: "Produkt",
      name: cp.name,
      description: `Kommersiell produktlicens och leverantörsavtal för ${cp.name}.`,
      vendorId: cp.vendor,
      slaAvailability: cp.sla,
      productCategory: cp.cat,
      licenseModel: cp.lic,
      contractUrl: "https://procurement.internal.org/ref",
      externalContractRef: `DEAL-${cp.id.toUpperCase()}`,
      ownerTeamId: "team-6"
    });
    seedEdges.push({ id: `edge-${cp.id}-sup`, sourceId: cp.id, targetId: cp.vendor, type: "SUPPLIED_BY" });
  });

  const applikationer = [
    { id: "app-0", name: "Customer Web Portal", tempo: 1, dom: "dom-0", cap: "cap-10", debt: "Low", crit: "High", state: "AsIs", action: "Invest", slo: "99.95%", model: "PaaS_Cloud", team: "team-0", lang: "TypeScript", fw: "React 19 / Next.js", comp: "comp-0", compK: 0.25, prod: "prod-2", tco: 950000 },
    { id: "app-1", name: "Mobile Client App", tempo: 1, dom: "dom-0", cap: "cap-0", debt: "Low", crit: "High", state: "AsIs", action: "Invest", slo: "99.9%", model: "PaaS_Cloud", team: "team-0", lang: "Kotlin/Swift", fw: "React Native", comp: "comp-0", compK: 0.20, prod: "prod-2", tco: 780000 },
    { id: "app-2", name: "Payment Broker Gateway", tempo: 3, dom: "dom-1", cap: "cap-21", debt: "Medium", crit: "Critical", state: "AsIs", action: "Invest", slo: "99.99%", model: "PaaS_Cloud", team: "team-1", lang: "Java 21", fw: "Spring Boot 3", comp: "comp-1", compK: 0.25, prod: "prod-2", tco: 1420000 },
    { id: "app-3", name: "SAP Invoice Scheduler", tempo: 24, dom: "dom-1", cap: "cap-12", debt: "High", crit: "Critical", state: "Transition", action: "Migrate", slo: "99.95%", model: "Hybrid", team: "team-3", lang: "ABAP", fw: "SAP NetWeaver", comp: "comp-3", compK: 0.55, prod: "prod-1", tco: 2100000 },
    { id: "app-4", name: "Mainframe Billing Engine", tempo: 60, dom: "dom-3", cap: "cap-3", debt: "Critical", crit: "Critical", state: "AsIs", action: "Eliminate", slo: "99.99%", model: "OnPremise", team: "team-3", lang: "COBOL", fw: "CICS/zOS", comp: "comp-3", compK: 0.70, prod: "prod-1", tco: 3400000 },
    { id: "app-5", name: "Logistics API Router", tempo: 6, dom: "dom-2", cap: "cap-2", debt: "Low", crit: "High", state: "AsIs", action: "Tolerate", slo: "99.9%", model: "PaaS_Cloud", team: "team-2", lang: "Go", fw: "Gin", comp: "comp-1", compK: 0.20, prod: "prod-2", tco: 640000 },
    { id: "app-6", name: "Okta OIDC Identity Hub", tempo: 6, dom: "dom-4", cap: "cap-20", debt: "Low", crit: "Critical", state: "AsIs", action: "Invest", slo: "99.99%", model: "SaaS", team: "team-5", lang: "TypeScript", fw: "Node.js 22", comp: "comp-2", compK: 0.20, prod: "prod-3", tco: 580000 },
    { id: "app-7", name: "CloudPay Target Ledger", tempo: 2, dom: "dom-3", cap: "cap-21", debt: "Low", crit: "Critical", state: "Target", action: "Invest", slo: "99.99%", model: "PaaS_Cloud", team: "team-1", lang: "Kotlin", fw: "Ktor / EventSourced", comp: "comp-0", compK: 0.15, prod: "prod-2", tco: 790000 }
  ];
  applikationer.forEach(app => {
    seedNodes.push({
      id: app.id,
      type: "Applikation",
      name: app.name,
      description: `Självständigt driftsatt applikation i domän ${app.dom} (${app.fw}).`,
      tempo: app.tempo,
      criticality: app.crit,
      techDebt: app.debt,
      state: app.state,
      action: app.action,
      deliveryModel: app.model,
      hostingLocation: app.lang === "COBOL" ? "OnPrem Mainframe Hall A" : "AWS eu-north-1",
      targetAvailabilitySlo: app.slo,
      annualTcoSek: app.tco,
      domainId: app.dom,
      primaryLanguage: app.lang,
      runtimeFramework: app.fw,
      runtimeEnvironment: app.lang === "COBOL" ? "Mainframe z/OS" : "Kubernetes (EKS)",
      gitRepoUrl: `https://github.com/corp-org/${app.name.toLowerCase().replace(/\s+/g, "-")}`,
      defaultBranch: "main",
      deploymentFrequency: app.tempo <= 2 ? "Weekly" : app.tempo <= 6 ? "Sprint" : "Annual",
      ownerTeamId: app.team,
      developedByTeamId: app.team,
      operatedByTeamId: "team-6",
      securedByTeamId: "team-5"
    });
    seedEdges.push({ id: `edge-${app.id}-dom`, sourceId: app.id, targetId: app.dom, type: "BELONGS_TO_DOMAIN" });
    seedEdges.push({ id: `edge-${app.id}-cap`, sourceId: app.id, targetId: app.cap, type: "REALISES" });
    seedEdges.push({ id: `edge-${app.id}-team`, sourceId: app.id, targetId: app.team, type: "OWNED_BY" });
    seedEdges.push({ id: `edge-${app.id}-ops`, sourceId: app.id, targetId: "team-6", type: "OPERATED_BY" });
    if (app.prod) {
      seedEdges.push({ id: `edge-${app.id}-prod`, sourceId: app.id, targetId: app.prod, type: "USES_PRODUCT" });
    }
    if (app.comp) {
      seedEdges.push({
        id: `edge-${app.id}-comp`,
        sourceId: app.id,
        targetId: app.comp,
        type: "DEPENDS_ON",
        coupling: app.compK,
        kontrakt: app.comp === "comp-3" ? "Direkt DB2 z/OS-tabellkoppling (Hög plattformsskjuvning)" : `Managed driver mot ${app.comp}`
      });
    }
  });
  seedEdges.push({
    id: "edge-app-0-comp-2",
    sourceId: "app-0",
    targetId: "comp-2",
    type: "DEPENDS_ON",
    coupling: 0.15,
    kontrakt: "SemVer OIDC SDK v2.x"
  });

  const services = [
    { id: "srv-0", name: "Customer Profile REST API v2", svcType: "REST_API", tempo: 6, slo: "99.95%", contract: "openapi://customer-profile/v2", provider: "app-0", consumers: [{ app: "app-1", k: 0.20 }, { app: "app-2", k: 0.25 }], cap: "cap-0", team: "team-0" },
    { id: "srv-1", name: "Payment Clearing gRPC Contract", svcType: "gRPC", tempo: 12, slo: "99.99%", contract: "proto://payments.clearing.v1", provider: "app-2", consumers: [{ app: "app-0", k: 0.20 }], cap: "cap-21", team: "team-1" },
    { id: "srv-2", name: "Invoice Dispatch SOAP Service", svcType: "SOAP", tempo: 24, slo: "99.9%", contract: "wsdl://sap-invoice-dispatch/v1", provider: "app-3", consumers: [{ app: "app-0", k: 0.55 }], cap: "cap-12", team: "team-3" },
    { id: "srv-3", name: "Billing Ledger Batch Queue", svcType: "BatchQueue", tempo: 36, slo: "99.9%", contract: "mq://zos.billing.ledger.fixedwidth", provider: "app-4", consumers: [{ app: "app-2", k: 0.50 }], cap: "cap-3", team: "team-3" }
  ];
  services.forEach(s => {
    seedNodes.push({
      id: s.id,
      type: "Service",
      name: s.name,
      description: `Exponerat tjänstekontrakt / glidlager (${s.svcType}) med SLO ${s.slo}.`,
      serviceType: s.svcType,
      tempo: s.tempo,
      targetAvailabilitySlo: s.slo,
      contractRef: s.contract,
      exposedByAppId: s.provider,
      criticality: s.slo === "99.99%" ? "Critical" : "High",
      ownerTeamId: s.team
    });
    seedEdges.push({
      id: `edge-${s.provider}-exposes-${s.id}`,
      sourceId: s.provider,
      targetId: s.id,
      type: "EXPOSES_SERVICE",
      coupling: 0.20,
      kontrakt: s.contract
    });
    seedEdges.push({
      id: `edge-${s.id}-realises-${s.cap}`,
      sourceId: s.id,
      targetId: s.cap,
      type: "REALISES"
    });
    s.consumers.forEach((cons, idx) => {
      seedEdges.push({
        id: `edge-${cons.app}-consumes-${s.id}-${idx}`,
        sourceId: cons.app,
        targetId: s.id,
        type: "CONSUMES_SERVICE",
        coupling: cons.k,
        kontrakt: s.contract
      });
    });
  });

  const informationNodes = [
    { id: "info-0", name: "Customer Profiles", appMaster: "app-0", readers: ["app-1", "app-2"], gdpr: true, art9: false, sec: "Confidential", k: "K3" as const, r: "R3" as const, t: "T3" as const, comp: "comp-0" },
    { id: "info-1", name: "Transaction Vault", appMaster: "app-4", readers: ["app-2", "app-3"], gdpr: true, art9: true, sec: "Restricted", k: "K4" as const, r: "R4" as const, t: "T4" as const, comp: "comp-3" },
    { id: "info-2", name: "Invoice & Billing Ledger", appMaster: "app-3", readers: ["app-2"], gdpr: true, art9: false, sec: "Confidential", k: "K3" as const, r: "R3" as const, t: "T2" as const, comp: "comp-0" },
    { id: "info-3", name: "Identity & Access Audits", appMaster: "app-6", readers: ["app-0"], gdpr: true, art9: false, sec: "Internal", k: "K2" as const, r: "R4" as const, t: "T3" as const, comp: "comp-1" }
  ];
  informationNodes.forEach(info => {
    seedNodes.push({
      id: info.id,
      type: "Information",
      name: info.name,
      description: `Auktoritär informationsmängd för ${info.name.toLowerCase()} (System of Record: ${info.appMaster}).`,
      gdpr: info.gdpr,
      article9Sensitive: info.art9,
      security: info.sec,
      confidentiality: info.k,
      integrity: info.r,
      availability: info.t,
      dataResidency: "EU_EEA",
      nis2Scope: true,
      dataOwnerPersonId: "person-2",
      formatType: "Structured",
      retentionRequirement: "7 år (Bokföringslagen)",
      purgingCapability: "Automated",
      encryptionAtRest: true,
      encryptionInTransit: true,
      auditLoggingRequired: true,
      tempo: 24
    });
    seedEdges.push({
      id: `edge-${info.id}-master`,
      sourceId: info.appMaster,
      targetId: info.id,
      type: "MASTER_OF",
      creates: true,
      reads: true,
      updates: true
    });
    info.readers.forEach(readerId => {
      seedEdges.push({
        id: `edge-${readerId}-reads-${info.id}`,
        sourceId: readerId,
        targetId: info.id,
        type: "READS",
        creates: false,
        reads: true,
        updates: false
      });
    });
    if (info.comp) {
      seedEdges.push({ id: `edge-${info.comp}-persist-${info.id}`, sourceId: info.comp, targetId: info.id, type: "PERSISTS" });
    }
  });

  const people = [
    { id: "person-0", name: "Anna Lindqvist", role: "Chief Information Security Officer (CISO)", email: "anna.lindqvist@forefront.se", team: "team-5", gh: "annal-sec" },
    { id: "person-1", name: "Erik Bergström", role: "Lead Enterprise Architect", email: "erik.bergstrom@forefront.se", team: "team-0", gh: "erikb-ea" },
    { id: "person-2", name: "Karin Holmberg", role: "Informationsägare Kund & Finans", email: "karin.holmberg@forefront.se", team: "team-0", gh: "karinh-data" },
    { id: "person-3", name: "Mikael Ek", role: "Domänägare Betalning & Ekonomi", email: "mikael.ek@forefront.se", team: "team-1", gh: "mikaele-po" }
  ];
  people.forEach(p => {
    seedNodes.push({
      id: p.id,
      type: "Person",
      name: p.name,
      description: `${p.role} inom organisationen.`,
      roleTitle: p.role,
      email: p.email,
      employmentType: "Anställd",
      githubUsername: p.gh,
      entraId: `usr-entra-${p.id}`
    });
    seedEdges.push({ id: `edge-${p.id}-team`, sourceId: p.id, targetId: p.team, type: "MEMBER_OF" });
  });

  const integrationNodes = [
    { id: "integ-0", name: "Payment Gateway REST API Flow", pattern: "Sync_REST_API", protocol: "HTTPS/JSON", app: "app-2", target: "app-0", sec: "Restricted", tempo: 3, team: "team-1", k: 0.35, info: "info-1", via: [] as string[], impl: "BackendService" },
    { id: "integ-1", name: "Billing Events Kafka Stream", pattern: "Async_EventStream", protocol: "Kafka/Avro", app: "app-4", target: "app-2", sec: "Confidential", tempo: 24, team: "team-1", k: 0.20, info: "info-1", via: ["comp-1"], impl: "EventConsumer" },
    { id: "integ-2", name: "Skatteverket Momsdeklaration Export", pattern: "Batch_SFTP", protocol: "SFTP/XML", app: "app-3", target: "vendor-4", sec: "Restricted", tempo: 12, team: "team-3", k: 0.30, info: "info-2", via: ["comp-1"], impl: "ScheduledJob" }
  ];
  integrationNodes.forEach(integ => {
    seedNodes.push({
      id: integ.id,
      type: "Integration",
      name: integ.name,
      description: `Integrationsflöde (${integ.pattern}) över ${integ.protocol}.`,
      protocol: integ.protocol,
      integrationPattern: integ.pattern,
      integrationType: integ.pattern,
      security: integ.sec,
      tempo: integ.tempo,
      couplingFactor: integ.k,
      networkExposure: integ.target.startsWith("vendor-") ? "External_Partner" : "Internal_Private",
      authMethod: "OAuth2_mTLS",
      initiation: integ.pattern.includes("Batch") ? "Scheduled" : "EventDriven",
      implementedIn: integ.impl,
      viaComponentIds: integ.via,
      ownerTeamId: integ.team,
      integratedByTeamId: "team-1"
    });
    seedEdges.push({ id: `edge-${integ.app}-exp-${integ.id}`, sourceId: integ.app, targetId: integ.id, type: "EXPOSED_BY" });
    seedEdges.push({ id: `edge-${integ.id}-tgt-${integ.target}`, sourceId: integ.id, targetId: integ.target, type: "FLOWS_TO" });
    seedEdges.push({ id: `edge-${integ.id}-team`, sourceId: integ.id, targetId: integ.team, type: "OWNED_BY" });
    if (integ.info) {
      seedEdges.push({ id: `edge-${integ.id}-transp-${integ.info}`, sourceId: integ.id, targetId: integ.info, type: "TRANSPORTS" });
    }
  });

  const integrations = [
    { src: "app-0", tgt: "app-3", coupling: 0.65, contract: "Synkront REST->RFC-anrop utan glidlager (Webbportal -> SAP Faktura)" },
    { src: "app-2", tgt: "app-4", coupling: 0.55, contract: "Direkt TCP/CICS-transaktion (Payment Gateway -> Mainframe Billing)" },
    { src: "app-6", tgt: "app-0", coupling: 0.15, contract: "OIDC / JWT Token Validation" }
  ];
  integrations.forEach((integ, i) => {
    seedEdges.push({
      id: `edge-integ-${i}`,
      sourceId: integ.src,
      targetId: integ.tgt,
      type: "INTEGRATES",
      coupling: integ.coupling,
      kontrakt: integ.contract
    });
  });

  return { nodes: seedNodes, edges: seedEdges };
}
