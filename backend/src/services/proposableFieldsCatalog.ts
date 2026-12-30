import {
  APPLICATION_ROLES,
  APPLICATION_TYPES,
  ARCHITECTURE_STATES,
  AVAILABILITY_LEVELS,
  CAPABILITY_CATEGORIES,
  CAPABILITY_PERSPECTIVES,
  COMPONENT_TYPES,
  CONFIDENTIALITY_LEVELS,
  CRITICALITY_LEVELS,
  DELIVERY_MODELS,
  DEPLOY_MODELS,
  EA_OBJECT_TYPES,
  ENVIRONMENT_SCOPES,
  EVIDENCE_LEVELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  INTEGRITY_LEVELS,
  LIFECYCLE_STATES,
  METAMODEL_VERSION,
  OPERATIONAL_STATES,
  ORGANISATION_TYPES,
  PROCESS_CATEGORIES,
  SECURITY_CLASSIFICATIONS,
  SEMANTIC_CLASSIFICATION_STATUSES,
  SERVICE_KINDS,
  SERVICE_TIERS,
  SERVICE_TYPES,
  SLO_CLASSES,
  SOURCES_OF_TRUTH,
  TECHNICAL_CONTROLS,
  TECHNICAL_VISIBILITIES,
  TIME_ACTIONS,
  WORK_STATES,
  type EANode,
  type EANodeFieldName,
  type EAObjectType
} from "../types/coreTypes";
import { HttpDomainError } from "../db/database";
import { isSafeUpdatableNodeField } from "./securityEngine";

export type ProposableValueType = "string" | "number" | "boolean" | "enum" | "enum_array" | "string_array";

export interface ProposableFieldSpec {
  fieldName: EANodeFieldName;
  label: string;
  valueType: ProposableValueType;
  description: string;
  options?: readonly string[];
  requiresTechnicalControl?: boolean;
}

export const TECHNICAL_CONTROL_DEPENDENT_FIELDS = [
  "techDebt",
  "techDebtDescription",
  "developedByTeamId",
  "operatedByTeamId"
] as const;

export const RETIRED_OR_CMDB_FIELDS = [
  "state",
  "action",
  "operationalStatus",
  "primaryLanguage",
  "runtimeFramework",
  "runtimeEnvironment",
  "containerImage",
  "gitRepoUrl",
  "subpath",
  "defaultBranch",
  "ciPipelineUrl",
  "deploymentFrequency",
  "hostingLocation",
  "sbomArtifactUrl",
  "hostingEnvironment",
  "purl"
] as const;

export const DERIVED_SECURITY_FIELDS_ON_NON_INFO = [
  "security",
  "confidentiality",
  "integrity",
  "availability",
  "gdpr",
  "article9Sensitive"
] as const;

const SYSTEM_SEAL_FIELDS = new Set(["confirmedAt", "confirmedBy", "flaggedAt", "flaggedBy", "needsReview", "needsReviewReason"]);
const RETIRED_OR_CMDB_SET = new Set<string>(RETIRED_OR_CMDB_FIELDS);
const DERIVED_SECURITY_SET = new Set<string>(DERIVED_SECURITY_FIELDS_ON_NON_INFO);
const TECHNICAL_CONTROL_SET = new Set<string>(TECHNICAL_CONTROL_DEPENDENT_FIELDS);
const OBJECT_TYPE_SET = new Set<string>(EA_OBJECT_TYPES);

const COMMON_PROVENANCE_FIELDS: ProposableFieldSpec[] = [
  { fieldName: "name", label: "Namn", valueType: "string", description: "Kanoniskt visningsnamn för objektet." },
  { fieldName: "description", label: "Beskrivning", valueType: "string", description: "Kort funktionell beskrivning." },
  { fieldName: "externalKey", label: "Extern nyckel (CMDB/Källa)", valueType: "string", description: "Spårningsnyckel mot externt system eller kommande CMDB." },
  { fieldName: "sourceOfTruth", label: "Källsystem", valueType: "enum", options: SOURCES_OF_TRUTH, description: "Auktoritativ källa för objektets data." },
  { fieldName: "sourceRef", label: "Källreferens", valueType: "string", description: "URI, dokument eller pipeline-referens." },
  { fieldName: "lastVerifiedAt", label: "Senast verifierad", valueType: "string", description: "ISO-8601 datum/tidpunkt för senaste verifiering." },
  { fieldName: "evidenceLevel", label: "Evidensnivå", valueType: "enum", options: EVIDENCE_LEVELS, description: "Observed | Declared | Inferred." },
  { fieldName: "confidence", label: "Konfidens (0–100)", valueType: "number", description: "Tillitsgrad 0–100." }
];

