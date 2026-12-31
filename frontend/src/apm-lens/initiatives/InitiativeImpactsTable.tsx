import { useMemo, useState, type FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import {
  CHANGE_CATEGORIES,
  type ChangeCategory,
  type EnrichedInitiativeDetail,
  type GraphNodeSummary,
  type ImpactChangeType
} from "./zone4UiTypes";

interface InitiativeImpactsTableProps {
  initiativeId: string;
  detail: EnrichedInitiativeDetail;
  nodes: GraphNodeSummary[];
  headers: Record<string, string>;
  onImpactsChanged: () => Promise<void>;
}

export function InitiativeImpactsTable({
  initiativeId,
  detail,
  nodes,
  headers,
  onImpactsChanged
}: InitiativeImpactsTableProps) {
  const [newImpObjId, setNewImpObjId] = useState("");
  const [newImpType, setNewImpType] = useState<ImpactChangeType>("Förändras");
  const [selectedCategories, setSelectedCategories] = useState<ChangeCategory[]>(["Integration"]);
  const [selectedStepId, setSelectedStepId] = useState("");
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [selectedInfoId, setSelectedInfoId] = useState("");
  const [newImpRationale, setNewImpRationale] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const infoNodes = useMemo(() => nodes.filter(n => n.type === "Information"), [nodes]);
  const nodeNameById = useMemo(() => new Map(nodes.map(n => [n.id, n.name])), [nodes]);
  const stepById = useMemo(() => new Map((detail.steps || []).map(s => [s.id, s])), [detail.steps]);
  const optionById = useMemo(() => new Map((detail.options || []).map(o => [o.id, o])), [detail.options]);

  const hasMastershipCategory = selectedCategories.includes("Masterskap");

  const toggleCategory = (cat: ChangeCategory) => {
    setSelectedCategories(prev =>
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    );
    setValidationError(null);
  };

  const handleAddImpact = async (e: FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!newImpObjId) {
      setValidationError("Välj ett påverkat objekt i grafen.");
      return;
    }
    if (hasMastershipCategory && !selectedInfoId) {
      setValidationError("Välj vilket Informationsobjekt som berörs när förändringsslaget Masterskap är valt.");
      return;
    }
    const obj = nodes.find(n => n.id === newImpObjId);
    if (!obj) return;

    const res = await fetch(getApiUrl(`/api/initiatives/${encodeURIComponent(initiativeId)}/impacts`), {
      method: "POST",
      headers,
      body: JSON.stringify({
        objectId: obj.id,
        objectName: obj.name,
        objectType: obj.type,
        changeType: newImpType,
        changeCategories: selectedCategories,
        ...(selectedStepId ? { stepId: selectedStepId } : {}),
        ...(selectedOptionId ? { optionIds: [selectedOptionId] } : {}),
        ...(hasMastershipCategory ? { hasMastershipChange: true, informationId: selectedInfoId } : {}),
        rationale: newImpRationale.trim() || "Registrerad via Initiativ-hubben"
      })
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setValidationError(body.error || `Kunde inte registrera påverkan (HTTP ${res.status}).`);
      return;
    }
    setNewImpObjId("");
    setSelectedInfoId("");
    setNewImpRationale("");
    await onImpactsChanged();
  };

  return (
    <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex justify-between items-center border-b border-slate-800 pb-2">
        <h3 className="text-sm font-bold text-white">Påverkansrader ({detail.impacts?.length || 0} objekt)</h3>
        <span className="text-[10px] font-mono text-slate-400">Dynamiskt läge: Gäller / Villkorad / Bortvald</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-slate-500 uppercase text-[10px]">
              <th className="py-2 px-2">Objekt</th>
              <th className="py-2 px-2">Förändring</th>
              <th className="py-2 px-2">Förändringsslag &amp; Steg</th>
              <th className="py-2 px-2">Läge</th>
              <th className="py-2 px-2">Motivering</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/50">
            {(detail.impacts || []).map(imp => {
              const step = imp.stepId ? stepById.get(imp.stepId) : undefined;
              const optNames = (imp.optionIds || (imp.optionId ? [imp.optionId] : [])).map(
                oid => optionById.get(oid)?.name || oid
              );
              const infoName = imp.informationId ? nodeNameById.get(imp.informationId) || imp.informationId : undefined;
              return (
                <tr key={imp.id} className={imp.lage === "Bortvald" ? "opacity-45" : ""}>
                  <td className="py-2.5 px-2">
                    <div className="font-bold text-white">{imp.objectName}</div>
                    <div className="text-[10px] text-slate-500 font-mono">{imp.objectType}</div>
                  </td>
                  <td className="py-2.5 px-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        imp.changeType === "Avvecklas"
                          ? "bg-rose-950 text-rose-300 border-rose-500/40"
                          : imp.changeType === "Införs"
                            ? "bg-emerald-950 text-emerald-300 border-emerald-500/40"
                            : imp.changeType === "Ej påverkad"
                              ? "bg-slate-800 text-slate-400 border-slate-700"
                              : "bg-amber-950 text-amber-300 border-amber-500/40"
                      }`}
                    >
                      {imp.changeType}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-[10px] text-slate-300 space-y-1">
                    <div className="font-mono">{(imp.changeCategories || []).join(", ") || "—"}</div>
                    {step && (
                      <div className="inline-block px-1.5 py-0.5 rounded bg-purple-950/70 border border-purple-500/30 text-purple-200 font-mono">
                        Steg: {step.title}
                      </div>
                    )}
                    {optNames.length > 0 && (
                      <div className="text-sky-300 font-mono">Alt: {optNames.join(", ")}</div>
                    )}
                    {infoName && (
                      <div className="inline-block px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-200 font-mono">
                        Masterskap: {infoName}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        imp.lage === "Gäller"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : imp.lage === "Villkorad"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-slate-800 text-slate-500 line-through"
                      }`}
                    >
                      {imp.lage || "Gäller"}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-[11px] text-slate-400">{imp.rationale || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {validationError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200"
        >
          ⚠ {validationError}
        </div>
      )}

      <form onSubmit={e => void handleAddImpact(e)} className="pt-3 border-t border-slate-800 space-y-2.5 text-xs">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <select
            aria-label="Påverkat objekt"
            value={newImpObjId}
            onChange={e => {
              setNewImpObjId(e.target.value);
              setValidationError(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
          >
            <option value="">-- Välj objekt i grafen --</option>
            {nodes.map(n => (
              <option key={n.id} value={n.id}>
                {n.name} ({n.type})
              </option>
            ))}
          </select>

          <select
            aria-label="Förändringstyp"
            value={newImpType}
            onChange={e => setNewImpType(e.target.value as ImpactChangeType)}
            className="bg-slate-950 border border-slate-800 rounded p-2 text-white"
          >
            <option value="Förändras">Förändras</option>
            <option value="Införs">Införs</option>
            <option value="Avvecklas">Avvecklas</option>
            <option value="Tar över">Tar över</option>
            <option value="Ej påverkad">Ej påverkad (Avgränsad)</option>
          </select>

          <select
            aria-label="Kopplat initiativsteg"
            value={selectedStepId}
            onChange={e => setSelectedStepId(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded p-2 text-purple-200"
          >
            <option value="">-- Kopplat steg (valfritt) --</option>
            {(detail.steps || []).map(st => (
              <option key={st.id} value={st.id}>
                #{st.sortOrder} {st.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Villkorad mot alternativ"
            value={selectedOptionId}
            onChange={e => setSelectedOptionId(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded p-2 text-sky-200"
          >
            <option value="">Ovillkorad (Alla alternativ)</option>
            {(detail.options || []).map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">Förändringsslag:</span>
          {CHANGE_CATEGORIES.map(cat => {
            const checked = selectedCategories.includes(cat);
            return (
              <label
                key={cat}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] cursor-pointer ${
                  checked
                    ? "bg-purple-950/70 border-purple-500 text-purple-200 font-bold"
                    : "bg-slate-950 border-slate-800 text-slate-400"
                }`}
              >
                <input
                  type="checkbox"
                  aria-label={`Förändringsslag ${cat}`}
                  checked={checked}
                  onChange={() => toggleCategory(cat)}
                  className="accent-purple-500"
                />
                <span>{cat}</span>
              </label>
            );
          })}
        </div>

        {hasMastershipCategory && (
          <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-500/40 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-amber-200">Obligatoriskt för Masterskap:</span>
            <select
              aria-label="Berört informationsobjekt (Masterskap)"
              value={selectedInfoId}
              onChange={e => {
                setSelectedInfoId(e.target.value);
                setValidationError(null);
              }}
              className="flex-1 min-w-[220px] bg-slate-950 border border-amber-500/50 rounded p-1.5 text-white"
            >
              <option value="">-- Välj Informationsobjekt som byter master --</option>
              {infoNodes.map(info => (
                <option key={info.id} value={info.id}>
                  {info.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input
            type="text"
            aria-label="Motivering för påverkan"
            placeholder="Kort motivering..."
            value={newImpRationale}
            onChange={e => setNewImpRationale(e.target.value)}
            className="md:col-span-3 bg-slate-950 border border-slate-800 rounded p-2 text-white"
          />
          <button
            type="submit"
            className="bg-purple-600 hover:bg-purple-500 text-white font-bold rounded p-2 cursor-pointer"
          >
            + Registrera påverkan
          </button>
        </div>
      </form>
    </div>
  );
}
