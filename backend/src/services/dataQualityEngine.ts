import crypto from "crypto";
import type { PlannedMastershipTransitionDto } from "../../../shared";
import {
  isCandidateEANode,
  isDomainScopedEANode,
  resolveInformationTreeEffectiveSecurity,
  resolveVendorDomain,
  type ComponentBreakdownHygieneDto,
  type DataQualityCategoryDto,
  type EAEdge,
  type EANode,
  type EANodeByType,
  type EANodeDraft,
  type EANodeFieldName,
  type EAObjectType,
  type InformationHierarchyNodeDto,
  type InformationHierarchyReportDto,
  type InformationTriStateFlagName,
  type KnownQualityExceptionDto,
  type PlaceholderOwnerAnomalyDto,
  type QualityExceptionDto,
  type TechnicalRelationReviewDto,
  type TrustProfileDto
} from "../types/coreTypes";
import { SEAL_FRESHNESS_DAYS } from "./sealEngine";

export type QualityCategory = DataQualityCategoryDto;

export interface ObjectFieldContract {
  fieldName: EANodeFieldName;
  label: string;
  isMust: boolean;
  description: string;
  requiresTechnicalControl?: boolean;
  isTrustField?: boolean;
}

export interface ObjectTypeContractSpec {
  objectType: EAObjectType;
  displayName: string;
  zone: string;
  cardinalityNotes: string[];
  fields: ObjectFieldContract[];
  examplePayload: EANodeDraft;
}

export interface KnownExceptionRule {
  id: string;
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  reason: string;
  scopeDescription: string;
  acceptedBy: string;
  acceptedAt: string;
}

export interface FieldCoverageDto {
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  isMust: boolean;
  totalEligible: number;
  filledValid: number;
  unknownCount: number;
  missingCount: number;
  placeholderCount: number;
  distinctValuesCount: number;
  dominantValue?: string;
  coveragePct: number;
  objectsNeededFor50Pct: number;
  category: QualityCategory;
  missingObjectIds: string[];
  missingObjectNames: string[];
}

export type PlaceholderOwnerAnomaly = PlaceholderOwnerAnomalyDto;

const PLACEHOLDER_TOKENS = new Set([
  "tbd",
  "todo",
  "okänd",
  "okant",
  "unknown",
  "placeholder",
  "platshållare",
  "platshallare",
  "ej utpekad",
  "ej tilldelad",
  "none",
  "n/a",
  "-"
]);

const EXPLICIT_UNKNOWN_TOKENS = new Set([
  "unknown",
  "undefined",
  "okänt",
  "okant",
  "unspecified"
]);

const OWNER_FIELDS = new Set([
  "ownerTeamId",
  "accessOwnerTeamId",
  "domainOwnerPersonId",
  "businessOwnerPersonId",
  "dataOwnerPersonId",
  "systemOwnerPersonId",
  "developedByTeamId",
  "operatedByTeamId",
  "ownerPersonId",
  "approvedByPersonId"
]);

const PROVENANCE_CONTRACT_FIELDS: ObjectFieldContract[] = [
  {
    fieldName: "sourceOfTruth",
    label: "Auktoritativ källa",
    isMust: false,
    isTrustField: true,
    description: "Källsystem som äger uppgiften (APM | CMDB | Pipeline | Import | Discovery | Manual)"
  },
  {
    fieldName: "sourceRef",
    label: "Källreferens",
    isMust: false,
    isTrustField: true,
    description: "URL eller referens till auktoritativ källa (även extern Trust Center-URL för SaaS)"
  },
  {
    fieldName: "lastVerifiedAt",
    label: "Senast verifierad",
    isMust: false,
    isTrustField: true,
    description: "ISO-8601-tidpunkt då objektets uppgifter senast bekräftades"
  },
  {
    fieldName: "evidenceLevel",
    label: "Evidensnivå",
    isMust: false,
    isTrustField: true,
    description: "Observed | Declared | Inferred"
  },
  {
    fieldName: "confidence",
    label: "Tillitsgrad (0–100)",
    isMust: false,
    isTrustField: true,
    description: "Procentuell tillit (< 50 flaggas som låg tillit)"
  }
];

export const DEFAULT_KNOWN_QUALITY_EXCEPTIONS: readonly KnownExceptionRule[] = [
  {
    id: "exc-app-commercial-product",
    objectType: "Applikation",
    fieldName: "commercialProductId",
    label: "Kommersiell produkt",
    reason: "Gäller enbart 0..1-licensierade COTS-/SaaS-applikationer — egenutvecklade lösningar saknar kommersiell produktkoppling.",
    scopeDescription: "Egenutvecklade applikationer (deliveryModel != SaaS/PurchasedOnPrem)",
    acceptedBy: "Arkitekturstyrning (ADR 0025)",
    acceptedAt: "2026-12-27"
  },
  {
    id: "exc-app-decision-ref",
    objectType: "Applikation",
    fieldName: "decisionRef",
    label: "Beslutsreferens",
    reason: "Stabilt förvaltade As-Is-applikationer utan pågående transition kräver inget aktivt förändringsbeslut.",
    scopeDescription: "Applikationer med workState = NoChange",
    acceptedBy: "Portföljstyrning",
    acceptedAt: "2026-12-27"
  },
  {
    id: "exc-domain-cloud-tag",
    objectType: "Produktomrade",
    fieldName: "cloudDomainTag",
    label: "Molntagg",
    reason: "Verksamhetsdomäner utan automatiserad infrastruktur-taggning kan lämna molntagg tom tills CMDB-synk aktiveras.",
    scopeDescription: "Organisatoriska produktområden utan infrastrukturresurser",
    acceptedBy: "Plattformsarkitektur",
    acceptedAt: "2026-12-27"
  }
];

