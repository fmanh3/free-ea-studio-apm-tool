import {
  EANode,
  EANodeByType,
  GraphStoreAdapter,
  resolveVendorDomain
} from "../types/coreTypes";
import { SqlDatabase } from "../db/database";
import { buildStructuralProposalsBatch, submitStructuralProposalsBatchInDb } from "./proposalsEngine";

export type SsoStatusKind = "VerifiedEntraSso" | "RegisteredNoSso" | "Unlinked";

export interface EntraAppDumpEntry {
  appId: string;
  displayName: string;
  signInAudience?: string;
  ssoMode?: "OIDC" | "SAML" | "PasswordSSO" | "None" | string;
  publisherDomain?: string;
  assignedGroups?: string[];
  credentialExpiryDate?: string;
  isEnabled?: boolean;
}

export interface DerivedSaasIamEvidence {
  requirementKey: "SAAS-IAM-001";
  objectId: string;
  objectName: string;
  // Kanoniska engelska fältnamn (#135)
  value: "Uppfyllt" | "Ej uppfyllt" | "Okänt";
  sourceClass: "Oberoende";
  origin: "EntraIngest";
  confidence: "Hög" | "Medel";
  source: string;
  quote: string;
  date: string;
  // Bakåtkompatibla svenska alias
  varde: "Uppfyllt" | "Ej uppfyllt" | "Okänt";
  kallklass: "Oberoende";
  ursprung: "EntraIngest";
  konfidens: "Hög" | "Medel";
  kalla: string;
  citat: string;
  datum: string;
}

export interface EntraObjectComplianceRow {
  objectId: string;
  objectName: string;
  objectType: string;
  ownerTeamId?: string;
  ownerTeamName?: string;
  accessOwnerTeamId?: string;
  accessOwnerTeamName?: string;
  entraAppIds: string[];
  ssoStatus: SsoStatusKind;
  credentialExpiryDate?: string;
  daysToCredentialExpiry?: number;
  credentialExpiringSoon: boolean;
  credentialExpired: boolean;
  saasIam001Evidence: DerivedSaasIamEvidence;
}

export interface EntraSsoOverviewReport {
  generatedAt: string;
  totalObjects: number;
  verifiedCount: number;
  registeredNoSsoCount: number;
  unlinkedCount: number;
  expiringCredentialsCount: number;
  rows: EntraObjectComplianceRow[];
  sampleDump: EntraAppDumpEntry[];
}

export interface EntraIngestMatchRecord {
  appId: string;
  displayName: string;
  matchedObjectId: string;
  matchedObjectName: string;
  matchMethod: "exact_entra_id" | "domain_and_product" | "normalized_name";
  previousSsoStatus: SsoStatusKind;
  derivedSsoStatus: SsoStatusKind;
  entraAppIdsAfter: string[];
  accessOwnerTeamIdAfter?: string;
  credentialExpiryDateAfter?: string;
  saasIam001Evidence: DerivedSaasIamEvidence;
}

export const SAMPLE_ENTRA_APP_DUMP: EntraAppDumpEntry[] = [
  {
    appId: "00000000-1111-4000-a000-000000000101",
    displayName: "Customer Web Portal (OIDC Prod)",
    ssoMode: "OIDC",
    publisherDomain: "customer.example.org",
    assignedGroups: ["grp-entra-team-5"],
    credentialExpiryDate: new Date(Date.now() + 210 * 86400 * 1000).toISOString().slice(0, 10),
    isEnabled: true
  },
  {
    appId: "00000000-1111-4000-a000-000000000501",
    displayName: "Logistics API Router",
    ssoMode: "OIDC",
    publisherDomain: "logistics.example.org",
    assignedGroups: ["grp-entra-team-2"],
    credentialExpiryDate: new Date(Date.now() + 45 * 86400 * 1000).toISOString().slice(0, 10),
    isEnabled: true
  },
  {
    appId: "00000000-1111-4000-a000-000000000999",
    displayName: "Miro Enterprise Whiteboard (Shadow SaaS)",
    ssoMode: "SAML",
    publisherDomain: "miro.com",
    assignedGroups: ["grp-entra-team-0"],
    credentialExpiryDate: new Date(Date.now() + 180 * 86400 * 1000).toISOString().slice(0, 10),
    isEnabled: true
  }
];

