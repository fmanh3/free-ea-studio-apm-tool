import readline from "readline";
import { handleMcpJsonRpc } from "./mcpServer";

// In-memory workspace for stdio execution
const boardsDb = [
  {
    id: "board-1",
    name: "Huvudarkitektur",
    folderId: null,
    pages: [
      {
        id: "page-1",
        name: "Översikt",
        nodes: [],
        edges: [],
        architectureState: "target",
        reviewStatus: "draft"
      }
    ]
  }
];

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  try {
    const json = JSON.parse(trimmed);
    const response = await handleMcpJsonRpc(json, { boardsDb });
    process.stdout.write(JSON.stringify(response) + "\n");
  } catch (err: any) {
    const errorResponse = {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: `Parse error: ${err.message}` }
    };
    process.stdout.write(JSON.stringify(errorResponse) + "\n");
  }
});
