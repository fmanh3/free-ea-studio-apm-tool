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
  ENVIRONMENT_SCOPES,
  EVIDENCE_LEVELS,
  EXCEPTION_DOMAINS,
  EXCEPTION_STATUSES,
  INTEGRITY_LEVELS,
  LIFECYCLE_STATES,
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
  type CanonicalEdgeType,
  type EANodeFieldName,
  type EAObjectType
} from "./metamodel";

export const FIELD_CATALOG_SECTIONS = [
  "Grunddata",
  "Ägarskap och kontext",
  "Livscykel och drift",
  "Bedömning och klassificering",
  "Proveniens & källa"
] as const;

export type FieldCatalogSection = (typeof FIELD_CATALOG_SECTIONS)[number];

export type FieldValueKind =
  | "string"
  | "number"
  | "boolean"
  | "enum"
  | "enum_array"
  | "string_array"
  | "reference";

export interface FieldOptionItem {
  value: string;
  label: string;
}

export interface FieldCatalogEntry {
  fieldName: EANodeFieldName;
  label: string;
  section: FieldCatalogSection;
  valueType: FieldValueKind;
  helpText: string;
  options?: readonly FieldOptionItem[];
  referenceTypes?: readonly EAObjectType[];
  readOnlyInBulk?: boolean;
  requiresTechnicalControl?: boolean;
}

export const OBJECT_TYPE_LABELS: Record<EAObjectType, string> = {
  Applikation: "Applikation",
  Service: "Service (Tjänstekontrakt)",
  Komponent: "Komponent (Byggsten)",
  Formaga: "Förmåga",
  Process: "Process (Värdeflöde)",
  Avvikelse: "Avvikelse (Dispens)",
  Produktomrade: "Produktområde (Domän)",
  Information: "Informationsobjekt",
  Integration: "Integration",
  Produkt: "Produkt (Kommersiell)",
  Leverantor: "Leverantör",
  Team: "Team",
  Person: "Person"
};

export const EDGE_TYPE_LABELS: Record<CanonicalEdgeType, string> = {
  REALISES: "Realiserar förmåga",
  BELONGS_TO_DOMAIN: "Tillhör produktområde",
  BELONGS_TO: "Tillhör",
  EXPOSES_SERVICE: "Exponerar tjänst",
  CONSUMES_SERVICE: "Konsumerar tjänst",
  COMMERCIALIZED_AS: "Kommersialiserad som produkt",
  COMPOSED_OF: "Består av (intern byggsten)",
  DEPENDS_ON: "Använder / Beror av",
  INTEGRATES: "Integrerar med",
  FLOWS_TO: "Dataflöde till",
  TRANSPORTS: "Transporterar information",
  MASTER_OF: "Master / System of Record för",
  MASTERED_BY: "Ägs / Mastras av",
  READS: "Läser information",
  WRITES: "Skriver information",
  ACCESSES: "Åtkommer",
  PERSISTS: "Lagrar",
  BACKS_UP: "Säkerhetskopierar",
  USES_PRODUCT: "Använder produkt (legacy)",
  RUNS_ON_VERSION: "Körs på version",
  HOSTED_ON: "Driftas på",
  OWNED_BY: "Förvaltas av",
  OWNS: "Förvaltar",
  OPERATED_BY: "Driftas av team",
  OPERATES: "Driftar",
  DEVELOPED_BY: "Utvecklas av team",
  DEVELOPS: "Utvecklar",
  SECURED_BY: "Säkras av team",
  SECURES: "Säkrar",
  INTEGRATED_BY: "Integreras av team",
  SUPPORTED_BY: "Stöds av team",
  SUPPORTS: "Stödjer",
  SUPPLIED_BY: "Levereras av",
  SUPPLIES: "Levererar",
  MEMBER_OF: "Medlem i",
  EXPOSED_BY: "Exponeras av",
  HOLDS_ROLE: "Har roll",
  CHILD_OF: "Underordnad",
  PARENT_OF: "Överordnad",
  SUPPORTS_CAPABILITY: "Stödjer förmåga",
  USES_INFORMATION: "Använder information",
  SUPPORTED_BY_TECH: "Stöds av teknik",
  APPLIES_TO: "Avser objekt",
  SERVICE_VENDOR: "Drift-/tjänsteleverantör"
};

function makeOptions(
  values: readonly string[],
  labels: Record<string, string>
): readonly FieldOptionItem[] {
  return values.map(value => ({ value, label: labels[value] || value }));
}

const ARCH_STATE_OPTIONS = makeOptions(ARCHITECTURE_STATES, {
  AsIs: "Nuläge (As-Is)",
  Transition: "Övergång (Transition)",
  Target: "Målbild (Target)"
});

const TIME_ACTION_OPTIONS = makeOptions(TIME_ACTIONS, {
  Tolerate: "Tolerate (Behåll / Bevaka)",
  Invest: "Invest (Investera / Utveckla)",
  Migrate: "Migrate (Migrera / Byt ut)",
  Eliminate: "Eliminate (Avveckla)"
});

const OP_STATE_OPTIONS = makeOptions(OPERATIONAL_STATES, {
  Active: "I drift (Active)",
  Inactive: "Vilande / Ej produktionssatt (Inactive)",
  Closed: "Stängd / Avvecklad (Closed)"
});

const LIFECYCLE_OPTIONS = makeOptions(LIFECYCLE_STATES, {
  Planned: "Planerad (Planned)",
  Live: "Live / Produktion (Live)",
  Sunset: "Under utfasning (Sunset)",
  Retired: "Avvecklad (Retired)"
});

const WORK_STATE_OPTIONS = makeOptions(WORK_STATES, {
  NoChange: "Ingen förändring (NoChange)",
  Planned: "Förändring planerad (Planned)",
  InProgress: "Pågående förändring (InProgress)",
  Blocked: "Blockerad (Blocked)"
});

const ENV_SCOPE_OPTIONS = makeOptions(ENVIRONMENT_SCOPES, {
  dev: "Utveckling (dev)",
  test: "Test (test)",
  stage: "Förproduktion (stage)",
  prod: "Produktion (prod)"
});