function normalizeUuid(raw: string): string {
  return String(raw || "").trim().toLowerCase();
}

function normalizeDisplayName(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/\((prod|test|dev|stage|oidc|saml|legacy|shadow saas)\)/gi, "")
    .replace(/\b(oidc|saml|prod|sso)\b/gi, "")
    .replace(/[^a-z0-9åäö]/gi, "")
    .trim();
}

export function deriveSsoStatusForNode(node: EANode): SsoStatusKind {
  if (node.type !== "Applikation") {
    return "Unlinked";
  }
  if (node.ssoStatus === "VerifiedEntraSso" || node.ssoStatus === "RegisteredNoSso" || node.ssoStatus === "Unlinked") {
    if ((!node.entraAppIds || node.entraAppIds.length === 0) && node.ssoStatus !== "Unlinked") {
      return node.ssoStatus;
    }
    return node.ssoStatus;
  }
  if (node.entraAppIds && node.entraAppIds.length > 0) {
    return "VerifiedEntraSso";
  }
  return "Unlinked";
}

export function deriveSaasIam001EvidenceForObject(node: EANode, refDate: Date = new Date()): DerivedSaasIamEvidence {
  const ssoStatus = deriveSsoStatusForNode(node);
  const ids = (node.type === "Applikation" ? node.entraAppIds || [] : []).map(normalizeUuid).filter(Boolean);
  const today = refDate.toISOString().slice(0, 10);

  if (ssoStatus === "VerifiedEntraSso" && ids.length > 0) {
    const source = `Microsoft Entra ID (${ids.join(", ")})`;
    const quote = `Aktiv federerad SSO (OIDC/SAML) verifierad i Entra ID med ${ids.length} kopplad(e) appregistrering(ar).`;
    return {
      requirementKey: "SAAS-IAM-001",
      objectId: node.id,
      objectName: node.name,
      value: "Uppfyllt",
      sourceClass: "Oberoende",
      origin: "EntraIngest",
      confidence: "Hög",
      source,
      quote,
      date: today,
      varde: "Uppfyllt",
      kallklass: "Oberoende",
      ursprung: "EntraIngest",
      konfidens: "Hög",
      kalla: source,
      citat: quote,
      datum: today
    };
  }

  if (ssoStatus === "RegisteredNoSso" || (ids.length > 0 && ssoStatus !== "VerifiedEntraSso")) {
    const source = `Microsoft Entra ID (${ids.join(", ") || "utan aktiv federation"})`;
    const quote = "Appregistrering finns i Entra ID men saknar aktiv OIDC/SAML-federation (t.ex. lokal lösenordsinloggning eller avstängd SSO).";
    return {
      requirementKey: "SAAS-IAM-001",
      objectId: node.id,
      objectName: node.name,
      value: "Ej uppfyllt",
      sourceClass: "Oberoende",
      origin: "EntraIngest",
      confidence: "Hög",
      source,
      quote,
      date: today,
      varde: "Ej uppfyllt",
      kallklass: "Oberoende",
      ursprung: "EntraIngest",
      konfidens: "Hög",
      kalla: source,
      citat: quote,
      datum: today
    };
  }

  const source = "Microsoft Entra ID-avstämning";
  const quote = "Ingen kopplad appregistrering (entraAppIds) hittades i Entra ID — SSO-efterlevnad obekräftad.";
  return {
    requirementKey: "SAAS-IAM-001",
    objectId: node.id,
    objectName: node.name,
    value: "Okänt",
    sourceClass: "Oberoende",
    origin: "EntraIngest",
    confidence: "Medel",
    source,
    quote,
    date: today,
    varde: "Okänt",
    kallklass: "Oberoende",
    ursprung: "EntraIngest",
    konfidens: "Medel",
    kalla: source,
    citat: quote,
    datum: today
  };
}