export const OBJECT_TYPE_CONTRACTS: Record<EAObjectType, ObjectTypeContractSpec> = {
  Produktomrade: {
    objectType: "Produktomrade",
    displayName: "Produktområde (Domän)",
    zone: "Zon 1 (Affär & Domänstyrning)",
    cardinalityNotes: [
      "0..1 parentDomainId (stöder moder-/underområden A8-02)",
      "1..1 ownerTeamId och domainOwnerPersonId (Områdesarkitekt)"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Kanoniskt områdesnamn" },
      { fieldName: "description", label: "Beskrivning", isMust: true, description: "Domänavgränsning och ansvar" },
      { fieldName: "ownerTeamId", label: "Ägarteam", isMust: true, description: "Primärt team i området" },
      { fieldName: "domainOwnerPersonId", label: "Områdesarkitekt", isMust: true, description: "Ansvarig för målarkitektur" },
      { fieldName: "cloudDomainTag", label: "Molntagg", isMust: false, description: "Maskinspårbar tagg (domain:...)" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "dom-payments",
      type: "Produktomrade",
      name: "Betalning & Fakturering",
      description: "Ansvarar för betalningsclearing, fakturering och kundreskontra.",
      ownerTeamId: "team-1",
      domainOwnerPersonId: "person-3",
      cloudDomainTag: "domain:payments-billing",
      costCenter: "CC-1020"
    }
  },
  Formaga: {
    objectType: "Formaga",
    displayName: "Förmåga (L1–LN)",
    zone: "Zon 1 (Affär & Förmågekarta)",
    cardinalityNotes: [
      "Godtyckligt träd-djup 1..N via parentId / CHILD_OF (täckning och risk ärvs uppåt LN → L1)",
      "Separerar perspektiv Business (VF) vs Platform (ITP) samt stöder unika koder och omappade workshopfynd",
      "Realiseras direkt av Applikation, Service, Komponent och/eller Produkt via REALISES (0..N)"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Verksamhets- eller plattformsförmågans namn" },
      { fieldName: "level", label: "Nivå (1–N)", isMust: true, description: "Dynamisk hierarkinivå i förmågekartan" },
      { fieldName: "criticality", label: "Verksamhetskritikalitet", isMust: true, description: "Low | Medium | High | Critical" },
      { fieldName: "perspective", label: "Perspektiv", isMust: false, description: "Business (VF) | Platform (ITP)" },
      { fieldName: "code", label: "Förmågekod", isMust: false, description: "Unik domänkod (t.ex. VF-1.2 eller ITP-04)" },
      { fieldName: "capabilityCategory", label: "Förmågekategori", isMust: false, description: "Core | Supporting | Management" },
      { fieldName: "isDraft", label: "Utkast", isMust: false, description: "Markerar utkast före fastställd karta" },
      { fieldName: "maturityNote", label: "Mognadsnotering", isMust: false, description: "Motivering och gap-anteckning" },
      { fieldName: "downtimeImpactPerHourSek", label: "Avbrottskonsekvens (SEK/h)", isMust: false, description: "Affärskostnad vid avbrott" },
      { fieldName: "maturityNow", label: "Mognad nuläge (1–5)", isMust: false, description: "Nuvarande förmågemognad" },
      { fieldName: "maturityTarget", label: "Mognad målbild (1–5)", isMust: false, description: "Önskad målmognad" }
    ],
    examplePayload: {
      id: "cap-sepa-clearing",
      type: "Formaga",
      name: "SEPA / ISO 20022 Betalningsclearing",
      description: "Förmåga att cleara realtidsbetalningar enligt ISO 20022.",
      code: "VF-02.1.1",
      perspective: "Business",
      capabilityCategory: "Core",
      level: 3,
      parentId: "cap-11",
      strategicType: "Differentiating",
      criticality: "Critical",
      downtimeImpactPerHourSek: 500000,
      maturityNow: 3,
      maturityTarget: 5,
      domainId: "dom-1"
    }
  },
  Applikation: {
    objectType: "Applikation",
    displayName: "Applikation",
    zone: "Zon 2 (Exekveringstreklövern)",
    cardinalityNotes: [
      "0..1 domainId -> Produktområde (obligatorisk om ej intentionallyCrossDomain=true)",
      "1..N REALISES -> Förmåga (varje applikation bör ha kartlagt verksamhetssyfte)",
      "0..N EXPOSES_SERVICE / CONSUMES_SERVICE -> Service, 0..N COMPOSED_OF / DEPENDS_ON -> Komponent (undantag SaaS med technicalControl=None)"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Applikationsnamn" },
      { fieldName: "applicationType", label: "Applikationstyp", isMust: true, description: "API | Worker | Frontend | Batch | Function | ContainerApp | Desktop | Other" },
      { fieldName: "ownerTeamId", label: "Ägande team", isMust: true, description: "Förvaltande team (ej platshållare)" },
      { fieldName: "domainId", label: "Produktområde", isMust: true, description: "Tillhörande produktområde" },
      { fieldName: "architectureState", label: "Arkitekturläge", isMust: true, description: "AsIs | Transition | Target" },
      { fieldName: "operationalState", label: "Driftstatus", isMust: true, description: "Active | Inactive | Closed" },
      { fieldName: "workState", label: "Förändringsstatus", isMust: true, description: "NoChange | Planned | InProgress | Blocked" },
      { fieldName: "portfolioAction", label: "TIME-åtgärd", isMust: true, description: "Invest | Tolerate | Migrate | Eliminate" },
      { fieldName: "criticality", label: "Kritikalitet", isMust: true, description: "Low | Medium | High | Critical" },
      { fieldName: "tempo", label: "Förändringstempo τ (mån)", isMust: true, description: "Styr skjuvningsberäkning" },
      {
        fieldName: "techDebt",
        label: "Teknisk skuld",
        isMust: false,
        requiresTechnicalControl: true,
        description: "Low | Medium | High | Critical (ej för SaaS med technicalControl=None)"
      },
      {
        fieldName: "developedByTeamId",
        label: "Utvecklande team",
        isMust: false,
        requiresTechnicalControl: true,
        description: "Team som utvecklar intern applikation (ej för SaaS/None)"
      },
      {
        fieldName: "operatedByTeamId",
        label: "Driftande team",
        isMust: false,
        requiresTechnicalControl: true,
        description: "Team som driftar intern applikation (ej för SaaS/None)"
      },
      { fieldName: "annualTcoSek", label: "Årlig TCO (SEK)", isMust: false, description: "Drifts- och förvaltningskostnad" },
      { fieldName: "entraAppIds", label: "Entra App Registrations", isMust: false, description: "Lista av gemena Entra appId för SSO" },
      { fieldName: "accessOwnerTeamId", label: "Åtkomstägare", isMust: false, description: "Team som styr behörighet/policyer" },
      { fieldName: "technicalControl", label: "Teknisk kontroll", isMust: false, description: "Full | Shared | ConfigurationOrIntegration | None" },
      { fieldName: "deliveryModel", label: "Leveransmodell", isMust: false, description: "SaaS | CustomBuilt | PurchasedOnPrem | PaaSBased" },
      { fieldName: "commercialProductId", label: "Kommersiell produkt", isMust: false, description: "Valfri 0..1-licenskoppling mot Produkt" },
      { fieldName: "decisionRef", label: "Beslutsreferens", isMust: false, description: "Referens till formellt arkitekturbeslut" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "app-payment-gateway",
      type: "Applikation",
      name: "Payment Broker Gateway",
      description: "Självständigt driftsatt betalningsgateway.",
      ownerTeamId: "team-1",
      accessOwnerTeamId: "team-5",
      domainId: "dom-1",
      architectureState: "AsIs",
      portfolioAction: "Invest",
      operationalState: "Active",
      lifecycleState: "Live",
      workState: "NoChange",
      criticality: "Critical",
      techDebt: "Medium",
      tempo: 3,
      annualTcoSek: 1420000,
      deliveryModel: "PaaSBased",
      deployModel: "ContainerApp",
      technicalControl: "Full",
      technicalVisibility: "Full",
      entraAppIds: ["00000000-1111-4000-a000-000000000201"],
      sourceOfTruth: "APM",
      evidenceLevel: "Declared",
      confidence: 90
    }
  },
  Service: {
    objectType: "Service",
    displayName: "Service (Tjänstekontrakt / Glidlager)",
    zone: "Zon 2 (Exekveringstreklövern)",
    cardinalityNotes: [
      "1..1 exposedByAppId / EXPOSES_SERVICE från exponerande Applikation",
      "1..N CONSUMES_SERVICE från konsumerande Applikationer (fungerar som glidlager)"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Tjänstekontraktets namn" },
      { fieldName: "serviceType", label: "Kontraktstyp", isMust: true, description: "REST_API | gRPC | GraphQL | EventTopic | SOAP | BatchQueue" },
      { fieldName: "contractRef", label: "Kontraktsreferens", isMust: true, description: "URI till OpenAPI/Protobuf/AsyncAPI" },
      { fieldName: "ownerTeamId", label: "Ägande team", isMust: true, description: "Ansvarigt team" },
      { fieldName: "tempo", label: "Kontraktstempo τ (mån)", isMust: true, description: "Versioneringscykel för glidlagret" },
      { fieldName: "domainId", label: "Produktområde", isMust: false, description: "Produktområde (kan härledas ur exponerande app)" },
      { fieldName: "sloClass", label: "SLO-klass", isMust: false, description: "Gold | Silver | Bronze | Undefined" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "srv-payment-clearing-v1",
      type: "Service",
      name: "Payment Clearing gRPC Contract",
      description: "Bakåtkompatibelt gRPC-glidlager för clearing.",
      serviceType: "gRPC",
      contractRef: "proto://payments.clearing.v1",
      exposedByAppId: "app-2",
      ownerTeamId: "team-1",
      domainId: "dom-1",
      tempo: 12,
      targetAvailabilitySlo: "99.99%"
    }
  },
  Komponent: {
    objectType: "Komponent",
    displayName: "Komponent (Logisk återanvändbar styrningsbyggsten)",
    zone: "Zon 2 (Exekveringstreklövern)",
    cardinalityNotes: [
      "Logisk styrningsbyggsten som kopplas via COMPOSED_OF eller DEPENDS_ON från Applikation/Service",
      "Kopplas till exakta Komponentversioner för 24-månaders EOL-horisont"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Komponentens namn" },
      { fieldName: "componentType", label: "Komponenttyp", isMust: true, description: "Language | Runtime | FrameworkLibrary | Tool | PlatformService | ProductModule | Other" },
      { fieldName: "ownerTeamId", label: "Ägande team", isMust: true, description: "Plattforms-/förvaltningsteam" },
      { fieldName: "eolProductSlug", label: "EOL-slug", isMust: false, description: "Produktnyckel i endoflife.date (t.ex. postgresql)" },
      { fieldName: "tempo", label: "Plattformstempo τ (mån)", isMust: true, description: "Uppgraderingstakt i månader" },
      { fieldName: "techRadarStatus", label: "Teknikradar", isMust: false, description: "Adopt | Trial | Assess | Hold" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "comp-postgres-cluster",
      type: "Komponent",
      name: "PostgreSQL Relationsdatabas",
      description: "Logisk plattformsbyggsten för relationsdatabas.",
      componentType: "PlatformService",
      eolProductSlug: "postgresql",
      version: "16.2",
      trackLifecycle: true,
      intentionallyCrossDomain: true,
      ownerTeamId: "team-6",
      tempo: 12
    }
  },
  Integration: {
    objectType: "Integration",
    displayName: "Integration",
    zone: "Zon 2 (Flöden & Mellanled)",
    cardinalityNotes: [
      "Kan traversera ordnade tekniska mellanled (viaComponentIds: API-gateway, broker)"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Integrationsflödets namn" },
      { fieldName: "protocol", label: "Protokoll", isMust: true, description: "HTTPS | gRPC | Kafka | SFTP | JDBC" },
      { fieldName: "integrationPattern", label: "Integrationsmönster", isMust: false, description: "Sync_REST_API | Event_Driven | Batch_File" }
    ],
    examplePayload: {
      id: "int-portal-payments",
      type: "Integration",
      name: "Kundportal → Payment Gateway",
      description: "Synkront betalningsanrop via API-gateway.",
      protocol: "HTTPS",
      integrationPattern: "Sync_REST_API",
      implementedIn: "BackendService",
      viaComponentIds: ["comp-1"]
    }
  },
  Produkt: {
    objectType: "Produkt",
    displayName: "Kommersiell Produkt",
    zone: "Zon 2 (Licens & Upphandling)",
    cardinalityNotes: ["1..1 vendorId -> Leverantör; isCandidate=true isolerar utredningskandidater före beslut"],
    fields: [
      { fieldName: "name", label: "Produktnamn", isMust: true, description: "Kommersiell produkt" },
      { fieldName: "vendorId", label: "Leverantör", isMust: true, description: "Kopplad Leverantör" },
      { fieldName: "licenseModel", label: "Licensmodell", isMust: false, description: "Named_User_Seats | Consumption_Usage | Enterprise_Flat" }
    ],
    examplePayload: {
      id: "prod-okta-workforce",
      type: "Produkt",
      name: "Okta Workforce Identity",
      description: "Kommersiell SaaS-licens för IAM.",
      vendorId: "vendor-3",
      productCategory: "SaaS_Application",
      licenseModel: "Named_User_Seats",
      slaAvailability: "99.99%"
    }
  },
  Information: {
    objectType: "Information",
    displayName: "Informationsdomän / Informationsmängd",
    zone: "Zon 3 (Data, Masterskap & GDPR)",
    cardinalityNotes: [
      "Stöder hierarki via parentInformationId (Informationsdomän → Informationsmängd) med säkerhetshärledning längs trädet",
      "Känslighetsflaggor använder trevärdeslogik: true | false | null (ej bedömt, maskeras aldrig som false)",
      "Kvalificeras med Skapar (Master) / Läser / Ändrar på kopplingar från Applikation/Service"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Informationsdomänens namn" },
      { fieldName: "confidentiality", label: "Konfidentialitet (K1–K4)", isMust: true, description: "Styr high-water-mark" },
      { fieldName: "gdpr", label: "Personuppgifter (GDPR)", isMust: true, description: "true | false | null (ej bedömt)" },
      { fieldName: "parentInformationId", label: "Överordnad informationsdomän", isMust: false, description: "0..1-pekar till överordnad Information" },
      { fieldName: "dataOwnerPersonId", label: "Informationsägare", isMust: false, description: "Utpekad informationsägare" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "info-customer-ledger",
      type: "Information",
      name: "Kundreskontra & Betalningshistorik",
      description: "Auktoritär reskontradata och fakturaposter.",
      confidentiality: "K3",
      integrity: "R4",
      availability: "T3",
      gdpr: true,
      dataOwnerPersonId: "person-3",
      dataResidency: "EU_EEA"
    }
  },
  Team: {
    objectType: "Team",
    displayName: "Team",
    zone: "Zon 1 (Organisation & Förvaltning)",
    cardinalityNotes: ["Kopplas till sitt primära Produktområde via BELONGS_TO_DOMAIN"],
    fields: [
      { fieldName: "name", label: "Teamnamn", isMust: true, description: "Teamets namn" },
      { fieldName: "teamType", label: "Teamtyp", isMust: true, description: "Stream-aligned | Platform | Enabling | Complicated-subsystem" },
      { fieldName: "leadPersonId", label: "Teamkontakt / Produktägare", isMust: false, description: "Ansvarig kontaktperson" }
    ],
    examplePayload: {
      id: "team-billing-hub",
      type: "Team",
      name: "Team Billing Hub",
      description: "Stream-aligned team för betalning och faktura.",
      teamType: "Stream-aligned",
      slackChannel: "#team-billing",
      costCenter: "CC-1020",
      leadPersonId: "person-3",
      externalIds: { entraGroup: "grp-entra-team-1" }
    }
  },
  Leverantor: {
    objectType: "Leverantor",
    displayName: "Leverantör / Motpart",
    zone: "Zon 2 (Kontrakt, Koncern & Molnberoende)",
    cardinalityNotes: [
      "parentVendorId modellerar koncernkedja; infraOwnerId modellerar underliggande moln-/hostingägare"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Organisationens visningsnamn" },
      { fieldName: "organisationType", label: "Motpartstyp", isMust: true, description: "Leverantor | Myndighet | Partner | Kund" },
      { fieldName: "vendorDomain", label: "Webbdomän", isMust: false, description: "Normaliserad domän utan www (t.ex. stripe.com)" },
      { fieldName: "legalName", label: "Juridiskt namn", isMust: false, description: "Registrerat bolagsnamn" }
    ],
    examplePayload: {
      id: "vendor-stripe",
      type: "Leverantor",
      name: "Stripe Billing Cloud",
      legalName: "Stripe Payments Europe Limited",
      vendorDomain: "stripe.com",
      description: "Betalnings- och faktureringsleverantör.",
      organisationType: "Leverantor",
      countryOfOrigin: "Irland",
      orgNumber: "IE-513174",
      infraOwnerId: "vendor-5",
      dpaSigned: true
    }
  },
  Person: {
    objectType: "Person",
    displayName: "Person",
    zone: "Zon 1 (Roller & Granskare)",
    cardinalityNotes: ["Bär arkitekt-, ägar- och oberoende P23/P25-granskarroller"],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "För- och efternamn" },
      { fieldName: "roleTitle", label: "Rolltitel", isMust: false, description: "Befattning" },
      { fieldName: "email", label: "E-post", isMust: false, description: "Kontaktadress" }
    ],
    examplePayload: {
      id: "person-ciso",
      type: "Person",
      name: "Alex Exempel",
      description: "CISO och oberoende granskare.",
      roleTitle: "CISO",
      email: "alex.ciso@example.org",
      employmentType: "Anställd"
    }
  },
  Process: {
    objectType: "Process",
    displayName: "Process (Värdeflöde)",
    zone: "Zon 1 (Verksamhet & Värdeflöden)",
    cardinalityNotes: [
      "Konceptuell affärsprocess / värdeflöde (uttryckligen ej BPMN)",
      "Kopplas mot Förmåga, Information och Treklövern"
    ],
    fields: [
      { fieldName: "name", label: "Processnamn", isMust: true, description: "Processens namn" },
      { fieldName: "processCategory", label: "Processkategori", isMust: true, description: "Core | Supporting | Management" },
      { fieldName: "domainId", label: "Produktområde", isMust: true, description: "Tillhörande produktområde" },
      { fieldName: "ownerPersonId", label: "Processägare", isMust: false, description: "Utpekad processägare" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "proc-order-to-cash",
      type: "Process",
      name: "Order-to-Cash",
      description: "Konceptuellt värdeflöde från kundorder till betalning.",
      code: "PROC-01",
      processCategory: "Core",
      domainId: "dom-1",
      ownerPersonId: "person-3"
    }
  },
  Avvikelse: {
    objectType: "Avvikelse",
    displayName: "Avvikelse (Arkitektur-/Säkerhetsdispens)",
    zone: "Zon 3 (Styrning & Riskacceptans)",
    cardinalityNotes: [
      "Tidsbegränsad dispens från arkitekturprincip eller säkerhetskrav",
      "Kopplas mot påverkade objekt (APPLIES_TO) och beslut (decisionId)"
    ],
    fields: [
      { fieldName: "name", label: "Titel", isMust: true, description: "Kort sammanfattning av dispensen" },
      { fieldName: "exceptionDomain", label: "Domän", isMust: true, description: "Architecture | Security" },
      { fieldName: "severity", label: "Allvarlighetsgrad", isMust: true, description: "Low | Medium | High | Critical" },
      { fieldName: "status", label: "Status", isMust: true, description: "Open | InProgress | Resolved | AcceptedRisk" },
      { fieldName: "ownerTeamId", label: "Ansvarigt team", isMust: true, description: "Team som ansvarar för åtgärd" },
      { fieldName: "affectedObjectIds", label: "Påverkade objekt", isMust: true, description: "Minst ett påverkat objekt via affectedObjectIds eller APPLIES_TO" },
      { fieldName: "expiresAt", label: "Utgångsdatum", isMust: false, description: "YYYY-MM-DD" },
      ...PROVENANCE_CONTRACT_FIELDS
    ],
    examplePayload: {
      id: "avv-legacy-batch",
      type: "Avvikelse",
      name: "Tillfällig dispens från krypterad batchkö",
      description: "Accepterad risk under pågående avveckling.",
      code: "AVV-2026-01",
      exceptionDomain: "Security",
      severity: "High",
      status: "AcceptedRisk",
      expiresAt: "2027-06-30",
      ownerTeamId: "team-3",
      approvedByPersonId: "person-0"
    }
  }
};

function readNodeProperty(node: EANode, fieldName: string): unknown {
  return new Map<string, unknown>(Object.entries(node)).get(fieldName);
}

export function isPlaceholderString(val: unknown): boolean {
  if (typeof val !== "string") return false;
  const norm = val.trim().toLowerCase();
  if (!norm) return true;
  if (PLACEHOLDER_TOKENS.has(norm)) return true;
  return norm.includes("placeholder") || norm.includes("platshållare") || norm === "okänd ägare";
}

export function isExplicitUnknownValue(val: unknown, fieldName: string): boolean {
  if (OWNER_FIELDS.has(fieldName)) return false;
  if (typeof val !== "string") return false;
  return EXPLICIT_UNKNOWN_TOKENS.has(val.trim().toLowerCase());
}

export function isFieldValueValid(
  node: EANode,
  fieldName: string,
  teamMap: Map<string, EANode>
): { valid: boolean; isPlaceholder: boolean; isExplicitUnknown?: boolean; normalizedDisplay?: string } {
  const raw =
    node.type === "Leverantor" && fieldName === "vendorDomain"
      ? resolveVendorDomain(node)
      : readNodeProperty(node, fieldName);
  if (raw === undefined || raw === null) {
    return { valid: false, isPlaceholder: false, isExplicitUnknown: false };
  }

  if (Array.isArray(raw)) {
    if (raw.length === 0) return { valid: false, isPlaceholder: false, isExplicitUnknown: false };
    return { valid: true, isPlaceholder: false, isExplicitUnknown: false, normalizedDisplay: raw.join(", ") };
  }

  if (typeof raw === "boolean") {
    return { valid: true, isPlaceholder: false, isExplicitUnknown: false, normalizedDisplay: String(raw) };
  }

  if (typeof raw === "number") {
    if (Number.isNaN(raw)) return { valid: false, isPlaceholder: false, isExplicitUnknown: false };
    return { valid: true, isPlaceholder: false, isExplicitUnknown: false, normalizedDisplay: String(raw) };
  }

  const str = String(raw).trim();
  if (!str) return { valid: false, isPlaceholder: false, isExplicitUnknown: false };

  if (OWNER_FIELDS.has(fieldName)) {
    if (isPlaceholderString(str)) {
      return { valid: false, isPlaceholder: true, isExplicitUnknown: false, normalizedDisplay: str };
    }
    const referencedTeam = teamMap.get(str);
    if (referencedTeam && isPlaceholderString(referencedTeam.name)) {
      return {
        valid: false,
        isPlaceholder: true,
        isExplicitUnknown: false,
        normalizedDisplay: referencedTeam.name
      };
    }
  } else if (isExplicitUnknownValue(str, fieldName)) {
    return { valid: false, isPlaceholder: false, isExplicitUnknown: true, normalizedDisplay: str };
  }

  return { valid: true, isPlaceholder: false, isExplicitUnknown: false, normalizedDisplay: str };
}

function isNodeEligibleForField(node: EANode, fieldContract?: ObjectFieldContract, fieldName?: string): boolean {
  if (isCandidateEANode(node)) return false;
  if (fieldName === "domainId" && "intentionallyCrossDomain" in node && node.intentionallyCrossDomain) return false;
  if (fieldContract?.requiresTechnicalControl && node.type === "Applikation" && node.technicalControl === "None") {
    return false;
  }
  return true;
}

export function measureFieldCoverage(
  nodes: EANode[],
  edges: EAEdge[],
  objectType: EAObjectType,
  fieldName: string,
  hasDependentQuestion = false,
  knownExceptions: readonly KnownExceptionRule[] = DEFAULT_KNOWN_QUALITY_EXCEPTIONS,
  objectExceptions: readonly QualityExceptionDto[] = []
): FieldCoverageDto {
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));
  const contract = OBJECT_TYPE_CONTRACTS[objectType];
  const fieldContract = contract?.fields.find(f => f.fieldName === fieldName);
  const isMust = Boolean(fieldContract?.isMust);
  const isTrustField = Boolean(fieldContract?.isTrustField);
  const label = fieldContract?.label || fieldName;
  const domainExceptionIds =
    fieldName === "domainId"
      ? new Set(
          objectExceptions
            .filter(exc => exc.exceptionScope === "MissingDomainLink")
            .map(exc => exc.objectId)
        )
      : new Set<string>();

  const eligible = nodes.filter(
    n => n.type === objectType && isNodeEligibleForField(n, fieldContract, fieldName)
  );

  let filledValid = 0;
  let unknownCount = 0;
  let placeholderCount = 0;
  const valueCounts = new Map<string, number>();
  const missingObjectIds: string[] = [];
  const missingObjectNames: string[] = [];

  for (const n of eligible) {
    if (fieldName === "domainId") {
      if (domainExceptionIds.has(n.id)) {
        continue;
      }
      if (!isDomainScopedEANode(n) || !n.domainId) {
        const domEdge = edges.find(e => e.sourceId === n.id && e.type === "BELONGS_TO_DOMAIN");
        if (domEdge) {
          filledValid++;
          valueCounts.set(domEdge.targetId, (valueCounts.get(domEdge.targetId) || 0) + 1);
          continue;
        }
      }
    }

    if (fieldName === "affectedObjectIds" && n.type === "Avvikelse") {
      const hasEdgeTargets = edges.some(e => e.sourceId === n.id && e.type === "APPLIES_TO");
      const hasPropTargets = Array.isArray(n.affectedObjectIds) && n.affectedObjectIds.length > 0;
      if (hasPropTargets || hasEdgeTargets) {
        filledValid++;
        const key = hasPropTargets ? n.affectedObjectIds!.join(", ") : "APPLIES_TO";
        valueCounts.set(key, (valueCounts.get(key) || 0) + 1);
        continue;
      }
    }

    const check = isFieldValueValid(n, fieldName, teamMap);
    if (check.isExplicitUnknown) {
      unknownCount++;
      continue;
    }

    if (check.valid) {
      filledValid++;
      const key = check.normalizedDisplay || "set";
      valueCounts.set(key, (valueCounts.get(key) || 0) + 1);
    } else {
      if (check.isPlaceholder) placeholderCount++;
      missingObjectIds.push(n.id);
      missingObjectNames.push(n.name);
    }
  }

  const totalEligible = eligible.length;
  const missingCount = missingObjectIds.length;
  const coveragePct = totalEligible === 0 ? 100 : Math.round((1000 * filledValid) / totalEligible) / 10;
  const targetCountFor50 = Math.ceil(totalEligible * 0.5);
  const objectsNeededFor50Pct = Math.max(0, targetCountFor50 - filledValid);

  let dominantValue: string | undefined;
  let dominantCount = 0;
  for (const [val, cnt] of valueCounts.entries()) {
    if (cnt > dominantCount) {
      dominantCount = cnt;
      dominantValue = val;
    }
  }

  const matchesKnownException = knownExceptions.some(
    exc => exc.objectType === objectType && exc.fieldName === fieldName
  );

  let category: QualityCategory = "Ok";
  if (isMust && missingCount > 0) {
    category = "Kontraktsbrott";
  } else if (matchesKnownException && missingCount > 0) {
    category = "Kända undantag";
  } else if (hasDependentQuestion && coveragePct < 50 && (missingCount > 0 || filledValid === 0)) {
    category = "Beslutsunderlag";
  } else if ((isTrustField && missingCount > 0) || placeholderCount > 0) {
    category = "Tillit";
  } else if (
    totalEligible >= 3 &&
    missingCount === 0 &&
    unknownCount === 0 &&
    filledValid === totalEligible &&
    valueCounts.size === 1 &&
    fieldName !== "level"
  ) {
    category = "Intetsägande";
  }

  return {
    objectType,
    fieldName,
    label,
    isMust,
    totalEligible,
    filledValid,
    unknownCount,
    missingCount,
    placeholderCount,
    distinctValuesCount: valueCounts.size,
    dominantValue,
    coveragePct,
    objectsNeededFor50Pct,
    category,
    missingObjectIds,
    missingObjectNames
  };
}

export function detectPlaceholderOwners(nodes: EANode[]): PlaceholderOwnerAnomaly[] {
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));
  const anomalies: PlaceholderOwnerAnomaly[] = [];

  for (const n of nodes) {
    if (isCandidateEANode(n)) continue;
    for (const field of OWNER_FIELDS) {
      const raw = readNodeProperty(n, field);
      if (raw === undefined || raw === null || raw === "") continue;
      const check = isFieldValueValid(n, field, teamMap);
      if (check.isPlaceholder) {
        anomalies.push({
          objectId: n.id,
          objectName: n.name,
          objectType: n.type,
          fieldName: field,
          rawValue: String(raw),
          reason: `Platshållarvärde '${check.normalizedDisplay || raw}' ger skenägarskap och räknas som saknad ägare.`
        });
      }
    }
  }
  return anomalies;
}

