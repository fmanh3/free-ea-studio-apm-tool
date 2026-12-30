import { ClipboardList } from "../ApmIcons";
import {
  COMPONENT_TYPES,
  CRITICALITY_LEVELS,
  computeClientCapabilityRealisers,
  deriveTechnicalObjectSecurity
} from "../apmCoreTypes";
import type {
  CapabilityCategory,
  CapabilityPerspective,
  ComponentType,
  CriticalityLevel,
  EANodeByType,
  EANodeDraft
} from "../apmCoreTypes";
import type {
  BlastRadiusReport,
  EAEdge,
  EANode,
  EAObjectType
} from "../apmQuestionsCatalog";
import { AssetCatalogBlastRadiusPanel } from "./AssetCatalogBlastRadiusPanel";
import { AssetCatalogGovernanceAndProcessFields } from "./AssetCatalogGovernanceAndProcessFields";
import { AssetCatalogTrefoilFields, CatalogLifecycleClassificationFields } from "./AssetCatalogTrefoilFields";

interface AssetCatalogNodeEditorProps {
  nodes: EANode[];
  edges: EAEdge[];
  selectedCatalogType: EAObjectType;
  editingNode: EANodeDraft | null;
  onChangeEditingNode: (updater: (prev: EANodeDraft | null) => EANodeDraft | null) => void;
  onCancelEdit: () => void;
  onSaveNode: (e: React.FormEvent) => Promise<void>;
  selectedBlastRadiusNodeId: string | null;
  blastRadiusData: BlastRadiusReport | null;
  loadingBlastRadius: boolean;
  onCloseBlastRadius: () => void;
  onDiscussBlastRadius: (name: string | undefined, count: number, score: number) => void;
}

const TREFOIL_TYPES = new Set<EAObjectType>(["Applikation", "Service", "Komponent"]);
const DERIVED_SECURITY_TYPES = new Set<EAObjectType>(["Applikation", "Service", "Komponent", "Integration"]);

function buildCapabilityParentOptions(
  editingNode: EANodeDraft,
  nodes: EANode[],
  edges: EAEdge[]
): {
  currentParentId: string;
  eligibleParents: EANodeByType<"Formaga">[];
  capNodes: EANodeByType<"Formaga">[];
} {
  const capNodes = nodes
    .filter((n): n is EANodeByType<"Formaga"> => n.type === "Formaga")
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const capIds = new Set(capNodes.map(c => c.id));
  const childrenByParent = new Map<string, Set<string>>();

  const addChild = (parentId: string | undefined, childId: string) => {
    if (!parentId || parentId === childId || !capIds.has(parentId) || !capIds.has(childId)) return;
    const set = childrenByParent.get(parentId) ?? new Set<string>();
    set.add(childId);
    childrenByParent.set(parentId, set);
  };

  for (const cap of capNodes) addChild(cap.parentId, cap.id);
  for (const edge of edges) {
    if (edge.type === "CHILD_OF") addChild(edge.targetId, edge.sourceId);
    else if (edge.type === "PARENT_OF") addChild(edge.sourceId, edge.targetId);
  }

  const descendants = new Set<string>();
  if (editingNode.id) {
    const queue = [editingNode.id];
    const seen = new Set<string>([editingNode.id]);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const childId of childrenByParent.get(curr) ?? []) {
        if (!seen.has(childId)) {
          seen.add(childId);
          descendants.add(childId);
          queue.push(childId);
        }
      }
    }
  }

  const currentParentId =
    "parentId" in editingNode
      ? editingNode.parentId || ""
      : editingNode.id
      ? edges.find(ed => ed.type === "CHILD_OF" && ed.sourceId === editingNode.id)?.targetId || ""
      : "";

  const eligibleParents = capNodes.filter(cap => {
    if (cap.id === editingNode.id) return false;
    return !descendants.has(cap.id);
  });

  return { currentParentId, eligibleParents, capNodes };
}