const CRITICALITY_OPTIONS = makeOptions(CRITICALITY_LEVELS, {
  Low: "Låg (Low)",
  Medium: "Medel (Medium)",
  High: "Hög (High)",
  Critical: "Kritisk (Critical)"
});

const DELIVERY_MODEL_OPTIONS = makeOptions(DELIVERY_MODELS, {
  SaaS: "SaaS (Extern molntjänst)",
  CustomBuilt: "Egenutvecklad (CustomBuilt)",
  PurchasedOnPrem: "Inköpt / On-prem (PurchasedOnPrem)",
  PaaSBased: "PaaS-baserad (PaaSBased)"
});

const DEPLOY_MODEL_OPTIONS = makeOptions(DEPLOY_MODELS, {
  ContainerApp: "Container / Kubernetes",
  ManagedWebApp: "Hanterad webbapp",
  ServerlessFunction: "Serverlös funktion",
  VM: "Virtuell maskin (t.ex. OpenStack VM)",
  StaticWeb: "Statisk webb",
  EdgeWorker: "Edge-funktion",
  SaaS: "SaaS-tjänst",
  OnPremServer: "On-prem-server",
  Mainframe: "Stordator (Mainframe)",
  DesktopClient: "Skrivbordsklient",
  Other: "Annan driftsättning"
});

const TECH_CONTROL_OPTIONS = makeOptions(TECHNICAL_CONTROLS, {
  Full: "Full kontroll (Full)",
  Shared: "Delad kontroll (Shared)",
  ConfigurationOrIntegration: "Konfiguration & integration",
  None: "Ingen intern kontroll (None / SaaS)"
});

const TECH_VISIBILITY_OPTIONS = makeOptions(TECHNICAL_VISIBILITIES, {
  Full: "Full insyn (Full)",
  Limited: "Begränsad insyn (Limited)",
  DeclaredOnly: "Endast deklarerad (DeclaredOnly)"
});

const SEMANTIC_STATUS_OPTIONS = makeOptions(SEMANTIC_CLASSIFICATION_STATUSES, {
  Classified: "Klassificerad",
  Derived: "Härledd",
  NeedsReview: "Behöver granskning"
});

const APP_TYPE_OPTIONS = makeOptions(APPLICATION_TYPES, {
  API: "API / Tjänst",
  Worker: "Bakgrundsarbetare (Worker)",
  Frontend: "Webb-/Användargränssnitt",
  Batch: "Batchkörning",
  Function: "Funktion (Serverless)",
  ContainerApp: "Container-applikation",
  Desktop: "Skrivbordsapplikation",
  Other: "Övrig"
});

const APP_ROLE_OPTIONS = makeOptions(APPLICATION_ROLES, {
  Business: "Kärnverksamhet (Business)",
  Workplace: "Arbetsplats (Workplace)",
  Analytics: "Analys & BI (Analytics)",
  Security: "Säkerhet & IAM (Security)",
  Integration: "Integration & Glidlager"
});

const SERVICE_TYPE_OPTIONS = makeOptions(SERVICE_TYPES, {
  REST_API: "REST API (OpenAPI)",
  gRPC: "gRPC (Protobuf)",
  GraphQL: "GraphQL",
  GraphQL_API: "GraphQL API",
  SOAP: "SOAP / WSDL",
  EventTopic: "Händelsekanal (AsyncAPI)",
  BatchQueue: "Batchkö",
  MCP_Tool: "MCP-verktyg",
  Webhook: "Webhook",
  FileTransfer: "Filöverföring"
});

const SERVICE_KIND_OPTIONS = makeOptions(SERVICE_KINDS, {
  BusinessService: "Verksamhetstjänst",
  ApplicationService: "Applikationstjänst",
  TechnicalService: "Teknisk tjänst",
  SharedPlatformService: "Delad plattformstjänst"
});

const SERVICE_TIER_OPTIONS = makeOptions(SERVICE_TIERS, {
  Tier1: "Tier 1 (Verksamhetskritisk)",
  Tier2: "Tier 2 (Viktig)",
  Tier3: "Tier 3 (Standard)",
  Tier4: "Tier 4 (Låg)"
});

const SLO_CLASS_OPTIONS = makeOptions(SLO_CLASSES, {
  Gold: "Guld (Gold)",
  Silver: "Silver",
  Bronze: "Brons (Bronze)",
  Undefined: "Ej definierad (Undefined)"
});

const COMPONENT_TYPE_OPTIONS = makeOptions(COMPONENT_TYPES, {
  Language: "Programspråk",
  Runtime: "Körtidsmiljö (Runtime)",
  FrameworkLibrary: "Ramverk / Bibliotek",
  Tool: "Verktyg",
  PlatformService: "Plattformstjänst",
  ProductModule: "Produktmodul",
  Other: "Övrig byggsten"
});

const SECURITY_OPTIONS = makeOptions(SECURITY_CLASSIFICATIONS, {
  Public: "Öppen (Public)",
  Internal: "Intern (Internal)",
  Confidential: "Konfidentiell (Confidential)",
  Restricted: "Strikt konfidentiell (Restricted)"
});

const CONF_OPTIONS = makeOptions(CONFIDENTIALITY_LEVELS, {
  K1: "K1 – Öppen",
  K2: "K2 – Intern",
  K3: "K3 – Konfidentiell",
  K4: "K4 – Strikt konfidentiell"
});

const INTEG_OPTIONS = makeOptions(INTEGRITY_LEVELS, {
  R1: "R1 – Låg",
  R2: "R2 – Normal",
  R3: "R3 – Hög",
  R4: "R4 – Kritisk"
});

const AVAIL_OPTIONS = makeOptions(AVAILABILITY_LEVELS, {
  T1: "T1 – Låg",
  T2: "T2 – Normal",
  T3: "T3 – Hög",
  T4: "T4 – Kritisk"
});

const SOURCE_OF_TRUTH_OPTIONS = makeOptions(SOURCES_OF_TRUTH, {
  APM: "APM Lens",
  CMDB: "CMDB",
  Pipeline: "CI/CD-pipeline",
  Import: "Import / Kalkylblad",
  Discovery: "Automatisk upptäckt",
  Manual: "Manuell inmatning"
});