export function computeTrustProfileByObjectType(
  nodes: EANode[],
  refDate: Date = new Date()
): TrustProfileDto[] {
  const types: EAObjectType[] = ["Applikation", "Service", "Komponent", "Information", "Produktomrade"];
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));
  const refMs = refDate.getTime();

  return types.map(t => {
    const list = nodes.filter(n => n.type === t && !isCandidateEANode(n));
    let missingSourceOfTruth = 0;
    let missingSourceRef = 0;
    let missingLastVerifiedAt = 0;
    let staleVerificationCount = 0;
    let lowConfidenceCount = 0;
    let missingConfidenceCount = 0;
    let inferredCount = 0;
    let placeholderOwnerCount = 0;
    let noOwnerCount = 0;
    let staleConfirmation = 0;
    let unconfirmed = 0;

    for (const n of list) {
      const ownerField = t === "Information" ? "dataOwnerPersonId" : "ownerTeamId";
      const ownerCheck = isFieldValueValid(n, ownerField, teamMap);
      if (ownerCheck.isPlaceholder) placeholderOwnerCount++;
      else if (!ownerCheck.valid) noOwnerCount++;

      if (!n.sourceOfTruth) missingSourceOfTruth++;
      if (!n.sourceRef || !String(n.sourceRef).trim()) missingSourceRef++;

      if (!n.lastVerifiedAt || !String(n.lastVerifiedAt).trim()) {
        missingLastVerifiedAt++;
      } else {
        const parsedMs = new Date(n.lastVerifiedAt).getTime();
        if (Number.isNaN(parsedMs)) {
          missingLastVerifiedAt++;
        } else if ((refMs - parsedMs) / 86400000 > SEAL_FRESHNESS_DAYS) {
          staleVerificationCount++;
        }
      }

      if (n.confidence === undefined || n.confidence === null || Number.isNaN(n.confidence)) {
        missingConfidenceCount++;
      } else if (n.confidence < 50) {
        lowConfidenceCount++;
      }

      if (n.evidenceLevel === "Inferred") {
        inferredCount++;
      }

      if (!n.confirmedAt) {
        unconfirmed++;
      } else {
        const days = (refMs - new Date(n.confirmedAt).getTime()) / 86400000;
        if (days > SEAL_FRESHNESS_DAYS) staleConfirmation++;
      }
    }

    return {
      objectType: t,
      displayName: OBJECT_TYPE_CONTRACTS[t].displayName,
      total: list.length,
      missingSourceOfTruth,
      missingSourceRef,
      missingLastVerifiedAt,
      staleVerificationCount,
      lowConfidenceCount,
      missingConfidenceCount,
      inferredCount,
      placeholderOwnerCount,
      noOwnerCount,
      withoutOwner: noOwnerCount,
      placeholderOwner: placeholderOwnerCount,
      unconfirmed,
      staleConfirmation
    };
  });
}

