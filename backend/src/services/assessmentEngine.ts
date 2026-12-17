import crypto from "crypto";
import { EANode } from "../types/coreTypes";
import { SqlDatabase, bindTransactionAsDatabase } from "../db/database";
import { createTransformationRepo } from "../db/repos/transformationRepo";
import { deriveSaasIam001EvidenceForObject } from "./entraIngestEngine";
import { createDefaultInitiatives, InitiativeRecord } from "./initiativesEngine";
import {
  assertOptionScoringAllowed,
  createDefaultProcurements,
  evaluateProcurementConflictGuard,
  ProcurementRecord
} from "./procurementEngine";

export type AssessmentValue = "Uppfyllt" | "Delvis" | "Ej uppfyllt" | "Okänt" | "Ej bedömt";
export type EvidenceSourceClass = "Oberoende" | "Leverantörens" | "Egen";
export type EvidenceOrigin =
  | "Sondering"
  | "RFI"
  | "Demo"
  | "Befintligt avtal"
  | "Egen prövning"
  | "Självbedömning"
  | "EntraIngest";

export interface AssessmentEvidenceItem {
  id: string;
  varde: AssessmentValue;
  kalla: string;
  citat?: string;
  url?: string;
  datum?: string;
  konfidens: "Hög" | "Medel" | "Låg";
  ursprung: EvidenceOrigin;
  kallklass: EvidenceSourceClass;
  registeredAt: string;
}

export interface StoredCellAssessment {
  id: string;
  procurementId: string;
  decisionId: string;
  optionId: string;
  requirementId: string;
  varde: AssessmentValue;
  lage: "Föreslaget" | "Bekräftat";
  atgard?: "RFI-fråga" | "Uteslutning";
  motivering?: string;
  bedomdAv?: string;
  bedomdAt?: string;
  bekraftadAv?: string;
  bekraftadAt?: string;
  nyaBelaggEfterBekraftelse: number;
  belagg: AssessmentEvidenceItem[];
}

export interface MethodologicalObservation {
  typ: "Referens" | "Drivkraft" | "Evidens";
  text: string;
}

const VALUE_RANK: Record<string, number | null> = {
  Uppfyllt: 3,
  Delvis: 2,
  "Ej uppfyllt": 1,
  Okänt: null,
  "Ej bedömt": null
};

export function symbolForValue(v: AssessmentValue): string {
  switch (v) {
    case "Uppfyllt":
      return "✅";
    case "Delvis":
      return "🟡";
    case "Ej uppfyllt":
      return "❌";
    case "Okänt":
      return "❔";
    default:
      return "—";
  }
}

