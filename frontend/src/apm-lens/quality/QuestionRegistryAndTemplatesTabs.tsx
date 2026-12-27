import { useMemo } from "react";
import type { EAObjectType } from "../apmCoreTypes";
import type { ExplorerDeepLinkFilter } from "../useApmGraph";
import {
  questionStatusBadgeClass,
  type ObjectContractTemplateUi,
  type QuestionDetailResponseUi,
  type QuestionRegistryResponseUi
} from "./qualityTypes";

interface QuestionRegistryTabProps {
  registry: QuestionRegistryResponseUi;
  personaFilter: string;
  onChangePersonaFilter: (val: string) => void;
  themeFilter: string;
  onChangeThemeFilter: (val: string) => void;
  selectedQuestionId: string;
  onSelectQuestionId: (id: string) => void;
  questionDetail: QuestionDetailResponseUi | null;
  onCopyUrl: (text: string, label: string) => void;
  onNavigateTab?: (tab: string) => void;
  onJumpToExplorer: (filter: ExplorerDeepLinkFilter) => void;
}

export function QuestionRegistryTab({
  registry,
  personaFilter,
  onChangePersonaFilter,
  themeFilter,
  onChangeThemeFilter,
  selectedQuestionId,
  onSelectQuestionId,
  questionDetail,
  onCopyUrl,
  onNavigateTab,
  onJumpToExplorer
}: QuestionRegistryTabProps) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-2xl bg-slate-900 border border-emerald-500/40">
          <div className="text-[10px] uppercase text-emerald-400 font-bold">Besvaras (&ge;50%)</div>
          <div className="text-2xl font-black text-emerald-300 font-mono mt-0.5">
            {registry.besvarasCount}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-slate-900 border border-sky-500/40">
          <div className="text-[10px] uppercase text-sky-400 font-bold">Delvis (&lt;50%)</div>
          <div className="text-2xl font-black text-sky-300 font-mono mt-0.5">
            {registry.delvisCount}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-slate-900 border border-rose-500/40">
          <div className="text-[10px] uppercase text-rose-400 font-bold">Blockerad (0%)</div>
          <div className="text-2xl font-black text-rose-300 font-mono mt-0.5">
            {registry.blockeradCount}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-slate-900 border border-amber-500/40">
          <div className="text-[10px] uppercase text-amber-400 font-bold">Inte byggd</div>
          <div className="text-2xl font-black text-amber-300 font-mono mt-0.5">
            {registry.inteByggdCount}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-700">
          <div className="text-[10px] uppercase text-slate-400 font-bold">Utanför modellen</div>
          <div className="text-2xl font-black text-slate-300 font-mono mt-0.5">
            {registry.utanforModellenCount}
          </div>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-wrap items-center gap-3 text-xs">
        <span className="font-bold text-slate-400">Filtrera Persona:</span>
        <select
          aria-label="Filtrera Persona"
          value={personaFilter}
          onChange={e => onChangePersonaFilter(e.target.value)}
          className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-bold"
        >
          <option value="ALL">Alla Personas (A1–A8)</option>
          {registry.personas.map(p => (
            <option key={p.id} value={p.id}>
              {p.id} — {p.name}
            </option>
          ))}
        </select>

        <span className="font-bold text-slate-400">Tema:</span>
        <select
          aria-label="Filtrera Tema"
          value={themeFilter}
          onChange={e => onChangeThemeFilter(e.target.value)}
          className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-bold"
        >
          <option value="ALL">Alla Frågeteman (T1–T8)</option>
          {registry.themes.map(t => (
            <option key={t.id} value={t.id}>
              {t.id}: {t.name}
            </option>
          ))}
        </select>
      </div>

      {questionDetail && (
        <div className="p-5 rounded-2xl bg-slate-900 border border-emerald-500/60 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono font-bold text-emerald-300">
                {questionDetail.question.id}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${questionStatusBadgeClass(
                  questionDetail.question.status
                )}`}
              >
                {questionDetail.question.status}
              </span>
              {questionDetail.berakning && (
                <span className="font-mono text-[11px] text-sky-300">
                  Beroende: {questionDetail.berakning.objectType}.{questionDetail.berakning.fieldName} (
                  {questionDetail.berakning.coveragePct}% täckning)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {questionDetail.berakning && questionDetail.berakning.missingObjectIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToExplorer({
                      type: questionDetail.berakning!.objectType,
                      field: questionDetail.berakning!.fieldName,
                      condition: "empty"
                    })
                  }
                  className="px-3 py-1 rounded bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/50 text-cyan-200 font-bold cursor-pointer"
                >
                  Visa saknade i Explorer →
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onCopyUrl(
                    window.location.href,
                    `Kopierade delbar frågeadress (?question=${questionDetail.question.id})`
                  )
                }
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
              >
                Kopiera adress
              </button>
              {questionDetail.question.targetTab &&
                onNavigateTab &&
                questionDetail.question.targetTab !== "data_quality" && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(questionDetail.question.targetTab!)}
                    className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    Öppna målvy →
                  </button>
                )}
              <button
                type="button"
                onClick={() => onSelectQuestionId("")}
                className="text-slate-400 hover:text-white font-bold px-2 cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="text-sm font-extrabold text-white">{questionDetail.question.text}</div>
          <p className="text-slate-300">{questionDetail.question.description}</p>
          {questionDetail.question.note && (
            <div className="text-amber-300 font-medium">{questionDetail.question.note}</div>
          )}

          {questionDetail.lasesUppTillsammansMed.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-1">
              <div className="font-bold text-purple-300">
                Frågehävstång — Syskonfrågor som hänger på samma fält (
                {questionDetail.lasesUppTillsammansMed.length} st):
              </div>
              {questionDetail.lasesUppTillsammansMed.map(sib => (
                <div key={sib.id} className="text-slate-300 font-mono text-[11px]">
                  • [{sib.id}] {sib.text} ({sib.status})
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-4">
        {registry.themes.map(t => (
          <div
            key={t.id}
            className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-hidden"
          >
            <div className="px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-xs font-extrabold text-white">
                  {t.id}: {t.name}
                </span>
                <span className="ml-2 text-xs text-slate-400 italic">— "{t.guidingQuestion}"</span>
              </div>
              <span className="text-[10px] font-mono text-slate-400">
                {t.questions.length} frågor
              </span>
            </div>
            <div className="divide-y divide-slate-800/80">
              {t.questions.map(q => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectQuestionId(q.id)}
                  className={`w-full text-left px-5 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-slate-800/30 transition-colors ${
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
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${questionStatusBadgeClass(
                        q.status
                      )}`}
                    >
                      {q.status}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface ContractTemplatesTabProps {
  templates: ObjectContractTemplateUi[];
  selectedObjectType: EAObjectType;
  onSelectObjectType: (objType: EAObjectType) => void;
  onCopyJson: (text: string, label: string) => void;
}

export function ContractTemplatesTab({
  templates,
  selectedObjectType,
  onSelectObjectType,
  onCopyJson
}: ContractTemplatesTabProps) {
  const activeTemplate = useMemo(
    () => templates.find(t => t.objectType === selectedObjectType) || templates[0],
    [templates, selectedObjectType]
  );

  if (!activeTemplate) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
        <div className="text-xs font-extrabold text-white pb-2 border-b border-slate-800">
          Välj Objekttyp (EAObjectType)
        </div>
        {templates.map(t => (
          <button
            key={t.objectType}
            type="button"
            onClick={() => onSelectObjectType(t.objectType)}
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
                onCopyJson(
                  JSON.stringify(activeTemplate.examplePayload, null, 2),
                  `Kopierade JSON-kontraktsmall för ${activeTemplate.objectType}!`
                )
              }
              className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold cursor-pointer"
            >
              Kopiera JSON-exempelpayload
            </button>
          </div>

          <div className="space-y-1 pt-1">
            <div className="font-bold text-slate-300">Kardinalitets- &amp; kopplingsregler:</div>
            {activeTemplate.cardinalityNotes.map((n, idx) => (
              <div key={idx} className="text-slate-400">
                • {n}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
            {activeTemplate.fields.map(f => (
              <div
                key={f.fieldName}
                className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
              >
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
  );
}
