import type { EntraIngestResult, EntraOverviewData } from "./stewardshipTypes";

export interface EntraComplianceTabProps {
  entraOverview: EntraOverviewData | null;
  entraDumpText: string;
  onEntraDumpTextChange: (value: string) => void;
  entraDryRun: boolean;
  onEntraDryRunChange: (value: boolean) => void;
  runningEntraIngest: boolean;
  entraIngestResult: EntraIngestResult | null;
  onRunEntraIngest: () => void;
}

/** Flik D: Entra ID-ankare, maskinell ingest & härledd SSO-efterlevnad (#119). */
export function EntraComplianceTab({
  entraOverview,
  entraDumpText,
  onEntraDumpTextChange,
  entraDryRun,
  onEntraDryRunChange,
  runningEntraIngest,
  entraIngestResult,
  onRunEntraIngest
}: EntraComplianceTabProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Verifierad Entra-SSO</div>
          <div className="text-2xl font-extrabold text-emerald-300 font-mono mt-1">
            {entraOverview?.verifiedCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">SAAS-IAM-001: Uppfyllt (Oberoende)</div>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-rose-500/40">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Registrerad utan SSO</div>
          <div className="text-2xl font-extrabold text-rose-300 font-mono mt-1">
            {entraOverview?.registeredNoSsoCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">SAAS-IAM-001: Ej uppfyllt</div>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Saknar Entra-koppling</div>
          <div className="text-2xl font-extrabold text-amber-300 font-mono mt-1">
            {entraOverview?.unlinkedCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">SAAS-IAM-001: Okänt (❔)</div>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/60">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Utgående Cert/Hemlighet (&lt;60d)</div>
          <div className="text-2xl font-extrabold text-amber-200 font-mono mt-1">
            {entraOverview?.expiringCredentialsCount ?? 0}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Kräver rotation i Entra ID</div>
        </div>
      </div>

      {/* Entra Ingest Runner */}
      <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-white">
              Maskinell Entra ID-ingest &amp; Skugg-IT-detektering (ingest_entra_applications)
            </h3>
            <p className="text-xs text-slate-400">
              Matchar appregistreringar i 3 steg (exakt appId → domän/produkt → normaliserat namn), härleder SAAS-IAM-001-belägg och köar omatchade appar som granskningsförslag.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={entraDryRun}
                onChange={e => onEntraDryRunChange(e.target.checked)}
                className="accent-purple-500 rounded"
              />
              <span>Torrkörning (Dry-run)</span>
            </label>
            <button
              type="button"
              disabled={runningEntraIngest}
              onClick={onRunEntraIngest}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
            >
              {runningEntraIngest ? "Kör matchning..." : entraDryRun ? "🔍 Förhandsgranska Ingest" : "⚡ Verkställ Entra-ingest"}
            </button>
          </div>
        </div>

        <textarea
          rows={6}
          value={entraDumpText}
          onChange={e => onEntraDumpTextChange(e.target.value)}
          className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] font-mono text-slate-200 outline-none focus:border-purple-500"
        />

        {entraIngestResult && (
          <div className="p-3.5 rounded-xl bg-slate-950 border border-purple-500/50 text-xs space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/50 font-mono text-[10px] font-bold">
                {entraIngestResult.dryRun ? "TORRKÖRNING (INGET SPARAT)" : "VERKSTÄLLD"}
              </span>
              <span className="text-slate-200">
                Träffar i beståndet: <strong className="text-emerald-300 font-mono">{entraIngestResult.matchedCount}</strong> •
                Nya granskningsförslag (Skugg-IT): <strong className="text-amber-300 font-mono">{entraIngestResult.unmatchedProposalsCount}</strong>
              </span>
            </div>
            {(entraIngestResult.matched || []).map(m => (
              <div key={m.appId} className="text-[11px] text-slate-300 font-mono">
                ✓ {m.displayName} → <strong>{m.matchedObjectName}</strong> ({m.matchMethod}) → SAAS-IAM-001: {m.saasIam001Evidence?.varde} [{m.saasIam001Evidence?.kallklass}]
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Compliance Table */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-800 text-xs font-extrabold text-white">
          Applikationer &amp; Servicar — Entra AppId, Åtkomstägare &amp; Härledd SAAS-IAM-001
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-[10px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Objekt</th>
                <th className="px-4 py-2.5">Entra App Registrations</th>
                <th className="px-4 py-2.5">Åtkomstägare</th>
                <th className="px-4 py-2.5">SSO-status</th>
                <th className="px-4 py-2.5">SAAS-IAM-001 (Belägg)</th>
                <th className="px-4 py-2.5">Cert/Hemlighet utgår</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {(entraOverview?.rows || []).map(r => (
                <tr key={r.objectId} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 font-bold text-white">
                    {r.objectName}{" "}
                    <span className="text-[10px] font-mono text-slate-400">({r.objectType})</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[10px] text-slate-300">
                    {r.entraAppIds.length > 0 ? r.entraAppIds.join(", ") : <span className="text-slate-500 italic">Ingen koppling</span>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-300">
                    {r.accessOwnerTeamName || <span className="text-amber-400/80 text-[11px]">Ej utpekat</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        r.ssoStatus === "VerifiedEntraSso"
                          ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/60"
                          : r.ssoStatus === "RegisteredNoSso"
                          ? "bg-rose-950/80 text-rose-300 border-rose-500/60"
                          : "bg-amber-950/70 text-amber-300 border-amber-500/50"
                      }`}
                    >
                      {r.ssoStatus}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-[11px] text-slate-200">
                    <span className="font-bold">{r.saasIam001Evidence?.varde}</span>{" "}
                    <span className="text-[10px] text-purple-300 font-mono">
                      [{r.saasIam001Evidence?.kallklass} · {r.saasIam001Evidence?.ursprung}]
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px]">
                    {r.credentialExpiryDate ? (
                      <span className={r.credentialExpiringSoon ? "text-amber-300 font-extrabold" : "text-slate-300"}>
                        {r.credentialExpiryDate} {r.credentialExpiringSoon ? `⚠ (${r.daysToCredentialExpiry}d)` : ""}
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