// Seeded rich assessments for proc-billing-1 / dec-val-1 demonstrating:
// - Mainframe Reference Baseline (arReferens = true)
// - CloudPay internal option (predominantly Egen evidence -> triggers Evidensasymmetri S11!)
// - Stripe SaaS candidate (conflicting evidence ⚠ on GDPR-001 + ❔ Okänt on SEC-001)
// - MuleSoft & Salesforce candidates
const DEFAULT_ASSESSMENTS: readonly StoredCellAssessment[] = [
  // Mainframe (Reference Baseline)
  {
    id: "ass-mf-2",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-ref-mainframe",
    requirementId: "preq-2",
    varde: "Uppfyllt",
    lage: "Bekräftat",
    motivering: "Körs i egen hall i Sverige (EU/EES), men saknar automatiserad fältgallring utan batchjobb.",
    bekraftadAv: "Alex Exempel",
    bekraftadAt: "2026-12-08T10:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-mf-2",
        varde: "Uppfyllt",
        kalla: "Intern driftrevision Hall A",
        citat: "All DB2-reskontra lagras on-prem i Sverige.",
        datum: "2026-11-15",
        konfidens: "Hög",
        ursprung: "Egen prövning",
        kallklass: "Oberoende",
        registeredAt: "2026-12-08T10:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-mf-3",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-ref-mainframe",
    requirementId: "preq-3",
    varde: "Ej uppfyllt",
    lage: "Bekräftat",
    motivering: "Nattlig batchclearing (24h fördröjning) — klarar ej realtidskravet.",
    bekraftadAv: "Kim Exempel",
    bekraftadAt: "2026-12-08T10:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-mf-3",
        varde: "Ej uppfyllt",
        kalla: "Driftlogg z/OS Batch",
        citat: "Clearing fönster 02:00-04:30 CET.",
        konfidens: "Hög",
        ursprung: "Egen prövning",
        kallklass: "Oberoende",
        registeredAt: "2026-12-08T10:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-mf-4",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-ref-mainframe",
    requirementId: "preq-4",
    varde: "Ej uppfyllt",
    lage: "Bekräftat",
    motivering: "Exponerar direkt DB2-tabell och fastbredds-MQ utan OpenAPI/AsyncAPI.",
    bekraftadAv: "Kim Exempel",
    bekraftadAt: "2026-12-08T10:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: []
  },
  // CloudPay Target Ledger (Internal option relying on Egen evidence -> triggers Evidensasymmetri!)
  {
    id: "ass-cp-2",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-internal-cloudpay",
    requirementId: "preq-2",
    varde: "Uppfyllt",
    lage: "Föreslaget",
    motivering: "Planerad drift i AWS eu-north-1 (Stockholm) med TTL-gallring.",
    bedomdAv: "Team Billing Hub",
    bedomdAt: "2026-12-09T09:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-cp-2",
        varde: "Uppfyllt",
        kalla: "Projektets egen arkitekturskiss",
        citat: "Lagras i Aurora eu-north-1.",
        konfidens: "Medel",
        ursprung: "Självbedömning",
        kallklass: "Egen",
        registeredAt: "2026-12-09T09:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-cp-3",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-internal-cloudpay",
    requirementId: "preq-3",
    varde: "Uppfyllt",
    lage: "Föreslaget",
    motivering: "Byggs för händelsestyrd SEPA-clearing.",
    bedomdAv: "Team Billing Hub",
    bedomdAt: "2026-12-09T09:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-cp-3",
        varde: "Uppfyllt",
        kalla: "Teamets lasttest i dev",
        citat: "Uppmätt 310 tx/s i syntetisk miljö.",
        konfidens: "Medel",
        ursprung: "Självbedömning",
        kallklass: "Egen",
        registeredAt: "2026-12-09T09:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-cp-4",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-internal-cloudpay",
    requirementId: "preq-4",
    varde: "Uppfyllt",
    lage: "Föreslaget",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-cp-4",
        varde: "Uppfyllt",
        kalla: "OpenAPI-utkast i git",
        konfidens: "Hög",
        ursprung: "Självbedömning",
        kallklass: "Egen",
        registeredAt: "2026-12-09T09:00:00.000Z"
      }
    ]
  },
  // Stripe SaaS Candidate (Oberoende + Leverantörens evidence, plus conflicting evidence ⚠ on GDPR-001 & ❔ on SAAS-IAM-001!)
  {
    id: "ass-st-1",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-saas-stripe",
    requirementId: "preq-1",
    varde: "Okänt",
    lage: "Föreslaget",
    motivering: "SAML SSO finns i dokumentation men SCIM-licensvillkor ej bekräftade i offert.",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-st-1",
        varde: "Okänt",
        kalla: "Stripe Docs SSO",
        url: "https://docs.stripe.com/sso",
        citat: "SAML 2.0 stöds för Enterprise-konton.",
        konfidens: "Medel",
        ursprung: "Sondering",
        kallklass: "Leverantörens",
        registeredAt: "2026-12-10T12:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-st-2",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-saas-stripe",
    requirementId: "preq-2",
    varde: "Delvis",
    lage: "Föreslaget",
    atgard: "RFI-fråga",
    motivering: "Motstridiga belägg om amerikansk telemetri-/supportåtkomst trots EU-vault.",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-st-2a",
        varde: "Uppfyllt",
        kalla: "Stripe EU Data Residency Whitepaper",
        citat: "Merchant ledger data stored in Dublin (eu-west-1).",
        konfidens: "Medel",
        ursprung: "Sondering",
        kallklass: "Leverantörens",
        registeredAt: "2026-12-10T12:00:00.000Z"
      },
      {
        id: "bel-st-2b",
        varde: "Delvis",
        kalla: "EDPB / Oberoende DPIA-granskning",
        citat: "Global fraud-telemetri replikeras till US-kluster om ej särskilt avtalat.",
        konfidens: "Hög",
        ursprung: "Sondering",
        kallklass: "Oberoende",
        registeredAt: "2026-12-10T12:05:00.000Z"
      }
    ]
  },
  {
    id: "ass-st-3",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-saas-stripe",
    requirementId: "preq-3",
    varde: "Uppfyllt",
    lage: "Bekräftat",
    bekraftadAv: "Alex Exempel",
    bekraftadAt: "2026-12-11T08:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-st-3",
        varde: "Uppfyllt",
        kalla: "SOC 2 Type II & PoC-benchmark",
        citat: "p99 webhook/SEPA-latens 190 ms.",
        konfidens: "Hög",
        ursprung: "Demo",
        kallklass: "Oberoende",
        registeredAt: "2026-12-11T08:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-st-4",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-saas-stripe",
    requirementId: "preq-4",
    varde: "Uppfyllt",
    lage: "Bekräftat",
    bekraftadAv: "Kim Exempel",
    bekraftadAt: "2026-12-11T08:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-st-4",
        varde: "Uppfyllt",
        kalla: "Stripe OpenAPI Spec GitHub",
        url: "https://github.com/stripe/openapi",
        citat: "Versionerad OpenAPI 3.1-spec med datumstämplad bakåtkompatibilitet.",
        konfidens: "Hög",
        ursprung: "Sondering",
        kallklass: "Oberoende",
        registeredAt: "2026-12-11T08:00:00.000Z"
      }
    ]
  },
  {
    id: "ass-st-5",
    procurementId: "proc-billing-1",
    decisionId: "dec-val-1",
    optionId: "opt-saas-stripe",
    requirementId: "preq-5",
    varde: "Uppfyllt",
    lage: "Bekräftat",
    bekraftadAv: "Alex Exempel",
    bekraftadAt: "2026-12-11T08:00:00.000Z",
    nyaBelaggEfterBekraftelse: 0,
    belagg: [
      {
        id: "bel-st-5",
        varde: "Uppfyllt",
        kalla: "ISO/IEC 27001 & SOC 2 Type II revisorsintyg",
        konfidens: "Hög",
        ursprung: "RFI",
        kallklass: "Oberoende",
        registeredAt: "2026-12-11T08:00:00.000Z"
      }
    ]
  }
];