function computeRelationFingerprintLocal(objectId: string, edges: readonly EAEdge[]): string {
  const tuples = new Set<string>();
  for (const e of edges) {
    if (e.sourceId === objectId) tuples.add(`OUT:${e.type}:${e.targetId}`);
    if (e.targetId === objectId) tuples.add(`IN:${e.type}:${e.sourceId}`);
  }
  const canonical = Array.from(tuples).sort((a, b) => a.localeCompare(b, "en")).join("\n");
  return crypto.createHash("sha256").update(`trefoil-rel-v1\n${canonical}`, "utf8").digest("hex");
}

export function evaluateComponentBreakdownHygiene(
  nodes: readonly EANode[],
  edges: readonly EAEdge[],
  relationReviews: readonly TechnicalRelationReviewDto[] = [],
  objectExceptions: readonly QualityExceptionDto[] = []
): ComponentBreakdownHygieneDto {
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const reviewMap = new Map(relationReviews.map(r => [r.objectId, r]));
  const componentExceptionIds = new Set(
    objectExceptions
      .filter(exc => exc.exceptionScope === "MissingComponentLink")
      .map(exc => exc.objectId)
  );
  const apps = nodes.filter(
    (n): n is EANodeByType<"Applikation"> => n.type === "Applikation" && !isCandidateEANode(n)
  );

  let exemptSaasOrReviewedCount = 0;
  const missingBreakdownIds: string[] = [];
  const missingBreakdownNames: string[] = [];

  for (const app of apps) {
    const hasComponentEdge = edges.some(e => {
      if (e.sourceId !== app.id) return false;
      if (e.type !== "COMPOSED_OF" && e.type !== "DEPENDS_ON") return false;
      return nodeMap.get(e.targetId)?.type === "Komponent";
    });
    if (hasComponentEdge) continue;

    if (componentExceptionIds.has(app.id)) {
      exemptSaasOrReviewedCount++;
      continue;
    }

    if (app.deliveryModel === "SaaS" && app.technicalControl === "None") {
      exemptSaasOrReviewedCount++;
      continue;
    }

    const savedReview = reviewMap.get(app.id);
    if (savedReview && savedReview.fingerprint === computeRelationFingerprintLocal(app.id, edges)) {
      exemptSaasOrReviewedCount++;
      continue;
    }

    missingBreakdownIds.push(app.id);
    missingBreakdownNames.push(app.name);
  }

  return {
    totalTechnicalApps: apps.length,
    exemptSaasOrReviewedCount,
    missingBreakdownIds,
    missingBreakdownNames
  };
}

