import type { StewardshipDispensationDto } from "../sharedDtoTypes";

interface StewardshipDispensationsSectionProps {
  dispensations?: StewardshipDispensationDto[];
  expiringCount?: number;
}

function severityBadgeClass(severity: string): string {
  switch (severity) {
    case "Critical":
      return "bg-rose-950/90 text-rose-200 border-rose-500/70";
    case "High":
      return "bg-amber-950/90 text-amber-200 border-amber-500/70";
    case "Medium":
      return "bg-sky-950/90 text-sky-200 border-sky-500/60";
    default:
      return "bg-slate-900 text-slate-300 border-slate-700";
  }
}

export function StewardshipDispensationsSection({
  dispensations = [],
  expiringCount = 0
}: StewardshipDispensationsSectionProps) {
  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>🛡️</span>
            <span>Tidsbegränsade Dispenser &amp; Avvikelser ({dispensations.length})</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Arkitektur- och säkerhetsdispenser sorterade efter brådskande utgångsdatum (&le; 60 dagar eller utgångna).
          </p>
        </div>
        {expiringCount > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-rose-950/90 text-rose-200 border border-rose-500/70 text-[11px] font-bold font-mono">
            ⚠ {expiringCount} utgår inom 60d / utgångna
          </span>
        )}
      </div>

      {dispensations.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-400">
          Inga öppna eller accepterade avvikelser för valt teamfilter.
        </div>
      ) : (
        <div className="divide-y divide-slate-800/70">
          {dispensations.map(disp => (
            <div
              key={disp.id}
              className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs ${
                disp.isExpired
                  ? "bg-rose-950/20"
                  : disp.isExpiringSoon
                  ? "bg-amber-950/15"
                  : ""
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {disp.code && (
                    <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[10px] font-bold text-purple-300">
                      {disp.code}
                    </span>
                  )}
                  <span className="font-extrabold text-white">{disp.name}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold font-mono ${severityBadgeClass(
                      disp.severity
                    )}`}
                  >
                    {disp.severity}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] font-mono text-sky-300">
                    {disp.exceptionDomain} · {disp.status}
                  </span>
                </div>

                {disp.remediationPlan && (
                  <p className="text-[11px] text-slate-300">{disp.remediationPlan}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 font-mono">
                  <span>Team: {disp.ownerTeamName || disp.ownerTeamId || "Ej tilldelat"}</span>
                  {disp.approvedByName && <span>• Godkänd av: {disp.approvedByName}</span>}
                  {disp.affectedObjects.length > 0 && (
                    <span>
                      • Påverkar:{" "}
                      {disp.affectedObjects.map(o => `${o.name} (${o.type})`).join(", ")}
                    </span>
                  )}
                </div>
              </div>

              <div className="shrink-0 text-right space-y-1">
                {disp.expiresAt ? (
                  <div
                    className={`inline-block px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold ${
                      disp.isExpired
                        ? "bg-rose-950/90 text-rose-200 border-rose-500/70"
                        : disp.isExpiringSoon
                        ? "bg-amber-950/90 text-amber-200 border-amber-500/70"
                        : "bg-slate-950 text-slate-300 border-slate-700"
                    }`}
                  >
                    {disp.isExpired
                      ? `Utgången (${disp.expiresAt})`
                      : disp.isExpiringSoon && disp.daysUntilExpiry !== null
                      ? `Utgår om ${disp.daysUntilExpiry} d (${disp.expiresAt})`
                      : `Utgår ${disp.expiresAt}`}
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-500 font-mono">Inget utgångsdatum</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
