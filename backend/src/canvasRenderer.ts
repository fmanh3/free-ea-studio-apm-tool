import { routeCanvasEdges, placeEdgeLabels } from "./services/canvasRouting";
import type { LensEvaluationResult, NodeLensStyle } from "./services/lensesEngine";

const padding = 64;
const defaultWidth = 200;
const defaultHeight = 80;

function escapeXml(unsafe: string) {
  return (unsafe || "").replace(/[<>&'"]/g, c => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      case '"':
        return "&quot;";
      default:
        return c;
    }
  });
}

interface CanvasSvgNode {
  id: string;
  type?: string;
  name?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  style?: { width?: number; height?: number };
  data?: {
    label?: string;
    description?: string;
    changeStatus?: string;
    tempo?: number | string;
    criticality?: string;
    color?: string;
    tint?: string;
    roleKind?: string;
    reference?: string;
    [key: string]: unknown;
  };
}

interface CanvasSvgEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  kind?: string;
  label?: string;
  style?: { stroke?: string; strokeWidth?: number; strokeDasharray?: string };
  data?: {
    label?: string;
    relationType?: string;
    routing?: "orthogonal" | "smooth" | "straight";
    waypoints?: Array<{ x: number; y: number }>;
    labelPosition?: number;
    [key: string]: unknown;
  };
}

