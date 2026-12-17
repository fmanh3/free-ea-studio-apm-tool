export type DeliveryForm = "SaaS" | "Egen drift" | "On-prem";

export interface LibraryRequirement {
  id: string;
  area: string;
  title: string;
  requirementText: string;
  mustOrShould: "Skall" | "Bör";
  deliveryForms?: DeliveryForm[]; // Kanoniskt engelskt fältnamn (#135)
  equivalents?: string[];         // Kanoniskt engelskt fältnamn (#135)
  leveransformer: DeliveryForm[]; // Bakåtkompatibelt alias
  motsvarigheter: string[];       // Bakåtkompatibelt alias
  aiScreenable: boolean;
  verificationEvidence: string;
  aiPromptHint: string;
  disqualifyingIfMissing: boolean;
}

export interface RequirementLibraryVersion {
  versionNumber: number;
  versionLabel: string;
  publishedAt: string;
  publishedBy: string;
  immutable: true;
  changeSummary: string;
  requirements: LibraryRequirement[];
}

export interface CustomRequirementRecord {
  id: string; // EGEN-001, EGEN-002...
  initiativeId?: string;
  area: string;
  title: string;
  requirementText: string;
  mustOrShould: "Skall" | "Bör";
  deliveryForms?: DeliveryForm[];
  leveransformer: DeliveryForm[];
  createdBy: string;
  createdAt: string;
}

const V1_REQUIREMENTS: LibraryRequirement[] = [
  {
    id: "SEC-001",
    area: "Informationssäkerhet",
    title: "Oberoende säkerhetsrevision (SaaS)",
    requirementText: "Leverantören skall uppvisa giltigt ISO/IEC 27001-certifikat eller SOC 2 Type II-rapport inte äldre än 12 månader.",
    mustOrShould: "Skall",
    leveransformer: ["SaaS"],
    motsvarigheter: ["SEC-001-DRIFT"],
    aiScreenable: true,
    verificationEvidence: "ISO 27001-certifikat eller SOC 2 Type II-rapport",
    aiPromptHint: "Kontrollera certifikatets giltighetstid och scope mot driftsmiljön.",
    disqualifyingIfMissing: true
  },
  {
    id: "SEC-001-DRIFT",
    area: "Informationssäkerhet",
    title: "Härdad plattformsbaslinje & CIS-benchmark (Egen drift / On-prem)",
    requirementText: "Lösningen skall stödja automatiserad härdning enligt CIS Benchmark samt skannas mot CVE-databas i CI/CD före driftsättning.",
    mustOrShould: "Skall",
    leveransformer: ["Egen drift", "On-prem"],
    motsvarigheter: ["SEC-001"],
    aiScreenable: true,
    verificationEvidence: "Container/OS CIS-rapport & SBOM CycloneDX",
    aiPromptHint: "Verifiera stöd för rootless container och SBOM-leverans.",
    disqualifyingIfMissing: true
  },
  {
    id: "IAM-001",
    area: "Identitet & Åtkomst",
    title: "Federerad inloggning & livscykelstyrning (OIDC / SCIM)",
    requirementText: "Lösningen skall stödja enkel inloggning via OpenID Connect / SAML 2.0 samt automatisk användarprovisionering via SCIM 2.0 mot Entra ID.",
    mustOrShould: "Skall",
    leveransformer: ["SaaS", "Egen drift", "On-prem"],
    motsvarigheter: [],
    aiScreenable: true,
    verificationEvidence: "Teknisk IAM/SCIM-dokumentation",
    aiPromptHint: "Kontrollera om SCIM kräver dyrare Enterprise-tilläggslicens.",
    disqualifyingIfMissing: true
  },
  {
    id: "GDPR-001",
    area: "Dataskydd & GDPR",
    title: "EU/EES-datalagring & automatiserad gallring",
    requirementText: "Personuppgifter skall lagras och bearbetas inom EU/EES och lösningen skall stödja regelstyrd, verifierbar gallring per informationsslag.",
    mustOrShould: "Skall",
    leveransformer: ["SaaS", "Egen drift"],
    motsvarigheter: [],
    aiScreenable: true,
    verificationEvidence: "PUB-avtalsbilaga, underbiträdeslista & gallringsspecifikation",
    aiPromptHint: "Granska även support- och telemetriåtkomst från tredje land.",
    disqualifyingIfMissing: true
  }
];

