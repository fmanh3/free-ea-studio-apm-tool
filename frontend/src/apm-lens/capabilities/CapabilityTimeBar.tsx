import { TIME_SEGMENT_META, type CapabilityTimeDistributionDto } from "./capabilityViewTypes";

interface CapabilityTimeBarProps {
  distribution: CapabilityTimeDistributionDto;
  compact?: boolean;
}

function segmentCount(dist: CapabilityTimeDistributionDto, key: (typeof TIME_SEGMENT_META)[number]["key"]): number {
  switch (key) {
    case "Invest":
      return dist.investCount;
    case "Tolerate":
      return dist.tolerateCount;
    case "Migrate":
      return dist.migrateCount;
    case "Eliminate":
      return dist.eliminateCount;
  }
}

function segmentPct(dist: CapabilityTimeDistributionDto, key: (typeof TIME_SEGMENT_META)[number]["key"]): number {
  switch (key) {
    case "Invest":
      return dist.investPct;
    case "Tolerate":
      return dist.toleratePct;
    case "Migrate":
      return dist.migratePct;
    case "Eliminate":
      return dist.eliminatePct;
  }
}

export function CapabilityTimeBar({ distribution, compact = false }: CapabilityTimeBarProps) {
  if (distribution.totalCount === 0) {
    return (
      <div className="space-y-1">
        <div
          className={`w-full rounded-full bg-slate-800/80 border border-slate-700/60 overflow-hidden flex items-center justify-center ${
            compact ? "h-2" : "h-3"
          }`}
          title="Ingen teknisk realisering (0 objekt)"
        />
        {!compact && (
          <div className="text-[10px] font-mono text-slate-500">
            Ingen teknisk realisering (0 objekt)
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5">
        <div
          className={`flex-1 rounded-full bg-slate-950 border border-slate-800 overflow-hidden flex ${
            compact ? "h-2" : "h-3"
          }`}
          role="img"
          aria-label={`TIME-fördelning (${distribution.totalCount} objekt)`}
        >
          {TIME_SEGMENT_META.map(seg => {
            const count = segmentCount(distribution, seg.key);
            if (count === 0) return null;
            const pct = segmentPct(distribution, seg.key);
            const widthPct = Math.max(4, Math.round((count / distribution.totalCount) * 100));
            return (
              <div
                key={seg.key}
                style={{ width: `${widthPct}%` }}
                className={`${seg.barClass} h-full transition-all`}
                title={`${seg.label}: ${count} objekt (${pct}%)`}
              />
            );
          })}
        </div>

        {distribution.overriddenCount > 0 && (
          <span
            className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-950/70 text-amber-300 border border-amber-600/60"
            title={`${distribution.overriddenCount} objekt har manuell TIME- eller arkitekturlägesöverstyrning`}
          >
            ⚡ {compact ? distribution.overriddenCount : `${distribution.overriddenCount} överstyrd`}
          </span>
        )}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 font-mono">
          {TIME_SEGMENT_META.map(seg => {
            const count = segmentCount(distribution, seg.key);
            if (count === 0) return null;
            const pct = segmentPct(distribution, seg.key);
            return (
              <span key={seg.key} className="inline-flex items-center gap-1">
                <span className={`w-2 h-2 rounded-full ${seg.barClass}`} />
                <span>
                  {seg.label}: {count} ({pct}%)
                </span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