export function buildEntraSsoOverview(nodes: EANode[], refDate: Date = new Date()): EntraSsoOverviewReport {
  const teamMap = new Map(nodes.filter(n => n.type === "Team").map(t => [t.id, t.name]));
  const targets = nodes.filter(
    (n): n is EANodeByType<"Applikation" | "Service"> => n.type === "Applikation" || n.type === "Service"
  );

  const rows: EntraObjectComplianceRow[] = targets.map(node => {
    const entraAppIds = (node.type === "Applikation" ? node.entraAppIds || [] : []).map(normalizeUuid).filter(Boolean);
    const ssoStatus = deriveSsoStatusForNode(node);
    let daysToCredentialExpiry: number | undefined;
    let credentialExpiringSoon = false;
    let credentialExpired = false;
    const credentialExpiryDate = node.type === "Applikation" ? node.credentialExpiryDate : undefined;
    const accessOwnerTeamId = node.type === "Applikation" ? node.accessOwnerTeamId : undefined;

    if (credentialExpiryDate) {
      const parsed = new Date(credentialExpiryDate);
      if (!Number.isNaN(parsed.getTime())) {
        daysToCredentialExpiry = Math.round((parsed.getTime() - refDate.getTime()) / (86400 * 1000));
        credentialExpired = daysToCredentialExpiry < 0;
        credentialExpiringSoon = daysToCredentialExpiry <= 60;
      }
    }

    return {
      objectId: node.id,
      objectName: node.name,
      objectType: node.type,
      ownerTeamId: node.ownerTeamId,
      ownerTeamName: node.ownerTeamId ? teamMap.get(node.ownerTeamId) : undefined,
      accessOwnerTeamId,
      accessOwnerTeamName: accessOwnerTeamId ? teamMap.get(accessOwnerTeamId) : undefined,
      entraAppIds,
      ssoStatus,
      credentialExpiryDate,
      daysToCredentialExpiry,
      credentialExpiringSoon,
      credentialExpired,
      saasIam001Evidence: deriveSaasIam001EvidenceForObject(node, refDate)
    };
  });

  rows.sort((a, b) => {
    if (a.credentialExpiringSoon !== b.credentialExpiringSoon) return a.credentialExpiringSoon ? -1 : 1;
    const rank: Record<SsoStatusKind, number> = { Unlinked: 0, RegisteredNoSso: 1, VerifiedEntraSso: 2 };
    return rank[a.ssoStatus] - rank[b.ssoStatus];
  });

  return {
    generatedAt: refDate.toISOString(),
    totalObjects: rows.length,
    verifiedCount: rows.filter(r => r.ssoStatus === "VerifiedEntraSso").length,
    registeredNoSsoCount: rows.filter(r => r.ssoStatus === "RegisteredNoSso").length,
    unlinkedCount: rows.filter(r => r.ssoStatus === "Unlinked").length,
    expiringCredentialsCount: rows.filter(r => r.credentialExpiringSoon).length,
    rows,
    sampleDump: SAMPLE_ENTRA_APP_DUMP
  };
}