const TREFOIL_SHARED_FIELDS: ProposableFieldSpec[] = [
  { fieldName: "ownerTeamId", label: "Förvaltande team", valueType: "string", description: "Organisatoriskt ansvarigt team." },
  { fieldName: "tempo", label: "Förändringstempo (τ mån)", valueType: "number", description: "Genomsnittlig förändringscykel i månader (styr skjuvning)." },
  { fieldName: "criticality", label: "Kritikalitet", valueType: "enum", options: CRITICALITY_LEVELS, description: "Verksamhetskritikalitet." },
  { fieldName: "techDebt", label: "Teknisk skuld", valueType: "enum", options: CRITICALITY_LEVELS, requiresTechnicalControl: true, description: "Bedömd teknisk skuld (kräver teknisk insyn/kontroll)." },
  { fieldName: "architectureState", label: "Arkitekturläge", valueType: "enum", options: ARCHITECTURE_STATES, description: "AsIs | Transition | Target." },
  { fieldName: "portfolioAction", label: "TIME-åtgärd", valueType: "enum", options: TIME_ACTIONS, description: "Tolerate | Invest | Migrate | Eliminate." },
  { fieldName: "operationalState", label: "Driftstatus", valueType: "enum", options: OPERATIONAL_STATES, description: "Active | Inactive | Closed." },
  { fieldName: "lifecycleState", label: "Livscykelfas", valueType: "enum", options: LIFECYCLE_STATES, description: "Planned | Live | Sunset | Retired." },
  { fieldName: "workState", label: "Förändringsstatus", valueType: "enum", options: WORK_STATES, description: "NoChange | Planned | InProgress | Blocked." },
  { fieldName: "decisionRef", label: "Beslutsreferens", valueType: "string", description: "Referens till arkitektur- eller portföljbeslut." },
  { fieldName: "environmentScope", label: "Miljöomfattning", valueType: "enum_array", options: ENVIRONMENT_SCOPES, description: "Vilka miljöer objektet förekommer i (dev, test, stage, prod)." },
  { fieldName: "commercialProductId", label: "Kommersiell produkt", valueType: "string", description: "Valfri 0..1-koppling till kommersiell Produkt (aldrig molnhosting)." },
  { fieldName: "domainId", label: "Produktområde", valueType: "string", description: "Tillhörande Produktområde." },
  { fieldName: "intentionallyCrossDomain", label: "Medvetet tvärdomän", valueType: "boolean", description: "Sant för delade plattformsobjekt utan ensam domän." }
];

