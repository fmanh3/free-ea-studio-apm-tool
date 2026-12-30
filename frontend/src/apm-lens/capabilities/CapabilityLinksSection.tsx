import { useState } from "react";
import type { CapabilityMapNodeDto, EANode } from "./capabilityViewTypes";

interface CapabilityLinksSectionProps {
  capability: CapabilityMapNodeDto;
  linkObjectId: string;
  linkTeamId: string;
  linkTeamRel: "OWNED_BY" | "SUPPORTED_BY";
  realiserCandidateOptions: readonly EANode[];
  teamOptions: readonly EANode[];
  busyKey: string | null;
  onChangeLinkObjectId: (val: string) => void;
  onChangeLinkTeamId: (val: string) => void;
  onChangeLinkTeamRel: (val: "OWNED_BY" | "SUPPORTED_BY") => void;
  onLink: (objectId: string, relationType: "REALISES" | "OWNED_BY" | "SUPPORTED_BY") => Promise<boolean>;
  onUnlink: (capabilityId: string, edgeId: string) => Promise<void>;
  onAddUnmappedFinding: (unmappedSourceName: string, note: string) => Promise<boolean>;
  onDeleteUnmappedFinding: (findingId: string) => Promise<void>;
}

export function CapabilityLinksSection({
  capability,
  linkObjectId,
  linkTeamId,
  linkTeamRel,
  realiserCandidateOptions,
  teamOptions,
  busyKey,
  onChangeLinkObjectId,
  onChangeLinkTeamId,
  onChangeLinkTeamRel,
  onLink,
  onUnlink,
  onAddUnmappedFinding,
  onDeleteUnmappedFinding
}: CapabilityLinksSectionProps) {
  const [findingSource, setFindingSource] = useState("");
  const [findingNote, setFindingNote] = useState("");
  const findings = capability.unmappedFindings ?? [];

  const handleSubmitFinding = async () => {
    const trimmed = findingSource.trim();
    if (!trimmed) return;
    const saved = await onAddUnmappedFinding(trimmed, findingNote.trim());
    if (saved) {
      setFindingSource("");
      setFindingNote("");
    }
  };

  const handleResolveFindingToSelectedObject = async (findingId: string) => {
    if (!linkObjectId) return;
    const linked = await onLink(linkObjectId, "REALISES");
    if (linked) {
      await onDeleteUnmappedFinding(findingId);
    }
  };

  return (
    <div className="space-y-4">
      <div className="border-t border-slate-800 pt-4 space-y-2.5">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
          Koppla realiserande teknik eller team
        </h4>

        <div className="flex items-center gap-2">
          <select
            aria-label="Välj realiserande objekt"
            value={linkObjectId}
            onChange={e => onChangeLinkObjectId(e.target.value)}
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
            onClick={() => void onLink(linkObjectId, "REALISES")}
            className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white"
          >
            Koppla REALISES
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Välj team"
            value={linkTeamId}
            onChange={e => onChangeLinkTeamId(e.target.value)}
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
            onChange={e => onChangeLinkTeamRel(e.target.value as "OWNED_BY" | "SUPPORTED_BY")}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="SUPPORTED_BY">SUPPORTED_BY</option>
            <option value="OWNED_BY">OWNED_BY</option>
          </select>
          <button
            type="button"
            disabled={!linkTeamId || busyKey === `link:${linkTeamRel}`}
            onClick={() => void onLink(linkTeamId, linkTeamRel)}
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
                    onClick={() => void onUnlink(capability.id, t.edgeId!)}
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
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-orange-300">
            Omappade workshopfynd ({findings.length})
          </h4>
          <span className="text-[10px] text-slate-500">System/tjänster som ännu saknar nod</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            aria-label="Omappat system- eller tjänstenamn"
            placeholder="Namn på omappat system/tjänst..."
            value={findingSource}
            onChange={e => setFindingSource(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
          />
          <input
            type="text"
            aria-label="Anteckning för workshopfynd"
            placeholder="Anteckning (valfri)..."
            value={findingNote}
            onChange={e => setFindingNote(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
          />
        </div>
        <button
          type="button"
          disabled={!findingSource.trim() || busyKey === "add-finding"}
          onClick={() => void handleSubmitFinding()}
          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-orange-700/80 hover:bg-orange-600 disabled:opacity-40 text-white"
        >
          Registrera workshopfynd
        </button>

        {findings.length > 0 && (
          <div className="space-y-1.5">
            {findings.map(f => (
              <div
                key={f.id}
                className="rounded-lg border border-orange-800/50 bg-orange-950/20 px-2.5 py-2 flex items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-orange-200 flex flex-wrap items-center gap-1.5">
                    <span>{f.unmappedSourceName}</span>
                    {f.isInherited && f.inheritedFromCapabilityName && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-900 text-slate-300 border border-slate-700">
                        Ärvd via {f.inheritedFromCapabilityName}
                      </span>
                    )}
                  </div>
                  {f.note && <div className="text-[11px] text-slate-400 mt-0.5">{f.note}</div>}
                </div>
                {!f.isInherited && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {linkObjectId && (
                      <button
                        type="button"
                        disabled={busyKey === "link:REALISES"}
                        onClick={() => void handleResolveFindingToSelectedObject(f.id)}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-800/80 hover:bg-emerald-700 text-white"
                      >
                        Mappa mot valt objekt
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyKey === `del-finding:${f.id}`}
                      aria-label={`Ta bort workshopfynd ${f.unmappedSourceName}`}
                      onClick={() => void onDeleteUnmappedFinding(f.id)}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-900 hover:bg-rose-950 text-rose-300 border border-slate-800"
                    >
                      Ta bort
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