export function createDefaultAssessments(): StoredCellAssessment[] {
  return structuredClone(DEFAULT_ASSESSMENTS) as StoredCellAssessment[];
}

export function findProcurementAndDecision(
  decisionOrProcId: string,
  explicitProcurementId?: string,
  procurements: readonly ProcurementRecord[] = createDefaultProcurements()
): {
  proc: ProcurementRecord;
  decision: ProcurementRecord["valDecision"];
} {
  let proc = explicitProcurementId ? procurements.find(p => p.id === explicitProcurementId) : undefined;
  if (!proc) {
    proc = procurements.find(
      p =>
        p.id === decisionOrProcId ||
        p.valDecision.id === decisionOrProcId ||
        p.goNoGoDecision.id === decisionOrProcId
    );
  }
  if (!proc) {
    throw new Error(`Beslut eller upphandling '${decisionOrProcId}' hittades inte.`);
  }
  const decision = proc.goNoGoDecision.id === decisionOrProcId ? proc.goNoGoDecision : proc.valDecision;
  return { proc, decision };
}

function buildAssessmentsWithEntraIamEvidence(
  proc: ProcurementRecord,
  nodes: EANode[],
  assessments: readonly StoredCellAssessment[]
): StoredCellAssessment[] {
  const working = assessments.map(a => structuredClone(a));
  if (nodes.length === 0) return working;
  const iamReq = proc.requirements.find(r => r.key === "SAAS-IAM-001" || r.key === "IAM-001");
  if (!iamReq) return working;

  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  for (const opt of proc.valDecision.options) {
    if (!opt.targetObjectId) continue;
    const targetNode = nodeMap.get(opt.targetObjectId);
    if (!targetNode || (targetNode.type !== "Applikation" && targetNode.type !== "Service")) continue;

    const existing = working.find(
      a => a.procurementId === proc.id && a.optionId === opt.id && a.requirementId === iamReq.id
    );
    if (!existing) {
      const derived = deriveSaasIam001EvidenceForObject(targetNode);
      working.push({
        id: `ass-entra-${opt.id}-${iamReq.id}`,
        procurementId: proc.id,
        decisionId: proc.valDecision.id,
        optionId: opt.id,
        requirementId: iamReq.id,
        varde: derived.varde,
        lage: "Föreslaget",
        motivering: "Automatiskt härledd ur Entra ID-koppling (Etapp 1 #119).",
        bedomdAv: "Entra ID Ingest",
        bedomdAt: new Date().toISOString(),
        nyaBelaggEfterBekraftelse: 0,
        belagg: [
          {
            id: `bel-entra-${opt.id}`,
            varde: derived.varde,
            kalla: derived.kalla,
            citat: derived.citat,
            datum: derived.datum,
            konfidens: derived.konfidens,
            ursprung: "EntraIngest",
            kallklass: "Oberoende",
            registeredAt: new Date().toISOString()
          }
        ]
      });
    }
  }
  return working;
}

