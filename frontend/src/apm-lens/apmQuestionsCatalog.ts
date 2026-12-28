import type {
  ArchitectureState,
  AvailabilityLevel,
  ConfidentialityLevel,
  CriticalityLevel,
  EAEdge,
  EAEdgeType,
  EANode,
  EAObjectType,
  IntegrityLevel,
  SecurityClassification,
  ServiceType,
  TimeAction
} from "./apmCoreTypes";

export type ApmLensTabId =
  | "seams"
  | "explorer"
  | "catalog"
  | "lifecycle"
  | "scenarios"
  | "wardley"
  | "replacement"
  | "classification"
  | "review_queue"
  | "obsolescence"
  | "matrices"
  | "stewardship"
  | "initiatives_zon4"
  | "capabilities"
  | "product_domains"
  | "data_quality";

export interface Question {
  id: string;
  role: string;
  status: "Besvaras" | "Delvis" | "Inte byggd" | "Blockerad";
  title: string;
  description: string;
}

export interface ScenarioAssessmentEntry {
  criterionKey: string;
  score: number;
  motivering: string;
}

export interface ScenarioAlternativeRecord {
  id: string;
  name: string;
  description: string;
  isRecommended: boolean;
  isApproved: boolean;
  bedomningar: ScenarioAssessmentEntry[];
}

export interface ScenarioCriterionRecord {
  key: string;
  name: string;
}

export interface ScenarioDecisionRecord {
  id: string;
  title: string;
  question: string;
  status: string;
  criteria: ScenarioCriterionRecord[];
  alternatives: ScenarioAlternativeRecord[];
}

export interface ScenarioRecord {
  id: string;
  name: string;
  background: string;
  status: string;
  affectedSystems: string[];
  decisions: ScenarioDecisionRecord[];
}

export interface BlastRadiusAffectedItem {
  id: string;
  name: string;
  type: string;
  impactRelation?: string;
  criticality?: CriticalityLevel | string;
  distance: number;
}

export interface BlastRadiusReport {
  startNode?: { name?: string; type?: string };
  riskScore: number;
  affectedNodes: BlastRadiusAffectedItem[];
}

export interface CopilotMessage {
  sender: "user" | "ai";
  text: string;
  query?: string;
}

export const QUESTIONS: Partial<Record<ApmLensTabId, Question[]>> = {
  seams: [
    {
      id: "SÖM-01",
      role: "Chefsarkitekt",
      status: "Besvaras",
      title: "Vilka sömmar uppvisar kritisk skjuvning (Applikation, Service, Komponent)?",
      description: "Polymorf Shearing Layers-vy (S = K · |log10(τa) - log10(τb)|) över integrationer, glidlager och plattformar."
    },
    {
      id: "SÖM-02",
      role: "Chefsarkitekt, Områdesarkitekt",
      status: "Besvaras",
      title: "Vilka sömmar är fossila eller saknar glidlager?",
      description: "Identifiera konvergerade tempon samt saknade API-/händelsekontrakt (Service)."
    },
    {
      id: "SÖM-03",
      role: "Informationsarkitekt, Säkerhet",
      status: "Besvaras",
      title: "Vilka sömkontrakt (Service) fungerar som glidlager?",
      description: "Granska hur exponerade tjänstekontrakt isolerar snabba konsumenter från tunga kärnor."
    }
  ],
  catalog: [
    {
      id: "CAT-01",
      role: "EA Admin, Domänarkitekt",
      status: "Besvaras",
      title: "Hantera EA Asset Catalog (Fullständig CRUD)",
      description: "Skapa, granska, uppdatera och radera arkitekturobjekt (Produktområde, Förmåga, Applikation, Service, Komponent m.fl.)."
    },
    {
      id: "CAT-02",
      role: "Domänarkitekt",
      status: "Besvaras",
      title: "Verifiera relationella kopplingar",
      description: "Granska och etablera typade kanter (REALISES, EXPOSES_SERVICE, CONSUMES_SERVICE, DEPENDS_ON, BELONGS_TO_DOMAIN)."
    }
  ],
  lifecycle: [
    {
      id: "A1-13",
      role: "Chefsarkitekt",
      status: "Besvaras",
      title: "Vilka applikationer har hög teknisk skuld och hög verksamhetskritikalitet?",
      description: "Korsvy mellan teknisk skuld och kritikalitet över hela applikationsportföljen."
    },
    {
      id: "A1-02",
      role: "Chefsarkitekt, Produktledning",
      status: "Besvaras",
      title: "Är detta en strategisk, tolererad eller utfasningskandidat (TIME)?",
      description: "Applikationer grupperade på ArchitectureState, filtrerbart på TIME-åtgärd."
    },
    {
      id: "A1-TP",
      role: "Portföljarkitekt, Lösningsarkitekt",
      status: "Besvaras",
      title: "Samlad Teknisk Objektportfölj (Applikation, Service & Komponent) & Relationsgranskning",
      description: "Samlad arbetsvy för hela exekveringstreklövern med förmågestöd, COMPOSED_OF/DEPENDS_ON och inline relationsgranskning."
    }
  ],
  scenarios: [
    {
      id: "S1-01",
      role: "Chefsarkitekt",
      status: "Besvaras",
      title: "Vilka lösningsalternativ (scenarier) har vi under utredning?",
      description: "Jämför och utvärdera parallella lösningsalternativ sida vid sida."
    }
  ],
  capabilities: [
    {
      id: "A4-01",
      role: "Affärsarkitekt, Chefsarkitekt",
      status: "Besvaras",
      title: "Vilka förmågor (L1–L3) finns, hur ser mognadsgapet ut och vilka saknar realiserande objekt?",
      description: "Förmågekarta L1–L3 längs CHILD_OF med uppåthärledd realisering (Applikation, Service, Komponent & valfri Produkt), avbrottskonsekvens och tregradig täckningsstatus."
    },
    {
      id: "A4-02",
      role: "Affärsarkitekt, Portföljarkitekt",
      status: "Besvaras",
      title: "Vilka förmågor löper utfasningsrisk när realiserande system står i Migrate/Eliminate?",
      description: "Identifiera framtida förmågeluckor där samtliga realiserande livscykelobjekt befinner sig i avveckling eller migrering utan hållbar efterträdare."
    },
    {
      id: "A4-03",
      role: "Chefsarkitekt, Lösningsarkitekt",
      status: "Besvaras",
      title: "Hur fördelas förändringsdriven TIME & State per förmåga och vilka objekt är manuellt överstyrda?",
      description: "Granska spårbar P1–P3-beräkning av TIME & State från Zon 4-initiativ, EOL, skjuvsömmar och mognadsgap, inklusive ⚡-markerade manuella överstyrningar."
    },
    {
      id: "A4-04",
      role: "Affärsarkitekt, Produktledning",
      status: "Besvaras",
      title: "Vilka förmågor har konsolideringspotential (≥2 applikationer) och hur ser teamansvaret ut?",
      description: "Ringa in överlappande applikationer per förmåga och granska organisatoriskt Team-ägarskap (OWNED_BY / SUPPORTED_BY) separat från den tekniska TIME-stapeln."
    }
  ]
};

