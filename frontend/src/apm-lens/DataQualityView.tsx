import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiUrl } from "./apiClient";
import type { EAObjectType } from "./apmCoreTypes";
import type { DataQualityReportDto } from "./sharedDtoTypes";
import { useApmGraph, type ExplorerDeepLinkFilter } from "./useApmGraph";
import { KnownGapsDashboardTab } from "./quality/KnownGapsDashboardTab";
import { QualityExceptionsPanel } from "./quality/QualityExceptionsPanel";
import { TrustAndCoverageSection } from "./quality/TrustAndCoverageSection";
import {
  ContractTemplatesTab,
  QuestionRegistryTab
} from "./quality/QuestionRegistryAndTemplatesTabs";
import type {
  ObjectContractTemplateUi,
  QuestionDetailResponseUi,
  QuestionRegistryResponseUi
} from "./quality/qualityTypes";

type QualitySubTab = "gaps" | "questions" | "templates";

export function DataQualityView({
  onNavigateTab
}: {
  onNavigateTab?: (tab: string) => void;
}) {
  const { nodes, openInExplorer } = useApmGraph();

  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("question") || "";
  });
  const [subTab, setSubTab] = useState<QualitySubTab>(() => {
    if (typeof window === "undefined") return "gaps";
    return new URLSearchParams(window.location.search).get("question") ? "questions" : "gaps";
  });

  const [registry, setRegistry] = useState<QuestionRegistryResponseUi | null>(null);
  const [qualityReport, setQualityReport] = useState<DataQualityReportDto | null>(null);
  const [templates, setTemplates] = useState<ObjectContractTemplateUi[]>([]);
  const [selectedObjectType, setSelectedObjectType] = useState<EAObjectType>("Applikation");
  const [personaFilter, setPersonaFilter] = useState<string>("ALL");
  const [themeFilter, setThemeFilter] = useState<string>("ALL");
  const [questionDetail, setQuestionDetail] = useState<QuestionDetailResponseUi | null>(null);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const headers = useMemo(() => {
    const token = localStorage.getItem("labb_token") || "";
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };
  }, []);

  const loadAll = useCallback(async () => {
    setErrorMsg(null);
    try {
      const qParams = new URLSearchParams();
      if (personaFilter !== "ALL") qParams.set("persona", personaFilter);
      if (themeFilter !== "ALL") qParams.set("themeId", themeFilter);

      const [qRes, dqRes, tplRes] = await Promise.all([
        fetch(getApiUrl(`/api/questions?${qParams.toString()}`), { headers }),
        fetch(getApiUrl("/api/data-quality"), { headers }),
        fetch(getApiUrl("/api/data-quality/templates"), { headers })
      ]);
      if (qRes.ok) {
        setRegistry((await qRes.json()) as QuestionRegistryResponseUi);
      }
      if (dqRes.ok) {
        setQualityReport((await dqRes.json()) as DataQualityReportDto);
      } else {
        setErrorMsg("Kunde inte ladda datakvalitetsrapporten.");
      }
      if (tplRes.ok) {
        const d = (await tplRes.json()) as { templates?: ObjectContractTemplateUi[] };
        setTemplates(d.templates || []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid hämtning av datakvalitet.");
    }
  }, [personaFilter, themeFilter, headers]);

  const loadQuestionDetail = useCallback(
    async (qId: string) => {
      if (!qId) {
        setQuestionDetail(null);
        return;
      }
      try {
        const res = await fetch(getApiUrl(`/api/questions/${encodeURIComponent(qId)}`), { headers });
        if (res.ok) {
          setQuestionDetail((await res.json()) as QuestionDetailResponseUi);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Kunde inte hämta frågedetalj.");
      }
    },
    [headers]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadQuestionDetail(selectedQuestionId);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (selectedQuestionId) {
      url.searchParams.set("question", selectedQuestionId);
    } else {
      url.searchParams.delete("question");
    }
    window.history.replaceState({}, "", url.toString());
  }, [selectedQuestionId, loadQuestionDetail]);

  const handleCopyJson = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedMsg(label);
    setTimeout(() => setCopiedMsg(null), 2500);
  };

  const handleInspectQuestion = (qId: string) => {
    setSelectedQuestionId(qId);
    setSubTab("questions");
  };

  const handleJumpToExplorer = useCallback(
    (filter: ExplorerDeepLinkFilter) => {
      openInExplorer(filter);
    },
    [openInExplorer]
  );

  const activeGapsCount = qualityReport?.priorityActions.length ?? 0;

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-400 font-mono">
            Kända Brister, Tillit &amp; Question Readiness (#320, #322)
          </span>
          <h2 className="text-xl font-extrabold text-white mt-0.5">
            Kända Brister &amp; Datakvalitet
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Ärlig bristmätning uppdelad på Kontraktsbrott, Beslutsunderlag, Tillit, Intetsägande och Kända undantag — med 1-klickshopp till Objekt-Explorer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab("gaps")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "gaps"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            Kända Brister &amp; Datakvalitet
            {activeGapsCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-[10px] font-mono">
                {activeGapsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab("questions")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "questions"
                ? "bg-emerald-950/90 text-emerald-200 border border-emerald-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            Frågeregister (T1–T8)
          </button>
          <button
            type="button"
            onClick={() => setSubTab("templates")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "templates"
                ? "bg-sky-950/90 text-sky-200 border border-sky-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            JSON-Kontraktsmallar (A7-02)
          </button>
        </div>
      </div>

      {copiedMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-200 text-xs font-bold">
          ✓ {copiedMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {subTab === "gaps" && qualityReport && (
        <div className="space-y-6">
          <KnownGapsDashboardTab
            report={qualityReport}
            onInspectQuestion={handleInspectQuestion}
            onJumpToExplorer={handleJumpToExplorer}
          />
          <TrustAndCoverageSection
            report={qualityReport}
            onJumpToExplorer={handleJumpToExplorer}
          />
          <QualityExceptionsPanel
            report={qualityReport}
            nodes={nodes}
            onJumpToExplorer={handleJumpToExplorer}
            onReload={loadAll}
          />
        </div>
      )}

      {subTab === "questions" && registry && (
        <QuestionRegistryTab
          registry={registry}
          personaFilter={personaFilter}
          onChangePersonaFilter={setPersonaFilter}
          themeFilter={themeFilter}
          onChangeThemeFilter={setThemeFilter}
          selectedQuestionId={selectedQuestionId}
          onSelectQuestionId={setSelectedQuestionId}
          questionDetail={questionDetail}
          onCopyUrl={handleCopyJson}
          onNavigateTab={onNavigateTab}
          onJumpToExplorer={handleJumpToExplorer}
        />
      )}

      {subTab === "templates" && (
        <ContractTemplatesTab
          templates={templates}
          selectedObjectType={selectedObjectType}
          onSelectObjectType={setSelectedObjectType}
          onCopyJson={handleCopyJson}
        />
      )}
    </div>
  );
}