export function applyDecisionReferenceOption(
  proc: ProcurementRecord,
  decisionOrProcId: string,
  optionId: string
): { procurement: ProcurementRecord; decision: ProcurementRecord["valDecision"] } {
  const nextProc = structuredClone(proc);
  const decision =
    nextProc.goNoGoDecision.id === decisionOrProcId ? nextProc.goNoGoDecision : nextProc.valDecision;
  for (const opt of decision.options) {
    opt.isReference = opt.id === optionId;
  }
  return { procurement: nextProc, decision };
}

export async function setDecisionReferenceOptionInDb(
  sqlDb: SqlDatabase,
  decisionOrProcId: string,
  optionId: string
): Promise<ProcurementRecord["valDecision"]> {
  return sqlDb.withTransaction(async tx => {
    const repo = createTransformationRepo(bindTransactionAsDatabase(tx, sqlDb.dialect));
    const entries = await repo.listProcurements();
    const targetEntry = entries.find(
      e =>
        e.record.id === decisionOrProcId ||
        e.record.valDecision.id === decisionOrProcId ||
        e.record.goNoGoDecision.id === decisionOrProcId
    );
    if (!targetEntry) {
      throw new Error(`Beslut eller upphandling '${decisionOrProcId}' hittades inte.`);
    }
    const { procurement, decision } = applyDecisionReferenceOption(
      targetEntry.record,
      decisionOrProcId,
      optionId
    );
    await repo.upsertProcurement(procurement, { expectedRevision: targetEntry.revision });
    return decision;
  });
}

