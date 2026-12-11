import dagre from "dagre";
import type { Node, Edge } from "reactflow";

export interface ClientLayoutOptions {
  direction?: "TB" | "BT" | "LR" | "RL";
  nodeSpacing?: number;
  layerSpacing?: number;
}

export function layoutCanvasNodes(
  nodes: Node[],
  edges: Edge[],
  options: ClientLayoutOptions = {}
): { nodes: Node[]; edges: Edge[] } {
  const direction = options.direction || "TB";
  const nodeSep = options.nodeSpacing ?? 80;
  const rankSep = options.layerSpacing ?? 140;

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: direction,
    nodesep: nodeSep,
    ranksep: rankSep,
    marginx: 80,
    marginy: 80
  });
  g.setDefaultEdgeLabel(() => ({}));

  // Only layout architectural nodes, leave group containers or swimlanes
  const archNodes = nodes.filter(n => n.type !== "swimlaneNode" && n.type !== "groupNode" && n.type !== "stickyNode");
  const otherNodes = nodes.filter(n => n.type === "swimlaneNode" || n.type === "groupNode" || n.type === "stickyNode");

  archNodes.forEach(node => {
    const w = node.width || (node.style?.width as number) || 200;
    const h = node.height || (node.style?.height as number) || 80;
    g.setNode(node.id, { width: w, height: h });
  });

  edges.forEach(edge => {
    if (g.hasNode(edge.source) && g.hasNode(edge.target)) {
      g.setEdge(edge.source, edge.target);
    }
  });

  dagre.layout(g);

  const layoutedArchNodes = archNodes.map(node => {
    const dagreNode = g.node(node.id);
    if (!dagreNode) return node;

    const w = node.width || (node.style?.width as number) || 200;
    const h = node.height || (node.style?.height as number) || 80;

    return {
      ...node,
      position: {
        x: Math.round(dagreNode.x - w / 2),
        y: Math.round(dagreNode.y - h / 2)
      }
    };
  });

  // Calculate smart anchor directions on edges
  const layoutedEdges = edges.map(edge => {
    const srcDagre = g.node(edge.source);
    const tgtDagre = g.node(edge.target);

    if (!srcDagre || !tgtDagre) return edge;

    const dx = tgtDagre.x - srcDagre.x;
    const dy = tgtDagre.y - srcDagre.y;

    let srcHandle = "bottom";
    let tgtHandle = "top";

    if (Math.abs(dx) > Math.abs(dy) * 1.2) {
      srcHandle = dx > 0 ? "right" : "left";
      tgtHandle = dx > 0 ? "left" : "right";
    } else {
      srcHandle = dy > 0 ? "bottom" : "top";
      tgtHandle = dy > 0 ? "top" : "bottom";
    }

    return {
      ...edge,
      sourceHandle: srcHandle,
      targetHandle: tgtHandle,
      data: {
        ...edge.data,
        routing: edge.data?.routing || (direction === "TB" || direction === "BT" ? "straight" : "orthogonal")
      }
    };
  });

  return {
    nodes: [...otherNodes, ...layoutedArchNodes],
    edges: layoutedEdges
  };
}
