import {
  isCandidateEANode,
  type DataQualityReportDto,
  type EAEdge,
  type EANode,
  type EAObjectType,
  type FieldLeverageEntryDto,
  type PriorityActionClassDto,
  type PriorityActionDto,
  type QualityExceptionDto,
  type TechnicalRelationReviewDto
} from "../types/coreTypes";
import {
  buildInformationHierarchyReport,
  computeTrustProfileByObjectType,
  DEFAULT_KNOWN_QUALITY_EXCEPTIONS,
  detectPlaceholderOwners,
  evaluateComponentBreakdownHygiene,
  evaluateKnownQualityExceptions,
  FieldCoverageDto,
  listObjectContractTemplates,
  measureFieldCoverage,
  OBJECT_TYPE_CONTRACTS
} from "./dataQualityEngine";

export const TACKNINGSGRANS_BESVARAS = 50.0;

export type QuestionStatus =
  | "Besvaras"
  | "Delvis"
  | "Blockerad"
  | "Inte byggd"
  | "Utanför modellen";

export interface QuestionThemeDef {
  id: string;
  name: string;
  guidingQuestion: string;
}

export interface PersonaDef {
  id: string;
  name: string;
}

export type QuestionAnswerSpec =
  | {
      kind: "Vy";
      targetTab: string;
      subTab?: string;
      description: string;
      apiEndpoint: string;
    }
  | {
      kind: "ViaExplorer";
      objectType: EAObjectType;
      guidance: string;
      apiEndpoint: string;
    }
  | {
      kind: "InteByggd";
      missingWhat: string;
    }
  | {
      kind: "UtanforModellen";
      rationale: string;
    };

export interface QuestionCatalogEntry {
  id: string;
  themeId: string;
  text: string;
  personas: string[];
  answer: QuestionAnswerSpec;
  dependency?: { objectType: EAObjectType; fieldName: string };
}

export const QUESTION_THEMES: QuestionThemeDef[] = [
  { id: "T1", name: "Livscykel och portfölj", guidingQuestion: "Vad ska vi göra med det här?" },
  { id: "T2", name: "Beroenden, skjuvning och spridning", guidingQuestion: "Vad går sönder om jag rör det?" },
  { id: "T3", name: "Förmåga, konsolidering och affärsvärde", guidingQuestion: "Vad stödjer det, och behövs det?" },
  { id: "T4", name: "Information, masterskap och GDPR", guidingQuestion: "Vilken data, hur känslig, vem är master?" },
  { id: "T5", name: "Ägarskap, produktområden, TCO och SSO", guidingQuestion: "Vem ska jag prata med och hur styrs åtkomst?" },
  { id: "T6", name: "Initiativ, upphandling, belägg och jämförelse", guidingQuestion: "Vad har vi beslutat, och på vilka belägg?" },
  { id: "T7", name: "Underlagets kvalitet och datakontrakt", guidingQuestion: "Kan jag lita på det jag ser?" },
  { id: "T8", name: "Visuell modellering och arkitekturlinser", guidingQuestion: "Hur hänger mål- och transitionsarkitekturen ihop visuellt?" }
];

export const QUESTION_PERSONAS: PersonaDef[] = [
  { id: "A1", name: "Chefsarkitekt" },
  { id: "A2", name: "Säkerhetsansvarig" },
  { id: "A3", name: "Informationsarkitekt" },
  { id: "A4", name: "Verksamhetsarkitekt" },
  { id: "A5", name: "Produktledning" },
  { id: "A6", name: "Drift och förvaltning" },
  { id: "A7", name: "Utvecklare och plattformsteam" },
  { id: "A8", name: "Områdesarkitekt" }
];

