import type { FormEvent } from "react";
import {
  formatCustomReqStatusLabel,
  formatPlanDependencyLabel,
  REQUIREMENT_PLAN_DEPENDENCIES,
  REQUIREMENT_SHARPNESS_TYPES,
  type CustomRequirementStatus,
  type RequirementPlanDependency,
  type RequirementSharpness
} from "./zone4UiTypes";

export interface IntersectionHotspotParty {
  name: string;
  period: string;
  stepId?: string;
  stepTitle?: string;
}

export interface IntersectionHotspotItem {
  id: string;
  category: string;
  objectName: string;
  objectType: string;
  explanation: string;
  initiativeA: IntersectionHotspotParty;
  initiativeB: IntersectionHotspotParty;
  initiatives?: Array<{
    initiativeId: string;
    initiativeName: string;
    changeType: string;
    stepId?: string;
    stepTitle?: string;
    effectivePeriod: string;
  }>;
}

export interface CapabilityOverlapItem {
  capabilityId: string;
  level: number | string;
  capabilityName: string;
  maturityNow: number;
  maturityTarget: number;
  existingRealisers?: Array<{ nodeName: string }>;
  touchingInitiatives?: Array<{ name: string }>;
  makeVsBuyHint: string;
}

export interface RequirementLibraryMeta {
  versions?: Array<{
    versionNumber: number;
    versionLabel: string;
    requirementsCount: number;
  }>;
}

export interface RequirementLibraryData {
  requirements: Array<{
    id: string;
    previousReqId?: string;
    area: string;
    leveransformer?: string[];
    title: string;
    requirementText: string;
    mustOrShould?: RequirementSharpness;
    weight?: number;
    planDependency?: RequirementPlanDependency;
    verificationEvidence?: string;
    motsvarigheter?: string[];
  }>;
  customRequirements: Array<{
    id: string;
    title: string;
    requirementText: string;
    mustOrShould?: RequirementSharpness;
    status?: CustomRequirementStatus;
    catalogReqId?: string;
    weight?: number;
    planDependency?: RequirementPlanDependency;
  }>;
}

export interface RequirementVersionDiff {
  added?: Array<{ id: string }>;
  modified?: unknown[];
  renamed?: Array<{ fromId: string; toId: string; title?: string }>;
}

interface HotspotsAndLibrarySectionProps {
  mode: "hotspots" | "library";
  intersections: IntersectionHotspotItem[];
  overlap: CapabilityOverlapItem[];
  libMeta: RequirementLibraryMeta | null;
  selectedVer: number;
  onSelectVer: (ver: number) => void;
  deliveryFilter: string;
  onDeliveryFilterChange: (delivery: string) => void;
  verDiff: RequirementVersionDiff | null;
  libReqs: RequirementLibraryData;
  customArea: string;
  onCustomAreaChange: (val: string) => void;
  customTitle: string;
  onCustomTitleChange: (val: string) => void;
  customText: string;
  onCustomTextChange: (val: string) => void;
  customSharpness?: RequirementSharpness;
  onCustomSharpnessChange?: (val: RequirementSharpness) => void;
  customWeight?: number;
  onCustomWeightChange?: (val: number) => void;
  customPlanDependency?: RequirementPlanDependency;
  onCustomPlanDependencyChange?: (val: RequirementPlanDependency) => void;
  onCreateCustomReq: (e: FormEvent) => void;
  onTransitionCustomReqLifecycle?: (
    reqId: string,
    targetStatus: CustomRequirementStatus,
    publishToLibrary?: boolean
  ) => Promise<void> | void;
}