const EVIDENCE_OPTIONS = makeOptions(EVIDENCE_LEVELS, {
  Observed: "Observerad (Observed)",
  Declared: "Deklarerad (Declared)",
  Inferred: "Härledd / Antagen (Inferred)"
});

const ORG_TYPE_OPTIONS = makeOptions(ORGANISATION_TYPES, {
  Myndighet: "Myndighet",
  Leverantor: "Leverantör",
  Kund: "Kund",
  Partner: "Partner",
  Koncernintern: "Koncernintern",
  Offentlig: "Offentlig",
  Privat: "Privat"
});

const CAPABILITY_PERSPECTIVE_OPTIONS = makeOptions(CAPABILITY_PERSPECTIVES, {
  Business: "Verksamhetsförmåga (VF)",
  Platform: "IT-plattformsförmåga (ITP)"
});

const CAPABILITY_CATEGORY_OPTIONS = makeOptions(CAPABILITY_CATEGORIES, {
  Core: "Kärnförmåga (Core)",
  Supporting: "Stödfunktion (Supporting)",
  Management: "Styrning (Management)"
});

const PROCESS_CATEGORY_OPTIONS = makeOptions(PROCESS_CATEGORIES, {
  Core: "Kärnprocess (Core)",
  Supporting: "Stödprocess (Supporting)",
  Management: "Ledningsprocess (Management)"
});

const EXCEPTION_DOMAIN_OPTIONS = makeOptions(EXCEPTION_DOMAINS, {
  Architecture: "Arkitekturdispens",
  Security: "Säkerhetsdispens"
});

const EXCEPTION_STATUS_OPTIONS = makeOptions(EXCEPTION_STATUSES, {
  Open: "Öppen",
  InProgress: "Pågående åtgärd",
  Resolved: "Löst / Åtgärdad",
  AcceptedRisk: "Accepterad risk"
});

const BASE_IDENTITY_FIELDS: readonly FieldCatalogEntry[] = [
  {
    fieldName: "name",
    label: "Namn",
    section: "Grunddata",
    valueType: "string",
    readOnlyInBulk: true,
    helpText: "Kanoniskt visningsnamn för objektet i EA-grafen."
  },
  {
    fieldName: "description",
    label: "Beskrivning",
    section: "Grunddata",
    valueType: "string",
    helpText: "Kort funktionell beskrivning av ansvar och syfte."
  }
];

const PROVENANCE_FIELDS: readonly FieldCatalogEntry[] = [
  {
    fieldName: "externalKey",
    label: "Extern nyckel (CMDB / Käll-ID)",
    section: "Proveniens & källa",
    valueType: "string",
    helpText: "Stabil spårningsnyckel mot kommande CMDB eller externt register."
  },
  {
    fieldName: "sourceOfTruth",
    label: "Auktoritativ källa",
    section: "Proveniens & källa",
    valueType: "enum",
    options: SOURCE_OF_TRUTH_OPTIONS,
    helpText: "Vilket källsystem som äger uppgiften."
  },
  {
    fieldName: "sourceRef",
    label: "Källreferens",
    section: "Proveniens & källa",
    valueType: "string",
    helpText: "URL, fil eller dokumentreferens till källan."
  },
  {
    fieldName: "lastVerifiedAt",
    label: "Senast verifierad",
    section: "Proveniens & källa",
    valueType: "string",
    helpText: "Tidpunkt (ISO-8601) då uppgiften senast bekräftades."
  },
  {
    fieldName: "evidenceLevel",
    label: "Evidensnivå",
    section: "Proveniens & källa",
    valueType: "enum",
    options: EVIDENCE_OPTIONS,
    helpText: "Hur uppgiften tagits fram (Observed, Declared eller Inferred)."
  },
  {
    fieldName: "confidence",
    label: "Tillitsgrad (0–100)",
    section: "Proveniens & källa",
    valueType: "number",
    helpText: "Procentuell tillit (höjs automatiskt till 75 vid mänsklig bedömning)."
  }
];

const TREFOIL_OWNERSHIP_AND_CONTEXT: readonly FieldCatalogEntry[] = [
  {
    fieldName: "ownerTeamId",
    label: "Förvaltande team",
    section: "Ägarskap och kontext",
    valueType: "reference",
    referenceTypes: ["Team"],
    helpText: "Organisatoriskt ansvarigt team."
  },
  {
    fieldName: "domainId",
    label: "Produktområde (Domän)",
    section: "Ägarskap och kontext",
    valueType: "reference",
    referenceTypes: ["Produktomrade"],
    helpText: "Organisatorisk och molnneutral portföljdomän."
  },
  {
    fieldName: "intentionallyCrossDomain",
    label: "Medvetet tvärdomän",
    section: "Ägarskap och kontext",
    valueType: "boolean",
    helpText: "Sant för delade plattformsobjekt utan enskilt produktområde."
  },
  {
    fieldName: "commercialProductId",
    label: "Kommersiell produkt",
    section: "Ägarskap och kontext",
    valueType: "reference",
    referenceTypes: ["Produkt"],
    helpText: "Valfri 0..1-koppling till kommersiell produktlicens (ej molnhosting)."
  }
];

