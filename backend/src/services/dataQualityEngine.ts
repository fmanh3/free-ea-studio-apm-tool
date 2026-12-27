import { EAObjectType, EANode, EAEdge, resolveVendorDomain } from "../types/coreTypes";
import { SEAL_FRESHNESS_DAYS } from "./sealEngine";

export type QualityCategory =
  | "Kontraktsbrott"
  | "Beslutsunderlag"
  | "Tillit"
  | "Intetsägande"
  | "Ok";

export interface ObjectFieldContract {
  fieldName: keyof EANode;
  label: string;
  isMust: boolean;
  description: string;
}

export interface ObjectTypeContractSpec {
  objectType: EAObjectType;
  displayName: string;
  zone: string;
  cardinalityNotes: string[];
  fields: ObjectFieldContract[];
  examplePayload: Partial<EANode>;
}

export interface FieldCoverageDto {
  objectType: EAObjectType;
  fieldName: string;
  label: string;
  isMust: boolean;
  totalEligible: number;
  filledValid: number;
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

export interface PlaceholderOwnerAnomaly {
  objectId: string;
  objectName: string;
  objectType: string;
  fieldName: string;
  rawValue: string;
  reason: string;
}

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

const OWNER_FIELDS = new Set([
  "ownerTeamId",
  "accessOwnerTeamId",
  "domainOwnerPersonId",
  "businessOwnerPersonId",
  "dataOwnerPersonId",
  "systemOwnerPersonId"
]);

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
      { fieldName: "cloudDomainTag", label: "Molntagg", isMust: false, description: "Maskinspårbar tagg (domain:...)" }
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
    displayName: "Förmåga (L1–L3)",
    zone: "Zon 1 (Affär & Förmågekarta)",
    cardinalityNotes: [
      "Nivå L1–L3 via parentId / CHILD_OF (täckning och risk ärvs uppåt L3 → L1)",
      "Realiseras direkt av Applikation och/eller Service via REALISES (0..N)"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Verksamhetsförmågans namn" },
      { fieldName: "level", label: "Nivå (1–3)", isMust: true, description: "Hierarkinivå i förmågekartan" },
      { fieldName: "criticality", label: "Verksamhetskritikalitet", isMust: true, description: "Low | Medium | High | Critical" },
      { fieldName: "downtimeImpactPerHourSek", label: "Avbrottskonsekvens (SEK/h)", isMust: false, description: "Affärskostnad vid avbrott" },
      { fieldName: "maturityNow", label: "Mognad nuläge (1–5)", isMust: false, description: "Nuvarande förmågemognad" },
      { fieldName: "maturityTarget", label: "Mognad målbild (1–5)", isMust: false, description: "Önskad målmognad" }
    ],
    examplePayload: {
      id: "cap-sepa-clearing",
      type: "Formaga",
      name: "SEPA / ISO 20022 Betalningsclearing",
      description: "Förmåga att cleara realtidsbetalningar enligt ISO 20022.",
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
      "0..N EXPOSES_SERVICE / CONSUMES_SERVICE -> Service, 0..N DEPENDS_ON -> Komponent"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Applikationsnamn" },
      { fieldName: "ownerTeamId", label: "Ägande team", isMust: true, description: "Förvaltande team (ej platshållare)" },
      { fieldName: "domainId", label: "Produktområde", isMust: true, description: "Tillhörande produktområde" },
      { fieldName: "portfolioAction", label: "TIME-åtgärd", isMust: true, description: "Invest | Tolerate | Migrate | Eliminate" },
      { fieldName: "architectureState", label: "Arkitekturläge", isMust: true, description: "AsIs | Transition | Target" },
      { fieldName: "criticality", label: "Kritikalitet", isMust: true, description: "Low | Medium | High | Critical" },
      { fieldName: "tempo", label: "Förändringstempo τ (mån)", isMust: true, description: "Styr skjuvningsberäkning" },
      { fieldName: "techDebt", label: "Teknisk skuld", isMust: false, description: "Low | Medium | High | Critical" },
      { fieldName: "annualTcoSek", label: "Årlig TCO (SEK)", isMust: false, description: "Drifts- och förvaltningskostnad" },
      { fieldName: "entraAppIds", label: "Entra App Registrations", isMust: false, description: "Lista av gemena Entra appId för SSO" },
      { fieldName: "accessOwnerTeamId", label: "Åtkomstägare", isMust: false, description: "Team som styr behörighet/policyer" },
      { fieldName: "technicalControl", label: "Teknisk kontroll", isMust: false, description: "Full | Shared | ConfigurationOrIntegration | None" }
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
      { fieldName: "domainId", label: "Produktområde", isMust: false, description: "Produktområde (kan härledas ur exponerande app)" }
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
      { fieldName: "tempo", label: "Plattformstempo τ (mån)", isMust: true, description: "Uppgraderingstakt i månader" }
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
    displayName: "Informationsdomän",
    zone: "Zon 3 (Data, Masterskap & GDPR)",
    cardinalityNotes: [
      "Kvalificeras med Skapar (Master) / Läser / Ändrar på kopplingar från Applikation/Service"
    ],
    fields: [
      { fieldName: "name", label: "Namn", isMust: true, description: "Informationsdomänens namn" },
      { fieldName: "confidentiality", label: "Konfidentialitet (K1–K4)", isMust: true, description: "Styr high-water-mark" },
      { fieldName: "gdpr", label: "Personuppgifter (GDPR)", isMust: true, description: "true | false" },
      { fieldName: "dataOwnerPersonId", label: "Informationsägare", isMust: false, description: "Utpekad informationsägare" }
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
  }
};

export function isPlaceholderString(val: unknown): boolean {
  if (typeof val !== "string") return false;
  const norm = val.trim().toLowerCase();
  if (!norm) return true;
  if (PLACEHOLDER_TOKENS.has(norm)) return true;
  return norm.includes("placeholder") || norm.includes("platshållare") || norm === "okänd ägare";
}

export function isFieldValueValid(
  node: EANode,
  fieldName: string,
  teamMap: Map<string, EANode>
): { valid: boolean; isPlaceholder: boolean; normalizedDisplay?: string } {
  const raw =
    node.type === "Leverantor" && fieldName === "vendorDomain"
      ? resolveVendorDomain(node)
      : (node as unknown as Record<string, unknown>)[fieldName];
  if (raw === undefined || raw === null) return { valid: false, isPlaceholder: false };

  if (Array.isArray(raw)) {
    if (raw.length === 0) return { valid: false, isPlaceholder: false };
    return { valid: true, isPlaceholder: false, normalizedDisplay: raw.join(", ") };
  }

  if (typeof raw === "boolean") {
    return { valid: true, isPlaceholder: false, normalizedDisplay: String(raw) };
  }

  if (typeof raw === "number") {
    if (Number.isNaN(raw)) return { valid: false, isPlaceholder: false };
    return { valid: true, isPlaceholder: false, normalizedDisplay: String(raw) };
  }

  const str = String(raw).trim();
  if (!str) return { valid: false, isPlaceholder: false };

  if (OWNER_FIELDS.has(fieldName)) {
    if (isPlaceholderString(str)) {
      return { valid: false, isPlaceholder: true, normalizedDisplay: str };
    }
    const referencedTeam = teamMap.get(str);
    if (referencedTeam && isPlaceholderString(referencedTeam.name)) {
      return { valid: false, isPlaceholder: true, normalizedDisplay: referencedTeam.name };
    }
  }

  return { valid: true, isPlaceholder: false, normalizedDisplay: str };
}

export function measureFieldCoverage(
  nodes: EANode[],
  edges: EAEdge[],
  objectType: EAObjectType,
  fieldName: string,
  hasDependentQuestion = false
): FieldCoverageDto {
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));
  const contract = OBJECT_TYPE_CONTRACTS[objectType];
  const fieldContract = contract?.fields.find(f => f.fieldName === fieldName);
  const isMust = Boolean(fieldContract?.isMust);
  const label = fieldContract?.label || fieldName;

  // Exclude unpromoted candidates from production quality denominator; exclude intentionallyCrossDomain on domainId!
  const eligible = nodes.filter(n => {
    if (n.type !== objectType) return false;
    if (n.isCandidate) return false;
    if (fieldName === "domainId" && n.intentionallyCrossDomain) return false;
    return true;
  });

  let filledValid = 0;
  let placeholderCount = 0;
  const valueCounts = new Map<string, number>();
  const missingObjectIds: string[] = [];
  const missingObjectNames: string[] = [];

  for (const n of eligible) {
    // Special resolution for domainId: allow BELONGS_TO_DOMAIN edge or exposedByAppId inheritance on Service
    if (fieldName === "domainId" && !n.domainId) {
      const domEdge = edges.find(e => e.sourceId === n.id && e.type === "BELONGS_TO_DOMAIN");
      if (domEdge) {
        filledValid++;
        valueCounts.set(domEdge.targetId, (valueCounts.get(domEdge.targetId) || 0) + 1);
        continue;
      }
    }

    const check = isFieldValueValid(n, fieldName, teamMap);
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

  let category: QualityCategory = "Ok";
  if (isMust && filledValid < totalEligible) {
    category = "Kontraktsbrott";
  } else if (hasDependentQuestion && coveragePct < 50) {
    category = "Beslutsunderlag";
  } else if (totalEligible >= 3 && filledValid === totalEligible && valueCounts.size === 1 && fieldName !== "level") {
    category = "Intetsägande";
  }

  return {
    objectType,
    fieldName,
    label,
    isMust,
    totalEligible,
    filledValid,
    missingCount: totalEligible - filledValid,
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
    if (n.isCandidate) continue;
    for (const field of OWNER_FIELDS) {
      const raw = (n as unknown as Record<string, unknown>)[field];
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

export function computeTrustProfileByObjectType(nodes: EANode[], refDate: Date = new Date()) {
  const types: EAObjectType[] = ["Applikation", "Service", "Komponent", "Information", "Produktomrade"];
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t]));

  return types.map(t => {
    const list = nodes.filter(n => n.type === t && !n.isCandidate);
    let withoutOwner = 0;
    let placeholderOwner = 0;
    let staleConfirmation = 0;
    let unconfirmed = 0;

    for (const n of list) {
      const ownerField = t === "Information" ? "dataOwnerPersonId" : "ownerTeamId";
      const check = isFieldValueValid(n, ownerField, teamMap);
      if (check.isPlaceholder) placeholderOwner++;
      else if (!check.valid) withoutOwner++;

      if (!n.confirmedAt) {
        unconfirmed++;
      } else {
        const days = (refDate.getTime() - new Date(n.confirmedAt).getTime()) / 86400000;
        if (days > SEAL_FRESHNESS_DAYS) staleConfirmation++;
      }
    }

    return {
      objectType: t,
      displayName: OBJECT_TYPE_CONTRACTS[t].displayName,
      total: list.length,
      withoutOwner,
      placeholderOwner,
      unconfirmed,
      staleConfirmation
    };
  });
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
