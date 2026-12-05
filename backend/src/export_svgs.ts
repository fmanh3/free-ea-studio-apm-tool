import fs from "fs";
import path from "path";
import { workflowSpecs } from "./workflows";
import { SpecBuilder } from "./mcp/specBuilder";

const padding = 60;
const defaultWidth = 200;
const defaultHeight = 80;

function escapeXml(unsafe: string) {
  return (unsafe || "").replace(/[<>&'"]/g, c => {
    switch (c) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case "'": return "&apos;";
      case '"': return "&quot;";
      default: return c;
    }
  });
}

function drawNode(n: any) {
  const x = n.position.x;
  const y = n.position.y;
  const w = n.width || n.style?.width || defaultWidth;
  const h = n.height || n.style?.height || defaultHeight;
  const lbl = escapeXml(n.data?.label || n.name || "");
  const desc = escapeXml(n.data?.description || "");

  if (n.type === "swimlaneNode") {
    return `
      <g transform="translate(${x}, ${y})">
        <rect width="${w}" height="${h}" rx="12" fill="#0f172a" stroke="#334155" stroke-width="2" />
        <rect width="${w}" height="32" rx="12" fill="#1e293b" />
        <line x1="0" y1="32" x2="${w}" y2="32" stroke="#334155" stroke-width="2" />
        <text x="12" y="21" fill="#e2e8f0" font-size="12" font-weight="bold" font-family="sans-serif">${lbl}</text>
        <text x="${w - 60}" y="20" fill="#94a3b8" font-size="10" font-family="monospace">SIMBANA</text>
      </g>
    `;
  }
  
  if (n.type === "groupNode") {
    return `
      <g transform="translate(${x}, ${y})">
        <rect width="${w}" height="${h}" rx="16" fill="rgba(30, 41, 59, 0.4)" stroke="#64748b" stroke-dasharray="6,4" stroke-width="2" />
        <text x="16" y="24" fill="#cbd5e1" font-size="12" font-weight="bold" font-family="sans-serif">${lbl}</text>
      </g>
    `;
  }

  if (n.type === "stickyNode") {
    let bg = "#fef08a";
    let textC = "#713f12";
    let strip = "#fde047";
    if (n.data?.color === "pink") { bg = "#fecdd3"; textC = "#881337"; strip = "#fda4af"; }
    else if (n.data?.color === "blue") { bg = "#bae6fd"; textC = "#082f49"; strip = "#7dd3fc"; }
    else if (n.data?.color === "green") { bg = "#a7f3d0"; textC = "#064e3b"; strip = "#6ee7b7"; }

    return `
      <g transform="translate(${x}, ${y})" filter="url(#shadow-postit)">
        <rect width="${w}" height="${h}" rx="4" fill="${bg}" />
        <rect width="${w}" height="10" rx="4" fill="${strip}" opacity="0.7" />
        <text x="10" y="24" fill="${textC}" font-size="8" font-family="monospace" font-weight="bold" opacity="0.6">POST-IT</text>
        <foreignObject x="10" y="32" width="${w - 20}" height="${h - 40}">
          <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: sans-serif; font-size: 11px; font-weight: 600; color: ${textC}; line-height: 1.4;">
            ${lbl.replace(/\n/g, '<br/>')}
          </div>
        </foreignObject>
      </g>
    `;
  }

  let borderColor = "#a855f7";
  let bg = "#1e293b";
  let badgeColor = "#c084fc";
  let badgeText = (n.type || "Node").replace("Node", "");
  let textColor = "#f1f5f9";

  if (n.type === "apmRefNode") {
    borderColor = "#a855f7";
    bg = "#0f172a";
    badgeText = "● APM-REFERENS";
  } else if (n.type === "appNode") {
    borderColor = "#0284c7";
    badgeColor = "#38bdf8";
    badgeText = "APPLIKATION";
  } else if (n.type === "processNode" || n.type === "actorNode" || n.type === "roleNode") {
    borderColor = "#d97706";
    badgeColor = "#fbbf24";
    badgeText = n.type === "processNode" ? "PROCESS" : n.type === "actorNode" ? "AKTÖR" : "ROLL";
  } else if (n.type === "infoNode") {
    borderColor = "#0891b2";
    badgeColor = "#22d3ee";
    badgeText = "INFORMATION";
  } else if (n.type === "decisionNode") {
    borderColor = "#059669";
    badgeColor = "#34d399";
    badgeText = "BESLUT";
  }

  const tempoCrit = n.data?.tempo ? `
    <line x1="0" y1="${h - 24}" x2="${w}" y2="${h - 24}" stroke="${borderColor}" opacity="0.5" />
    <text x="12" y="${h - 8}" fill="#94a3b8" font-size="8" font-family="monospace">Tempo: ${n.data.tempo}m</text>
    <text x="${w - 12}" y="${h - 8}" fill="#94a3b8" font-size="8" font-family="monospace" text-anchor="end">Krit: ${n.data.criticality || "High"}</text>
  ` : "";

  return `
    <g transform="translate(${x}, ${y})" filter="url(#shadow)">
      <rect width="${w}" height="${h}" rx="12" fill="${bg}" stroke="${borderColor}" stroke-width="2" />
      <text x="12" y="20" fill="${badgeColor}" font-size="8" font-weight="bold" font-family="monospace" letter-spacing="1">${badgeText}</text>
      <text x="12" y="38" fill="${textColor}" font-size="12" font-weight="bold" font-family="sans-serif">${lbl}</text>
      ${desc ? `<text x="12" y="52" fill="#cbd5e1" font-size="10" font-family="sans-serif">${desc}</text>` : ""}
      ${tempoCrit}
    </g>
  `;
}

