import { useMemo, useState } from "react";
import { useAuthPermissions } from "../../auth/authPermissionsHook";
import { getApiUrl, getAuthHeaders, notifyIfUnauthorized } from "../apiClient";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";
import { isCandidateEANode } from "../apmCoreTypes";
import { CapabilityFormSection } from "./CapabilityFormSection";
import { CapabilityLinksSection } from "./CapabilityLinksSection";
import { CapabilityLifecycleSection, type RealiserOverrideDraft } from "./CapabilityLifecycleSection";
import {
  COVERAGE_STATUS_META,
  getEligibleParentCapabilities,
  type CapabilityEditorDraft,
  type CapabilityMapNodeDto,
  type CapabilityPerspective,
  type EANode
} from "./capabilityViewTypes";

interface CapabilityInspectorPanelProps {
  mode: "edit" | "create";
  capability: CapabilityMapNodeDto | null;
  presetParent: CapabilityMapNodeDto | null;
  defaultPerspective?: CapabilityPerspective;
  allCapabilities: readonly CapabilityMapNodeDto[];
  allNodes: readonly EANode[];
  onRefreshAll: () => Promise<void>;
  onSelectCapabilityId: (id: string | null) => void;
  onOpenInExplorer: (filter?: ExplorerDeepLinkFilter) => void;
}

function createInitialDraft(
  mode: "edit" | "create",
  cap: CapabilityMapNodeDto | null,
  presetParent: CapabilityMapNodeDto | null,
  defaultPerspective: CapabilityPerspective
): CapabilityEditorDraft {
  if (mode === "create" || !cap) {
    return {
      name: "",
      description: "",
      code: "",
      perspective: presetParent?.perspective ?? defaultPerspective,
      capabilityCategory: presetParent?.capabilityCategory ?? "Core",
      isDraft: false,
      parentId: presetParent?.id ?? "",
      domainId: presetParent?.domainId ?? "",
      strategicType: "Core_Operational",
      criticality: "High",
      downtimeImpactPerHourSek: "150000",
      impactNote: "",
      maturityNow: "2",
      maturityTarget: "4",
      maturityNote: "",
      businessOwnerPersonId: "",
      ownerTeamId: ""
    };
  }
  const directOwnerTeam = cap.teams.find(t => !t.isInherited && t.relationType === "OWNED_BY");
  return {
    name: cap.name,
    description: cap.description,
    code: cap.code ?? "",
    perspective: cap.perspective ?? "Business",
    capabilityCategory: cap.capabilityCategory ?? "",
    isDraft: Boolean(cap.isDraft),
    parentId: cap.parentId ?? "",
    domainId: cap.domainId ?? "",
    strategicType: cap.strategicType ?? "Core_Operational",
    criticality: cap.criticality ?? "High",
    downtimeImpactPerHourSek:
      typeof cap.downtimeImpactPerHourSek === "number" ? String(cap.downtimeImpactPerHourSek) : "",
    impactNote: cap.impactNote ?? "",
    maturityNow: typeof cap.maturityNow === "number" ? String(cap.maturityNow) : "3",
    maturityTarget: typeof cap.maturityTarget === "number" ? String(cap.maturityTarget) : "5",
    maturityNote: cap.maturityNote ?? "",
    businessOwnerPersonId: cap.businessOwnerPersonId ?? "",
    ownerTeamId: directOwnerTeam?.teamId ?? ""
  };
}