export const QUESTION_CATALOG: QuestionCatalogEntry[] = [
  // ---- T1 Livscykel och portfölj ----
  {
    id: "A1-02",
    themeId: "T1",
    text: "Är detta en strategisk, tolererad eller utfasningskandidat (TIME)?",
    personas: ["A1", "A5", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "lifecycle",
      description: "Livscykel- och TIME-portföljvyn grupperar applikationer efter Invest/Tolerate/Migrate/Eliminate.",
      apiEndpoint: "/api/graph/nodes?type=Applikation"
    },
    dependency: { objectType: "Applikation", fieldName: "portfolioAction" }
  },
  {
    id: "A1-13",
    themeId: "T1",
    text: "Vilka applikationer har hög teknisk skuld och stödjer förmågor med hög verksamhetskritikalitet?",
    personas: ["A1", "A4"],
    answer: {
      kind: "Vy",
      targetTab: "lifecycle",
      description: "Korsställer teknisk skuld mot förmågans verksamhetskritikalitet och SEK/h-avbrottskonsekvens.",
      apiEndpoint: "/api/capabilities/coverage"
    },
    dependency: { objectType: "Applikation", fieldName: "techDebt" }
  },
  {
    id: "A1-15",
    themeId: "T1",
    text: "Vilka applikationer har en fastställd avvecklingshorisont (decommissionTargetYear)?",
    personas: ["A1", "A5"],
    answer: {
      kind: "Vy",
      targetTab: "replacement",
      description: "Ersättnings- och avvecklingskandidater med målår och TCO-besparing.",
      apiEndpoint: "/api/portfolio/replacements"
    },
    // Avsiktligt valt fält med 0% i grundseed så att registret demonstrerar beräknad Blockerad + Frågehävstång!
    dependency: { objectType: "Applikation", fieldName: "decommissionTargetYear" }
  },
  {
    id: "A1-16",
    themeId: "T1",
    text: "Var ger modernisering störst arkitektonisk och ekonomisk effekt?",
    personas: ["A1", "A5"],
    answer: {
      kind: "Vy",
      targetTab: "seams",
      description: "Kombinerar polymorf skjuvningskraft (S = K·Δτ) med TCO-besparing i ersättningsanalysen.",
      apiEndpoint: "/api/seams"
    },
    dependency: { objectType: "Applikation", fieldName: "tempo" }
  },
  {
    id: "A5-08",
    themeId: "T1",
    text: "När ska utfasningsapplikationer vara avvecklade enligt målår?",
    personas: ["A5", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "replacement",
      description: "Visar planerat avvecklingsår och ersättande målsystem.",
      apiEndpoint: "/api/portfolio/replacements"
    },
    dependency: { objectType: "Applikation", fieldName: "decommissionTargetYear" }
  },
  {
    id: "EOL-24M",
    themeId: "T1",
    text: "Vilka styrande komponentversioner når End-of-Life inom 24 månader eller har TIME-konflikt?",
    personas: ["A1", "A6", "A7"],
    answer: {
      kind: "Vy",
      targetTab: "obsolescence",
      description: "24-månaders kvartalshorisont kopplad till endoflife.date och manifestskannern (#120).",
      apiEndpoint: "/api/lifecycle/horizon"
    },
    dependency: { objectType: "Komponent", fieldName: "eolProductSlug" }
  },

  // ---- T2 Beroenden, skjuvning och spridning ----
  {
    id: "SÖM-01",
    themeId: "T2",
    text: "Vilka arkitektursömmar överskrider skjuvningsbudgeten (S > 0.35) över Applikation, Service och Komponent?",
    personas: ["A1", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "seams",
      description: "Polymorf Shearing Layers-motor med fyra strukturella arkitekturdrag.",
      apiEndpoint: "/api/seams"
    },
    dependency: { objectType: "Applikation", fieldName: "tempo" }
  },
  {
    id: "A2-07",
    themeId: "T2",
    text: "Hur stor är spridningsrisken (blast radius) vid en incident i en applikation eller komponent?",
    personas: ["A2", "A1", "A6", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "blast_radius",
      description: "Beroendetraversering 1–3 hopp med beräknad affärsexponering i SEK/timme.",
      apiEndpoint: "/api/graph/blast-radius/app-0"
    }
  },
  {
    id: "A2-11",
    themeId: "T2",
    text: "Vilka applikationer har verifierad SBOM-artefakt för sårbarhetskorrelation och omvärldsradar?",
    personas: ["A2", "A7"],
    answer: {
      kind: "Vy",
      targetTab: "stewardship",
      subTab: "horizon",
      description: "AI-Horizon Scanning (#70) och SBOM/CVE-exponering med automatisk sigillbrytning.",
      apiEndpoint: "/api/horizon/alerts"
    },
    // Andra fältet med hög hävstång på säkerhetsfrågorna!
    dependency: { objectType: "Applikation", fieldName: "technicalControl" }
  },
  {
    id: "A2-11B",
    themeId: "T2",
    text: "Kan vi spåra tredjepartsbibliotek per applikation via publicerad SBOM vid en 0-day-incident?",
    personas: ["A2", "A6"],
    answer: {
      kind: "Vy",
      targetTab: "stewardship",
      subTab: "horizon",
      description: "Kräver att technicalControl och CMDB-referens är registrerad på applikationerna.",
      apiEndpoint: "/api/horizon/alerts"
    },
    dependency: { objectType: "Applikation", fieldName: "technicalControl" }
  },
  {
    id: "A8-04",
    themeId: "T2",
    text: "Vilka integrationer kopplar ett objekt i mitt produktområde till ett objekt i ett annat produktområde?",
    personas: ["A8", "A1"],
    answer: {
      kind: "Vy",
      targetTab: "product_domains",
      subTab: "cross_seams",
      description: "Tvärdomän-sömmar med skjuvningskraft, kontraktsvarningar och GDPR-indikator (#118).",
      apiEndpoint: "/api/product-domains/cross-seams"
    },
    dependency: { objectType: "Applikation", fieldName: "domainId" }
  },

  // ---- T3 Förmåga, konsolidering och affärsvärde ----
  {
    id: "A4-01",
    themeId: "T3",
    text: "Vilka förmågor (L1–L3) finns, hur ser mognadsgapet ut och vilka saknar realiserande applikation?",
    personas: ["A4", "A1"],
    answer: {
      kind: "Vy",
      targetTab: "capabilities",
      description: "Förmågekarta L1–L3 med uppåthärledd realisering, avbrottskonsekvens (SEK/h) och mognadsgap.",
      apiEndpoint: "/api/capabilities/coverage"
    },
    dependency: { objectType: "Formaga", fieldName: "criticality" }
  },
  {
    id: "A1-07",
    themeId: "T3",
    text: "Finns konsolideringsspår där ersättning av applikationer sänker TCO och teknisk skuld?",
    personas: ["A1", "A4", "A5"],
    answer: {
      kind: "Vy",
      targetTab: "replacement",
      description: "Ersättnings- och konsolideringsanalys med nuvarande TCO, mål-TCO och besparingspotential.",
      apiEndpoint: "/api/portfolio/replacements"
    },
    dependency: { objectType: "Applikation", fieldName: "annualTcoSek" }
  },
  {
    id: "A4-10",
    themeId: "T3",
    text: "Hur positioneras förmågor och komponenter från Genesis till Commodity (Wardley)?",
    personas: ["A4", "A1"],
    answer: {
      kind: "Vy",
      targetTab: "wardley",
      description: "Strategisk Wardley-evolutionskarta med Förmåga som värdekedjeankare.",
      apiEndpoint: "/api/graph/nodes"
    }
  },
  {
    id: "A8-05",
    themeId: "T3",
    text: "Delar två produktområden samma Förmåga eller Informationsdomän (Conway-friktion / dubbelmaster)?",
    personas: ["A8", "A4", "A3"],
    answer: {
      kind: "Vy",
      targetTab: "product_domains",
      subTab: "cross_seams",
      description: "Identifierar delade förmågor och dubbla informationsskapare över produktområdesgränser (#118).",
      apiEndpoint: "/api/product-domains/cross-seams"
    },
    dependency: { objectType: "Applikation", fieldName: "domainId" }
  },
  {
    id: "A1-09",
    themeId: "T3",
    text: "Ligger applikationen på normerande målplattform enligt koncernstandard?",
    personas: ["A1"],
    answer: {
      kind: "UtanforModellen",
      rationale: "Kräver en separat normerande plattformsstandard per applikationsklass; verktyget modellerar nuläge/målbild och Tech Radar per komponent."
    }
  },

  // ---- T4 Information, masterskap och GDPR ----
  {
    id: "A2-01",
    themeId: "T4",
    text: "Vilken är den högsta dataklassningen (high-water-mark K1–K4 & GDPR) som en applikation hanterar?",
    personas: ["A2", "A3"],
    answer: {
      kind: "Vy",
      targetTab: "classification",
      description: "Härleder high-water-mark per objekt samt flaggar personuppgifter över extern organisationsgräns.",
      apiEndpoint: "/api/integrations/analysis"
    },
    dependency: { objectType: "Information", fieldName: "confidentiality" }
  },
  {
    id: "A3-04",
    themeId: "T4",
    text: "Vilken applikation är master (Skapar) för en informationsdomän, och finns dubbelmaster-konflikter?",
    personas: ["A3", "A2"],
    answer: {
      kind: "Vy",
      targetTab: "matrices",
      description: "S/L/Ä-informationsmatris med automatisk varning för dubbla Skapare och masterlösa domäner.",
      apiEndpoint: "/api/matrix?preset=app_x_information"
    },
    dependency: { objectType: "Information", fieldName: "confidentiality" }
  },
  {
    id: "A3-10",
    themeId: "T4",
    text: "Är nuvarande indelning av informationsdomäner för grov eller för detaljerad?",
    personas: ["A3"],
    answer: {
      kind: "UtanforModellen",
      rationale: "En kvalitativ arkitekturbedömning; verktyget visar kopplingstäthet och dubbelmasterskap men avgör inte begreppsgranuläritet."
    }
  },

  // ---- T5 Ägarskap, produktområden, TCO och SSO ----
  {
    id: "A8-01",
    themeId: "T5",
    text: "Vilka applikationer, servicar och komponenter tillhör mitt produktområde och dess underområden (A8-01..03, A8-06)?",
    personas: ["A8", "A5"],
    answer: {
      kind: "Vy",
      targetTab: "product_domains",
      description: "Dedikerad Produktområdesvy med hierarkiträd, ansvarstriangel och Transition/Target-spårning (#117).",
      apiEndpoint: "/api/product-domains"
    },
    dependency: { objectType: "Applikation", fieldName: "domainId" }
  },
  {
    id: "A8-08",
    themeId: "T5",
    text: "Finns applikationer, servicar eller komponenter som oavsiktligt saknar kopplat produktområde?",
    personas: ["A8", "A1"],
    answer: {
      kind: "Vy",
      targetTab: "product_domains",
      subTab: "hygiene",
      description: "Hygienkö som skiljer oavsiktligt områdeslösa objekt från gemensam plattform och föreslår område (#117).",
      apiEndpoint: "/api/product-domains"
    },
    dependency: { objectType: "Applikation", fieldName: "domainId" }
  },
  {
    id: "A5-06",
    themeId: "T5",
    text: "Vad är den årliga drifts- och förvaltningskostnaden (TCO) per applikation och produktområde?",
    personas: ["A5", "A1", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "replacement",
      description: "Redovisar annualTcoSek per applikation, upprullat per produktområde samt i ersättningskalkyler.",
      apiEndpoint: "/api/product-domains"
    },
    dependency: { objectType: "Applikation", fieldName: "annualTcoSek" }
  },
  {
    id: "IAM-SSO",
    themeId: "T5",
    text: "Vilka applikationer har verifierad Entra ID-SSO (SAAS-IAM-001), utpekad åtkomstägare och giltiga certifikat?",
    personas: ["A2", "A6", "A1"],
    answer: {
      kind: "Vy",
      targetTab: "stewardship",
      subTab: "entra",
      description: "Entra ID-ankare, härledd SAAS-IAM-001 med källklass Oberoende och certifikatvarning <60 dagar (#119).",
      apiEndpoint: "/api/ingest/entra-overview"
    },
    dependency: { objectType: "Applikation", fieldName: "entraAppIds" }
  },

  // ---- T6 Initiativ, upphandling, belägg och jämförelse ----
  {
    id: "B-01",
    themeId: "T6",
    text: "Vilka initiativ (Kampanj › Slag) pågår, och var uppstår skärningspunkter (hotspots) i portföljen?",
    personas: ["A1", "A4", "A5", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "initiatives_zon4",
      description: "Initiativhubben visar påverkansrader, 1–3 hopp härledd påverkan och skärningspunkter.",
      apiEndpoint: "/api/initiatives"
    }
  },
  {
    id: "B-05",
    themeId: "T6",
    text: "Vilka upphandlingar/prövningar pågår, gäller självbedömningsspärr (P23) och finns koncern-/molnkoncentrationsrisk?",
    personas: ["A1", "A2", "A5"],
    answer: {
      kind: "Vy",
      targetTab: "initiatives_zon4",
      subTab: "procurement",
      description: "Upphandling & Prövning (#111–#112) med Go/No-Go + Val, P24 rollbytesprövning och koncernvarning.",
      apiEndpoint: "/api/procurements"
    },
    dependency: { objectType: "Leverantor", fieldName: "vendorDomain" }
  },
  {
    id: "B-06",
    themeId: "T6",
    text: "Hur står sig prövade alternativ mot nuläget (referenslinjen), och finns motstridiga belägg eller evidensasymmetri?",
    personas: ["A1", "A2", "A4", "A5"],
    answer: {
      kind: "Vy",
      targetTab: "initiatives_zon4",
      subTab: "comparison_matrix",
      description: "Jämförelsematris med referenslinje (↑/↓/=), 🎯 drivkrafter, källklass och 4-flikig RFI-export (#113–#114).",
      apiEndpoint: "/api/decisions/proc-billing-1/assessments"
    }
  },
  {
    id: "A8-07",
    themeId: "T6",
    text: "Vilka arkitektur- och förvaltningsavvikelser finns i mitt produktområde, och vem äger åtgärden?",
    personas: ["A8", "A2"],
    answer: {
      kind: "Vy",
      targetTab: "product_domains",
      description: "Områdesgrupperade avvikelser (brutna sigill, EOL, skjuvning och utgående Entra-certifikat, #118).",
      apiEndpoint: "/api/product-domains"
    },
    dependency: { objectType: "Applikation", fieldName: "domainId" }
  },

  // ---- T7 Underlagets kvalitet och datakontrakt ----
  {
    id: "A2-04",
    themeId: "T7",
    text: "Vilka objekt har giltigt 180-dagars kvalitetssigill, och var har sigillet brutits av topologi- eller EOL-ändring?",
    personas: ["A2", "A6", "A1"],
    answer: {
      kind: "Vy",
      targetTab: "stewardship",
      description: "Min förvaltning & Kvalitetssigill med sigillvakt och aktualitetsgrad per team.",
      apiEndpoint: "/api/stewardship"
    },
    dependency: { objectType: "Applikation", fieldName: "ownerTeamId" }
  },
  {
    id: "A7-01",
    themeId: "T7",
    text: "Vilka fält är MUST respektive SHOULD, var finns kontraktsbrott/platshållarägare och vilket fält har högst frågehävstång?",
    personas: ["A7", "A1", "A3"],
    answer: {
      kind: "Vy",
      targetTab: "data_quality",
      subTab: "leverage",
      description: "Datakvalitets- & Hävstångsvyn rangordnar fältluckor efter hur många blockerade frågor som låses upp (#115–#116).",
      apiEndpoint: "/api/data-quality"
    }
  },
  {
    id: "A7-02",
    themeId: "T7",
    text: "Finns ett färdigt JSON-kontrakt/exempelpayload per objekttyp att följa vid registrering eller agent-ingest?",
    personas: ["A7"],
    answer: {
      kind: "Vy",
      targetTab: "data_quality",
      subTab: "templates",
      description: "Validerade MUST/SHOULD-kontrakt och kopierbara JSON-mallar per EAObjectType (#116).",
      apiEndpoint: "/api/data-quality/templates"
    }
  },

  // ---- T8 Visuell modellering och arkitekturlinser ----
  {
    id: "EA-01",
    themeId: "T8",
    text: "Hur skiljer sig Nuläge, Omställning och Målbild visuellt över rittavlans flikar och arkitekturlinser?",
    personas: ["A1", "A4", "A8"],
    answer: {
      kind: "Vy",
      targetTab: "ea_studio_hint",
      description: "EA Studio med A*-routing, 9 datadrivna linser (inkl. Produktområdes- & Initiativlins) och flikjämförelse (2–10 flikar).",
      apiEndpoint: "/api/mcp"
    }
  }
];

