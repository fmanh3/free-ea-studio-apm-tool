import { useMemo, useState } from "react";
import { getApiUrl, getAuthHeaders, notifyIfUnauthorized } from "../apiClient";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";
import { isCandidateEANode } from "../apmCoreTypes";
import {
  ARCHITECTURE_STATES,
  COVERAGE_STATUS_META,
  CRITICALITY_LEVELS,
  STRATEGIC_TYPE_OPTIONS,
  TIME_ACTIONS,
  getEligibleParentCapabilities,
  type ArchitectureState,
  type CapabilityEditorDraft,
  type CapabilityMapNodeDto,
  type CapabilityRealiserDetailDto,
  type CriticalityLevel,
  type EANode,
  type TimeAction
} from "./capabilityViewTypes";

interface CapabilityInspectorPanelProps {
  mode: "edit" | "create";
  capability: CapabilityMapNodeDto | null;
  presetParent: CapabilityMapNodeDto | null;
  allCapabilities: readonly CapabilityMapNodeDto[];
  allNodes: readonly EANode[];
  onRefreshAll: () => Promise<void>;
  onSelectCapabilityId: (id: string | null) => void;
  onOpenInExplorer: (filter?: ExplorerDeepLinkFilter) => void;
}

interface RealiserOverrideDraft {
  portfolioAction: TimeAction;
  architectureState: ArchitectureState;
  overrideReason: string;
}

function createInitialDraft(
  mode: "edit" | "create",
  cap: CapabilityMapNodeDto | null,
  presetParent: CapabilityMapNodeDto | null
): CapabilityEditorDraft {
  if (mode === "create" || !cap) {
    return {
      name: "",
      description: "",
      parentId: presetParent?.id ?? "",
      domainId: presetParent?.domainId ?? "",
      strategicType: "Core_Operational",
      criticality: "High",
      downtimeImpactPerHourSek: "150000",
      maturityNow: "2",
      maturityTarget: "4",
      businessOwnerPersonId: "",
      ownerTeamId: ""
    };
  }
  const directOwnerTeam = cap.teams.find(t => !t.isInherited && t.relationType === "OWNED_BY");
  return {
    name: cap.name,
    description: cap.description,
    parentId: cap.parentId ?? "",
    domainId: cap.domainId ?? "",
    strategicType: cap.strategicType ?? "Core_Operational",
    criticality: cap.criticality ?? "High",
    downtimeImpactPerHourSek:
      typeof cap.downtimeImpactPerHourSek === "number" ? String(cap.downtimeImpactPerHourSek) : "",
    maturityNow: typeof cap.maturityNow === "number" ? String(cap.maturityNow) : "3",
    maturityTarget: typeof cap.maturityTarget === "number" ? String(cap.maturityTarget) : "5",
    businessOwnerPersonId: cap.businessOwnerPersonId ?? "",
    ownerTeamId: directOwnerTeam?.teamId ?? ""
  };
}