export function buildDecisionComparisonMatrix(
  decisionOrProcId: string,
  nodes: EANode[] = [],
  explicitProcurementId?: string,
  procurements: readonly ProcurementRecord[] = createDefaultProcurements(),
  assessments: readonly StoredCellAssessment[] = DEFAULT_ASSESSMENTS,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives()
) {
  const { proc, decision } = findProcurementAndDecision(decisionOrProcId, explicitProcurementId, procurements);
  const effectiveAssessments = buildAssessmentsWithEntraIamEvidence(proc, nodes, assessments);

  const guard = evaluateProcurementConflictGuard(proc, initiatives);

  // Place Reference option first (#114, P11)
  const orderedOptions = [...decision.options].sort((a, b) => {
    if (Boolean(a.isReference) !== Boolean(b.isReference)) return a.isReference ? -1 : 1;
    return 0;
  });
  const refOpt = orderedOptions.find(o => o.isReference);

  const getCellRecord = (optionId: string, reqId: string) =>
    effectiveAssessments.find(
      a => a.procurementId === proc.id && a.optionId === optionId && a.requirementId === reqId
    );

  // Build rows × cells
  const rows = proc.requirements.map(req => {
    const refCell = refOpt ? getCellRecord(refOpt.id, req.id) : undefined;
    const refRank = refCell ? VALUE_RANK[refCell.varde] ?? null : null;

    const cells = orderedOptions.map(opt => {
      const rec = getCellRecord(opt.id, req.id);
      const varde: AssessmentValue = rec?.varde || "Ej bedömt";
      const belagg = rec?.belagg || [];
      const belaggVarden = Array.from(new Set(belagg.map(b => b.varde)));
      const motstridiga = belaggVarden.length >= 2;
      const obekraftat = req.typ === "Skall" && varde === "Okänt";
      const kallklasser = Array.from(new Set(belagg.map(b => b.kallklass)));

      let motReferens: "Bättre" | "Sämre" | "Lika" | null = null;
      if (refOpt && opt.id !== refOpt.id) {
        const myRank = VALUE_RANK[varde] ?? null;
        if (refRank !== null && myRank !== null) {
          motReferens = myRank > refRank ? "Bättre" : myRank < refRank ? "Sämre" : "Lika";
        }
      }

      const enrichedEvidence = belagg.map(b => ({
        ...b,
        // Engelska fältalias för konsistent API-ergonomi (#129)
        value: b.varde,
        source: b.kalla,
        quote: b.citat,
        date: b.datum,
        confidence: b.konfidens,
        origin: b.ursprung,
        sourceClass: b.kallklass
      }));

      return {
        optionId: opt.id,
        assessmentId: rec?.id,
        varde,
        value: varde,
        symbol: symbolForValue(varde),
        lage: rec?.lage || null,
        status: rec?.lage || null,
        atgard: rec?.atgard || null,
        action: rec?.atgard || null,
        motivering: rec?.motivering || null,
        rationale: rec?.motivering || null,
        obekraftat,
        antalBelagg: belagg.length,
        evidenceCount: belagg.length,
        motstridiga,
        conflictingEvidence: motstridiga,
        belaggVarden,
        ursprung: Array.from(new Set(belagg.map(b => b.ursprung))),
        nyaBelaggEfterBekraftelse: rec?.nyaBelaggEfterBekraftelse || 0,
        bedomdAv: rec?.bedomdAv,
        bedomdAt: rec?.bedomdAt,
        bekraftadAv: rec?.bekraftadAv,
        bekraftadAt: rec?.bekraftadAt,
        kallklasser,
        sourceClasses: kallklasser,
        motReferens,
        vsReference: motReferens,
        belagg: enrichedEvidence,
        evidence: enrichedEvidence
      };
    });

    return {
      requirementId: req.id,
      key: req.key,
      title: req.title,
      sheet: req.sheet,
      area: req.area,
      requirementType: req.typ,
      catalogType: req.catalogTyp,
      typeChanged: req.typChanged,
      typeOverrideRationale: req.typMotivering,
      typ: req.typ,
      catalogTyp: req.catalogTyp,
      typChanged: req.typChanged,
      typMotivering: req.typMotivering,
      requirementText: req.requirementText,
      isDriver: req.isDriver,
      acceptanceCriterion: req.acceptanceCriterion,
      cells
    };
  });

  // Build column summaries
  const alternatives = orderedOptions.map(opt => {
    let uppfyllt = 0;
    let delvis = 0;
    let ejUppfyllt = 0;
    let okant = 0;
    let ejBedomt = 0;
    let foreslagna = 0;
    let bekraftade = 0;
    let motstridiga = 0;
    let skallEjUppfyllda = 0;
    let skallObekraftade = 0;
    let skallObekraftadeUtanAtgard = 0;
    let rfiFragor = 0;
    let antalBelagg = 0;
    const uteslutningsgrunder: string[] = [];
    const kallklasser: Record<string, number> = {};

    let battre = 0;
    let samre = 0;
    let lika = 0;
    let ejJamforbara = 0;

    for (const row of rows) {
      const cell = row.cells.find(c => c.optionId === opt.id)!;
      if (cell.varde === "Uppfyllt") uppfyllt++;
      else if (cell.varde === "Delvis") delvis++;
      else if (cell.varde === "Ej uppfyllt") ejUppfyllt++;
      else if (cell.varde === "Okänt") okant++;
      else ejBedomt++;

      if (cell.lage === "Föreslaget") foreslagna++;
      if (cell.lage === "Bekräftat") bekraftade++;
      if (cell.motstridiga) motstridiga++;
      if (cell.atgard === "RFI-fråga") rfiFragor++;

      if (row.typ === "Skall") {
        if (cell.varde === "Ej uppfyllt") {
          skallEjUppfyllda++;
          uteslutningsgrunder.push(`${row.key || row.title} (Ej uppfyllt)`);
        } else if (cell.varde === "Okänt") {
          skallObekraftade++;
          if (cell.atgard === "Uteslutning") {
            uteslutningsgrunder.push(`${row.key || row.title} (Obekräftat -> Uteslutning)`);
          } else if (cell.atgard !== "RFI-fråga") {
            skallObekraftadeUtanAtgard++;
          }
        }
      }

      antalBelagg += cell.antalBelagg;
      for (const b of cell.belagg) {
        kallklasser[b.kallklass] = (kallklasser[b.kallklass] || 0) + 1;
      }

      if (refOpt && opt.id !== refOpt.id) {
        if (cell.motReferens === "Bättre") battre++;
        else if (cell.motReferens === "Sämre") samre++;
        else if (cell.motReferens === "Lika") lika++;
        else ejJamforbara++;
      }
    }

    const kallklassSummary =
      Object.keys(kallklasser).length === 0
        ? "Inga belägg"
        : Object.entries(kallklasser)
            .map(([k, n]) => `${k} ${n}`)
            .join(" · ");

    return {
      id: opt.id,
      name: opt.name,
      deliveryForm: opt.deliveryForm,
      isRecommended: Boolean(opt.isRecommended),
      conflictAffected: Boolean(opt.conflictAffected),
      isReference: Boolean(opt.isReference),
      sourceClassSummary: kallklassSummary,
      kallklassSummary,
      vsReference:
        refOpt && opt.id !== refOpt.id
          ? { better: battre, worse: samre, equal: lika, incomparable: ejJamforbara }
          : null,
      motReferens: refOpt && opt.id !== refOpt.id ? { battre, samre, lika, ejJamforbara } : null,
      summary: {
        fulfilled: uppfyllt,
        partial: delvis,
        notFulfilled: ejUppfyllt,
        unknown: okant,
        unassessed: ejBedomt,
        proposedCount: foreslagna,
        confirmedCount: bekraftade,
        conflictingCount: motstridiga,
        mustNotFulfilledCount: skallEjUppfyllda,
        mustUnknownCount: skallObekraftade,
        mustUnknownWithoutActionCount: skallObekraftadeUtanAtgard,
        rfiQuestionsCount: rfiFragor,
        disqualificationGrounds: uteslutningsgrunder,
        evidenceCount: antalBelagg,
        sourceClasses: kallklasser
      },
      summa: {
        uppfyllt,
        delvis,
        ejUppfyllt,
        okant,
        ejBedomt,
        foreslagna,
        bekraftade,
        motstridiga,
        skallEjUppfyllda,
        skallObekraftade,
        skallObekraftadeUtanAtgard,
        rfiFragor,
        uteslutningsgrunder,
        antalBelagg,
        kallklasser
      }
    };
  });

  // Compute the 5 Methodological Observations (#114, P11, S11)
  const iakttagelser: MethodologicalObservation[] = [];

  // 1. Missing reference baseline
  if (!refOpt) {
    iakttagelser.push({
      typ: "Referens",
      text: "Saknad referenslinje (P11): Inget alternativ är markerat som Nuläge/Referenslinje, vilket döljer vad som faktiskt blir bättre eller sämre än idag."
    });
  }

  // 2–4. Driver checks
  const driverRows = rows.filter(r => r.isDriver);
  if (driverRows.length === 0) {
    iakttagelser.push({
      typ: "Drivkraft",
      text: "Saknad drivkraft (P11): Inget krav är markerat som Drivkraft (🎯) — skälet till förändringen framgår inte i matrisen."
    });
  } else {
    for (const dr of driverRows) {
      if (refOpt) {
        const refC = dr.cells.find(c => c.optionId === refOpt.id);
        if (refC?.varde === "Uppfyllt") {
          iakttagelser.push({
            typ: "Drivkraft",
            text: `Drivkraft redan uppfylld i nuläget: '${dr.key || dr.title}' har ✅ på referenslinjen (${refOpt.name}).`
          });
        }
      }
      const nonRefAssessed = dr.cells.filter(
        c => (!refOpt || c.optionId !== refOpt.id) && c.varde !== "Ej bedömt" && c.varde !== "Okänt"
      );
      if (nonRefAssessed.length >= 2) {
        const distinct = new Set(nonRefAssessed.map(c => c.varde));
        if (distinct.size === 1) {
          iakttagelser.push({
            typ: "Drivkraft",
            text: `Icke-särskiljande drivkraft: Samtliga bedömda vägval har exakt samma utfall (${nonRefAssessed[0].symbol}) på drivkraften '${dr.key || dr.title}'.`
          });
        }
      }
    }
  }

  // 5. Evidence asymmetry (S11)
  const candidateAlts = alternatives.filter(a => !a.isReference && a.summa.uppfyllt + a.summa.delvis + a.summa.ejUppfyllt > 0);
  if (candidateAlts.length >= 2) {
    const onlySelfOrEmpty = candidateAlts.filter(a => {
      const kk = a.summa.kallklasser;
      const extCount = (kk.Oberoende || 0) + (kk["Leverantörens"] || 0);
      const ownCount = kk.Egen || 0;
      return extCount === 0 || ownCount > extCount * 2;
    });
    const externallyBacked = candidateAlts.filter(a => (a.summa.kallklasser.Oberoende || 0) > 0);
    if (onlySelfOrEmpty.length > 0 && externallyBacked.length > 0) {
      iakttagelser.push({
        typ: "Evidens",
        text: `Evidensasymmetri (S11): ${onlySelfOrEmpty.map(a => `'${a.name}'`).join(", ")} vilar huvudsakligen på Egen utsago/inga externa belägg medan ${externallyBacked.map(a => `'${a.name}'`).join(", ")} bedömts på Oberoende belägg.`
      });
    }
  }

  const observations = iakttagelser.map(obs => ({
    kind: obs.typ,
    typ: obs.typ,
    text: obs.text
  }));

  return {
    decisionId: decision.id,
    decisionTitle: decision.title,
    procurementId: proc.id,
    procurementTitle: proc.title,
    requirementSelectionState: proc.kravurvalState,
    kravurvalState: proc.kravurvalState,
    selfAssessmentBlockedMessage: guard.selfAssessmentBlocked ? guard.warnings[0] : null,
    referenceOptionId: refOpt?.id || null,
    referensAlternativId: refOpt?.id || null,
    observations,
    iakttagelser: observations,
    alternatives,
    rows
  };
}

