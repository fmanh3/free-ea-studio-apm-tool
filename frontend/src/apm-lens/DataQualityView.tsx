import { useState, useEffect, useCallback, useMemo } from "react";

const getApiUrl = (path: string) => {
  const isDev = window.location.hostname === "localhost" && window.location.port !== "8080";
  return `${isDev ? "http://localhost:8080" : ""}${path}`;
};

type QualitySubTab = "questions" | "leverage" | "templates";

function statusBadge(status: string): string {
  switch (status) {
    case "Besvaras":
      return "bg-emerald-950/90 text-emerald-300 border-emerald-500/70";
    case "Delvis":
      return "bg-sky-950/90 text-sky-300 border-sky-500/60";
    case "Blockerad":
      return "bg-rose-950/90 text-rose-300 border-rose-500/70";
    case "Inte byggd":
      return "bg-amber-950/80 text-amber-300 border-amber-500/60";
    default:
      return "bg-slate-900 text-slate-400 border-slate-700";
  }
}

export function DataQualityView({
  nodes = [],
  onNavigateTab,
  onGraphUpdated
}: {
  nodes?: any[];
  onNavigateTab?: (tab: string) => void;
  onGraphUpdated?: () => void;
}) {
  const [subTab, setSubTab] = useState<QualitySubTab>("questions");
  const [registry, setRegistry] = useState<any | null>(null);
  const [qualityReport, setQualityReport] = useState<any | null>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [selectedObjectType, setSelectedObjectType] = useState<string>("Applikation");
  const [personaFilter, setPersonaFilter] = useState<string>("ALL");
  const [themeFilter, setThemeFilter] = useState<string>("ALL");
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("question") || "";
  });
  const [questionDetail, setQuestionDetail] = useState<any | null>(null);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [quickFillBusy, setQuickFillBusy] = useState<string | null>(null);

  const headers = useMemo(() => {
    const token = localStorage.getItem("labb_token") || "";
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };
  }, []);

  const loadAll = useCallback(async () => {
    const qParams = new URLSearchParams();
    if (personaFilter !== "ALL") qParams.set("persona", personaFilter);
    if (themeFilter !== "ALL") qParams.set("themeId", themeFilter);

    const [qRes, dqRes, tplRes] = await Promise.all([
      fetch(getApiUrl(`/api/questions?${qParams.toString()}`), { headers }),
      fetch(getApiUrl("/api/data-quality"), { headers }),
      fetch(getApiUrl("/api/data-quality/templates"), { headers })
    ]);
    if (qRes.ok) setRegistry(await qRes.json());
    if (dqRes.ok) setQualityReport(await dqRes.json());
    if (tplRes.ok) {
      const d = await tplRes.json();
      setTemplates(d.templates || []);
    }
  }, [personaFilter, themeFilter, headers]);

  const loadQuestionDetail = useCallback(
    async (qId: string) => {
      if (!qId) {
        setQuestionDetail(null);
        return;
      }
      const res = await fetch(getApiUrl(`/api/questions/${encodeURIComponent(qId)}`), { headers });
      if (res.ok) {
        setQuestionDetail(await res.json());
      }
    },
    [headers]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    loadQuestionDetail(selectedQuestionId);
    const url = new URL(window.location.href);
    if (selectedQuestionId) {
      url.searchParams.set("question", selectedQuestionId);
    } else {
      url.searchParams.delete("question");
    }
    window.history.replaceState({}, "", url.toString());
  }, [selectedQuestionId, loadQuestionDetail]);

  const handleQuickEnrichField = async (actionRow: any) => {
    const targetIds: string[] = (actionRow.missingObjectIds || []).slice(
      0,
      Math.max(1, actionRow.objectsNeededFor50Pct || 1)
    );
    if (targetIds.length === 0) return;

    const key = `${actionRow.objectType}:${actionRow.fieldName}`;
    setQuickFillBusy(key);
    try {
      for (const objId of targetIds) {
        const existing = nodes.find(n => n.id === objId);
        if (!existing) continue;
        let sampleValue: any = "Verifierad";
        if (actionRow.fieldName === "decommissionTargetYear") sampleValue = "2028";
        else if (actionRow.fieldName === "sbomArtifactUrl") {
          sampleValue = `https://artifacts.corp.se/sbom/${objId}.cdx.json`;
        } else if (actionRow.fieldName === "domainId") sampleValue = "dom-1";
        else if (actionRow.fieldName === "accessOwnerTeamId") sampleValue = "team-5";

        await fetch(getApiUrl("/api/graph/nodes"), {
          method: "POST",
          headers,
          body: JSON.stringify({ ...existing, [actionRow.fieldName]: sampleValue })
        });
      }
      await loadAll();
      if (selectedQuestionId) await loadQuestionDetail(selectedQuestionId);
      onGraphUpdated?.();
    } finally {
      setQuickFillBusy(null);
    }
  };

  const activeTemplate = useMemo(
    () => templates.find(t => t.objectType === selectedObjectType) || templates[0],
    [templates, selectedObjectType]
  );

  const handleCopyJson = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedMsg(label);
    setTimeout(() => setCopiedMsg(null), 2500);
  };

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-400 font-mono">
            Question Readiness Registry &amp; Data Quality Leverage (#108, #115, #116)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2 mt-0.5">
            <span>📋</span>
            <span>Levande Frågeregister, Datakontrakt &amp; Frågehävstång</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Frågestatus beräknas i realtid mot &ge; 50 % fälttäckning och rangordnar exakt vilken datainsats som låser upp flest blockerade frågor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab("questions")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "questions"
                ? "bg-emerald-950/90 text-emerald-200 border border-emerald-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            🧭 1. Frågeregister (T1–T8)
          </button>
          <button
            type="button"
            onClick={() => setSubTab("leverage")}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
              subTab === "leverage"
                ? "bg-purple-950/90 text-purple-200 border border-purple-500/70"
                : "text-slate-400 hover:text-white border border-transparent"
            }`}
          >
            ⚡ 2. Frågehävstång &amp; Kontrakt
            {qualityReport?.highLeverageFieldsCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/50 text-[10px] font-mono">
                {qualityReport.highLeverageFieldsCount}
              </span>
            )}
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
            📐 3. JSON-Kontraktsmallar (A7-02)
          </button>
        </div>
      </div>

      {copiedMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-200 text-xs font-bold">
          ✓ {copiedMsg}
        </div>
      )}

      {/* SUBTAB 1: QUESTION REGISTRY */}
      {subTab === "questions" && registry && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-emerald-500/40">
              <div className="text-[10px] uppercase text-emerald-400 font-bold">Besvaras (&ge;50%)</div>
              <div className="text-2xl font-black text-emerald-300 font-mono mt-0.5">{registry.besvarasCount}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-sky-500/40">
              <div className="text-[10px] uppercase text-sky-400 font-bold">Delvis (&lt;50%)</div>
              <div className="text-2xl font-black text-sky-300 font-mono mt-0.5">{registry.delvisCount}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-rose-500/40">
              <div className="text-[10px] uppercase text-rose-400 font-bold">Blockerad (0%)</div>
              <div className="text-2xl font-black text-rose-300 font-mono mt-0.5">{registry.blockeradCount}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-amber-500/40">
              <div className="text-[10px] uppercase text-amber-400 font-bold">Inte byggd</div>
              <div className="text-2xl font-black text-amber-300 font-mono mt-0.5">{registry.inteByggdCount}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-700">
              <div className="text-[10px] uppercase text-slate-400 font-bold">Utanför modellen</div>
              <div className="text-2xl font-black text-slate-300 font-mono mt-0.5">{registry.utanforModellenCount}</div>
            </div>
          </div>

          {/* Persona & Theme Filters */}
          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-slate-400">Filtrera Persona:</span>
            <select
              value={personaFilter}
              onChange={e => setPersonaFilter(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-bold"
            >
              <option value="ALL">Alla Personas (A1–A8)</option>
              {(registry.personas || []).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.id} — {p.name}
                </option>
              ))}
            </select>

            <span className="font-bold text-slate-400">Tema:</span>
            <select
              value={themeFilter}
              onChange={e => setThemeFilter(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-bold"
            >
              <option value="ALL">Alla Frågeteman (T1–T8)</option>
              {(registry.themes || []).map((t: any) => (
                <option key={t.id} value={t.id}>
                  {t.id}: {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* Selected Question Detail Card (?question=...) */}
          {questionDetail && (
            <div className="p-5 rounded-2xl bg-slate-900 border border-emerald-500/60 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono font-bold text-emerald-300">
                    {questionDetail.question.id}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${statusBadge(questionDetail.question.status)}`}>
                    {questionDetail.question.status}
                  </span>
                  {questionDetail.berakning && (
                    <span className="font-mono text-[11px] text-sky-300">
                      Beroende: {questionDetail.berakning.objectType}.{questionDetail.berakning.fieldName} (
                      {questionDetail.berakning.coveragePct}% täckning)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyJson(window.location.href, `Kopierade delbar frågeadress (?question=${questionDetail.question.id})`)
                    }
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
                  >
                    🔗 Kopiera adress
                  </button>
                  {questionDetail.question.targetTab && onNavigateTab && questionDetail.question.targetTab !== "data_quality" && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(questionDetail.question.targetTab)}
                      className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                    >
                      Öppna målvy →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedQuestionId("")}
                    className="text-slate-400 hover:text-white font-bold px-2 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="text-sm font-extrabold text-white">{questionDetail.question.text}</div>
              <p className="text-slate-300">{questionDetail.question.description}</p>
              {questionDetail.question.note && (
                <div className="text-amber-300 font-medium">💡 {questionDetail.question.note}</div>
              )}

              {(questionDetail.lasesUppTillsammansMed || []).length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-1">
                  <div className="font-bold text-purple-300">
                    ⚡ Frågehävstång — Syskonfrågor som hänger på samma fält ({questionDetail.lasesUppTillsammansMed.length} st):
                  </div>
                  {questionDetail.lasesUppTillsammansMed.map((sib: any) => (
                    <div key={sib.id} className="text-slate-300 font-mono text-[11px]">
                      • [{sib.id}] {sib.text} ({sib.status})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Themes & Questions */}
          <div className="space-y-4">
            {(registry.themes || []).map((t: any) => (
              <div key={t.id} className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-hidden">
                <div className="px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-extrabold text-white">
                      {t.id}: {t.name}
                    </span>
                    <span className="ml-2 text-xs text-slate-400 italic">— "{t.guidingQuestion}"</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">{t.questions.length} frågor</span>
                </div>
                <div className="divide-y divide-slate-800/80">
                  {t.questions.map((q: any) => (
                    <div
                      key={q.id}
                      onClick={() => setSelectedQuestionId(q.id)}
                      className={`px-5 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-slate-800/30 transition-colors ${
                        selectedQuestionId === q.id ? "bg-emerald-950/20" : ""
                      }`}
                    >
                      <div className="space-y-1 max-w-3xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-purple-300">{q.id}</span>
                          <span className="text-xs font-bold text-white">{q.text}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">{q.note || q.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {q.coveragePct !== null && (
                          <span className="text-[10px] font-mono text-slate-300 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                            Täckning: {q.coveragePct}%
                          </span>
                        )}
                        <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${statusBadge(q.status)}`}>
                          {q.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 2: DATA QUALITY & QUESTION LEVERAGE */}
      {subTab === "leverage" && qualityReport && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800">
              <h3 className="text-sm font-extrabold text-white">
                Åtgärdslista sorterad efter Frågehävstång (FragorSomBeror)
              </h3>
              <p className="text-xs text-slate-400">
                Visar exakt vilka fältinsatser som låser upp flest blockerade eller svaga frågor när täckningen når &ge; 50 %.
              </p>
            </div>

            <div className="divide-y divide-slate-800">
              {(qualityReport.leverageActionList || []).map((row: any) => {
                const key = `${row.objectType}:${row.fieldName}`;
                return (
                  <div key={key} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-500/50 font-mono font-bold">
                          {row.objectType}.{row.fieldName}
                        </span>
                        <span className="font-bold text-white">{row.label}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[10px] text-sky-300">
                          {row.filledValid}/{row.totalEligible} ({row.coveragePct}%)
                        </span>
                        <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50 font-mono text-[10px] font-bold">
                          {row.category}
                        </span>
                      </div>

                      {row.unlockedQuestionsCount > 0 && (
                        <div className="text-emerald-300 font-bold">
                          ⚡ Låser upp {row.unlockedQuestionsCount} fråga/frågor vid &ge;50 % (behöver {row.objectsNeededFor50Pct} objekt till):{" "}
                          <span className="font-normal text-slate-300">
                            {row.unlockedQuestions.map((u: any) => u.id).join(", ")}
                          </span>
                        </div>
                      )}

                      {row.missingObjectNames?.length > 0 && (
                        <div className="text-[11px] text-slate-400">
                          Saknas på: {row.missingObjectNames.slice(0, 5).join(", ")}
                        </div>
                      )}
                    </div>

                    {row.missingObjectIds?.length > 0 && (
                      <button
                        type="button"
                        disabled={quickFillBusy === key}
                        onClick={() => handleQuickEnrichField(row)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold text-xs shrink-0 cursor-pointer"
                      >
                        {quickFillBusy === key
                          ? "Uppdaterar..."
                          : `✨ Berika ${Math.max(1, row.objectsNeededFor50Pct)} objekt & lås upp`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Placeholder owner anomalies */}
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
            <div className="font-extrabold text-white">
              Platshållarägardetektering (A1-20) — {(qualityReport.placeholderAnomalies || []).length} fynd
            </div>
            {(qualityReport.placeholderAnomalies || []).length === 0 ? (
              <div className="text-emerald-300">
                ✓ Inga skenägare (t.ex. "TBD", "Okänt" eller platshållarteam) registrerade i beståndet.
              </div>
            ) : (
              (qualityReport.placeholderAnomalies || []).map((a: any, i: number) => (
                <div key={i} className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-500/50 text-rose-200">
                  <strong>{a.objectName}</strong> ({a.fieldName}): {a.reason}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: JSON CONTRACT TEMPLATES (A7-02) */}
      {subTab === "templates" && activeTemplate && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="text-xs font-extrabold text-white pb-2 border-b border-slate-800">
              Välj Objekttyp (EAObjectType)
            </div>
            {templates.map(t => (
              <button
                key={t.objectType}
                type="button"
                onClick={() => setSelectedObjectType(t.objectType)}
                className={`w-full text-left p-2.5 rounded-xl border text-xs transition-all cursor-pointer ${
                  selectedObjectType === t.objectType
                    ? "bg-sky-950/80 border-sky-500/70 text-white font-bold"
                    : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div>{t.displayName}</div>
                <div className="text-[10px] font-mono text-slate-400">{t.zone}</div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-white">{activeTemplate.displayName}</h3>
                  <div className="text-[11px] text-sky-300 font-mono">{activeTemplate.zone}</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyJson(
                      JSON.stringify(activeTemplate.examplePayload, null, 2),
                      `Kopierade JSON-kontraktsmall för ${activeTemplate.objectType}!`
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold cursor-pointer"
                >
                  📋 Kopiera JSON-exempelpayload
                </button>
              </div>

              <div className="space-y-1 pt-1">
                <div className="font-bold text-slate-300">Kardinalitets- &amp; kopplingsregler (A7-04):</div>
                {(activeTemplate.cardinalityNotes || []).map((n: string, idx: number) => (
                  <div key={idx} className="text-slate-400">
                    • {n}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                {(activeTemplate.fields || []).map((f: any) => (
                  <div key={f.fieldName} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-white">{f.fieldName}</span> —{" "}
                      <span className="text-slate-300">{f.label}</span>
                      <div className="text-[10px] text-slate-400">{f.description}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                        f.isMust
                          ? "bg-rose-950 text-rose-300 border border-rose-500/50"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {f.isMust ? "MUST" : "SHOULD"}
                    </span>
                  </div>
                ))}
              </div>

              <pre className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                {JSON.stringify(activeTemplate.examplePayload, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