const TREFOIL_LIFECYCLE_FIELDS: readonly FieldCatalogEntry[] = [
  {
    fieldName: "architectureState",
    label: "Arkitekturläge",
    section: "Livscykel och drift",
    valueType: "enum",
    options: ARCH_STATE_OPTIONS,
    helpText: "Nuläge (AsIs), övergång (Transition) eller målbild (Target)."
  },
  {
    fieldName: "portfolioAction",
    label: "TIME-åtgärd",
    section: "Livscykel och drift",
    valueType: "enum",
    options: TIME_ACTION_OPTIONS,
    helpText: "Portföljbeslut enligt TIME (Tolerate, Invest, Migrate, Eliminate)."
  },
  {
    fieldName: "operationalState",
    label: "Driftstatus",
    section: "Livscykel och drift",
    valueType: "enum",
    options: OP_STATE_OPTIONS,
    helpText: "Faktiskt driftläge (Active, Inactive eller Closed)."
  },
  {
    fieldName: "lifecycleState",
    label: "Livscykelfas",
    section: "Livscykel och drift",
    valueType: "enum",
    options: LIFECYCLE_OPTIONS,
    helpText: "Var i produktlivscykeln objektet befinner sig."
  },
  {
    fieldName: "workState",
    label: "Förändringsstatus",
    section: "Livscykel och drift",
    valueType: "enum",
    options: WORK_STATE_OPTIONS,
    helpText: "Pågående eller planerat förändringsarbete."
  },
  {
    fieldName: "decisionRef",
    label: "Beslutsreferens",
    section: "Livscykel och drift",
    valueType: "string",
    helpText: "Referens till formellt arkitektur- eller investeringsbeslut."
  },
  {
    fieldName: "environmentScope",
    label: "Miljöomfattning",
    section: "Livscykel och drift",
    valueType: "enum_array",
    options: ENV_SCOPE_OPTIONS,
    helpText: "Vilka miljöer objektet förekommer i."
  },
  {
    fieldName: "tempo",
    label: "Förändringstempo (τ månader)",
    section: "Livscykel och drift",
    valueType: "number",
    helpText: "Förväntad förändringscykel i månader (styr skjuvning)."
  },
  {
    fieldName: "actionManualOverride",
    label: "Manuell TIME-överstyrning",
    section: "Livscykel och drift",
    valueType: "boolean",
    readOnlyInBulk: true,
    helpText: "Markerar att TIME-åtgärden satts manuellt och avviker från förändringsberäkningen."
  },
  {
    fieldName: "stateManualOverride",
    label: "Manuell State-överstyrning",
    section: "Livscykel och drift",
    valueType: "boolean",
    readOnlyInBulk: true,
    helpText: "Markerar att arkitekturläget satts manuellt och avviker från förändringsberäkningen."
  },
  {
    fieldName: "lifecycleOverrideReason",
    label: "Motivering för livscykelöverstyrning",
    section: "Livscykel och drift",
    valueType: "string",
    readOnlyInBulk: true,
    helpText: "Kort motivering eller beslutsreferens när TIME/State överstyrts manuellt."
  }
];

const TREFOIL_ASSESSMENT_FIELDS: readonly FieldCatalogEntry[] = [
  {
    fieldName: "criticality",
    label: "Verksamhetskritikalitet",
    section: "Bedömning och klassificering",
    valueType: "enum",
    options: CRITICALITY_OPTIONS,
    helpText: "Hur kritiskt objektet är för verksamheten."
  },
  {
    fieldName: "techDebt",
    label: "Teknisk skuld",
    section: "Bedömning och klassificering",
    valueType: "enum",
    options: CRITICALITY_OPTIONS,
    requiresTechnicalControl: true,
    helpText: "Teknisk skuld i intern kod/plattform (ej för SaaS med technicalControl=None)."
  }
];