/**
 * Härledd koppling: samtliga frågor som beror på ett givet fält (aldrig handskriven!).
 */
export function questionsDependingOnField(objectType: string, fieldName: string): QuestionCatalogEntry[] {
  return QUESTION_CATALOG.filter(
    q =>
      q.dependency &&
      q.dependency.objectType.toLowerCase() === objectType.toLowerCase() &&
      q.dependency.fieldName === fieldName
  );
}

export function evaluateSingleQuestion(entry: QuestionCatalogEntry, nodes: EANode[], edges: EAEdge[]) {
  const personaNames = entry.personas.map(
    pId => QUESTION_PERSONAS.find(p => p.id === pId)?.name || pId
  );
  const theme = QUESTION_THEMES.find(t => t.id === entry.themeId)!;

  if (entry.answer.kind === "InteByggd") {
    return {
      id: entry.id,
      themeId: entry.themeId,
      themeName: theme.name,
      text: entry.text,
      personas: entry.personas,
      personaNames,
      status: "Inte byggd" as QuestionStatus,
      targetTab: null,
      subTab: null,
      description: entry.answer.missingWhat,
      note: entry.answer.missingWhat,
      coveragePct: null,
      dependency: entry.dependency || null,
      apiEndpoint: null
    };
  }

  if (entry.answer.kind === "UtanforModellen") {
    return {
      id: entry.id,
      themeId: entry.themeId,
      themeName: theme.name,
      text: entry.text,
      personas: entry.personas,
      personaNames,
      status: "Utanför modellen" as QuestionStatus,
      targetTab: null,
      subTab: null,
      description: entry.answer.rationale,
      note: entry.answer.rationale,
      coveragePct: null,
      dependency: entry.dependency || null,
      apiEndpoint: null
    };
  }

  let coverage: FieldCoverageDto | null = null;
  if (entry.dependency) {
    coverage = measureFieldCoverage(
      nodes,
      edges,
      entry.dependency.objectType,
      entry.dependency.fieldName,
      true
    );
  }

  let status: QuestionStatus = "Besvaras";
  let note: string | null = null;

  if (entry.answer.kind === "ViaExplorer") {
    if (coverage && coverage.filledValid === 0 && coverage.totalEligible > 0) {
      status = "Blockerad";
      note = `Blockerad: ${coverage.objectType}.${coverage.fieldName} är ifyllt på 0 av ${coverage.totalEligible} objekt.`;
    } else {
      status = "Delvis";
      note = "Kräver manuell filtrering i katalogen/utforskaren.";
    }
  } else if (coverage && coverage.totalEligible > 0) {
    if (coverage.filledValid === 0) {
      status = "Blockerad";
      note = `Blockerad: Fältet '${coverage.fieldName}' på ${coverage.objectType} har 0 % täckning (behöver minst ${coverage.objectsNeededFor50Pct} objekt för >= ${TACKNINGSGRANS_BESVARAS} %).`;
    } else if (coverage.coveragePct < TACKNINGSGRANS_BESVARAS) {
      status = "Delvis";
      note = `Stickprov (${coverage.coveragePct} % < ${TACKNINGSGRANS_BESVARAS} %): Fyll i '${coverage.fieldName}' på ytterligare ${coverage.objectsNeededFor50Pct} ${coverage.objectType}-objekt för att nå full svarsstatus.`;
    }
  }

  return {
    id: entry.id,
    themeId: entry.themeId,
    themeName: theme.name,
    text: entry.text,
    personas: entry.personas,
    personaNames,
    status,
    targetTab: entry.answer.kind === "Vy" ? entry.answer.targetTab : "catalog",
    subTab: entry.answer.kind === "Vy" ? entry.answer.subTab || null : null,
    description: entry.answer.kind === "Vy" ? entry.answer.description : entry.answer.guidance,
    note,
    coveragePct: coverage ? coverage.coveragePct : null,
    dependency: entry.dependency || null,
    apiEndpoint: entry.answer.apiEndpoint
  };
}