const TYPE_SPECIFIC_FIELDS: Record<EAObjectType, ProposableFieldSpec[]> = {
  Applikation: [
    ...TREFOIL_SHARED_FIELDS,
    { fieldName: "applicationType", label: "Applikationstyp", valueType: "enum", options: APPLICATION_TYPES, description: "Logisk exekveringsform." },
    { fieldName: "applicationRole", label: "Applikationsroll", valueType: "enum", options: APPLICATION_ROLES, description: "Funktionell roll i portföljen." },
    { fieldName: "deliveryModel", label: "Leveransmodell", valueType: "enum", options: DELIVERY_MODELS, description: "SaaS | CustomBuilt | PurchasedOnPrem | PaaSBased." },
    { fieldName: "deployModel", label: "Driftsättningsmodell", valueType: "enum", options: DEPLOY_MODELS, description: "Molnneutral driftsättningsmodell (t.ex. VM för OpenStack, ContainerApp, SaaS)." },
    { fieldName: "technicalControl", label: "Teknisk kontroll", valueType: "enum", options: TECHNICAL_CONTROLS, description: "Grad av kod- och arkitekturkontroll." },
    { fieldName: "technicalVisibility", label: "Teknisk insyn", valueType: "enum", options: TECHNICAL_VISIBILITIES, description: "Full | Limited | DeclaredOnly." },
    { fieldName: "semanticClassificationStatus", label: "Klassningsstatus", valueType: "enum", options: SEMANTIC_CLASSIFICATION_STATUSES, description: "Classified | Derived | NeedsReview." },
    { fieldName: "classificationComment", label: "Klassningskommentar", valueType: "string", description: "Motivering till gränsdragning eller fynd." },
    { fieldName: "targetAvailabilitySlo", label: "SLO Målupptid", valueType: "string", description: "Målupptid (t.ex. 99.95%)." },
    { fieldName: "annualTcoSek", label: "Årlig TCO (SEK)", valueType: "number", description: "Årlig ägandekostnad i SEK." },
    { fieldName: "accessOwnerTeamId", label: "Åtkomstägare", valueType: "string", description: "Team som styr behörigheter och åtkomstpolicy." },
    { fieldName: "developedByTeamId", label: "Utvecklande team", valueType: "string", requiresTechnicalControl: true, description: "Team med utvecklingsansvar (ej aktuellt vid technicalControl='None')." },
    { fieldName: "operatedByTeamId", label: "Driftande team", valueType: "string", requiresTechnicalControl: true, description: "Team med driftansvar (ej aktuellt vid technicalControl='None')." },
    { fieldName: "entraAppIds", label: "Entra App ID:n", valueType: "string_array", description: "Lista av gemena Entra appId-GUID:er." },
    { fieldName: "ssoStatus", label: "SSO-status", valueType: "enum", options: ["VerifiedEntraSso", "RegisteredNoSso", "Unlinked"], description: "SSO-täckning." }
  ],
  Service: [
    ...TREFOIL_SHARED_FIELDS,
    { fieldName: "serviceType", label: "Kontraktstyp", valueType: "enum", options: SERVICE_TYPES, description: "Protokoll-/kontraktsform." },
    { fieldName: "serviceKind", label: "Tjänstetyp", valueType: "enum", options: SERVICE_KINDS, description: "BusinessService | ApplicationService | TechnicalService | SharedPlatformService." },
    { fieldName: "serviceTier", label: "Service Tier", valueType: "enum", options: SERVICE_TIERS, description: "Tier1..Tier4." },
    { fieldName: "sloClass", label: "SLO-klass", valueType: "enum", options: SLO_CLASSES, description: "Gold | Silver | Bronze | Undefined." },
    { fieldName: "owningApplicationId", label: "Ägande applikation", valueType: "string", description: "Applikationen som äger/exponerar tjänsten." },
    { fieldName: "exposedByAppId", label: "Exponerad av applikation", valueType: "string", description: "Kanonisk aliasreferens till exponerande Applikation." },
    { fieldName: "contractRef", label: "Kontraktsreferens", valueType: "string", description: "URI till OpenAPI/Protobuf/AsyncAPI." },
    { fieldName: "targetAvailabilitySlo", label: "SLO Målupptid", valueType: "string", description: "Kontrakterad tillgänglighet." }
  ],
  Komponent: [
    ...TREFOIL_SHARED_FIELDS,
    { fieldName: "componentType", label: "Komponenttyp", valueType: "enum", options: COMPONENT_TYPES, description: "Language | Runtime | FrameworkLibrary | Tool | PlatformService | ProductModule | Other." },
    { fieldName: "version", label: "Version", valueType: "string", description: "Versionssträng för livscykelspårning." },
    { fieldName: "eolProductSlug", label: "EOL-slug", valueType: "string", description: "Produktnyckel i endoflife.date." },
    { fieldName: "endOfLifeDate", label: "EOL-datum", valueType: "string", description: "Förväntat slutdatum för support (YYYY-MM-DD)." },
    { fieldName: "trackLifecycle", label: "Spåra EOL", valueType: "boolean", description: "Om komponenten ska bevakas mot EOL." },
    { fieldName: "techRadarStatus", label: "Teknikradar", valueType: "enum", options: ["Adopt", "Trial", "Assess", "Hold"], description: "Rekommendationsstatus." },
    { fieldName: "vendorOrSource", label: "Utgivare / Källa", valueType: "string", description: "Uppströms utgivare eller paketkälla." }
  ],
  Produktomrade: [
    { fieldName: "parentDomainId", label: "Överordnat produktområde", valueType: "string", description: "Valfritt moderområde." },
    { fieldName: "ownerTeamId", label: "Ägarteam", valueType: "string", description: "Primärt team i området." },
    { fieldName: "domainOwnerPersonId", label: "Domänägare / Arkitekt", valueType: "string", description: "Utpekad person ansvarig för området." },
    { fieldName: "cloudDomainTag", label: "Molntagg", valueType: "string", description: "Neutral tagg (t.ex. domain:payments-billing)." },
    { fieldName: "costCenter", label: "Kostnadsställe", valueType: "string", description: "Organisatoriskt kostnadsställe." }
  ],
  Formaga: [
    { fieldName: "code", label: "Domänkod", valueType: "string", description: "Stabil domänkod (t.ex. VF-1.2, ITP-04)." },
    { fieldName: "perspective", label: "Kartperspektiv", valueType: "enum", options: CAPABILITY_PERSPECTIVES, description: "Business (VF) eller Platform (ITP)." },
    { fieldName: "level", label: "Förmågenivå (1..N)", valueType: "number", description: "Hierarkinivå L1..LN." },
    { fieldName: "parentId", label: "Föräldraförmåga", valueType: "string", description: "Överordnad förmåga i hierarkin." },
    { fieldName: "capabilityCategory", label: "Verksamhetskategori", valueType: "enum", options: CAPABILITY_CATEGORIES, description: "Core | Supporting | Management." },
    { fieldName: "strategicType", label: "Strategisk typ", valueType: "enum", options: ["Differentiating", "Core_Operational", "Commodity"], description: "Strategisk betydelse." },
    { fieldName: "criticality", label: "Kritikalitet", valueType: "enum", options: CRITICALITY_LEVELS, description: "Verksamhetskritikalitet." },
    { fieldName: "maturityNow", label: "Mognad nu (1–5)", valueType: "number", description: "Bedömd nuvarande mognad." },
    { fieldName: "maturityTarget", label: "Målmognad (1–5)", valueType: "number", description: "Önskad målmognad." },
    { fieldName: "maturityNote", label: "Mognadsmotivering", valueType: "string", description: "Motivering bakom mognadsbedömning eller gap." },
    { fieldName: "isDraft", label: "Utkast", valueType: "boolean", description: "Markerar spekulativt workshoputkast." },
    { fieldName: "downtimeImpactPerHourSek", label: "Avbrottskonsekvens (SEK/h)", valueType: "number", description: "Kostnad per avbrottstimme." },
    { fieldName: "businessOwnerPersonId", label: "Förmågeägare", valueType: "string", description: "Ansvarig person i verksamheten." }
  ],
  Process: [
    { fieldName: "code", label: "Processkod", valueType: "string", description: "Kort spårningskod (t.ex. PROC-01)." },
    { fieldName: "processCategory", label: "Processkategori", valueType: "enum", options: PROCESS_CATEGORIES, description: "Core | Supporting | Management (ej BPMN)." },
    { fieldName: "parentProcessId", label: "Överordnad process", valueType: "string", description: "Valfri moderprocess." },
    { fieldName: "domainId", label: "Produktområde", valueType: "string", description: "Tillhörande Produktområde." },
    { fieldName: "ownerPersonId", label: "Processägare", valueType: "string", description: "Ansvarig person." }
  ],
  Avvikelse: [
    { fieldName: "code", label: "Dispens-ID", valueType: "string", description: "Spårbar referenskod (t.ex. AVV-2026-01)." },
    { fieldName: "exceptionDomain", label: "Avvikelsedomän", valueType: "enum", options: EXCEPTION_DOMAINS, description: "Architecture | Security." },
    { fieldName: "severity", label: "Allvarlighetsgrad", valueType: "enum", options: CRITICALITY_LEVELS, description: "Low | Medium | High | Critical." },
    { fieldName: "status", label: "Dispensstatus", valueType: "enum", options: EXCEPTION_STATUSES, description: "Open | InProgress | Resolved | AcceptedRisk." },
    { fieldName: "expiresAt", label: "Utgångsdatum", valueType: "string", description: "YYYY-MM-DD." },
    { fieldName: "ownerTeamId", label: "Ansvarigt team", valueType: "string", description: "Team ansvarigt för åtgärd." },
    { fieldName: "approvedByPersonId", label: "Godkänd av", valueType: "string", description: "Person som godkänt dispensen." },
    { fieldName: "remediationPlan", label: "Åtgärdsplan", valueType: "string", description: "Plan för att avveckla dispensen." }
  ],
  Information: [
    { fieldName: "domain", label: "Informationsdomän", valueType: "string", description: "Sakområdesdomän för informationen." },
    { fieldName: "security", label: "Säkerhetsklassning", valueType: "enum", options: SECURITY_CLASSIFICATIONS, description: "Endast Information äger direkt säkerhetsklassning." },
    { fieldName: "confidentiality", label: "Konfidentialitet (K1–K4)", valueType: "enum", options: CONFIDENTIALITY_LEVELS, description: "K1..K4." },
    { fieldName: "integrity", label: "Riktighet (R1–R4)", valueType: "enum", options: INTEGRITY_LEVELS, description: "R1..R4." },
    { fieldName: "availability", label: "Tillgänglighet (T1–T4)", valueType: "enum", options: AVAILABILITY_LEVELS, description: "T1..T4." },
    { fieldName: "gdpr", label: "Personuppgifter (GDPR)", valueType: "boolean", description: "Om objektet omfattar personuppgifter." },
    { fieldName: "article9Sensitive", label: "Känsliga personuppgifter (Art. 9)", valueType: "boolean", description: "Kräver Restricted / K4-golv." },
    { fieldName: "nis2Scope", label: "NIS2-omfattning", valueType: "boolean", description: "Samhällsviktig informationsmängd." },
    { fieldName: "retentionRequirement", label: "Gallringskrav", valueType: "string", description: "Lagringstid och gallringsregel." },
    { fieldName: "dataResidency", label: "Datalokalisering", valueType: "enum", options: ["EU_EEA", "ThirdCountry"], description: "Var data får lagras." },
    { fieldName: "dataOwnerPersonId", label: "Informationsägare", valueType: "string", description: "Ansvarig person." }
  ],
  Integration: [
    { fieldName: "ownerTeamId", label: "Ansvarigt team", valueType: "string", description: "Team som förvaltar integrationsflödet." },
    { fieldName: "protocol", label: "Protokoll", valueType: "string", description: "HTTPS, gRPC, Kafka, SFTP m.fl." },
    { fieldName: "integrationType", label: "Integrationstyp", valueType: "string", description: "Synkron eller asynkron typ." },
    { fieldName: "integrationPattern", label: "Integrationsmönster", valueType: "string", description: "Sync_REST_API | Event_Driven | Batch_File." },
    { fieldName: "tempo", label: "Tempo (τ mån)", valueType: "number", description: "Förändringstakt i månader." }
  ],
  Produkt: [
    { fieldName: "ownerTeamId", label: "Förvaltande team", valueType: "string", description: "Internt avtals- eller produktteam." },
    { fieldName: "vendorId", label: "Leverantör", valueType: "string", description: "Utgivande Leverantor." },
    { fieldName: "productCategory", label: "Produktkategori", valueType: "string", description: "Kommersiell produktkategori." },
    { fieldName: "licenseModel", label: "Licensmodell", valueType: "string", description: "Licensieringsupplägg." },
    { fieldName: "slaAvailability", label: "Avtalad SLA", valueType: "string", description: "Avtalad tillgänglighet (t.ex. 99.9%)." },
    { fieldName: "contractUrl", label: "Avtals-URL", valueType: "string", description: "Referens till avtal." },
    { fieldName: "isCandidate", label: "Utredningskandidat", valueType: "boolean", description: "Markerar ej beslutad kandidat." }
  ],
  Leverantor: [
    { fieldName: "vendorDomain", label: "Webbdomän (vendorDomain)", valueType: "string", description: "Normaliserad domän, t.ex. vendor.example.org." },
    { fieldName: "legalName", label: "Juridiskt namn", valueType: "string", description: "Officiellt bolagsnamn." },
    { fieldName: "organisationType", label: "Organisationstyp", valueType: "enum", options: ORGANISATION_TYPES, description: "Juridisk aktörstyp." },
    { fieldName: "countryOfOrigin", label: "Hemvistland", valueType: "string", description: "ISO-landskod eller land." },
    { fieldName: "parentVendorId", label: "Moderbolag / Koncern", valueType: "string", description: "Överordnad Leverantor." },
    { fieldName: "infraOwnerId", label: "Infrastrukturägare", valueType: "string", description: "Underliggande moln-/plattformsleverantör." },
    { fieldName: "dpaSigned", label: "PUB-avtal tecknat", valueType: "boolean", description: "Personuppgiftsbiträdesavtal på plats." },
    { fieldName: "nis2Audited", label: "NIS2-granskad", valueType: "boolean", description: "Säkerhetsgranskad mot NIS2." },
    { fieldName: "isCandidate", label: "Utredningskandidat", valueType: "boolean", description: "Markerar utredningskandidat." }
  ],
  Team: [
    { fieldName: "teamType", label: "Teamtyp", valueType: "enum", options: ["Stream-aligned", "Platform", "Enabling", "Complicated-subsystem"], description: "Team Topologies-klassning." },
    { fieldName: "department", label: "Avdelning", valueType: "string", description: "Organisatorisk enhet." },
    { fieldName: "costCenter", label: "Kostnadsställe", valueType: "string", description: "Ekonomisk enhet." },
    { fieldName: "leadPersonId", label: "Team Lead", valueType: "string", description: "Ansvarig ledare." },
    { fieldName: "productOwnerId", label: "Produktägare", valueType: "string", description: "Produktansvarig person." }
  ],
  Person: [
    { fieldName: "roleTitle", label: "Roll / Titel", valueType: "string", description: "Formell styrningsroll." },
    { fieldName: "email", label: "E-post", valueType: "string", description: "Kontaktadress (example.org i exempel)." },
    { fieldName: "employmentType", label: "Anställningsform", valueType: "enum", options: ["Anställd", "Konsult", "Partner"], description: "Anknytning." }
  ]
};

