import {
  type StructuralProposalBatch,
  getKindBadgeStyle
} from "./reviewTypes";

interface StructuralProposalBatchesSectionProps {
  structuralBatches: StructuralProposalBatch[];
  totalFilteredCount: number;
  filterStatus: "ALL" | "pending" | "accepted" | "rejected";
  busyActionId: string | null;
  canGovern?: boolean;
  onBatchDecision: (batchId: string, decision: "accepted" | "rejected") => void;
  onStructuralDecision: (id: string, decision: "accepted" | "rejected") => void;
}

export function StructuralProposalBatchesSection({
  structuralBatches,
  totalFilteredCount,
  filterStatus,
  busyActionId,
  canGovern = true,
  onBatchDecision,
  onStructuralDecision
}: StructuralProposalBatchesSectionProps) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span className="text-purple-400">❖</span>
            <span>Strukturförslag i omgångar / batchar</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300">
              {structuralBatches.length} omgångar • {totalFilteredCount} förslag
            </span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Omfattar <code className="text-purple-300">NyRelation</code>,{" "}
            <code className="text-purple-300">TaBortRelation</code>,{" "}
            <code className="text-purple-300">NyttObjekt</code> och{" "}
            <code className="text-purple-300">Paverkan</code> grupperade per analysomgång (
            <code className="text-slate-300">batchId</code>).
          </p>
        </div>
      </div>

      {structuralBatches.length === 0 ? (
        <div className="p-8 text-center bg-slate-900/40 rounded-2xl border border-slate-800 text-slate-500 text-xs">
          Inga strukturförslag matchar statusfiltret ({filterStatus}).
        </div>
      ) : (
        <div className="space-y-4">
          {structuralBatches.map(batch => {
            const isBatchBusy = busyActionId === `batch-${batch.batchId}`;
            return (
              <div
                key={batch.batchId}
                className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl"
              >
                {/* Batch Header */}
                <div className="p-4 bg-slate-950/80 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-purple-950/90 text-purple-300 border border-purple-500/40 font-bold">
                        Omgång: {batch.batchId}
                      </span>
                      {batch.pendingCountInBatch > 0 ? (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                          {batch.pendingCountInBatch} väntande i omgången
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-bold">
                          Färdigbehandlad omgång
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-extrabold text-white mt-1.5">
                      {batch.batchTitle}
                    </h4>
                  </div>

                  {batch.pendingCountInBatch > 0 && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBatchBusy || !canGovern}
                        onClick={() => onBatchDecision(batch.batchId, "rejected")}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/80 disabled:opacity-50 border border-rose-500/40 text-rose-300 text-xs font-extrabold transition-colors cursor-pointer"
                      >
                        ✕ Avslå omgång
                      </button>
                      <button
                        type="button"
                        disabled={isBatchBusy || !canGovern}
                        onClick={() => onBatchDecision(batch.batchId, "accepted")}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold shadow-md shadow-emerald-600/20 transition-colors cursor-pointer"
                      >
                        ✓ Godkänn hela omgången
                      </button>
                    </div>
                  )}
                </div>

                {/* Förslagsrader i batchen */}
                <div className="divide-y divide-slate-800/70">
                  {batch.items.map(sprop => {
                    const kindMeta = getKindBadgeStyle(sprop.proposalKind);
                    const isBusy = busyActionId === sprop.id || isBatchBusy;

                    return (
                      <div
                        key={sprop.id}
                        className={`p-4 transition-colors ${
                          sprop.status === "accepted"
                            ? "bg-emerald-950/15"
                            : sprop.status === "rejected"
                            ? "bg-slate-950/50 opacity-70"
                            : "hover:bg-slate-800/25"
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="space-y-2 flex-1">
                            {/* Badges & Metadata */}
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${kindMeta.classes}`}
                              >
                                {kindMeta.label}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-slate-950 border border-slate-700 text-purple-300 font-mono text-[10px] font-bold">
                                {sprop.agentSource}
                              </span>
                              {sprop.sourceRef && (
                                <span className="text-[10px] font-mono text-slate-400 bg-slate-950/80 px-2 py-0.5 rounded border border-slate-800">
                                  Källa: {sprop.sourceRef}
                                </span>
                              )}
                              <span className="text-[10px] font-mono text-slate-500">
                                Nyckel: {sprop.dedupKey}
                              </span>
                            </div>

                            {/* Payload-detalj beroende på proposalKind */}
                            {sprop.proposalKind === "NyRelation" && sprop.edgePayload && (
                              <div className="p-3 rounded-xl bg-slate-950/90 border border-sky-500/30 font-mono text-xs flex flex-wrap items-center gap-2">
                                <span className="text-white font-bold">
                                  {sprop.edgePayload.sourceId}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-500/40 text-[10px] font-extrabold">
                                  —[{sprop.edgePayload.type}]→
                                </span>
                                <span className="text-white font-bold">
                                  {sprop.edgePayload.targetId}
                                </span>
                                {sprop.edgePayload.coupling !== undefined && (
                                  <span className="text-[10px] text-slate-400 ml-2">
                                    Koppling K={sprop.edgePayload.coupling}
                                  </span>
                                )}
                                {sprop.edgePayload.kontrakt && (
                                  <span className="text-[10px] text-emerald-300 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-500/30">
                                    Kontrakt: {sprop.edgePayload.kontrakt}
                                  </span>
                                )}
                              </div>
                            )}

                            {sprop.proposalKind === "TaBortRelation" && (
                              <div className="p-3 rounded-xl bg-rose-950/25 border border-rose-500/30 font-mono text-xs text-rose-200">
                                Ta bort relation / kant-ID:{" "}
                                <strong className="text-white">
                                  {sprop.targetEdgeId || "Okänd kant"}
                                </strong>
                              </div>
                            )}

                            {sprop.proposalKind === "NyttObjekt" && sprop.nodePayload && (
                              <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-xs space-y-1">
                                <div className="flex items-center gap-2 font-mono">
                                  <span className="text-emerald-300 font-extrabold">
                                    + Nytt objekt:
                                  </span>
                                  <strong className="text-white">{sprop.nodePayload.name}</strong>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-950 text-slate-300 text-[10px]">
                                    {sprop.nodePayload.type} • {sprop.nodePayload.id}
                                  </span>
                                </div>
                                {sprop.nodePayload.description && (
                                  <p className="text-slate-300 text-[11px]">
                                    {sprop.nodePayload.description}
                                  </p>
                                )}
                              </div>
                            )}

                            {sprop.proposalKind === "Paverkan" && sprop.impactPayload && (
                              <div className="p-3 rounded-xl bg-purple-950/20 border border-purple-500/30 text-xs space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[10px] uppercase font-mono text-purple-300 font-bold">
                                    Initiativpåverkan:
                                  </span>
                                  <strong className="text-white">
                                    {sprop.impactPayload.initiativeName ||
                                      sprop.impactPayload.initiativeId}
                                  </strong>
                                  <span className="text-slate-500">→</span>
                                  <strong className="text-amber-200">
                                    {sprop.impactPayload.objectName}
                                  </strong>
                                  <span className="text-[10px] font-mono text-slate-400">
                                    ({sprop.impactPayload.objectType} •{" "}
                                    {sprop.impactPayload.objectId})
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-500/50 text-amber-300 text-[10px] font-extrabold font-mono">
                                    {sprop.impactPayload.changeType}
                                  </span>
                                </div>
                                {sprop.impactPayload.changeCategories &&
                                  sprop.impactPayload.changeCategories.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {sprop.impactPayload.changeCategories.map(cat => (
                                        <span
                                          key={cat}
                                          className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 text-[10px] font-mono"
                                        >
                                          {cat}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                              </div>
                            )}

                            {sprop.proposalKind === "Krav" && sprop.requirementPayload && (
                              <div className="p-3 rounded-xl bg-indigo-950/25 border border-indigo-500/40 text-xs space-y-1">
                                <div className="font-bold text-white">
                                  {sprop.requirementPayload.reqKey
                                    ? `[${sprop.requirementPayload.reqKey}] `
                                    : ""}
                                  {sprop.requirementPayload.title}{" "}
                                  <span className="font-mono text-indigo-300">
                                    ({sprop.requirementPayload.typ})
                                  </span>
                                </div>
                                {(sprop.requirementPayload.duplicateWarnings || []).length > 0 && (
                                  <div className="text-[11px] text-amber-300">
                                    ⚠ Möjlig dubblett:{" "}
                                    {sprop.requirementPayload.duplicateWarnings?.join(" • ")}
                                  </div>
                                )}
                              </div>
                            )}

                            {sprop.proposalKind === "Provning" && sprop.reviewPayload && (
                              <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/40 text-xs">
                                <strong className="text-amber-200">
                                  {sprop.reviewPayload.objectName}
                                </strong>{" "}
                                ({sprop.reviewPayload.objectType}) —{" "}
                                {sprop.reviewPayload.triggerReason}
                              </div>
                            )}

                            {sprop.proposalKind === "Kandidat" && sprop.candidatePayload && (
                              <div className="p-3 rounded-xl bg-teal-950/25 border border-teal-500/40 text-xs">
                                Kandidat:{" "}
                                <strong className="text-white">
                                  {sprop.candidatePayload.optionName}
                                </strong>{" "}
                                •{" "}
                                {sprop.candidatePayload.vendorNode?.legalName ||
                                  sprop.candidatePayload.vendorNode?.name}{" "}
                                (
                                <span className="font-mono text-teal-300">
                                  {sprop.candidatePayload.vendorNode?.vendorDomain ||
                                    sprop.candidatePayload.vendorNode?.domain}
                                </span>
                                )
                              </div>
                            )}

                            {sprop.proposalKind === "Sondering" && sprop.sonderingPayload && (
                              <div className="p-3 rounded-xl bg-fuchsia-950/25 border border-fuchsia-500/40 text-xs">
                                Sondering:{" "}
                                <strong className="text-white">
                                  {sprop.sonderingPayload.optionName}
                                </strong>{" "}
                                (
                                <span className="font-mono text-fuchsia-300">
                                  {sprop.sonderingPayload.domain}
                                </span>
                                ) • {sprop.sonderingPayload.assessments?.length || 0}{" "}
                                beläggsbedömningar
                              </div>
                            )}

                            {/* Motivering */}
                            <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/60 p-2.5 rounded-xl border border-slate-800/80">
                              <strong className="text-slate-200">Motivering:</strong>{" "}
                              {sprop.rationale}
                            </p>

                            {sprop.reviewedBy && (
                              <div className="text-[10px] font-mono text-slate-400">
                                Granskad av <strong className="text-slate-200">{sprop.reviewedBy}</strong>
                                {sprop.reviewedAt
                                  ? ` (${sprop.reviewedAt.slice(0, 16).replace("T", " ")})`
                                  : ""}
                                {sprop.reviewComment ? ` — "${sprop.reviewComment}"` : ""}
                              </div>
                            )}
                          </div>

                          {/* Konfidens & Individuella knappar */}
                          <div className="flex flex-col items-end gap-2 shrink-0 lg:min-w-[165px]">
                            <div className="text-right">
                              <span className="text-[9px] text-slate-500 uppercase font-mono block">
                                Konfidensgrad
                              </span>
                              <span className="text-sm font-black font-mono text-emerald-400">
                                {sprop.confidence}%
                              </span>
                            </div>

                            {sprop.status === "pending" ? (
                              <div className="flex gap-2 w-full mt-1">
                                <button
                                  type="button"
                                  disabled={isBusy || !canGovern}
                                  onClick={() => onStructuralDecision(sprop.id, "rejected")}
                                  className="flex-1 py-1.5 px-3 bg-slate-800 hover:bg-rose-950 hover:text-rose-300 hover:border-rose-700/60 disabled:opacity-50 border border-slate-700 text-slate-300 font-bold rounded-lg text-xs transition-colors cursor-pointer"
                                >
                                  Avslå
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || !canGovern}
                                  onClick={() => onStructuralDecision(sprop.id, "accepted")}
                                  className="flex-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold rounded-lg text-xs transition-colors shadow-md shadow-emerald-600/20 cursor-pointer"
                                >
                                  Godkänn
                                </button>
                              </div>
                            ) : sprop.status === "accepted" ? (
                              <span className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-1">
                                ✓ Godkänt & Infört
                              </span>
                            ) : (
                              <span className="text-xs font-bold text-rose-400 flex items-center gap-1 mt-1">
                                ✕ Avslaget (Ignoreras)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