const SCOPE_FIELD_META: Record<
  QualityExceptionDto["exceptionScope"],
  { fieldName: string; label: string }
> = {
  MissingInformationLink: {
    fieldName: "derivedSecurity",
    label: "Avsaknad av informationskoppling (säkerhet förblir Ej bedömt)"
  },
  MissingComponentLink: {
    fieldName: "componentBreakdown",
    label: "Avsaknad av komponentnedbrytning"
  },
  MissingCapabilityLink: {
    fieldName: "REALISES",
    label: "Avsaknad av förmågekoppling"
  },
  MissingDomainLink: {
    fieldName: "domainId",
    label: "Avsaknad av produktområde"
  }
};

export function evaluateKnownQualityExceptions(
  measurements: readonly FieldCoverageDto[],
  rules: readonly KnownExceptionRule[] = DEFAULT_KNOWN_QUALITY_EXCEPTIONS,
  objectExceptions: readonly QualityExceptionDto[] = [],
  nodes: readonly EANode[] = []
): KnownQualityExceptionDto[] {
  const out: KnownQualityExceptionDto[] = [];
  for (const rule of rules) {
    const measurement = measurements.find(
      m => m.objectType === rule.objectType && m.fieldName === rule.fieldName
    );
    if (!measurement || measurement.missingCount === 0) continue;
    out.push({
      id: rule.id,
      objectType: rule.objectType,
      fieldName: rule.fieldName,
      label: rule.label,
      reason: rule.reason,
      scopeDescription: rule.scopeDescription,
      acceptedBy: rule.acceptedBy,
      acceptedAt: rule.acceptedAt,
      affectedCount: measurement.missingCount,
      totalEligible: measurement.totalEligible
    });
  }

  const grouped = new Map<string, QualityExceptionDto[]>();
  for (const exc of objectExceptions) {
    const key = `${exc.objectType}::${exc.exceptionScope}`;
    const list = grouped.get(key) ?? [];
    list.push(exc);
    grouped.set(key, list);
  }

  for (const [key, list] of grouped.entries()) {
    const [rawType, rawScope] = key.split("::");
    const objectType = rawType as EAObjectType;
    const scope = rawScope as QualityExceptionDto["exceptionScope"];
    const meta = SCOPE_FIELD_META[scope];
    const totalEligible = nodes.filter(n => n.type === objectType && !isCandidateEANode(n)).length || list.length;
    const latest = list[0];
    const uniqueReasons = Array.from(new Set(list.map(x => x.reason))).slice(0, 2);
    out.push({
      id: `qexc-group-${objectType}-${scope}`,
      objectType,
      fieldName: meta.fieldName,
      label: meta.label,
      reason: uniqueReasons.join(" • "),
      scopeDescription: `${list.length} objekt med registrerat kvalitetsundantag (${scope})`,
      acceptedBy: latest.registeredBy,
      acceptedAt: latest.registeredAt.slice(0, 10),
      affectedCount: list.length,
      totalEligible
    });
  }

  return out;
}

