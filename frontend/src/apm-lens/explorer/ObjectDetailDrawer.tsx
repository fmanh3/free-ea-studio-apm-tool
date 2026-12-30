import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import {
  FIELD_CATALOG_SECTIONS,
  getFieldCatalogForType,
  type EANode,
  type EAObjectType,
  type FieldCatalogEntry
} from "../apmCoreTypes";
import type { ObjectDetailResponseDto } from "../sharedDtoTypes";
import {
  applyCatalogFieldUpdatesToNode,
  formatRawValueForInput,
  resolveFieldSuggestions
} from "./explorerHelpers";
import { ObjectDiagramOccurrencesSection } from "./ObjectDiagramOccurrencesSection";

const RELATION_COLLAPSE_LIMIT = 8;

interface ObjectDetailDrawerProps {
  objectType: EAObjectType;
  objectId: string;
  nodes: readonly EANode[];
  onClose: () => void;
  onSelectObject?: (type: EAObjectType, id: string) => void;
  onNodeUpdated?: () => Promise<void> | void;
  onEditRelations?: (nodeId: string) => void;
}

function securityBadgeTone(securityClass: string | null): string {
  switch (securityClass) {
    case "Restricted":
      return "bg-rose-950/90 text-rose-200 border-rose-500/60";
    case "Confidential":
      return "bg-amber-950/90 text-amber-200 border-amber-500/60";
    case "Internal":
      return "bg-sky-950/90 text-sky-200 border-sky-500/60";
    case "Public":
      return "bg-emerald-950/90 text-emerald-200 border-emerald-500/60";
    default:
      return "bg-slate-900 text-slate-300 border-slate-700";
  }
}

