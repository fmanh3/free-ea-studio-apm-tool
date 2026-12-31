import type {
  InformationTriStateFlagName,
  PlannedMastershipTransitionDto
} from "../sharedDtoTypes";

export type SecurityLevel = "Public" | "Internal" | "Confidential" | "Restricted";

export interface InformationGraphNodeRef {
  id: string;
  type: string;
  name: string;
  description?: string;
  parentInformationId?: string | null;
  domain?: string;
  security?: string;
  confidentiality?: string;
  integrity?: string;
  availability?: string;
  gdpr?: boolean | null;
  article9Sensitive?: boolean | null;
  nis2Scope?: boolean | null;
  hasFreeTextFields?: boolean | null;
  encryptionAtRest?: boolean | null;
  encryptionInTransit?: boolean | null;
  auditLoggingRequired?: boolean | null;
  ownerTeamId?: string;
  dataOwnerPersonId?: string;
}

export interface InformationHierarchyRow {
  raw: InformationGraphNodeRef;
  id: string;
  name: string;
  domain: string;
  parentInformationId: string | null;
  level: number;
  ownLevel: SecurityLevel | null;
  effectiveLevel: SecurityLevel | null;
  effectiveConfidentiality: string | null;
  owner: string;
  triStateFlags: Record<InformationTriStateFlagName, boolean | null>;
  plannedMastershipTransitions?: PlannedMastershipTransitionDto[];
}

const TRI_STATE_COLUMNS: ReadonlyArray<{
  key: InformationTriStateFlagName;
  header: string;
  ariaPrefix: string;
}> = [
  { key: "gdpr", header: "GDPR", ariaPrefix: "Personuppgifter (GDPR)" },
  { key: "article9Sensitive", header: "Artikel 9", ariaPrefix: "Artikel 9 (Känslig)" },
  { key: "nis2Scope", header: "NIS2", ariaPrefix: "NIS2-omfattning" },
  { key: "hasFreeTextFields", header: "Fritext", ariaPrefix: "Fritextfält" },
  { key: "encryptionAtRest", header: "Kryptering vila", ariaPrefix: "Kryptering i vila" },
  { key: "encryptionInTransit", header: "Kryptering transit", ariaPrefix: "Kryptering under överföring" },
  { key: "auditLoggingRequired", header: "Revisionslogg", ariaPrefix: "Revisionsloggning krävs" }
];

function serializeTriState(val: boolean | null | undefined): "true" | "false" | "null" {
  if (val === true) return "true";
  if (val === false) return "false";
  return "null";
}

function parseTriState(raw: string): boolean | null {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return null;
}

function triStateSelectTone(val: boolean | null): string {
  if (val === true) return "bg-emerald-950/70 text-emerald-200 border-emerald-700/70";
  if (val === false) return "bg-slate-950 text-slate-300 border-slate-700";
  return "bg-amber-950/50 text-amber-200 border-amber-600/60 border-dashed";
}

function securityBadgeClass(level: SecurityLevel | null): string {
  if (level === "Restricted") return "bg-rose-950 text-rose-300 border-rose-800";
  if (level === "Confidential") return "bg-amber-950 text-amber-300 border-amber-800";
  if (level === "Internal") return "bg-sky-950 text-sky-300 border-sky-800";
  if (level === "Public") return "bg-emerald-950 text-emerald-300 border-emerald-800";
  return "bg-slate-950 text-slate-400 border-slate-700";
}

function collectDescendantIds(
  rootId: string,
  allRows: readonly InformationHierarchyRow[]
): Set<string> {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const r of allRows) {
      if (r.parentInformationId && result.has(r.parentInformationId) && !result.has(r.id)) {
        result.add(r.id);
        added = true;
      }
    }
  }
  return result;
}