export function getProposableFieldsForType(objectType: EAObjectType): ProposableFieldSpec[] {
  const merged = new Map<string, ProposableFieldSpec>();
  for (const spec of [...COMMON_PROVENANCE_FIELDS, ...TYPE_SPECIFIC_FIELDS[objectType]]) {
    merged.set(spec.fieldName, spec);
  }
  return Array.from(merged.values());
}

export function getProposableFieldsCatalog(options?: {
  objectType?: string;
  targetNode?: EANode;
}) {
  const rawType = options?.targetNode?.type ?? options?.objectType;
  if (rawType !== undefined && !OBJECT_TYPE_SET.has(rawType)) {
    throw new HttpDomainError(
      400,
      `Ogiltig objekttyp '${rawType}'. Tillåtna typer: ${EA_OBJECT_TYPES.join(", ")}.`
    );
  }

  const resolvedType = rawType as EAObjectType | undefined;
  const technicalControl = options?.targetNode?.type === "Applikation" ? options.targetNode.technicalControl : undefined;
  const blockedByTechnicalControl =
    technicalControl === "None" ? [...TECHNICAL_CONTROL_DEPENDENT_FIELDS] : [];

  if (!resolvedType) {
    return {
      metamodelVersion: METAMODEL_VERSION,
      objectTypes: EA_OBJECT_TYPES,
      derivedReadOnlyFields: [...DERIVED_SECURITY_FIELDS_ON_NON_INFO],
      retiredCmdbFields: [...RETIRED_OR_CMDB_FIELDS],
      catalogByType: Object.fromEntries(
        EA_OBJECT_TYPES.map(t => [t, getProposableFieldsForType(t)])
      )
    };
  }

  const allFields = getProposableFieldsForType(resolvedType);
  const blockedSet = new Set<string>(blockedByTechnicalControl);
  const proposableFields = allFields.filter(f => !blockedSet.has(f.fieldName));

  return {
    metamodelVersion: METAMODEL_VERSION,
    objectType: resolvedType,
    targetObjectId: options?.targetNode?.id,
    technicalControl: technicalControl ?? null,
    proposableFields,
    blockedByTechnicalControl,
    derivedReadOnlyFields: resolvedType === "Information" ? [] : [...DERIVED_SECURITY_FIELDS_ON_NON_INFO],
    retiredCmdbFields: [...RETIRED_OR_CMDB_FIELDS]
  };
}

