import { useEffect, useState, type FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import {
  OPEN_STUDIO_PAGE_EVENT,
  type StudioJumpPayload
} from "../explorer/ObjectDiagramOccurrencesSection";
import {
  INITIATIVE_STEP_STATUSES,
  type BoardPageOption,
  type InitiativeStepRecord,
  type InitiativeStepStatus
} from "./zone4UiTypes";

interface InitiativeStepsSectionProps {
  initiativeId: string;
  steps: InitiativeStepRecord[];
  headers: Record<string, string>;
  onStepsChanged: () => Promise<void>;
}

export function InitiativeStepsSection({
  initiativeId,
  steps,
  headers,
  onStepsChanged
}: InitiativeStepsSectionProps) {
  const [boardPages, setBoardPages] = useState<BoardPageOption[]>([]);
  const [title, setTitle] = useState("");
  const [sortOrder, setSortOrder] = useState<number>(steps.length + 1);
  const [status, setStatus] = useState<InitiativeStepStatus>("Planerad");
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [eaBoardPageId, setEaBoardPageId] = useState("");
  const [description, setDescription] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadBoards = async () => {
      try {
        const res = await fetch(getApiUrl("/api/boards"), { headers });
        if (!res.ok) return;
        const body = (await res.json()) as { boards?: Array<{ id: string; name: string }> };
        const boardList = Array.isArray(body.boards) ? body.boards : [];
        const loadedPages: BoardPageOption[] = [];
        await Promise.all(
          boardList.map(async board => {
            const detailRes = await fetch(getApiUrl(`/api/boards/${encodeURIComponent(board.id)}`), { headers });
            if (!detailRes.ok) return;
            const detailBody = (await detailRes.json()) as {
              pages?: Array<{ id: string; name: string; architectureState?: string }>;
            };
            for (const p of detailBody.pages || []) {
              loadedPages.push({
                boardId: board.id,
                boardName: board.name,
                pageId: p.id,
                pageName: p.name,
                architectureState: p.architectureState
              });
            }
          })
        );
        if (!cancelled) {
          setBoardPages(loadedPages);
        }
      } catch (err) {
        console.error("[InitiativeStepsSection] Kunde inte hämta EA Studio-flikar:", err);
      }
    };
    void loadBoards();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  const sortedSteps = [...steps].sort((a, b) => a.sortOrder - b.sortOrder);

  const handleCreateStep = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!title.trim()) {
      setErrorMsg("Stegrubrik krävs.");
      return;
    }
    const res = await fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(initiativeId)}/steps`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: title.trim(),
        sortOrder,
        status,
        ...(startDate.trim() ? { startDate: startDate.trim() } : {}),
        ...(targetDate.trim() ? { targetDate: targetDate.trim() } : {}),
        ...(eaBoardPageId ? { eaBoardPageId } : {}),
        ...(description.trim() ? { description: description.trim() } : {})
      })
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setErrorMsg(body.error || `Kunde inte skapa steg (HTTP ${res.status}).`);
      return;
    }
    setTitle("");
    setDescription("");
    setSortOrder(steps.length + 2);
    await onStepsChanged();
  };

  const handleChangeStepStatus = async (step: InitiativeStepRecord, nextStatus: InitiativeStepStatus) => {
    setErrorMsg(null);
    const res = await fetch(
      getApiUrl(`/api/initiatives/${encodeURIComponent(initiativeId)}/steps/${encodeURIComponent(step.id)}`),
      {
        method: "PUT",
        headers,
        body: JSON.stringify({
          ...step,
          status: nextStatus
        })
      }
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setErrorMsg(body.error || "Kunde inte uppdatera stegstatus.");
      return;
    }
    await onStepsChanged();
  };

  const handleDeleteStep = async (stepId: string) => {
    setErrorMsg(null);
    const res = await fetch(
      getApiUrl(`/api/initiatives/${encodeURIComponent(initiativeId)}/steps/${encodeURIComponent(stepId)}`),
      { method: "DELETE", headers }
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setErrorMsg(body.error || "Kunde inte ta bort initiativsteg.");
      return;
    }
    await onStepsChanged();
  };

  const handleOpenInStudio = (pageId: string) => {
    const match = boardPages.find(bp => bp.pageId === pageId);
    const payload: StudioJumpPayload = {
      boardId: match?.boardId || boardPages[0]?.boardId || "board-default",
      pageId
    };
    window.dispatchEvent(new CustomEvent<StudioJumpPayload>(OPEN_STUDIO_PAGE_EVENT, { detail: payload }));
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div>
          <h3 className="text-sm font-bold text-white">Initiativsteg &amp; Omställningsetapper ({sortedSteps.length})</h3>
          <p className="text-[11px] text-slate-400">
            Etapper med valfria datumintervall som styr Hotspot-överlapp och kan länkas direkt till en flik i EA Studio.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200"
        >
          ⚠ {errorMsg}
        </div>
      )}

      {sortedSteps.length === 0 ? (
        <p className="text-[11px] text-slate-500 italic">Inga etappsteg registrerade ännu.</p>
      ) : (
        <div className="space-y-2">
          {sortedSteps.map(step => {
            const pageMeta = step.eaBoardPageId ? boardPages.find(bp => bp.pageId === step.eaBoardPageId) : undefined;
            return (
              <div
                key={step.id}
                className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px] font-bold">
                      #{step.sortOrder}
                    </span>
                    <span className="font-bold text-white">{step.title}</span>
                    {(step.startDate || step.targetDate) && (
                      <span className="text-[10px] font-mono text-amber-300">
                        {step.startDate || "?"} – {step.targetDate || "?"}
                      </span>
                    )}
                    {step.eaBoardPageId && (
                      <span className="px-2 py-0.5 rounded bg-purple-950/80 border border-purple-500/40 text-purple-200 text-[10px] font-mono">
                        EA-flik: {pageMeta ? pageMeta.pageName : step.eaBoardPageId}
                      </span>
                    )}
                  </div>
                  {step.description && <p className="text-[11px] text-slate-400">{step.description}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label={`Status för steg ${step.title}`}
                    value={step.status}
                    onChange={e => void handleChangeStepStatus(step, e.target.value as InitiativeStepStatus)}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-white font-bold"
                  >
                    {INITIATIVE_STEP_STATUSES.map(st => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>

                  {step.eaBoardPageId && (
                    <button
                      type="button"
                      onClick={() => handleOpenInStudio(step.eaBoardPageId || "")}
                      className="px-2.5 py-1 rounded bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      🧭 Öppna i EA Studio
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`Ta bort steg ${step.title}`}
                    onClick={() => void handleDeleteStep(step.id)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-200 text-[11px] cursor-pointer"
                  >
                    Ta bort
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={e => void handleCreateStep(e)} className="grid grid-cols-1 md:grid-cols-6 gap-2 pt-3 border-t border-slate-800">
        <input
          type="number"
          aria-label="Stegordning"
          min={1}
          value={sortOrder}
          onChange={e => setSortOrder(Number(e.target.value) || 1)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
        />
        <input
          type="text"
          aria-label="Stegrubrik"
          placeholder="Ny etapp/stegrubrik..."
          value={title}
          onChange={e => setTitle(e.target.value)}
          className="md:col-span-2 bg-slate-950 border border-slate-800 rounded p-2 text-white"
        />
        <input
          type="text"
          aria-label="Startdatum"
          placeholder="Start (YYYY-MM-DD / YYYY-Q#)"
          value={startDate}
          onChange={e => setStartDate(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
        />
        <input
          type="text"
          aria-label="Måldatum"
          placeholder="Slut (YYYY-MM-DD / YYYY-Q#)"
          value={targetDate}
          onChange={e => setTargetDate(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
        />
        <select
          aria-label="EA Studio omställningsflik"
          value={eaBoardPageId}
          onChange={e => setEaBoardPageId(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
        >
          <option value="">Ingen EA-flik länkad</option>
          {boardPages.map(bp => (
            <option key={bp.pageId} value={bp.pageId}>
              {bp.boardName}: {bp.pageName}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="Stegbeskrivning"
          placeholder="Beskrivning (valfri)..."
          value={description}
          onChange={e => setDescription(e.target.value)}
          className="md:col-span-4 bg-slate-950 border border-slate-800 rounded p-2 text-white"
        />
        <select
          aria-label="Ny stegstatus"
          value={status}
          onChange={e => setStatus(e.target.value as InitiativeStepStatus)}
          className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
        >
          {INITIATIVE_STEP_STATUSES.map(st => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="bg-purple-600 hover:bg-purple-500 text-white font-bold rounded p-2 cursor-pointer"
        >
          + Lägg till steg
        </button>
      </form>
    </div>
  );
}