export interface SubmitDecisionAssessmentsInput {
  decisionOrProcId: string;
  procurementId?: string;
  optionId: string;
  actor?: string;
  dryRun?: boolean;
  rows: Array<{
    requirementId?: string;
    key?: string;
    varde?: AssessmentValue;
    value?: AssessmentValue;
    motivering?: string;
    rationale?: string;
    atgard?: "RFI-fråga" | "Uteslutning" | "ingen";
    action?: "RFI-fråga" | "Uteslutning" | "ingen";
    bekrafta?: boolean;
    confirm?: boolean;
    belagg?: Array<{
      varde?: AssessmentValue;
      value?: AssessmentValue;
      kalla?: string;
      source?: string;
      citat?: string;
      quote?: string;
      url?: string;
      datum?: string;
      date?: string;
      konfidens?: "Hög" | "Medel" | "Låg";
      confidence?: "Hög" | "Medel" | "Låg";
      ursprung?: EvidenceOrigin;
      origin?: EvidenceOrigin;
      kallklass?: EvidenceSourceClass;
      sourceClass?: EvidenceSourceClass;
    }>;
    evidence?: Array<{
      varde?: AssessmentValue;
      value?: AssessmentValue;
      kalla?: string;
      source?: string;
      citat?: string;
      quote?: string;
      url?: string;
      datum?: string;
      date?: string;
      konfidens?: "Hög" | "Medel" | "Låg";
      confidence?: "Hög" | "Medel" | "Låg";
      ursprung?: EvidenceOrigin;
      origin?: EvidenceOrigin;
      kallklass?: EvidenceSourceClass;
      sourceClass?: EvidenceSourceClass;
    }>;
  }>;
}

