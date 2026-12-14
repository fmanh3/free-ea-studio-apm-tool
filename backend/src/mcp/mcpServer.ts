import { AGENT_GUIDE, MODEL_GUIDE } from "./guides";
import { SpecBuilder, type CanvasSpec } from "./specBuilder";
import { AutoLayout } from "./autoLayout";
import { LayoutValidator } from "./layoutValidator";
import { generateCanvasSvg } from "../canvasRenderer";
import { buildCrossMatrix, MatrixPresetId } from "../services/matrixEngine";
import { buildStewardshipAndQualitySummary } from "../services/sealEngine";
import { buildLifecycleHorizonReport, syncEndOfLifeProducts } from "../services/lifecycleEngine";
import { analyzeIntegrationsAndExternalFlows } from "../services/integrationAnalysis";
import {
  listInitiatives,
  detectPortfolioIntersections,
  getInitiativeCapabilityOverlap,
  getDerivedImpactBfs,
  findOtherInitiativesTouchingObject
} from "../services/initiativesEngine";
import {
  listRequirementLibraryVersions,
  getRequirementsForVersion,
  compareRequirementVersions,
  DeliveryForm
} from "../services/requirementsEngine";
import {
  listStructuralProposals,
  submitStructuralProposalsBatch
} from "../services/proposalsEngine";
import { evaluatePageLens, LensId } from "../services/lensesEngine";
import {
  compareBoardPages,
  listPageVersions,
  savePageVersion,
  restorePageVersion,
  diffTwoNodeEdgeSets,
  deletePageItems
} from "../services/eaWorkspaceEngine";
import { runEcosystemHorizonScan } from "../services/horizonEngine";
import {
  buildEntraSsoOverview,
  ingestEntraApplications,
  SAMPLE_ENTRA_APP_DUMP
} from "../services/entraIngestEngine";
import { scanAndIngestVersions } from "../services/versionDiscoveryEngine";
import {
  buildProductDomainPortfolio,
  buildCrossDomainSeamsAndOverlap
} from "../services/productDomainEngine";
import {
  listProcurements,
  getProcurementDetail,
  proposeRequirementsWithChecks,
  proposeProcurementReviewsForRoleChanges,
  proposeMarketCandidate
} from "../services/procurementEngine";
import {
  buildDecisionComparisonMatrix,
  submitDecisionAssessments
} from "../services/assessmentEngine";
import {
  listObjectContractTemplates,
  getObjectContractTemplate
} from "../services/dataQualityEngine";
import {
  buildQuestionRegistryReport,
  getQuestionDetailById,
  buildDataQualityAndLeverageReport
} from "../services/questionRegistryEngine";
import type { GraphStoreAdapter } from "../types/coreTypes";

export interface McpContext {
  boardsDb: any[];
  db?: any;
  getGraph?: () => Promise<{ nodes: any[]; edges: any[] }>;
  graphStoreAdapter?: GraphStoreAdapter;
  createProposal?: (proposal: {
    objectId: string;
    fieldName: string;
    proposedValue: string;
    source?: string;
    rationale?: string;
    confidence?: number;
    agentSource?: string;
  }) => Promise<any>;
  onPageUpdated?: (boardId: string, pageId: string, nodes: any[], edges: any[]) => void;
}

// Fallback APM Catalog when no live graph provider is attached (e.g. standalone stdio)
const DEFAULT_APM_CATALOG = [
  { id: "app-0", name: "Customer Web Portal", type: "Applikation", tempo: 1, criticality: "High", description: "Självbetjäningsportal i Kund & Digitala Kanaler." },
  { id: "app-2", name: "Payment Broker Gateway", type: "Applikation", tempo: 3, criticality: "Critical", description: "Transaktionsgateway för betalningsclearing." },
  { id: "app-3", name: "SAP Invoice Scheduler", type: "Applikation", tempo: 24, criticality: "Critical", description: "Faktureringsmotor under migrering." },
  { id: "app-4", name: "Mainframe Billing Engine", type: "Applikation", tempo: 60, criticality: "Critical", description: "COBOL-baserad reskontrakärna under avveckling." },
  { id: "srv-1", name: "Payment Clearing gRPC Contract", type: "Service", tempo: 12, criticality: "Critical", description: "Exponerat betalningskontrakt (glidlager)." },
  { id: "comp-1", name: "Kafka Event Broker", type: "Komponent", tempo: 12, criticality: "High", description: "Delad händelsebuss i molnplattformen." },
  { id: "dom-1", name: "Betalning & Fakturering", type: "Produktomrade", description: "Produktområde (domain:payments-billing)." },
  { id: "cap-11", name: "Realtidsbetalningar", type: "Formaga", criticality: "Critical", description: "L2-förmåga med 500 kSEK/h avbrottskonsekvens." },
  { id: "team-1", name: "Team Billing Hub", type: "Team", tempo: 3, criticality: "Critical", description: "Stream-aligned team för betalning och faktura." },
  { id: "info-1", name: "Transaction Vault", type: "Information", description: "Auktoritär transaktionsdata (K4/R4/T4)." }
];

const DEFAULT_CANONICAL_EDGES = [
  { id: "edge-def-1", sourceId: "app-0", targetId: "app-3", type: "INTEGRATES", kontrakt: "Customer Web Portal -> SAP Invoice Scheduler" },
  { id: "edge-def-2", sourceId: "app-2", targetId: "app-4", type: "INTEGRATES", kontrakt: "Payment Broker Gateway -> Mainframe Billing Engine" },
  { id: "edge-def-3", sourceId: "app-0", targetId: "srv-1", type: "CONSUMES_SERVICE", kontrakt: "proto://payments.clearing.v1" }
];

async function getActiveBoards(context: McpContext): Promise<any[]> {
  if (context.db) {
    try {
      const snapshot = await context.db.collection("boards").get();
      if (!snapshot.empty) {
        const firestoreBoards = snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));
        // Keep context.boardsDb synchronized with Firestore
        context.boardsDb.length = 0;
        context.boardsDb.push(...firestoreBoards);
        return context.boardsDb;
      }
    } catch (err) {
      console.warn("[MCP] Firestore board read failed, falling back to in-memory boardsDb:", err);
    }
  }
  return context.boardsDb;
}

