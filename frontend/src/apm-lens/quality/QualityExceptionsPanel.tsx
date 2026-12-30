import { useMemo, useState, type FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import {
  OBJECT_TYPE_LABELS,
  QUALITY_EXCEPTION_SCOPES,
  type EANode,
  type QualityExceptionScope
} from "../apmCoreTypes";
import type { DataQualityReportDto, QualityExceptionDto } from "../sharedDtoTypes";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";

const SCOPE_LABELS: Record<QualityExceptionScope, string> = {
  MissingInformationLink: "Avsaknad av informationskoppling (säkerhet förblir Ej bedömt)",
  MissingComponentLink: "Avsaknad av komponentnedbrytning",
  MissingCapabilityLink: "Avsaknad av förmågekoppling",
  MissingDomainLink: "Avsaknad av produktområde"
};

interface QualityExceptionsPanelProps {
  report: DataQualityReportDto;
  nodes: readonly EANode[];
  onJumpToExplorer: (filter: ExplorerDeepLinkFilter) => void;
  onReload: () => Promise<void> | void;
}

export function QualityExceptionsPanel({
  report,
  nodes,
  onJumpToExplorer,
  onReload
}: QualityExceptionsPanelProps) {
  const [objectId, setObjectId] = useState<string>("");
  const [exceptionScope, setExceptionScope] = useState<QualityExceptionScope>("MissingInformationLink");
  const [reason, setReason] = useState<string>("");
  const [reviewBy, setReviewBy] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const nodeMap = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
  const selectableNodes = useMemo(
    () =>
      nodes
        .filter(n => n.type === "Applikation" || n.type === "Service" || n.type === "Komponent" || n.type === "Process")
        .sort((a, b) => a.name.localeCompare(b.name, "sv")),
    [nodes]
  );

  const effectiveObjectId = objectId || selectableNodes[0]?.id || "";
  const objectExceptions: readonly QualityExceptionDto[] = report.qualityExceptions ?? [];

  const handleSubmitException = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveObjectId) {
      setErrorMsg("Välj ett objekt för undantaget.");
      return;
    }
    if (reason.trim().length < 5) {
      setErrorMsg("Motivering måste innehålla minst 5 tecken.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/governance/quality-exceptions"), {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          objectId: effectiveObjectId,
          exceptionScope,
          reason: reason.trim(),
          ...(reviewBy.trim() ? { reviewBy: reviewBy.trim() } : {})
        })
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || `Kunde inte spara kvalitetsundantag (HTTP ${res.status}).`);
        return;
      }
      setReason("");
      setReviewBy("");
      setFeedbackMsg("Kvalitetsundantag registrerat och spårat i revisionsloggen.");
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid registrering av undantag.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl(`/api/governance/quality-exceptions/${encodeURIComponent(id)}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(body.error || `Kunde inte återkalla undantag (HTTP ${res.status}).`);
        return;
      }
      setFeedbackMsg("Kvalitetsundantag återkallat.");
      await onReload();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid återkallning.");
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-white">Kända &amp; accepterade undantag</h3>
          <p className="text-xs text-slate-400">
            Dokumenterade avgränsningar per regel och objekt. Observera: ett undantag för saknad informationskoppling uppfinner aldrig säkerhetsklassning — härledd klassning förblir Ej bedömt.
          </p>
        </div>
        <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-300">
          {objectExceptions.length} objektspecifika · {report.knownExceptions.length} grupperade
        </span>
      </div>

      {feedbackMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 text-xs font-semibold">
          ✓ {feedbackMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Formulär för registrering av objektspecifikt undantag */}
      <form
        onSubmit={e => void handleSubmitException(e)}
        className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3 text-xs"
      >
        <div className="font-bold text-slate-200">Registrera nytt kvalitetsundantag (Människoattestering ADR 0009)</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Objekt</label>
            <select
              aria-label="Objekt för undantag"
              value={effectiveObjectId}
              onChange={e => setObjectId(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
            >
              {selectableNodes.length === 0 ? (
                <option value="">Inga objekt laddade</option>
              ) : (
                selectableNodes.map(n => (
                  <option key={n.id} value={n.id}>
                    {n.name} ({OBJECT_TYPE_LABELS[n.type] || n.type})
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Omfattning</label>
            <select
              aria-label="Omfattning för undantag"
              value={exceptionScope}
              onChange={e => setExceptionScope(e.target.value as QualityExceptionScope)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
            >
              {QUALITY_EXCEPTION_SCOPES.map(scope => (
                <option key={scope} value={scope}>
                  {SCOPE_LABELS[scope]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">Omprövas senast (valfri)</label>
            <input
              type="text"
              aria-label="Omprövas senast"
              placeholder="YYYY-MM-DD"
              value={reviewBy}
              onChange={e => setReviewBy(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-mono"
            />
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          <input
            type="text"
            aria-label="Motivering för undantag"
            placeholder="Dokumenterad motivering (minst 5 tecken)..."
            value={reason}
            onChange={e => setReason(e.target.value)}
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500"
          />
          <button
            type="submit"
            disabled={submitting || !effectiveObjectId}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs cursor-pointer whitespace-nowrap"
          >
            {submitting ? "Sparar..." : "Registrera undantag"}
          </button>
        </div>
      </form>

      {/* Objektspecifika registrerade undantag */}
      {objectExceptions.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-purple-300 font-mono">
            Aktiva objektspecifika undantag ({objectExceptions.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {objectExceptions.map(exc => {
              const targetNode = nodeMap.get(exc.objectId);
              return (
                <div
                  key={exc.id}
                  className="p-3.5 rounded-xl bg-slate-950 border border-purple-500/35 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-white">
                        {targetNode?.name || exc.objectId}{" "}
                        <span className="text-[10px] font-mono text-slate-400">
                          ({OBJECT_TYPE_LABELS[exc.objectType] || exc.objectType})
                        </span>
                      </div>
                      <div className="text-[11px] text-purple-300 font-mono">{exc.exceptionScope}</div>
                    </div>
                    <button
                      type="button"
                      disabled={revokingId === exc.id}
                      onClick={() => void handleRevoke(exc.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-500/50 text-rose-200 text-[10px] font-bold cursor-pointer shrink-0"
                    >
                      {revokingId === exc.id ? "Återkallar..." : "Återkalla undantag"}
                    </button>
                  </div>
                  <p className="text-slate-300">{exc.reason}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      Registrerat av {exc.registeredBy} ({exc.registeredAt.slice(0, 10)})
                      {exc.reviewBy ? ` · Omprövas ${exc.reviewBy}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToExplorer({
                          type: exc.objectType,
                          q: targetNode?.name || exc.objectId,
                          condition: "notempty"
                        })
                      }
                      className="text-cyan-300 hover:underline font-semibold cursor-pointer"
                    >
                      Öppna i Explorer →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Regelbaserade kända undantag */}
      {report.knownExceptions.length === 0 && objectExceptions.length === 0 ? (
        <div className="text-xs text-slate-500">Inga dokumenterade undantag med avvikelser.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {report.knownExceptions.map(exc => (
            <div
              key={exc.id}
              className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-white">
                  {OBJECT_TYPE_LABELS[exc.objectType] || exc.objectType} · {exc.label} (
                  <code className="text-slate-400">{exc.fieldName}</code>)
                </span>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                  {exc.affectedCount} / {exc.totalEligible}
                </span>
              </div>
              <p className="text-slate-300">{exc.reason}</p>
              <div className="text-[11px] text-slate-500">
                Omfattning: {exc.scopeDescription} · Beslut: {exc.acceptedBy} ({exc.acceptedAt})
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