const V2_REQUIREMENTS: LibraryRequirement[] = [
  ...V1_REQUIREMENTS,
  {
    id: "INT-001",
    area: "Integration & Kontrakt",
    title: "Maskinläsbara API- & händelsekontrakt (Glidlager)",
    requirementText: "Alla externa gränssnitt skall exponeras med versionerade kontrakt (OpenAPI 3.1, Protobuf eller AsyncAPI) och garantera minst 12 månaders bakåtkompatibilitet.",
    mustOrShould: "Skall",
    leveransformer: ["SaaS", "Egen drift", "On-prem"],
    motsvarigheter: [],
    aiScreenable: true,
    verificationEvidence: "Publicerad OpenAPI/AsyncAPI-specifikation",
    aiPromptHint: "Säkerställ att rate limits och webhook/event-stöd ingår utan transaktionsstraff.",
    disqualifyingIfMissing: false
  },
  {
    id: "NIS2-001",
    area: "Drift & Resiliens",
    title: "Incidentrapportering inom 24h & revisionsspår (NIS2)",
    requirementText: "För samhällsviktiga flöden skall säkerhetsincidenter rapporteras inom 24 timmar och oföränderliga revisionsloggar skall kunna strömmas till SIEM.",
    mustOrShould: "Skall",
    leveransformer: ["SaaS", "Egen drift", "On-prem"],
    motsvarigheter: [],
    aiScreenable: true,
    verificationEvidence: "SLA/Säkerhetsbilaga & SIEM-exportdokumentation",
    aiPromptHint: "Verifiera loggexport i OCSF/CEF/JSON utan extra licenslåsning.",
    disqualifyingIfMissing: true
  }
];

const DEFAULT_LIBRARY_VERSIONS: RequirementLibraryVersion[] = [
  {
    versionNumber: 1,
    versionLabel: "v1.0 (2025 Baslinje)",
    publishedAt: "2025-10-15T09:00:00.000Z",
    publishedBy: "Säkerhets- & Arkitekturrådet",
    immutable: true,
    changeSummary: "Initial företagsgemensam kravkatalog (Säkerhet, IAM, GDPR).",
    requirements: V1_REQUIREMENTS
  },
  {
    versionNumber: 2,
    versionLabel: "v2.0 (2026 NIS2 & Glidlager)",
    publishedAt: "2026-02-10T10:30:00.000Z",
    publishedBy: "Alex Exempel & Kim Exempel",
    immutable: true,
    changeSummary: "Tillagt INT-001 (versionerade API-kontrakt) och NIS2-001 (24h incidentrapportering & SIEM).",
    requirements: V2_REQUIREMENTS
  }
];

const DEFAULT_CUSTOM_REQUIREMENTS: CustomRequirementRecord[] = [
  {
    id: "EGEN-001",
    initiativeId: "init-slag-1",
    area: "Finansiell Redovisning",
    title: "Revisionsspår per bokföringsorder under parallellkörning",
    requirementText: "Under övergångsfasen mellan Mainframe Billing Engine och CloudPay Target Ledger skall varje clearingpost bära deterministiskt korrelations-ID.",
    mustOrShould: "Skall",
    leveransformer: ["SaaS", "Egen drift"],
    createdBy: "Sam Exempel",
    createdAt: "2026-03-05T14:00:00.000Z"
  }
];

export function createDefaultRequirementLibraryVersions(): RequirementLibraryVersion[] {
  return JSON.parse(JSON.stringify(DEFAULT_LIBRARY_VERSIONS)) as RequirementLibraryVersion[];
}

