import { Router } from "express";
import crypto from "crypto";
import { VertexAI } from "@google-cloud/vertexai";
import { validateEAEdgePayload, validateEANodePayload } from "../types/coreTypes";
import { generateDecoupledLandscape } from "../services/seedLandscape";
import {
  calculatePolymorphicSeams,
  applyPolymorphicSeamMove,
  SEAM_BUDGET_S_MAX,
  type SeamMoveAction
} from "../services/seamsEngine";
import { computeCapabilityCoverage } from "../services/capabilityRealisation";
import { createApiRateLimiter } from "../services/securityEngine";
import type { PortfolioObsolescenceRecord, PortfolioReplacementCandidateRecord } from "../db";
import { DomainRouteContext, sendRouteError } from "./routeContext";

interface ScenarioDecisionAlternative {
  id: string;
  name?: string;
  isApproved?: boolean;
}

interface ScenarioDecision {
  id: string;
  status?: string;
  alternatives: ScenarioDecisionAlternative[];
}

/**
 * Modul 1 & 2: Metamodell, EA-graf, skjuvsömmar, förmågetäckning, scenarier, portfölj & Copilot.
 */
export function createGraphRouter(ctx: DomainRouteContext): Router {
  const router = Router();
  router.use(createApiRateLimiter());

  let cachedVertexClient: { key: string; client: VertexAI } | null = null;
  function getVertexAiClient(projectId: string, region: string): VertexAI {
    const cacheKey = `${projectId}:${region}`;
    if (!cachedVertexClient || cachedVertexClient.key !== cacheKey) {
      cachedVertexClient = {
        key: cacheKey,
        client: new VertexAI({ project: projectId, location: region })
      };
    }
    return cachedVertexClient.client;
  }

  router.get("/api/seams", async (req, res) => {
    try {
      const category = typeof req.query.category === "string" ? req.query.category : undefined;
      const { nodes, edges } = await ctx.getActiveGraphData();
      const seams = calculatePolymorphicSeams(nodes, edges, category);
      res.json({ seams, S_max: SEAM_BUDGET_S_MAX });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/seams");
    }
  });

  router.post("/api/seams/:seamId/action", async (req, res) => {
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

  router.get("/api/capabilities/coverage", async (_req, res) => {
    try {
      const { nodes, edges } = await ctx.getActiveGraphData();
      const coverage = computeCapabilityCoverage(nodes, edges);
      res.json({ coverage });
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/capabilities/coverage");
    }
  });

  router.get("/api/scenarios", async (_req, res) => {
    try {
      const scenarios = await ctx.getRepos().transformation.listScenarios();
      res.json(scenarios.map(s => s.record));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/scenarios");
    }
  });

  router.post("/api/scenarios/:scenarioId/decide", async (req, res) => {
    try {
      const { scenarioId } = req.params;
      const { decisionId, alternativeId } = (req.body || {}) as { decisionId?: string; alternativeId?: string };
      const repo = ctx.getRepos().transformation;
      const list = await repo.listScenarios();
      const entry = list.find(s => s.record.id === scenarioId);
      if (!entry) {
        return res.status(404).json({ error: "Scenario hittades inte." });
      }
      const scenario = structuredClone(entry.record) as typeof entry.record & {
        decisions?: ScenarioDecision[];
      };
      const decisions = Array.isArray(scenario.decisions) ? scenario.decisions : [];
      const decision = decisions.find(d => d.id === decisionId);
      if (!decision) {
        return res.status(404).json({ error: "Beslut hittades inte." });
      }

      decision.status = "Beslutat";
      decision.alternatives.forEach(alt => {
        alt.isApproved = alt.id === alternativeId;
      });
      const saved = await repo.upsertScenario(scenario, { expectedRevision: entry.revision });
      res.json({
        success: true,
        message: `Beslut fattat! Det vinnande alternativet var: ${decision.alternatives.find(a => a.isApproved)?.name}`,
        scenario: saved.record
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/scenarios/:scenarioId/decide");
    }
  });

  router.get("/api/graph/nodes", async (_req, res) => {
    try {
      const entries = await ctx.getRepos().graph.listNodes();
      res.json(entries.map(e => e.node));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/graph/nodes");
    }
  });

  router.get("/api/graph/edges", async (_req, res) => {
    try {
      const entries = await ctx.getRepos().graph.listEdges();
      res.json(entries.map(e => e.edge));
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/graph/edges");
    }
  });

  router.post("/api/graph/nodes", async (req, res) => {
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

  router.delete("/api/graph/nodes/:id", async (req, res) => {
    try {
      await ctx.graphStoreAdapter.deleteNode(req.params.id);
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/graph/nodes/:id");
    }
  });

  router.post("/api/graph/edges", async (req, res) => {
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
        if (srcNode?.isCandidate || tgtNode?.isCandidate) {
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

  router.delete("/api/graph/edges/:id", async (req, res) => {
    try {
      await ctx.graphStoreAdapter.deleteEdge(req.params.id);
      res.json({ success: true });
    } catch (err: unknown) {
      sendRouteError(res, err, "DELETE /api/graph/edges/:id");
    }
  });

  router.post("/api/graph/seed", async (_req, res) => {
    try {
      const data = generateDecoupledLandscape();
      await ctx.getRepos().graph.replaceFullGraph(data);
      res.json({
        success: true,
        message: `PostgreSQL-databasen rensades och fylldes med ${data.nodes.length} noder och ${data.edges.length} relationer!`
      });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/graph/seed");
    }
  });

  router.post("/api/graph/bulk-import", async (req, res) => {
    const { nodes = [], edges = [] } = (req.body || {}) as { nodes?: unknown; edges?: unknown };
    if (!Array.isArray(nodes) || !Array.isArray(edges)) {
      return res.status(400).json({ error: "Ogiltig payload. 'nodes' och 'edges' måste vara listor (arrays)." });
    }

    try {
      const repo = ctx.getRepos().graph;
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

  router.get("/api/graph/blast-radius/:nodeId", async (req, res) => {
    const { nodeId } = req.params;
    try {
      const graphRepo = ctx.getRepos().graph;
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
        const crit = item.criticality || "Medium";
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

  router.post("/api/copilot/chat", async (req, res) => {
    const { message, query } = (req.body || {}) as { message?: unknown; query?: unknown };
    const promptInput = String(message ?? query ?? "").trim();
    if (!promptInput) {
      return res.status(400).json({ error: "Meddelande eller fråga saknas." });
    }

    try {
      const projectId = process.env.GOOGLE_CLOUD_PROJECT || "joakim-hansson-lab";
      const region = process.env.GCP_REGION || "europe-west1";
      const { nodes: currentNodes, edges: currentEdges } = await ctx.getActiveGraphData();

      const nodesSummary = currentNodes
        .map(n => `- ${n.name} (Typ: ${n.type}, Status: ${n.state || "AsIs"}, Kritikalitet: ${n.criticality || "Medium"}, Skuld: ${n.techDebt || "Low"})`)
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

      const effectiveNodeEnv = ctx.nodeEnv ?? process.env.NODE_ENV;
      const useVertex =
        effectiveNodeEnv === "production" ||
        Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS) ||
        Boolean(process.env.GOOGLE_CLOUD_PROJECT);

      if (useVertex) {
        const modelName = process.env.VERTEX_AI_MODEL || "gemini-2.5-flash";
        try {
          const vertexAI = getVertexAiClient(projectId, region);
          const generativeModel = vertexAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              maxOutputTokens: 1000,
              temperature: 0.3
            }
          });

          const promptText = `${systemInstructions}\n\nAnvändarens fråga: "${promptInput}"\nSvara nu:`;
          const response = await generativeModel.generateContent({
            contents: [{ role: "user", parts: [{ text: promptText }] }]
          });

          const responseText =
            response.response.candidates?.[0]?.content?.parts?.[0]?.text || "Kunde inte generera svar från Vertex AI.";
          return res.json({ response: responseText });
        } catch (vertexErr: unknown) {
          console.error(
            "[COPILOT] Vertex AI generation failed, falling back to local simulation:",
            vertexErr instanceof Error ? vertexErr.message : String(vertexErr)
          );
        }
      }

      let responseText = "";
      const lower = promptInput.toLowerCase();
      if (lower.includes("skjuv") || lower.includes("shear") || lower.includes("söm")) {
        responseText = "AURA: Jag ser att du letar efter kritiska skjuvsömmar i landskapet. Baserat på grafens tidsfaktorer har vi en klyfta mellan snabba frontends (tempo 1) och tunga kärnsystem (tempo 24–60). Rekommendationen är att isolera eller klyva kopplingen via ett Out-of-Process API-kontrakt för att hålla skjuvningen under S_max = 0.35.";
      } else if (lower.includes("blast") || lower.includes("konsekvens") || lower.includes("radie")) {
        responseText = "AURA: Enligt graf-analysen har kärnsystem med många POINT-TO-POINT-integrationer högst Blast Index. Förändringar i sådana nav bör först verifieras med Blast Radius-traversering och koordineras med ansvarigt ägarteam.";
      } else if (lower.includes("gdpr") || lower.includes("personuppgift")) {
        const gdprCount = currentNodes.filter(n => Boolean(n.gdpr)).length;
        responseText = `AURA: Det finns för närvarande ${gdprCount} informationsnoder i grafen som bär personuppgifter (GDPR-klassade). Kontrollera MASTERED_BY-kopplingarna i Dataklassning för att säkerställa entydig master och skyddsklassning.`;
      } else {
        responseText = `AURA: Det aktuella systemlandskapet innehåller totalt ${currentNodes.length} arkitekturtillgångar och ${currentEdges.length} relationer. Jag rekommenderar att granska scenariot för betalningskonsolidering samt utvärdera aktiva förslag i granskningskön för att sänka den tekniska skulden.`;
      }

      res.json({ response: responseText });
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/copilot/chat");
    }
  });

  router.get("/api/portfolio/obsolescence", async (_req, res) => {
    try {
      res.json(await ctx.getRepos().portfolio.listObsolescenceRecords());
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/portfolio/obsolescence");
    }
  });

  router.post("/api/portfolio/obsolescence", async (req, res) => {
    try {
      const item = (req.body || {}) as Partial<PortfolioObsolescenceRecord>;
      if (!item.name) return res.status(400).json({ error: "Komponentnamn saknas." });
      const record: PortfolioObsolescenceRecord = {
        ...item,
        id: item.id || `obs-${crypto.randomUUID().split("-")[0]}`,
        name: String(item.name)
      };
      res.json(await ctx.getRepos().portfolio.upsertObsolescenceRecord(record));
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/portfolio/obsolescence");
    }
  });

  router.get("/api/portfolio/replacements", async (_req, res) => {
    try {
      res.json(await ctx.getRepos().portfolio.listReplacementCandidates());
    } catch (err: unknown) {
      sendRouteError(res, err, "GET /api/portfolio/replacements");
    }
  });

  router.post("/api/portfolio/replacements", async (req, res) => {
    try {
      const item = (req.body || {}) as Partial<PortfolioReplacementCandidateRecord>;
      if (!item.id && !item.name) return res.status(400).json({ error: "Ogiltig ersättningskandidat." });
      const record: PortfolioReplacementCandidateRecord = {
        ...item,
        id: item.id || `rep-${crypto.randomUUID().split("-")[0]}`,
        name: String(item.name || item.id)
      };
      res.json(await ctx.getRepos().portfolio.upsertReplacementCandidate(record));
    } catch (err: unknown) {
      sendRouteError(res, err, "POST /api/portfolio/replacements");
    }
  });

  return router;
}