export function HotspotsAndLibrarySection({
  mode,
  intersections,
  overlap,
  libMeta,
  selectedVer,
  onSelectVer,
  deliveryFilter,
  onDeliveryFilterChange,
  verDiff,
  libReqs,
  customArea,
  onCustomAreaChange,
  customTitle,
  onCustomTitleChange,
  customText,
  onCustomTextChange,
  customSharpness = "Skall",
  onCustomSharpnessChange,
  customWeight = 3,
  onCustomWeightChange,
  customPlanDependency = "Unknown",
  onCustomPlanDependencyChange,
  onCreateCustomReq,
  onTransitionCustomReqLifecycle
}: HotspotsAndLibrarySectionProps) {
  if (mode === "hotspots") {
    return (
      <div className="space-y-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">
            Automatiskt detekterade Skärningspunkter / Hotspots ({intersections.length} st)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {intersections.map(h => (
              <div
                key={h.id}
                className={`p-4 rounded-xl border space-y-1.5 ${
                  h.category === "Konflikt"
                    ? "bg-rose-950/30 border-rose-500/40"
                    : h.category === "Samordning" || h.category === "Okänd tid"
                      ? "bg-amber-950/25 border-amber-500/40"
                      : "bg-slate-950 border-slate-800"
                }`}
              >
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-900 text-purple-300 border border-slate-700">
                    {h.category}
                  </span>
                  <span className="text-xs font-bold text-white">
                    {h.objectName} ({h.objectType})
                  </span>
                </div>
                <p className="text-xs text-slate-300">{h.explanation}</p>
                <div className="text-[10px] font-mono text-slate-400 space-y-0.5">
                  <div>
                    • {h.initiativeA.name}
                    {h.initiativeA.stepTitle ? ` (${h.initiativeA.stepTitle})` : ""} [{h.initiativeA.period}] &harr;{" "}
                    {h.initiativeB.name}
                    {h.initiativeB.stepTitle ? ` (${h.initiativeB.stepTitle})` : ""} [{h.initiativeB.period}]
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">
            Överlappsvy inför Make-vs-Buy (Förmåga × Befintligt stöd &amp; Initiativ)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500 uppercase text-[10px]">
                  <th className="py-2 px-2">Förmåga</th>
                  <th className="py-2 px-2">Mognad</th>
                  <th className="py-2 px-2">Befintliga Realiserare</th>
                  <th className="py-2 px-2">Pågående Initiativ</th>
                  <th className="py-2 px-2">Make-vs-Buy-indikation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {overlap.map(ov => (
                  <tr key={ov.capabilityId}>
                    <td className="py-2.5 px-2 font-bold text-white">
                      L{ov.level} {ov.capabilityName}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-slate-300">
                      {ov.maturityNow}/5 &rarr; {ov.maturityTarget}/5
                    </td>
                    <td className="py-2.5 px-2 text-slate-300">
                      {ov.existingRealisers?.map(r => r.nodeName).join(", ") || "Saknas"}
                    </td>
                    <td className="py-2.5 px-2 text-purple-300">
                      {ov.touchingInitiatives?.map(i => i.name).join(", ") || "Inga"}
                    </td>
                    <td className="py-2.5 px-2 text-[11px] text-amber-300">{ov.makeVsBuyHint}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-bold text-white">Versionerat Kravbibliotek</h3>
            <select
              value={selectedVer}
              onChange={e => onSelectVer(Number(e.target.value))}
              className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs font-bold text-purple-300"
            >
              {(libMeta?.versions || []).map(v => (
                <option key={v.versionNumber} value={v.versionNumber}>
                  {v.versionLabel} ({v.requirementsCount} krav)
                </option>
              ))}
            </select>
            <select
              value={deliveryFilter}
              onChange={e => onDeliveryFilterChange(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-xs text-slate-300"
            >
              <option value="ALL">Alla leveransformer</option>
              <option value="SaaS">SaaS</option>
              <option value="Egen drift">Egen drift</option>
              <option value="On-prem">On-prem</option>
            </select>
          </div>
          {verDiff && (
            <span className="text-[11px] font-mono text-emerald-400">
              Diff v1&rarr;v2: +{verDiff.added?.length || 0} nya (
              {verDiff.added?.map(a => a.id).join(", ")}), {verDiff.modified?.length || 0} ändrade
              {verDiff.renamed && verDiff.renamed.length > 0
                ? `, ${verDiff.renamed.length} omdöpta (${verDiff.renamed.map(rn => `${rn.fromId}→${rn.toId}`).join(", ")})`
                : ""}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(libReqs.requirements || []).map(r => (
            <div
              key={r.id}
              className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1.5"
            >
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="font-mono text-xs font-extrabold text-purple-300">
                  {r.id} &bull; {r.area}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  {r.mustOrShould && (
                    <span className="px-1.5 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/40 font-bold">
                      {r.mustOrShould}
                    </span>
                  )}
                  {r.weight !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                      Vikt {r.weight}/5
                    </span>
                  )}
                  {r.planDependency && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700/50">
                      {formatPlanDependencyLabel(r.planDependency)}
                    </span>
                  )}
                  <span className="text-slate-400">{(r.leveransformer || []).join(" / ")}</span>
                </div>
              </div>
              <div className="text-xs font-bold text-white">{r.title}</div>
              {r.previousReqId && (
                <div className="text-[10px] font-mono text-amber-300">
                  Ersätter tidigare ID: {r.previousReqId}
                </div>
              )}
              <p className="text-[11px] text-slate-400">{r.requirementText}</p>
              <div className="text-[10px] text-sky-300 font-mono pt-1">
                AI-bevis: {r.verificationEvidence}
                {r.motsvarigheter &&
                  r.motsvarigheter.length > 0 &&
                  ` | Motsvarighet: ${r.motsvarigheter.join(", ")}`}
              </div>
            </div>
          ))}
        </div>

        {/* Egna krav (EGEN-serien & livscykel) */}
        <div className="pt-4 border-t border-slate-800 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Lokala Egna Krav ({libReqs.customRequirements?.length || 0} i EGEN-serien)
          </h4>
          {(libReqs.customRequirements || []).map(c => (
            <div
              key={c.id}
              className="bg-slate-950 p-3 rounded-lg border border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-amber-300">
                    {c.id}: {c.title}
                  </span>
                  {c.mustOrShould && (
                    <span className="px-1.5 py-0.5 rounded bg-purple-950 text-purple-200 font-mono text-[10px]">
                      {c.mustOrShould}
                    </span>
                  )}
                  {c.weight !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px]">
                      Vikt {c.weight}/5
                    </span>
                  )}
                  {c.planDependency && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 font-mono text-[10px]">
                      {formatPlanDependencyLabel(c.planDependency)}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-emerald-300 font-mono text-[10px]">
                    {formatCustomReqStatusLabel(c.status)}
                  </span>
                  {c.catalogReqId && (
                    <span className="px-2 py-0.5 rounded bg-emerald-950 border border-emerald-500/40 text-emerald-300 font-mono text-[10px]">
                      Katalog: {c.catalogReqId}
                    </span>
                  )}
                </div>
                <div className="text-slate-300">{c.requirementText}</div>
              </div>

              {onTransitionCustomReqLifecycle && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(!c.status || c.status === "Local") && (
                    <button
                      type="button"
                      onClick={() => void onTransitionCustomReqLifecycle(c.id, "Proposed", false)}
                      className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Föreslå till katalog
                    </button>
                  )}
                  {(c.status === "Proposed" || c.status === "Local" || !c.status) && (
                    <button
                      type="button"
                      onClick={() => void onTransitionCustomReqLifecycle(c.id, "InCatalog", true)}
                      className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                    >
                      Publicera i katalogen
                    </button>
                  )}
                  {c.status !== "Retired" && (
                    <button
                      type="button"
                      onClick={() => void onTransitionCustomReqLifecycle(c.id, "Retired", false)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-200 text-[10px] font-bold cursor-pointer"
                    >
                      Avför
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <form onSubmit={onCreateCustomReq} className="grid grid-cols-1 md:grid-cols-6 gap-2 text-xs">
            <input
              type="text"
              placeholder="Område (t.ex. Ekonomi)"
              value={customArea}
              onChange={e => onCustomAreaChange(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            />
            <input
              type="text"
              placeholder="Kravrubrik..."
              value={customTitle}
              onChange={e => onCustomTitleChange(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            />
            <input
              type="text"
              placeholder="Skall-kravformulering..."
              value={customText}
              onChange={e => onCustomTextChange(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            />
            <select
              aria-label="Kravskärpa för eget krav"
              value={customSharpness}
              onChange={e => onCustomSharpnessChange?.(e.target.value as RequirementSharpness)}
              className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              {REQUIREMENT_SHARPNESS_TYPES.map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <div className="flex gap-1">
              <select
                aria-label="Vikt för eget krav"
                value={customWeight}
                onChange={e => onCustomWeightChange?.(Number(e.target.value))}
                className="w-1/2 bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                {[1, 2, 3, 4, 5].map(w => (
                  <option key={w} value={w}>
                    Vikt {w}
                  </option>
                ))}
              </select>
              <select
                aria-label="Planberoende för eget krav"
                value={customPlanDependency}
                onChange={e => onCustomPlanDependencyChange?.(e.target.value as RequirementPlanDependency)}
                className="w-1/2 bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                {REQUIREMENT_PLAN_DEPENDENCIES.map(dep => (
                  <option key={dep} value={dep}>
                    {formatPlanDependencyLabel(dep)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="bg-purple-600 hover:bg-purple-500 text-white font-bold rounded p-2 cursor-pointer"
            >
              + Skapa EGEN-krav
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