export async function ingestEntraApplications(
  store: GraphStoreAdapter,
  entries: EntraAppDumpEntry[],
  options?: { dryRun?: boolean; agentSource?: string; sqlDb?: SqlDatabase }
) {
  const dryRun = options?.dryRun !== false;
  const agentSource = options?.agentSource || "Entra ID Ingest Agent";
  const { nodes, edges } = await store.getGraph();

  const candidates = nodes.filter(
    (n): n is EANodeByType<"Applikation" | "Service"> => n.type === "Applikation" || n.type === "Service"
  );
  const vendorById = new Map(nodes.filter(n => n.type === "Leverantor").map(v => [v.id, v]));
  const productById = new Map(nodes.filter(n => n.type === "Produkt").map(p => [p.id, p]));
  const teams = nodes.filter(n => n.type === "Team");

  // Map Entra group -> Team ID
  const groupToTeamId = new Map<string, string>();
  for (const t of teams) {
    const grp = t.externalIds?.entraGroup;
    if (grp) groupToTeamId.set(grp.toLowerCase(), t.id);
  }

  const matched: EntraIngestMatchRecord[] = [];
  const unmatchedProposalItems: Parameters<typeof buildStructuralProposalsBatch>[0]["items"] = [];

  for (const raw of entries) {
    const appId = normalizeUuid(raw.appId);
    if (!appId || !raw.displayName) continue;

    // Step 1: Exact entraAppIds match
    let hit = candidates.find(
      c => c.type === "Applikation" && (c.entraAppIds || []).map(normalizeUuid).includes(appId)
    );
    let matchMethod: EntraIngestMatchRecord["matchMethod"] = "exact_entra_id";

    // Step 2: Domain + Product/Vendor match
    if (!hit && raw.publisherDomain) {
      const domLower = raw.publisherDomain.toLowerCase().trim();
      const dispNorm = normalizeDisplayName(raw.displayName);
      hit = candidates.find(c => {
        const prodEdge = edges.find(e => e.sourceId === c.id && (e.type === "COMMERCIALIZED_AS" || e.type === "USES_PRODUCT"));
        const prodId = c.commercialProductId || prodEdge?.targetId;
        const prod = prodId ? productById.get(prodId) : undefined;
        const vend = prod?.vendorId ? vendorById.get(prod.vendorId) : undefined;
        const vendDom = resolveVendorDomain(vend)?.toLowerCase();
        const vendorDomainMatch =
          Boolean(vend && (domLower.includes(vend.name.toLowerCase().split(" ")[0]) || (vendDom && domLower.includes(vendDom))));
        return Boolean(vendorDomainMatch && dispNorm && normalizeDisplayName(c.name).includes(dispNorm));
      });
      if (hit) matchMethod = "domain_and_product";
    }

    // Step 3: Normalized Name / Aliases match
    if (!hit) {
      const targetNorm = normalizeDisplayName(raw.displayName);
      if (targetNorm.length >= 4) {
        hit = candidates.find(c => {
          if (normalizeDisplayName(c.name) === targetNorm) return true;
          return c.type === "Applikation" && (c.aliases || []).some(a => normalizeDisplayName(a) === targetNorm);
        });
        if (hit) matchMethod = "normalized_name";
      }
    }

    if (hit) {
      const previousSsoStatus = deriveSsoStatusForNode(hit);
      const prevIds = hit.type === "Applikation" ? hit.entraAppIds || [] : [];
      const mergedIds = Array.from(new Set([...prevIds.map(normalizeUuid), appId])).filter(Boolean);
      const isSsoActive =
        raw.isEnabled !== false &&
        (raw.ssoMode === "OIDC" || raw.ssoMode === "SAML" || previousSsoStatus === "VerifiedEntraSso");
      const derivedSsoStatus: SsoStatusKind = isSsoActive ? "VerifiedEntraSso" : "RegisteredNoSso";

      let inferredAccessTeam = hit.type === "Applikation" ? hit.accessOwnerTeamId : undefined;
      if (!inferredAccessTeam && raw.assignedGroups && raw.assignedGroups.length > 0) {
        for (const g of raw.assignedGroups) {
          const tId = groupToTeamId.get(g.toLowerCase());
          if (tId) {
            inferredAccessTeam = tId;
            break;
          }
        }
      }

      // Keep earliest credentialExpiryDate so impending expiry is never masked
      let nextExpiry = hit.type === "Applikation" ? hit.credentialExpiryDate : undefined;
      if (raw.credentialExpiryDate) {
        if (!nextExpiry || raw.credentialExpiryDate < nextExpiry) {
          nextExpiry = raw.credentialExpiryDate;
        }
      }

      const updatedNode: EANode =
        hit.type === "Applikation"
          ? {
              ...hit,
              entraAppIds: mergedIds,
              ssoStatus: derivedSsoStatus,
              accessOwnerTeamId: inferredAccessTeam,
              credentialExpiryDate: nextExpiry
            }
          : hit;

      if (!dryRun) {
        await store.upsertNode(updatedNode);
        Object.assign(hit, updatedNode);
      }

      matched.push({
        appId,
        displayName: raw.displayName,
        matchedObjectId: hit.id,
        matchedObjectName: hit.name,
        matchMethod,
        previousSsoStatus,
        derivedSsoStatus,
        entraAppIdsAfter: mergedIds,
        accessOwnerTeamIdAfter: inferredAccessTeam,
        credentialExpiryDateAfter: nextExpiry,
        saasIam001Evidence: deriveSaasIam001EvidenceForObject(updatedNode)
      });
    } else {
      // Unmatched active registration -> propose new Applikation in ReviewQueue (Zon 2 rules)
      let inferredTeam: string | undefined;
      for (const g of raw.assignedGroups || []) {
        const tId = groupToTeamId.get(g.toLowerCase());
        if (tId) {
          inferredTeam = tId;
          break;
        }
      }

      const shadowToken = "(shadow saas)";
      const rawTitle = String(raw.displayName || "");
      const shadowIdx = rawTitle.toLowerCase().indexOf(shadowToken);
      const cleanTitle = (
        shadowIdx !== -1
          ? `${rawTitle.slice(0, shadowIdx).trimEnd()} ${rawTitle.slice(shadowIdx + shadowToken.length).trimStart()}`
          : rawTitle
      ).trim();
      const ssoStatus: SsoStatusKind =
        raw.isEnabled !== false && (raw.ssoMode === "OIDC" || raw.ssoMode === "SAML")
          ? "VerifiedEntraSso"
          : "RegisteredNoSso";

      unmatchedProposalItems.push({
        proposalKind: "NyttObjekt",
        confidence: 88,
        rationale: `Omatchad appregistrering upptäckt i Entra ID (${appId}, läge: ${raw.ssoMode || "Okänt"}, utgivardomän: ${raw.publisherDomain || "saknas"}). Föreslås som Applikation enligt Zon 2-kriterier.`,
        sourceRef: `entra://applications/${appId}`,
        nodePayload: {
          id: `app-entra-${appId.slice(-6)}`,
          type: "Applikation",
          name: cleanTitle,
          description: `Upptäckt via Entra ID-ingest (${raw.publisherDomain || "extern/intern tjänst"}).`,
          deliveryModel: raw.publisherDomain && !raw.publisherDomain.endsWith(".example.org") ? "SaaS" : "PaaSBased",
          operationalState: raw.isEnabled === false ? "Inactive" : "Active",
          semanticClassificationStatus: "Derived",
          sourceOfTruth: "Discovery",
          sourceRef: `entra://applications/${appId}`,
          lastVerifiedAt: new Date().toISOString(),
          evidenceLevel: "Observed",
          confidence: 88,
          entraAppIds: [appId],
          ssoStatus,
          accessOwnerTeamId: inferredTeam,
          ownerTeamId: inferredTeam,
          credentialExpiryDate: raw.credentialExpiryDate
        }
      });
    }
  }

  const batchInput = {
    batchTitle: `Entra ID-ingest (${new Date().toISOString().slice(0, 10)})`,
    agentSource,
    dryRun,
    items: unmatchedProposalItems
  };

  const proposalBatchResult =
    unmatchedProposalItems.length > 0
      ? options?.sqlDb
        ? await submitStructuralProposalsBatchInDb(options.sqlDb, batchInput)
        : buildStructuralProposalsBatch(batchInput)
      : {
          dryRun,
          batchId: null,
          createdCount: 0,
          proposals: [],
          skippedIgnored: [],
          skippedDuplicatePending: []
        };

  return {
    dryRun,
    processedCount: entries.length,
    matchedCount: matched.length,
    matched,
    unmatchedProposalsCount: proposalBatchResult.createdCount,
    proposalBatch: proposalBatchResult
  };
}
