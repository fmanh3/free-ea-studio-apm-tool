import { useMemo, useState } from "react";
import { useAuthPermissions } from "../../auth/authPermissionsHook";
import { getApiUrl } from "../apiClient";
import {
  FIELD_CATALOG_SECTIONS,
  type EANode,
  type EAObjectType
} from "../apmCoreTypes";
import type { BulkSetFieldResponseDto, ExplorerListItemDto } from "../sharedDtoTypes";
import {
  coerceFieldInputValue,
  getCommonBulkEditableFieldsForTypes,
  resolveFieldSuggestions
} from "./explorerHelpers";

interface ObjectExplorerBulkPanelProps {
  selectedItems: readonly ExplorerListItemDto[];
  nodes: readonly EANode[];
  activeFilterType: EAObjectType | "ALL";
  activeFilterField: string;
  onClearSelection: () => void;
  onApplied: (result: BulkSetFieldResponseDto) => void;
}

export function ObjectExplorerBulkPanel({
  selectedItems,
  nodes,
  activeFilterType,
  activeFilterField,
  onClearSelection,
  onApplied
}: ObjectExplorerBulkPanelProps) {
  const { canWriteApm } = useAuthPermissions();
  const targetTypes = useMemo(() => {
    if (activeFilterType !== "ALL") return [activeFilterType];
    return Array.from(new Set(selectedItems.map(item => item.type)));
  }, [activeFilterType, selectedItems]);

  const availableFields = useMemo(
    () => getCommonBulkEditableFieldsForTypes(targetTypes),
    [targetTypes]
  );

  const [manualFieldOverride, setManualFieldOverride] = useState<string | null>(null);
  const effectiveFieldName = useMemo(() => {
    if (manualFieldOverride && availableFields.some(f => f.fieldName === manualFieldOverride)) {
      return manualFieldOverride;
    }
    if (activeFilterField && availableFields.some(f => f.fieldName === activeFilterField)) {
      return activeFilterField;
    }
    return availableFields[0]?.fieldName || "";
  }, [manualFieldOverride, availableFields, activeFilterField]);

  const activeEntry = useMemo(
    () => availableFields.find(f => f.fieldName === effectiveFieldName),
    [availableFields, effectiveFieldName]
  );

  const suggestions = useMemo(
    () => resolveFieldSuggestions(activeEntry, nodes),
    [activeEntry, nodes]
  );

  const [valueInput, setValueInput] = useState("");
  const [arrayValues, setArrayValues] = useState<string[]>([]);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<BulkSetFieldResponseDto | null>(null);

  const handleFieldChange = (nextField: string) => {
    setManualFieldOverride(nextField);
    setValueInput("");
    setArrayValues([]);
    setErrorMsg(null);
  };

  const toggleEnumArrayOption = (optVal: string) => {
    setArrayValues(prev =>
      prev.includes(optVal) ? prev.filter(v => v !== optVal) : [...prev, optVal]
    );
  };

  const handleApplyBulk = async () => {
    if (!activeEntry || selectedItems.length === 0) return;

    const coerced =
      activeEntry.valueType === "enum_array"
        ? coerceFieldInputValue(activeEntry, arrayValues)
        : coerceFieldInputValue(activeEntry, valueInput);

    if (
      coerced === undefined ||
      (Array.isArray(coerced) && coerced.length === 0)
    ) {
      setErrorMsg(`Ange ett giltigt värde för "${activeEntry.label}".`);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setLastFeedback(null);

    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/explorer/bulk-set-field"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          objectIds: selectedItems.map(item => item.id),
          fieldName: activeEntry.fieldName,
          value: coerced,
          overwriteExisting
        })
      });
      const payload = (await res.json()) as BulkSetFieldResponseDto & { error?: string };
      if (!res.ok) {
        setErrorMsg(payload.error || "Kunde inte uppdatera markerade objekt.");
        return;
      }
      setLastFeedback(payload);
      onApplied(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid massberikning.");
    } finally {
      setBusy(false);
    }
  };

  if (selectedItems.length === 0 && !lastFeedback) return null;

  const datalistId = activeEntry ? `explorer-bulk-list-${activeEntry.fieldName}` : "explorer-bulk-list";

  return (
    <section
      aria-label="Massberikningspanel"
      className="bg-slate-900 border border-cyan-500/40 rounded-xl p-4 space-y-3 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-cyan-200">
            Sätt fält på markerade ({selectedItems.length} st)
          </h3>
          <p className="text-[11px] text-slate-400">
            Fyll luckor säkert: befintliga fältvärden bevaras om du inte uttryckligen väljer överskrivning.
          </p>
        </div>
        {selectedItems.length > 0 && (
          <button
            type="button"
            onClick={onClearSelection}
            className="text-xs text-slate-400 hover:text-slate-200 px-2.5 py-1 rounded border border-slate-700"
          >
            Avmarkera alla
          </button>
        )}
      </div>

      {selectedItems.length > 0 && availableFields.length === 0 && (
        <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-lg px-3 py-2">
          Markerade objekt saknar gemensamma massredigeringsbara fält. Filtrera på en objekttyp för fältspecifika alternativ.
        </div>
      )}

      {selectedItems.length > 0 && availableFields.length > 0 && activeEntry && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Fält ({activeEntry.section})
            </label>
            <select
              aria-label="Fält att sätta"
              value={activeEntry.fieldName}
              onChange={e => handleFieldChange(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {FIELD_CATALOG_SECTIONS.map(sec => {
                const secFields = availableFields.filter(f => f.section === sec);
                if (secFields.length === 0) return null;
                return (
                  <optgroup key={sec} label={sec}>
                    {secFields.map(f => (
                      <option key={f.fieldName} value={f.fieldName}>
                        {f.label} ({f.fieldName})
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>

          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Värde för {activeEntry.label}
            </label>
            {activeEntry.valueType === "enum" ||
            activeEntry.valueType === "boolean" ||
            activeEntry.valueType === "reference" ? (
              <select
                aria-label="Nytt fältvärde"
                value={valueInput}
                onChange={e => setValueInput(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                <option value="">-- Välj värde --</option>
                {suggestions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : activeEntry.valueType === "enum_array" ? (
              <div className="flex flex-wrap gap-2 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5">
                {suggestions.map(opt => (
                  <label key={opt.value} className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={arrayValues.includes(opt.value)}
                      onChange={() => toggleEnumArrayOption(opt.value)}
                      className="rounded border-slate-600"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            ) : (
              <>
                <input
                  type={activeEntry.valueType === "number" ? "number" : "text"}
                  aria-label="Nytt fältvärde"
                  list={datalistId}
                  value={valueInput}
                  onChange={e => setValueInput(e.target.value)}
                  placeholder={activeEntry.helpText}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                />
                <datalist id={datalistId}>
                  {suggestions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </datalist>
              </>
            )}
          </div>

          <div className="md:col-span-3 flex flex-col gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                aria-label="Skriv över befintliga värden"
                checked={overwriteExisting}
                onChange={e => setOverwriteExisting(e.target.checked)}
                className="rounded border-slate-600"
              />
              <span>Skriv över befintliga värden</span>
            </label>

            <button
              type="button"
              disabled={busy || !canWriteApm}
              onClick={() => void handleApplyBulk()}
              title={canWriteApm ? undefined : "Kräver skrivrättighet i APM Lens (apm.write)"}
              className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-bold text-xs px-4 py-2 rounded-lg transition-colors"
            >
              {busy ? "Uppdaterar..." : "Sätt fält på markerade"}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg px-3 py-2">
          {errorMsg}
        </div>
      )}

      {lastFeedback && (
        <div className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/40 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>
            Resultat för <strong>{lastFeedback.fieldName}</strong>: {lastFeedback.updatedCount} uppdaterade,{" "}
            {lastFeedback.skippedNotEmptyCount} oförändrade (redan ifyllda bevarades).
          </span>
          <button
            type="button"
            onClick={() => setLastFeedback(null)}
            className="text-[11px] text-emerald-200 underline"
          >
            Dölj
          </button>
        </div>
      )}
    </section>
  );
}