export const FALLBACK_SCENARIOS: ScenarioRecord[] = [
  {
    id: "sc-1",
    name: "Avveckling av Gamla Reskontran (Mainframe Core)",
    background: "Vår 35 år gamla stordatorbaserade reskontra (COBOL) bär kritisk data men har enorm teknisk skuld. Vi måste hitta ett alternativ för att avveckla och migrera den innan 2027.",
    status: "Under utredning",
    affectedSystems: ["Kundreskontra System", "Utbetalningsmotor Core"],
    decisions: [
      {
        id: "dec-1",
        title: "Val av ny reskontraplattform",
        question: "Hur bör vi ersätta den gamla stordatorreskontran för att reducera teknisk skuld och uppfylla GDPR?",
        status: "Under utredning",
        criteria: [
          { key: "crit-1", name: "Reducering av Tekniskt Skuld" },
          { key: "crit-2", name: "Lågt Skjuvningsbetyg (Shearing)" },
          { key: "crit-3", name: "GDPR & Data-isolering" },
          { key: "crit-4", name: "Migreringshastighet (Tempo)" }
        ],
        alternatives: [
          {
            id: "alt-1",
            name: "Alt A: Totalmoln-klyvning (Event-driven Azure Hub)",
            description: "Vi bygger en modern, egenutvecklad händelsestyrd reskontrahub i Azure Container Apps. Ger full kontroll.",
            isRecommended: true,
            isApproved: false,
            bedomningar: [
              { criterionKey: "crit-1", score: 5, motivering: "Raderar ut all COBOL-skuld helt och hållet." },
              { criterionKey: "crit-2", score: 5, motivering: "Sänker skjuvningen till 0.05 genom att anpassa sig efter webbens tempo." },
              { criterionKey: "crit-3", score: 5, motivering: "Full kontroll över dataflöden, lätt till genomföra GDPR-radering." },
              { criterionKey: "crit-4", score: 2, motivering: "Mycket komplex utveckling, tar minst 18 månader att bygga." }
            ]
          },
          {
            id: "alt-2",
            name: "Alt B: Tolerera & Wrapa (REST API Adapter)",
            description: "Vi behåller COBOL-kärnan men bygger en REST-adapter ovanpå för att möta webbens behov.",
            isRecommended: false,
            isApproved: false,
            bedomningar: [
              { criterionKey: "crit-1", score: 2, motivering: "Stordatorns tekniska skuld kvarstår orörd." },
              { criterionKey: "crit-2", score: 3, motivering: "Adaptern tolererar klyftan, men minskar inte den underliggande risken." },
              { criterionKey: "crit-3", score: 2, motivering: "Svårt att garantera radering i gamla on-premise tabeller." },
              { criterionKey: "crit-4", score: 5, motivering: "Blixtsnabb lösning som kan driftsättas på 3 månader." }
            ]
          }
        ]
      }
    ]
  },
  {
    id: "sc-2",
    name: "Konsolidering av Kundprofil-Data (CRM-harmonisering)",
    background: "Kunddata är splittrad mellan Mina Sidor-portalen, CRM-systemet och lokala register, vilket leder till synkroniseringsfördröjningar och regulatoriska compliance-risker.",
    status: "Under utredning",
    affectedSystems: ["Mina Sidor Portal", "CRM Core"],
    decisions: [
      {
        id: "dec-2",
        title: "Etablering av Master-Data Hub",
        question: "Var ska organisationens officiella kundprofil-mästare ligga för att säkra regelefterlevnad?",
        status: "Under utredning",
        criteria: [
          { key: "crit-1", name: "Efterlevnad (GDPR radering)" },
          { key: "crit-2", name: "SLA & Synkhastighet" },
          { key: "crit-3", name: "Systemkomplexitet (Antal flöden)" }
        ],
        alternatives: [
          {
            id: "alt-2-1",
            name: "Alt A: Centraliserad MDM Hub (Master Data)",
            description: "Vi bygger en central, auktoritativ Master-Data Management-hub i vårt moln för alla kundprofiler.",
            isRecommended: true,
            isApproved: false,
            bedomningar: [
              { criterionKey: "crit-1", score: 5, motivering: "Auktoritativ källa, ger 100% spårbarhet och enkel radering." },
              { criterionKey: "crit-2", score: 4, motivering: "Hög prestanda via läscachning i molnet." },
              { criterionKey: "crit-3", score: 4, motivering: "Kräver omdirigering av alla existerande point-to-point flöden." }
            ]
          },
          {
            id: "alt-2-2",
            name: "Alt B: Event-Driven Kafka Synk (Distribuerad)",
            description: "Vi låter alla system behålla sina databaser men synkar förändringar asynkront via Kafka.",
            isRecommended: false,
            isApproved: false,
            bedomningar: [
              { criterionKey: "crit-1", score: 3, motivering: "PII lagras fortfarande på several ställen, svårt att garantera fullständig audit." },
              { criterionKey: "crit-2", score: 5, motivering: "Realtidssynk under sekunden via event streams." },
              { criterionKey: "crit-3", score: 2, motivering: "Ökar driftskomplexiteten markant med distribuerat tillstånd." }
            ]
          }
        ]
      }
    ]
  },
  {
    id: "sc-3",
    name: "Resilienssäkring av Utbetalningsflödet",
    background: "Utbetalningsmotorn bär alla kritiska finansiella transaktioner men saknar katastrofsäkring (Disaster Recovery). Om det går ner stannar hela verksamheten.",
    status: "Under utredning",
    affectedSystems: ["Utbetalningsmotor Core"],
    decisions: [
      {
        id: "dec-3",
        title: "Val av High-Availability Arkitektur",
        question: "Hur uppnår vi 99.99% resiliens för vårt mest kritiska transaktionsflöde?",
        status: "Under utredning",
        criteria: [
          { key: "crit-1", name: "Resiliens & Drifttid (RTO/RPO)" },
          { key: "crit-2", name: "Årlig Driftskostnad" },
          { key: "crit-3", name: "Påverkan på Integrationer" }
        ],
        alternatives: [
          {
            id: "alt-3-1",
            name: "Alt A: Multi-Region Active-Active i AWS",
            description: "Fullt redundant, distribuerat transaktionsflöde som körs aktivt i två oberoende datacenter.",
            isRecommended: true,
            isApproved: false,
            bedomningar: [
              { criterionKey: "crit-1", score: 5, motivering: "Noll sekunders nedtid (RTO=0) vid regionkrasch." },
              { criterionKey: "crit-2", score: 1, motivering: "Mycket dyr driftskostnad (dubbla infrastrukturlicenser)." },
              { criterionKey: "crit-3", score: 4, motivering: "Kräver global databassynk, vilket ökar källkodskomplexiteten." }
            ]
          },
          {
            id: "alt-3-2",
            name: "Alt B: Active-Passive (Varm reserv i Azure)",
            description: "En aktiv instans i drift med en kontinuerligt synkad reserv redo att startas vid krasch.",
            isRecommended: false,
            isApproved: false,
            bedomningar: [
              { criterionKey: "crit-1", score: 3, motivering: "15 minuters återställningstid (RTO=15m) med viss risk för transaktionsglapp." },
              { criterionKey: "crit-2", score: 4, motivering: "Mycket kostnadseffektivt då reserven körs på sparlåga." },
              { criterionKey: "crit-3", score: 5, motivering: "Minimal påverkan, enkla DNS-pekare swapping vid failover." }
            ]
          }
        ]
      }
    ]
  }
];

export type {
  ArchitectureState,
  AvailabilityLevel,
  ConfidentialityLevel,
  CriticalityLevel,
  EAEdge,
  EAEdgeType,
  EANode,
  EAObjectType,
  IntegrityLevel,
  SecurityClassification,
  ServiceType,
  TimeAction
};