export function AssetCatalogNodeEditor({
  nodes,
  edges,
  selectedCatalogType,
  editingNode,
  onChangeEditingNode,
  onCancelEdit,
  onSaveNode,
  selectedBlastRadiusNodeId,
  blastRadiusData,
  loadingBlastRadius,
  onCloseBlastRadius,
  onDiscussBlastRadius
}: AssetCatalogNodeEditorProps) {
  const effectiveType = editingNode?.type || selectedCatalogType;
  const derivedSecurity =
    editingNode && DERIVED_SECURITY_TYPES.has(effectiveType)
      ? deriveTechnicalObjectSecurity(editingNode.id || "", nodes, edges)
      : null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md flex flex-col justify-between">
      {editingNode ? (
        <form onSubmit={e => void onSaveNode(e)} className="space-y-4">
          <div className="border-b border-slate-800 pb-2">
            <span className="text-[9px] text-purple-400 font-extrabold uppercase tracking-widest block">Formulär-schema</span>
            <h4 className="text-sm font-bold text-white">
              {editingNode.id ? `Redigera ${editingNode.name}` : `Skapa Ny ${effectiveType}`}
            </h4>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Namn</label>
              <input
                type="text"
                required
                value={editingNode.name || ""}
                onChange={e => onChangeEditingNode(prev => ({ ...prev, name: e.target.value }))}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500"
              />
            </div>

            {["Produktomrade", "Formaga", "Applikation", "Service", "Komponent", "Produkt", "Integration", "Avvikelse"].includes(effectiveType) && (
              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Förvaltande Team (Organisatoriskt Ägarskap)</label>
                <select
                  aria-label="Förvaltande Team"
                  value={editingNode.ownerTeamId || ""}
                  onChange={e => onChangeEditingNode(prev => ({ ...prev, ownerTeamId: e.target.value || undefined }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                >
                  <option value="">– (Ej bedömt)</option>
                  {nodes.filter(n => n.type === "Team").map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Beskrivning</label>
              <textarea
                rows={2}
                value={editingNode.description || ""}
                onChange={e => onChangeEditingNode(prev => ({ ...prev, description: e.target.value }))}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500"
              />
            </div>

            {derivedSecurity && (
              <div className="bg-slate-950 p-2.5 rounded border border-slate-800 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-bold text-sky-400">Härledd säkerhetsklassning</span>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-white">
                    {derivedSecurity.derivedSecurity
                      ? `${derivedSecurity.derivedSecurity}${derivedSecurity.derivedConfidentiality ? ` (${derivedSecurity.derivedConfidentiality})` : ""}`
                      : "Ej bedömt"}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  {derivedSecurity.linkedInformationNames.length > 0
                    ? `Ärvd som högsta nivå från: ${derivedSecurity.linkedInformationNames.join(", ")}`
                    : "Skrivskyddad: koppla Information-objekt för att härleda klassning (aldrig uppfunnen Public)."}
                </p>
              </div>
            )}

            {TREFOIL_TYPES.has(effectiveType) && (
              <AssetCatalogTrefoilFields
                effectiveType={effectiveType}
                editingNode={editingNode}
                nodes={nodes}
                onChangeEditingNode={onChangeEditingNode}
              />
            )}

            {effectiveType === "Komponent" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Komponenttyp</label>
                    <select
                      value={editingNode.componentType || ""}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          componentType: (e.target.value || undefined) as ComponentType | undefined
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      {COMPONENT_TYPES.map(ct => (
                        <option key={ct} value={ct}>{ct}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Teknikradar Status</label>
                    <select
                      value={editingNode.techRadarStatus || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, techRadarStatus: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      <option value="Adopt">Adopt (Standard)</option>
                      <option value="Trial">Trial (Testas)</option>
                      <option value="Assess">Assess (Utreds)</option>
                      <option value="Hold">Hold (Fasa ut!)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Version</label>
                    <input
                      type="text"
                      placeholder="16.2, 3.1.0..."
                      value={editingNode.version || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, version: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">EOL-slug (endoflife.date)</label>
                    <input
                      type="text"
                      placeholder="postgresql, nodejs..."
                      value={editingNode.eolProductSlug || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, eolProductSlug: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                </div>
              </>
            )}

            {effectiveType === "Formaga" && (() => {
              const { currentParentId, eligibleParents, capNodes } = buildCapabilityParentOptions(
                editingNode,
                nodes,
                edges
              );
              const domainOptions = nodes
                .filter(n => n.type === "Produktomrade")
                .sort((a, b) => a.name.localeCompare(b.name, "sv"));
              const personOptions = nodes
                .filter(n => n.type === "Person")
                .sort((a, b) => a.name.localeCompare(b.name, "sv"));
              return (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Domänkod</label>
                    <input
                      type="text"
                      placeholder="VF-01 / ITP-01"
                      value={editingNode.code || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, code: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kartperspektiv</label>
                    <select
                      aria-label="Kartperspektiv"
                      value={editingNode.perspective || "Business"}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          perspective: (e.target.value || "Business") as CapabilityPerspective
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Business">Verksamhet (VF)</option>
                      <option value="Platform">Plattform (ITP)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kategori</label>
                    <select
                      aria-label="Verksamhetskategori"
                      value={editingNode.capabilityCategory || ""}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          capabilityCategory: (e.target.value || undefined) as CapabilityCategory | undefined
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      <option value="Core">Core</option>
                      <option value="Supporting">Supporting</option>
                      <option value="Management">Management</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Föräldraförmåga (CHILD_OF)</label>
                    <select
                      aria-label="Föräldraförmåga"
                      value={currentParentId}
                      onChange={e => {
                        const nextParentId = e.target.value || undefined;
                        const parentLevel = nextParentId
                          ? capNodes.find(c => c.id === nextParentId)?.level ?? 1
                          : 0;
                        onChangeEditingNode(prev => ({
                          ...prev,
                          parentId: nextParentId,
                          level: nextParentId ? parentLevel + 1 : 1
                        }));
                      }}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ingen / L1 Rotförmåga)</option>
                      {eligibleParents.map(cap => (
                        <option key={cap.id} value={cap.id}>
                          L{cap.level ?? 1}: {cap.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Produktområde (Domän)</label>
                    <select
                      aria-label="Produktområde"
                      value={editingNode.domainId || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, domainId: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      {domainOptions.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Förmågeägare (Person)</label>
                  <select
                    aria-label="Förmågeägare"
                    value={editingNode.businessOwnerPersonId || ""}
                    onChange={e =>
                      onChangeEditingNode(prev => ({
                        ...prev,
                        businessOwnerPersonId: e.target.value || undefined
                      }))
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  >
                    <option value="">– (Ej bedömt)</option>
                    {personOptions.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Nivå</label>
                    <select
                      value={editingNode.level ?? ""}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          level: e.target.value === "" ? undefined : Number(e.target.value)
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      {[1, 2, 3, 4, 5, 6].map(lvl => (
                        <option key={lvl} value={lvl}>
                          L{lvl}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Mognad Nu (1-5)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={editingNode.maturityNow ?? ""}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          maturityNow: e.target.value === "" ? undefined : Number(e.target.value)
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Målmognad (1-5)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={editingNode.maturityTarget ?? ""}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          maturityTarget: e.target.value === "" ? undefined : Number(e.target.value)
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Strategisk Typ</label>
                    <select
                      value={editingNode.strategicType || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, strategicType: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      <option value="Differentiating">Differentiating (Konkurrensfördel)</option>
                      <option value="Core_Operational">Core Operational (Krävs för drift)</option>
                      <option value="Commodity">Commodity (Standardvara)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kritikalitet</label>
                    <select
                      value={editingNode.criticality || ""}
                      onChange={e =>
                        onChangeEditingNode(prev => ({
                          ...prev,
                          criticality: (e.target.value || undefined) as CriticalityLevel | undefined
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">– (Ej bedömt)</option>
                      {CRITICALITY_LEVELS.map(lvl => (
                        <option key={lvl} value={lvl}>{lvl}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Avbrottskonsekvens vid driftstopp (SEK/h)</label>
                  <input
                    type="number"
                    placeholder="ex: 250000"
                    value={editingNode.downtimeImpactPerHourSek ?? ""}
                    onChange={e =>
                      onChangeEditingNode(prev => ({
                        ...prev,
                        downtimeImpactPerHourSek: e.target.value === "" ? undefined : Number(e.target.value)
                      }))
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 items-center">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Mognadsmotivering</label>
                    <input
                      type="text"
                      placeholder="Vad krävs för att nå målmognad?"
                      value={editingNode.maturityNote || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, maturityNote: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-bold text-amber-200 pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingNode.isDraft)}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, isDraft: e.target.checked }))}
                      className="w-4 h-4 rounded bg-slate-950 border-slate-700"
                    />
                    <span>Utkast (Workshop)</span>
                  </label>
                </div>
                {editingNode.id && (() => {
                  const cov = computeClientCapabilityRealisers(editingNode.id, nodes, edges);
                  return (
                    <div className="bg-slate-950 p-2.5 rounded border border-slate-800 text-[10px] space-y-1">
                      <div className="font-bold text-purple-300">Förmågerealisering (inkl. uppåthärledning LN&rarr;L1):</div>
                      <div className="text-slate-300">Direkt: {cov.direct.length > 0 ? cov.direct.map(n => n.name).join(", ") : "Ingen"}</div>
                      {cov.inherited.length > 0 && (
                        <div className="text-emerald-400">Ärvd från underförmågor: {cov.inherited.map(x => `${x.node.name} (via ${x.viaCapName})`).join(", ")}</div>
                      )}
                    </div>
                  );
                })()}
              </>
              );
            })()}

            {effectiveType === "Produkt" && (
              <div className="space-y-2 border-t border-slate-800 pt-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">SLA-Nivå</label>
                    <input
                      type="text"
                      placeholder="ex: 99.9%"
                      value={editingNode.slaAvailability || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, slaAvailability: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Avtals-URL</label>
                    <input
                      type="text"
                      placeholder="https://example.org/..."
                      value={editingNode.contractUrl || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, contractUrl: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                </div>
                <CatalogLifecycleClassificationFields
                  editingNode={editingNode}
                  onChangeEditingNode={onChangeEditingNode}
                />
              </div>
            )}

            <AssetCatalogGovernanceAndProcessFields
              effectiveType={effectiveType}
              editingNode={editingNode}
              nodes={nodes}
              onChangeEditingNode={onChangeEditingNode}
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              className="flex-1 bg-purple-600 hover:bg-purple-500 text-white font-bold py-2 rounded text-xs transition-colors"
            >
              Spara tillgång
            </button>
            <button
              type="button"
              onClick={onCancelEdit}
              className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2 rounded text-xs transition-colors"
            >
              Avbryt
            </button>
          </div>
        </form>
      ) : selectedBlastRadiusNodeId ? (
        <AssetCatalogBlastRadiusPanel
          blastRadiusData={blastRadiusData}
          loadingBlastRadius={loadingBlastRadius}
          onCloseBlastRadius={onCloseBlastRadius}
          onDiscussBlastRadius={onDiscussBlastRadius}
        />
      ) : (
        <div className="text-center py-12 text-slate-500 flex flex-col items-center justify-center gap-3 h-full">
          <ClipboardList className="w-10 h-10 text-slate-700" />
          <div>
            <p className="text-xs font-bold text-slate-400">Ingen tillgång vald</p>
            <p className="text-[10px] text-slate-600 mt-1 max-w-[180px] mx-auto">Välj en tillgång i listan eller klicka på "Skapa ny" för att starta det relationella CRUD-formuläret.</p>
          </div>
        </div>
      )}
    </div>
  );
}
