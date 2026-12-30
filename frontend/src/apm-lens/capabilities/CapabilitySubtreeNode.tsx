import { CapabilityTimeBar } from "./CapabilityTimeBar";
import { COVERAGE_STATUS_META, type CapabilityMapNodeDto } from "./capabilityViewTypes";

interface CapabilitySubtreeNodeProps {
  node: CapabilityMapNodeDto;
  selectedCapabilityId: string | null;
  collapsedIds: ReadonlySet<string>;
  onToggleCollapse: (id: string) => void;
  onSelectCapability: (cap: CapabilityMapNodeDto) => void;
  onStartCreateSubCapability: (parent: CapabilityMapNodeDto) => void;
  depth?: number;
}

function formatImpactKsek(val: number | null): string {
  if (typeof val !== "number" || val <= 0) return "Ej angiven";
  return `${Math.round(val / 1000)} kSEK/h`;
}

export function CapabilitySubtreeNode({
  node,
  selectedCapabilityId,
  collapsedIds,
  onToggleCollapse,
  onSelectCapability,
  onStartCreateSubCapability,
  depth = 0
}: CapabilitySubtreeNodeProps) {
  const covMeta = COVERAGE_STATUS_META[node.coverageStatus];
  const isSelected = selectedCapabilityId === node.id;
  const hasChildren = (node.children?.length ?? 0) > 0;
  const isExpanded = !collapsedIds.has(node.id);
  const perspective = node.perspective ?? "Business";
  const unmappedCount = node.unmappedFindingsCount ?? node.unmappedFindings?.length ?? 0;

  return (
    <div
      className={
        depth === 0
          ? "rounded-2xl border border-slate-800 bg-slate-950/60 p-4 space-y-3"
          : "space-y-2.5"
      }
    >
      <div
        className={`rounded-xl border p-3 transition-colors ${
          isSelected
            ? "border-sky-400 bg-slate-900/95 ring-1 ring-sky-500/40"
            : `${covMeta.borderClass} bg-slate-900/70 hover:bg-slate-900`
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 flex-1 min-w-0">
            {hasChildren && (
              <button
                type="button"
                aria-label={isExpanded ? `Fäll ihop ${node.name}` : `Expandera ${node.name}`}
                aria-expanded={isExpanded}
                onClick={() => onToggleCollapse(node.id)}
                className="mt-0.5 shrink-0 w-5 h-5 rounded flex items-center justify-center text-[10px] font-mono bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700"
              >
                {isExpanded ? "▾" : "▸"}
              </button>
            )}

            <button
              type="button"
              onClick={() => onSelectCapability(node)}
              className="text-left flex-1 min-w-0 group"
            >
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-800 text-slate-200 border border-slate-700">
                  L{node.level}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                    perspective === "Platform"
                      ? "bg-purple-950/70 text-purple-300 border-purple-700/60"
                      : "bg-sky-950/70 text-sky-300 border-sky-700/60"
                  }`}
                >
                  {perspective === "Platform" ? "ITP" : "VF"}
                </span>
                {node.code && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-950 text-cyan-300 border border-slate-700">
                    {node.code}
                  </span>
                )}
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${covMeta.badgeClass}`}>
                  {covMeta.label}
                </span>
                {node.capabilityCategory && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-950 text-slate-300 border border-slate-800">
                    {node.capabilityCategory}
                  </span>
                )}
                {node.isDraft && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-950/70 text-amber-200 border border-amber-500/60 border-dashed">
                    Utkast
                  </span>
                )}
                {node.criticality && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-950 text-slate-300 border border-slate-800">
                    {node.criticality}
                  </span>
                )}
                {node.consolidationCandidate && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-950/70 text-indigo-300 border border-indigo-700/60"
                    title="Minst 2 applikationer realiserar denna förmåga — utred konsolidering"
                  >
                    {node.realisingAppCount} appar (konsolidera?)
                  </span>
                )}
                {unmappedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-950/70 text-orange-300 border border-orange-600/60">
                    {unmappedCount} workshopfynd
                  </span>
                )}
              </div>

              <div className="text-sm font-bold text-white group-hover:text-sky-300 truncate">
                {node.name}
              </div>
            </button>
          </div>

          <button
            type="button"
            aria-label={`Skapa underförmåga till ${node.name}`}
            onClick={() => onStartCreateSubCapability(node)}
            className="shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-950 hover:bg-sky-950/60 text-sky-300 border border-slate-800 hover:border-sky-700/60 transition-colors"
          >
            + Underförmåga
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
          <span>{formatImpactKsek(node.downtimeImpactPerHourSek)}</span>
          {node.maturityNow !== null && node.maturityTarget !== null && (
            <span className="font-mono text-slate-300">
              Nu {node.maturityNow} → Mål {node.maturityTarget}
            </span>
          )}
          {node.domainName && <span className="text-slate-500">{node.domainName}</span>}
          <span className="font-mono text-slate-400">{node.totalRealiserCount} realiserare</span>
        </div>

        {node.maturityNote && (
          <div className="mt-1.5 text-[11px] text-slate-400 italic truncate" title={node.maturityNote}>
            Mognadsnotering: {node.maturityNote}
          </div>
        )}

        <div className="mt-2.5">
          <CapabilityTimeBar distribution={node.timeDistribution} compact />
        </div>

        {node.teams.length > 0 && (
          <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
            <span className="text-[9px] uppercase tracking-wider font-bold text-slate-500">Teamansvar:</span>
            {node.teams.map(t => (
              <span
                key={`${t.teamId}:${t.relationType}`}
                className="px-1.5 py-0.5 rounded text-[10px] bg-slate-950 text-slate-300 border border-slate-800"
                title={`${t.relationType}${t.isInherited && t.inheritedFromCapabilityName ? ` (ärvt från ${t.inheritedFromCapabilityName})` : ""}`}
              >
                {t.teamName}
              </span>
            ))}
          </div>
        )}
      </div>

      {hasChildren && isExpanded && (
        <div
          className={
            depth === 0
              ? "pl-3 border-l-2 border-slate-800 grid grid-cols-1 xl:grid-cols-2 gap-3"
              : "pl-3 border-l border-slate-800/80 space-y-2.5"
          }
        >
          {node.children.map(child => (
            <CapabilitySubtreeNode
              key={child.id}
              node={child}
              selectedCapabilityId={selectedCapabilityId}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              onSelectCapability={onSelectCapability}
              onStartCreateSubCapability={onStartCreateSubCapability}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}