export function InformationHierarchyTable({
  rows,
  allInfoRows,
  savingNodeId,
  onChangeNode
}: {
  rows: readonly InformationHierarchyRow[];
  allInfoRows: readonly InformationHierarchyRow[];
  savingNodeId: string | null;
  onChangeNode: (updated: InformationGraphNodeRef) => void;
}) {
  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
          <span>📄 Informationsobjekt &amp; Hierarki (Master för klassning) ({rows.length})</span>
        </h3>
        <span className="text-[10px] text-slate-400 font-mono">
          Trevärdesflaggor (Ja / Nej / Ej bedömt = null) • Effektiv trädhärledning
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
              <th className="p-3 font-bold">Informationshierarki (L1..LN)</th>
              <th className="p-3 font-bold">Överordnad domän</th>
              <th className="p-3 font-bold">Egen skyddsklass</th>
              <th className="p-3 font-bold">Effektiv (Träd)</th>
              {TRI_STATE_COLUMNS.map(col => (
                <th key={col.key} className="p-3 font-bold whitespace-nowrap">
                  {col.header}
                </th>
              ))}
              <th className="p-3 font-bold">Ägare</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {rows.map(info => {
              const isSaving = savingNodeId === info.id;
              const excludedParents = collectDescendantIds(info.id, allInfoRows);
              const eligibleParents = allInfoRows.filter(p => !excludedParents.has(p.id));
              const indentPx = Math.max(0, info.level - 1) * 18;

              return (
                <tr key={info.id} className="hover:bg-slate-800/30 transition-colors align-top">
                  <td className="p-3">
                    <div className="flex items-center gap-2" style={{ paddingLeft: `${indentPx}px` }}>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-800 text-sky-300 border border-slate-700 shrink-0">
                        L{info.level}
                      </span>
                      <div>
                        <div className="font-bold text-white text-xs">{info.name}</div>
                        <div className="text-[10px] text-slate-500">{info.domain}</div>
                        {(info.plannedMastershipTransitions || []).length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {(info.plannedMastershipTransitions || []).map(tr => (
                              <span
                                key={`${tr.initiativeId}-${tr.objectId}-${tr.stepId || ""}`}
                                className="inline-block px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-500/40 text-amber-200 text-[9px] font-mono"
                              >
                                🔄 Planerat masterskapsbyte: {tr.objectName} ({tr.changeType}) · {tr.initiativeName}
                                {tr.stepTitle ? ` · ${tr.stepTitle}` : ""}
                                {tr.targetDate ? ` (${tr.targetDate})` : ""} [{tr.lage}]
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="p-3">
                    <select
                      aria-label={`Överordnad informationsdomän för ${info.name}`}
                      disabled={isSaving}
                      value={info.parentInformationId ?? ""}
                      onChange={e =>
                        onChangeNode({
                          ...info.raw,
                          parentInformationId: e.target.value || null
                        })
                      }
                      className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-white outline-none focus:border-sky-500 max-w-[160px]"
                    >
                      <option value="">– Rotdomän (L1)</option>
                      {eligibleParents.map(p => (
                        <option key={p.id} value={p.id}>
                          L{p.level}: {p.name}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="p-3 font-mono font-bold">
                    <select
                      aria-label={`Beslutad skyddsklass för ${info.name}`}
                      disabled={isSaving}
                      value={info.ownLevel || ""}
                      onChange={e =>
                        onChangeNode({
                          ...info.raw,
                          security: e.target.value || undefined
                        })
                      }
                      className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-white outline-none focus:border-sky-500"
                    >
                      <option value="">– (Ej bedömt)</option>
                      <option value="Public">Public</option>
                      <option value="Internal">Internal</option>
                      <option value="Confidential">Confidential</option>
                      <option value="Restricted">Restricted</option>
                    </select>
                  </td>

                  <td className="p-3">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-bold border whitespace-nowrap ${securityBadgeClass(
                        info.effectiveLevel
                      )}`}
                    >
                      {info.effectiveLevel
                        ? `${info.effectiveLevel}${info.effectiveConfidentiality ? ` (${info.effectiveConfidentiality})` : ""}`
                        : "Ej bedömt"}
                    </span>
                  </td>

                  {TRI_STATE_COLUMNS.map(col => {
                    const currentVal = info.triStateFlags[col.key];
                    return (
                      <td key={col.key} className="p-2.5">
                        <select
                          aria-label={`${col.ariaPrefix} för ${info.name}`}
                          disabled={isSaving}
                          value={serializeTriState(currentVal)}
                          onChange={e =>
                            onChangeNode({
                              ...info.raw,
                              [col.key]: parseTriState(e.target.value)
                            })
                          }
                          className={`rounded px-1.5 py-1 text-[10px] font-bold border outline-none focus:border-sky-400 ${triStateSelectTone(
                            currentVal
                          )}`}
                        >
                          <option value="null">Ej bedömt</option>
                          <option value="true">Ja</option>
                          <option value="false">Nej</option>
                        </select>
                      </td>
                    );
                  })}

                  <td className="p-3 text-slate-300 font-medium whitespace-nowrap">{info.owner}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