export function buildQuestionRegistryReport(
  nodes: EANode[],
  edges: EAEdge[],
  filters?: { personas?: string[]; themeId?: string }
) {
  let selected = [...QUESTION_CATALOG];
  if (filters?.personas && filters.personas.length > 0) {
    const pSet = new Set(filters.personas.map(p => p.toUpperCase()));
    selected = selected.filter(q => q.personas.some(p => pSet.has(p.toUpperCase())));
  }
  if (filters?.themeId && filters.themeId !== "ALL") {
    selected = selected.filter(q => q.themeId.toUpperCase() === filters.themeId!.toUpperCase());
  }

  const evaluated = selected.map(q => evaluateSingleQuestion(q, nodes, edges));

  const themes = QUESTION_THEMES.map(t => ({
    ...t,
    questions: evaluated.filter(q => q.themeId === t.id)
  })).filter(g => g.questions.length > 0);

  return {
    generatedAt: new Date().toISOString(),
    thresholdPct: TACKNINGSGRANS_BESVARAS,
    totalCount: evaluated.length,
    besvarasCount: evaluated.filter(q => q.status === "Besvaras").length,
    delvisCount: evaluated.filter(q => q.status === "Delvis").length,
    blockeradCount: evaluated.filter(q => q.status === "Blockerad").length,
    inteByggdCount: evaluated.filter(q => q.status === "Inte byggd").length,
    utanforModellenCount: evaluated.filter(q => q.status === "Utanför modellen").length,
    personas: QUESTION_PERSONAS,
    themes
  };
}

