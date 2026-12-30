import type {
  ApplicationRole,
  ApplicationType,
  ArchitectureState,
  AvailabilityLevel,
  CapabilityCategory,
  CapabilityPerspective,
  ComponentType,
  ConfidentialityLevel,
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  EAEdge,
  EANode,
  EvidenceLevel,
  ExceptionDomain,
  ExceptionStatus,
  IntegrityLevel,
  LifecycleState,
  OperationalState,
  OrganisationType,
  ProcessCategory,
  SecurityClassification,
  ServiceKind,
  ServiceTier,
  ServiceType,
  SloClass,
  SourceOfTruth,
  TechnicalControl,
  TechnicalVisibility,
  TimeAction,
  WorkState
} from "./metamodel";

export function generateDecoupledLandscape(): { nodes: EANode[]; edges: EAEdge[] } {
  const seedNodes: EANode[] = [];
  const seedEdges: EAEdge[] = [];

  // 1. Teams (Zon 1 - Multi-team ansvar & Team Topologies)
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
      wikiUrl: `https://wiki.example.org/teams/${t.id}`,
      costCenter: t.cc,
      department: t.dept,
      leadPersonId: "person-1",
      externalIds: { jiraTeam: `JIRA-${t.id.toUpperCase()}`, entraGroup: `grp-entra-${t.id}` }
    });
  });

  // 2. Produktområden / Domäner (Zon 1 - Beslut 1B: ersätter System-gruppering med maskinspårbar domän)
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
      seedEdges.push({ id: `edge-${d.id}-parent-${d.parent}`, sourceId: d.id, targetId: d.parent, type: "CHILD_OF" });
    }
  });
  teams.forEach(t => {
    seedEdges.push({ id: `edge-${t.id}-dom-${t.dom}`, sourceId: t.id, targetId: t.dom, type: "BELONGS_TO_DOMAIN" });
  });

  // 3. Leverantörer (Zon 2 - inkl. koncernkedja parentVendorId, infraOwnerId & utredningskandidater #112)
  const vendors: Array<{
    id: string;
    name: string;
    legal: string;
    domain: string;
    country: string;
    org: string;
    risk: string;
    orgType: OrganisationType;
    parent: string | undefined;
    infra: string | undefined;
    cand: boolean;
  }> = [
    { id: "vendor-0", name: "SAP Svenska AB", legal: "SAP Svenska Aktiebolag", domain: "sap.com", country: "Tyskland", org: "556000-0001", risk: "Low", orgType: "Leverantor", parent: undefined, infra: "vendor-1", cand: false },
    { id: "vendor-1", name: "Microsoft Corporation", legal: "Microsoft Ireland Operations Ltd", domain: "microsoft.com", country: "Irland", org: "US-91-1144442", risk: "Low", orgType: "Leverantor", parent: undefined, infra: undefined, cand: false },
    { id: "vendor-2", name: "Salesforce Inc", legal: "SFDC Ireland Limited", domain: "salesforce.com", country: "USA", org: "US-94-3320693", risk: "Medium", orgType: "Leverantor", parent: undefined, infra: "vendor-5", cand: false },
    { id: "vendor-3", name: "Okta Inc", legal: "Okta Inc.", domain: "okta.com", country: "USA", org: "US-26-4179438", risk: "Low", orgType: "Leverantor", parent: undefined, infra: "vendor-5", cand: false },
    { id: "vendor-4", name: "Skatteverket", legal: "Skatteverket", domain: "skatteverket.se", country: "Sverige", org: "202100-5448", risk: "Low", orgType: "Myndighet", parent: undefined, infra: undefined, cand: false },
    { id: "vendor-5", name: "Nordic Sovereign Cloud & OpenStack AB", legal: "Nordic Sovereign Cloud AB", domain: "nordic-cloud.example.org", country: "Sverige", org: "556000-0055", risk: "Low", orgType: "Leverantor", parent: undefined, infra: undefined, cand: false },
    { id: "vendor-cand-1", name: "Stripe Billing Cloud", legal: "Stripe Payments Europe Limited", domain: "stripe.com", country: "Irland", org: "IE-513174", risk: "Low", orgType: "Leverantor", parent: undefined, infra: "vendor-5", cand: true },
    { id: "vendor-cand-2", name: "MuleSoft Financial Suite", legal: "MuleSoft UK Limited", domain: "mulesoft.com", country: "USA", org: "UK-07611398", risk: "Medium", orgType: "Leverantor", parent: "vendor-2", infra: "vendor-5", cand: true }
  ];
  vendors.forEach(v => {
    seedNodes.push({
      id: v.id,
      type: "Leverantor",
      name: v.name,
      description: `Extern motpart / leverantör (${v.orgType}): ${v.name}${v.cand ? " [Kandidat under utredning]" : ""}.`,
      legalName: v.legal,
      vendorDomain: v.domain,
      parentVendorId: v.parent,
      infraOwnerId: v.infra,
      isCandidate: v.cand,
      contractUrl: `https://procurement.example.org/vendors/${v.id}`,
      externalContractRef: `DEAL-${v.id.toUpperCase()}`,
      countryOfOrigin: v.country,
      orgNumber: v.org,
      organisationType: v.orgType,
      supplierRiskLevel: v.risk,
      dpaSigned: !v.cand,
      nis2Audited: !v.cand
    });
  });

  // 4. Förmågor L1-LN (Zon 1 - VF/Business & ITP/Platform, obegränsat djup 1..N, ADR 0027)
  const formagor: Array<{
    id: string;
    name: string;
    code: string;
    perspective: CapabilityPerspective;
    capabilityCategory: CapabilityCategory;
    level: number;
    parent?: string;
    type: string;
    crit: CriticalityLevel;
    impactSek: number;
    dom: string;
    now: number;
    tgt: number;
    ownerTeam?: string;
    isDraft?: boolean;
    maturityNote?: string;
    realisedBy?: string;
  }> = [
    // VF (Business) L1
    { id: "cap-0", name: "Kundrelationer & Självbetjäning", code: "VF-01", perspective: "Business", capabilityCategory: "Core", level: 1, type: "Core_Operational", crit: "High", impactSek: 250000, dom: "dom-0", now: 3, tgt: 5 },
    { id: "cap-1", name: "Fakturering & Betalning", code: "VF-02", perspective: "Business", capabilityCategory: "Core", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 3, tgt: 5, ownerTeam: "team-1" },
    { id: "cap-2", name: "Supply Chain & Orderflöde", code: "VF-03", perspective: "Business", capabilityCategory: "Core", level: 1, type: "Core_Operational", crit: "High", impactSek: 150000, dom: "dom-2", now: 3, tgt: 4 },
    { id: "cap-3", name: "Finansiell Redovisning & Bokslut", code: "VF-04", perspective: "Business", capabilityCategory: "Supporting", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 300000, dom: "dom-3", now: 2, tgt: 4 },
    { id: "cap-4", name: "Digital Plattform & Identitet", code: "VF-05", perspective: "Business", capabilityCategory: "Supporting", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 400000, dom: "dom-4", now: 4, tgt: 5 },
    // VF L2
    { id: "cap-10", name: "Kreditbedömning & Kundonboarding", code: "VF-01.1", perspective: "Business", capabilityCategory: "Core", level: 2, parent: "cap-0", type: "Differentiating", crit: "High", impactSek: 220000, dom: "dom-0", now: 3, tgt: 5 },
    { id: "cap-11", name: "Realtidsbetalningar", code: "VF-02.1", perspective: "Business", capabilityCategory: "Core", level: 2, parent: "cap-1", type: "Differentiating", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 4, tgt: 5 },
    { id: "cap-12", name: "Automatiserad Fakturering", code: "VF-02.2", perspective: "Business", capabilityCategory: "Core", level: 2, parent: "cap-1", type: "Core_Operational", crit: "High", impactSek: 240000, dom: "dom-1", now: 2, tgt: 4 },
    { id: "cap-13", name: "Identitets- & Åtkomsthantering (IAM)", code: "VF-05.1", perspective: "Business", capabilityCategory: "Supporting", level: 2, parent: "cap-4", type: "Core_Operational", crit: "Critical", impactSek: 400000, dom: "dom-4", now: 4, tgt: 5 },
    { id: "cap-14", name: "Automatiserad Klimat- & Hållbarhetsrapportering (CSRD)", code: "VF-04.1", perspective: "Business", capabilityCategory: "Management", level: 2, parent: "cap-3", type: "Differentiating", crit: "High", impactSek: 120000, dom: "dom-3", now: 1, tgt: 4 },
    // VF L3–L4 (visar uppåthärledning L4 -> L3 -> L2 -> L1)
    { id: "cap-20", name: "BankID- & OIDC-autentisering", code: "VF-05.1.1", perspective: "Business", capabilityCategory: "Supporting", level: 3, parent: "cap-13", type: "Core_Operational", crit: "Critical", impactSek: 400000, dom: "dom-4", now: 4, tgt: 5 },
    { id: "cap-21", name: "SEPA / ISO 20022 Betalningsclearing", code: "VF-02.1.1", perspective: "Business", capabilityCategory: "Core", level: 3, parent: "cap-11", type: "Differentiating", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 3, tgt: 5 },
    { id: "cap-seed-vf-l4", name: "ISO 20022 Clearing-kvittens & Avstämning", code: "VF-02.1.1.1", perspective: "Business", capabilityCategory: "Core", level: 4, parent: "cap-21", type: "Differentiating", crit: "Critical", impactSek: 500000, dom: "dom-1", now: 3, tgt: 5, realisedBy: "srv-1" },
    // ITP (Platform) L1–L3
    { id: "cap-seed-itp-1", name: "Molnplattform, Händelser & Observabilitet", code: "ITP-SEED-01", perspective: "Platform", capabilityCategory: "Supporting", level: 1, type: "Core_Operational", crit: "Critical", impactSek: 350000, dom: "dom-4", now: 3, tgt: 5, ownerTeam: "team-6" },
    { id: "cap-seed-itp-2", name: "Händelseförmedling & Streaming", code: "ITP-SEED-01.1", perspective: "Platform", capabilityCategory: "Supporting", level: 2, parent: "cap-seed-itp-1", type: "Core_Operational", crit: "High", impactSek: 300000, dom: "dom-4", now: 4, tgt: 5, ownerTeam: "team-6", realisedBy: "comp-1" },
    { id: "cap-seed-itp-3", name: "Automatisk Dead-Letter-återspelning (Schema Registry)", code: "ITP-SEED-01.1.1", perspective: "Platform", capabilityCategory: "Supporting", level: 3, parent: "cap-seed-itp-2", type: "Core_Operational", crit: "High", impactSek: 200000, dom: "dom-4", now: 2, tgt: 4, ownerTeam: "team-6", isDraft: true, maturityNote: "Utkast från plattformsworkshop — väntar på observabilitetsval." }
  ];
  formagor.forEach(f => {
    seedNodes.push({
      id: f.id,
      type: "Formaga",
      name: f.name,
      description: `${f.perspective === "Platform" ? "Plattformsförmåga (ITP)" : "Verksamhetsförmåga (VF)"} nivå L${f.level} med direkt avbrottskonsekvens och mognadsmätning.`,
      code: f.code,
      perspective: f.perspective,
      capabilityCategory: f.capabilityCategory,
      level: f.level,
      parentId: f.parent,
      strategicType: f.type,
      criticality: f.crit,
      downtimeImpactPerHourSek: f.impactSek,
      impactNote: `Avbrott påverkar ${f.name.toLowerCase()} med ca ${(f.impactSek / 1000).toFixed(0)} kSEK/h.`,
      maturityNow: f.now,
      maturityTarget: f.tgt,
      ...(f.maturityNote ? { maturityNote: f.maturityNote } : {}),
      ...(f.isDraft !== undefined ? { isDraft: f.isDraft } : {}),
      businessOwnerPersonId: "person-2",
      domainId: f.dom,
      ...(f.ownerTeam ? { ownerTeamId: f.ownerTeam } : {})
    });
    if (f.parent) {
      seedEdges.push({ id: `edge-${f.id}-child-${f.parent}`, sourceId: f.id, targetId: f.parent, type: "CHILD_OF" });
    }
    if (f.dom) {
      seedEdges.push({ id: `edge-${f.id}-dom-${f.dom}`, sourceId: f.id, targetId: f.dom, type: "BELONGS_TO_DOMAIN" });
    }
    if (f.ownerTeam) {
      seedEdges.push({ id: `edge-${f.id}-owned-${f.ownerTeam}`, sourceId: f.id, targetId: f.ownerTeam, type: "OWNED_BY" });
    }
    if (f.realisedBy) {
      seedEdges.push({ id: `edge-${f.realisedBy}-realises-${f.id}`, sourceId: f.realisedBy, targetId: f.id, type: "REALISES" });
    }
  });

  // 5. Logiska Komponenter & Styrda Byggstenar (Zon 2 - ADR 0006 rev. & ADR 0025, bär τ)
  const components: Array<{
    id: string;
    name: string;
    type: ComponentType;
    ver: string;
    slug: string;
    eol: string;
    tempo: number;
    radar: string;
    archState: ArchitectureState;
    portAction: TimeAction;
    opState: OperationalState;
    lcState: LifecycleState;
    team: string;
    consumers: number;
  }> = [
    { id: "comp-0", name: "PostgreSQL Relationsdatabas", type: "PlatformService", ver: "16.2", slug: "postgresql", eol: "2028-11-09", tempo: 12, radar: "Adopt", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", team: "team-6", consumers: 3 },
    { id: "comp-1", name: "Kafka Event Broker", type: "PlatformService", ver: "3.6.0", slug: "apache-kafka", eol: "2026-10-15", tempo: 12, radar: "Adopt", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", team: "team-6", consumers: 3 },
    { id: "comp-2", name: "Corporate Auth OIDC SDK", type: "FrameworkLibrary", ver: "2.1.0", slug: "nodejs", eol: "2027-04-30", tempo: 6, radar: "Adopt", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", team: "team-5", consumers: 2 },
    { id: "comp-3", name: "Mainframe DB2 Engine", type: "PlatformService", ver: "12.0", slug: "ibm-db2", eol: "2025-09-30", tempo: 60, radar: "Hold", archState: "AsIs", portAction: "Eliminate", opState: "Active", lcState: "Sunset", team: "team-3", consumers: 2 },
    { id: "comp-4", name: "React & TypeScript Web Stack", type: "FrameworkLibrary", ver: "19.0", slug: "react", eol: "2028-12-31", tempo: 6, radar: "Adopt", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", team: "team-0", consumers: 2 }
  ];
  components.forEach(c => {
    const isCrossDomain = c.id === "comp-0" || c.id === "comp-1" || c.id === "comp-2";
    const domId = c.id === "comp-3" ? "dom-3" : c.id === "comp-4" ? "dom-0" : undefined;
    seedNodes.push({
      id: c.id,
      type: "Komponent",
      name: c.name,
      description: `Logisk styrningsbyggsten (${c.consumers} konsumenter): ${c.name}.`,
      componentType: c.type,
      version: c.ver,
      eolProductSlug: c.slug,
      endOfLifeDate: c.eol,
      trackLifecycle: true,
      tempo: c.tempo,
      criticality: c.radar === "Hold" ? "Critical" : "High",
      architectureState: c.archState,
      portfolioAction: c.portAction,
      operationalState: c.opState,
      lifecycleState: c.lcState,
      workState: c.portAction === "Eliminate" ? "Planned" : "NoChange",
      environmentScope: ["prod"],
      sourceOfTruth: "APM",
      evidenceLevel: "Declared",
      confidence: 90,
      techRadarStatus: c.radar,
      vendorOrSource: c.name.includes("Corporate") ? "InHouse_Internal" : c.name.includes("Mainframe") ? "Commercial" : "OpenSource",
      licenseType: c.name.includes("Mainframe") ? "Commercial" : "Apache-2.0",
      sharedConsumerCount: c.consumers,
      intentionallyCrossDomain: isCrossDomain,
      domainId: domId,
      ownerTeamId: c.team,
      operatedByTeamId: "team-6"
    });
    if (domId) {
      seedEdges.push({ id: `edge-${c.id}-dom`, sourceId: c.id, targetId: domId, type: "BELONGS_TO_DOMAIN" });
    }
    seedEdges.push({ id: `edge-${c.id}-team`, sourceId: c.id, targetId: c.team, type: "OPERATED_BY" });
  });

  // 6. Kommersiella Produkter / Licenser (Zon 2 - verkliga COTS/SaaS-produkter; aldrig hosting)
  const commercialProducts: Array<{
    id: string;
    name: string;
    vendor: string;
    sla: string;
    cat: string;
    lic: string;
    cand: boolean;
    cap?: string;
    archState?: ArchitectureState;
    portAction?: TimeAction;
    crit?: CriticalityLevel;
    debt?: CriticalityLevel;
  }> = [
    { id: "prod-0", name: "Salesforce Customer Cloud", vendor: "vendor-2", sla: "99.9%", cat: "SaaS_Application", lic: "Named_User_Seats", cand: false, cap: "cap-0", archState: "AsIs", portAction: "Tolerate", crit: "Medium" },
    { id: "prod-1", name: "SAP S/4 & NetWeaver Pack", vendor: "vendor-0", sla: "99.95%", cat: "COTS_Software", lic: "Enterprise_Flat", cand: false },
    { id: "prod-2", name: "NordicExpense Travel & Receipt SaaS", vendor: "vendor-0", sla: "99.9%", cat: "SaaS_Application", lic: "Named_User_Seats", cand: false },
    { id: "prod-3", name: "Okta Workforce Identity", vendor: "vendor-3", sla: "99.99%", cat: "SaaS_Application", lic: "Named_User_Seats", cand: false },
    { id: "prod-4", name: "Microsoft Entra & M365 E5", vendor: "vendor-1", sla: "99.9%", cat: "SaaS_Application", lic: "Named_User_Seats", cand: false },
    { id: "prod-cand-1", name: "Stripe Revenue & Billing SaaS", vendor: "vendor-cand-1", sla: "99.99%", cat: "SaaS_Application", lic: "Consumption_Usage", cand: true },
    { id: "prod-cand-2", name: "MuleSoft Billing Subledger SaaS", vendor: "vendor-cand-2", sla: "99.95%", cat: "SaaS_Application", lic: "Enterprise_Flat", cand: true }
  ];
  commercialProducts.forEach(cp => {
    seedNodes.push({
      id: cp.id,
      type: "Produkt",
      name: cp.name,
      description: `Kommersiell produktlicens och leverantörsavtal för ${cp.name}${cp.cand ? " [Kandidat]" : ""}.`,
      vendorId: cp.vendor,
      isCandidate: cp.cand,
      slaAvailability: cp.sla,
      productCategory: cp.cat,
      licenseModel: cp.lic,
      contractUrl: "https://procurement.example.org/ref",
      externalContractRef: `DEAL-${cp.id.toUpperCase()}`,
      ownerTeamId: "team-6",
      ...(cp.archState ? { architectureState: cp.archState } : {}),
      ...(cp.portAction ? { portfolioAction: cp.portAction } : {}),
      ...(cp.crit ? { criticality: cp.crit } : {}),
      ...(cp.debt ? { techDebt: cp.debt } : {})
    });
    seedEdges.push({ id: `edge-${cp.id}-sup`, sourceId: cp.id, targetId: cp.vendor, type: "SUPPLIED_BY" });
    if (cp.cap) {
      seedEdges.push({ id: `edge-${cp.id}-realises-${cp.cap}`, sourceId: cp.id, targetId: cp.cap, type: "REALISES" });
    }
  });

  // 7. Applikationer (Zon 2 - Beslut 1A & ADR 0025: 5 LCM-axlar, molnneutrala skalor, τ och REALISES -> Förmåga)
  const applikationer: Array<{
    id: string;
    name: string;
    tempo: number | undefined;
    dom: string;
    cap: string;
    debt: CriticalityLevel | undefined;
    crit: CriticalityLevel | undefined;
    archState: ArchitectureState | undefined;
    portAction: TimeAction | undefined;
    opState: OperationalState | undefined;
    lcState: LifecycleState | undefined;
    wkState: WorkState | undefined;
    slo: string | undefined;
    appType: ApplicationType;
    appRole: ApplicationRole;
    model: DeliveryModel;
    deploy: DeployModel;
    ctrl: TechnicalControl;
    vis: TechnicalVisibility;
    team: string;
    accessTeam: string | undefined;
    entraIds: string[];
    sso: "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked";
    credExp: string | undefined;
    comp: string | undefined;
    compK: number;
    prod: string | undefined;
    tco: number | undefined;
    sourceOfTruth: SourceOfTruth;
    evidenceLevel: EvidenceLevel;
    confidence: number;
    sealed: boolean;
    actionManualOverride?: boolean;
    stateManualOverride?: boolean;
    lifecycleOverrideReason?: string;
    lifecycleOverrideBy?: string;
    lifecycleOverrideAt?: string;
  }> = [
    { id: "app-0", name: "Customer Web Portal", tempo: 1, dom: "dom-0", cap: "cap-10", debt: "Low", crit: "High", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", wkState: "NoChange", slo: "99.95%", appType: "Frontend", appRole: "Business", model: "CustomBuilt", deploy: "ContainerApp", ctrl: "Full", vis: "Full", team: "team-0", accessTeam: "team-5", entraIds: ["00000000-1111-4000-a000-000000000101"], sso: "VerifiedEntraSso", credExp: new Date(Date.now() + 210 * 86400 * 1000).toISOString().slice(0, 10), comp: "comp-0", compK: 0.25, prod: undefined, tco: 950000, sourceOfTruth: "APM", evidenceLevel: "Declared", confidence: 92, sealed: true },
    { id: "app-1", name: "Mobile Client App", tempo: 1, dom: "dom-0", cap: "cap-0", debt: "Low", crit: "High", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", wkState: "NoChange", slo: "99.9%", appType: "Frontend", appRole: "Business", model: "CustomBuilt", deploy: "ContainerApp", ctrl: "Full", vis: "Full", team: "team-0", accessTeam: "team-5", entraIds: ["00000000-1111-4000-a000-000000000102"], sso: "VerifiedEntraSso", credExp: new Date(Date.now() + 140 * 86400 * 1000).toISOString().slice(0, 10), comp: "comp-0", compK: 0.20, prod: undefined, tco: 780000, sourceOfTruth: "APM", evidenceLevel: "Declared", confidence: 90, sealed: true },
    { id: "app-2", name: "Payment Broker Gateway", tempo: 3, dom: "dom-1a", cap: "cap-21", debt: "Medium", crit: "Critical", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", wkState: "NoChange", slo: "99.99%", appType: "API", appRole: "Integration", model: "PaaSBased", deploy: "ContainerApp", ctrl: "Full", vis: "Full", team: "team-1", accessTeam: "team-5", entraIds: ["00000000-1111-4000-a000-000000000201"], sso: "VerifiedEntraSso", credExp: new Date(Date.now() + 190 * 86400 * 1000).toISOString().slice(0, 10), comp: "comp-1", compK: 0.25, prod: undefined, tco: 1420000, sourceOfTruth: "CMDB", evidenceLevel: "Observed", confidence: 94, sealed: true },
    { id: "app-3", name: "SAP Invoice Scheduler", tempo: 24, dom: "dom-1", cap: "cap-12", debt: "High", crit: "Critical", archState: "Transition", portAction: "Migrate", opState: "Active", lcState: "Sunset", wkState: "InProgress", slo: "99.95%", appType: "Batch", appRole: "Business", model: "PurchasedOnPrem", deploy: "VM", ctrl: "Shared", vis: "Limited", team: "team-3", accessTeam: "team-3", entraIds: ["00000000-1111-4000-a000-000000000301", "00000000-1111-4000-a000-000000000302"], sso: "VerifiedEntraSso", credExp: new Date(Date.now() + 24 * 86400 * 1000).toISOString().slice(0, 10), comp: "comp-3", compK: 0.55, prod: "prod-1", tco: 2100000, sourceOfTruth: "APM", evidenceLevel: "Declared", confidence: 88, sealed: true },
    { id: "app-4", name: "Mainframe Billing Engine", tempo: 60, dom: "dom-3", cap: "cap-3", debt: "Critical", crit: "Critical", archState: "AsIs", portAction: "Eliminate", opState: "Active", lcState: "Sunset", wkState: "Planned", slo: "99.99%", appType: "Batch", appRole: "Business", model: "PurchasedOnPrem", deploy: "Mainframe", ctrl: "Full", vis: "Limited", team: "team-3", accessTeam: "team-3", entraIds: ["00000000-1111-4000-a000-000000000401"], sso: "RegisteredNoSso", credExp: undefined, comp: "comp-3", compK: 0.70, prod: "prod-1", tco: 3400000, sourceOfTruth: "APM", evidenceLevel: "Declared", confidence: 95, sealed: true },
    { id: "app-5", name: "Logistics API Router", tempo: 6, dom: "dom-2", cap: "cap-2", debt: "Low", crit: "High", archState: "AsIs", portAction: "Tolerate", opState: "Active", lcState: "Live", wkState: "NoChange", slo: "99.9%", appType: "API", appRole: "Integration", model: "CustomBuilt", deploy: "VM", ctrl: "Full", vis: "Full", team: "team-2", accessTeam: undefined, entraIds: [], sso: "Unlinked", credExp: undefined, comp: "comp-1", compK: 0.20, prod: undefined, tco: 640000, sourceOfTruth: "Pipeline", evidenceLevel: "Observed", confidence: 91, sealed: true, actionManualOverride: true, stateManualOverride: false, lifecycleOverrideReason: "Fryst investeringsbudget under pågående WMS-upphandling (ARB-2026-04); hålls i Tolerate trots låg teknisk skuld.", lifecycleOverrideBy: "kim.architect@example.org", lifecycleOverrideAt: "2026-12-01T09:00:00.000Z" },
    { id: "app-6", name: "Okta OIDC Identity Hub", tempo: 6, dom: "dom-4", cap: "cap-20", debt: "Low", crit: "Critical", archState: "AsIs", portAction: "Invest", opState: "Active", lcState: "Live", wkState: "NoChange", slo: "99.99%", appType: "API", appRole: "Security", model: "SaaS", deploy: "SaaS", ctrl: "ConfigurationOrIntegration", vis: "DeclaredOnly", team: "team-5", accessTeam: "team-5", entraIds: ["00000000-1111-4000-a000-000000000601"], sso: "VerifiedEntraSso", credExp: new Date(Date.now() + 310 * 86400 * 1000).toISOString().slice(0, 10), comp: "comp-2", compK: 0.20, prod: "prod-3", tco: 580000, sourceOfTruth: "APM", evidenceLevel: "Declared", confidence: 93, sealed: true },
    { id: "app-7", name: "CloudPay Target Ledger", tempo: 2, dom: "dom-3", cap: "cap-21", debt: "Low", crit: "Critical", archState: "Target", portAction: "Invest", opState: "Inactive", lcState: "Planned", wkState: "InProgress", slo: "99.99%", appType: "Worker", appRole: "Business", model: "CustomBuilt", deploy: "ContainerApp", ctrl: "Full", vis: "Full", team: "team-1", accessTeam: "team-5", entraIds: ["00000000-1111-4000-a000-000000000701"], sso: "VerifiedEntraSso", credExp: new Date(Date.now() + 260 * 86400 * 1000).toISOString().slice(0, 10), comp: "comp-0", compK: 0.15, prod: undefined, tco: 790000, sourceOfTruth: "APM", evidenceLevel: "Declared", confidence: 86, sealed: true },
    { id: "app-8", name: "NordicExpense Travel & Receipt", tempo: 12, dom: "dom-3", cap: "cap-3", debt: undefined, crit: undefined, archState: undefined, portAction: undefined, opState: undefined, lcState: undefined, wkState: undefined, slo: "99.9%", appType: "Other", appRole: "Business", model: "SaaS", deploy: "SaaS", ctrl: "None", vis: "DeclaredOnly", team: "team-4", accessTeam: "team-4", entraIds: [], sso: "Unlinked", credExp: undefined, comp: undefined, compK: 0, prod: "prod-2", tco: 320000, sourceOfTruth: "Import", evidenceLevel: "Inferred", confidence: 65, sealed: false }
  ];
  applikationer.forEach(app => {
    seedNodes.push({
      id: app.id,
      type: "Applikation",
      name: app.name,
      description: `Självständigt driftsatt applikation i domän ${app.dom}.`,
      ...(app.tempo !== undefined ? { tempo: app.tempo } : {}),
      ...(app.crit !== undefined ? { criticality: app.crit } : {}),
      ...(app.debt !== undefined ? { techDebt: app.debt } : {}),
      ...(app.archState !== undefined ? { architectureState: app.archState } : {}),
      ...(app.portAction !== undefined ? { portfolioAction: app.portAction } : {}),
      ...(app.opState !== undefined ? { operationalState: app.opState } : {}),
      ...(app.lcState !== undefined ? { lifecycleState: app.lcState } : {}),
      ...(app.wkState !== undefined ? { workState: app.wkState } : {}),
      environmentScope: app.id === "app-7" ? ["dev", "stage"] : ["dev", "stage", "prod"],
      ...(app.prod !== undefined ? { commercialProductId: app.prod } : {}),
      applicationType: app.appType,
      applicationRole: app.appRole,
      deliveryModel: app.model,
      deployModel: app.deploy,
      technicalControl: app.ctrl,
      technicalVisibility: app.vis,
      semanticClassificationStatus: app.sealed ? "Classified" : "NeedsReview",
      ...(app.slo !== undefined ? { targetAvailabilitySlo: app.slo } : {}),
      ...(app.tco !== undefined ? { annualTcoSek: app.tco } : {}),
      domainId: app.dom,
      ownerTeamId: app.team,
      accessOwnerTeamId: app.accessTeam,
      entraAppIds: app.entraIds,
      ssoStatus: app.sso,
      credentialExpiryDate: app.credExp,
      developedByTeamId: app.team,
      operatedByTeamId: "team-6",
      securedByTeamId: "team-5",
      externalKey: `cmdb:ci:${app.id}`,
      sourceOfTruth: app.sourceOfTruth,
      sourceRef: `https://cmdb.example.org/ci/${app.id}`,
      lastVerifiedAt: new Date(Date.now() - (app.sealed ? 14 : 210) * 86400 * 1000).toISOString(),
      evidenceLevel: app.evidenceLevel,
      confidence: app.confidence,
      ...(app.actionManualOverride !== undefined ? { actionManualOverride: app.actionManualOverride } : {}),
      ...(app.stateManualOverride !== undefined ? { stateManualOverride: app.stateManualOverride } : {}),
      ...(app.lifecycleOverrideReason !== undefined ? { lifecycleOverrideReason: app.lifecycleOverrideReason } : {}),
      ...(app.lifecycleOverrideBy !== undefined ? { lifecycleOverrideBy: app.lifecycleOverrideBy } : {}),
      ...(app.lifecycleOverrideAt !== undefined ? { lifecycleOverrideAt: app.lifecycleOverrideAt } : {}),
      ...(app.sealed
        ? {
            confirmedAt: new Date(Date.now() - 14 * 86400 * 1000).toISOString(),
            confirmedBy: "Kim Exempel"
          }
        : {})
    });
    seedEdges.push({ id: `edge-${app.id}-dom`, sourceId: app.id, targetId: app.dom, type: "BELONGS_TO_DOMAIN" });
    seedEdges.push({ id: `edge-${app.id}-cap`, sourceId: app.id, targetId: app.cap, type: "REALISES" });
    seedEdges.push({ id: `edge-${app.id}-team`, sourceId: app.id, targetId: app.team, type: "OWNED_BY" });
    seedEdges.push({ id: `edge-${app.id}-ops`, sourceId: app.id, targetId: "team-6", type: "OPERATED_BY" });
    if (app.prod) {
      seedEdges.push({ id: `edge-${app.id}-comm-${app.prod}`, sourceId: app.id, targetId: app.prod, type: "COMMERCIALIZED_AS" });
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
  seedEdges.push(
    {
      id: "edge-app-0-comp-2",
      sourceId: "app-0",
      targetId: "comp-2",
      type: "DEPENDS_ON",
      coupling: 0.15,
      kontrakt: "SemVer OIDC SDK v2.x"
    },
    {
      id: "edge-app-0-composed-comp-4",
      sourceId: "app-0",
      targetId: "comp-4",
      type: "COMPOSED_OF",
      coupling: 0.30,
      kontrakt: "Intern frontend-byggsten (React 19)"
    },
    {
      id: "edge-app-1-composed-comp-4",
      sourceId: "app-1",
      targetId: "comp-4",
      type: "COMPOSED_OF",
      coupling: 0.30,
      kontrakt: "Intern klient-byggsten (React 19)"
    }
  );

  // 8. Services / Tjänstekontrakt (Zon 2 - Beslut 1A & ADR 0025)
  const services: Array<{
    id: string;
    name: string;
    svcType: ServiceType;
    kind: ServiceKind;
    tier: ServiceTier;
    sloClass: SloClass;
    tempo: number;
    slo: string;
    contract: string;
    provider: string;
    consumers: Array<{ app: string; k: number }>;
    cap: string;
    team: string;
    portAction?: TimeAction;
    techDebt?: CriticalityLevel;
    wkState?: WorkState;
  }> = [
    { id: "srv-0", name: "Customer Profile REST API v2", svcType: "REST_API", kind: "ApplicationService", tier: "Tier1", sloClass: "Gold", tempo: 6, slo: "99.95%", contract: "openapi://customer-profile/v2", provider: "app-0", consumers: [{ app: "app-1", k: 0.20 }, { app: "app-2", k: 0.25 }], cap: "cap-0", team: "team-0" },
    { id: "srv-1", name: "Payment Clearing gRPC Contract", svcType: "gRPC", kind: "BusinessService", tier: "Tier1", sloClass: "Gold", tempo: 12, slo: "99.99%", contract: "proto://payments.clearing.v1", provider: "app-2", consumers: [{ app: "app-0", k: 0.20 }], cap: "cap-21", team: "team-1" },
    { id: "srv-2", name: "Invoice Dispatch SOAP Service", svcType: "SOAP", kind: "ApplicationService", tier: "Tier2", sloClass: "Silver", tempo: 24, slo: "99.9%", contract: "wsdl://sap-invoice-dispatch/v1", provider: "app-3", consumers: [{ app: "app-0", k: 0.55 }], cap: "cap-12", team: "team-3", portAction: "Migrate", techDebt: "High", wkState: "Planned" },
    { id: "srv-3", name: "Billing Ledger Batch Queue", svcType: "BatchQueue", kind: "TechnicalService", tier: "Tier2", sloClass: "Silver", tempo: 36, slo: "99.9%", contract: "mq://zos.billing.ledger.fixedwidth", provider: "app-4", consumers: [{ app: "app-2", k: 0.50 }], cap: "cap-3", team: "team-3" }
  ];
  services.forEach(s => {
    seedNodes.push({
      id: s.id,
      type: "Service",
      name: s.name,
      description: `Exponerat tjänstekontrakt / glidlager (${s.svcType}) med SLO ${s.slo}.`,
      serviceType: s.svcType,
      serviceKind: s.kind,
      serviceTier: s.tier,
      sloClass: s.sloClass,
      owningApplicationId: s.provider,
      tempo: s.tempo,
      targetAvailabilitySlo: s.slo,
      contractRef: s.contract,
      exposedByAppId: s.provider,
      criticality: s.slo === "99.99%" ? "Critical" : "High",
      ...(s.techDebt ? { techDebt: s.techDebt } : {}),
      architectureState: "AsIs",
      portfolioAction: s.portAction ?? "Invest",
      operationalState: "Active",
      lifecycleState: "Live",
      workState: s.wkState ?? "NoChange",
      environmentScope: ["prod"],
      sourceOfTruth: "APM",
      evidenceLevel: "Declared",
      confidence: 88,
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
  seedEdges.push({
    id: "edge-srv-3-comp-0",
    sourceId: "srv-3",
    targetId: "comp-0",
    type: "DEPENDS_ON",
    coupling: 0.20,
    kontrakt: "Använder databasdrivrutin utan verifierad körd komponentversion (Okänd)"
  });

  // 9. Informationsobjekt (Zon 3 - S/L/Ä kvalificering förberedd)
  const informationNodes: Array<{
    id: string;
    name: string;
    domain: string;
    appMaster: string;
    readers: string[];
    gdpr: boolean;
    art9: boolean;
    sec: SecurityClassification;
    k: ConfidentialityLevel;
    r: IntegrityLevel;
    t: AvailabilityLevel;
    comp: string;
  }> = [
    { id: "info-0", name: "Customer Profiles", domain: "Kund & Digitala Kanaler", appMaster: "app-0", readers: ["app-1", "app-2"], gdpr: true, art9: false, sec: "Confidential", k: "K3", r: "R3", t: "T3", comp: "comp-0" },
    { id: "info-1", name: "Transaction Vault", domain: "Betalning & Fakturering", appMaster: "app-4", readers: ["app-2", "app-3"], gdpr: true, art9: true, sec: "Restricted", k: "K4", r: "R4", t: "T4", comp: "comp-3" },
    { id: "info-2", name: "Invoice & Billing Ledger", domain: "Koncernekonomi & Reskontra", appMaster: "app-3", readers: ["app-2"], gdpr: true, art9: false, sec: "Confidential", k: "K3", r: "R3", t: "T2", comp: "comp-0" },
    { id: "info-3", name: "Identity & Access Audits", domain: "Säkerhet & Identitet", appMaster: "app-6", readers: ["app-0"], gdpr: true, art9: false, sec: "Internal", k: "K2", r: "R4", t: "T3", comp: "comp-1" }
  ];
  informationNodes.forEach(info => {
    seedNodes.push({
      id: info.id,
      type: "Information",
      name: info.name,
      description: `Auktoritär informationsmängd för ${info.name.toLowerCase()} (System of Record: ${info.appMaster}).`,
      domain: info.domain,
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
      auditLoggingRequired: true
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
  seedNodes.push({
    id: "info-seed-4",
    type: "Information",
    name: "Kundsamtycken & Preferenser",
    description: "Underliggande informationsmängd under Customer Profiles där känslighetsflaggor delvis är ej bedömda (null).",
    parentInformationId: "info-0",
    domain: "Kund & Digitala Kanaler",
    gdpr: true,
    article9Sensitive: null,
    nis2Scope: null,
    hasFreeTextFields: null,
    auditLoggingRequired: null,
    security: "Confidential",
    confidentiality: "K3",
    dataOwnerPersonId: "person-2",
    sourceOfTruth: "APM",
    evidenceLevel: "Declared",
    confidence: 85
  });
  seedEdges.push(
    { id: "edge-info-seed-4-child-info-0", sourceId: "info-seed-4", targetId: "info-0", type: "CHILD_OF" },
    { id: "edge-app-0-reads-info-seed-4", sourceId: "app-0", targetId: "info-seed-4", type: "READS", reads: true }
  );

  // 10. Personer / Styrroller (Zon 1)
  const people = [
    { id: "person-0", name: "Alex Exempel", role: "Chief Information Security Officer (CISO)", email: "alex.ciso@example.org", team: "team-5", gh: "alex-ciso-example" },
    { id: "person-1", name: "Kim Exempel", role: "Lead Enterprise Architect", email: "kim.architect@example.org", team: "team-0", gh: "kim-ea-example" },
    { id: "person-2", name: "Robin Exempel", role: "Informationsägare Kund & Finans", email: "robin.data@example.org", team: "team-0", gh: "robin-data-example" },
    { id: "person-3", name: "Sam Exempel", role: "Domänägare Betalning & Ekonomi", email: "sam.domain@example.org", team: "team-1", gh: "sam-po-example" }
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

  // 11. Integrationsnoder (Zon 2 - tekniska flöden inkl. viaComponents & extern myndighetskoppling; säkerhetsklassning härleds via TRANSPORTS -> Information)
  const integrationNodes: Array<{
    id: string;
    name: string;
    pattern: string;
    protocol: string;
    app: string;
    target: string;
    tempo: number;
    team: string;
    k: number;
    info: string;
    via: string[];
    impl: string;
  }> = [
    { id: "integ-0", name: "Payment Gateway REST API Flow", pattern: "Sync_REST_API", protocol: "HTTPS/JSON", app: "app-2", target: "app-0", tempo: 3, team: "team-1", k: 0.35, info: "info-1", via: [], impl: "BackendService" },
    { id: "integ-1", name: "Billing Events Kafka Stream", pattern: "Async_EventStream", protocol: "Kafka/Avro", app: "app-4", target: "app-2", tempo: 24, team: "team-1", k: 0.20, info: "info-1", via: ["comp-1"], impl: "EventConsumer" },
    { id: "integ-2", name: "Skatteverket Momsdeklaration Export", pattern: "Batch_SFTP", protocol: "SFTP/XML", app: "app-3", target: "vendor-4", tempo: 12, team: "team-3", k: 0.30, info: "info-2", via: ["comp-1"], impl: "ScheduledJob" }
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

  // 12. Direkta applikationskopplingar med skjuvning (Shearing Seams)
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

  // 13. Processer / Konceptuella värdeflöden (Zon 1 - explicit icke-BPMN, v4)
  const processes: Array<{
    id: string;
    name: string;
    code: string;
    category: ProcessCategory;
    dom: string;
    ownerPerson: string;
    caps: string[];
    infos: string[];
    techs: string[];
  }> = [
    {
      id: "proc-seed-0",
      name: "Order-to-Cash & Fakturering",
      code: "PROC-SEED-01",
      category: "Core",
      dom: "dom-1",
      ownerPerson: "person-3",
      caps: ["cap-11", "cap-12", "cap-21"],
      infos: ["info-1", "info-2"],
      techs: ["app-2", "app-3", "app-4", "srv-1"]
    },
    {
      id: "proc-seed-1",
      name: "Kundonboarding & Kontoregistrering",
      code: "PROC-SEED-02",
      category: "Core",
      dom: "dom-0",
      ownerPerson: "person-1",
      caps: ["cap-0", "cap-10", "cap-20"],
      infos: ["info-0", "info-3"],
      techs: ["app-0", "app-1", "app-6"]
    },
    {
      id: "proc-seed-2",
      name: "Arkitekturstyrning & Dispensuppföljning",
      code: "PROC-SEED-03",
      category: "Management",
      dom: "dom-4",
      ownerPerson: "person-0",
      caps: ["cap-4", "cap-13"],
      infos: ["info-3"],
      techs: ["app-6"]
    }
  ];
  processes.forEach(proc => {
    seedNodes.push({
      id: proc.id,
      type: "Process",
      name: proc.name,
      description: `Konceptuellt värdeflöde (${proc.category}, ${proc.code}) som knyter samman förmågor, information och stödjande system utan BPMN-komplexitet.`,
      code: proc.code,
      processCategory: proc.category,
      domainId: proc.dom,
      ownerPersonId: proc.ownerPerson,
      sourceOfTruth: "APM",
      evidenceLevel: "Declared",
      confidence: 90
    });
    seedEdges.push({ id: `edge-${proc.id}-dom`, sourceId: proc.id, targetId: proc.dom, type: "BELONGS_TO_DOMAIN" });
    proc.caps.forEach(capId => {
      seedEdges.push({ id: `edge-${proc.id}-cap-${capId}`, sourceId: proc.id, targetId: capId, type: "SUPPORTS_CAPABILITY" });
    });
    proc.infos.forEach(infoId => {
      seedEdges.push({ id: `edge-${proc.id}-info-${infoId}`, sourceId: proc.id, targetId: infoId, type: "USES_INFORMATION" });
    });
    proc.techs.forEach(techId => {
      seedEdges.push({ id: `edge-${proc.id}-tech-${techId}`, sourceId: proc.id, targetId: techId, type: "SUPPORTED_BY_TECH" });
    });
  });

  // 14. Avvikelser / Tidsbegränsade arkitektur- & säkerhetsdispenser (Zon 3, v4)
  const dispensations: Array<{
    id: string;
    name: string;
    code: string;
    domain: ExceptionDomain;
    severity: CriticalityLevel;
    status: ExceptionStatus;
    expiresAt: string;
    ownerTeam: string;
    approvedBy: string;
    decisionId?: string;
    plan: string;
    affectedIds: string[];
  }> = [
    {
      id: "avv-seed-0",
      name: "Tillfällig dispens från händelsestyrt glidlager (Mainframe Billing)",
      code: "AVV-SEED-01",
      domain: "Architecture",
      severity: "High",
      status: "AcceptedRisk",
      expiresAt: "2027-06-30",
      ownerTeam: "team-3",
      approvedBy: "person-1",
      decisionId: "dec-1",
      plan: "Ersätts av CloudPay Target Ledger enligt scenario sc-1 innan Q3 2027.",
      affectedIds: ["app-3", "app-4"]
    },
    {
      id: "avv-seed-1",
      name: "Tidsbegränsad dispens från mTLS på intern logistik-routing",
      code: "AVV-SEED-02",
      domain: "Security",
      severity: "Critical",
      status: "Open",
      expiresAt: new Date(Date.now() + 21 * 86400 * 1000).toISOString().slice(0, 10),
      ownerTeam: "team-2",
      approvedBy: "person-0",
      plan: "Aktivera mutual TLS mellan Logistics API Router och Kafka Event Broker.",
      affectedIds: ["app-5"]
    }
  ];
  dispensations.forEach(avv => {
    seedNodes.push({
      id: avv.id,
      type: "Avvikelse",
      name: avv.name,
      description: `Tidsbegränsad ${avv.domain === "Security" ? "säkerhetsdispens" : "arkitekturdispens"} (${avv.code}).`,
      code: avv.code,
      exceptionDomain: avv.domain,
      severity: avv.severity,
      status: avv.status,
      expiresAt: avv.expiresAt,
      ownerTeamId: avv.ownerTeam,
      approvedByPersonId: avv.approvedBy,
      ...(avv.decisionId ? { decisionId: avv.decisionId } : {}),
      remediationPlan: avv.plan,
      affectedObjectIds: avv.affectedIds,
      sourceOfTruth: "APM",
      evidenceLevel: "Declared",
      confidence: 95
    });
    seedEdges.push({ id: `edge-${avv.id}-team`, sourceId: avv.id, targetId: avv.ownerTeam, type: "OWNED_BY" });
    avv.affectedIds.forEach(tgtId => {
      seedEdges.push({ id: `edge-${avv.id}-applies-${tgtId}`, sourceId: avv.id, targetId: tgtId, type: "APPLIES_TO" });
    });
  });

  return { nodes: seedNodes, edges: seedEdges };
}
