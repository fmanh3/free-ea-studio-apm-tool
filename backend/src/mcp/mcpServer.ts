import type { AppPermission } from "../../../shared";
import { AGENT_GUIDE, CLASSIFICATION_GUIDE, MODEL_GUIDE } from "./guides";
import { guidesAndModelHandlers } from "./handlers/guidesAndModelTools";
import { workspaceCanvasHandlers } from "./handlers/workspaceCanvasTools";
import { portfolioAndIngestHandlers } from "./handlers/portfolioAndIngestTools";
import { initiativesAndGovernanceHandlers } from "./handlers/initiativesAndGovernanceTools";
import { procurementAndQualityHandlers } from "./handlers/procurementAndQualityTools";
import {
  MCP_TOOLS,
  type McpBoardRecord,
  type McpContext,
  type McpJsonRpcRequest,
  type McpJsonRpcResponse,
  type McpToolArgs,
  type McpToolHandler
} from "./mcpContext";

export { MCP_TOOLS };
export type { McpBoardRecord, McpContext, McpJsonRpcRequest, McpJsonRpcResponse, McpToolArgs };

const MCP_GUIDE_RESOURCES = [
  {
    uri: "apm://guides/classification",
    name: "Organisations- och molnneutral klassningsguide",
    description: "Avgränsningsregler för Applikation, Service, Komponent, Produkt, Leverantör, technicalControl och Fynd.",
    mimeType: "text/markdown",
    text: CLASSIFICATION_GUIDE
  },
  {
    uri: "apm://guides/model",
    name: "Arkitekturmetamodell v2",
    description: "Zoner, 5 LCM-axlar, COMPOSED_OF/COMMERCIALIZED_AS, härledd säkerhet och CMDB-gräns.",
    mimeType: "text/markdown",
    text: MODEL_GUIDE
  },
  {
    uri: "apm://guides/agent",
    name: "Agentguide för EA-Studio & APM Lens",
    description: "Arbetsflöde och verktygsgrupper för autonoma arkitekturagenter via MCP.",
    mimeType: "text/markdown",
    text: AGENT_GUIDE
  }
];
const TOOL_HANDLERS: Record<string, McpToolHandler> = {
  ...guidesAndModelHandlers,
  ...workspaceCanvasHandlers,
  ...portfolioAndIngestHandlers,
  ...initiativesAndGovernanceHandlers,
  ...procurementAndQualityHandlers
};

const TOOL_PERMISSION_MAP: Record<string, AppPermission> = {
  // Generella guider (räcker med apm.mcp)
  get_agent_guide: "apm.mcp",
  get_model_guide: "apm.mcp",
  get_classification_guide: "apm.mcp",
  get_vocabulary: "apm.mcp",
  // EA Studio (läs)
  list_boards: "studio.read",
  get_page: "studio.read",
  describe_page: "studio.read",
  compare_apm: "studio.read",
  validate_canvas_layout: "studio.read",
  get_canvas_preview: "studio.read",
  compare_pages: "studio.read",
  list_versions: "studio.read",
  diff_page: "studio.read",
  get_diagram_occurrences: "studio.read",
  // EA Studio (skriv)
  apply_spec: "studio.write",
  undo: "studio.write",
  auto_layout_canvas: "studio.write",
  set_lens: "studio.write",
  save_version: "studio.write",
  restore_version: "studio.write",
  delete_items: "studio.write",
  save_page: "studio.write",
  delete_page: "studio.write",
  // APM Lens (läs)
  get_proposable_fields: "apm.read",
  find_apm: "apm.read",
  get_matrix: "apm.read",
  get_data_quality: "apm.read",
  get_capability_map: "apm.read",
  get_lifecycle_horizon: "apm.read",
  get_entra_sso_compliance: "apm.read",
  get_product_domain_portfolio: "apm.read",
  get_cross_domain_seams: "apm.read",
  list_initiatives: "apm.read",
  list_intersections: "apm.read",
  get_initiative_overlap: "apm.read",
  get_derived_impact: "apm.read",
  list_requirement_libraries: "apm.read",
  get_requirements: "apm.read",
  compare_requirement_versions: "apm.read",
  list_proposals: "apm.read",
  list_decisions: "apm.read",
  get_decision: "apm.read",
  list_initiative_steps: "apm.read",
  list_document_links: "apm.read",
  get_procurement: "apm.read",
  get_decision_assessment: "apm.read",
  list_questions: "apm.read",
  get_question_readiness: "apm.read",
  get_data_quality_leverage: "apm.read",
  list_quality_exceptions: "apm.read",
  get_contract_template: "apm.read",
  // APM Lens (skriv)
  propose_field_value: "apm.write",
  sync_component_eol: "apm.write",
  scan_ecosystem_horizon_changes: "apm.write",
  ingest_entra_applications: "apm.write",
  scan_repo_versions: "apm.write",
  propose_relation: "apm.write",
  propose_object: "apm.write",
  propose_impacts: "apm.write",
  propose_initiative_impact: "apm.write",
  propose_requirements: "apm.write",
  propose_procurement_reviews: "apm.write",
  propose_candidate: "apm.write",
  propose_market_sounding: "apm.write",
  propose_sondering: "apm.write",
  submit_decision_assessment: "apm.write"
};