export function applyDecisionAssessmentsSubmission(
  proc: ProcurementRecord,
  decision: ProcurementRecord["valDecision"],
  existingAssessments: readonly StoredCellAssessment[],
  input: SubmitDecisionAssessmentsInput,
  initiatives: readonly InitiativeRecord[] = createDefaultInitiatives()
): {
  upserted: StoredCellAssessment[];
  deletedIds: string[];
  summary: {
    dryRun: boolean;
    savedCount: number;
    removedCount: number;
    newEvidenceCount: number;
    confirmedCount: number;
    retainedConfirmedKeys: string[];
    sparade: number;
    borttagna: number;
    nyaBelagg: number;
    bekraftade: number;
    behollnaBekraftade: string[];
  };
} {
  // Enforce P23 Self-Assessment Guard (throws statusCode = 409 if blocked!)
  assertOptionScoringAllowed(proc, input.optionId, initiatives);

  const dryRun = Boolean(input.dryRun);
  const actor = input.actor || "Granskare";
  const now = new Date().toISOString();

  let sparade = 0;
  let borttagna = 0;
  let nyaBelagg = 0;
  let bekraftade = 0;
  const behollnaBekraftade: string[] = [];
  const upserted: StoredCellAssessment[] = [];
  const deletedIds: string[] = [];

  for (const r of input.rows) {
    const req = r.requirementId
      ? proc.requirements.find(x => x.id === r.requirementId)
      : proc.requirements.find(x => x.key === r.key || x.title === r.key);
    if (!req) continue;

    const existing = existingAssessments.find(
      a => a.procurementId === proc.id && a.optionId === input.optionId && a.requirementId === req.id
    );

    const effectiveVarde = r.varde ?? r.value;
    const effectiveMotivering = r.motivering ?? r.rationale;
    const effectiveAtgard = r.atgard ?? r.action;
    const effectiveBekrafta = Boolean(r.bekrafta ?? r.confirm);
    const rawEvidence = r.belagg ?? r.evidence ?? [];

    if (effectiveVarde === "Ej bedömt") {
      if (existing && !dryRun) {
        deletedIds.push(existing.id);
      }
      borttagna++;
      continue;
    }

    const incomingEvidence: AssessmentEvidenceItem[] = rawEvidence.map(b => ({
      id: `bel-${crypto.randomUUID().split("-")[0]}`,
      varde: (b.varde ?? b.value ?? "Okänt") as AssessmentValue,
      kalla: String(b.kalla ?? b.source ?? "Extern källa"),
      citat: b.citat ?? b.quote,
      url: b.url,
      datum: b.datum ?? b.date ?? now.slice(0, 10),
      konfidens: b.konfidens ?? b.confidence ?? "Medel",
      ursprung: b.ursprung ?? b.origin ?? "Sondering",
      kallklass: b.kallklass ?? b.sourceClass ?? "Leverantörens",
      registeredAt: now
    }));
    nyaBelagg += incomingEvidence.length;

    // Confirmation protection (#113): never overwrite a Bekräftat cell unless r.bekrafta/confirm === true!
    if (existing?.lage === "Bekräftat" && !effectiveBekrafta) {
      behollnaBekraftade.push(req.key || req.title);
      if (!dryRun && incomingEvidence.length > 0) {
        upserted.push({
          ...structuredClone(existing),
          belagg: [...existing.belagg, ...incomingEvidence],
          nyaBelaggEfterBekraftelse: existing.nyaBelaggEfterBekraftelse + incomingEvidence.length
        });
      }
      continue;
    }

    const nextAtgard = effectiveAtgard === "ingen" ? undefined : effectiveAtgard ?? existing?.atgard;
    const nextLage: "Föreslaget" | "Bekräftat" = effectiveBekrafta ? "Bekräftat" : existing?.lage || "Föreslaget";
    if (effectiveBekrafta) bekraftade++;

    const nextRecord: StoredCellAssessment = {
      id: existing?.id || `ass-${crypto.randomUUID().split("-")[0]}`,
      procurementId: proc.id,
      decisionId: decision.id,
      optionId: input.optionId,
      requirementId: req.id,
      varde: effectiveVarde || existing?.varde || incomingEvidence[0]?.varde || "Okänt",
      lage: nextLage,
      atgard: nextAtgard,
      motivering: effectiveMotivering ?? existing?.motivering,
      bedomdAv: actor,
      bedomdAt: now,
      bekraftadAv: effectiveBekrafta ? actor : existing?.bekraftadAv,
      bekraftadAt: effectiveBekrafta ? now : existing?.bekraftadAt,
      nyaBelaggEfterBekraftelse: effectiveBekrafta ? 0 : existing?.nyaBelaggEfterBekraftelse || 0,
      belagg: [...(existing?.belagg || []), ...incomingEvidence]
    };

    if (!dryRun) {
      upserted.push(nextRecord);
    }
    sparade++;
  }

  return {
    upserted,
    deletedIds,
    summary: {
      dryRun,
      savedCount: sparade,
      removedCount: borttagna,
      newEvidenceCount: nyaBelagg,
      confirmedCount: bekraftade,
      retainedConfirmedKeys: behollnaBekraftade,
      sparade,
      borttagna,
      nyaBelagg,
      bekraftade,
      behollnaBekraftade
    }
  };
}