export function getQuestionDetailById(id: string, nodes: EANode[], edges: EAEdge[]) {
  const entry = QUESTION_CATALOG.find(q => q.id.toLowerCase() === String(id || "").toLowerCase());
  if (!entry) return null;

  const question = evaluateSingleQuestion(entry, nodes, edges);
  const theme = QUESTION_THEMES.find(t => t.id === entry.themeId)!;

  let fieldMeasurement: FieldCoverageDto | null = null;
  let lasesUppTillsammansMed: Array<{ id: string; text: string; status: QuestionStatus }> = [];

  if (entry.dependency) {
    fieldMeasurement = measureFieldCoverage(
      nodes,
      edges,
      entry.dependency.objectType,
      entry.dependency.fieldName,
      true
    );
    const siblings = questionsDependingOnField(entry.dependency.objectType, entry.dependency.fieldName).filter(
      s => s.id.toLowerCase() !== entry.id.toLowerCase()
    );
    lasesUppTillsammansMed = siblings.map(s => {
      const ev = evaluateSingleQuestion(s, nodes, edges);
      return { id: ev.id, text: ev.text, status: ev.status };
    });
  }

  return {
    question,
    guidingQuestion: theme.guidingQuestion,
    berakning: fieldMeasurement,
    lasesUppTillsammansMed
  };
}

