import type { FormEvent } from "react";
import {
  formatOrgTypeLabel,
  type DiscoveryResponseResult,
  type EnrichedIntegrationFlow,
  type IntegrationAnalysisData
} from "./stewardshipTypes";

export interface IntegrationsIntermediariesTabProps {
  integData: IntegrationAnalysisData | null;
  loadingInteg: boolean;
  integError: string | null;
  externalGroups: Array<{ key: string; label: string; items: EnrichedIntegrationFlow[] }>;
  discSource: string;
  onDiscSourceChange: (value: string) => void;
  discTarget: string;
  onDiscTargetChange: (value: string) => void;
  discProtocol: string;
  onDiscProtocolChange: (value: string) => void;
  discPattern: string;
  onDiscPatternChange: (value: string) => void;
  discImplementedIn: string;
  onDiscImplementedInChange: (value: string) => void;
  discViaNames: string;
  onDiscViaNamesChange: (value: string) => void;
  discIsPrivate1To1: boolean;
  onDiscIsPrivate1To1Change: (value: boolean) => void;
  discovering: boolean;
  discoveryResult: DiscoveryResponseResult | null;
  onRunDiscovery: (e: FormEvent) => void;
}

/** Flik B: Integrationer, tekniska mellanled, externa personuppgiftsflöden och Nätverks-Discovery (#93). */
export function IntegrationsIntermediariesTab({
  integData,
  loadingInteg,
  integError,
  externalGroups,
  discSource,
  onDiscSourceChange,
  discTarget,
  onDiscTargetChange,
  discProtocol,
  onDiscProtocolChange,
  discPattern,
  onDiscPatternChange,
  discImplementedIn,
  onDiscImplementedInChange,
  discViaNames,
  onDiscViaNamesChange,
  discIsPrivate1To1,
  onDiscIsPrivate1To1Change,
  discovering,
  discoveryResult,
  onRunDiscovery
}: IntegrationsIntermediariesTabProps) {
  return (
    <div className="space-y-6">
      {integError && (
        <div className="p-4 rounded-2xl bg-rose-950/50 border border-rose-500/60 text-rose-200 text-xs">
          <strong>Fel:</strong> {integError}
        </div>
      )}

      {loadingInteg && !integData ? (
        <div className="p-12 text-center text-slate-400 text-xs bg-slate-900/60 border border-slate-800 rounded-2xl">
          Analyserar integrationsflöden, tekniska mellanled och externa motparter...
        </div>
      ) : integData ? (
        <>
          {/* Varningskort: Personuppgifter till extern part + ClientScript-exponering */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Kort 1: Personuppgifter till extern part */}
            <div className="bg-slate-900/90 border border-rose-500/40 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 border-b border-slate-800 bg-rose-950/35">
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>🔐</span>
                  <span>
                    Personuppgifter till extern part ({integData.externalPersonalDataFlows.length})
                  </span>
                </h3>
                <p className="text-[11px] text-rose-200/80 mt-0.5">
                  Härleds automatiskt när en integration transporterar GDPR-klassad information till extern motpart.
                </p>
              </div>

              <div className="p-4 space-y-3">
                {integData.externalPersonalDataFlows.length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
                    ✓ Inga externa personuppgiftsflöden identifierade i nuvarande graf.
                  </div>
                ) : (
                  integData.externalPersonalDataFlows.map(flow => (
                    <div
                      key={flow.id}
                      className="p-3.5 rounded-xl bg-slate-950/85 border border-rose-500/40 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-white">{flow.name}</span>
                        <div className="flex flex-wrap gap-1">
                          <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 text-[9px] font-extrabold font-mono">
                            EXTERN GDPR
                          </span>
                          {flow.sendsArticle9External && (
                            <span className="px-2 py-0.5 rounded bg-rose-700 text-white text-[9px] font-extrabold font-mono">
                              ARTIKEL 9
                            </span>
                          )}
                          {flow.dpaMissingWarning && (
                            <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/70 text-[9px] font-extrabold font-mono">
                              PUB-AVTAL SAKNAS!
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-300">
                        {flow.sourceName} <span className="text-purple-400">→</span>{" "}
                        <strong className="text-white">{flow.targetName}</strong>{" "}
                        {flow.counterpartOrgType && (
                          <span className="text-[10px] text-slate-400 font-mono">
                            ({formatOrgTypeLabel(flow.counterpartOrgType)})
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {flow.transportedInformation.map(info => (
                          <span
                            key={info.id}
                            className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-amber-200 font-mono"
                          >
                            {info.name} ({info.confidentiality}
                            {info.gdpr ? ", PU" : ""})
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Kort 2: ClientScript-exponering */}
            <div className="bg-slate-900/90 border border-amber-500/40 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 border-b border-slate-800 bg-amber-950/30">
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>⚡</span>
                  <span>ClientScript-exponering ({integData.clientScriptFlows.length})</span>
                </h3>
                <p className="text-[11px] text-amber-200/80 mt-0.5">
                  Integrationer som exekveras direkt i webbläsarklient (ClientScript) utan isolerande BackendService.
                </p>
              </div>

              <div className="p-4 space-y-3">
                {integData.clientScriptFlows.length === 0 ? (
                  <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-emerald-400">
                    ✓ Inga klientexponerade ClientScript-integrationer upptäckta.
                  </div>
                ) : (
                  integData.clientScriptFlows.map(flow => (
                    <div
                      key={flow.id}
                      className="p-3.5 rounded-xl bg-slate-950/85 border border-amber-500/40 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-white">{flow.name}</span>
                        <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/60 text-[9px] font-extrabold font-mono">
                          implementedIn: ClientScript
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300">
                        {flow.sourceName} → {flow.targetName} ({flow.protocol} / {flow.pattern})
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Rekommendation: Kapsla anropet bakom BFF / BackendService för att skydda tokenhantering och datakontrakt.
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Gruppering per motpartstyp (Myndighet, Leverantör, Partner) */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 bg-slate-950/60">
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span>🏛️</span>
                <span>Externa Flöden Grupperade per Motpartstyp</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Överblick över datautbyten mot Myndighet, Leverantör och Partner.
              </p>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              {externalGroups.map(grp => (
                <div
                  key={grp.key}
                  className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-extrabold text-purple-300 uppercase tracking-wider font-mono">
                      {grp.label}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-white">
                      {grp.items.length} flöden
                    </span>
                  </div>

                  {grp.items.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic py-2">
                      Inga registrerade flöden mot {grp.label.toLowerCase()}.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {grp.items.map(fl => (
                        <div
                          key={fl.id}
                          className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px]"
                        >
                          <div className="font-bold text-white">{fl.name}</div>
                          <div className="text-slate-400 text-[10px] mt-0.5">
                            {fl.sourceName} → {fl.targetName} ({fl.protocol})
                          </div>
                          {fl.sendsPersonalDataExternal && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50 text-[9px] font-bold">
                              Personuppgifter (GDPR)
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Tabell med ordnade tekniska mellanled + Nätverks-Discovery-formulär */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {/* Tabell: Ordnade tekniska mellanled (viaComponents steg 1 -> steg 2) */}
            <div className="xl:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>🔗</span>
                    <span>Integrationskatalog & Ordnade Tekniska Mellanled ({integData.flows.length})</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Visar transportkedjans exakta mellanled (steg 1 → steg 2) samt transporterad information.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                      <th className="p-3 font-bold">Integration & Riktning</th>
                      <th className="p-3 font-bold">Protokoll / Exekvering</th>
                      <th className="p-3 font-bold">Ordnade Mellanled (Steg 1 → 2)</th>
                      <th className="p-3 font-bold">Information & Flaggor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {integData.flows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-8 text-center text-slate-400">
                          Inga integrationsflöden registrerade.
                        </td>
                      </tr>
                    ) : (
                      integData.flows.map(flow => {
                        const orderedVia = [...flow.viaComponents].sort(
                          (a, b) => a.order - b.order
                        );
                        return (
                          <tr key={flow.id} className="hover:bg-slate-800/30 transition-colors">
                            <td className="p-3">
                              <div className="font-bold text-white">{flow.name}</div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {flow.sourceName} <span className="text-purple-400">→</span>{" "}
                                {flow.targetName}
                              </div>
                            </td>

                            <td className="p-3 font-mono text-[11px]">
                              <div className="text-sky-300 font-bold">{flow.protocol}</div>
                              <div className="text-slate-400 text-[10px]">
                                {flow.pattern} • {flow.implementedIn}
                              </div>
                            </td>

                            <td className="p-3">
                              {orderedVia.length === 0 ? (
                                <span className="text-[11px] text-slate-500 italic">
                                  Direkt (inga mellanled)
                                </span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {orderedVia.map((vc, idx) => (
                                    <span key={`${vc.id}-${vc.order}`} className="inline-flex items-center gap-1.5">
                                      <span className="px-2 py-0.5 rounded-md bg-purple-950/70 border border-purple-500/50 text-purple-200 text-[10px] font-mono">
                                        <strong>{vc.order}.</strong> {vc.name}
                                      </span>
                                      {idx < orderedVia.length - 1 && (
                                        <span className="text-purple-400 font-bold">→</span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="p-3">
                              <div className="flex flex-wrap gap-1">
                                {flow.transportedInformation.map(inf => (
                                  <span
                                    key={inf.id}
                                    className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 text-[10px]"
                                  >
                                    {inf.name} ({inf.confidentiality})
                                  </span>
                                ))}
                                {flow.sendsPersonalDataExternal && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 text-[9px] font-extrabold">
                                    Extern PU
                                  </span>
                                )}
                                {flow.clientScriptWarning && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/60 text-[9px] font-extrabold">
                                    ClientScript
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Kompakt formulär: Testa Nätverks-Discovery (inkl. 1:1-exkluderingsregel) */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl h-fit">
              <div className="p-4 border-b border-slate-800 bg-slate-950/60">
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>📡</span>
                  <span>Testa Nätverks-Discovery (inkl. 1:1-exkluderingsregel)</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Simulera inläsning från gateway-/nätverkstelemetri. Privata 1:1-resurser avvisas enligt Beslut 1A.
                </p>
              </div>

              <form onSubmit={onRunDiscovery} className="p-4 space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Avsändare (sourceName) *
                  </label>
                  <input
                    type="text"
                    required
                    value={discSource}
                    onChange={e => onDiscSourceChange(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Mottagare / Resurs (targetName) *
                  </label>
                  <input
                    type="text"
                    required
                    value={discTarget}
                    onChange={e => onDiscTargetChange(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Protokoll
                    </label>
                    <select
                      value={discProtocol}
                      onChange={e => onDiscProtocolChange(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                    >
                      <option value="HTTPS">HTTPS</option>
                      <option value="gRPC">gRPC</option>
                      <option value="Kafka">Kafka</option>
                      <option value="AMQP">AMQP</option>
                      <option value="SFTP">SFTP</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Implementerad i
                    </label>
                    <select
                      value={discImplementedIn}
                      onChange={e => onDiscImplementedInChange(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                    >
                      <option value="BackendService">BackendService</option>
                      <option value="ClientScript">ClientScript</option>
                      <option value="ApiGateway">ApiGateway</option>
                      <option value="BatchWorker">BatchWorker</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Integrationsmönster
                  </label>
                  <select
                    value={discPattern}
                    onChange={e => onDiscPatternChange(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                  >
                    <option value="Sync_REST_API">Sync_REST_API</option>
                    <option value="Async_Event_Stream">Async_Event_Stream</option>
                    <option value="Batch_File">Batch_File</option>
                    <option value="Point_To_Point">Point_To_Point</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Tekniska mellanled (kommaseparerade komponentnamn)
                  </label>
                  <input
                    type="text"
                    value={discViaNames}
                    onChange={e => onDiscViaNamesChange(e.target.value)}
                    placeholder="t.ex. Kafka Event Broker, PostgreSQL Aurora Kluster"
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
                  />
                </div>

                <label className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={discIsPrivate1To1}
                    onChange={e => onDiscIsPrivate1To1Change(e.target.checked)}
                    className="accent-purple-500 mt-0.5 rounded"
                  />
                  <span>
                    <strong>Privat 1:1-resurs</strong> (används enbart av denna applikation – pröva Beslut 1A exkluderingsregel)
                  </span>
                </label>

                {discoveryResult && (
                  <div
                    className={`p-3 rounded-xl border text-[11px] leading-relaxed ${
                      discoveryResult.skippedBy1To1Rule
                        ? "bg-amber-950/50 border-amber-500/60 text-amber-200"
                        : "bg-emerald-950/50 border-emerald-500/60 text-emerald-200"
                    }`}
                  >
                    {discoveryResult.skippedBy1To1Rule ? (
                      <>
                        <strong className="block mb-0.5">
                          🛡️ Avvisad av 1:1-exkluderingsregeln:
                        </strong>
                        {discoveryResult.message}
                      </>
                    ) : (
                      <>
                        <strong className="block mb-0.5">
                          ✓ Upptäckt flöde registrerat i grafen:
                        </strong>
                        Skapade <code>{discoveryResult.integration?.name}</code> (flaggad{" "}
                        <em>Behöver kontroll</em> i arbetslistan).
                      </>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={discovering || !discSource.trim() || !discTarget.trim()}
                  className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs transition-colors cursor-pointer"
                >
                  {discovering ? "Kör Nätverks-Discovery..." : "Kör Nätverks-Discovery"}
                </button>
              </form>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