function resolveRequiredToolPermission(toolName: string, args: McpToolArgs): AppPermission {
  if (toolName === "apply_spec" && args.dryRun === true) {
    return "studio.read";
  }
  return TOOL_PERMISSION_MAP[toolName] ?? "apm.write";
}

export async function handleMcpJsonRpc(
  body: McpJsonRpcRequest,
  context: McpContext
): Promise<McpJsonRpcResponse> {
  const { jsonrpc, method, params } = body;
  const id = body.id ?? null;

  if (jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32600, message: "Ogiltigt format: jsonrpc måste vara '2.0'." }
    };
  }

  try {
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
            resources: { listChanged: false }
          },
          serverInfo: {
            name: "free-ea-studio-mcp",
            version: "1.0.0"
          }
        }
      };
    }

    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: MCP_TOOLS
        }
      };
    }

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
            },
            {
              name: "classification-guide",
              description: "Organisations- och molnneutral klassningsguide för Treklövern, technicalControl och Fynd."
            }
          ]
        }
      };
    }

    if (method === "prompts/get") {
      const promptName = params?.name;
      const text =
        promptName === "model-guide"
          ? MODEL_GUIDE
          : promptName === "classification-guide"
          ? CLASSIFICATION_GUIDE
          : AGENT_GUIDE;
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

    if (method === "resources/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          resources: MCP_GUIDE_RESOURCES.map(({ uri, name, description, mimeType }) => ({
            uri,
            name,
            description,
            mimeType
          }))
        }
      };
    }

    if (method === "resources/read") {
      const uri = String(params?.uri || "");
      const found = MCP_GUIDE_RESOURCES.find(r => r.uri === uri);
      if (!found) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Okänd MCP-resurs URI: '${uri}'.` }
        };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri: found.uri,
              mimeType: found.mimeType,
              text: found.text
            }
          ]
        }
      };
    }

    if (method === "tools/call") {
      const toolName = String(params?.name || "");
      const args: McpToolArgs = params?.arguments || {};
      const handler = TOOL_HANDLERS[toolName];

      if (!handler) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Okänt MCP-verktyg: '${toolName}'.` }
        };
      }

      if (context.grantedPermissions) {
        const requiredPermission = resolveRequiredToolPermission(toolName, args);
        if (!context.grantedPermissions.has(requiredPermission)) {
          return {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32003,
              message: `Åtkomst nekad för MCP-verktyg '${toolName}': behörigheten '${requiredPermission}' krävs.`,
              data: { statusCode: 403 }
            }
          };
        }
      }

      const resultText = await handler(args, context);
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
  } catch (err: unknown) {
    const errObj = err as { message?: string; statusCode?: number } | undefined;
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      error: {
        code: -32000,
        message: errObj?.message || "Ett internt serverfel inträffade vid MCP-körning.",
        ...(typeof errObj?.statusCode === "number" ? { data: { statusCode: errObj.statusCode } } : {})
      }
    };
  }
}
