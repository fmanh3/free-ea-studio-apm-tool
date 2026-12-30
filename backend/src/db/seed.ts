import { bindTransactionAsDatabase, type SqlDatabase } from "./database";
import { createGraphRepo } from "./repos/graphRepo";
import { createPortfolioRepo, type PortfolioObsolescenceRecord, type PortfolioReplacementCandidateRecord } from "./repos/portfolioRepo";
import { createGovernanceRepo } from "./repos/governanceRepo";
import { createTransformationRepo, type ScenarioRecord } from "./repos/transformationRepo";
import { createWorkspaceRepo } from "./repos/workspaceRepo";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import { createDefaultAppVersionBindings, createDefaultComponentVersions } from "../services/lifecycleEngine";
import { createDefaultHorizonSignals } from "../services/horizonEngine";
import { createDefaultFieldProposals, createDefaultStructuralProposals } from "../services/proposalsEngine";
import { createDefaultInitiatives } from "../services/initiativesEngine";
import { createDefaultCustomRequirements, createDefaultRequirementLibraryVersions } from "../services/requirementsEngine";
import { createDefaultProcurements } from "../services/procurementEngine";
import { createDefaultAssessments } from "../services/assessmentEngine";
import { SpecBuilder } from "../mcp/specBuilder";
import { workflowSpecs } from "../workflows";
import { assertSeedAllowedForEnvironment } from "../services/securityEngine";
import type { QualityExceptionDto } from "../types/coreTypes";

export interface SeedDatabaseOptions {
  appEnv?: string | null;
  allowProductionSeed?: boolean | string | null;
}

export function createDefaultScenarios(): ScenarioRecord[] {
  return [
    {
      id: "sc-1",
      name: "Avveckling av Mainframe Billing Engine (COBOL Core)",
      background:
        "Vår 35 år gamla stordatorbaserade reskontra (Mainframe Billing Engine) bär kritisk data och skapar hög plattforms- och kontrakts-skjuvning. Vi måste avveckla och migrera den till CloudPay Target Ledger innan 2027.",
      description:
        "Vår 35 år gamla stordatorbaserade reskontra (Mainframe Billing Engine) bär kritisk data och skapar hög plattforms- och kontrakts-skjuvning. Vi måste avveckla och migrera den till CloudPay Target Ledger innan 2027.",
      status: "Under utredning",
      affectedSystems: ["Mainframe Billing Engine", "SAP Invoice Scheduler", "Payment Broker Gateway"],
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
              description:
                "Vi bygger en modern, egenutvecklad händelsestyrd reskontrahub i Azure Container Apps. Ger full kontroll.",
              isRecommended: true,
              isApproved: false,
              bedomningar: [
                { criterionKey: "crit-1", score: 5, motivering: "Raderar ut all COBOL-skuld helt och hålet." },
                { criterionKey: "crit-2", score: 5, motivering: "Sänker skjuvningen till 0.05 genom att anpassa sig efter webbens tempo." },
                { criterionKey: "crit-3", score: 5, motivering: "Full kontroll över dataflöden, lätt att genomföra GDPR-radering." },
                { criterionKey: "crit-4", score: 2, motivering: "Mycket komplex utveckling, tar minst 18 månader att bygga." }
              ]
            },
            {
              id: "alt-2",
              name: "Alt B: Tolerera & Wrapa (REST API Adapter)",
              description:
                "Vi behåller COBOL-kärnan men bygger en REST-adapter ovanpå för att möta webbens behov.",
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
      background:
        "Kunddata är splittrad mellan Mina Sidor-portalen, CRM-systemet och lokala register, vilket leder till synkroniseringsfördröjningar och regulatoriska compliance-risker.",
      description:
        "Kunddata är splittrad mellan Mina Sidor-portalen, CRM-systemet och lokala register, vilket leder till synkroniseringsfördröjningar och regulatoriska compliance-risker.",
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
                { criterionKey: "crit-1", score: 3, motivering: "PII lagras fortfarande på flera ställen, svårt att garantera fullständig audit." },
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
      background:
        "Utbetalningsmotorn bär alla kritiska finansiella transaktioner men saknar katastrofsäkring (Disaster Recovery). Om det går ner stannar hela verksamheten.",
      description:
        "Utbetalningsmotorn bär alla kritiska finansiella transaktioner men saknar katastrofsäkring (Disaster Recovery). Om det går ner stannar hela verksamheten.",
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
                { criterionKey: "crit-3", score: 5, motivering: "Minimal påverkan, enkla DNS-pekare vid failover." }
              ]
            }
          ]
        }
      ]
    }
  ];
}

