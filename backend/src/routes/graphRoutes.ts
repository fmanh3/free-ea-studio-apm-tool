import { Router } from "express";
import {
  CAPABILITY_PERSPECTIVES,
  isCandidateEANode,
  isLifecycleEANode,
  isTechnicalEANode,
  type BulkSetFieldRequestDto,
  type CapabilityPerspective,
  type ExplorerFieldCondition,
  validateEAEdgePayload,
  validateEANodePayload
} from "../types/coreTypes";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  buildExplorerObjectDetail,
  bulkSetFieldInDb,
  getExplorerFieldsForType,
  searchExplorerObjects
} from "../services/objectExplorerEngine";
import {
  calculatePolymorphicSeams,
  applyPolymorphicSeamMove,
  SEAM_BUDGET_S_MAX,
  type SeamMoveAction
} from "../services/seamsEngine";
import { computeCapabilityCoverage } from "../services/capabilityRealisation";
import { createApiRateLimiter } from "../services/securityEngine";
import { createGraphRepo } from "../db/repos/graphRepo";
import { DomainRouteContext, requirePermission, sendRouteError } from "./routeContext";

/**
 * Modul 1: Metamodell, EA-graf, skjuvsömmar, förmågetäckning & Copilot.
 */
export function createGraphRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  router.get("/api/seams", requirePermission("apm.read"), async (req, res) => {
    try {
      const category = typeof req.query.category === "string" ? req.query.category : undefined;
      const { nodes, edges } = await ctx.getActiveGraphData();
      const seams = calculatePolymorphicSeams(nodes, edges, category);
      res.json({ seams, S_max: SEAM_BUDGET_S_MAX });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/seams");
    }
  });

  router.post("/api/seams/:seamId/action", requirePermission("apm.write"), async (req, res) => {
    const { seamId } = req.params;
    const { action } = (req.body || {}) as { action: SeamMoveAction };
    if (!["Isolera", "Synkronisera", "Klyva", "Sammanfoga"].includes(action)) {
      return res.status(400).json({ error: "Ogiltigt arkitekturdrag." });
    }
    try {
      ctx.requireDb();
      const result = await applyPolymorphicSeamMove(ctx.graphStoreAdapter, seamId, action);
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      sendRouteError(res, err, "POST /api/seams/:seamId/action", msg.includes("hittades inte") ? 404 : 400);
    }
  });

  router.get("/api/capabilities/coverage", requirePermission("apm.read"), async (req, res) => {
    try {
      const perspectiveRaw = typeof req.query.perspective === "string" ? req.query.perspective.trim() : undefined;
      if (perspectiveRaw && !(CAPABILITY_PERSPECTIVES as readonly string[]).includes(perspectiveRaw)) {
        return res.status(400).json({ error: `Ogiltigt förmågeperspektiv '${perspectiveRaw}'.` });
      }
      const { nodes, edges } = await ctx.getActiveGraphData();
      const coverage = computeCapabilityCoverage(
        nodes,
        edges,
        perspectiveRaw ? { perspective: perspectiveRaw as CapabilityPerspective } : undefined
      );
      res.json({ coverage });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/capabilities/coverage");
    }
  });

  router.get("/api/graph/nodes", requirePermission("apm.read"), async (_req, res) => {
    try {
      const entries = await createGraphRepo(ctx.requireDb()).listNodes();
      res.json(entries.map(e => e.node));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/graph/nodes");
    }
  });

  router.get("/api/graph/edges", requirePermission("apm.read"), async (_req, res) => {
    try {
      const entries = await createGraphRepo(ctx.requireDb()).listEdges();
      res.json(entries.map(e => e.edge));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/graph/edges");
    }
  });

  router.post("/api/graph/nodes", requirePermission("apm.write"), async (req, res) => {
    const validation = validateEANodePayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(" ") });
    }
    const node = validation.value;

    try {
      const saved = ctx.upsertGraphNode
        ? await ctx.upsertGraphNode(node)
        : await ctx.graphStoreAdapter.upsertNode(node);
      res.json(saved);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/graph/nodes");
    }
  });

  router.delete("/api/graph/nodes/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      await ctx.graphStoreAdapter.deleteNode(req.params.id);
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/graph/nodes/:id");
    }
  });

  router.post("/api/graph/edges", requirePermission("apm.write"), async (req, res) => {
    const validation = validateEAEdgePayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors.join(" ") });
    }
    const edge = validation.value;

    try {
      if (edge.type === "INTEGRATES" || edge.type === "FLOWS_TO") {
        const { nodes: gNodes } = await ctx.getActiveGraphData();
        const srcNode = gNodes.find(n => n.id === edge.sourceId);
        const tgtNode = gNodes.find(n => n.id === edge.targetId);
        if (isCandidateEANode(srcNode) || isCandidateEANode(tgtNode)) {
          return res.status(409).json({
            error: "Kandidatspärr (#112): Kandidatobjekt under utredning kan inte väljas i aktiva driftintegrationer förrän ett beslut har status Beslutat."
          });
        }
      }

      const saved = await ctx.graphStoreAdapter.upsertEdge(edge);
      res.json(saved);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/graph/edges");
    }
  });

  router.delete("/api/graph/edges/:id", requirePermission("apm.write"), async (req, res) => {
    try {
      await ctx.graphStoreAdapter.deleteEdge(req.params.id);
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/graph/edges/:id");
    }
  });

  router.post("/api/graph/seed", requirePermission("instance.admin"), async (_req, res) => {
    try {
      const data = generateDecoupledLandscape();
      await createGraphRepo(ctx.requireDb()).replaceFullGraph(data);
      res.json({
        success: true,
        message: `PostgreSQL-databasen rensades och fylldes med ${data.nodes.length} noder och ${data.edges.length} relationer!`
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/graph/seed");
    }
  });

  router.post("/api/graph/bulk-import", requirePermission("instance.admin"), async (req, res) => {
    const { nodes = [], edges = [] } = (req.body || {}) as { nodes?: unknown; edges?: unknown };
    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({ error: "Ogiltig payload. 'nodes' och 'edges' måste vara listor (arrays)." });
    }

    try {
      const repo = createGraphRepo(ctx.requireDb());
      const savedNodes = await repo.upsertNodesBatch(nodes);
      const savedEdges = await repo.upsertEdgesBatch(edges);
      res.json({
        success: true,
        message: `PostgreSQL uppdaterades (merge) med ${savedNodes.length} noder och ${savedEdges.length} kopplingar.`
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/graph/bulk-import");
    }
  });

  router.get("/api/graph/blast-radius/:nodeId", requirePermission("apm.read"), async (req, res) => {
    const { nodeId } = req.params;
    try {
      const graphRepo = createGraphRepo(ctx.requireDb());
      const startEntry = await graphRepo.getNodeById(nodeId);
      if (!startEntry) {
        return res.status(404).json({ error: "Start-nod hittades inte." });
      }

      const blast = await graphRepo.queryBlastRadius(nodeId, 3);
      const traversedSet = new Set(blast.traversedEdgeIds);
      const allEdges = await graphRepo.listEdges();
      const affectedEdges = allEdges
        .map(e => e.edge)
        .filter(e => traversedSet.has(e.id));

      const affectedNodes = blast.impactedNodes.map(item => ({
        ...item.node,
        distance: item.hopDistance
      }));

      let riskScore = 0;
      affectedNodes.forEach(item => {
        const crit =
          (isTechnicalEANode(item) || item.type === "Formaga" || item.type === "Produkt") && item.criticality
            ? item.criticality
            : "Medium";
        const weight = crit === "Critical" ? 10 : crit === "High" ? 6 : crit === "Medium" ? 3 : 1;
        const distanceFactor = item.distance === 1 ? 1.0 : item.distance === 2 ? 0.6 : 0.3;
        riskScore += weight * distanceFactor;
      });
      riskScore = Math.round(riskScore);

      res.json({
        startNode: startEntry.node,
        affectedNodes,
        affectedEdges,
        riskScore
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/graph/blast-radius");
    }
  });

  router.post("/api/copilot/chat", requirePermission("apm.read"), async (req, res) => {
    const { message, query } = (req.body || {}) as { message?: unknown; query?: unknown };
    const promptInput = String(message ?? query ?? "").trim();
    if (!promptInput) {
      return res.status(400).json({ error: "Meddelande eller fråga saknas." });
    }

    try {
      const { nodes: currentNodes, edges: currentEdges } = await ctx.getActiveGraphData();

      const nodesSummary = currentNodes
        .map(n => {
          const archState = isLifecycleEANode(n) ? n.architectureState : undefined;
          const crit =
            isTechnicalEANode(n) || n.type === "Formaga" || n.type === "Produkt" ? n.criticality : undefined;
          const debt = isTechnicalEANode(n) ? n.techDebt : undefined;
          return `- ${n.name} (Typ: ${n.type}, Status: ${archState || "Ej bedömt"}, Kritikalitet: ${crit || "Ej bedömt"}, Skuld: ${debt || "Ej bedömt"})`;
        })
        .join("\n");
      const edgesSummary = currentEdges
        .map(e => {
          const src = currentNodes.find(n => n.id === e.sourceId)?.name || e.sourceId;
          const tgt = currentNodes.find(n => n.id === e.targetId)?.name || e.targetId;
          return `- ${src} -[${e.type}]-> ${tgt} (Koppling: ${e.coupling || "N/A"})`;
        })
        .join("\n");

      const systemInstructions = `Du är AURA, en intelligent chefsarkitekt och expert-Copilot för detta Enterprise Architecture (EA)-systemlandskap.
Din uppgift är att besvara arkitekturfrågor på ett professionellt, analytiskt och djupt förankrat sätt.

Här är organisationens aktuella arkitektur-landskap (graf-databasen):
---
NODER I GRAFEN (Total: ${currentNodes.length}):
${nodesSummary.substring(0, 3000)}

KOPPLINGAR / RELATIONER (Total: ${currentEdges.length}):
${edgesSummary.substring(0, 3000)}
---

Svara på användarens frågor på svenska. Håll dina svar fokuserade, professionella och konkreta (max 5 meningar, om inte kod, Cypher-frågor eller tabeller efterfrågas). Ge alltid djupgående råd baserat på grafstrukturen, till exempel skjuvning (shearing), bimodala tempo-klyftor (tau-skillnader) och spridningsrisk (Blast Radius).`;

      const llmReply = await ctx.llmProvider.generateArchitectureReply({
        systemInstructions,
        prompt: promptInput,
        maxOutputTokens: 1000,
        temperature: 0.3
      });
      if (llmReply) {
        return res.json({ response: llmReply });
      }

      let responseText = "";
      const lower = promptInput.toLowerCase();
      if (lower.includes("skjuv") || lower.includes("shear") || lower.includes("söm")) {
        responseText = "AURA: Jag ser att du letar efter kritiska skjuvsömmar i landskapet. Baserat på grafens tidsfaktorer har vi en klyfta mellan snabba frontends (tempo 1) och tunga kärnsystem (tempo 24–60). Rekommendationen är att isolera eller klyva kopplingen via ett Out-of-Process API-kontrakt för att hålla skjuvningen under S_max = 0.35.";
      } else if (lower.includes("blast") || lower.includes("konsekvens") || lower.includes("radie")) {
        responseText = "AURA: Enligt graf-analysen har kärnsystem med många POINT-TO-POINT-integrationer högst Blast Index. Förändringar i sådana nav bör först verifieras med Blast Radius-traversering och koordineras med ansvarigt ägarteam.";
      } else if (lower.includes("gdpr") || lower.includes("personuppgift")) {
        const gdprCount = currentNodes.filter(n => n.type === "Information" && Boolean(n.gdpr)).length;
        responseText = `AURA: Det finns för närvarande ${gdprCount} informationsnoder i grafen som bär personuppgifter (GDPR-klassade). Kontrollera MASTERED_BY-kopplingarna i Dataklassning för att säkerställa entydig master och skyddsklassning.`;
      } else {
        responseText = `AURA: Det aktuella systemlandskapet innehåller totalt ${currentNodes.length} arkitekturtillgångar och ${currentEdges.length} relationer. Jag rekommenderar att granska scenariot för betalningskonsolidering samt utvärdera aktiva förslag i granskningskön för att sänka den tekniska skulden.`;
      }

      res.json({ response: responseText });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/copilot/chat");
    }
  });

  router.get("/api/explorer/fields/:objectType", requirePermission("apm.read"), async (req, res) => {
    try {
      ctx.requireDb();
      res.json(getExplorerFieldsForType(req.params.objectType));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/explorer/fields/:objectType");
    }
  });

  router.get("/api/explorer/objects", requirePermission("apm.read"), async (req, res) => {
    try {
      const repo = createGraphRepo(ctx.requireDb());
      const { nodes, edges } = await repo.getGraph();
      const rawCondition = typeof req.query.condition === "string" ? req.query.condition : "empty";
      const validConditions = new Set<string>(["empty", "notempty", "equals", "contains"]);
      if (!validConditions.has(rawCondition)) {
        return res.status(400).json({ error: `Ogiltigt filtervillkor '${rawCondition}'.` });
      }
      const page = req.query.page !== undefined ? Number(req.query.page) : 1;
      const pageSize = req.query.pageSize !== undefined ? Number(req.query.pageSize) : 25;
      res.json(
        searchExplorerObjects(nodes, edges, {
          type: typeof req.query.type === "string" ? req.query.type : undefined,
          q: typeof req.query.q === "string" ? req.query.q : undefined,
          field: typeof req.query.field === "string" ? req.query.field : undefined,
          condition: rawCondition as ExplorerFieldCondition,
          value: typeof req.query.value === "string" ? req.query.value : undefined,
          page: Number.isFinite(page) ? page : 1,
          pageSize: Number.isFinite(pageSize) ? pageSize : 25
        })
      );
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/explorer/objects");
    }
  });

  router.get("/api/explorer/objects/:objectType/:id", requirePermission("apm.read"), async (req, res) => {
    try {
      const repo = createGraphRepo(ctx.requireDb());
      const [{ nodes, edges }, reviews] = await Promise.all([
        repo.getGraph(),
        repo.listRelationReviews()
      ]);
      res.json(buildExplorerObjectDetail(nodes, edges, req.params.objectType, req.params.id, reviews));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/explorer/objects/:objectType/:id");
    }
  });

  router.post("/api/explorer/bulk-set-field", requirePermission("apm.write"), async (req, res) => {
    try {
      const body = (req.body || {}) as Partial<BulkSetFieldRequestDto>;
      const result = await bulkSetFieldInDb(ctx.requireDb(), {
        objectIds: Array.isArray(body.objectIds) ? body.objectIds : [],
        fieldName: String(body.fieldName || ""),
        value: body.value,
        overwriteExisting: Boolean(body.overwriteExisting)
      });
      res.json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/explorer/bulk-set-field");
    }
  });

  return router;
}
