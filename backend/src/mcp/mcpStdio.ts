import dotenv from "dotenv";
import readline from "readline";
import { createPgDatabase } from "../db/database";
import { handleMcpJsonRpc } from "./mcpServer";

dotenv.config();

const sqlDb = process.env.DATABASE_URL
  ? createPgDatabase({ connectionString: process.env.DATABASE_URL })
  : undefined;

// Fallback in-memory board only when running stdio standalone without DATABASE_URL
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
    const response = await handleMcpJsonRpc(json, { sqlDb, boardsDb });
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
