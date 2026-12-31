import { useState, useEffect, useCallback, useMemo, type FormEvent } from "react";
import { downloadAuthenticatedFile, getApiUrl } from "./apiClient";
import {
  formatPlanDependencyLabel,
  type DecisionComparisonMatrixResponse,
  type EvidenceSourceClass,
  type MatrixCellView,
  type MatrixRequirementRow,
  type ProcurementSummaryListItem
} from "./initiatives/zone4UiTypes";

function getMatrixCellKey(cell: MatrixCellView): string {
  return cell.reviewedObjectId ? `rev:${cell.reviewedObjectId}` : `opt:${cell.optionId}`;
}

export function DecisionComparisonMatrixView({ initiativeId }: { initiativeId: string }) {
  const [procurements, setProcurements] = useState<ProcurementSummaryListItem[]>([]);
  const [selectedProcId, setSelectedProcId] = useState<string>("proc-billing-1");
  const [matrix, setMatrix] = useState<DecisionComparisonMatrixResponse | null>(null);
  const [activeCell, setActiveCell] = useState<{
    req: MatrixRequirementRow;
    cell: MatrixCellView;
    altName: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exportingXlsx, setExportingXlsx] = useState(false);

  // Cell editor state
  const [editVarde, setEditVarde] = useState<string>("Uppfyllt");
  const [editAtgard, setEditAtgard] = useState<string>("ingen");
  const [editMotivering, setEditMotivering] = useState<string>("");
  const [editBekrafta, setEditBekrafta] = useState<boolean>(false);
  const [belKalla, setBelKalla] = useState<string>("");
  const [belCitat, setBelCitat] = useState<string>("");
  const [belKallklass, setBelKallklass] = useState<EvidenceSourceClass>("Oberoende");

  const headers = useMemo(() => {
    const token = localStorage.getItem("labb_token") || "";
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };
  }, []);

  const loadProcurements = useCallback(async () => {
    const res = await fetch(getApiUrl(`/api/procurements?initiativeId=${encodeURIComponent(initiativeId)}`), {
      headers
    });
    if (res.ok) {
      const data = (await res.json()) as { procurements?: ProcurementSummaryListItem[] };
      const list = data.procurements || [];
      setProcurements(list);
      if (list.length > 0 && !list.some(p => p.id === selectedProcId)) {
        setSelectedProcId(list[0].id);
      }
    }
  }, [initiativeId, selectedProcId, headers]);

  const loadMatrix = useCallback(async (): Promise<DecisionComparisonMatrixResponse | null> => {
    if (!selectedProcId) return null;
    const res = await fetch(getApiUrl(`/api/decisions/${encodeURIComponent(selectedProcId)}/assessments`), {
      headers
    });
    if (res.ok) {
      const next = (await res.json()) as DecisionComparisonMatrixResponse;
      setMatrix(next);
      return next;
    }
    return null;
  }, [selectedProcId, headers]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await loadProcurements();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [loadProcurements]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await loadMatrix();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [loadMatrix]);

  const handleSetReference = async (optionId: string) => {
    if (!matrix) return;
    await fetch(getApiUrl(`/api/decisions/${encodeURIComponent(matrix.decisionId)}/reference-option`), {
      method: "POST",
      headers,
      body: JSON.stringify({ optionId })
    });
    await loadMatrix();
  };

  const handleOpenCell = (req: MatrixRequirementRow, cell: MatrixCellView, altName: string) => {
    const val = cell.value ?? cell.varde ?? "Ej bedömt";
    setActiveCell({ req, cell, altName });
    setEditVarde(val === "Ej bedömt" ? "Uppfyllt" : val);
    setEditAtgard(cell.action ?? cell.atgard ?? "ingen");
    setEditMotivering(cell.rationale ?? cell.motivering ?? "");
    setEditBekrafta((cell.status ?? cell.lage) === "Bekräftat");
    setBelKalla("");
    setBelCitat("");
    setStatusMsg(null);
  };

  const handleDeleteEvidence = async (assessmentId: string, evidenceId: string) => {
    if (!activeCell) return;
    setStatusMsg(null);
    const res = await fetch(
      getApiUrl(
        `/api/assessments/${encodeURIComponent(assessmentId)}/evidences/${encodeURIComponent(evidenceId)}`
      ),
      {
        method: "DELETE",
        headers
      }
    );
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setStatusMsg({ ok: false, text: body.error || `Kunde inte ta bort belägg (HTTP ${res.status}).` });
      return;
    }
    setStatusMsg({ ok: true, text: "Belägg borttaget." });
    const nextMatrix = await loadMatrix();
    if (nextMatrix) {
      const updatedRow = nextMatrix.rows.find(r => r.requirementId === activeCell.req.requirementId);
      const targetKey = getMatrixCellKey(activeCell.cell);
      const updatedCell = updatedRow?.cells.find(c => getMatrixCellKey(c) === targetKey);
      if (updatedRow && updatedCell) {
        setActiveCell({ req: updatedRow, cell: updatedCell, altName: activeCell.altName });
      }
    }
  };

  const handleSaveCell = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCell || !matrix) return;
    setStatusMsg(null);

    const evidence = belKalla.trim()
      ? [
          {
            value: editVarde,
            source: belKalla.trim(),
            quote: belCitat.trim() || undefined,
            sourceClass: belKallklass,
            origin: "Egen prövning",
            confidence: "Hög"
          }
        ]
      : undefined;

    const targetPayload = activeCell.cell.reviewedObjectId
      ? { reviewedObjectId: activeCell.cell.reviewedObjectId }
      : { optionId: activeCell.cell.optionId };

    const res = await fetch(getApiUrl(`/api/decisions/${encodeURIComponent(matrix.decisionId)}/assessments`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...targetPayload,
        procurementId: matrix.procurementId,
        actor: "Arkitekt / Bedömare",
        dryRun: false,
        rows: [
          {
            requirementId: activeCell.req.requirementId,
            value: editVarde,
            action: editAtgard,
            rationale: editMotivering,
            confirm: editBekrafta,
            evidence
          }
        ]
      })
    });

    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      retainedConfirmedKeys?: string[];
      behollnaBekraftade?: string[];
    };
    if (!res.ok) {
      setStatusMsg({ ok: false, text: body.error || `Bedömning nekades (HTTP ${res.status})` });
    } else {
      const keptKeys = body.retainedConfirmedKeys ?? body.behollnaBekraftade;
      const kept =
        keptKeys && keptKeys.length > 0
          ? " (Obs: bekräftat cellvärde skyddades från överskrivning; belägg tillagt!)"
          : "";
      setStatusMsg({ ok: true, text: `Sparade bedömning!${kept}` });
      await loadMatrix();
      setActiveCell(null);
    }
  };

  const optionColumnsForRef = useMemo(
    () => (matrix?.alternatives || []).filter(a => a.columnKind !== "reviewedObject" && !a.reviewedObjectId),
    [matrix]
  );

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs font-bold text-slate-400">Jämförelsematris för Upphandling / Prövning:</span>
          <select
            value={selectedProcId}
            onChange={e => setSelectedProcId(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-purple-300"
          >
            {procurements.map(p => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          {matrix && optionColumnsForRef.length > 0 && (
            <>
              <span className="text-xs text-slate-400">Referenslinje (Nuläge):</span>
              <select
                value={matrix.referenceOptionId ?? matrix.referensAlternativId ?? ""}
                onChange={e => void handleSetReference(e.target.value)}
                className="bg-slate-950 border border-sky-500/50 rounded-lg px-2.5 py-1.5 text-xs font-bold text-sky-300"
              >
                {optionColumnsForRef.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {selectedProcId && (
          <button
            type="button"
            disabled={exportingXlsx}
            onClick={async () => {
              setExportingXlsx(true);
              setStatusMsg(null);
              try {
                await downloadAuthenticatedFile(
                  `/api/procurements/${encodeURIComponent(selectedProcId)}/requirements-matrix.xlsx`,
                  `kravmatris_${selectedProcId}.xlsx`
                );
                setStatusMsg({ ok: true, text: "4-flikig RFI-kravmatris (.xlsx) exporterad." });
              } catch (err: unknown) {
                setStatusMsg({
                  ok: false,
                  text: err instanceof Error ? err.message : "Kunde inte exportera .xlsx-fil."
                });
              } finally {
                setExportingXlsx(false);
              }
            }}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 text-white text-xs font-extrabold shadow cursor-pointer"
          >
            {exportingXlsx ? "Exporterar .xlsx..." : "📥 Exportera 4-flikig RFI-kravmatris (.xlsx)"}
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            statusMsg.ok
              ? "bg-emerald-950/50 border-emerald-500/50 text-emerald-200"
              : "bg-rose-950/50 border-rose-500/60 text-rose-200"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {matrix && (matrix.observations ?? matrix.iakttagelser ?? []).length > 0 && (
        <div className="p-4 rounded-xl bg-amber-950/25 border border-amber-500/50 space-y-1.5 text-xs">
          <div className="font-extrabold text-amber-300">
            🔍 Automatiska metodiska iakttagelser (Referenslinje, Drivkrafter &amp; Evidensasymmetri)
          </div>
          {(matrix.observations ?? matrix.iakttagelser ?? []).map((obs, idx) => (
            <div key={idx} className="text-amber-100/90">
              • <strong>[{obs.kind ?? obs.typ}]</strong> {obs.text}
            </div>
          ))}
        </div>
      )}

      {matrix && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-950 text-[11px] text-slate-300 border-b border-slate-800">
                <tr>
                  <th className="p-3.5 min-w-[260px]">Krav (🎯 = Drivkraft)</th>
                  {(matrix.alternatives || []).map(alt => (
                    <th
                      key={alt.id}
                      className={`p-3.5 min-w-[185px] border-l border-slate-800 ${
                        alt.isReference ? "bg-sky-950/30" : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-white">{alt.name}</span>
                        {(alt.columnKind === "reviewedObject" || alt.reviewedObjectId) && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-[9px] font-mono">
                            Intern prövning
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-purple-300 mt-0.5">
                        {alt.sourceClassSummary ?? alt.kallklassSummary}
                      </div>
                      {alt.vsReference && (
                        <div className="text-[10px] font-mono text-slate-400 mt-1">
                          <span className="text-emerald-300">&uarr;{alt.vsReference.better}</span>{" "}
                          <span className="text-rose-300">&darr;{alt.vsReference.worse}</span>{" "}
                          <span>={alt.vsReference.equal}</span>
                        </div>
                      )}
                      {(alt.summary?.mustUnknownCount ?? alt.summa?.skallObekraftade ?? 0) > 0 && (
                        <div className="text-[10px] text-amber-300 font-mono mt-0.5">
                          ❔ {alt.summary?.mustUnknownCount ?? alt.summa?.skallObekraftade} obekräftade skallkrav
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {(matrix.rows || []).map(row => (
                  <tr key={row.requirementId} className="hover:bg-slate-800/20">
                    <td className="p-3.5 align-top">
                      <div className="font-bold text-white">
                        {row.isDriver && <span title="Drivkraft">🎯 </span>}
                        {row.key ? `[${row.key}] ` : ""}
                        {row.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400 mt-0.5">
                        <span>
                          {row.requirementType ?? row.typ} &bull; {row.sheet}
                        </span>
                        {row.weight !== undefined && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">
                            Vikt {row.weight}/5
                          </span>
                        )}
                        {row.planDependency && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700/50">
                            {formatPlanDependencyLabel(row.planDependency)}
                          </span>
                        )}
                      </div>
                      {row.acceptanceCriterion && (
                        <div className="text-[10px] text-emerald-300/90 mt-1">
                          Acceptans: {row.acceptanceCriterion}
                        </div>
                      )}
                    </td>

                    {(row.cells || []).map(cell => {
                      const cellKey = getMatrixCellKey(cell);
                      const alt = matrix.alternatives.find(a =>
                        cell.reviewedObjectId
                          ? a.reviewedObjectId === cell.reviewedObjectId
                          : !a.reviewedObjectId && a.id === cell.optionId
                      );
                      const cellValue = cell.value ?? cell.varde;
                      const cellStatus = cell.status ?? cell.lage;
                      const cellAction = cell.action ?? cell.atgard;
                      const cellVsRef = cell.vsReference ?? cell.motReferens;
                      const evCount = cell.evidenceCount ?? cell.antalBelagg ?? 0;
                      const hasConflict = Boolean(cell.conflictingEvidence ?? cell.motstridiga);
                      return (
                        <td
                          key={cellKey}
                          data-cell-key={cellKey}
                          onClick={() => handleOpenCell(row, cell, alt?.name || cell.reviewedObjectId || cell.optionId)}
                          className={`p-3.5 border-l border-slate-800 align-top cursor-pointer hover:bg-purple-950/20 transition-colors ${
                            alt?.isReference ? "bg-sky-950/15" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-sm font-extrabold">
                              {cell.symbol} <span className="text-xs text-slate-200">{cellValue}</span>
                            </span>
                            {cellVsRef && (
                              <span
                                className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded ${
                                  cellVsRef === "Bättre"
                                    ? "bg-emerald-950 text-emerald-300"
                                    : cellVsRef === "Sämre"
                                      ? "bg-rose-950 text-rose-300"
                                      : "bg-slate-800 text-slate-300"
                                }`}
                              >
                                {cellVsRef === "Bättre" ? "↑ Bättre" : cellVsRef === "Sämre" ? "↓ Sämre" : "= Lika"}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 mt-1.5 text-[10px] font-mono">
                            {cellStatus && (
                              <span
                                className={
                                  cellStatus === "Bekräftat" ? "text-emerald-400 font-bold" : "text-slate-400"
                                }
                              >
                                {cellStatus}
                              </span>
                            )}
                            {evCount > 0 && <span className="text-purple-300">&bull; {evCount} belägg</span>}
                            {hasConflict && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/60 font-bold">
                                ⚠ Motstridiga ({(cell.belaggVarden || []).join("/")})
                              </span>
                            )}
                            {cellAction && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/50">
                                {cellAction}
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeCell && (
        <div className="p-5 rounded-2xl bg-slate-900 border border-purple-500/60 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <div>
              <span className="text-[10px] font-mono uppercase text-purple-400 font-bold">
                Kravbedömning &amp; Beläggskedja (#113)
              </span>
              <h4 className="text-sm font-extrabold text-white">
                {activeCell.altName} &times; {activeCell.req.title}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setActiveCell(null)}
              className="text-slate-400 hover:text-white font-bold cursor-pointer"
            >
              ✕ Stäng
            </button>
          </div>

          {(activeCell.cell.evidence ?? activeCell.cell.belagg ?? []).length > 0 && (
            <div className="space-y-2">
              <div className="font-bold text-slate-300">
                Registrerade belägg ({(activeCell.cell.evidence ?? activeCell.cell.belagg ?? []).length}):
              </div>
              {(activeCell.cell.evidence ?? activeCell.cell.belagg ?? []).map(b => (
                <div
                  key={b.id}
                  className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <strong className="text-white">{b.value ?? b.varde}</strong> — {b.source ?? b.kalla}
                    {(b.quote ?? b.citat) && (
                      <div className="text-[11px] text-slate-400 italic">"{b.quote ?? b.citat}"</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/40 font-mono text-[10px]">
                      {b.sourceClass ?? b.kallklass} &middot; {b.origin ?? b.ursprung}
                    </span>
                    {activeCell.cell.assessmentId && (
                      <button
                        type="button"
                        aria-label={`Ta bort belägg ${b.id}`}
                        onClick={() =>
                          void handleDeleteEvidence(activeCell.cell.assessmentId || "", b.id)
                        }
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-200 text-[10px] font-bold cursor-pointer"
                      >
                        Ta bort belägg
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <form
            aria-label="Kravbedömningsformulär"
            onSubmit={e => void handleSaveCell(e)}
            className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-slate-800"
          >
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-1">Bedömning</label>
              <select
                value={editVarde}
                onChange={e => setEditVarde(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              >
                <option value="Uppfyllt">✅ Uppfyllt</option>
                <option value="Delvis">🟡 Delvis</option>
                <option value="Ej uppfyllt">❌ Ej uppfyllt</option>
                <option value="Okänt">❔ Okänt</option>
                <option value="Ej bedömt">— Rensa</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-1">Åtgärd vid lucka</label>
              <select
                value={editAtgard}
                onChange={e => setEditAtgard(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              >
                <option value="ingen">Ingen åtgärd</option>
                <option value="RFI-fråga">RFI-fråga</option>
                <option value="Uteslutning">Uteslutning</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-1">Nytt belägg: Källa</label>
              <input
                type="text"
                placeholder="t.ex. SOC 2-rapport / RFI-svar"
                value={belKalla}
                onChange={e => setBelKalla(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 mb-1">Källklass</label>
              <select
                value={belKallklass}
                onChange={e => setBelKallklass(e.target.value as EvidenceSourceClass)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              >
                <option value="Oberoende">Oberoende</option>
                <option value="Leverantörens">Leverantörens</option>
                <option value="Egen">Egen</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <input
                type="text"
                placeholder="Citat / detalj ur belägget..."
                value={belCitat}
                onChange={e => setBelCitat(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              />
            </div>
            <div>
              <input
                type="text"
                placeholder="Motivering..."
                value={editMotivering}
                onChange={e => setEditMotivering(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editBekrafta}
                  onChange={e => setEditBekrafta(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>Bekräfta värde</span>
              </label>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-extrabold cursor-pointer"
              >
                Spara cell
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