export function createDefaultObsolescenceRecords(): PortfolioObsolescenceRecord[] {
  return [
    {
      id: "obs-1",
      name: "IBM DB2 z/OS 12.0",
      category: "Databas",
      version: "12.0",
      eolDate: "2025-09-30",
      status: "EOL_PASSED",
      affectedSystems: [
        { id: "app-4", name: "Mainframe Billing Engine" },
        { id: "app-3", name: "SAP Invoice Scheduler" }
      ],
      suggestedUpgrade: "Migrera data till PostgreSQL Aurora 16 / CloudPay Target Ledger"
    },
    {
      id: "obs-2",
      name: "Apache Kafka 3.6",
      category: "MessageBroker",
      version: "3.6.0",
      eolDate: "2026-10-15",
      status: "EOL_APPROACHING",
      affectedSystems: [
        { id: "app-2", name: "Payment Broker Gateway" },
        { id: "app-5", name: "Logistics API Router" }
      ],
      suggestedUpgrade: "Uppgradera Kafka Event Broker till 3.9 LTS"
    },
    {
      id: "obs-3",
      name: "Corporate Auth OIDC SDK 2.1",
      category: "Ramverk",
      version: "2.1.0",
      eolDate: "2027-04-30",
      status: "EOL_APPROACHING",
      affectedSystems: [
        { id: "app-0", name: "Customer Web Portal" },
        { id: "app-6", name: "Okta OIDC Identity Hub" }
      ],
      suggestedUpgrade: "Planera uppgradering till OIDC SDK v3 (Node.js 22)"
    },
    {
      id: "obs-4",
      name: "PostgreSQL Aurora 16.2",
      category: "Databas",
      version: "16.2",
      eolDate: "2028-11-09",
      status: "SUPPORTED",
      affectedSystems: [
        { id: "app-0", name: "Customer Web Portal" },
        { id: "app-7", name: "CloudPay Target Ledger" }
      ],
      suggestedUpgrade: "Löpande patchuppdatering"
    }
  ];
}

export function createDefaultReplacementCandidates(): PortfolioReplacementCandidateRecord[] {
  return [
    {
      id: "rep-1",
      targetId: "app-4",
      name: "Mainframe Billing Engine",
      domain: "Koncernekonomi & Reskontra",
      currentCost: 3400,
      techDebtYears: 12,
      criticality: "Critical",
      replacementSystemId: "app-7",
      replacementSystemName: "CloudPay Target Ledger",
      targetCost: 790,
      status: "Beslutad",
      rationale:
        "Hög TCO och lång releasecykel (60 mån). Konsolidering till CloudPay Target Ledger beräknas spara 2 610 kSEK/år."
    },
    {
      id: "rep-2",
      targetId: "app-3",
      name: "SAP Invoice Scheduler",
      domain: "Betalning & Fakturering",
      currentCost: 2100,
      techDebtYears: 7,
      criticality: "Critical",
      replacementSystemId: "app-7",
      replacementSystemName: "CloudPay Target Ledger",
      targetCost: 790,
      status: "Analyseras",
      rationale:
        "Synkrona SOAP/RFC-skjuvsömmar mot Customer Web Portal elimineras via händelsestyrd fakturamodul."
    },
    {
      id: "rep-3",
      targetId: "app-2",
      name: "Payment Broker Gateway",
      domain: "Betalning & Fakturering",
      currentCost: 1420,
      techDebtYears: 4,
      criticality: "Critical",
      replacementSystemId: "app-7",
      replacementSystemName: "CloudPay Target Ledger",
      targetCost: 950,
      status: "Analyseras",
      rationale: "Frikoppling från stordatorkön sänker skjuvningen under S_max = 0.35."
    }
  ];
}