export function createDefaultCustomRequirements(): CustomRequirementRecord[] {
  return JSON.parse(JSON.stringify(DEFAULT_CUSTOM_REQUIREMENTS)) as CustomRequirementRecord[];
}

function tokenizeForSimilarity(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-zåäö0-9\s]/gi, " ")
      .split(/\s+/)
      .filter(w => w.length >= 3)
  );
}

export function calculateRequirementSimilarity(a: string, b: string): number {
  const setA = tokenizeForSimilarity(a);
  const setB = tokenizeForSimilarity(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? Number((intersection / union).toFixed(2)) : 0;
}

function enforceBidirectionalCounterparts(reqs: LibraryRequirement[]): LibraryRequirement[] {
  const byId = new Map(reqs.map(r => [r.id, { ...r, motsvarigheter: [...(r.motsvarigheter || [])] }]));
  for (const r of byId.values()) {
    for (const targetId of r.motsvarigheter) {
      const target = byId.get(targetId);
      if (target && !target.motsvarigheter.includes(r.id)) {
        target.motsvarigheter.push(r.id);
      }
    }
  }
  return Array.from(byId.values());
}

export function listRequirementLibraryVersions(
  versions: readonly RequirementLibraryVersion[] = DEFAULT_LIBRARY_VERSIONS,
  customReqs: readonly CustomRequirementRecord[] = DEFAULT_CUSTOM_REQUIREMENTS
) {
  return {
    latestVersionNumber: versions[versions.length - 1]?.versionNumber || 1,
    versions: versions.map(v => ({
      versionNumber: v.versionNumber,
      versionLabel: v.versionLabel,
      publishedAt: v.publishedAt,
      publishedBy: v.publishedBy,
      changeSummary: v.changeSummary,
      requirementsCount: v.requirements.length
    })),
    customRequirementsCount: customReqs.length
  };
}

export function getRequirementsForVersion(
  options: {
    versionNumber?: number;
    area?: string;
    deliveryForm?: DeliveryForm;
    leveransform?: DeliveryForm;
    includeCustom?: boolean;
    initiativeId?: string;
  } = {},
  versions: readonly RequirementLibraryVersion[] = DEFAULT_LIBRARY_VERSIONS,
  customReqs: readonly CustomRequirementRecord[] = DEFAULT_CUSTOM_REQUIREMENTS
) {
  const ver = options.versionNumber
    ? versions.find(v => v.versionNumber === options.versionNumber)
    : versions[versions.length - 1];

  if (!ver) throw new Error(`Kravbiblioteksversion '${options.versionNumber}' hittades inte.`);

  const effectiveForm = options.deliveryForm ?? options.leveransform;
  let reqs = ver.requirements.map(r => ({
    ...r,
    deliveryForms: r.deliveryForms ?? r.leveransformer,
    equivalents: r.equivalents ?? r.motsvarigheter
  }));
  if (options.area && options.area !== "ALL") {
    reqs = reqs.filter(r => r.area === options.area);
  }
  if (effectiveForm) {
    reqs = reqs.filter(r => (r.deliveryForms ?? r.leveransformer).includes(effectiveForm));
  }

  const custom = options.includeCustom !== false
    ? customReqs
        .filter(c => !options.initiativeId || !c.initiativeId || c.initiativeId === options.initiativeId)
        .map(c => ({ ...c, deliveryForms: c.deliveryForms ?? c.leveransformer }))
    : [];

  return {
    versionNumber: ver.versionNumber,
    versionLabel: ver.versionLabel,
    publishedAt: ver.publishedAt,
    requirements: reqs,
    customRequirements: custom
  };
}

export function compareRequirementVersions(
  vFrom: number,
  vTo: number,
  versions: readonly RequirementLibraryVersion[] = DEFAULT_LIBRARY_VERSIONS
) {
  const fromVer = versions.find(v => v.versionNumber === vFrom);
  const toVer = versions.find(v => v.versionNumber === vTo);
  if (!fromVer || !toVer) throw new Error("En eller båda kravversionerna hittades inte.");

  const fromMap = new Map(fromVer.requirements.map(r => [r.id, r]));
  const toMap = new Map(toVer.requirements.map(r => [r.id, r]));

  const added: LibraryRequirement[] = [];
  const modified: Array<{ id: string; before: LibraryRequirement; after: LibraryRequirement }> = [];
  const removed: LibraryRequirement[] = [];

  for (const r of toVer.requirements) {
    const prev = fromMap.get(r.id);
    if (!prev) added.push(r);
    else if (prev.requirementText !== r.requirementText || prev.title !== r.title || prev.mustOrShould !== r.mustOrShould) {
      modified.push({ id: r.id, before: prev, after: r });
    }
  }
  for (const r of fromVer.requirements) {
    if (!toMap.has(r.id)) removed.push(r);
  }

  return {
    fromVersion: fromVer.versionLabel,
    toVersion: toVer.versionLabel,
    added,
    modified,
    removed
  };
}

export function prepareImportedRequirementLibraryVersion(
  input: {
    versionLabel?: string;
    publishedBy?: string;
    changeSummary?: string;
    dryRun?: boolean;
    idRemap?: Record<string, string>;
    requirements: LibraryRequirement[];
  },
  existingVersions: readonly RequirementLibraryVersion[] = DEFAULT_LIBRARY_VERSIONS
) {
  const latest = existingVersions[existingVersions.length - 1] ?? DEFAULT_LIBRARY_VERSIONS[DEFAULT_LIBRARY_VERSIONS.length - 1];
  const remap = input.idRemap || {};

  const normalizedIncoming = enforceBidirectionalCounterparts(
    input.requirements.map(r => ({
      ...r,
      id: remap[r.id] || r.id
    }))
  );

  const nearDuplicates: Array<{ incomingId: string; existingId: string; similarity: number; incomingTitle: string; existingTitle: string }> = [];
  const latestById = new Map(latest.requirements.map(r => [r.id, r]));

  for (const inc of normalizedIncoming) {
    if (latestById.has(inc.id)) continue;
    for (const ex of latest.requirements) {
      const sim = calculateRequirementSimilarity(`${inc.title} ${inc.requirementText}`, `${ex.title} ${ex.requirementText}`);
      if (sim >= 0.6) {
        nearDuplicates.push({
          incomingId: inc.id,
          existingId: ex.id,
          similarity: sim,
          incomingTitle: inc.title,
          existingTitle: ex.title
        });
      }
    }
  }

  const nextNum = latest.versionNumber + 1;
  const nextVer: RequirementLibraryVersion = {
    versionNumber: nextNum,
    versionLabel: input.versionLabel || `v${nextNum}.0`,
    publishedAt: new Date().toISOString(),
    publishedBy: input.publishedBy || "Arkitekt",
    immutable: true,
    changeSummary: input.changeSummary || `Importerad kravkatalog (${normalizedIncoming.length} krav)`,
    requirements: normalizedIncoming
  };

  return {
    dryRun: Boolean(input.dryRun),
    version: nextVer,
    versionNumber: nextNum,
    versionLabel: nextVer.versionLabel,
    requirementsCount: normalizedIncoming.length,
    nearDuplicates
  };
}

export function buildCustomRequirementRecord(
  input: Omit<CustomRequirementRecord, "id" | "createdAt">,
  existingCustom: readonly CustomRequirementRecord[] = DEFAULT_CUSTOM_REQUIREMENTS
): CustomRequirementRecord {
  const nextIdx = existingCustom.length + 1;
  const id = `EGEN-${String(nextIdx).padStart(3, "0")}`;
  const forms = input.deliveryForms ?? input.leveransformer;
  return {
    ...input,
    deliveryForms: forms,
    leveransformer: forms,
    id,
    createdAt: new Date().toISOString()
  };
}
