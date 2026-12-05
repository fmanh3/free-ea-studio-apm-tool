import { AGENT_GUIDE, MODEL_GUIDE } from "./guides";
import { SpecBuilder, type CanvasSpec } from "./specBuilder";

export interface McpContext {
  boardsDb: any[];
  db?: any;
}

// Canonical APM Catalog for search and compare
const APM_CATALOG = [
  { id: "sys-1", name: "Kundportal", type: "Applikation", tempo: 1, criticality: "High", desc: "Mina Sidor webbgränssnitt." },
  { id: "sys-2", name: "Betalningsmotor", type: "Applikation", tempo: 24, criticality: "Critical", desc: "Kärnmotor för transaktioner." },
  { id: "sys-3", name: "Gamla Reskontran", type: "Applikation", tempo: 60, criticality: "High", desc: "COBOL-baserad bokföring." },
  { id: "sys-4", name: "CRM Core", type: "Applikation", tempo: 12, criticality: "Medium", desc: "Salesforce CRM-kundregister." },
  { id: "sys-5", name: "Mina Sidor API", type: "Tjänst", tempo: 1, criticality: "High", desc: "Exponerat REST-API för självbetjäning." },
  { id: "sys-6", name: "Utbetalningsmotor Core", type: "Applikation", tempo: 18, criticality: "Critical", desc: "Backend-motor för filbaserade bankutbetalningar." },
  { id: "team-0", name: "Team Customer Portal", type: "Team", tempo: 1, criticality: "High", desc: "Ansvarigt produktteam för kundportalen och webbappar." },
  { id: "team-1", name: "Team Billing Hub", type: "Team", tempo: 6, criticality: "Critical", desc: "Team som förvaltar betalnings- och fakturamotorer." },
  { id: "vendor-1", name: "Microsoft Corp", type: "Leverantor", desc: "Strategisk molnleverantör för Azure och Microsoft 365." },
  { id: "person-1", name: "Anna Lindqvist (CISO)", type: "Person", desc: "Chief Information Security Officer med övergripande säkerhetsansvar." },
  { id: "person-2", name: "Erik Bergström (Lead EA)", type: "Person", desc: "Chefsarkitekt och ansvarig för målbildsarkitektur." },
  { id: "integ-1", name: "Payment Gateway REST API v2", type: "Integration", tempo: 6, criticality: "Critical", desc: "Officiellt REST-gränssnitt för transaktioner." },
  { id: "info-1", name: "Customer Profiles", type: "Information", desc: "Auktoritär kundinformationsdomän (GDPR-klassad C3)." }
];

const CANONICAL_APM_RELATIONS = [
  { sourceApmId: "sys-1", targetApmId: "sys-2", type: "dependsOn", label: "Kundportal -> Betalningsmotor" },
  { sourceApmId: "sys-2", targetApmId: "sys-3", type: "dependsOn", label: "Betalningsmotor -> Gamla Reskontran" },
  { sourceApmId: "sys-1", targetApmId: "sys-4", type: "dataFlow", label: "Kundportal -> CRM Core" },
  { sourceApmId: "sys-2", targetApmId: "sys-6", type: "dependsOn", label: "Betalningsmotor -> Utbetalningsmotor Core" }
];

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
        pageId: { type: "string", description: "Flikens ID eller namn" }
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
        pageId: { type: "string", description: "Flikens ID eller namn" }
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
              apm: { type: "string", description: "Valfritt APM-register-ID (t.ex. sys-1) för direkt knytning" }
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
        pageId: { type: "string", description: "Flikens ID eller namn" }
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
              { kind: "association", label: "Relaterar till" }
            ]
          }, null, 2);
          break;
        }

        case "list_boards": {
          const boards = context.boardsDb.map(b => ({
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
          const board = context.boardsDb.find(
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
          const board = context.boardsDb.find(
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
          const spec: CanvasSpec = args.spec || args;
          const specResult = await SpecBuilder.applySpec(spec, context.boardsDb, context.db);
          resultText = JSON.stringify(specResult, null, 2);
          break;
        }

        case "find_apm": {
          const q = String(args.query || "").toLowerCase();
          const matches = APM_CATALOG.filter(
            item =>
              item.name.toLowerCase().includes(q) ||
              item.id.toLowerCase().includes(q) ||
              item.desc.toLowerCase().includes(q)
          );
          resultText = JSON.stringify(matches, null, 2);
          break;
        }

        case "compare_apm": {
          const board = context.boardsDb.find(
            b => b.id === args.boardId || b.name.toLowerCase() === String(args.boardId).toLowerCase()
          );
          if (!board) throw new Error(`Board '${args.boardId}' hittades inte.`);
          const page = args.pageId
            ? board.pages.find((p: any) => p.id === args.pageId || p.name.toLowerCase() === String(args.pageId).toLowerCase())
            : board.pages[0];
          if (!page) throw new Error("Flik hittades inte.");

          const apmIdToNodeMap = new Map<string, any>();
          (page.nodes || []).forEach((n: any) => {
            const ref = n.data?.reference || n.data?.apmId;
            if (ref) apmIdToNodeMap.set(ref, n);
          });

          const drawnPairs = new Set<string>();
          (page.edges || []).forEach((e: any) => {
            const src = page.nodes.find((n: any) => n.id === e.source);
            const tgt = page.nodes.find((n: any) => n.id === e.target);
            const srcRef = src?.data?.reference;
            const tgtRef = tgt?.data?.reference;
            if (srcRef && tgtRef) drawnPairs.add(`${srcRef}->${tgtRef}`);
          });

          const missing: any[] = [];
          CANONICAL_APM_RELATIONS.forEach(r => {
            if (apmIdToNodeMap.has(r.sourceApmId) && apmIdToNodeMap.has(r.targetApmId)) {
              if (!drawnPairs.has(`${r.sourceApmId}->${r.targetApmId}`)) {
                missing.push(r);
              }
            }
          });

          resultText = JSON.stringify({
            verifiedConnections: drawnPairs.size,
            missingCanonicalRelations: missing,
            diffCount: missing.length
          }, null, 2);
          break;
        }

        case "undo": {
          const undoResult = await SpecBuilder.undo(args.changeId, context.boardsDb, context.db);
          resultText = JSON.stringify(undoResult, null, 2);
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
