import { AGENT_GUIDE, MODEL_GUIDE } from "./guides";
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

const TOOL_HANDLERS: Record<string, McpToolHandler> = {
  ...guidesAndModelHandlers,
  ...workspaceCanvasHandlers,
  ...portfolioAndIngestHandlers,
  ...initiativesAndGovernanceHandlers,
  ...procurementAndQualityHandlers
};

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
            prompts: { listChanged: false }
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
            }
          ]
        }
      };
    }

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