const CATALOG_BY_TYPE: Record<EAObjectType, readonly FieldCatalogEntry[]> = {
  Applikation: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "applicationType",
      label: "Applikationstyp",
      section: "Grunddata",
      valueType: "enum",
      options: APP_TYPE_OPTIONS,
      helpText: "Logisk exekveringsform (API, Worker, Frontend m.fl.)."
    },
    {
      fieldName: "applicationRole",
      label: "Applikationsroll",
      section: "Grunddata",
      valueType: "enum",
      options: APP_ROLE_OPTIONS,
      helpText: "Övergripande funktionell roll i portföljen."
    },
    ...TREFOIL_OWNERSHIP_AND_CONTEXT,
    {
      fieldName: "accessOwnerTeamId",
      label: "Åtkomstägare (IAM-team)",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Team som ansvarar för behörighet och SSO-styrning."
    },
    {
      fieldName: "developedByTeamId",
      label: "Utvecklande team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      requiresTechnicalControl: true,
      helpText: "Team som utvecklar applikationen."
    },
    {
      fieldName: "operatedByTeamId",
      label: "Driftande team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      requiresTechnicalControl: true,
      helpText: "Team som ansvarar för drift."
    },
    {
      fieldName: "systemOwnerPersonId",
      label: "Systemägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Utpekad personlig systemägare."
    },
    ...TREFOIL_LIFECYCLE_FIELDS,
    {
      fieldName: "deliveryModel",
      label: "Leveransmodell",
      section: "Livscykel och drift",
      valueType: "enum",
      options: DELIVERY_MODEL_OPTIONS,
      helpText: "Hur lösningen anskaffas och levereras (SaaS, CustomBuilt m.fl.)."
    },
    {
      fieldName: "deployModel",
      label: "Driftsättningsmodell",
      section: "Livscykel och drift",
      valueType: "enum",
      options: DEPLOY_MODEL_OPTIONS,
      helpText: "Molnneutral driftsättningsform (t.ex. OpenStack VM, ContainerApp, SaaS)."
    },
    {
      fieldName: "targetAvailabilitySlo",
      label: "Målupptid (SLO)",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Målsatt tillgänglighet (t.ex. 99.95%)."
    },
    {
      fieldName: "annualTcoSek",
      label: "Årlig TCO (SEK)",
      section: "Livscykel och drift",
      valueType: "number",
      helpText: "Total årlig ägande- och driftskostnad i kronor."
    },
    {
      fieldName: "ssoStatus",
      label: "SSO-status (Entra ID)",
      section: "Livscykel och drift",
      valueType: "enum",
      options: makeOptions(["VerifiedEntraSso", "RegisteredNoSso", "Unlinked"], {
        VerifiedEntraSso: "Verifierad SSO",
        RegisteredNoSso: "Registrerad utan SSO",
        Unlinked: "Ej kopplad"
      }),
      helpText: "Status för central autentisering."
    },
    ...TREFOIL_ASSESSMENT_FIELDS,
    {
      fieldName: "technicalControl",
      label: "Teknisk kontroll",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: TECH_CONTROL_OPTIONS,
      helpText: "Grad av kod- och arkitekturkontroll."
    },
    {
      fieldName: "technicalVisibility",
      label: "Teknisk insyn",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: TECH_VISIBILITY_OPTIONS,
      helpText: "Hur djup insyn organisationen har i tekniken."
    },
    {
      fieldName: "semanticClassificationStatus",
      label: "Klassningsstatus",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: SEMANTIC_STATUS_OPTIONS,
      helpText: "Om klassificeringen är bekräftad eller behöver granskas."
    },
    {
      fieldName: "classificationComment",
      label: "Klassningskommentar",
      section: "Bedömning och klassificering",
      valueType: "string",
      helpText: "Fri motivering för avgränsning, fynd eller undantag."
    },
    ...PROVENANCE_FIELDS
  ],
  Service: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "serviceType",
      label: "Kontraktstyp",
      section: "Grunddata",
      valueType: "enum",
      options: SERVICE_TYPE_OPTIONS,
      helpText: "Protokoll och gränssnittsform."
    },
    {
      fieldName: "serviceKind",
      label: "Tjänstetyp",
      section: "Grunddata",
      valueType: "enum",
      options: SERVICE_KIND_OPTIONS,
      helpText: "Roll i treklöverns tjänstelager."
    },
    {
      fieldName: "contractRef",
      label: "Kontraktsreferens",
      section: "Grunddata",
      valueType: "string",
      helpText: "URI till OpenAPI, Protobuf eller AsyncAPI."
    },
    ...TREFOIL_OWNERSHIP_AND_CONTEXT,
    {
      fieldName: "owningApplicationId",
      label: "Ägande applikation",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Applikation"],
      helpText: "Applikationen som äger och exponerar tjänsten."
    },
    ...TREFOIL_LIFECYCLE_FIELDS,
    {
      fieldName: "serviceTier",
      label: "Service Tier",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: SERVICE_TIER_OPTIONS,
      helpText: "Prioritetsnivå (Tier1–Tier4)."
    },
    {
      fieldName: "sloClass",
      label: "SLO-klass",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: SLO_CLASS_OPTIONS,
      helpText: "Tillgänglighetsklass (Gold, Silver, Bronze, Undefined)."
    },
    {
      fieldName: "targetAvailabilitySlo",
      label: "Målupptid (SLO)",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Kontrakterad tillgänglighet."
    },
    ...TREFOIL_ASSESSMENT_FIELDS,
    ...PROVENANCE_FIELDS
  ],
  Komponent: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "componentType",
      label: "Komponenttyp",
      section: "Grunddata",
      valueType: "enum",
      options: COMPONENT_TYPE_OPTIONS,
      helpText: "Logisk kategori av byggsten."
    },
    {
      fieldName: "version",
      label: "Version",
      section: "Grunddata",
      valueType: "string",
      helpText: "Version eller versioncykel för EOL-bevakning."
    },
    {
      fieldName: "eolProductSlug",
      label: "EOL-slug (endoflife.date)",
      section: "Grunddata",
      valueType: "string",
      helpText: "Produktnyckel mot endoflife.date."
    },
    ...TREFOIL_OWNERSHIP_AND_CONTEXT,
    {
      fieldName: "vendorOrSource",
      label: "Utgivare / Källa",
      section: "Ägarskap och kontext",
      valueType: "string",
      helpText: "Uppströms utgivare eller paketkälla."
    },
    ...TREFOIL_LIFECYCLE_FIELDS,
    {
      fieldName: "endOfLifeDate",
      label: "EOL-datum",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Datum då support löper ut (YYYY-MM-DD)."
    },
    {
      fieldName: "trackLifecycle",
      label: "Spåra EOL-horisont",
      section: "Livscykel och drift",
      valueType: "boolean",
      helpText: "Om komponenten ska bevakas i 24-månaders horisontvy."
    },
    ...TREFOIL_ASSESSMENT_FIELDS,
    {
      fieldName: "techRadarStatus",
      label: "Teknikradar",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: makeOptions(["Adopt", "Trial", "Assess", "Hold"], {
        Adopt: "Adopt (Standard)",
        Trial: "Trial (Testas)",
        Assess: "Assess (Utreds)",
        Hold: "Hold (Fasa ut)"
      }),
      helpText: "Organisatorisk standardrekommendation."
    },
    ...PROVENANCE_FIELDS
  ],
  Formaga: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "code",
      label: "Domänkod",
      section: "Grunddata",
      valueType: "string",
      helpText: "Stabil domänkod (t.ex. VF-1.2 eller ITP-04)."
    },
    {
      fieldName: "perspective",
      label: "Kartperspektiv (VF / ITP)",
      section: "Grunddata",
      valueType: "enum",
      options: CAPABILITY_PERSPECTIVE_OPTIONS,
      helpText: "Skiljer verksamhetsförmågor (Business/VF) från plattformsförmågor (Platform/ITP)."
    },
    {
      fieldName: "level",
      label: "Förmågenivå (1..N)",
      section: "Grunddata",
      valueType: "number",
      helpText: "Hierarkinivå i förmågekartan (L1 och nedåt utan låst övre gräns)."
    },
    {
      fieldName: "capabilityCategory",
      label: "Verksamhetskategori",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: CAPABILITY_CATEGORY_OPTIONS,
      helpText: "Ortogonal verksamhetsroll: Kärnförmåga, Stödfunktion eller Styrning."
    },
    {
      fieldName: "isDraft",
      label: "Utkast / Spekulativ",
      section: "Grunddata",
      valueType: "boolean",
      helpText: "Markerar att förmågan är ett workshoputkast som ännu inte fastställts."
    },
    {
      fieldName: "parentId",
      label: "Föräldraförmåga",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Formaga"],
      helpText: "Överordnad förmåga i hierarkin."
    },
    {
      fieldName: "domainId",
      label: "Produktområde",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Produktomrade"],
      helpText: "Tillhörande produktområde."
    },
    {
      fieldName: "businessOwnerPersonId",
      label: "Förmågeägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Verksamhetsansvarig för förmågan."
    },
    {
      fieldName: "ownerTeamId",
      label: "Ansvarigt team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Valfritt teamansvar (OWNED_BY) som visas utanför den tekniska TIME-stapeln."
    },
    {
      fieldName: "supportedByTeamId",
      label: "Stödjande team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Valfritt stödjande team (SUPPORTED_BY/SUPPORTS) utan påverkan på TIME-stapeln."
    },
    {
      fieldName: "strategicType",
      label: "Strategisk typ",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: makeOptions(["Differentiating", "Core_Operational", "Commodity"], {
        Differentiating: "Differentierande (Konkurrensfördel)",
        Core_Operational: "Operativ kärna",
        Commodity: "Standardvara (Commodity)"
      }),
      helpText: "Strategisk roll i verksamheten."
    },
    {
      fieldName: "criticality",
      label: "Verksamhetskritikalitet",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: CRITICALITY_OPTIONS,
      helpText: "Kritikalitet vid störning."
    },
    {
      fieldName: "maturityNow",
      label: "Mognad nuläge (1–5)",
      section: "Bedömning och klassificering",
      valueType: "number",
      helpText: "Nuvarande mognadsgrad."
    },
    {
      fieldName: "maturityTarget",
      label: "Målmognad (1–5)",
      section: "Bedömning och klassificering",
      valueType: "number",
      helpText: "Önskad målmognad."
    },
    {
      fieldName: "maturityNote",
      label: "Mognadsmotivering",
      section: "Bedömning och klassificering",
      valueType: "string",
      helpText: "Förklarar varför mognadsgapet finns eller vad som krävs för målbilden."
    },
    {
      fieldName: "downtimeImpactPerHourSek",
      label: "Avbrottskonsekvens (SEK/h)",
      section: "Livscykel och drift",
      valueType: "number",
      helpText: "Affärskostnad per timmes driftstopp."
    },
    {
      fieldName: "impactNote",
      label: "Konsekvensnotering",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Kvalitativ sammanfattning av verksamhetspåverkan vid avbrott."
    },
    ...PROVENANCE_FIELDS
  ],
  Process: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "code",
      label: "Processkod",
      section: "Grunddata",
      valueType: "string",
      helpText: "Kort spårningskod för värdeflöde eller process (t.ex. PROC-01)."
    },
    {
      fieldName: "processCategory",
      label: "Processkategori",
      section: "Grunddata",
      valueType: "enum",
      options: PROCESS_CATEGORY_OPTIONS,
      helpText: "Kärnprocess, Stödprocess eller Ledningsprocess (konceptuell — ej BPMN)."
    },
    {
      fieldName: "parentProcessId",
      label: "Överordnad process",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Process"],
      helpText: "Valfri överordnad process i processhierarkin."
    },
    {
      fieldName: "domainId",
      label: "Produktområde",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Produktomrade"],
      helpText: "Tillhörande produktområde."
    },
    {
      fieldName: "ownerPersonId",
      label: "Processägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Ansvarig person för processen."
    },
    ...PROVENANCE_FIELDS
  ],
  Avvikelse: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "code",
      label: "Dispens-ID",
      section: "Grunddata",
      valueType: "string",
      helpText: "Spårbar referenskod för avvikelsen (t.ex. AVV-2026-01)."
    },
    {
      fieldName: "exceptionDomain",
      label: "Avvikelsedomän",
      section: "Grunddata",
      valueType: "enum",
      options: EXCEPTION_DOMAIN_OPTIONS,
      helpText: "Arkitekturdispens eller Säkerhetsdispens."
    },
    {
      fieldName: "severity",
      label: "Allvarlighetsgrad",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: CRITICALITY_OPTIONS,
      helpText: "Low | Medium | High | Critical."
    },
    {
      fieldName: "status",
      label: "Status",
      section: "Livscykel och drift",
      valueType: "enum",
      options: EXCEPTION_STATUS_OPTIONS,
      helpText: "Aktuellt läge i dispenslivscykeln."
    },
    {
      fieldName: "expiresAt",
      label: "Utgångsdatum",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Slutdatum för tidsbegränsad dispens (YYYY-MM-DD)."
    },
    {
      fieldName: "ownerTeamId",
      label: "Ansvarigt team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Team som ansvarar för åtgärdsplan."
    },
    {
      fieldName: "approvedByPersonId",
      label: "Godkänd av",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Person som godkänt riskacceptans eller dispens."
    },
    {
      fieldName: "decisionId",
      label: "Kopplat beslut / scenario-ID",
      section: "Ägarskap och kontext",
      valueType: "string",
      helpText: "Referens till arkitekturbeslut eller scenario som beviljade dispensen."
    },
    {
      fieldName: "affectedObjectIds",
      label: "Påverkade objekt (ID-lista)",
      section: "Ägarskap och kontext",
      valueType: "string_array",
      helpText: "Lista av arkitekturobjekt som omfattas av avvikelsen (synkas med APPLIES_TO)."
    },
    {
      fieldName: "remediationPlan",
      label: "Åtgärdsplan",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Hur och när avvikelsen ska lösas."
    },
    ...PROVENANCE_FIELDS
  ],
  Produktomrade: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "parentDomainId",
      label: "Överordnat produktområde",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Produktomrade"],
      helpText: "Valfritt moderområde."
    },
    {
      fieldName: "ownerTeamId",
      label: "Ägarteam",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Primärt team i området."
    },
    {
      fieldName: "domainOwnerPersonId",
      label: "Områdesarkitekt / Domänägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Ansvarig för målarkitektur i domänen."
    },
    {
      fieldName: "cloudDomainTag",
      label: "Molntagg",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Maskinläsbar domäntagg (t.ex. domain:payments)."
    },
    {
      fieldName: "costCenter",
      label: "Kostnadsställe",
      section: "Bedömning och klassificering",
      valueType: "string",
      helpText: "Ekonomiskt kostnadsställe."
    },
    ...PROVENANCE_FIELDS
  ],
  Information: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "parentInformationId",
      label: "Överordnad informationsdomän",
      section: "Grunddata",
      valueType: "reference",
      referenceTypes: ["Information"],
      helpText: "Möjliggör Informationsdomän -> Informationsmängd."
    },
    {
      fieldName: "domain",
      label: "Informationsdomän",
      section: "Grunddata",
      valueType: "string",
      helpText: "Sakområdesdomän för informationen."
    },
    {
      fieldName: "dataOwnerPersonId",
      label: "Informationsägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Personligt ansvarig informationsägare."
    },
    {
      fieldName: "retentionRequirement",
      label: "Gallringskrav",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Lagringstid och gallringsregel."
    },
    {
      fieldName: "dataResidency",
      label: "Datalokalisering",
      section: "Livscykel och drift",
      valueType: "enum",
      options: makeOptions(["EU_EEA", "ThirdCountry"], {
        EU_EEA: "Inom EU/EES",
        ThirdCountry: "Tredjeland"
      }),
      helpText: "Geografisk lagringsrestriktion."
    },
    {
      fieldName: "security",
      label: "Säkerhetsklassning",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: SECURITY_OPTIONS,
      helpText: "Informationsobjekt äger direkt säkerhetsklassning som ärvs av tekniska objekt."
    },
    {
      fieldName: "confidentiality",
      label: "Konfidentialitet (K1–K4)",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: CONF_OPTIONS,
      helpText: "K-nivå."
    },
    {
      fieldName: "integrity",
      label: "Riktighet (R1–R4)",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: INTEG_OPTIONS,
      helpText: "R-nivå."
    },
    {
      fieldName: "availability",
      label: "Tillgänglighet (T1–T4)",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: AVAIL_OPTIONS,
      helpText: "T-nivå."
    },
    {
      fieldName: "gdpr",
      label: "Personuppgifter (GDPR)",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Om informationen innehåller personuppgifter."
    },
    {
      fieldName: "article9Sensitive",
      label: "Känsliga PII (Art. 9)",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Särskilda kategorier av personuppgifter."
    },
    {
      fieldName: "nis2Scope",
      label: "NIS2-omfattning",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Samhällsviktig informationsmängd under NIS2."
    },
    {
      fieldName: "hasFreeTextFields",
      label: "Fritextfält",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Om informationsmängden innehåller ostrukturerade fritextfält med PII-risk."
    },
    {
      fieldName: "encryptionAtRest",
      label: "Kryptering i vila",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Krav på kryptering av lagrad information (at rest)."
    },
    {
      fieldName: "encryptionInTransit",
      label: "Kryptering under överföring",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Krav på kryptering vid transport (in transit)."
    },
    {
      fieldName: "auditLoggingRequired",
      label: "Revisionsloggning krävs",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Om åtkomst och ändring kräver spårbar revisionsloggning."
    },
    ...PROVENANCE_FIELDS
  ],
  Integration: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "protocol",
      label: "Protokoll",
      section: "Grunddata",
      valueType: "string",
      helpText: "Överföringsprotokoll (HTTPS, gRPC, Kafka m.fl.)."
    },
    {
      fieldName: "integrationType",
      label: "Integrationstyp",
      section: "Grunddata",
      valueType: "string",
      helpText: "REST API, Kafka Topic, SFTP m.fl."
    },
    {
      fieldName: "integrationPattern",
      label: "Integrationsmönster",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Sync_REST_API, Event_Driven eller Batch_File."
    },
    {
      fieldName: "ownerTeamId",
      label: "Ansvarigt team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Team som förvaltar integrationsflödet."
    },
    {
      fieldName: "tempo",
      label: "Förändringstempo (τ månader)",
      section: "Livscykel och drift",
      valueType: "number",
      helpText: "Integrationskontraktets förändringstakt."
    },
    {
      fieldName: "couplingFactor",
      label: "Kopplingsgrad (K)",
      section: "Bedömning och klassificering",
      valueType: "number",
      helpText: "Koppling mellan 0.1 och 1.0."
    },
    ...PROVENANCE_FIELDS
  ],
  Produkt: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "productCategory",
      label: "Produktkategori",
      section: "Grunddata",
      valueType: "string",
      helpText: "Kommersiell kategori."
    },
    {
      fieldName: "vendorId",
      label: "Leverantör",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Leverantor"],
      helpText: "Utgivande och avtalad leverantör."
    },
    {
      fieldName: "ownerTeamId",
      label: "Förvaltande team",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Team"],
      helpText: "Internt avtals- eller produktansvarigt team."
    },
    {
      fieldName: "slaAvailability",
      label: "Avtalad SLA",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Avtalad tillgänglighet (t.ex. 99.9%)."
    },
    {
      fieldName: "licenseModel",
      label: "Licensmodell",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Licensiering och debiteringssätt."
    },
    {
      fieldName: "contractUrl",
      label: "Avtals-URL",
      section: "Livscykel och drift",
      valueType: "string",
      helpText: "Länk till avtal eller produktspecifikation."
    },
    {
      fieldName: "isCandidate",
      label: "Utredningskandidat",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Markerar ej beslutad kandidat före upphandling."
    },
    {
      fieldName: "architectureState",
      label: "Arkitekturläge",
      section: "Livscykel och drift",
      valueType: "enum",
      options: ARCH_STATE_OPTIONS,
      helpText: "Nuläge (AsIs), övergång (Transition) eller målbild (Target) för förmågerealiserande produkt."
    },
    {
      fieldName: "portfolioAction",
      label: "TIME-åtgärd",
      section: "Livscykel och drift",
      valueType: "enum",
      options: TIME_ACTION_OPTIONS,
      helpText: "Portföljbeslut enligt TIME när produkten realiserar en förmåga direkt."
    },
    {
      fieldName: "criticality",
      label: "Verksamhetskritikalitet",
      section: "Bedömning och klassificering",
      valueType: "enum",
      options: CRITICALITY_OPTIONS,
      helpText: "Produktens kritikalitet för verksamheten."
    },
    {
      fieldName: "actionManualOverride",
      label: "Manuell TIME-överstyrning",
      section: "Livscykel och drift",
      valueType: "boolean",
      readOnlyInBulk: true,
      helpText: "Markerar manuell överstyrning av TIME-åtgärden."
    },
    {
      fieldName: "stateManualOverride",
      label: "Manuell State-överstyrning",
      section: "Livscykel och drift",
      valueType: "boolean",
      readOnlyInBulk: true,
      helpText: "Markerar manuell överstyrning av arkitekturläget."
    },
    {
      fieldName: "lifecycleOverrideReason",
      label: "Motivering för livscykelöverstyrning",
      section: "Livscykel och drift",
      valueType: "string",
      readOnlyInBulk: true,
      helpText: "Motivering vid manuell livscykelöverstyrning."
    },
    ...PROVENANCE_FIELDS
  ],
  Leverantor: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "legalName",
      label: "Juridiskt namn",
      section: "Grunddata",
      valueType: "string",
      helpText: "Officiellt registrerat bolagsnamn."
    },
    {
      fieldName: "vendorDomain",
      label: "Webbdomän (vendorDomain)",
      section: "Grunddata",
      valueType: "string",
      helpText: "Normaliserad webbdomän (t.ex. vendor.example.org)."
    },
    {
      fieldName: "organisationType",
      label: "Organisationstyp",
      section: "Ägarskap och kontext",
      valueType: "enum",
      options: ORG_TYPE_OPTIONS,
      helpText: "Typ av juridisk part."
    },
    {
      fieldName: "countryOfOrigin",
      label: "Hemvistland",
      section: "Ägarskap och kontext",
      valueType: "string",
      helpText: "Registreringsland."
    },
    {
      fieldName: "parentVendorId",
      label: "Moderbolag / Koncern",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Leverantor"],
      helpText: "Överordnad koncernleverantör."
    },
    {
      fieldName: "infraOwnerId",
      label: "Infrastrukturägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Leverantor"],
      helpText: "Underliggande plattforms-/molnleverantör."
    },
    {
      fieldName: "dpaSigned",
      label: "PUB-avtal tecknat",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Om personuppgiftsbiträdesavtal är tecknat."
    },
    {
      fieldName: "nis2Audited",
      label: "NIS2-granskad",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Om leverantören genomgått NIS2-granskning."
    },
    {
      fieldName: "isCandidate",
      label: "Utredningskandidat",
      section: "Bedömning och klassificering",
      valueType: "boolean",
      helpText: "Markerar kandidat under utredning."
    },
    ...PROVENANCE_FIELDS
  ],
  Team: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "teamType",
      label: "Teamtyp (Team Topologies)",
      section: "Grunddata",
      valueType: "enum",
      options: makeOptions(["Stream-aligned", "Platform", "Enabling", "Complicated-subsystem"], {
        "Stream-aligned": "Värdeströmsorienterat (Stream-aligned)",
        Platform: "Plattformsteam (Platform)",
        Enabling: "Stödjande (Enabling)",
        "Complicated-subsystem": "Komplext delsystem"
      }),
      helpText: "Teamets arbetsform och ansvarstyp."
    },
    {
      fieldName: "department",
      label: "Avdelning",
      section: "Ägarskap och kontext",
      valueType: "string",
      helpText: "Organisatorisk enhet."
    },
    {
      fieldName: "costCenter",
      label: "Kostnadsställe",
      section: "Ägarskap och kontext",
      valueType: "string",
      helpText: "Ekonomisk enhet."
    },
    {
      fieldName: "leadPersonId",
      label: "Team Lead",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Ansvarig teamledare."
    },
    {
      fieldName: "productOwnerId",
      label: "Produktägare",
      section: "Ägarskap och kontext",
      valueType: "reference",
      referenceTypes: ["Person"],
      helpText: "Ansvarig produktägare."
    },
    ...PROVENANCE_FIELDS
  ],
  Person: [
    ...BASE_IDENTITY_FIELDS,
    {
      fieldName: "roleTitle",
      label: "Roll / Titel",
      section: "Grunddata",
      valueType: "string",
      helpText: "Organisatorisk styrningsroll (ex. Domänägare, Informationsägare)."
    },
    {
      fieldName: "email",
      label: "E-postadress",
      section: "Ägarskap och kontext",
      valueType: "string",
      helpText: "Kontaktadress."
    },
    {
      fieldName: "employmentType",
      label: "Anställningsform",
      section: "Ägarskap och kontext",
      valueType: "enum",
      options: makeOptions(["Anställd", "Konsult", "Partner"], {
        Anställd: "Anställd",
        Konsult: "Konsult",
        Partner: "Partner"
      }),
      helpText: "Organisatorisk anknytning."
    },
    ...PROVENANCE_FIELDS
  ]
};