export function parseProposedArrayValue(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map(x => String(x).trim()).filter(Boolean);
      }
    } catch {
      throw new HttpDomainError(400, "Ogiltig JSON-lista i föreslaget listvärde.");
    }
  }
  return trimmed
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Validerar ett fältförslag mot Metamodell v2, härledd säkerhetsklassning,
 * CMDB-gränsen och objektets `technicalControl`.
 */
export function validateFieldProposalAgainstNode(
  fieldName: string,
  proposedValue: string,
  targetNode?: EANode
): { spec?: ProposableFieldSpec; coercedValue: unknown; normalizedStringValue: string } {
  if (!isSafeUpdatableNodeField(fieldName) || SYSTEM_SEAL_FIELDS.has(fieldName)) {
    throw new HttpDomainError(400, `Fältet '${fieldName}' får inte föreslås eller uppdateras dynamiskt.`);
  }
  if (RETIRED_OR_CMDB_SET.has(fieldName)) {
    throw new HttpDomainError(
      400,
      `Fältet '${fieldName}' är avvecklat i Metamodell v2 eller tillhör kommande CMDB (ADR 0025).`
    );
  }
  if (DERIVED_SECURITY_SET.has(fieldName) && targetNode?.type !== "Information") {
    throw new HttpDomainError(
      400,
      `Fältet '${fieldName}' är strikt härlett via deriveTechnicalObjectSecurity från kopplade Information-objekt och får inte föreslås direkt på '${targetNode?.type ?? "tekniskt objekt"}'.`
    );
  }
  if (targetNode?.type === "Applikation" && targetNode.technicalControl === "None" && TECHNICAL_CONTROL_SET.has(fieldName)) {
    throw new HttpDomainError(
      400,
      `Fältet '${fieldName}' kan inte föreslås när targetNode.technicalControl är 'None' (intern kod-/driftinsyn saknas).`
    );
  }
  if (
    targetNode?.type === "Applikation" &&
    targetNode.deliveryModel === "SaaS" &&
    fieldName === "deployModel" &&
    proposedValue !== "SaaS" &&
    proposedValue !== "Other"
  ) {
    throw new HttpDomainError(
      400,
      `För deliveryModel='SaaS' får deployModel inte föreslås som intern infrastruktur ('${proposedValue}').`
    );
  }

  let spec: ProposableFieldSpec | undefined;
  if (targetNode) {
    const allowed = getProposableFieldsForType(targetNode.type);
    spec = allowed.find(f => f.fieldName === fieldName);
    if (!spec) {
      throw new HttpDomainError(
        400,
        `Fältet '${fieldName}' tillhör inte det kanoniska fältkontraktet för '${targetNode.type}' i Metamodell v2.`
      );
    }
  } else {
    for (const objType of EA_OBJECT_TYPES) {
      spec = getProposableFieldsForType(objType).find(f => f.fieldName === fieldName);
      if (spec) break;
    }
  }

  if (!spec) {
    return { coercedValue: proposedValue, normalizedStringValue: proposedValue };
  }

  if (spec.valueType === "enum" && spec.options) {
    if (!spec.options.includes(proposedValue)) {
      throw new HttpDomainError(
        400,
        `Ogiltigt värde '${proposedValue}' för '${fieldName}'. Tillåtna värden: ${spec.options.join(", ")}.`
      );
    }
    return { spec, coercedValue: proposedValue, normalizedStringValue: proposedValue };
  }

  if (spec.valueType === "enum_array" && spec.options) {
    const items = parseProposedArrayValue(proposedValue);
    const invalid = items.filter(item => !spec!.options!.includes(item));
    if (invalid.length > 0) {
      throw new HttpDomainError(
        400,
        `Ogiltiga listvärden [${invalid.join(", ")}] för '${fieldName}'. Tillåtna värden: ${spec.options.join(", ")}.`
      );
    }
    return { spec, coercedValue: items, normalizedStringValue: JSON.stringify(items) };
  }

  if (spec.valueType === "string_array") {
    const items = parseProposedArrayValue(proposedValue);
    return { spec, coercedValue: items, normalizedStringValue: JSON.stringify(items) };
  }

  if (spec.valueType === "number") {
    const num = Number(proposedValue);
    if (proposedValue.trim().length === 0 || !Number.isFinite(num)) {
      throw new HttpDomainError(400, `Fältet '${fieldName}' kräver ett giltigt numeriskt värde.`);
    }
    return { spec, coercedValue: num, normalizedStringValue: String(num) };
  }

  if (spec.valueType === "boolean") {
    if (proposedValue !== "true" && proposedValue !== "false") {
      throw new HttpDomainError(400, `Fältet '${fieldName}' kräver 'true' eller 'false'.`);
    }
    return { spec, coercedValue: proposedValue === "true", normalizedStringValue: proposedValue };
  }

  return { spec, coercedValue: proposedValue, normalizedStringValue: proposedValue };
}
