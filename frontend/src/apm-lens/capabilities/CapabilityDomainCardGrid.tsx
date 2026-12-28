import { CapabilityTimeBar } from "./CapabilityTimeBar";
import { COVERAGE_STATUS_META, type CapabilityMapNodeDto } from "./capabilityViewTypes";

interface CapabilityDomainCardGridProps {
  roots: readonly CapabilityMapNodeDto[];
  selectedCapabilityId: string | null;
  onSelectCapability: (cap: CapabilityMapNodeDto) => void;
  onStartCreateSubCapability: (parent: CapabilityMapNodeDto) => void;
}

function formatImpactKsek(val: number | null): string {
  if (typeof val !== "number" || val <= 0) return "Ej angiven";
  return `${Math.round(val / 1000)} kSEK/h`;
}

function CapabilityCardHeader({
  node,
  isSelected,
  onSelectCapability,
  onStartCreateSubCapability
}: {
  node: CapabilityMapNodeDto;
  isSelected: boolean;
  onSelectCapability: (cap: CapabilityMapNodeDto) => void;
  onStartCreateSubCapability: (parent: CapabilityMapNodeDto) => void;
}) {
  const covMeta = COVERAGE_STATUS_META[node.coverageStatus];

  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        isSelected
          ? "border-sky-400 bg-slate-900/95 ring-1 ring-sky-500/40"
          : `${covMeta.borderClass} bg-slate-900/70 hover:bg-slate-900`
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectCapability(node)}
          className="text-left flex-1 min-w-0 group"
        >
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-800 text-slate-200 border border-slate-700">
              L{node.level}
            </span>
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${covMeta.badgeClass}`}>
              {covMeta.label}
            </span>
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
          </div>

          <div className="text-sm font-bold text-white group-hover:text-sky-300 truncate">
            {node.name}
          </div>
        </button>

        {node.level < 3 && (
          <button
            type="button"
            onClick={() => onStartCreateSubCapability(node)}
            className="shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-950 hover:bg-sky-950/60 text-sky-300 border border-slate-800 hover:border-sky-700/60 transition-colors"
          >
            + Underförmåga
          </button>
        )}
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
  );
}

export function CapabilityDomainCardGrid({
  roots,
  selectedCapabilityId,
  onSelectCapability,
  onStartCreateSubCapability
}: CapabilityDomainCardGridProps) {
  if (roots.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
        Inga förmågor matchar aktuellt filter. Skapa en ny L1-förmåga eller rensa filtren.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {roots.map(l1 => (
        <div
          key={l1.id}
          className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 space-y-3"
        >
          <CapabilityCardHeader
            node={l1}
            isSelected={selectedCapabilityId === l1.id}
            onSelectCapability={onSelectCapability}
            onStartCreateSubCapability={onStartCreateSubCapability}
          />

          {l1.children.length > 0 && (
            <div className="pl-3 border-l-2 border-slate-800 grid grid-cols-1 xl:grid-cols-2 gap-3">
              {l1.children.map(l2 => (
                <div key={l2.id} className="space-y-2">
                  <CapabilityCardHeader
                    node={l2}
                    isSelected={selectedCapabilityId === l2.id}
                    onSelectCapability={onSelectCapability}
                    onStartCreateSubCapability={onStartCreateSubCapability}
                  />

                  {l2.children.length > 0 && (
                    <div className="pl-3 border-l border-slate-800/80 space-y-2">
                      {l2.children.map(l3 => (
                        <CapabilityCardHeader
                          key={l3.id}
                          node={l3}
                          isSelected={selectedCapabilityId === l3.id}
                          onSelectCapability={onSelectCapability}
                          onStartCreateSubCapability={onStartCreateSubCapability}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
