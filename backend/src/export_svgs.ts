import fs from "fs";
import path from "path";
import { workflowSpecs } from "./workflows";
import { SpecBuilder } from "./mcp/specBuilder";
import { generateCanvasSvg } from "./canvasRenderer";

async function run() {
  const outputDir = path.join(__dirname, "../../output/svg");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const boardsDb: any[] = [];
  
  for (const spec of workflowSpecs) {
    try {
      await SpecBuilder.applySpec(spec, boardsDb);
    } catch (err) {
      console.error("Failed:", err);
    }
  }

  for (const board of boardsDb) {
    for (const page of board.pages) {
      const svg = generateCanvasSvg(page.nodes, page.edges, page.name);
      const safeBoardName = board.name.replace(/[^a-z0-9]/gi, "_").toLowerCase();
      const safePageName = page.name.replace(/[^a-z0-9]/gi, "_").toLowerCase();
      const filename = path.join(outputDir, `${safeBoardName}_${safePageName}.svg`);
      fs.writeFileSync(filename, svg);
      console.log(`Successfully wrote ${filename}`);
    }
  }
}

run().catch(console.error);
