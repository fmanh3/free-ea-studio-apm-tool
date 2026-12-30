import { useState } from "react";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";
import {
  ARCHITECTURE_STATES,
  TIME_ACTIONS,
  getLifecycleRiskBadgeClasses,
  type ArchitectureState,
  type CapabilityMapNodeDto,
  type CapabilityRealiserDetailDto,
  type TimeAction
} from "./capabilityViewTypes";

export interface RealiserOverrideDraft {
  portfolioAction: TimeAction;
  architectureState: ArchitectureState;
  overrideReason: string;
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
            {realiser.technicalLifecycleRisk && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${getLifecycleRiskBadgeClasses(
                  realiser.technicalLifecycleRisk
                )}`}
              >
                {realiser.technicalLifecycleRisk}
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

interface CapabilityLifecycleSectionProps {
  capability: CapabilityMapNodeDto;
  busyKey: string | null;
  onUnlink: (capabilityId: string, edgeId: string) => Promise<void>;
  onSaveOverride: (objectId: string, draft: RealiserOverrideDraft) => Promise<void>;
  onResetOverride: (objectId: string) => Promise<void>;
  onOpenInExplorer: (filter?: ExplorerDeepLinkFilter) => void;
}

export function CapabilityLifecycleSection({
  capability,
  busyKey,
  onUnlink,
  onSaveOverride,
  onResetOverride,
  onOpenInExplorer
}: CapabilityLifecycleSectionProps) {
  return (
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
              onUnlink={onUnlink}
              onSaveOverride={onSaveOverride}
              onResetOverride={onResetOverride}
              onOpenInExplorer={onOpenInExplorer}
            />
          ))}
        </div>
      )}
    </div>
  );
}