export function getFieldCatalogForType(objectType: EAObjectType): FieldCatalogEntry[] {
  return [...CATALOG_BY_TYPE[objectType]];
}

export function getFieldCatalogEntry(
  objectType: EAObjectType,
  fieldName: string
): FieldCatalogEntry | undefined {
  return CATALOG_BY_TYPE[objectType].find(entry => entry.fieldName === fieldName);
}

/**
 * Kontrollerar samtliga tre former av tomhet:
 * 1) null / undefined
 * 2) tom eller enbart whitespace-sträng
 * 3) tom array [] (eller array utan ifyllda poster)
 * OBS: false och 0 räknas som ifyllda värden!
 */
export function isFieldValueEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim().length === 0;
  if (Array.isArray(value)) {
    return value.length === 0 || value.every(item => isFieldValueEmpty(item));
  }
  return false;
}

export function formatFieldDisplayValue(
  entry: FieldCatalogEntry | undefined,
  rawValue: unknown,
  resolvedRefName?: string
): string {
  if (isFieldValueEmpty(rawValue)) return "Ej bedömt";
  if (resolvedRefName) return resolvedRefName;
  if (typeof rawValue === "boolean") return rawValue ? "Ja" : "Nej";
  if (Array.isArray(rawValue)) {
    return rawValue
      .map(item => {
        const s = String(item);
        const match = entry?.options?.find(o => o.value === s);
        return match ? match.label : s;
      })
      .join(", ");
  }
  const str = String(rawValue);
  const match = entry?.options?.find(o => o.value === str);
  return match ? match.label : str;
}
