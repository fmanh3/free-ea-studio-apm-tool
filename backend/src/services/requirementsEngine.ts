import {
  CUSTOM_REQUIREMENT_STATUSES,
  REQUIREMENT_PLAN_DEPENDENCIES,
  REQUIREMENT_SHARPNESS_TYPES,
  type CustomRequirementRecord,
  type CustomRequirementStatus,
  type DeliveryForm,
  type LibraryRequirement,
  type RequirementLibraryVersion,
  type RequirementPlanDependency,
  type RequirementSharpness
} from "../../../shared";
import { HttpDomainError, bindTransactionAsDatabase, type SqlDatabase } from "../db/database";
import { createTransformationRepo } from "../db/repos/transformationRepo";

export type {
  CustomRequirementRecord,
  CustomRequirementStatus,
  DeliveryForm,
  LibraryRequirement,
  RequirementLibraryVersion,
  RequirementPlanDependency,
  RequirementSharpness
};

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
    weight: 5,
    planDependency: "AddOn",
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
    weight: 5,
    planDependency: "Included",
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
    weight: 4,
    planDependency: "Included",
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
    weight: 4,
    planDependency: "AddOn",
    leveransformer: ["SaaS", "Egen drift", "On-prem"],
    motsvarigheter: [],
    aiScreenable: true,
    verificationEvidence: "SLA/Säkerhetsbilaga & SIEM-exportdokumentation",
    aiPromptHint: "Verifiera loggexport i OCSF/CEF/JSON utan extra licenslåsning.",
    disqualifyingIfMissing: true
  },
  {
    id: "AI-001",
    area: "AI & Datatransparens",
    title: "Redogör för eventuella AI-funktioner och modellträning",
    requirementText: "Leverantören skall redogöra för om generativ AI eller maskininlärning används i tjänsten samt garantera att kunddata inte används för modellträning utan avtal.",
    mustOrShould: "Redogör",
    weight: 3,
    planDependency: "Unknown",
    leveransformer: ["SaaS", "Egen drift"],
    motsvarigheter: [],
    aiScreenable: true,
    verificationEvidence: "AI-policy & databehandlingsbeskrivning",
    aiPromptHint: "Granska opt-out/zero-data-retention mot eventuella underleverantörer.",
    disqualifyingIfMissing: false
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

function validateRequirementSharpnessAndWeights(input: {
  mustOrShould?: string;
  weight?: number;
  planDependency?: string;
}): {
  mustOrShould: RequirementSharpness;
  weight?: 1 | 2 | 3 | 4 | 5;
  planDependency?: RequirementPlanDependency;
} {
  const sharpness = (input.mustOrShould || "Skall") as RequirementSharpness;
  if (!(REQUIREMENT_SHARPNESS_TYPES as readonly string[]).includes(sharpness)) {
    throw new HttpDomainError(400, `Ogiltig kravskärpa '${sharpness}' (tillåtna: Skall, Bör, Redogör).`);
  }
  let weight: 1 | 2 | 3 | 4 | 5 | undefined;
  if (input.weight !== undefined && input.weight !== null) {
    const n = Number(input.weight);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new HttpDomainError(400, `Ogiltig kravvikt '${input.weight}': måste vara heltal 1–5.`);
    }
    weight = n as 1 | 2 | 3 | 4 | 5;
  }
  let planDependency: RequirementPlanDependency | undefined;
  if (input.planDependency !== undefined && input.planDependency !== null) {
    if (!(REQUIREMENT_PLAN_DEPENDENCIES as readonly string[]).includes(input.planDependency)) {
      throw new HttpDomainError(
        400,
        `Ogiltigt planDependency '${input.planDependency}' (tillåtna: Included, AddOn, Unknown).`
      );
    }
    planDependency = input.planDependency as RequirementPlanDependency;
  }
  return { mustOrShould: sharpness, weight, planDependency };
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
      immutable: true as const,
      changeSummary: v.changeSummary,
      requirementsCount: v.requirements.length,
      requirements: v.requirements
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
    includeRetired?: boolean;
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
        .filter(c => options.includeRetired || c.status !== "Retired")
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
  const renamed: Array<{
    previousReqId: string;
    id: string;
    title: string;
    before: LibraryRequirement;
    after: LibraryRequirement;
  }> = [];
  const removed: LibraryRequirement[] = [];
  const renamedFromIds = new Set<string>();

  for (const r of toVer.requirements) {
    const prev = fromMap.get(r.id);
    if (!prev && r.previousReqId && fromMap.has(r.previousReqId) && !toMap.has(r.previousReqId)) {
      const oldReq = fromMap.get(r.previousReqId)!;
      renamed.push({
        previousReqId: r.previousReqId,
        id: r.id,
        title: r.title,
        before: oldReq,
        after: r
      });
      renamedFromIds.add(r.previousReqId);
    } else if (!prev) {
      added.push(r);
    } else if (
      prev.requirementText !== r.requirementText ||
      prev.title !== r.title ||
      prev.mustOrShould !== r.mustOrShould ||
      prev.weight !== r.weight ||
      prev.planDependency !== r.planDependency
    ) {
      modified.push({ id: r.id, before: prev, after: r });
    }
  }
  for (const r of fromVer.requirements) {
    if (!toMap.has(r.id) && !renamedFromIds.has(r.id)) {
      removed.push(r);
    }
  }

  return {
    fromVersion: fromVer.versionLabel,
    toVersion: toVer.versionLabel,
    renamed,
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
    input.requirements.map(r => {
      const meta = validateRequirementSharpnessAndWeights(r);
      const forms = r.deliveryForms ?? r.leveransformer ?? ["SaaS", "Egen drift", "On-prem"];
      const equivs = r.equivalents ?? r.motsvarigheter ?? [];
      return {
        ...r,
        id: remap[r.id] || r.id,
        mustOrShould: meta.mustOrShould,
        ...(meta.weight !== undefined ? { weight: meta.weight } : {}),
        ...(meta.planDependency ? { planDependency: meta.planDependency } : {}),
        deliveryForms: forms,
        leveransformer: forms,
        equivalents: equivs,
        motsvarigheter: equivs,
        aiScreenable: Boolean(r.aiScreenable ?? true),
        verificationEvidence: r.verificationEvidence || "Dokumentation & granskning",
        aiPromptHint: r.aiPromptHint || "",
        disqualifyingIfMissing: Boolean(r.disqualifyingIfMissing)
      };
    })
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
  input: Omit<CustomRequirementRecord, "id" | "createdAt"> & { id?: string },
  existingCustom: readonly CustomRequirementRecord[] = DEFAULT_CUSTOM_REQUIREMENTS
): CustomRequirementRecord {
  const nextIdx = existingCustom.length + 1;
  const id = input.id?.trim() || `EGEN-${String(nextIdx).padStart(3, "0")}`;
  const forms = input.deliveryForms ?? input.leveransformer;
  const meta = validateRequirementSharpnessAndWeights(input);
  return {
    ...input,
    mustOrShould: meta.mustOrShould,
    status: input.status ?? "Local",
    ...(meta.weight !== undefined ? { weight: meta.weight } : {}),
    ...(meta.planDependency ? { planDependency: meta.planDependency } : {}),
    deliveryForms: forms,
    leveransformer: forms,
    id,
    createdAt: new Date().toISOString()
  };
}

export async function transitionCustomRequirementLifecycleInDb(
  sqlDb: SqlDatabase,
  customReqId: string,
  input: {
    targetStatus: CustomRequirementStatus;
    actor?: string;
    catalogReqId?: string;
    publishToLibrary?: boolean;
    versionLabel?: string;
  }
): Promise<{
  customRequirement: CustomRequirementRecord;
  publishedVersion?: RequirementLibraryVersion;
}> {
  if (!(CUSTOM_REQUIREMENT_STATUSES as readonly string[]).includes(input.targetStatus)) {
    throw new HttpDomainError(400, `Ogiltig livscykelstatus '${input.targetStatus}' för eget krav.`);
  }

  return sqlDb.withTransaction(async (tx) => {
    const repo = createTransformationRepo(bindTransactionAsDatabase(tx, sqlDb.dialect));
    const list = await repo.listCustomRequirements();
    const existing = list.find((c) => c.id === customReqId);
    if (!existing) {
      throw new HttpDomainError(404, `Eget krav '${customReqId}' hittades inte.`);
    }

    const currentStatus: CustomRequirementStatus = existing.status ?? "Local";
    const allowedTransitions: Record<CustomRequirementStatus, CustomRequirementStatus[]> = {
      Local: ["Local", "Proposed", "InCatalog", "Retired"],
      Proposed: ["Local", "Proposed", "InCatalog", "Retired"],
      InCatalog: ["InCatalog", "Retired"],
      Retired: ["Retired"]
    };
    if (!allowedTransitions[currentStatus].includes(input.targetStatus)) {
      throw new HttpDomainError(
        409,
        `Kan inte överföra eget krav '${customReqId}' från '${currentStatus}' till '${input.targetStatus}'.`
      );
    }

    let publishedVersion: RequirementLibraryVersion | undefined;
    let nextCatalogReqId = existing.catalogReqId;

    if (input.targetStatus === "InCatalog") {
      nextCatalogReqId =
        input.catalogReqId?.trim() ||
        existing.catalogReqId ||
        `CAT-${existing.id.replace(/[^a-z0-9-]/gi, "").toUpperCase()}`;

      const versions = await repo.listRequirementLibraryVersions();
      const activeVersions = versions.length > 0 ? versions : createDefaultRequirementLibraryVersions();
      const latest = activeVersions[activeVersions.length - 1];
      const alreadyInCatalog = latest.requirements.some((r) => r.id === nextCatalogReqId);

      if (input.publishToLibrary !== false || !alreadyInCatalog) {
        const forms = existing.deliveryForms ?? existing.leveransformer ?? ["SaaS", "Egen drift"];
        const promotedReq: LibraryRequirement = {
          id: nextCatalogReqId,
          area: existing.area,
          title: existing.title,
          requirementText: existing.requirementText,
          mustOrShould: existing.mustOrShould,
          ...(existing.weight !== undefined ? { weight: existing.weight } : {}),
          ...(existing.planDependency ? { planDependency: existing.planDependency } : {}),
          deliveryForms: forms,
          leveransformer: forms,
          equivalents: [],
          motsvarigheter: [],
          aiScreenable: true,
          verificationEvidence: "Dokumentation & granskning",
          aiPromptHint: "",
          disqualifyingIfMissing: existing.mustOrShould === "Skall"
        };
        const prepared = prepareImportedRequirementLibraryVersion(
          {
            versionLabel: input.versionLabel || `v${latest.versionNumber + 1}.0 (+${nextCatalogReqId})`,
            publishedBy: input.actor || existing.createdBy || "Arkitekt",
            changeSummary: `Befordrade eget krav '${existing.title}' (${existing.id}) till katalogkrav ${nextCatalogReqId}`,
            dryRun: false,
            requirements: [
              ...latest.requirements.filter((r) => r.id !== nextCatalogReqId),
              promotedReq
            ]
          },
          activeVersions
        );
        publishedVersion = await repo.upsertRequirementLibraryVersion(prepared.version);
      }
    }

    const updatedCustom = await repo.upsertCustomRequirement({
      ...existing,
      status: input.targetStatus,
      ...(nextCatalogReqId ? { catalogReqId: nextCatalogReqId } : {})
    });

    return {
      customRequirement: updatedCustom,
      ...(publishedVersion ? { publishedVersion } : {})
    };
  });
}