export function createDefaultQualityExceptions(): Array<Omit<QualityExceptionDto, "registeredAt"> & { registeredAt?: string }> {
  return [
    {
      id: "qexc-app-5-MissingInformationLink",
      objectId: "app-5",
      objectType: "Applikation",
      exceptionScope: "MissingInformationLink",
      reason: "Logistics API Router vidarebefordrar enbart transportkuvert utan egen verksamhetsinformation; säkerhetsklassning kvarstår som Ej bedömt.",
      registeredBy: "arkitekt@example.org",
      registeredAt: "2026-12-15T09:00:00.000Z",
      reviewBy: "2027-06-30"
    }
  ];
}

async function isTableEmpty(db: SqlDatabase, tableName: string): Promise<boolean> {
  const res = await db.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM ${tableName}`);
  return Number(res.rows[0]?.cnt ?? 0) === 0;
}

/**
 * Idempotently seeds every PostgreSQL domain table when empty.
 * Never overwrites existing records in populated tables and refuses APP_ENV=production unless explicitly overridden (ADR 0023).
 */
export async function seedDatabase(db: SqlDatabase, options: SeedDatabaseOptions = {}): Promise<void> {
  assertSeedAllowedForEnvironment({
    appEnv: options.appEnv ?? process.env.APP_ENV,
    allowProductionSeed: options.allowProductionSeed ?? process.env.ALLOW_PRODUCTION_SEED
  });
  await db.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, db.dialect);
    const graphRepo = createGraphRepo(txDb);
    const portfolioRepo = createPortfolioRepo(txDb);
    const governanceRepo = createGovernanceRepo(txDb);
    const transformationRepo = createTransformationRepo(txDb);
    const workspaceRepo = createWorkspaceRepo(txDb);

    // 1. Graph nodes, edges, and quality seals
    if (await isTableEmpty(txDb, "ea_objects")) {
      const landscape = generateDecoupledLandscape();
      await graphRepo.upsertNodesBatch(landscape.nodes);
      await graphRepo.upsertEdgesBatch(landscape.edges);
      await graphRepo.upsertUnmappedCapabilityFinding({
        id: "finding-seed-itp-3",
        capabilityId: "cap-seed-itp-3",
        unmappedSourceName: "Schema Registry Workshop-utkast",
        note: "Identifierat behov i plattformsworkshop; målapplikation/komponent ej kopplad ännu."
      });
      if (await isTableEmpty(txDb, "quality_seals")) {
        for (const node of landscape.nodes) {
          if (node.confirmedAt || node.needsReview) {
            await governanceRepo.upsertQualitySeal({
              nodeId: node.id,
              status: node.needsReview
                ? "Behöver kontroll"
                : node.confirmedAt
                ? "Bekräftad"
                : "Ej bekräftad",
              confirmedBy: node.confirmedBy,
              confirmedAt: node.confirmedAt,
              needsReview: Boolean(node.needsReview),
              needsReviewReason: node.needsReviewReason,
              flaggedBy: node.flaggedBy,
              flaggedAt: node.flaggedAt
            });
          }
        }
      }
    }

    // 2. Portfolio lifecycle versions, bindings, horizon signals, obsolescence & replacement candidates
    if (await isTableEmpty(txDb, "lifecycle_records")) {
      await portfolioRepo.upsertComponentVersionsBatch(createDefaultComponentVersions());
    }
    if (await isTableEmpty(txDb, "object_component_versions")) {
      for (const binding of createDefaultAppVersionBindings()) {
        await portfolioRepo.upsertObjectComponentVersion({
          id: binding.id,
          objectId: binding.objectId ?? binding.appId ?? "",
          objectType: binding.objectType,
          componentId: binding.componentId,
          versionId: binding.versionId,
          notes: binding.notes
        });
      }
    }
    if (await isTableEmpty(txDb, "horizon_signals")) {
      for (const signal of createDefaultHorizonSignals()) {
        await portfolioRepo.upsertHorizonSignal(signal);
      }
    }
    if (await isTableEmpty(txDb, "portfolio_obsolescence")) {
      for (const obs of createDefaultObsolescenceRecords()) {
        await portfolioRepo.upsertObsolescenceRecord(obs);
      }
    }
    if (await isTableEmpty(txDb, "replacement_analyses")) {
      for (const cand of createDefaultReplacementCandidates()) {
        await portfolioRepo.upsertReplacementCandidate(cand);
      }
    }

    // 3. Governance proposals (field + structural) & documented quality exceptions
    if (await isTableEmpty(txDb, "proposals")) {
      for (const fp of createDefaultFieldProposals()) {
        await governanceRepo.upsertFieldProposal(fp);
      }
      for (const sp of createDefaultStructuralProposals()) {
        await governanceRepo.upsertStructuralProposal(sp);
      }
    }
    if (await isTableEmpty(txDb, "quality_exceptions")) {
      for (const qe of createDefaultQualityExceptions()) {
        await governanceRepo.upsertQualityException(qe);
      }
    }

    // 4. Workspace folders & EA Studio boards (seeded before Transformation so initiative_steps can link board_pages)
    if (await isTableEmpty(txDb, "folders")) {
      await workspaceRepo.upsertFolder({ id: "fold-1", name: "Domän: Kund & Marknad", sortOrder: 1 });
      await workspaceRepo.upsertFolder({ id: "fold-2", name: "Domän: Ekonomi & Finans", sortOrder: 2 });
      await workspaceRepo.upsertFolder({ id: "fold-ea-manual", name: "Domän: EA Metamodeller & Processer", sortOrder: 3 });
    }
    if (await isTableEmpty(txDb, "boards")) {
      const seedBoards: Array<{ id: string; folderId?: string; name: string; pages: unknown[] }> = [
        {
          id: "board-1",
          name: "Kundcenter Onboarding-flow",
          folderId: "fold-1",
          pages: [
            {
              id: "page-1",
              name: "Strategi & Förmågor",
              nodes: [
                {
                  id: "node-1",
                  type: "actorNode",
                  position: { x: 340, y: 75 },
                  data: {
                    label: "Kundcenter-medarbetare",
                    description: "Hanterar kundregistrering via telefon och kontor."
                  }
                },
                {
                  id: "node-2",
                  type: "processNode",
                  position: { x: 340, y: 195 },
                  data: {
                    label: "Skapa onboarding-ärende",
                    description: "Medarbetare registrerar nytt onboarding-ärende i CRM."
                  }
                },
                {
                  id: "node-3",
                  type: "apmRefNode",
                  position: { x: 335, y: 345 },
                  data: { label: "CRM Core", tempo: 12, criticality: "Medium" }
                }
              ],
              edges: [
                { id: "e1-2", source: "node-1", target: "node-2", animated: true },
                { id: "e2-3", source: "node-2", target: "node-3" }
              ]
            },
            {
              id: "page-2",
              name: "System & Dataflöden",
              nodes: [],
              edges: []
            }
          ]
        }
      ];

      for (const spec of workflowSpecs) {
        await SpecBuilder.applySpec(spec, seedBoards);
      }

      const workflowBoard = seedBoards.find(b => b.id === "board-ea-workflows");
      const b1 = seedBoards.find(b => b.id === "board-1");
      if (b1 && workflowBoard?.pages) {
        b1.name = "6. Upphandlingsflöde & Make-vs-Buy (Hypotes till Beslut)";
        b1.pages = workflowBoard.pages.map((p, idx) => {
          const cloned = structuredClone(p) as Record<string, unknown>;
          const rawId = typeof cloned.id === "string" && cloned.id ? cloned.id : `page-${idx + 1}`;
          cloned.id = `b1-${rawId}`;
          return cloned;
        });
      }

      for (const b of seedBoards) {
        await workspaceRepo.upsertBoard({
          id: b.id,
          folderId: b.folderId ?? undefined,
          name: b.name,
          description: "",
          pages: b.pages
        });
      }
    }

    // 5. Transformation: initiatives, scenarios, standalone decisions, requirement library, custom requirements, procurements, assessments, document links
    if (await isTableEmpty(txDb, "initiatives")) {
      for (const init of createDefaultInitiatives()) {
        await transformationRepo.upsertInitiative(init);
      }
    }
    if (await isTableEmpty(txDb, "scenarios")) {
      for (const sc of createDefaultScenarios()) {
        await transformationRepo.upsertScenario(sc);
      }
    }
    if (!(await transformationRepo.getDecisionById("dec-arch-seed-1"))) {
      await transformationRepo.upsertDecision({
        id: "dec-arch-seed-1",
        title: "Kanalkonsolidering för händelsebuss & glidlager",
        question: "Skall intern faktura- och clearingtrafik konsolideras på delad Kafka-buss och versionerat gRPC-glidlager?",
        decisionScope: "Architecture",
        status: "Utredning",
        capabilityIds: ["cap-21"],
        options: [
          {
            id: "opt-arch-seed-kafka",
            name: "Gemensam händelsebuss (Kafka) + gRPC-glidlager",
            deliveryForm: "Egen drift",
            summary: "Minskar punkt-till-punkt-kopplingar och håller skjuvningen under S_max.",
            targetObjectId: "comp-1",
            isRecommended: true,
            objectLinks: [
              { objectId: "comp-1", objectType: "Komponent", roleNote: "Händelseförmedling" },
              { objectId: "srv-1", objectType: "Service", roleNote: "Glidlagerkontrakt" }
            ]
          },
          {
            id: "opt-arch-seed-direct",
            name: "Behåll direkt anropad integrationskö (Nuläge)",
            deliveryForm: "On-prem",
            summary: "Lägre initial insats men fortsatt hög skjuvning mot stordatorn.",
            isReference: true
          }
        ]
      });
    }
    if (await isTableEmpty(txDb, "document_links")) {
      await transformationRepo.upsertDocumentLink({
        id: "doc-seed-slag1-behov",
        title: "Behovsanalys – Klyv & Avveckla Mainframe Billing",
        documentKind: "Behovsanalys",
        url: "https://docs.example.org/initiatives/init-slag-1/behovsanalys",
        initiativeId: "init-slag-1",
        addedBy: "Sam Exempel",
        addedAt: "2026-03-01T09:00:00.000Z"
      });
      await transformationRepo.upsertDocumentLink({
        id: "doc-seed-arch-1",
        title: "ADR-utkast: Kanalkonsolidering händelsebuss",
        documentKind: "Rapport",
        url: "https://docs.example.org/adr/dec-arch-seed-1",
        decisionId: "dec-arch-seed-1",
        addedBy: "Kim Exempel",
        addedAt: "2026-03-05T10:30:00.000Z"
      });
    }
    if (await isTableEmpty(txDb, "requirement_library_versions")) {
      for (const ver of createDefaultRequirementLibraryVersions()) {
        await transformationRepo.upsertRequirementLibraryVersion(ver);
      }
    }
    if (await isTableEmpty(txDb, "custom_requirements")) {
      for (const cr of createDefaultCustomRequirements()) {
        await transformationRepo.upsertCustomRequirement(cr);
      }
    }
    if (await isTableEmpty(txDb, "procurements")) {
      for (const proc of createDefaultProcurements()) {
        await transformationRepo.upsertProcurement(proc);
      }
    }
    if (await isTableEmpty(txDb, "assessments")) {
      for (const ass of createDefaultAssessments()) {
        await transformationRepo.upsertAssessment(ass);
      }
    }
  });
}