export const MCP_TOOLS = [
  {
    name: "get_agent_guide",
    description: "Hämta instruktioner och riktlinjer för hur autonoma agenter modellerar arkitektur i EA-Studio.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_model_guide",
    description: "Hämta arkitekturmetamodell och klassificeringsregler (Applikation, Service, Komponent, Förmåga, Process).",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_vocabulary",
    description: "Lista alla godkända objekttyper, relationstyper och tillåtna ändar enligt ArchiMate-metamodellen.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "list_boards",
    description: "Lista alla rittavlor (boards) och flikar (pages) i arbetsytan.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_page",
    description: "Hämta fullständig JSON-struktur för en specifik flik (noder, relationer, grupper, flikstatus).",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: ["standard", "time", "lifecycle", "tempo", "seal", "dataclass", "deviation", "initiative"],
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "describe_page",
    description: "Generera en läsbar textuell sammanfattning av en flik med alla dess element och kopplingar.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: ["standard", "time", "lifecycle", "tempo", "seal", "dataclass", "deviation", "initiative"],
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "apply_spec",
    description: "Deklarativt rita eller uppdatera en hel flik med noder, simbanor, grupper och relationer i en enda atomär transaktion.",
    inputSchema: {
      type: "object",
      properties: {
        board: { type: "string", description: "Tavlans namn (skapas om den saknas)" },
        baseRevision: { type: "number", description: "Valfritt revisionslås för optimistisk samtidighetskontroll" },
        dryRun: { type: "boolean", description: "Validera och provkör utan att mutera tavlan" },
        page: {
          type: "object",
          properties: {
            name: { type: "string", description: "Flikens namn" },
            architectureState: { type: "string", enum: ["current", "transition", "target"] },
            reviewStatus: { type: "string", enum: ["draft", "review", "reviewed"] }
          },
          required: ["name"]
        },
        nodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", description: "Lokal referensnyckel för relationer" },
              kind: { type: "string", description: "Objekttyp (process, application, capability, etc.)" },
              name: { type: "string", description: "Objektets namn" },
              x: { type: "number" },
              y: { type: "number" },
              description: { type: "string" },
              apm: { type: "string", description: "Valfritt APM-register-ID (t.ex. sys-1) för direkt knytning" },
              changeStatus: { type: "string", enum: ["Oförändrad", "Införs", "Förändras", "Avvecklas"] }
            },
            required: ["key", "kind", "name"]
          }
        },
        edges: {
          type: "array",
          items: {
            type: "object",
            properties: {
              from: { type: "string", description: "Källans nyckel (key)" },
              to: { type: "string", description: "Målets nyckel (key)" },
              kind: { type: "string", description: "Relationstyp (precedes, serves, realizes, dependsOn, etc.)" },
              label: { type: "string" },
              routing: { type: "string", enum: ["orthogonal", "smooth", "straight"] }
            },
            required: ["from", "to"]
          }
        },
        lanes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              roleKind: { type: "string", enum: ["role", "actor"] },
              x: { type: "number" },
              y: { type: "number" },
              width: { type: "number" },
              height: { type: "number" }
            },
            required: ["name"]
          }
        },
        groups: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              x: { type: "number" },
              y: { type: "number" },
              width: { type: "number" },
              height: { type: "number" }
            },
            required: ["name"]
          }
        },
        notes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              x: { type: "number" },
              y: { type: "number" }
            },
            required: ["text"]
          }
        }
      },
      required: ["board", "page"]
    }
  },
  {
    name: "find_apm",
    description: "Sök i det officiella APM-systemregistret efter system, appar och förmågor.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Sökterm eller nyckelord" },
        type: { type: "string", description: "Filtrera på typ (Applikation, Tjänst, Förmåga)" }
      },
      required: ["query"]
    }
  },
  {
    name: "compare_apm",
    description: "Jämför flikens ritade relationer mot APM-registrets kanoniska beroenden och identifiera dolda beroenden.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: ["standard", "time", "lifecycle", "tempo", "seal", "dataclass", "deviation", "initiative"],
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "undo",
    description: "Ångra en tidigare utförd apply_spec-ändring med hjälp av dess changeId.",
    inputSchema: {
      type: "object",
      properties: {
        changeId: { type: "string", description: "Ändrings-ID som returnerades från apply_spec" }
      },
      required: ["changeId"]
    }
  },
  {
    name: "propose_field_value",
    description: "Lägg ett granskningsbart berikningsförslag (Human-in-the-Loop) på ett objekt i APM-Lens utan att skriva över masterdata direkt.",
    inputSchema: {
      type: "object",
      properties: {
        objectId: { type: "string", description: "Målobjektets ID i APM-grafen (t.ex. sys-1)" },
        fieldName: { type: "string", description: "Fältnamn att föreslå ändring för (t.ex. description, tempo, criticality, slaAvailability, security, state, action)" },
        proposedValue: { type: "string", description: "Föreslaget nytt värde" },
        source: { type: "string", description: "Källa eller referens (t.ex. repo, Confluence eller arkitekturanalys)" },
        rationale: { type: "string", description: "Motivering till varför ändringen föreslås" },
        confidence: { type: "number", description: "Konfidensgrad 0–100 (standard 85)" }
      },
      required: ["objectId", "fieldName", "proposedValue"]
    }
  },
  {
    name: "validate_canvas_layout",
    description: "Geometrisk layout-validator. Kontrollerar om noder krockar, om pilar skär genom noder, eller om etiketter överlappar text.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID (eller namn)" },
        pageId: { type: "string", description: "Flikens ID (eller namn)" },
        spec: { type: "object", description: "Valfri CanvasSpec att validera direkt utan att spara" }
      }
    }
  },
  {
    name: "auto_layout_canvas",
    description: "Automatisk hierarkisk layout (Dagre) för en rittavla eller CanvasSpec. Beräknar optimala korsningsfria koordinater och ankarriktningar.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID (eller namn)" },
        pageId: { type: "string", description: "Flikens ID (eller namn)" },
        direction: { type: "string", enum: ["TB", "LR", "BT", "RL"], description: "Layoutriktning (TB = Top to Bottom, LR = Left to Right)" },
        nodeSpacing: { type: "number", description: "Minsta avstånd mellan noder i samma lager (standard 80)" },
        layerSpacing: { type: "number", description: "Minsta avstånd mellan hierarkiska lager (standard 140)" }
      },
      required: ["boardId", "pageId"]
    }
  },
  {
    name: "get_canvas_preview",
    description: "Hämta en visuell vektorbild (SVG) av en specifik rittavla/flik så att multimodala AI-agenter kan granska den visuella layouten.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Tavlans ID eller namn" },
        pageId: { type: "string", description: "Flikens ID eller namn" },
        lensId: {
          type: "string",
          enum: ["standard", "time", "lifecycle", "tempo", "seal", "dataclass", "deviation", "initiative"],
          description: "Valfri datadriven lins att färglägga och inkludera teckenförklaring för i SVG-exporten"
        },
        parameterId: { type: "string", description: "Valfritt Initiativ-ID när lensId='initiative'" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "get_matrix",
    description: "Generera korsmatris över APM-grafen (t.ex. Applikation×Förmåga inkl. uppåthärledning, Applikation×Information S/L/Ä med masterkonflikt-kontroll, Applikation×Komponent EOL, Team×Applikation, Applikation×Leverantör) med luckanalys överst.",
    inputSchema: {
      type: "object",
      properties: {
        preset: {
          type: "string",
          enum: ["app_x_capability", "app_x_information", "app_x_component", "team_x_app", "app_x_vendor", "custom"],
          description: "Matrisförval"
        },
        rowType: { type: "string" },
        colType: { type: "string" },
        transpose: { type: "boolean", description: "Transponera rader och kolumner" },
        gapsFirst: { type: "boolean", description: "Sortera luckor (utan koppling) överst/vänster" },
        domainId: { type: "string", description: "Valfritt Produktområde-ID" }
      }
    }
  },
  {
    name: "get_data_quality",
    description: "Hämta samlad datakvalitets- och förvaltningsrapport (kvalitetssigill per team, ägarlösa objekt, okända komponentversioner, TIME-avvikelser mot EOL, S/L/Ä-masterkonflikter och externa personuppgiftsflöden).",
    inputSchema: {
      type: "object",
      properties: {
        teamId: { type: "string", description: "Valfritt Team-ID" }
      }
    }
  },
  {
    name: "sync_component_eol",
    description: "Synkronisera livscykeldatum för Komponentversioner mot endoflife.date (med offline-fallback).",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Valfri produktslug (t.ex. postgresql, nodejs, apache-kafka)" }
      }
    }
  },
  {
    name: "list_initiatives",
    description: "Lista alla förändringsinitiativ (Kampanj › Slag), deras beslutsalternativ och villkorad/gällande påverkan.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "list_intersections",
    description: "Detektera skärningspunkter (hotspots: Konflikt, Samordning, Gemensamt beroende, Synergi, Okänd tid) mellan pågående initiativ.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_initiative_overlap",
    description: "Hämta överlappsvy (Förmåga × befintliga realiserare + pågående initiativ) inför Make-vs-Buy-utredning.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_derived_impact",
    description: "Traversera härledd påverkan i 1–3 led (BFS) för ett initiativ och specifikt beslutsalternativ, inklusive grafstyrka och kunskapsluckor.",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        maxHops: { type: "number", description: "1–3 led (standard 2)" },
        optionId: { type: "string", description: "Valfritt beslutsalternativ-ID" }
      },
      required: ["initiativeId"]
    }
  },
  {
    name: "list_requirement_libraries",
    description: "Lista versioner av det företagsgemensamma kravbiblioteket samt antal egna krav.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_requirements",
    description: "Hämta krav ur en specifik kravbiblioteksversion filtrerat på område eller leveransform (SaaS, Egen drift, On-prem).",
    inputSchema: {
      type: "object",
      properties: {
        versionNumber: { type: "number" },
        area: { type: "string" },
        leveransform: { type: "string", enum: ["SaaS", "Egen drift", "On-prem"] },
        initiativeId: { type: "string" }
      }
    }
  },
  {
    name: "compare_requirement_versions",
    description: "Jämför två versioner av kravbiblioteket (nya, ändrade och borttagna krav).",
    inputSchema: {
      type: "object",
      properties: {
        fromVersion: { type: "number" },
        toVersion: { type: "number" }
      },
      required: ["fromVersion", "toVersion"]
    }
  },
  {
    name: "list_proposals",
    description: "Lista granskningsköns strukturförslag och den aktiva avslags-ignoreringslistan.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["ALL", "pending", "accepted", "rejected"] },
        batchId: { type: "string" }
      }
    }
  },
  {
    name: "propose_relation",
    description: "Föreslå en ny eller borttagen relation i grafen som del av en granskningsbar omgång (respekterar avslags-ignoreringslistan).",
    inputSchema: {
      type: "object",
      properties: {
        batchId: { type: "string" },
        batchTitle: { type: "string" },
        action: { type: "string", enum: ["NyRelation", "TaBortRelation"] },
        sourceId: { type: "string" },
        targetId: { type: "string" },
        edgeType: { type: "string" },
        targetEdgeId: { type: "string" },
        coupling: { type: "number" },
        kontrakt: { type: "string" },
        rationale: { type: "string" },
        confidence: { type: "number" },
        dryRun: { type: "boolean" }
      },
      required: ["rationale"]
    }
  },
  {
    name: "propose_object",
    description: "Föreslå ett nytt arkitekturobjekt i en av de 11 kanoniska korgarna (respekterar avslags-ignoreringslistan).",
    inputSchema: {
      type: "object",
      properties: {
        batchId: { type: "string" },
        batchTitle: { type: "string" },
        type: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        rationale: { type: "string" },
        confidence: { type: "number" },
        dryRun: { type: "boolean" }
      },
      required: ["type", "name", "rationale"]
    }
  },
  {
    name: "propose_impacts",
    description: "Föreslå påverkansrader (Införs/Förändras/Avvecklas/Tar över/Ej påverkad) på ett initiativ i en samlad omgång, med krockkontroll ('Även i') och dryRun-stöd.",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        batchId: { type: "string" },
        batchTitle: { type: "string" },
        dryRun: { type: "boolean" },
        impacts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              objectId: { type: "string" },
              objectName: { type: "string" },
              objectType: { type: "string" },
              changeType: { type: "string", enum: ["Införs", "Förändras", "Avvecklas", "Tar över", "Ej påverkad"] },
              changeCategories: { type: "array", items: { type: "string" } },
              optionIds: { type: "array", items: { type: "string" } },
              replacesObjectId: { type: "string" },
              rationale: { type: "string" }
            },
            required: ["objectId", "objectName", "changeType"]
          }
        }
      },
      required: ["initiativeId", "impacts"]
    }
  },
  {
    name: "set_lens",
    description: "Aktivera och utvärdera en datadriven lins på en flik i EA Studio (t.ex. time, lifecycle, tempo, seal, dataclass, deviation, eller parametriserad initiative) och spara som flikens defaultLens.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        lensId: {
          type: "string",
          enum: ["standard", "time", "lifecycle", "tempo", "seal", "dataclass", "deviation", "domain", "initiative"]
        },
        parameterId: { type: "string", description: "Initiativ-ID när lensId='initiative'" },
        optionId: { type: "string", description: "Valfritt beslutsalternativ-ID när lensId='initiative'" }
      },
      required: ["boardId", "lensId"]
    }
  },
  {
    name: "compare_pages",
    description: "Jämför 2 till 10 flikar sida vid sida (t.ex. Nuläge, Omställning, Målbild eller Alternativ A/B) över objekt, förändringsstatus och relationer inkl. Ersätts av (replaces).",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageIds: { type: "array", items: { type: "string" }, description: "2–10 flik-IDn eller fliknamn (utelämna för alla flikar på tavlan)" },
        onlyDifferences: { type: "boolean", description: "Visa enbart rader med skillnader eller aktiv förändringsstatus" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "list_versions",
    description: "Lista sparade oföränderliga versionsögonblicksbilder (snapshots) för en flik.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "save_version",
    description: "Spara en namngiven, oföränderlig versionsögonblicksbild av en flik i EA Studio.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        label: { type: "string" },
        savedBy: { type: "string" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "restore_version",
    description: "Återställ en flik i EA Studio till en tidigare sparad versionsögonblicksbild.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        versionNumber: { type: "number" }
      },
      required: ["boardId", "versionNumber"]
    }
  },
  {
    name: "diff_page",
    description: "Beräkna strukturell diff (nya, borttagna och ändrade noder/relationer) för en flik mot en sparad version eller en annan flik.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        againstVersion: { type: "number" },
        againstPageId: { type: "string" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "delete_items",
    description: "Atomärt ta bort specifika noder (inklusive vidhängande pilar) och/eller relationer från en flik med revisionskontroll.",
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string" },
        pageId: { type: "string" },
        nodeIds: { type: "array", items: { type: "string" } },
        edgeIds: { type: "array", items: { type: "string" } },
        baseRevision: { type: "number" }
      },
      required: ["boardId"]
    }
  },
  {
    name: "scan_ecosystem_horizon_changes",
    description: "Kör proaktiv AI-omvärldsbevakning (Horizon Scanning) mot Leverantör, Produkt, Komponent (endoflife.date + CERT-SE/CISA KEV + M&A/licensskiften), beräkna SEK/h förmågeexponering, bryt kvalitetssigill vid hög risk och köa granskningsbara påverkansförslag.",
    inputSchema: {
      type: "object",
      properties: {
        minSeverity: { type: "string", enum: ["Critical", "High", "Medium", "Low"] },
        applyGovernanceEffects: { type: "boolean", description: "Standard true: bryt kvalitetssigill och köa strukturförslag för Critical/High" },
        customSignals: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              category: { type: "string" },
              severity: { type: "string", enum: ["Critical", "High", "Medium", "Low"] },
              sourceName: { type: "string" },
              targetKeywords: { type: "array", items: { type: "string" } },
              summary: { type: "string" },
              recommendedAction: { type: "string", enum: ["Migrate", "Eliminate", "Tolerate", "ReviewContract", "PatchImmediately"] }
            },
            required: ["title", "category", "severity", "sourceName", "targetKeywords", "summary", "recommendedAction"]
          }
        }
      }
    }
  },
  {
    name: "get_entra_sso_compliance",
    description: "Hämta Entra ID-kopplingar (entraAppIds), åtkomstägare (accessOwnerTeamId), utgående certifikat/hemligheter (<60 dgr) och maskinellt härledda oberoende belägg för kravet SAAS-IAM-001.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "ingest_entra_applications",
    description: "Matcha en dump av Microsoft Entra App Registrations / Enterprise Applications mot Applikation och Service, härled SSO-efterlevnad (SAAS-IAM-001) och skapa granskningsförslag för skugg-IT (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        dryRun: { type: "boolean", description: "Standard true (torrkörning utan att spara)" },
        agentSource: { type: "string" },
        entries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              appId: { type: "string" },
              displayName: { type: "string" },
              ssoMode: { type: "string" },
              publisherDomain: { type: "string" },
              assignedGroups: { type: "array", items: { type: "string" } },
              credentialExpiryDate: { type: "string" },
              isEnabled: { type: "boolean" }
            },
            required: ["appId", "displayName"]
          }
        }
      }
    }
  },
  {
    name: "scan_repo_versions",
    description: "Skanna byggmanifester (package.json, .csproj, pom.xml, pyproject.toml, Dockerfile) och/eller molnruntime-JSON för en Applikation/Service, matcha mot Komponentversion/endoflife.date och bryt kvalitetssigill vid EOL (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        targetObjectId: { type: "string", description: "ID på Applikation eller Service (t.ex. app-0)" },
        dryRun: { type: "boolean", description: "Standard true (torrkörning utan att mutera)" },
        artifacts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              fileName: { type: "string" },
              content: { type: "string" },
              sourceRef: { type: "string" }
            },
            required: ["fileName", "content"]
          }
        },
        cloudRuntime: { type: "object" }
      },
      required: ["targetObjectId"]
    }
  },
  {
    name: "get_product_domain_portfolio",
    description: "Hämta produktområdeshierarki (A8-02), ansvarstriangel (A8-03), områdesportfölj med Transition/Target (A8-01, A8-06), avvikelser (A8-07) samt hygienkö för områdeslösa vs gemensamma plattformsobjekt (A8-08).",
    inputSchema: {
      type: "object",
      properties: {
        domainId: { type: "string", description: "Valfritt Produktområde-ID (t.ex. dom-1)" },
        includeDescendants: { type: "boolean", description: "Inkludera underområden i upprullning (standard true)" }
      }
    }
  },
  {
    name: "get_cross_domain_seams",
    description: "Analysera tvärdomän-sömmar mellan produktområden med skjuvningskraft S = K·Δτ (A8-04) samt delade Förmågor och Informationsdomäner/dubbelmaster över områdesgräns (A8-05).",
    inputSchema: {
      type: "object",
      properties: {
        domainId: { type: "string", description: "Valfritt Produktområde-ID att filtrera på" }
      }
    }
  },
  {
    name: "get_procurement",
    description: "Hämta en eller flera upphandlingar/prövningar (Upphandling) under ett initiativ med kravurval, versionsnotis, P23-jävsstatus, prövade interna objekt (P24), Go/No-Go + Val-grindar och koncern-/infrakoncentrationsvarningar.",
    inputSchema: {
      type: "object",
      properties: {
        procurementId: { type: "string", description: "Specifikt Upphandlings-ID (t.ex. proc-billing-1)" },
        initiativeId: { type: "string", description: "Filtrera på Initiativ-ID om procurementId utelämnas" }
      }
    }
  },
  {
    name: "propose_requirements",
    description: "Lämna granskningsbara kravförslag (TypKrav) till en upphandling/initiativ med automatisk dubblettkontroll, versionsråd och P23-jävsnotis (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        procurementId: { type: "string" },
        dryRun: { type: "boolean", description: "Standard true" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              reqKey: { type: "string" },
              title: { type: "string" },
              area: { type: "string" },
              sheet: { type: "string", enum: ["1 Baskrav", "2 Funktionella krav", "3 Leverans- & SaaS-krav"] },
              requirementText: { type: "string" },
              typ: { type: "string", enum: ["Skall", "Bör", "Redogör"] },
              typMotivering: { type: "string" },
              isDriver: { type: "boolean" },
              acceptanceCriterion: { type: "string" },
              rationale: { type: "string" }
            },
            required: ["title", "requirementText"]
          }
        }
      },
      required: ["initiativeId", "items"]
    }
  },
  {
    name: "propose_procurement_reviews",
    description: "Skapa granskningsförslag (TypProvning, P24) för befintliga applikationer/servicar/komponenter som får rollbyte (Införs, Tar över, Förändras: Masterskap) i ett initiativ (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        initiativeId: { type: "string" },
        procurementId: { type: "string" },
        dryRun: { type: "boolean" }
      },
      required: ["initiativeId"]
    }
  },
  {
    name: "propose_candidate",
    description: "Föreslå en isolerad marknadskandidat (Produkt + Leverantör med isCandidate=true, legalName, domain, parentVendorId, infraOwnerId) för utredning i en upphandling (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        procurementId: { type: "string" },
        optionName: { type: "string" },
        vendorName: { type: "string" },
        legalName: { type: "string" },
        domain: { type: "string", description: "Normaliserad webbdomän, t.ex. 'brevo.com'" },
        parentVendorId: { type: "string" },
        infraOwnerId: { type: "string" },
        productName: { type: "string" },
        dryRun: { type: "boolean" }
      },
      required: ["procurementId", "optionName", "vendorName", "domain"]
    }
  },
  {
    name: "propose_sondering",
    description: "Lämna in ett sammansatt marknadssonderingsförslag (TypSondering: kandidatleverantör med domän + initiala kravbedömningar med belägg och källklass) till granskningskön (dryRun=true som standard).",
    inputSchema: {
      type: "object",
      properties: {
        procurementId: { type: "string" },
        optionName: { type: "string" },
        vendorName: { type: "string" },
        legalName: { type: "string" },
        domain: { type: "string" },
        parentVendorId: { type: "string" },
        infraOwnerId: { type: "string" },
        dryRun: { type: "boolean" },
        assessments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              reqKey: { type: "string" },
              varde: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt"] },
              kalla: { type: "string" },
              citat: { type: "string" },
              url: { type: "string" },
              konfidens: { type: "string", enum: ["Hög", "Medel", "Låg"] },
              kallklass: { type: "string", enum: ["Oberoende", "Leverantörens", "Egen"] }
            },
            required: ["reqKey", "varde", "kalla"]
          }
        }
      },
      required: ["procurementId", "optionName", "vendorName", "domain", "assessments"]
    }
  },
  {
    name: "get_decision_assessment",
    description: "Hämta fullständig jämförelsematris (Kravurval × Alternativ) för ett beslut eller en upphandling, med nuläge som referenslinje (↑/↓/=), drivkrafter (🎯), belägg per cell, källklassfördelning, konfliktflaggor (⚠) och automatiska metodiska iakttagelser (evidensasymmetri).",
    inputSchema: {
      type: "object",
      properties: {
        decisionOrProcId: { type: "string", description: "Besluts-ID (t.ex. dec-val-1) eller Upphandlings-ID (t.ex. proc-billing-1)" },
        procurementId: { type: "string" }
      },
      required: ["decisionOrProcId"]
    }
  },
  {
    name: "submit_decision_assessment",
    description: "Registrera eller föreslå kravbedömningar med strukturerade belägg och källklass för ett alternativ. Respekterar bekräftelseskydd (skriver aldrig över Bekräftat utan bekrafta=true) och P23-jävsspärr.",
    inputSchema: {
      type: "object",
      properties: {
        decisionOrProcId: { type: "string" },
        optionId: { type: "string" },
        actor: { type: "string" },
        dryRun: { type: "boolean", description: "Standard true" },
        rows: {
          type: "array",
          items: {
            type: "object",
            properties: {
              requirementId: { type: "string" },
              key: { type: "string" },
              varde: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt", "Ej bedömt"] },
              motivering: { type: "string" },
              atgard: { type: "string", enum: ["RFI-fråga", "Uteslutning", "ingen"] },
              bekrafta: { type: "boolean" },
              belagg: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    varde: { type: "string", enum: ["Uppfyllt", "Delvis", "Ej uppfyllt", "Okänt"] },
                    kalla: { type: "string" },
                    citat: { type: "string" },
                    url: { type: "string" },
                    konfidens: { type: "string", enum: ["Hög", "Medel", "Låg"] },
                    ursprung: { type: "string" },
                    kallklass: { type: "string", enum: ["Oberoende", "Leverantörens", "Egen"] }
                  },
                  required: ["varde", "kalla"]
                }
              }
            }
          }
        }
      },
      required: ["decisionOrProcId", "optionId", "rows"]
    }
  },
  {
    name: "list_questions",
    description: "Hämta det beräknade frågeregistret (T1–T8, A1–A8) där status (Besvaras / Delvis / Blockerad / Inte byggd / Utanför modellen) härleds dynamiskt ur >=50 % fälttäckning i grafen.",
    inputSchema: {
      type: "object",
      properties: {
        persona: { type: "string", description: "Valfri persona-kod (A1..A8)" },
        themeId: { type: "string", description: "Valfri temakod (T1..T8)" }
      }
    }
  },
  {
    name: "get_question_readiness",
    description: "Slå upp EN fråga i frågeregistret (t.ex. A1-15, A2-11, A8-04) inklusive exakt fälttäckning och listan av syskonfrågor som låses upp av samma fältinsats.",
    inputSchema: {
      type: "object",
      properties: {
        questionId: { type: "string" }
      },
      required: ["questionId"]
    }
  },
  {
    name: "get_data_quality_leverage",
    description: "Hämta MUST/SHOULD-kontraktsbrott, detekterade platshållarägare, tillitsprofil samt åtgärdslistan rangordnad efter Frågehävstång (vilket fält som låser upp flest blockerade arkitekturfrågor).",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "get_contract_template",
    description: "Hämta MUST/SHOULD-fältkontrakt, kardinalitetsregler och kopierbar JSON-exempelpayload (A7-02) för en eller samtliga EAObjectType.",
    inputSchema: {
      type: "object",
      properties: {
        objectType: { type: "string", description: "Valfri EAObjectType, t.ex. Applikation, Service, Komponent, Produktomrade" }
      }
    }
  }
];