function drawNode(n: CanvasSvgNode, lensStyle?: NodeLensStyle) {
  const x = n.position?.x ?? 0;
  const y = n.position?.y ?? 0;
  const w = n.width || n.style?.width || defaultWidth;
  const h = n.height || n.style?.height || defaultHeight;
  const lbl = escapeXml(n.data?.label || n.name || "");
  const rawDesc = String(n.data?.description || "");
  const truncatedDesc = rawDesc.length > 34 ? rawDesc.slice(0, 31) + "..." : rawDesc;
  const desc = escapeXml(truncatedDesc);
  const changeStatus = n.data?.changeStatus as string | undefined;

  if (n.type === "swimlaneNode" || n.type === "swimlane") {
    return `
      <g transform="translate(${x}, ${y})">
        <rect width="${w}" height="${h}" rx="12" fill="#0f172a" stroke="#334155" stroke-width="2" />
        <rect width="${w}" height="32" rx="12" fill="#1e293b" />
        <line x1="0" y1="32" x2="${w}" y2="32" stroke="#334155" stroke-width="2" />
        <text x="12" y="21" fill="#e2e8f0" font-size="12" font-weight="bold" font-family="sans-serif">${lbl}</text>
        <text x="${w - 64}" y="20" fill="#94a3b8" font-size="10" font-family="monospace">SIMBANA</text>
      </g>
    `;
  }

  if (n.type === "groupNode" || n.type === "group") {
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
    if (n.data?.color === "pink") {
      bg = "#fecdd3";
      textC = "#881337";
      strip = "#fda4af";
    } else if (n.data?.color === "blue") {
      bg = "#bae6fd";
      textC = "#082f49";
      strip = "#7dd3fc";
    } else if (n.data?.color === "green") {
      bg = "#a7f3d0";
      textC = "#064e3b";
      strip = "#6ee7b7";
    }

    return `
      <g transform="translate(${x}, ${y})" filter="url(#shadow-postit)">
        <rect width="${w}" height="${h}" rx="4" fill="${bg}" />
        <rect width="${w}" height="10" rx="4" fill="${strip}" opacity="0.7" />
        <text x="10" y="24" fill="${textC}" font-size="8" font-family="monospace" font-weight="bold" opacity="0.6">POST-IT</text>
        <foreignObject x="10" y="32" width="${w - 20}" height="${h - 40}">
          <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: sans-serif; font-size: 11px; font-weight: 600; color: ${textC}; line-height: 1.4;">
            ${lbl.replace(/\n/g, "<br/>")}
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
  } else if (n.type === "processNode" || n.type === "actorNode" || n.type === "roleNode" || n.type === "teamNode") {
    borderColor = "#d97706";
    badgeColor = "#fbbf24";
    badgeText =
      n.type === "processNode" ? "PROCESS" : n.type === "teamNode" ? "TEAM" : n.type === "actorNode" ? "AKTÖR" : "ROLL";
  } else if (n.type === "infoNode" || n.type === "dataClassNode") {
    borderColor = "#0891b2";
    badgeColor = "#22d3ee";
    badgeText = n.type === "dataClassNode" ? "DATAKLASS" : "INFORMATION";
  } else if (n.type === "decisionNode") {
    borderColor = "#059669";
    badgeColor = "#34d399";
    badgeText = "BESLUT";
  } else if (n.type === "capabilityNode") {
    borderColor = "#9333ea";
    badgeColor = "#c084fc";
    badgeText = n.data?.kind === "productArea" ? "PRODUKTOMRÅDE" : "FÖRMÅGA";
  } else if (n.type === "appServiceNode") {
    borderColor = "#0284c7";
    badgeColor = "#38bdf8";
    badgeText = "SERVICE / GLIDLAGER";
  } else if (n.type === "integrationNode" || n.type === "interfaceNode") {
    borderColor = "#0284c7";
    badgeColor = "#38bdf8";
    badgeText = "INTEGRATION";
  } else if (n.type === "resourceNode") {
    borderColor = "#9333ea";
    badgeColor = "#c084fc";
    badgeText = "PRODUKT / LICENS";
  } else if (n.type === "techNode") {
    borderColor = "#059669";
    badgeColor = "#86efac";
    badgeText = "TEKNIKNOD";
  } else if (n.type === "dataStoreNode") {
    borderColor = "#0891b2";
    badgeColor = "#22d3ee";
    badgeText = "DATASTORE";
  } else if (n.type === "componentNode") {
    borderColor = "#475569";
    badgeColor = "#94a3b8";
    badgeText = "KOMPONENT";
  }

  // Apply active lens overrides if provided (#80)
  if (lensStyle) {
    bg = lensStyle.bg;
    borderColor = lensStyle.border;
    textColor = lensStyle.text;
    badgeColor = lensStyle.border;
  }

  const isRetired = changeStatus === "Avvecklas";
  const rectDash = isRetired ? 'stroke-dasharray="5,3"' : "";

  let statusChip = "";
  if (changeStatus && changeStatus !== "Oförändrad") {
    const chipBg =
      changeStatus === "Införs" ? "#064e3b" : changeStatus === "Förändras" ? "#451a03" : "#4c0519";
    const chipStroke =
      changeStatus === "Införs" ? "#10b981" : changeStatus === "Förändras" ? "#f59e0b" : "#f43f5e";
    const chipLabel =
      changeStatus === "Införs" ? "+ INFÖRS" : changeStatus === "Förändras" ? "~ FÖRÄNDRAS" : "− AVVECKLAS";
    statusChip = `
      <g transform="translate(${w - 72}, 8)">
        <rect width="62" height="14" rx="4" fill="${chipBg}" stroke="${chipStroke}" stroke-width="0.8" />
        <text x="31" y="10" fill="#f8fafc" font-size="7" font-family="monospace" font-weight="bold" text-anchor="middle">${chipLabel}</text>
      </g>
    `;
  } else if (lensStyle?.isDerived) {
    statusChip = `
      <g transform="translate(${w - 58}, 8)">
        <rect width="48" height="14" rx="4" fill="#0f172a" stroke="${borderColor}" stroke-width="0.8" />
        <text x="24" y="10" fill="${badgeColor}" font-size="7" font-family="monospace" font-weight="bold" text-anchor="middle">HÄRLEDD</text>
      </g>
    `;
  }

  let pills = "";
  if (lensStyle?.detail) {
    const det = escapeXml(lensStyle.detail.length > 36 ? lensStyle.detail.slice(0, 33) + "..." : lensStyle.detail);
    pills = `<text x="12" y="${h - 10}" fill="#cbd5e1" font-size="8" font-family="monospace">${det}</text>`;
  } else if (n.data?.tempo || n.data?.criticality) {
    pills = `
      <g transform="translate(12, ${h - 22})">
        ${
          n.data?.tempo
            ? `<rect width="50" height="14" rx="4" fill="#334155" /><text x="25" y="10" fill="#94a3b8" font-size="8" font-family="monospace" text-anchor="middle">τ: ${n.data.tempo}m</text>`
            : ""
        }
        ${
          n.data?.criticality
            ? `<rect x="56" width="60" height="14" rx="4" fill="#450a0a" stroke="#f43f5e" stroke-width="0.5" /><text x="86" y="10" fill="#fca5a5" font-size="8" font-family="monospace" text-anchor="middle">${escapeXml(
                String(n.data.criticality)
              )}</text>`
            : ""
        }
      </g>
    `;
  }

  return `
    <g transform="translate(${x}, ${y})" filter="url(#shadow-node)">
      <rect width="${w}" height="${h}" rx="8" fill="${bg}" stroke="${borderColor}" stroke-width="1.8" ${rectDash} />
      <text x="12" y="20" fill="${badgeColor}" font-size="8" font-family="sans-serif" font-weight="bold" letter-spacing="1">${escapeXml(badgeText)}</text>
      ${statusChip}
      <text x="12" y="40" fill="${textColor}" font-size="13" font-family="sans-serif" font-weight="bold">${lbl}</text>
      ${desc ? `<text x="12" y="55" fill="#94a3b8" font-size="9" font-family="sans-serif">${desc}</text>` : ""}
      ${pills}
    </g>
  `;
}

export function generateCanvasSvg(
  nodes: CanvasSvgNode[],
  edges: CanvasSvgEdge[],
  pageName: string,
  options?: { lensEvaluation?: LensEvaluationResult }
): string {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  if (!nodes || nodes.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600"><rect width="800" height="600" fill="#0f172a"/><text x="400" y="300" fill="#64748b" text-anchor="middle" font-family="sans-serif">Tom canvas</text></svg>`;
  }

  nodes.forEach(n => {
    const x = n.position?.x ?? 0;
    const y = n.position?.y ?? 0;
    const w = n.width || n.style?.width || defaultWidth;
    const h = n.height || n.style?.height || defaultHeight;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  });

  // Compute A* orthogonal routes & collision-free label placements (#79)
  const routedEdges = routeCanvasEdges(nodes, edges || []);
  const placedLabels = placeEdgeLabels(nodes, edges || [], routedEdges);

  for (const geom of routedEdges.values()) {
    for (const pt of geom.points) {
      minX = Math.min(minX, pt.x - 20);
      minY = Math.min(minY, pt.y - 20);
      maxX = Math.max(maxX, pt.x + 20);
      maxY = Math.max(maxY, pt.y + 20);
    }
  }

  const lens = options?.lensEvaluation;
  const activeLensBuckets = lens && lens.lensId !== "standard" ? lens.buckets.filter(b => b.count > 0) : [];
  const legendHeight = activeLensBuckets.length > 0 ? 44 + activeLensBuckets.length * 20 : 0;

  const width = Math.max(840, Math.ceil(maxX - minX + padding * 2));
  const height = Math.max(600, Math.ceil(maxY - minY + padding * 2 + (legendHeight > 0 ? legendHeight + 16 : 0)));
  const viewBox = `${minX - padding} ${minY - padding} ${width} ${height}`;

  const defs = `
    <defs>
      <filter id="shadow-node" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.4" />
      </filter>
      <filter id="shadow-postit" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="2" dy="4" stdDeviation="4" flood-color="#000000" flood-opacity="0.25" />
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
      <marker id="arrow-replaces" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#fb923c" />
      </marker>
      <pattern id="dotGrid" width="24" height="24" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="#334155" />
      </pattern>
    </defs>
  `;

  let drawSwimlanes = "";
  let drawGroups = "";
  let drawElements = "";
  let drawStickies = "";

  nodes.forEach(n => {
    const styleOverride = lens?.nodeStyles?.[n.id];
    if (n.type === "swimlaneNode" || n.type === "swimlane") drawSwimlanes += drawNode(n);
    else if (n.type === "groupNode" || n.type === "group") drawGroups += drawNode(n);
    else if (n.type === "stickyNode") drawStickies += drawNode(n);
    else drawElements += drawNode(n, styleOverride);
  });

  let edgePathsSvg = "";
  let edgeLabelsSvg = "";

  (edges || []).forEach(e => {
    const geom = routedEdges.get(e.id);
    if (!geom) return;

    const kind = e.data?.relationType || e.kind || "association";
    const isCritical = kind === "dependsOn";
    const isDataFlow = kind === "dataFlow";
    const isReplaces = kind === "replaces";
    const color = isReplaces ? "#fb923c" : isCritical ? "#f43f5e" : isDataFlow ? "#38bdf8" : "#a855f7";
    const strokeDash = isReplaces ? 'stroke-dasharray="7,4"' : isDataFlow ? 'stroke-dasharray="6,4"' : "";
    const marker = isReplaces
      ? "url(#arrow-replaces)"
      : isCritical
      ? "url(#arrow-dependsOn)"
      : isDataFlow
      ? "url(#arrow-dataFlow)"
      : "url(#arrow-default)";

    edgePathsSvg += `<path d="${geom.pathD}" fill="none" stroke="${color}" stroke-width="${
      isCritical || isReplaces ? 2.5 : 2
    }" ${strokeDash} marker-end="${marker}" />`;

    const placed = placedLabels.get(e.id);
    if (placed) {
      const lbl = escapeXml(placed.text);
      edgeLabelsSvg += `
        <g class="edge-label" transform="translate(${placed.x}, ${placed.y})">
          <rect x="${-placed.width / 2}" y="${-placed.height / 2}" width="${placed.width}" height="${
        placed.height
      }" rx="11" fill="#0f172a" stroke="${color}" stroke-width="1.5" />
          <text x="0" y="4" fill="#e2e8f0" font-size="10" font-family="sans-serif" font-weight="bold" text-anchor="middle">${lbl}</text>
        </g>
      `;
    }
  });

  let legendSvg = "";
  if (lens && lens.lensId !== "standard" && activeLensBuckets.length > 0) {
    const lx = minX - padding + 20;
    const ly = minY - padding + height - legendHeight - 16;
    const headerText = `LINS: ${lens.lensName.toUpperCase()}${lens.isDerivedLens ? " • HÄRLEDD" : ""}`;
    const lw = Math.max(290, Math.ceil(headerText.length * 6.2 + 34));
    const rowsSvg = activeLensBuckets
      .map(
        (b, i) => `
        <g transform="translate(14, ${34 + i * 20})">
          <rect width="12" height="12" rx="3" fill="${b.bg}" stroke="${b.border}" stroke-width="1.5" />
          <text x="20" y="10" fill="#e2e8f0" font-size="10" font-family="sans-serif" font-weight="600">${escapeXml(
            b.label
          )}</text>
          <text x="${lw - 28}" y="10" fill="#94a3b8" font-size="10" font-family="monospace" text-anchor="end">${
          b.count
        }</text>
        </g>
      `
      )
      .join("");

    legendSvg = `
      <g class="lens-legend" transform="translate(${lx}, ${ly})">
        <rect width="${lw}" height="${legendHeight}" rx="10" fill="#0f172a" stroke="#475569" stroke-width="1.5" opacity="0.96" />
        <text x="14" y="21" fill="#c084fc" font-size="10" font-family="monospace" font-weight="bold" letter-spacing="0.8">LINS: ${escapeXml(
          lens.lensName.toUpperCase()
        )}${lens.isDerivedLens ? " • HÄRLEDD" : ""}</text>
        ${rowsSvg}
      </g>
    `;
  }

  const background = `<rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="#0f172a" />`;
  const grid = `<rect x="${minX - padding}" y="${minY - padding}" width="${width}" height="${height}" fill="url(#dotGrid)" />`;
  const title = `<text x="${minX}" y="${minY - 22}" fill="#94a3b8" font-size="18" font-family="sans-serif" font-weight="bold">${escapeXml(
    pageName
  )}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}">
    ${defs}
    ${background}
    ${grid}
    ${title}
    <g class="swimlanes">${drawSwimlanes}</g>
    <g class="groups">${drawGroups}</g>
    <g class="edges">${edgePathsSvg}</g>
    <g class="elements">${drawElements}</g>
    <g class="edge-labels">${edgeLabelsSvg}</g>
    <g class="notes">${drawStickies}</g>
    ${legendSvg}
  </svg>`;
}
