import type { Edge, Node } from "reactflow";
import {
  parseWaypoints,
  roundedPath,
  orthogonalRoute,
  type Side
} from "./edgeGeometry";

const padding = 60;
const defaultWidth = 180;
const defaultHeight = 65;

function escapeXml(unsafe: string): string {
  return String(unsafe || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getSideFromHandle(handleId?: string, fallback: Side = "bottom"): Side {
  if (!handleId) return fallback;
  const side = handleId.split(":")[0];
  if (side === "top" || side === "bottom" || side === "left" || side === "right") {
    return side as Side;
  }
  return fallback;
}

function getPortFraction(handleId?: string): number {
  if (!handleId) return 0.5;
  const parts = handleId.split(":");
  if (parts.length > 1) {
    const frac = parseFloat(parts[1]);
    if (!isNaN(frac) && frac > 0 && frac < 1) return frac;
  }
  return 0.5;
}

function getAnchorPoint(node: Node, handleId?: string, fallbackSide: Side = "bottom"): { x: number; y: number; side: Side } {
  const w = node.width || (node.style?.width as number) || defaultWidth;
  const h = node.height || (node.style?.height as number) || defaultHeight;
  const x = node.position.x;
  const y = node.position.y;
  const side = getSideFromHandle(handleId, fallbackSide);
  const frac = getPortFraction(handleId);

  switch (side) {
    case "top":
      return { x: x + w * frac, y, side: "top" };
    case "bottom":
      return { x: x + w * frac, y: y + h, side: "bottom" };
    case "left":
      return { x, y: y + h * frac, side: "left" };
    case "right":
      return { x: x + w, y: y + h * frac, side: "right" };
    default:
      return { x: x + w * 0.5, y: y + h, side: "bottom" };
  }
}

export function generateSvg(nodes: Node[], edges: Edge[], pageName: string): string {
  if (nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><text x="200" y="150" fill="gray" text-anchor="middle">Tom flik</text></svg>`;
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  nodes.forEach(n => {
    const w = n.width || (n.style?.width as number) || defaultWidth;
    const h = n.height || (n.style?.height as number) || defaultHeight;
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + w);
    maxY = Math.max(maxY, n.position.y + h);
  });
  
  if (minX === Infinity) { minX = 0; minY = 0; maxX = 800; maxY = 600; }
  
  const width = Math.ceil(maxX - minX + padding * 2);
  const height = Math.ceil(maxY - minY + padding * 2);
  const viewBox = `${minX - padding} ${minY - padding} ${width} ${height}`;

  // Defs & Filters
  const defs = `
    <defs>
      <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="2" dy="4" stdDeviation="3" flood-opacity="0.3" flood-color="#000000" />
      </filter>
      <filter id="shadow-postit" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="4" dy="6" stdDeviation="4" flood-opacity="0.25" flood-color="#000000" />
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
      <marker id="arrow-composition" viewBox="0 0 12 12" refX="6" refY="6" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <polygon points="6,1 11,6 6,11 1,6" fill="#a855f7" stroke="#a855f7" />
      </marker>
      <pattern id="dotGrid" width="24" height="24" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1.2" fill="#334155" opacity="0.4" />
      </pattern>
    </defs>
  `;

  // Draw nodes (sort by z-index: swimlane -> group -> edges -> elements -> sticky)
  const drawSwimlanes = nodes.filter(n => n.type === "swimlane" || n.type === "swimlaneNode").map(drawNode).join("");
  const drawGroups = nodes.filter(n => n.type === "group" || n.type === "groupNode").map(drawNode).join("");
  const drawElements = nodes.filter(n => !["swimlane", "swimlaneNode", "group", "groupNode", "stickyNode"].includes(n.type || "")).map(drawNode).join("");
  const drawStickies = nodes.filter(n => n.type === "stickyNode").map(drawNode).join("");

  // Edges rendered with orthogonal routing and rounded corners from edgeGeometry
  let edgeElements = "";
  edges.forEach(e => {
    const src = nodes.find(n => n.id === e.source);
    const tgt = nodes.find(n => n.id === e.target);
    if (!src || !tgt) return;

    const srcAnchor = getAnchorPoint(src, (e as any).sourceHandle, "bottom");
    const tgtAnchor = getAnchorPoint(tgt, (e as any).targetHandle, "top");

    const kind = e.data?.relationType || (e as any).kind || "association";
    const isCritical = kind === "dependsOn";
    const isDataFlow = kind === "dataFlow";
    const isComposition = kind === "composition";
    const color = (e.style?.stroke as string) || (isCritical ? "#f43f5e" : isDataFlow ? "#38bdf8" : isComposition ? "#a855f7" : "#94a3b8");
    const strokeDash = isDataFlow ? 'stroke-dasharray="6,4"' : e.style?.strokeDasharray ? `stroke-dasharray="${e.style.strokeDasharray}"` : "";
    const strokeWidth = (e.style?.strokeWidth as number) || (isCritical ? 2.5 : 2);
    const marker = isComposition ? "url(#arrow-composition)" : isCritical ? "url(#arrow-dependsOn)" : isDataFlow ? "url(#arrow-dataFlow)" : "url(#arrow-default)";

    const waypoints = parseWaypoints(e.data?.waypoints);
    const route = orthogonalRoute(
      { x: srcAnchor.x, y: srcAnchor.y },
      srcAnchor.side,
      { x: tgtAnchor.x, y: tgtAnchor.y },
      tgtAnchor.side,
      waypoints
    );
    const pathString = roundedPath(route, 10);

    edgeElements += `<path d="${pathString}" stroke="${color}" stroke-width="${strokeWidth}" fill="none" ${strokeDash} marker-end="${marker}" />`;

    const labelText = e.data?.label || (e as any).label;
    if (labelText) {
      let mx = (srcAnchor.x + tgtAnchor.x) / 2;
      let my = (srcAnchor.y + tgtAnchor.y) / 2;
      if (route.length >= 2) {
        const midIdx = Math.floor(route.length / 2);
        mx = (route[midIdx - 1].x + route[midIdx].x) / 2;
        my = (route[midIdx - 1].y + route[midIdx].y) / 2;
      }

      const escapedLabel = escapeXml(labelText);
      const labelWidth = Math.max(70, labelText.length * 7 + 16);
      edgeElements += `
        <g transform="translate(${mx}, ${my})">
          <rect x="${-labelWidth / 2}" y="-12" width="${labelWidth}" height="24" rx="12" fill="#0f172a" stroke="${color}" stroke-width="1.5" />
          <text x="0" y="4" fill="#cbd5e1" font-size="10" font-family="sans-serif" font-weight="bold" text-anchor="middle">${escapedLabel}</text>
        </g>
      `;
    }
  });

  const background = `<rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="#0b1120" />`;
  const grid = `<rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="url(#dotGrid)" />`;
  const title = `<text x="${minX - padding + 20}" y="${minY - padding + 35}" fill="#64748b" font-size="14" font-weight="bold" font-family="sans-serif" letter-spacing="1">EA STUDIO • ${escapeXml(pageName.toUpperCase())}</text>`;

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}">
      ${defs}
      ${background}
      ${grid}
      ${title}
      ${drawSwimlanes}
      ${drawGroups}
      ${edgeElements}
      ${drawElements}
      ${drawStickies}
    </svg>
  `;
}

function drawNode(n: Node): string {
  const x = n.position.x;
  const y = n.position.y;
  const w = n.width || (n.style?.width as number) || defaultWidth;
  const h = n.height || (n.style?.height as number) || defaultHeight;
  const lbl = escapeXml(n.data?.label || (n as any).name || "");
  const desc = escapeXml(n.data?.description || "");
  const tint = n.data?.tint;
  const overlay = n.data?.activeOverlay;

  if (n.type === "swimlane" || n.type === "swimlaneNode") {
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
  
  if (n.type === "group" || n.type === "groupNode") {
    let groupStroke = "#64748b";
    let groupFill = "rgba(30, 41, 59, 0.4)";
    if (tint === "pink") { groupStroke = "#f43f5e"; groupFill = "rgba(244, 63, 94, 0.1)"; }
    else if (tint === "blue") { groupStroke = "#0284c7"; groupFill = "rgba(2, 132, 199, 0.1)"; }
    else if (tint === "green") { groupStroke = "#10b981"; groupFill = "rgba(16, 185, 129, 0.1)"; }

    return `
      <g transform="translate(${x}, ${y})">
        <rect width="${w}" height="${h}" rx="16" fill="${groupFill}" stroke="${groupStroke}" stroke-dasharray="6,4" stroke-width="2" />
        <text x="16" y="24" fill="#cbd5e1" font-size="12" font-weight="bold" font-family="sans-serif">${lbl}</text>
      </g>
    `;
  }

  if (n.type === "stickyNode") {
    let bg = "#fef08a";
    let textC = "#713f12";
    let strip = "#fde047";
    if (n.data?.color === "pink" || tint === "pink") { bg = "#fecdd3"; textC = "#881337"; strip = "#fda4af"; }
    else if (n.data?.color === "blue" || tint === "blue") { bg = "#bae6fd"; textC = "#082f49"; strip = "#7dd3fc"; }
    else if (n.data?.color === "green" || tint === "green") { bg = "#a7f3d0"; textC = "#064e3b"; strip = "#6ee7b7"; }

    return `
      <g transform="translate(${x}, ${y})" filter="url(#shadow-postit)">
        <rect width="${w}" height="${h}" rx="4" fill="${bg}" />
        <rect width="${w}" height="10" rx="4" fill="${strip}" opacity="0.7" />
        <text x="10" y="24" fill="${textC}" font-size="8" font-family="monospace" font-weight="bold" opacity="0.6">POST-IT</text>
        <text x="10" y="42" fill="${textC}" font-size="11" font-weight="bold" font-family="sans-serif">${lbl}</text>
      </g>
    `;
  }

  // Common architectural nodes mapping across TOGAF/ArchiMate layers
  const rawType = (n.type || "").replace("Node", "");
  let borderColor = "#a855f7"; // default purple
  let bg = "#1e293b";
  let badgeColor = "#c084fc";
  let badgeText = rawType.toUpperCase();
  const textColor = "#f1f5f9";

  // Layer & canonical types styling
  if (n.type === "apmRefNode" || n.data?.reference) {
    borderColor = "#a855f7";
    bg = "#0f172a";
    badgeColor = "#d8b4fe";
    badgeText = "● APM-REFERENS";
  } else if (["application", "app", "appNode"].includes(rawType)) {
    borderColor = "#0284c7";
    bg = "#082f49";
    badgeColor = "#38bdf8";
    badgeText = "APPLIKATION";
  } else if (["integration", "interface"].includes(rawType)) {
    borderColor = "#0284c7";
    bg = "#0f172a";
    badgeColor = "#38bdf8";
    badgeText = "INTEGRATION";
  } else if (["information", "info"].includes(rawType)) {
    borderColor = "#0891b2";
    bg = "#083344";
    badgeColor = "#22d3ee";
    badgeText = "INFORMATION";
  } else if (["system", "technology", "tech"].includes(rawType)) {
    borderColor = "#059669";
    bg = "#064e3b";
    badgeColor = "#34d399";
    badgeText = rawType === "system" ? "SYSTEM" : "TEKNIKNOD";
  } else if (["process", "actor", "role", "person", "team", "vendor", "businessService", "event"].includes(rawType)) {
    borderColor = "#d97706";
    bg = "#451a03";
    badgeColor = "#fbbf24";
    badgeText = rawType.toUpperCase();
  } else if (["decision"].includes(rawType)) {
    borderColor = "#059669";
    bg = "#064e3b";
    badgeColor = "#34d399";
    badgeText = "BESLUT";
  } else if (["capability", "resource", "valueStream", "valueStage"].includes(rawType)) {
    borderColor = "#7c3aed";
    bg = "#2e1065";
    badgeColor = "#c084fc";
    badgeText = rawType.toUpperCase();
  } else if (["goal", "outcome", "value", "stakeholder"].includes(rawType)) {
    borderColor = "#9333ea";
    bg = "#3b0764";
    badgeColor = "#e9d5ff";
    badgeText = rawType.toUpperCase();
  }

  // Handle active visual overlay tints
  if (overlay === "time") {
    const tempo = Number(n.data?.tempo || 1);
    if (tempo <= 1) { borderColor = "#10b981"; bg = "#064e3b"; badgeColor = "#6ee7b7"; badgeText = "INVEST"; }
    else if (tempo <= 12) { borderColor = "#f59e0b"; bg = "#451a03"; badgeColor = "#fcd34d"; badgeText = "TOLERATE"; }
    else if (tempo <= 24) { borderColor = "#0284c7"; bg = "#082f49"; badgeColor = "#38bdf8"; badgeText = "MIGRATE"; }
    else { borderColor = "#f43f5e"; bg = "#4c0519"; badgeColor = "#fda4af"; badgeText = "ELIMINATE"; }
  } else if (overlay === "security") {
    const crit = String(n.data?.criticality || "").toLowerCase();
    if (crit === "critical") { borderColor = "#f43f5e"; bg = "#4c0519"; badgeColor = "#fda4af"; badgeText = "RESTRICTED (C3)"; }
    else if (crit === "high") { borderColor = "#f59e0b"; bg = "#451a03"; badgeColor = "#fcd34d"; badgeText = "CONFIDENTIAL (C2)"; }
    else { borderColor = "#10b981"; bg = "#064e3b"; badgeColor = "#6ee7b7"; badgeText = "INTERNAL"; }
  } else if (tint === "pink") {
    borderColor = "#f43f5e"; bg = "#4c0519"; badgeColor = "#fda4af";
  } else if (tint === "blue") {
    borderColor = "#0284c7"; bg = "#082f49"; badgeColor = "#38bdf8";
  } else if (tint === "green") {
    borderColor = "#10b981"; bg = "#064e3b"; badgeColor = "#6ee7b7";
  }

  const tempoCrit = n.data?.tempo ? `
    <line x1="0" y1="${h - 22}" x2="${w}" y2="${h - 22}" stroke="${borderColor}" opacity="0.4" />
    <text x="12" y="${h - 7}" fill="#94a3b8" font-size="8" font-family="monospace">Tempo: ${n.data.tempo}m</text>
    <text x="${w - 12}" y="${h - 7}" fill="#94a3b8" font-size="8" font-family="monospace" text-anchor="end">Krit: ${n.data.criticality || "High"}</text>
  ` : "";

  return `
    <g transform="translate(${x}, ${y})" filter="url(#shadow)">
      <rect width="${w}" height="${h}" rx="10" fill="${bg}" stroke="${borderColor}" stroke-width="2" />
      <text x="12" y="18" fill="${badgeColor}" font-size="8" font-weight="bold" font-family="monospace" letter-spacing="1">${badgeText}</text>
      <text x="12" y="36" fill="${textColor}" font-size="11" font-weight="bold" font-family="sans-serif">${lbl}</text>
      ${desc ? `<text x="12" y="49" fill="#94a3b8" font-size="9" font-family="sans-serif">${desc}</text>` : ""}
      ${tempoCrit}
    </g>
  `;
}

export function downloadSvg(svgContent: string, fileName: string) {
  const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName.endsWith(".svg") ? fileName : `${fileName}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
