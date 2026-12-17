import dotenv from "dotenv";
import readline from "readline";
import { createPgDatabase } from "../db/database";
import type { WorkspaceBoardInput } from "../services/eaWorkspaceEngine";
import { handleMcpJsonRpc } from "./mcpServer";

dotenv.config({ quiet: true });

const sqlDb = process.env.DATABASE_URL
  ? createPgDatabase({ connectionString: process.env.DATABASE_URL })
  : undefined;

// Fallback in-memory board only when running stdio standalone without DATABASE_URL
const boardsDb: WorkspaceBoardInput[] = [
  {
    id: "board-1",
    name: "Huvudarkitektur",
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
    const response = await handleMcpJsonRpc(json, { sqlDb, boardsDb });
    process.stdout.write(JSON.stringify(response) + "\n");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const errorResponse = {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: `Parse error: ${message}` }
    };
    process.stdout.write(JSON.stringify(errorResponse) + "\n");
  }
});