export async function submitDecisionAssessmentsInDb(
  sqlDb: SqlDatabase,
  input: SubmitDecisionAssessmentsInput
) {
  return sqlDb.withTransaction(async tx => {
    const txDb = bindTransactionAsDatabase(tx, sqlDb.dialect);
    const repo = createTransformationRepo(txDb);
    const procurements = (await repo.listProcurements()).map(p => p.record);
    const initiatives = (await repo.listInitiatives()).map(i => i.record);
    const { proc, decision } = findProcurementAndDecision(
      input.decisionOrProcId,
      input.procurementId,
      procurements
    );
    const existingEntries = await repo.listAssessmentsForProcurement(proc.id);
    const revisionMap = new Map(existingEntries.map(e => [e.record.id, e.revision]));

    const result = applyDecisionAssessmentsSubmission(
      proc,
      decision,
      existingEntries.map(e => e.record),
      input,
      initiatives.length > 0 ? initiatives : undefined
    );

    if (!input.dryRun) {
      for (const delId of result.deletedIds) {
        await txDb.query("DELETE FROM assessments WHERE id = $1", [delId]);
      }
      for (const rec of result.upserted) {
        const expectedRevision = revisionMap.get(rec.id);
        await repo.upsertAssessment(
          rec,
          expectedRevision !== undefined ? { expectedRevision } : undefined
        );
      }
    }
    return result.summary;
  });
}