function generateSvg(nodes: any[], edges: any[], pageName: string): string {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  nodes.forEach(n => {
    const w = n.width || n.style?.width || defaultWidth;
    const h = n.height || n.style?.height || defaultHeight;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + w);
    maxY = Math.max(maxY, n.position.y + h);
  });
  
  if (minX === Infinity) { minX = 0; minY = 0; maxX = 800; maxY = 600; }
  
  const width = Math.ceil(maxX - minX + padding * 2);
  const height = Math.ceil(maxY - minY + padding * 2);
  const viewBox = `${minX - padding} ${minY - padding} ${width} ${height}`;

  const defs = `
    <defs>
      <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="3" dy="5" stdDeviation="4" flood-opacity="0.15" />
      </filter>
      <filter id="shadow-postit" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="5" dy="8" stdDeviation="5" flood-opacity="0.25" />
      </filter>
      <marker id="arrow-default" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#a855f7" />
      </marker>
      <marker id="arrow-dependsOn" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
      </marker>
      <marker id="arrow-dataFlow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
      </marker>
      <pattern id="dotGrid" width="15" height="15" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="#334155" opacity="0.4" />
      </pattern>
    </defs>
  `;

  const drawSwimlanes = nodes.filter(n => n.type === "swimlaneNode").map(drawNode).join("");
  const drawGroups = nodes.filter(n => n.type === "groupNode").map(drawNode).join("");
  const drawElements = nodes.filter(n => n.type !== "swimlaneNode" && n.type !== "groupNode" && n.type !== "stickyNode").map(drawNode).join("");
  const drawStickies = nodes.filter(n => n.type === "stickyNode").map(drawNode).join("");

  let edgeElements = "";
  edges.forEach(e => {
    const src = nodes.find(n => n.id === e.source);
    const tgt = nodes.find(n => n.id === e.target);
    if (!src || !tgt) return;
    
    const sw = src.width || src.style?.width || defaultWidth;
    const sh = src.height || src.style?.height || defaultHeight;
    const tw = tgt.width || tgt.style?.width || defaultWidth;
    const th = tgt.height || tgt.style?.height || defaultHeight;
    
    const sx = src.position.x + sw / 2;
    const sy = src.position.y + sh / 2;
    const tx = tgt.position.x + tw / 2;
    const ty = tgt.position.y + th / 2;

    const kind = e.data?.relationType || e.kind || "association";
    const isCritical = kind === "dependsOn";
    const isDataFlow = kind === "dataFlow";
    const color = isCritical ? "#f43f5e" : isDataFlow ? "#38bdf8" : "#a855f7";
    const strokeDash = isDataFlow ? 'stroke-dasharray="6,4"' : "";
    const marker = isCritical ? "url(#arrow-dependsOn)" : isDataFlow ? "url(#arrow-dataFlow)" : "url(#arrow-default)";

    edgeElements += `<line x1="${sx}" y1="${sy}" x2="${tx}" y2="${ty}" stroke="${color}" stroke-width="${isCritical ? 3 : 2}" ${strokeDash} marker-end="${marker}" />`;
    
    if (e.data?.label || e.label) {
      const mx = (sx + tx) / 2;
      const my = (sy + ty) / 2;
      const lbl = escapeXml(e.data?.label || e.label);
      edgeElements += `
        <rect x="${mx - 50}" y="${my - 12}" width="100" height="24" rx="12" fill="#1e293b" stroke="${color}" stroke-width="1.5" />
        <text x="${mx}" y="${my + 4}" fill="#cbd5e1" font-size="10" font-family="sans-serif" font-weight="bold" text-anchor="middle">${lbl}</text>
      `;
    }
  });

  const background = `<rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="#0f172a" />`;
  const grid = `<rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="url(#dotGrid)" />`;
  const title = `<text x="${minX}" y="${minY - 20}" fill="#94a3b8" font-size="20" font-family="sans-serif" font-weight="bold">${escapeXml(pageName)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}">
    ${defs}
    ${background}
    ${grid}
    ${title}
    <g class="swimlanes">${drawSwimlanes}</g>
    <g class="groups">${drawGroups}</g>
    <g class="edges">${edgeElements}</g>
    <g class="elements">${drawElements}</g>
    <g class="notes">${drawStickies}</g>
  </svg>`;
}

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
      const svg = generateSvg(page.nodes, page.edges, page.name);
      const safeBoardName = board.name.replace(/[^a-z0-9]/gi, "_").toLowerCase();
      const safePageName = page.name.replace(/[^a-z0-9]/gi, "_").toLowerCase();
      const filename = path.join(outputDir, `${safeBoardName}_${safePageName}.svg`);
      fs.writeFileSync(filename, svg);
      console.log(`Successfully wrote ${filename}`);
    }
  }
}

run();