import {
  CAPABILITY_CATEGORY_OPTIONS,
  CAPABILITY_PERSPECTIVE_OPTIONS,
  CRITICALITY_LEVELS,
  STRATEGIC_TYPE_OPTIONS,
  type CapabilityCategory,
  type CapabilityEditorDraft,
  type CapabilityMapNodeDto,
  type CapabilityPerspective,
  type CriticalityLevel,
  type EANode
} from "./capabilityViewTypes";

interface CapabilityFormSectionProps {
  mode: "edit" | "create";
  capability: CapabilityMapNodeDto | null;
  draft: CapabilityEditorDraft;
  eligibleParents: readonly CapabilityMapNodeDto[];
  domainOptions: readonly EANode[];
  personOptions: readonly EANode[];
  busyKey: string | null;
  onChangeDraft: (updater: (prev: CapabilityEditorDraft) => CapabilityEditorDraft) => void;
  onSave: () => Promise<void>;
  onDelete: () => Promise<void>;
}

export function CapabilityFormSection({
  mode,
  capability,
  draft,
  eligibleParents,
  domainOptions,
  personOptions,
  busyKey,
  onChangeDraft,
  onSave,
  onDelete
}: CapabilityFormSectionProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2">
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Förmågenamn</label>
          <input
            type="text"
            aria-label="Förmågenamn"
            value={draft.name}
            onChange={e => onChangeDraft(prev => ({ ...prev, name: e.target.value }))}
            placeholder="T.ex. Realtidsbetalningar"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Domänkod</label>
          <input
            type="text"
            aria-label="Domänkod"
            value={draft.code}
            onChange={e => onChangeDraft(prev => ({ ...prev, code: e.target.value }))}
            placeholder="VF-01 / ITP-01"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
          />
        </div>
      </div>

      <div>
        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Beskrivning</label>
        <textarea
          aria-label="Beskrivning"
          rows={2}
          value={draft.description}
          onChange={e => onChangeDraft(prev => ({ ...prev, description: e.target.value }))}
          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Kartperspektiv (VF / ITP)</label>
          <select
            aria-label="Kartperspektiv"
            value={draft.perspective}
            onChange={e =>
              onChangeDraft(prev => ({ ...prev, perspective: e.target.value as CapabilityPerspective }))
            }
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            {CAPABILITY_PERSPECTIVE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Verksamhetskategori</label>
          <select
            aria-label="Verksamhetskategori"
            value={draft.capabilityCategory}
            onChange={e =>
              onChangeDraft(prev => ({
                ...prev,
                capabilityCategory: e.target.value as CapabilityCategory | ""
              }))
            }
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="">Ej angiven</option>
            {CAPABILITY_CATEGORY_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Föräldraförmåga</label>
          <select
            aria-label="Föräldraförmåga"
            value={draft.parentId}
            onChange={e => onChangeDraft(prev => ({ ...prev, parentId: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="">Ingen (Rotnivå L1)</option>
            {eligibleParents.map(p => (
              <option key={p.id} value={p.id}>
                L{p.level}: {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Produktområde</label>
          <select
            aria-label="Produktområde"
            value={draft.domainId}
            onChange={e => onChangeDraft(prev => ({ ...prev, domainId: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="">Ej angivet</option>
            {domainOptions.map(d => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Strategisk typ</label>
          <select
            aria-label="Strategisk typ"
            value={draft.strategicType}
            onChange={e => onChangeDraft(prev => ({ ...prev, strategicType: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            {STRATEGIC_TYPE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Kritikalitet</label>
          <select
            aria-label="Kritikalitet"
            value={draft.criticality}
            onChange={e => onChangeDraft(prev => ({ ...prev, criticality: e.target.value as CriticalityLevel }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            {CRITICALITY_LEVELS.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">SEK/h avbrott</label>
          <input
            type="number"
            aria-label="Avbrottskostnad SEK/h"
            value={draft.downtimeImpactPerHourSek}
            onChange={e => onChangeDraft(prev => ({ ...prev, downtimeImpactPerHourSek: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          />
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Mognad nu</label>
          <input
            type="number"
            min={1}
            max={5}
            aria-label="Mognad nuläge"
            value={draft.maturityNow}
            onChange={e => onChangeDraft(prev => ({ ...prev, maturityNow: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          />
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Målmognad</label>
          <input
            type="number"
            min={1}
            max={5}
            aria-label="Målmognad"
            value={draft.maturityTarget}
            onChange={e => onChangeDraft(prev => ({ ...prev, maturityTarget: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          />
        </div>
      </div>

      <div>
        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Mognadsmotivering</label>
        <textarea
          aria-label="Mognadsmotivering"
          rows={2}
          value={draft.maturityNote}
          onChange={e => onChangeDraft(prev => ({ ...prev, maturityNote: e.target.value }))}
          placeholder="Vad skapar mognadsgapet och vad krävs för målnivån?"
          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
        />
      </div>

      <div className="grid grid-cols-2 gap-2 items-end">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Förmågeägare (Person)</label>
          <select
            aria-label="Förmågeägare"
            value={draft.businessOwnerPersonId}
            onChange={e => onChangeDraft(prev => ({ ...prev, businessOwnerPersonId: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="">Ej angiven</option>
            {personOptions.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-amber-200 cursor-pointer">
          <input
            type="checkbox"
            aria-label="Utkastförmåga"
            checked={draft.isDraft}
            onChange={e => onChangeDraft(prev => ({ ...prev, isDraft: e.target.checked }))}
            className="rounded border-slate-700 bg-slate-900"
          />
          <span>Utkast (Workshop)</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={busyKey === "save-cap"}
          onClick={() => void onSave()}
          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white"
        >
          {mode === "create" || !capability ? "Skapa förmåga" : "Spara förmåga"}
        </button>

        {mode === "edit" && capability && (
          <button
            type="button"
            disabled={busyKey === "del-cap" || capability.children.length > 0}
            onClick={() => void onDelete()}
            title={
              capability.children.length > 0
                ? "Flytta eller ta bort underförmågor först"
                : "Ta bort förmåga"
            }
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-950 hover:bg-rose-950/70 disabled:opacity-40 text-rose-300 border border-slate-800"
          >
            Ta bort förmåga
          </button>
        )}
      </div>
    </div>
  );
}