const PRIORITY_CLASS_ORDER: Record<PriorityActionClassDto, number> = {
  Kontraktsbrott: 0,
  UtsvultenVy: 1,
  PartielltBeslutsunderlag: 2,
  Tillit: 3,
  Intetsägande: 4
};

const PRIORITY_CLASS_LABELS: Record<PriorityActionClassDto, string> = {
  Kontraktsbrott: "Kontraktsbrott (MUST)",
  UtsvultenVy: "Utsvulten vy (0 % täckning)",
  PartielltBeslutsunderlag: "Partiellt beslutsunderlag (< 50 %)",
  Tillit: "Tillitsbrist (Proveniens)",
  Intetsägande: "Intetsägande fält (1 unikt värde)"
};

function resolvePriorityActionClass(entry: FieldCoverageDto): PriorityActionClassDto | null {
  if (entry.category === "Kontraktsbrott") return "Kontraktsbrott";
  if (entry.category === "Beslutsunderlag") {
    return entry.filledValid === 0 ? "UtsvultenVy" : "PartielltBeslutsunderlag";
  }
  if (entry.category === "Tillit") return "Tillit";
  if (entry.category === "Intetsägande") return "Intetsägande";
  return null;
}

export interface BuildDataQualityOptions {
  relationReviews?: readonly TechnicalRelationReviewDto[];
  qualityExceptions?: readonly QualityExceptionDto[];
  refDate?: Date;
}