export function CapabilityInspectorPanel({
  mode,
  capability,
  presetParent,
  defaultPerspective = "Business",
  allCapabilities,
  allNodes,
  onRefreshAll,
  onSelectCapabilityId,
  onOpenInExplorer
}: CapabilityInspectorPanelProps) {
  const { canWriteApm } = useAuthPermissions();
  const [draft, setDraft] = useState<CapabilityEditorDraft>(() =>
    createInitialDraft(mode, capability, presetParent, defaultPerspective)
  );
  const [linkObjectId, setLinkObjectId] = useState<string>("");
  const [linkTeamId, setLinkTeamId] = useState<string>("");
  const [linkTeamRel, setLinkTeamRel] = useState<"OWNED_BY" | "SUPPORTED_BY">("SUPPORTED_BY");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const eligibleParents = useMemo(
    () => getEligibleParentCapabilities(allCapabilities, mode === "edit" ? capability : null),
    [allCapabilities, capability, mode]
  );

  const domainOptions = useMemo(
    () => allNodes.filter(n => n.type === "Produktomrade").sort((a, b) => a.name.localeCompare(b.name, "sv")),
    [allNodes]
  );
  const personOptions = useMemo(
    () => allNodes.filter(n => n.type === "Person").sort((a, b) => a.name.localeCompare(b.name, "sv")),
    [allNodes]
  );
  const teamOptions = useMemo(
    () => allNodes.filter(n => n.type === "Team").sort((a, b) => a.name.localeCompare(b.name, "sv")),
    [allNodes]
  );
  const realiserCandidateOptions = useMemo(
    () =>
      allNodes
        .filter(
          n =>
            (n.type === "Applikation" || n.type === "Service" || n.type === "Komponent" || n.type === "Produkt") &&
            !isCandidateEANode(n)
        )
        .sort((a, b) => a.type.localeCompare(b.type, "sv") || a.name.localeCompare(b.name, "sv")),
    [allNodes]
  );

  const handleSaveCapability = async () => {
    if (!draft.name.trim()) {
      setFeedback({ ok: false, text: "Ange ett förmågenamn." });
      return;
    }
    setBusyKey("save-cap");
    setFeedback(null);
    try {
      const payload = {
        name: draft.name.trim(),
        description: draft.description,
        code: draft.code.trim() || undefined,
        perspective: draft.perspective,
        capabilityCategory: draft.capabilityCategory || undefined,
        isDraft: draft.isDraft,
        parentId: draft.parentId || null,
        domainId: draft.domainId || null,
        strategicType: draft.strategicType || undefined,
        criticality: draft.criticality,
        downtimeImpactPerHourSek: draft.downtimeImpactPerHourSek ? Number(draft.downtimeImpactPerHourSek) : undefined,
        impactNote: draft.impactNote.trim() || undefined,
        maturityNow: draft.maturityNow ? Number(draft.maturityNow) : undefined,
        maturityTarget: draft.maturityTarget ? Number(draft.maturityTarget) : undefined,
        maturityNote: draft.maturityNote.trim() || undefined,
        businessOwnerPersonId: draft.businessOwnerPersonId || null,
        ownerTeamId: draft.ownerTeamId || null
      };

      const isCreate = mode === "create" || !capability;
      const endpoint = isCreate ? "/api/capabilities" : `/api/capabilities/${capability.id}`;
      const res = await fetch(getApiUrl(endpoint), {
        method: isCreate ? "POST" : "PUT",
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      });
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { capability?: { id: string }; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte spara förmåga (HTTP ${res.status}).` });
        return;
      }
      await onRefreshAll();
      if (body.capability?.id) {
        onSelectCapabilityId(body.capability.id);
      }
      setFeedback({ ok: true, text: isCreate ? "Ny förmåga skapad." : "Förmåga uppdaterad." });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : "Nätverksfel vid sparning." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCapability = async () => {
    if (!capability || capability.children.length > 0) return;
    setBusyKey("del-cap");
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/${capability.id}`), {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte ta bort förmåga (HTTP ${res.status}).` });
        return;
      }
      onSelectCapabilityId(null);
      await onRefreshAll();
      setFeedback({ ok: true, text: "Förmågan har tagits bort." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleLink = async (objectId: string, relationType: "REALISES" | "OWNED_BY" | "SUPPORTED_BY"): Promise<boolean> => {
    if (!capability || !objectId) return false;
    setBusyKey(`link:${relationType}`);
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/${capability.id}/links`), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ objectId, relationType })
      });
      if (notifyIfUnauthorized(res)) return false;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte skapa koppling (HTTP ${res.status}).` });
        return false;
      }
      if (relationType === "REALISES") setLinkObjectId("");
      else setLinkTeamId("");
      await onRefreshAll();
      setFeedback({ ok: true, text: "Koppling sparad." });
      return true;
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlink = async (capId: string, edgeId: string) => {
    setBusyKey(`unlink:${edgeId}`);
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/${capId}/links/${edgeId}`), {
        method: "DELETE",
        headers: getAuthHeaders()
      });
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte ta bort koppling (HTTP ${res.status}).` });
        return;
      }
      await onRefreshAll();
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddUnmappedFinding = async (unmappedSourceName: string, note: string): Promise<boolean> => {
    if (!capability || !unmappedSourceName.trim()) return false;
    setBusyKey("add-finding");
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/${capability.id}/unmapped-findings`), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          unmappedSourceName: unmappedSourceName.trim(),
          note: note.trim() || undefined
        })
      });
      if (notifyIfUnauthorized(res)) return false;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte spara workshopfynd (HTTP ${res.status}).` });
        return false;
      }
      await onRefreshAll();
      setFeedback({ ok: true, text: "Workshopfynd registrerat." });
      return true;
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteUnmappedFinding = async (findingId: string) => {
    if (!capability) return;
    setBusyKey(`del-finding:${findingId}`);
    setFeedback(null);
    try {
      const res = await fetch(
        getApiUrl(`/api/capabilities/${capability.id}/unmapped-findings/${findingId}`),
        {
          method: "DELETE",
          headers: getAuthHeaders()
        }
      );
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte ta bort workshopfynd (HTTP ${res.status}).` });
        return;
      }
      await onRefreshAll();
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveOverride = async (objectId: string, ovrDraft: RealiserOverrideDraft) => {
    setBusyKey(`ovr:${objectId}`);
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/objects/${objectId}/lifecycle`), {
        method: "PATCH",
        headers: getAuthHeaders(),
        body: JSON.stringify(ovrDraft)
      });
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte spara överstyrning (HTTP ${res.status}).` });
        return;
      }
      await onRefreshAll();
      setFeedback({ ok: true, text: "Manuell livscykelöverstyrning sparad." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetOverride = async (objectId: string) => {
    setBusyKey(`ovr:${objectId}`);
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/objects/${objectId}/lifecycle`), {
        method: "PATCH",
        headers: getAuthHeaders(),
        body: JSON.stringify({ resetToCalculated: true })
      });
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte återställa (HTTP ${res.status}).` });
        return;
      }
      await onRefreshAll();
      setFeedback({ ok: true, text: "Återställd till beräknad TIME & State." });
    } finally {
      setBusyKey(null);
    }
  };

  const covMeta = capability ? COVERAGE_STATUS_META[capability.coverageStatus] : null;

  return (
    <aside className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-5 h-fit">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-sky-400">
            {mode === "create"
              ? `Ny förmåga • ${presetParent ? `L${presetParent.level + 1}` : "L1"}`
              : `Förmågeinspektör • L${capability?.level ?? 1} • ${capability?.perspective === "Platform" ? "ITP" : "VF"}`}
          </span>
          <h3 className="text-base font-extrabold text-white mt-0.5">
            {mode === "create" ? "Skapa förmåga (L1–LN)" : capability?.name || "Välj en förmåga"}
          </h3>
        </div>
        {covMeta && (
          <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${covMeta.badgeClass}`}>
            {covMeta.label}
          </span>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-lg px-3 py-2 text-xs border ${
            feedback.ok
              ? "bg-emerald-950/50 text-emerald-300 border-emerald-700/60"
              : "bg-rose-950/50 text-rose-300 border-rose-700/60"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <fieldset disabled={!canWriteApm} className="contents">
      <CapabilityFormSection
        mode={mode}
        capability={capability}
        draft={draft}
        eligibleParents={eligibleParents}
        domainOptions={domainOptions}
        personOptions={personOptions}
        busyKey={busyKey}
        onChangeDraft={setDraft}
        onSave={handleSaveCapability}
        onDelete={handleDeleteCapability}
      />

      {mode === "edit" && capability && (
        <>
          <CapabilityLinksSection
            capability={capability}
            linkObjectId={linkObjectId}
            linkTeamId={linkTeamId}
            linkTeamRel={linkTeamRel}
            realiserCandidateOptions={realiserCandidateOptions}
            teamOptions={teamOptions}
            busyKey={busyKey}
            onChangeLinkObjectId={setLinkObjectId}
            onChangeLinkTeamId={setLinkTeamId}
            onChangeLinkTeamRel={setLinkTeamRel}
            onLink={handleLink}
            onUnlink={handleUnlink}
            onAddUnmappedFinding={handleAddUnmappedFinding}
            onDeleteUnmappedFinding={handleDeleteUnmappedFinding}
          />

          <CapabilityLifecycleSection
            capability={capability}
            busyKey={busyKey}
            onUnlink={handleUnlink}
            onSaveOverride={handleSaveOverride}
            onResetOverride={handleResetOverride}
            onOpenInExplorer={onOpenInExplorer}
          />
        </>
      )}
      </fieldset>
    </aside>
  );
}