export async function handleMcpJsonRpc(
  body: any,
  context: McpContext
): Promise<any> {
  const { jsonrpc, id, method, params } = body;

  if (jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: id || null,
      error: { code: -32600, message: "Ogiltigt format: jsonrpc måste vara '2.0'." }
    };
  }

  try {
    // 1. initialize
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false }
          },
          serverInfo: {
            name: "free-ea-studio-mcp",
            version: "1.0.0"
          }
        }
      };
    }

    // 2. tools/list
    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: MCP_TOOLS
        }
      };
    }

    // 3. prompts/list
    if (method === "prompts/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          prompts: [
            {
              name: "agent-guide",
              description: "Instruktioner för autonoma arkitekturagenter i EA-Studio."
            },
            {
              name: "model-guide",
              description: "Metamodellregler och klassificeringsguide."
            }
          ]
        }
      };
    }

    // 4. prompts/get
    if (method === "prompts/get") {
      const promptName = params?.name;
      const text = promptName === "model-guide" ? MODEL_GUIDE : AGENT_GUIDE;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          messages: [
            {
              role: "user",
              content: { type: "text", text }
            }
          ]
        }
      };
    }

    // 5. tools/call
    if (method === "tools/call") {
      const toolName = params?.name;
      const args = params?.arguments || {};

      let resultText = "";

      switch (toolName) {
        case "get_agent_guide": {
          resultText = AGENT_GUIDE;
          break;
        }

        case "get_model_guide": {
          resultText = MODEL_GUIDE;
          break;
        }

        case "get_vocabulary": {
          resultText = JSON.stringify({
            objectTypes: [
              { kind: "process", label: "Process", layer: "business" },
              { kind: "actor", label: "Aktör", layer: "business" },
              { kind: "team", label: "Team", layer: "business" },
              { kind: "person", label: "Person", layer: "business" },
              { kind: "vendor", label: "Leverantör", layer: "business" },
              { kind: "role", label: "Roll", layer: "business" },
              { kind: "service", label: "Verksamhetstjänst", layer: "business" },
              { kind: "application", label: "Applikation", layer: "application" },
              { kind: "integration", label: "Integration", layer: "application" },
              { kind: "applicationService", label: "Applikationstjänst", layer: "application" },
              { kind: "component", label: "Komponent", layer: "application" },
              { kind: "information", label: "Informationsobjekt", layer: "business" },
              { kind: "technology", label: "Tekniknod", layer: "technology" },
              { kind: "productArea", label: "Produktområde (Domän)", layer: "strategy" },
              { kind: "capability", label: "Förmåga", layer: "strategy" },
              { kind: "goal", label: "Mål", layer: "strategy" },
              { kind: "outcome", label: "Utfall", layer: "strategy" }
            ],
            relationTypes: [
              { kind: "precedes", label: "Kommer före" },
              { kind: "serves", label: "Betjänar" },
              { kind: "realizes", label: "Realiserar" },
              { kind: "supports", label: "Stödjer" },
              { kind: "dependsOn", label: "Kritiskt beroende (Blast Radius)" },
              { kind: "dataFlow", label: "Dataflöde / Integration" },
              { kind: "composition", label: "Består av" },
              { kind: "replaces", label: "Ersätts av (Generationsväxling)" },
              { kind: "association", label: "Relaterar till" }
            ]
          }, null, 2);
          break;
        }

        case "list_boards": {
          const activeBoards = await getActiveBoards(context);
          const boards = activeBoards.map(b => ({
            id: b.id,
            name: b.name,
            pages: (b.pages || []).map((p: any) => ({
              id: p.id,
              name: p.name,
              architectureState: p.architectureState || "target",
              reviewStatus: p.reviewStatus || "draft",
              nodesCount: p.nodes?.length || 0,
              edgesCount: p.edges?.length || 0
            }))
          }));
          resultText = JSON.stringify(boards, null, 2);
          break;
        }

        case "get_page": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Fliken hittades inte på tavlan '${board.name}'.`);
          resultText = JSON.stringify({ boardId: board.id, boardName: board.name, ...page }, null, 2);
          break;
        }

        case "describe_page": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Fliken hittades inte på tavlan '${board.name}'.`);

          const nodeSummary = (page.nodes || [])
            .map((n: any) => `• [${n.type || "node"}] ${n.data?.label || "Namnlös"} ${n.data?.reference ? "(APM-knuten: " + n.data.reference + ")" : ""}`)
            .join("\n");
          const edgeSummary = (page.edges || [])
            .map((e: any) => `• ${e.source} -> ${e.target} (${e.data?.relationType || "association"}${e.data?.label ? ": " + e.data.label : ""})`)
            .join("\n");

          resultText = `Flik: ${page.name} (Status: ${page.architectureState || "target"} / ${page.reviewStatus || "draft"})\nTavla: ${board.name}\n\nElement (${page.nodes?.length || 0}):\n${nodeSummary || "Inga element"}\n\nKopplingar (${page.edges?.length || 0}):\n${edgeSummary || "Inga kopplingar"}`;
          break;
        }

        case "apply_spec": {
          await getActiveBoards(context);
          const graphData = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG, edges: DEFAULT_CANONICAL_EDGES };
          const spec: CanvasSpec = args.spec || args;
          const specResult = await SpecBuilder.applySpec(spec, context.boardsDb, context.db, {
            apmNodes: graphData.nodes,
            onPageUpdated: context.onPageUpdated
          });
          resultText = JSON.stringify(specResult, null, 2);
          break;
        }

        case "find_apm": {
          const graphData = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG, edges: DEFAULT_CANONICAL_EDGES };
          const q = String(args.query || "").toLowerCase();
          const typeFilter = args.type ? String(args.type).trim().toLowerCase() : "";

          const normalizeType = (t: string) => {
            const lower = t.toLowerCase();
            if (lower === "tjänst" || lower === "tjanst") return "service";
            if (lower === "förmåga" || lower === "formaga") return "capability";
            return lower;
          };

          const matches = (graphData.nodes || []).filter((item: any) => {
            const itemName = String(item.name || "").toLowerCase();
            const itemId = String(item.id || "").toLowerCase();
            const itemDesc = String(item.description || item.desc || "").toLowerCase();
            const itemType = String(item.type || "").toLowerCase();

            const queryMatch = !q || itemName.includes(q) || itemId.includes(q) || itemDesc.includes(q);
            const typeMatch = !typeFilter || normalizeType(itemType) === normalizeType(typeFilter) || itemType.includes(typeFilter);
            return queryMatch && typeMatch;
          });
          resultText = JSON.stringify(matches, null, 2);
          break;
        }

        case "compare_apm": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          const graphData = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG, edges: DEFAULT_CANONICAL_EDGES };

          const apmIdToNodeMap = new Map<string, any>();
          (page.nodes || []).forEach((n: any) => {
            const ref = n.data?.reference || n.data?.apmId;
            if (ref) apmIdToNodeMap.set(ref, n);
          });

          const drawnPairs = new Set<string>();
          (page.edges || []).forEach((e: any) => {
            const src = page.nodes.find((n: any) => n.id === e.source);
            const tgt = page.nodes.find((n: any) => n.id === e.target);
            const srcRef = src?.data?.reference || src?.data?.apmId;
            const tgtRef = tgt?.data?.reference || tgt?.data?.apmId;
            if (srcRef && tgtRef) drawnPairs.add(`${srcRef}->${tgtRef}`);
          });

          const missing: any[] = [];
          const canonicalPairs = new Set<string>();
          (graphData.edges || []).forEach((r: any) => {
            canonicalPairs.add(`${r.sourceId}->${r.targetId}`);
            if (apmIdToNodeMap.has(r.sourceId) && apmIdToNodeMap.has(r.targetId)) {
              if (!drawnPairs.has(`${r.sourceId}->${r.targetId}`)) {
                const srcName = graphData.nodes.find((n: any) => n.id === r.sourceId)?.name || r.sourceId;
                const tgtName = graphData.nodes.find((n: any) => n.id === r.targetId)?.name || r.targetId;
                missing.push({
                  sourceApmId: r.sourceId,
                  targetApmId: r.targetId,
                  type: r.type,
                  label: r.kontrakt || `${srcName} -> ${tgtName}`
                });
              }
            }
          });

          const sketchOnly = Array.from(drawnPairs).filter(pair => !canonicalPairs.has(pair));

          resultText = JSON.stringify({
            verifiedConnections: drawnPairs.size - sketchOnly.length,
            missingCanonicalRelations: missing,
            sketchOnlyRelations: sketchOnly,
            diffCount: missing.length + sketchOnly.length
          }, null, 2);
          break;
        }

        case "undo": {
          await getActiveBoards(context);
          const undoResult = await SpecBuilder.undo(args.changeId, context.boardsDb, context.db, {
            onPageUpdated: context.onPageUpdated
          });
          resultText = JSON.stringify(undoResult, null, 2);
          break;
        }

        case "propose_field_value": {
          if (!context.createProposal) {
            throw new Error("Förslags-API (createProposal) är inte aktiverat i denna MCP-kontext.");
          }
          const created = await context.createProposal({
            objectId: String(args.objectId),
            fieldName: String(args.fieldName),
            proposedValue: String(args.proposedValue),
            source: args.source ? String(args.source) : "MCP Agent",
            rationale: args.rationale ? String(args.rationale) : "Föreslaget via MCP propose_field_value",
            confidence: typeof args.confidence === "number" ? args.confidence : 85,
            agentSource: "MCP Agent (propose_field_value)"
          });
          resultText = JSON.stringify(created, null, 2);
          break;
        }

        case "validate_canvas_layout": {
          if (args.spec) {
            const validation = LayoutValidator.validate(args.spec);
            resultText = JSON.stringify(validation, null, 2);
            break;
          }
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Flik '${args.pageId}' hittades inte.`);

          const isContainer = (type?: string) =>
            type === "groupNode" || type === "swimlaneNode" || type === "group" || type === "swimlane" || type === "stickyNode";
          const specFromPage: CanvasSpec = {
            board: board.name,
            page: { name: page.name },
            nodes: (page.nodes || [])
              .filter((n: any) => !isContainer(n.type))
              .map((n: any) => ({
                key: n.id,
                kind: n.type,
                name: n.data?.label || n.id,
                x: n.position?.x ?? 0,
                y: n.position?.y ?? 0,
                width: n.width || n.style?.width || 200,
                height: n.height || n.style?.height || 80
              })),
            edges: (page.edges || []).map((e: any) => ({
              from: e.source,
              to: e.target,
              kind: e.data?.relationType || e.kind || "association",
              label: e.data?.label || e.label || "",
              routing: e.data?.routing || "orthogonal",
              waypoints: e.data?.waypoints,
              anchors: [e.sourceHandle || "bottom", e.targetHandle || "top"]
            })) as any
          };

          const validation = LayoutValidator.validate(specFromPage);
          resultText = JSON.stringify(validation, null, 2);
          break;
        }

        case "auto_layout_canvas": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Flik '${args.pageId}' hittades inte.`);

          const specToLayout: CanvasSpec = {
            board: board.name,
            boardId: board.id,
            folderId: board.folderId,
            page: {
              id: page.id,
              name: page.name,
              architectureState: page.architectureState,
              reviewStatus: page.reviewStatus
            },
            autoLayout: true,
            layoutDirection: args.direction || "TB",
            layoutOptions: {
              direction: args.direction || "TB",
              nodeSpacing: args.nodeSpacing,
              layerSpacing: args.layerSpacing
            },
            nodes: (page.nodes || []).map((n: any) => ({
              key: n.id,
              kind: n.type,
              name: n.data?.label || n.id,
              description: n.data?.description,
              apm: n.data?.reference,
              color: n.data?.color,
              width: n.width || n.style?.width,
              height: n.height || n.style?.height
            })),
            edges: (page.edges || []).map((e: any) => ({
              from: e.source,
              to: e.target,
              kind: e.data?.relationType || e.kind || "association",
              label: e.data?.label || e.label || ""
            }))
          };

          const graphData = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG, edges: DEFAULT_CANONICAL_EDGES };
          const specResult = await SpecBuilder.applySpec(specToLayout, context.boardsDb, context.db, {
            apmNodes: graphData.nodes,
            onPageUpdated: context.onPageUpdated
          });
          resultText = JSON.stringify(specResult, null, 2);
          break;
        }

        case "get_canvas_preview": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error(`Flik '${args.pageId}' hittades inte.`);

          const activeLensId = (args.lensId || page.defaultLens || "standard") as LensId;
          let lensEvaluation = undefined;
          if (activeLensId && activeLensId !== "standard") {
            const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
            lensEvaluation = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
              lensId: activeLensId,
              parameterId: args.parameterId || page.defaultLensParameterId,
              optionId: page.defaultLensOptionId
            });
          }

          const svg = generateCanvasSvg(page.nodes || [], page.edges || [], page.name || "Canvas Preview", {
            lensEvaluation
          });
          resultText = JSON.stringify({
            boardId: board.id,
            boardName: board.name,
            pageId: page.id,
            pageName: page.name,
            activeLens: activeLensId,
            nodesCount: page.nodes?.length || 0,
            edgesCount: page.edges?.length || 0,
            svgLength: svg.length,
            svg
          }, null, 2);
          break;
        }

        case "get_matrix": {
          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const matrix = buildCrossMatrix(graph.nodes, graph.edges, {
            preset: (args.preset || "app_x_capability") as MatrixPresetId,
            rowType: args.rowType,
            colType: args.colType,
            transpose: Boolean(args.transpose),
            gapsFirst: args.gapsFirst !== false,
            domainId: args.domainId
          });
          resultText = JSON.stringify(matrix, null, 2);
          break;
        }

        case "get_data_quality": {
          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const stewardship = buildStewardshipAndQualitySummary(graph.nodes, graph.edges, args.teamId);
          const lifecycle = buildLifecycleHorizonReport(graph.nodes, graph.edges);
          const infoMatrix = buildCrossMatrix(graph.nodes, graph.edges, { preset: "app_x_information" });
          const integrations = analyzeIntegrationsAndExternalFlows(graph.nodes, graph.edges);

          resultText = JSON.stringify({
            stewardship: {
              totalTracked: stewardship.totalTracked,
              confirmedCount: stewardship.confirmedCount,
              needsReviewCount: stewardship.needsReviewCount,
              unconfirmedCount: stewardship.unconfirmedCount,
              orphanObjects: stewardship.orphanObjects,
              byTeam: stewardship.byTeam
            },
            lifecycleGaps: {
              unknownVersionGaps: lifecycle.unknownVersionGaps,
              timeToReview: lifecycle.timeToReview.map(t => ({
                appId: t.appId,
                appName: t.appName,
                timeAction: t.timeAction,
                riskLevel: t.riskLevel,
                governingComponent: t.governingComponent
              })),
              alreadyExpiredCount: lifecycle.alreadyExpired.length
            },
            informationMasterAnomalies: infoMatrix.anomalies,
            externalPersonalDataFlows: integrations.externalPersonalDataFlows.map(f => ({
              id: f.id,
              name: f.name,
              counterpartOrgType: f.counterpartOrgType,
              dpaMissingWarning: f.dpaMissingWarning
            }))
          }, null, 2);
          break;
        }

        case "sync_component_eol": {
          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const synced = await syncEndOfLifeProducts(graph.nodes, args.slug);
          resultText = JSON.stringify(synced, null, 2);
          break;
        }

        case "list_initiatives": {
          resultText = JSON.stringify(listInitiatives(), null, 2);
          break;
        }

        case "list_intersections": {
          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          resultText = JSON.stringify({ intersections: detectPortfolioIntersections(graph.nodes, graph.edges) }, null, 2);
          break;
        }

        case "get_initiative_overlap": {
          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          resultText = JSON.stringify({ overlap: getInitiativeCapabilityOverlap(graph.nodes, graph.edges) }, null, 2);
          break;
        }

        case "get_derived_impact": {
          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const derived = getDerivedImpactBfs(args.initiativeId, graph.nodes, graph.edges, {
            maxHops: args.maxHops,
            optionId: args.optionId
          });
          resultText = JSON.stringify(derived, null, 2);
          break;
        }

        case "list_requirement_libraries": {
          resultText = JSON.stringify(listRequirementLibraryVersions(), null, 2);
          break;
        }

        case "get_requirements": {
          resultText = JSON.stringify(
            getRequirementsForVersion({
              versionNumber: args.versionNumber,
              area: args.area,
              leveransform: args.leveransform as DeliveryForm | undefined,
              initiativeId: args.initiativeId
            }),
            null,
            2
          );
          break;
        }

        case "compare_requirement_versions": {
          resultText = JSON.stringify(compareRequirementVersions(Number(args.fromVersion), Number(args.toVersion)), null, 2);
          break;
        }

        case "list_proposals": {
          resultText = JSON.stringify(listStructuralProposals(args.status, args.batchId), null, 2);
          break;
        }

        case "propose_relation": {
          const kind = args.action === "TaBortRelation" ? "TaBortRelation" : "NyRelation";
          const res = submitStructuralProposalsBatch({
            batchId: args.batchId,
            batchTitle: args.batchTitle || "MCP Relationsförslag",
            agentSource: "MCP Agent",
            dryRun: Boolean(args.dryRun),
            items: [
              {
                proposalKind: kind,
                confidence: args.confidence ?? 85,
                rationale: args.rationale,
                targetEdgeId: args.targetEdgeId,
                edgePayload: kind === "NyRelation"
                  ? {
                      id: `edge-mcp-${Date.now()}`,
                      sourceId: args.sourceId,
                      targetId: args.targetId,
                      type: args.edgeType || "INTEGRATES",
                      coupling: args.coupling,
                      kontrakt: args.kontrakt
                    }
                  : undefined
              }
            ]
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_object": {
          const res = submitStructuralProposalsBatch({
            batchId: args.batchId,
            batchTitle: args.batchTitle || "MCP Objektförslag",
            agentSource: "MCP Agent",
            dryRun: Boolean(args.dryRun),
            items: [
              {
                proposalKind: "NyttObjekt",
                confidence: args.confidence ?? 85,
                rationale: args.rationale,
                nodePayload: {
                  id: `node-mcp-${Date.now()}`,
                  type: args.type,
                  name: args.name,
                  description: args.description || ""
                }
              }
            ]
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_impacts": {
          const res = submitStructuralProposalsBatch({
            batchId: args.batchId,
            batchTitle: args.batchTitle || `Påverkansförslag för ${args.initiativeId}`,
            agentSource: "MCP Impact Agent",
            dryRun: Boolean(args.dryRun),
            alsoAffectedLookup: findOtherInitiativesTouchingObject,
            items: (args.impacts || []).map((imp: any) => ({
              proposalKind: "Paverkan" as const,
              confidence: 88,
              rationale: imp.rationale || `Föreslagen påverkan (${imp.changeType})`,
              impactPayload: {
                initiativeId: args.initiativeId,
                objectId: imp.objectId,
                objectName: imp.objectName,
                objectType: imp.objectType || "Applikation",
                changeType: imp.changeType,
                changeCategories: imp.changeCategories,
                optionIds: imp.optionIds,
                replacesObjectId: imp.replacesObjectId
              }
            }))
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "set_lens": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          page.defaultLens = args.lensId;
          page.defaultLensParameterId = args.parameterId || undefined;
          page.defaultLensOptionId = args.optionId || undefined;

          if (context.db) {
            try {
              await context.db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
            } catch (e) {
              console.warn("[MCP set_lens] Firestore sync warning:", e);
            }
          }

          const graph = context.getGraph ? await context.getGraph() : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const evalRes = evaluatePageLens(page.nodes || [], page.edges || [], graph.nodes, graph.edges, {
            lensId: args.lensId as LensId,
            parameterId: args.parameterId,
            optionId: args.optionId
          });
          resultText = JSON.stringify(evalRes, null, 2);
          break;
        }

        case "compare_pages": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const cmp = compareBoardPages(board, args.pageIds, Boolean(args.onlyDifferences));
          resultText = JSON.stringify(cmp, null, 2);
          break;
        }

        case "list_versions": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          resultText = JSON.stringify({ versions: listPageVersions(board.id, page.id) }, null, 2);
          break;
        }

        case "save_version": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          const snap = savePageVersion(board, page, { label: args.label, savedBy: args.savedBy || "MCP Agent" });
          resultText = JSON.stringify(snap, null, 2);
          break;
        }

        case "restore_version": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          const snap = restorePageVersion(board, page, Number(args.versionNumber));
          if (context.db) {
            try {
              await context.db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
            } catch {}
          }
          if (context.onPageUpdated) {
            context.onPageUpdated(board.id, page.id, page.nodes, page.edges);
          }
          resultText = JSON.stringify({ restored: true, versionNumber: snap.versionNumber, revision: page.revision }, null, 2);
          break;
        }

        case "diff_page": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          let baseNodes: any[] = [];
          let baseEdges: any[] = [];
          let baseLabel = "Tom baslinje";

          if (args.againstVersion !== undefined) {
            const vers = listPageVersions(board.id, page.id);
            const v = vers.find(x => x.versionNumber === Number(args.againstVersion));
            if (!v) throw new Error(`Version v${args.againstVersion} hittades inte.`);
            baseNodes = v.nodes;
            baseEdges = v.edges;
            baseLabel = v.label;
          } else if (args.againstPageId) {
            const other = board.pages.find(
              (p: any) => p.id === args.againstPageId || p.name.toLowerCase() === String(args.againstPageId).toLowerCase()
            );
            if (!other) throw new Error(`Jämförelseflik '${args.againstPageId}' hittades inte.`);
            baseNodes = other.nodes || [];
            baseEdges = other.edges || [];
            baseLabel = other.name;
          } else {
            const vers = listPageVersions(board.id, page.id);
            if (vers.length > 0) {
              baseNodes = vers[0].nodes;
              baseEdges = vers[0].edges;
              baseLabel = vers[0].label;
            }
          }

          const diff = diffTwoNodeEdgeSets(
            board.id,
            page.id,
            baseLabel,
            baseNodes,
            baseEdges,
            page.name,
            page.nodes || [],
            page.edges || []
          );
          resultText = JSON.stringify(diff, null, 2);
          break;
        }

        case "delete_items": {
          const activeBoards = await getActiveBoards(context);
          const board = activeBoards.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");
          if (page.reviewStatus === "reviewed") {
            throw new Error(`Fliken '${page.name}' är fastställd/låst och kan inte ändras.`);
          }
          if (args.baseRevision !== undefined && typeof page.revision === "number" && page.revision !== args.baseRevision) {
            throw new Error(`Revisionskonflikt: förväntade ${args.baseRevision}, men flikens revision är ${page.revision}.`);
          }
          const delRes = deletePageItems(page, { nodeIds: args.nodeIds, edgeIds: args.edgeIds });
          if (context.db) {
            try {
              await context.db.collection("boards").doc(board.id).set(JSON.parse(JSON.stringify(board)), { merge: true });
            } catch {}
          }
          if (context.onPageUpdated) {
            context.onPageUpdated(board.id, page.id, page.nodes, page.edges);
          }
          resultText = JSON.stringify({ success: true, ...delRes }, null, 2);
          break;
        }

        case "scan_ecosystem_horizon_changes": {
          const fallbackGraph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const adapter: GraphStoreAdapter = context.graphStoreAdapter || {
            getGraph: async () => fallbackGraph,
            upsertNode: async n => n,
            deleteNode: async () => {},
            upsertEdge: async e => e,
            deleteEdge: async () => {}
          };
          const scanReport = await runEcosystemHorizonScan(adapter, {
            minSeverity: args.minSeverity,
            applyGovernanceEffects: args.applyGovernanceEffects !== false,
            customSignals: args.customSignals
          });
          resultText = JSON.stringify(scanReport, null, 2);
          break;
        }

        case "get_entra_sso_compliance": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          resultText = JSON.stringify(buildEntraSsoOverview(graph.nodes), null, 2);
          break;
        }

        case "ingest_entra_applications": {
          const fallbackGraph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const adapter: GraphStoreAdapter = context.graphStoreAdapter || {
            getGraph: async () => fallbackGraph,
            upsertNode: async n => n,
            deleteNode: async () => {},
            upsertEdge: async e => e,
            deleteEdge: async () => {}
          };
          const entries = Array.isArray(args.entries) && args.entries.length > 0 ? args.entries : SAMPLE_ENTRA_APP_DUMP;
          const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
          const res = await ingestEntraApplications(adapter, entries, {
            dryRun,
            agentSource: args.agentSource || "MCP Entra Ingest"
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "scan_repo_versions": {
          const fallbackGraph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const adapter: GraphStoreAdapter = context.graphStoreAdapter || {
            getGraph: async () => fallbackGraph,
            upsertNode: async n => n,
            deleteNode: async () => {},
            upsertEdge: async e => e,
            deleteEdge: async () => {}
          };
          const dryRun = args.dryRun !== undefined ? Boolean(args.dryRun) : true;
          const res = await scanAndIngestVersions(adapter, {
            targetObjectId: String(args.targetObjectId),
            artifacts: args.artifacts,
            cloudRuntime: args.cloudRuntime,
            dryRun
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_product_domain_portfolio": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const res = buildProductDomainPortfolio(graph.nodes, graph.edges, {
            domainId: args.domainId ? String(args.domainId) : undefined,
            includeDescendants: args.includeDescendants !== false
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_cross_domain_seams": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const res = buildCrossDomainSeamsAndOverlap(
            graph.nodes,
            graph.edges,
            args.domainId ? String(args.domainId) : undefined
          );
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_procurement": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          if (args.procurementId) {
            resultText = JSON.stringify(getProcurementDetail(String(args.procurementId), graph.nodes), null, 2);
          } else {
            resultText = JSON.stringify(
              { procurements: listProcurements(args.initiativeId ? String(args.initiativeId) : undefined, graph.nodes) },
              null,
              2
            );
          }
          break;
        }

        case "propose_requirements": {
          const res = proposeRequirementsWithChecks({
            initiativeId: String(args.initiativeId),
            procurementId: args.procurementId ? String(args.procurementId) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
            items: Array.isArray(args.items) ? args.items : []
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_procurement_reviews": {
          const res = proposeProcurementReviewsForRoleChanges(String(args.initiativeId), {
            procurementId: args.procurementId ? String(args.procurementId) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_candidate": {
          const res = proposeMarketCandidate({
            procurementId: String(args.procurementId),
            optionName: String(args.optionName),
            vendorName: String(args.vendorName),
            legalName: args.legalName ? String(args.legalName) : undefined,
            domain: String(args.domain),
            parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
            infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
            productName: args.productName ? String(args.productName) : undefined,
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "propose_sondering": {
          const res = proposeMarketCandidate({
            procurementId: String(args.procurementId),
            optionName: String(args.optionName),
            vendorName: String(args.vendorName),
            legalName: args.legalName ? String(args.legalName) : undefined,
            domain: String(args.domain),
            parentVendorId: args.parentVendorId ? String(args.parentVendorId) : undefined,
            infraOwnerId: args.infraOwnerId ? String(args.infraOwnerId) : undefined,
            assessments: Array.isArray(args.assessments) ? args.assessments : [],
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true
          });
          resultText = JSON.stringify(res, null, 2);
          break;
        }

        case "get_decision_assessment": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const matrix = buildDecisionComparisonMatrix(
            String(args.decisionOrProcId),
            graph.nodes,
            args.procurementId ? String(args.procurementId) : undefined
          );
          resultText = JSON.stringify(matrix, null, 2);
          break;
        }

        case "submit_decision_assessment": {
          const out = submitDecisionAssessments({
            decisionOrProcId: String(args.decisionOrProcId),
            optionId: String(args.optionId),
            actor: args.actor ? String(args.actor) : "MCP Bedömningsagent",
            dryRun: args.dryRun !== undefined ? Boolean(args.dryRun) : true,
            rows: Array.isArray(args.rows) ? args.rows : []
          });
          resultText = JSON.stringify(out, null, 2);
          break;
        }

        case "list_questions": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const report = buildQuestionRegistryReport(graph.nodes, graph.edges, {
            personas: args.persona ? [String(args.persona)] : undefined,
            themeId: args.themeId ? String(args.themeId) : undefined
          });
          resultText = JSON.stringify(report, null, 2);
          break;
        }

        case "get_question_readiness": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          const det = getQuestionDetailById(String(args.questionId), graph.nodes, graph.edges);
          if (!det) throw new Error(`Fråga '${args.questionId}' hittades inte.`);
          resultText = JSON.stringify(det, null, 2);
          break;
        }

        case "get_data_quality_leverage": {
          const graph = context.getGraph
            ? await context.getGraph()
            : { nodes: DEFAULT_APM_CATALOG as any[], edges: DEFAULT_CANONICAL_EDGES as any[] };
          resultText = JSON.stringify(buildDataQualityAndLeverageReport(graph.nodes, graph.edges), null, 2);
          break;
        }

        case "get_contract_template": {
          if (args.objectType) {
            const tpl = getObjectContractTemplate(String(args.objectType));
            if (!tpl) throw new Error(`Okänd objekttyp '${args.objectType}'.`);
            resultText = JSON.stringify(tpl, null, 2);
          } else {
            resultText = JSON.stringify({ templates: listObjectContractTemplates() }, null, 2);
          }
          break;
        }

        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Okänt MCP-verktyg: '${toolName}'.` }
          };
      }

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: resultText
            }
          ]
        }
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Okänd JSON-RPC metod: '${method}'.` }
    };
  } catch (err: any) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: err.message || "Ett internt serverfel inträffade vid MCP-körning."
      }
    };
  }
}