export function buildDataQualityAndLeverageReport(
  nodes: EANode[],
  edges: EAEdge[],
  options: BuildDataQualityOptions = {}
): DataQualityReportDto {
  const qualityExceptions = options.qualityExceptions ?? [];
  const fieldPairs = new Map<string, { objectType: EAObjectType; fieldName: string }>();

  for (const spec of Object.values(OBJECT_TYPE_CONTRACTS)) {
    for (const f of spec.fields) {
      fieldPairs.set(`${spec.objectType}:${String(f.fieldName)}`, {
        objectType: spec.objectType,
        fieldName: String(f.fieldName)
      });
    }
  }
  for (const q of QUESTION_CATALOG) {
    if (q.dependency) {
      fieldPairs.set(`${q.dependency.objectType}:${q.dependency.fieldName}`, q.dependency);
    }
  }

  const allMeasurements: FieldLeverageEntryDto[] = Array.from(fieldPairs.values()).map(pair => {
    const depQuestions = questionsDependingOnField(pair.objectType, pair.fieldName);
    const evaluatedDeps = depQuestions.map(q => evaluateSingleQuestion(q, nodes, edges));
    const blockedOrWeakQuestions = evaluatedDeps
      .filter(q => q.status === "Blockerad" || q.status === "Delvis")
      .map(q => ({ id: q.id, text: q.text, status: q.status }));

    const m = measureFieldCoverage(
      nodes,
      edges,
      pair.objectType,
      pair.fieldName,
      depQuestions.length > 0,
      DEFAULT_KNOWN_QUALITY_EXCEPTIONS,
      qualityExceptions
    );
    return {
      ...m,
      totalDependentQuestionsCount: depQuestions.length,
      unlockedQuestionsCount: blockedOrWeakQuestions.length,
      unlockedQuestions: blockedOrWeakQuestions
    };
  });

  // Bakåtkompatibel hävstångsordning (exkl. Kända undantag)
  const leverageActionList: FieldLeverageEntryDto[] = allMeasurements
    .filter(
      m =>
        m.category !== "Kända undantag" &&
        (m.unlockedQuestionsCount > 0 || m.category === "Kontraktsbrott" || m.placeholderCount > 0)
    )
    .sort((a, b) => {
      if (b.unlockedQuestionsCount !== a.unlockedQuestionsCount) {
        return b.unlockedQuestionsCount - a.unlockedQuestionsCount;
      }
      if ((a.category === "Kontraktsbrott") !== (b.category === "Kontraktsbrott")) {
        return a.category === "Kontraktsbrott" ? -1 : 1;
      }
      return a.objectsNeededFor50Pct - b.objectsNeededFor50Pct;
    });

  const unsortedPriorityActions: Array<PriorityActionDto & { _clsOrder: number }> = [];
  for (const m of allMeasurements) {
    const coverageEntry = m as FieldCoverageDto & FieldLeverageEntryDto;
    const priorityClass = resolvePriorityActionClass(coverageEntry);
    if (!priorityClass) continue;
    const explorerCondition = priorityClass === "Intetsägande" ? "equals" : "empty";
    const baseQuery = `?type=${encodeURIComponent(m.objectType)}&field=${encodeURIComponent(m.fieldName)}&condition=${explorerCondition}`;
    const explorerUrlQuery =
      explorerCondition === "equals" && m.dominantValue
        ? `${baseQuery}&value=${encodeURIComponent(m.dominantValue)}`
        : baseQuery;

    unsortedPriorityActions.push({
      ...coverageEntry,
      unknownCount: coverageEntry.unknownCount ?? 0,
      distinctValuesCount: coverageEntry.distinctValuesCount ?? 0,
      category: coverageEntry.category,
      rank: 0,
      priorityClass,
      priorityClassLabel: PRIORITY_CLASS_LABELS[priorityClass],
      explorerCondition,
      explorerUrlQuery,
      _clsOrder: PRIORITY_CLASS_ORDER[priorityClass]
    });
  }

  unsortedPriorityActions.sort((a, b) => {
    if (a._clsOrder !== b._clsOrder) return a._clsOrder - b._clsOrder;
    if (b.unlockedQuestionsCount !== a.unlockedQuestionsCount) {
      return b.unlockedQuestionsCount - a.unlockedQuestionsCount;
    }
    if (b.totalDependentQuestionsCount !== a.totalDependentQuestionsCount) {
      return b.totalDependentQuestionsCount - a.totalDependentQuestionsCount;
    }
    if (b.missingCount !== a.missingCount) {
      return b.missingCount - a.missingCount;
    }
    return `${a.objectType}.${a.fieldName}`.localeCompare(`${b.objectType}.${b.fieldName}`, "sv");
  });

  const priorityActions: PriorityActionDto[] = unsortedPriorityActions.map((item, idx) => {
    const { _clsOrder: _ignored, ...rest } = item;
    return {
      ...rest,
      rank: idx + 1
    };
  });

  const knownExceptions = evaluateKnownQualityExceptions(
    allMeasurements.map(m => ({
      ...m,
      unknownCount: m.unknownCount ?? 0,
      distinctValuesCount: m.distinctValuesCount ?? 0,
      category: m.category as FieldCoverageDto["category"]
    })),
    DEFAULT_KNOWN_QUALITY_EXCEPTIONS,
    qualityExceptions,
    nodes
  );

  const componentHygiene = evaluateComponentBreakdownHygiene(
    nodes,
    edges,
    options.relationReviews ?? [],
    qualityExceptions
  );

  const infoHierarchy = buildInformationHierarchyReport(nodes, edges, options.refDate);

  return {
    generatedAt: new Date().toISOString(),
    thresholdPct: TACKNINGSGRANS_BESVARAS,
    totalObjectsCount: nodes.filter(n => !isCandidateEANode(n)).length,
    contractViolationsCount: allMeasurements.filter(m => m.category === "Kontraktsbrott").length,
    decisionGapsCount: allMeasurements.filter(m => m.category === "Beslutsunderlag").length,
    trustGapsCount: allMeasurements.filter(m => m.category === "Tillit").length,
    meaninglessFieldsCount: allMeasurements.filter(m => m.category === "Intetsägande").length,
    knownExceptionsCount: knownExceptions.length,
    highLeverageFieldsCount: leverageActionList.filter(m => m.unlockedQuestionsCount > 0).length,
    placeholderAnomalies: detectPlaceholderOwners(nodes),
    componentHygiene,
    trustProfile: computeTrustProfileByObjectType(nodes, options.refDate),
    knownExceptions,
    qualityExceptions: [...qualityExceptions],
    priorityActions,
    leverageActionList,
    allFieldMeasurements: allMeasurements,
    templatesCount: listObjectContractTemplates().length,
    informationHierarchy: {
      totalNodes: infoHierarchy.totalNodes,
      unassessedTriStateCount: infoHierarchy.unassessedTriStateCount,
      nodesWithUnassessedFlagsCount: infoHierarchy.nodesWithUnassessedFlagsCount
    }
  };
}
