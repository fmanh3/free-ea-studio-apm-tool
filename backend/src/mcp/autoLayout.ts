import dagre from "dagre";
import { CanvasSpec, SpecNode, SpecEdge } from "./specBuilder";

export interface AutoLayoutOptions {
  direction?: "TB" | "BT" | "LR" | "RL";
  nodeSpacing?: number;
  layerSpacing?: number;
  startX?: number;
  startY?: number;
}

export class AutoLayout {
  public static layoutSpec(spec: CanvasSpec, options: AutoLayoutOptions = {}): CanvasSpec {
    const direction = options.direction || "TB";
    const nodeSep = options.nodeSpacing ?? 80;
    const rankSep = options.layerSpacing ?? 140;
    const startX = options.startX ?? 80;
    const startY = options.startY ?? 100;

    const g = new dagre.graphlib.Graph();
    g.setGraph({
      rankdir: direction,
      nodesep: nodeSep,
      ranksep: rankSep,
      marginx: startX,
      marginy: startY
    });
    g.setDefaultEdgeLabel(() => ({}));

    const nodes: SpecNode[] = spec.nodes || [];
    const edges: SpecEdge[] = spec.edges || [];

    // Register nodes
    nodes.forEach(node => {
      const w = node.width ?? 200;
      const h = node.height ?? 80;
      g.setNode(node.key, { width: w, height: h });
    });

    // Register edges
    edges.forEach(edge => {
      g.setEdge(edge.from, edge.to);
    });

    // Execute Dagre layout calculation
    dagre.layout(g);

    // Apply calculated coordinates
    const layoutedNodes = nodes.map(node => {
      const dagreNode = g.node(node.key);
      if (!dagreNode) return node;

      const w = node.width ?? 200;
      const h = node.height ?? 80;

      // Dagre returns center coordinates, convert to top-left for React Flow
      return {
        ...node,
        x: Math.round(dagreNode.x - w / 2),
        y: Math.round(dagreNode.y - h / 2),
        width: w,
        height: h
      };
    });

    // Calculate smart anchors based on layout direction
    const layoutedEdges = edges.map(edge => {
      if (edge.anchors && edge.anchors.length === 2) return edge;

      const srcDagre = g.node(edge.from);
      const tgtDagre = g.node(edge.to);

      let srcAnchor = "bottom";
      let tgtAnchor = "top";

      if (srcDagre && tgtDagre) {
        const dx = tgtDagre.x - srcDagre.x;
        const dy = tgtDagre.y - srcDagre.y;

        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
          srcAnchor = dx > 0 ? "right" : "left";
          tgtAnchor = dx > 0 ? "left" : "right";
        } else {
          srcAnchor = dy > 0 ? "bottom" : "top";
          tgtAnchor = dy > 0 ? "top" : "bottom";
        }
      }

      return {
        ...edge,
        routing: edge.routing || (direction === "TB" || direction === "BT" ? "straight" : "orthogonal"),
        anchors: [srcAnchor, tgtAnchor] as [string, string]
      };
    });

    return {
      ...spec,
      nodes: layoutedNodes,
      edges: layoutedEdges
    };
  }
}