function ObjectLifecycleRow({
  capabilityId,
  realiser,
  busyKey,
  onUnlink,
  onSaveOverride,
  onResetOverride,
  onOpenInExplorer
}: {
  capabilityId: string;
  realiser: CapabilityRealiserDetailDto;
  busyKey: string | null;
  onUnlink: (capabilityId: string, edgeId: string) => Promise<void>;
  onSaveOverride: (objectId: string, draft: RealiserOverrideDraft) => Promise<void>;
  onResetOverride: (objectId: string) => Promise<void>;
  onOpenInExplorer: (filter?: ExplorerDeepLinkFilter) => void;
}) {
  const [draft, setDraft] = useState<RealiserOverrideDraft>(() => ({
    portfolioAction: realiser.effectiveAction,
    architectureState: realiser.effectiveState,
    overrideReason: realiser.overrideReason ?? ""
  }));

  const isRowBusy = busyKey === `ovr:${realiser.objectId}` || busyKey === `unlink:${realiser.edgeId ?? ""}`;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-900 text-slate-300 border border-slate-700">
              {realiser.objectType}
            </span>
            {realiser.isInherited ? (
              <span className="px-1.5 py-0.5 rounded text-[10px] bg-sky-950/60 text-sky-300 border border-sky-800/60">
                Ärvd via {realiser.inheritedFromCapabilityName || realiser.inheritedFromCapabilityId}
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-950/60 text-emerald-300 border border-emerald-800/60">
                Direkt
              </span>
            )}
            {realiser.isOverridden && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-950/80 text-amber-300 border border-amber-600/70">
                ⚡ Manuellt överstyrd
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenInExplorer({ q: realiser.objectName })}
            className="mt-1 text-left text-xs font-bold text-white hover:text-sky-300 underline decoration-slate-700"
          >
            {realiser.objectName}
          </button>
        </div>

        {!realiser.isInherited && realiser.edgeId && (
          <button
            type="button"
            disabled={isRowBusy}
            aria-label={`Koppla loss ${realiser.objectName}`}
            onClick={() => void onUnlink(capabilityId, realiser.edgeId!)}
            className="shrink-0 px-2 py-1 rounded text-[10px] font-bold bg-slate-900 hover:bg-rose-950/70 text-rose-300 border border-slate-800"
          >
            Koppla loss
          </button>
        )}
      </div>

      <div className="text-[11px] text-slate-300 space-y-1 bg-slate-900/60 rounded-lg p-2 border border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
          <span>
            Beräknad: <strong className="text-sky-300">{realiser.calculatedAction}</strong> /{" "}
            <strong className="text-sky-300">{realiser.calculatedState}</strong>
          </span>
          <span>•</span>
          <span>
            Effektiv: <strong className="text-white">{realiser.effectiveAction}</strong> /{" "}
            <strong className="text-white">{realiser.effectiveState}</strong>
          </span>
        </div>
        {realiser.calculationReasons.map((reason, idx) => (
          <div key={idx} className="text-[11px] text-slate-400">
            {reason}
          </div>
        ))}
        {realiser.isOverridden && realiser.overrideReason && (
          <div className="text-[11px] text-amber-300 pt-1 border-t border-slate-800/80">
            Överstyrning: {realiser.overrideReason}
            {realiser.overrideBy ? ` (${realiser.overrideBy})` : ""}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <select
          aria-label={`Manuell TIME för ${realiser.objectId}`}
          value={draft.portfolioAction}
          onChange={e => setDraft(prev => ({ ...prev, portfolioAction: e.target.value as TimeAction }))}
          className="bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-200"
        >
          {TIME_ACTIONS.map(act => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>

        <select
          aria-label={`Manuellt arkitekturläge för ${realiser.objectId}`}
          value={draft.architectureState}
          onChange={e =>
            setDraft(prev => ({ ...prev, architectureState: e.target.value as ArchitectureState }))
          }
          className="bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-200"
        >
          {ARCHITECTURE_STATES.map(st => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label={`Motivering för ${realiser.objectId}`}
          placeholder="Motivering (valfri)..."
          value={draft.overrideReason}
          onChange={e => setDraft(prev => ({ ...prev, overrideReason: e.target.value }))}
          className="flex-1 min-w-[140px] bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-white placeholder-slate-500"
        />
        <button
          type="button"
          disabled={isRowBusy}
          aria-label={`Spara överstyrning för ${realiser.objectId}`}
          onClick={() => void onSaveOverride(realiser.objectId, draft)}
          className="px-2.5 py-1 rounded text-[11px] font-bold bg-amber-600/80 hover:bg-amber-600 text-white"
        >
          Spara överstyrning
        </button>
        {realiser.isOverridden && (
          <button
            type="button"
            disabled={isRowBusy}
            onClick={() => void onResetOverride(realiser.objectId)}
            className="px-2.5 py-1 rounded text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-700/50"
          >
            Återställ till beräknat
          </button>
        )}
      </div>
    </div>
  );
}

export function CapabilityInspectorPanel({
  mode,
  capability,
  presetParent,
  allCapabilities,
  allNodes,
  onRefreshAll,
  onSelectCapabilityId,
  onOpenInExplorer
}: CapabilityInspectorPanelProps) {
  const [draft, setDraft] = useState<CapabilityEditorDraft>(() =>
    createInitialDraft(mode, capability, presetParent)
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
        parentId: draft.parentId || null,
        domainId: draft.domainId || null,
        strategicType: draft.strategicType || undefined,
        criticality: draft.criticality,
        downtimeImpactPerHourSek: draft.downtimeImpactPerHourSek ? Number(draft.downtimeImpactPerHourSek) : undefined,
        maturityNow: draft.maturityNow ? Number(draft.maturityNow) : undefined,
        maturityTarget: draft.maturityTarget ? Number(draft.maturityTarget) : undefined,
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

  const handleLink = async (objectId: string, relationType: "REALISES" | "OWNED_BY" | "SUPPORTED_BY") => {
    if (!capability || !objectId) return;
    setBusyKey(`link:${relationType}`);
    setFeedback(null);
    try {
      const res = await fetch(getApiUrl(`/api/capabilities/${capability.id}/links`), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ objectId, relationType })
      });
      if (notifyIfUnauthorized(res)) return;
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: body.error || `Kunde inte skapa koppling (HTTP ${res.status}).` });
        return;
      }
      if (relationType === "REALISES") setLinkObjectId("");
      else setLinkTeamId("");
      await onRefreshAll();
      setFeedback({ ok: true, text: "Koppling sparad." });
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
            {mode === "create" ? "Ny förmåga" : `Förmågeinspektör • L${capability?.level ?? 1}`}
          </span>
          <h3 className="text-base font-extrabold text-white mt-0.5">
            {mode === "create" ? "Skapa förmåga (L1–L3)" : capability?.name || "Välj en förmåga"}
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

      <div className="space-y-3">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Förmågenamn</label>
          <input
            type="text"
            aria-label="Förmågenamn"
            value={draft.name}
            onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))}
            placeholder="T.ex. Realtidsbetalningar"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Beskrivning</label>
          <textarea
            aria-label="Beskrivning"
            rows={2}
            value={draft.description}
            onChange={e => setDraft(prev => ({ ...prev, description: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Föräldraförmåga</label>
            <select
              aria-label="Föräldraförmåga"
              value={draft.parentId}
              onChange={e => setDraft(prev => ({ ...prev, parentId: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="">Ingen (Rotnivå L1)</option>
              {eligibleParents.map(p => (
                <option key={p.id} value={p.id}>
                  L{p.level}: {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Produktområde</label>
            <select
              aria-label="Produktområde"
              value={draft.domainId}
              onChange={e => setDraft(prev => ({ ...prev, domainId: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="">Ej angivet</option>
              {domainOptions.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Strategisk typ</label>
            <select
              aria-label="Strategisk typ"
              value={draft.strategicType}
              onChange={e => setDraft(prev => ({ ...prev, strategicType: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              {STRATEGIC_TYPE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Kritikalitet</label>
            <select
              aria-label="Kritikalitet"
              value={draft.criticality}
              onChange={e => setDraft(prev => ({ ...prev, criticality: e.target.value as CriticalityLevel }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            >
              {CRITICALITY_LEVELS.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">SEK/h avbrott</label>
            <input
              type="number"
              aria-label="Avbrottskostnad SEK/h"
              value={draft.downtimeImpactPerHourSek}
              onChange={e => setDraft(prev => ({ ...prev, downtimeImpactPerHourSek: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Mognad nu</label>
            <input
              type="number"
              min={1}
              max={5}
              aria-label="Mognad nuläge"
              value={draft.maturityNow}
              onChange={e => setDraft(prev => ({ ...prev, maturityNow: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Målmognad</label>
            <input
              type="number"
              min={1}
              max={5}
              aria-label="Målmognad"
              value={draft.maturityTarget}
              onChange={e => setDraft(prev => ({ ...prev, maturityTarget: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Förmågeägare (Person)</label>
          <select
            aria-label="Förmågeägare"
            value={draft.businessOwnerPersonId}
            onChange={e => setDraft(prev => ({ ...prev, businessOwnerPersonId: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="">Ej angiven</option>
            {personOptions.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={busyKey === "save-cap"}
            onClick={() => void handleSaveCapability()}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white"
          >
            {mode === "create" || !capability ? "Skapa förmåga" : "Spara förmåga"}
          </button>

          {mode === "edit" && capability && (
            <button
              type="button"
              disabled={busyKey === "del-cap" || capability.children.length > 0}
              onClick={() => void handleDeleteCapability()}
              title={
                capability.children.length > 0
                  ? "Flytta eller ta bort underförmågor först"
                  : "Ta bort förmåga"
              }
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-950 hover:bg-rose-950/70 disabled:opacity-40 text-rose-300 border border-slate-800"
            >
              Ta bort förmåga
            </button>
          )}
        </div>
      </div>

      {mode === "edit" && capability && (
        <>
          <div className="border-t border-slate-800 pt-4 space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
              Koppla realiserande teknik eller team
            </h4>

            <div className="flex items-center gap-2">
              <select
                aria-label="Välj realiserande objekt"
                value={linkObjectId}
                onChange={e => setLinkObjectId(e.target.value)}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
              >
                <option value="">Välj Applikation / Service / Komponent / Produkt...</option>
                {realiserCandidateOptions.map(obj => (
                  <option key={obj.id} value={obj.id}>
                    [{obj.type}] {obj.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!linkObjectId || busyKey === "link:REALISES"}
                onClick={() => void handleLink(linkObjectId, "REALISES")}
                className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white"
              >
                Koppla REALISES
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Välj team"
                value={linkTeamId}
                onChange={e => setLinkTeamId(e.target.value)}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
              >
                <option value="">Välj Team (utanför TIME-stapel)...</option>
                {teamOptions.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Välj teamrelation"
                value={linkTeamRel}
                onChange={e => setLinkTeamRel(e.target.value as "OWNED_BY" | "SUPPORTED_BY")}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
              >
                <option value="SUPPORTED_BY">SUPPORTED_BY</option>
                <option value="OWNED_BY">OWNED_BY</option>
              </select>
              <button
                type="button"
                disabled={!linkTeamId || busyKey === `link:${linkTeamRel}`}
                onClick={() => void handleLink(linkTeamId, linkTeamRel)}
                className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700"
              >
                Koppla team
              </button>
            </div>

            {capability.teams.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {capability.teams.map(t => (
                  <span
                    key={`${t.teamId}:${t.relationType}:${t.isInherited ? "inh" : "dir"}`}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] bg-slate-950 text-slate-200 border border-slate-800"
                  >
                    <span>
                      {t.teamName} ({t.relationType})
                      {t.isInherited && t.inheritedFromCapabilityName ? ` ← ${t.inheritedFromCapabilityName}` : ""}
                    </span>
                    {!t.isInherited && t.edgeId && (
                      <button
                        type="button"
                        onClick={() => void handleUnlink(capability.id, t.edgeId!)}
                        className="text-rose-400 hover:text-rose-300 font-bold"
                        aria-label={`Ta bort teamkoppling ${t.teamName}`}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-800 pt-4 space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
              Realiserande objekt &amp; Förändringsdriven TIME ({capability.realisers.length})
            </h4>

            {capability.realisers.length === 0 ? (
              <div className="rounded-xl border border-rose-800/40 bg-rose-950/20 p-3 text-xs text-rose-200">
                Denna förmåga saknar teknisk realisering. Koppla minst en Applikation, Service, Komponent eller
                Produkt ovan.
              </div>
            ) : (
              <div className="space-y-2.5">
                {capability.realisers.map(r => (
                  <ObjectLifecycleRow
                    key={`${r.objectId}:${r.effectiveAction}:${r.effectiveState}:${r.isOverridden ? "ovr" : "calc"}`}
                    capabilityId={capability.id}
                    realiser={r}
                    busyKey={busyKey}
                    onUnlink={handleUnlink}
                    onSaveOverride={handleSaveOverride}
                    onResetOverride={handleResetOverride}
                    onOpenInExplorer={onOpenInExplorer}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