export function ObjectDetailDrawer({
  objectType,
  objectId,
  nodes,
  onClose,
  onSelectObject,
  onNodeUpdated,
  onEditRelations
}: ObjectDetailDrawerProps) {
  const [detail, setDetail] = useState<ObjectDetailResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftValues, setDraftValues] = useState<Map<string, string | string[]>>(new Map());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(
        getApiUrl(`/api/explorer/objects/${encodeURIComponent(objectType)}/${encodeURIComponent(objectId)}`),
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = (await res.json()) as ObjectDetailResponseDto & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || "Kunde inte hämta objektdetaljer.");
        return;
      }
      setDetail(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid hämtning av detaljer.");
    } finally {
      setLoading(false);
    }
  }, [objectType, objectId]);

  useEffect(() => {
    setEditing(false);
    setExpandedGroups(new Set());
    void loadDetail();
  }, [loadDetail]);

  const catalogEntries = useMemo(
    () => (detail ? getFieldCatalogForType(detail.type) : []),
    [detail]
  );

  const startEditing = () => {
    if (!detail) return;
    const initialDraft = new Map<string, string | string[]>();
    for (const sec of detail.sections) {
      for (const attr of sec.attributes) {
        const entry = catalogEntries.find(e => e.fieldName === attr.fieldName);
        if (!entry) continue;
        if (entry.valueType === "enum_array") {
          initialDraft.set(
            entry.fieldName,
            Array.isArray(attr.rawValue) ? attr.rawValue.map(v => String(v)) : []
          );
        } else {
          initialDraft.set(entry.fieldName, formatRawValueForInput(entry, attr.rawValue));
        }
      }
    }
    setDraftValues(initialDraft);
    setEditing(true);
    setErrorMsg(null);
  };

  const setDraftField = (fieldName: string, val: string | string[]) => {
    setDraftValues(prev => {
      const next = new Map(prev);
      next.set(fieldName, val);
      return next;
    });
  };

  const toggleDraftEnumArray = (fieldName: string, optVal: string) => {
    setDraftValues(prev => {
      const next = new Map(prev);
      const current = next.get(fieldName);
      const list = Array.isArray(current) ? current : [];
      next.set(
        fieldName,
        list.includes(optVal) ? list.filter(v => v !== optVal) : [...list, optVal]
      );
      return next;
    });
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;

    const existingNode = nodes.find(n => n.id === detail.id) ?? {
      id: detail.id,
      type: detail.type,
      name: detail.name,
      description: detail.description
    };
    const updatedNode = applyCatalogFieldUpdatesToNode(existingNode, draftValues);

    setSaving(true);
    setErrorMsg(null);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/graph/nodes"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updatedNode)
      });
      if (!res.ok) {
        const errBody = (await res.json()) as { error?: string };
        setErrorMsg(errBody.error || "Kunde inte spara ändringar.");
        return;
      }
      setEditing(false);
      await loadDetail();
      await onNodeUpdated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid sparning.");
    } finally {
      setSaving(false);
    }
  };

  const toggleRelationGroup = (key: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderEditControl = (entry: FieldCatalogEntry, isSaasNoControl: boolean) => {
    const val = draftValues.get(entry.fieldName);
    const disabledByControl = Boolean(entry.requiresTechnicalControl && isSaasNoControl);
    const suggestions = resolveFieldSuggestions(entry, nodes);

    if (entry.valueType === "enum" || entry.valueType === "boolean" || entry.valueType === "reference") {
      return (
        <select
          aria-label={entry.label}
          disabled={disabledByControl}
          value={typeof val === "string" ? val : ""}
          onChange={e => setDraftField(entry.fieldName, e.target.value)}
          className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 disabled:opacity-50"
        >
          <option value="">{disabledByControl ? "Ej tillämpligt (None)" : "Ej bedömt"}</option>
          {suggestions.map(opt => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      );
    }

    if (entry.valueType === "enum_array") {
      const selected = Array.isArray(val) ? val : [];
      return (
        <div className="flex flex-wrap gap-2 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5">
          {suggestions.map(opt => (
            <label key={opt.value} className="inline-flex items-center gap-1.5 text-xs text-slate-200">
              <input
                type="checkbox"
                aria-label={`${entry.label}: ${opt.label}`}
                checked={selected.includes(opt.value)}
                onChange={() => toggleDraftEnumArray(entry.fieldName, opt.value)}
              />
              <span>{opt.value}</span>
            </label>
          ))}
        </div>
      );
    }

    return (
      <input
        type={entry.valueType === "number" ? "number" : "text"}
        aria-label={entry.label}
        disabled={disabledByControl}
        value={typeof val === "string" ? val : ""}
        onChange={e => setDraftField(entry.fieldName, e.target.value)}
        placeholder={disabledByControl ? "Ej tillämpligt vid technicalControl=None" : entry.helpText}
        className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 disabled:opacity-50"
      />
    );
  };

  const isSaasNoControl = draftValues.get("technicalControl") === "None";

  return (
    <aside
      aria-label="Objektdetaljer"
      className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
    >
      <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/60 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-500/40">
              {detail?.typeLabel || objectType}
            </span>
            <span className="text-[11px] font-mono text-slate-500">{objectId}</span>
          </div>
          <h3 className="text-base font-bold text-white">{detail?.name || "Laddar objekt..."}</h3>
          {detail?.description && (
            <p className="text-xs text-slate-400 mt-0.5">{detail.description}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {detail && !editing && (
            <button
              type="button"
              onClick={startEditing}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-cyan-600/20 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-600/30"
            >
              Redigera fält
            </button>
          )}
          {editing && (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-xs px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Avbryt
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Stäng objektdetaljer"
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white"
          >
            Stäng
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {loading && (
          <div className="text-xs text-slate-400 font-mono py-8 text-center">Hämtar objektdetaljer...</div>
        )}

        {errorMsg && (
          <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg px-3 py-2">
            {errorMsg}
          </div>
        )}

        {detail && detail.derivedSecurity !== null && (
          <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-200">
                Härledd säkerhetsklassning (skrivskyddad)
              </span>
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${securityBadgeTone(
                  detail.derivedSecurity.derivedSecurity
                )}`}
              >
                {detail.derivedSecurity.derivedSecurity || "Ej klassad"}
                {detail.derivedSecurity.derivedConfidentiality
                  ? ` (${detail.derivedSecurity.derivedConfidentiality})`
                  : ""}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {detail.derivedSecurity.linkedInformationNames.length > 0 ? (
                <span>
                  Källa (Information):{" "}
                  <strong className="text-slate-200">
                    {detail.derivedSecurity.linkedInformationNames.join(", ")}
                  </strong>
                  {detail.derivedSecurity.handlesGdpr ? " · Innehåller GDPR-data" : ""}
                </span>
              ) : (
                <span>Inget Information-objekt är kopplat ännu — klassning härleds automatiskt vid koppling.</span>
              )}
            </div>
          </div>
        )}

        {detail && editing && (
          <form onSubmit={e => void handleSaveEdit(e)} className="space-y-4">
            {FIELD_CATALOG_SECTIONS.map(secName => {
              const secEntries = catalogEntries.filter(e => e.section === secName);
              if (secEntries.length === 0) return null;
              return (
                <div key={secName} className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300">{secName}</h4>
                  <div className="grid grid-cols-1 gap-3">
                    {secEntries.map(entry => (
                      <div key={entry.fieldName}>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="text-xs font-medium text-slate-200">{entry.label}</label>
                          <code className="text-[10px] text-slate-500">{entry.fieldName}</code>
                        </div>
                        {renderEditControl(entry, isSaasNoControl)}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-slate-950 font-bold text-xs px-4 py-2 rounded-lg"
              >
                {saving ? "Sparar..." : "Spara ändringar"}
              </button>
            </div>
          </form>
        )}

        {detail && !editing && (
          <div className="space-y-4">
            {detail.sections.map(sec => (
              <div key={sec.section} className="bg-slate-950/60 border border-slate-800 rounded-lg p-3.5 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">{sec.section}</h4>
                <dl className="divide-y divide-slate-800/70">
                  {sec.attributes.map(attr => (
                    <div key={attr.fieldName} className="py-1.5 flex items-start justify-between gap-4 text-xs">
                      <dt className="text-slate-400 shrink-0" title={attr.helpText}>
                        <span>{attr.label}</span>
                        <code className="ml-1.5 text-[10px] text-slate-600">{attr.fieldName}</code>
                      </dt>
                      <dd className={`text-right ${attr.isEmpty ? "text-slate-500 italic" : "text-slate-100 font-medium"}`}>
                        {attr.resolvedReferenceId && attr.resolvedReferenceType && onSelectObject ? (
                          <button
                            type="button"
                            onClick={() => onSelectObject(attr.resolvedReferenceType!, attr.resolvedReferenceId!)}
                            className="text-cyan-300 hover:underline text-right"
                          >
                            {attr.displayValue}
                          </button>
                        ) : (
                          attr.displayValue
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        )}

        {detail && <ObjectDiagramOccurrencesSection objectId={detail.id} />}

        {detail && (
          <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Relationer ({detail.relationGroups.reduce((sum, g) => sum + g.count, 0)} st)
              </h4>
              {onEditRelations && (
                <button
                  type="button"
                  onClick={() => onEditRelations(detail.id)}
                  className="text-[11px] font-semibold text-cyan-300 hover:underline"
                >
                  Redigera relationer i Katalog →
                </button>
              )}
            </div>

            {detail.relationGroups.length === 0 ? (
              <p className="text-xs text-slate-500 italic">Inga registrerade relationer i grafen.</p>
            ) : (
              <div className="space-y-3">
                {detail.relationGroups.map(grp => {
                  const key = `${grp.direction}:${grp.edgeType}`;
                  const isExpanded = expandedGroups.has(key);
                  const visibleTargets =
                    isExpanded || grp.targets.length <= RELATION_COLLAPSE_LIMIT
                      ? grp.targets
                      : grp.targets.slice(0, RELATION_COLLAPSE_LIMIT);
                  const hiddenCount = grp.targets.length - visibleTargets.length;

                  return (
                    <div key={key} className="border border-slate-800 rounded-lg p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-200">
                          {grp.direction === "outgoing" ? "Utgående" : "Inkommande"} · {grp.edgeLabel}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-400">
                          {grp.count} st
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {visibleTargets.map(tgt => (
                          <button
                            key={tgt.edgeId}
                            type="button"
                            onClick={() => onSelectObject?.(tgt.targetType, tgt.targetId)}
                            className="text-[11px] px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200"
                          >
                            {tgt.targetName}
                            <span className="ml-1 text-[10px] text-slate-500">({tgt.targetType})</span>
                          </button>
                        ))}
                      </div>
                      {grp.targets.length > RELATION_COLLAPSE_LIMIT && (
                        <button
                          type="button"
                          onClick={() => toggleRelationGroup(key)}
                          className="text-[11px] font-semibold text-cyan-300 hover:underline"
                        >
                          {isExpanded
                            ? "Fäll ihop"
                            : `Visa alla ${grp.targets.length} (+${hiddenCount} till)`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
