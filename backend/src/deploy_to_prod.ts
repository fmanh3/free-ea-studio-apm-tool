import crypto from "crypto";
import { workflowSpecs } from "./workflows";
import { SpecBuilder } from "./mcp/specBuilder";

async function deployToProduction() {
  const prodUrl = process.env.PROD_URL || "https://free-apm-app-w7fsmra4yq-ew.a.run.app";
  const sharedPassword = process.env.APP_SHARED_PASSWORD;
  const token =
    process.env.APP_TOKEN ||
    (sharedPassword ? crypto.createHash("sha256").update(sharedPassword).digest("hex") : "");
  if (!token) {
    throw new Error("Sätt miljövariabeln APP_TOKEN eller APP_SHARED_PASSWORD innan körning av deploy_to_prod.");
  }
  const folderId = "fold-ea-manual";
  const boardId = "board-ea-workflows";
  const boardName = "EA Studio & APM Lens - Arbetsflöden och Metamodell";

  console.log("=== PUSHING WORKFLOWS TO PRODUCTION VIA MCP AND FIRESTORE ===");

  // 1. First, call MCP apply_spec for each workflow on production
  for (let i = 0; i < workflowSpecs.length; i++) {
    const spec = workflowSpecs[i];
    console.log(`[MCP] Calling apply_spec for page ${i + 1}: '${spec.page.name}'...`);
    
    try {
      const res = await fetch(`${prodUrl}/api/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: i + 100,
          method: "tools/call",
          params: {
            name: "apply_spec",
            arguments: {
              ...spec,
              board: boardName
            }
          }
        })
      });
      const data = await res.json();
      console.log(`[MCP] Page ${i + 1} response:`, data.result ? "SUCCESS" : data.error);
    } catch (err: any) {
      console.error(`[MCP] Error applying spec for ${spec.page.name}:`, err.message);
    }
  }

  // 2. Generate local in-memory structure with all 4 pages fully rendered
  const localBoards: any[] = [];
  for (const spec of workflowSpecs) {
    await SpecBuilder.applySpec({ ...spec, board: boardName }, localBoards);
  }

  const generatedBoard = localBoards.find(b => b.name === boardName);
  if (!generatedBoard || !generatedBoard.pages) {
    throw new Error("Kunde inte generera flikar lokalt!");
  }

  console.log(`Generated ${generatedBoard.pages.length} pages with full node & edge trees.`);

  // 3. Save to production Firestore via POST /api/boards
  console.log("[REST] Saving complete 4-tab board to production Firestore...");
  const saveRes = await fetch(`${prodUrl}/api/boards`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({
      id: boardId,
      name: boardName,
      folderId: folderId,
      pages: generatedBoard.pages
    })
  });

  const saveJson = await saveRes.json();
  console.log("[REST] Save response:", saveJson.id ? `SUCCESS! Saved board '${saveJson.name}' with ${saveJson.pages.length} pages` : saveJson);

  // 3b. Also update default board 'board-1' to guarantee immediate display no matter which board is clicked
  console.log("[REST] Also updating default board 'board-1' to ensure instant preview...");
  await fetch(`${prodUrl}/api/boards`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({
      id: "board-1",
      name: "6. Upphandlingsflöde & Make-vs-Buy (Hypotes till Beslut)",
      folderId: null,
      pages: generatedBoard.pages
    })
  });

  // 4. Verify by reading back from production
  console.log("[REST] Verifying board from production GET /api/boards/:id...");
  const verifyRes = await fetch(`${prodUrl}/api/boards/${boardId}`, {
    headers: { "Authorization": `Bearer ${token}` }
  });
  const verifiedBoard = await verifyRes.json();
  console.log(`Verified! Board has ${verifiedBoard.pages?.length} pages:`);
  (verifiedBoard.pages || []).forEach((p: any, idx: number) => {
    console.log(`  - Flik ${idx + 1}: '${p.name}' (${p.nodes?.length || 0} noder, ${p.edges?.length || 0} relationer)`);
  });
}

deployToProduction().catch(console.error);