export function listObjectContractTemplates() {
  return Object.values(OBJECT_TYPE_CONTRACTS);
}

export function getObjectContractTemplate(objectType: string): ObjectTypeContractSpec | undefined {
  const key = Object.keys(OBJECT_TYPE_CONTRACTS).find(
    k => k.toLowerCase() === String(objectType || "").toLowerCase()
  ) as EAObjectType | undefined;
  return key ? OBJECT_TYPE_CONTRACTS[key] : undefined;
}

const INFO_TRI_STATE_FLAGS: readonly InformationTriStateFlagName[] = [
  "gdpr",
  "article9Sensitive",
  "nis2Scope",
  "hasFreeTextFields",
  "encryptionAtRest",
  "encryptionInTransit",
  "auditLoggingRequired"
];

/**
 * Bygger komplett Information-hierarki (Informationsdomän -> Informationsmängd) med
 * effektiv skyddsklassning längs hela trädet och trevärdesstatus (true | false | null = ej bedömt).
 */
export function buildInformationHierarchyReport(
  nodes: readonly EANode[],
  edges: readonly EAEdge[],
  refDate: Date = new Date(),
  plannedTransitions: readonly PlannedMastershipTransitionDto[] = []
): InformationHierarchyReportDto & { nodes: InformationHierarchyNodeDto[] } {
  const infoNodes = nodes.filter((n): n is EANodeByType<"Information"> => n.type === "Information");
  const infoById = new Map(infoNodes.map(n => [n.id, n]));
  const transitionsByInfoId = new Map<string, PlannedMastershipTransitionDto[]>();
  for (const tr of plannedTransitions) {
    const arr = transitionsByInfoId.get(tr.informationId) ?? [];
    arr.push(tr);
    transitionsByInfoId.set(tr.informationId, arr);
  }

  const parentById = new Map<string, string>();
  const registerParent = (childId: string, parentId: string | undefined): void => {
    if (!parentId || childId === parentId || !infoById.has(childId) || !infoById.has(parentId)) return;
    if (!parentById.has(childId)) parentById.set(childId, parentId);
  };

  for (const inf of infoNodes) registerParent(inf.id, inf.parentInformationId);
  for (const e of edges) {
    if (e.type === "CHILD_OF") registerParent(e.sourceId, e.targetId);
    else if (e.type === "PARENT_OF") registerParent(e.targetId, e.sourceId);
  }

  const dtoById = new Map<string, InformationHierarchyNodeDto>();
  let unassessedTriStateCount = 0;
  let nodesWithUnassessedFlagsCount = 0;
  let maxDepth = 0;

  for (const inf of infoNodes) {
    let level = 1;
    let currParent = parentById.get(inf.id);
    const visited = new Set<string>([inf.id]);
    while (currParent && !visited.has(currParent) && infoById.has(currParent)) {
      visited.add(currParent);
      level += 1;
      currParent = parentById.get(currParent);
    }
    if (level > maxDepth) maxDepth = level;

    const infRecord = inf as unknown as Record<string, unknown>;
    const triStateFlags = {} as Record<InformationTriStateFlagName, boolean | null>;
    const unassessedTriStateFlags: InformationTriStateFlagName[] = [];

    for (const flag of INFO_TRI_STATE_FLAGS) {
      const raw = infRecord[flag];
      const val = typeof raw === "boolean" ? raw : null;
      triStateFlags[flag] = val;
      if (val === null) {
        unassessedTriStateFlags.push(flag);
      }
    }

    if (unassessedTriStateFlags.length > 0) {
      nodesWithUnassessedFlagsCount += 1;
      unassessedTriStateCount += unassessedTriStateFlags.length;
    }

    const eff = resolveInformationTreeEffectiveSecurity(inf.id, nodes, edges);
    dtoById.set(inf.id, {
      id: inf.id,
      name: inf.name,
      description: inf.description || "",
      parentInformationId: parentById.get(inf.id) ?? null,
      level,
      domain: inf.domain ?? null,
      ownSecurity: inf.security ?? null,
      ownConfidentiality: inf.confidentiality ?? null,
      effectiveSecurity: eff.effectiveSecurity,
      effectiveConfidentiality: eff.effectiveConfidentiality,
      effectiveGdpr: eff.handlesGdpr,
      effectiveArticle9: eff.hasArticle9,
      triStateFlags,
      unassessedTriStateFlags,
      plannedMastershipTransitions: transitionsByInfoId.get(inf.id) ?? [],
      children: []
    });
  }

  const flatNodes = Array.from(dtoById.values()).sort(
    (a, b) => a.level - b.level || a.name.localeCompare(b.name, "sv")
  );
  const roots: InformationHierarchyNodeDto[] = [];
  for (const dto of flatNodes) {
    const parentDto = dto.parentInformationId ? dtoById.get(dto.parentInformationId) : undefined;
    if (parentDto) parentDto.children.push(dto);
    else roots.push(dto);
  }

  return {
    generatedAt: refDate.toISOString(),
    totalNodes: flatNodes.length,
    rootCount: roots.length,
    maxDepth,
    unassessedTriStateCount,
    nodesWithUnassessedFlagsCount,
    plannedMastershipTransitionCount: plannedTransitions.length,
    roots,
    flatNodes,
    nodes: flatNodes
  };
}
