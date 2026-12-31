import { useAuthPermissions } from "../../auth/authPermissionsHook";
import { Activity, Database, Layers, Network, PlusCircle, Search, Trash2 } from "../ApmIcons";
import { computeClientCapabilityRealisers } from "../apmCoreTypes";
import type { EANodeDraft } from "../apmCoreTypes";
import type { BlastRadiusReport, EAEdge, EANode, EAObjectType } from "../apmQuestionsCatalog";
import { AssetCatalogNodeEditor } from "./AssetCatalogNodeEditor";

interface AssetCatalogObjectsPanelProps {
  nodes: EANode[];
  edges: EAEdge[];
  filteredCatalogNodes: EANode[];
  selectedCatalogType: EAObjectType;
  onChangeCatalogType: (t: EAObjectType) => void;
  searchTerm: string;
  onChangeSearchTerm: (s: string) => void;
  editingNode: EANodeDraft | null;
  onSelectEditNode: (node: EANodeDraft | null) => void;
  onSaveNode: (e: React.FormEvent) => Promise<void>;
  onDeleteNode: (nodeId: string) => Promise<void>;
  selectedBlastRadiusNodeId: string | null;
  onSelectBlastRadiusNode: (nodeId: string | null) => void;
  blastRadiusData: BlastRadiusReport | null;
  loadingBlastRadius: boolean;
  onDiscussBlastRadius: (name: string | undefined, count: number, score: number) => void;
  exportSelections: Record<EAObjectType, boolean>;
  onChangeExportSelections: (updater: (prev: Record<EAObjectType, boolean>) => Record<EAObjectType, boolean>) => void;
  onExportODS: () => Promise<void>;
  onImportODS: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export function AssetCatalogObjectsPanel({
  nodes,
  edges,
  filteredCatalogNodes,
  selectedCatalogType,
  onChangeCatalogType,
  searchTerm,
  onChangeSearchTerm,
  editingNode,
  onSelectEditNode,
  onSaveNode,
  onDeleteNode,
  selectedBlastRadiusNodeId,
  onSelectBlastRadiusNode,
  blastRadiusData,
  loadingBlastRadius,
  onDiscussBlastRadius,
  exportSelections,
  onChangeExportSelections,
  onExportODS,
  onImportODS
}: AssetCatalogObjectsPanelProps) {
  const { canWriteApm, canAdminInstance } = useAuthPermissions();
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fadeIn">
      {/* Left Panel: Selector + Master List + ODS */}
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <span className="bg-purple-600/10 text-purple-400 text-xs px-2 py-1 rounded font-mono font-bold">CRUD View</span>
            <h3 className="text-sm font-bold text-white">EA Asset Master Catalog</h3>
          </div>

          <select
            aria-label="Objekttyp i katalog"
            value={selectedCatalogType}
            onChange={e => {
              onChangeCatalogType(e.target.value as EAObjectType);
              onSelectEditNode(null);
            }}
            className="bg-slate-950 border border-slate-800 text-xs text-purple-300 font-bold rounded-lg p-2 outline-none focus:border-purple-500"
          >
            <option value="Produktomrade">Produktområden (Domäner)</option>
            <option value="Formaga">Förmågor (L1–L3)</option>
            <option value="Process">Processer (Värdeflöden)</option>
            <option value="Avvikelse">Avvikelser (Dispenser)</option>
            <option value="Applikation">Applikationer (TIME &amp; &tau;)</option>
            <option value="Service">Services (Kontrakt / Glidlager)</option>
            <option value="Komponent">Komponenter (Delade / Styrda)</option>
            <option value="Integration">Integrationer (API/Event)</option>
            <option value="Produkt">Produkter (COTS/SaaS)</option>
            <option value="Information">Information (Data &amp; S/L/Ä)</option>
            <option value="Team">Teams</option>
            <option value="Leverantor">Leverantörer &amp; Motparter</option>
            <option value="Person">Personer (Roller/Ägare)</option>
          </select>
        </div>

        <div className="flex items-center gap-2 bg-slate-950 px-3 py-2 rounded-lg border border-slate-800/80">
          <Search className="w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder={`Sök bland ${selectedCatalogType.toLowerCase()}...`}
            value={searchTerm}
            onChange={e => onChangeSearchTerm(e.target.value)}
            className="bg-transparent text-xs text-white placeholder-slate-500 outline-none w-full"
          />
          <button
            type="button"
            disabled={!canWriteApm}
            onClick={() => onSelectEditNode({ type: selectedCatalogType, name: "", description: "" })}
            className="bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[10px] font-bold px-2.5 py-1.5 rounded flex items-center gap-1 transition-all"
            title={canWriteApm ? "Skapa ny EA-tillgång" : "Kräver skrivrättighet i APM Lens (apm.write)"}
          >
            <PlusCircle className="w-3 h-3" /> Skapa Ny
          </button>
        </div>

        <div className="overflow-x-auto max-h-[220px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 font-bold uppercase tracking-wider bg-slate-950/20 sticky top-0 z-10">
                <th className="py-2 px-3 bg-slate-900">Namn</th>
                <th className="py-2 px-3 bg-slate-900">Beskrivning</th>
                <th className="py-2 px-3 bg-slate-900">Nyckel-attribut</th>
                <th className="py-2 px-3 text-center bg-slate-900">Blast Radius</th>
                <th className="py-2 px-3 text-center bg-slate-900">Redigera</th>
                <th className="py-2 px-3 text-center bg-slate-900">Radera</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {filteredCatalogNodes.map(node => (
                <tr key={node.id} className="hover:bg-slate-800/20 transition-colors">
                  <td className="py-3 px-3 font-extrabold text-white">{node.name}</td>
                  <td className="py-3 px-3 text-slate-400 line-clamp-1 max-w-[200px]">{node.description}</td>
                  <td className="py-3 px-3 font-mono text-[10px]">
                    {node.type === "Produktomrade" && `Tagg: ${node.cloudDomainTag || "–"} | Kostnadsställe: ${node.costCenter || "–"}`}
                    {node.type === "Applikation" && `${node.applicationType || node.deliveryModel || "–"} | \u03C4: ${node.tempo !== undefined ? `${node.tempo}m` : "–"} | SLO: ${node.targetAvailabilitySlo || "–"} | ${node.portfolioAction || "Ej bedömt"}`}
                    {node.type === "Formaga" && (() => {
                      const cov = computeClientCapabilityRealisers(node.id, nodes, edges);
                      return `L${node.level ?? "–"} | Krit: ${node.criticality || "Ej bedömt"} (${node.downtimeImpactPerHourSek !== undefined ? `${(node.downtimeImpactPerHourSek / 1000).toFixed(0)} kSEK/h` : "–"}) | Direkt: ${cov.direct.length}, Ärvd: ${cov.inherited.length}`;
                    })()}
                    {node.type === "Komponent" && `${node.componentType || "Ej bedömt"} | ${node.version ? `v${node.version}` : "–"} | \u03C4: ${node.tempo !== undefined ? `${node.tempo}m` : "–"} | Radar: ${node.techRadarStatus || "Ej bedömt"}`}
                    {node.type === "Information" && `GDPR: ${node.gdpr === true ? "Ja" : node.gdpr === false ? "Nej" : "–"}, ${node.confidentiality || node.security || "Ej bedömt"}, NIS2: ${node.nis2Scope === true ? "Ja" : node.nis2Scope === false ? "Nej" : "–"}`}
                    {node.type === "Produkt" && `SLA: ${node.slaAvailability || "–"}, ${node.productCategory || "–"}${node.ownerTeamId ? ` | Team: ${nodes.find(n => n.id === node.ownerTeamId)?.name?.replace("Team ", "") || node.ownerTeamId}` : ""}`}
                    {node.type === "Team" && `${node.teamType || "–"} | Slack: ${node.slackChannel || "–"} | Kostnad: ${node.costCenter || "–"}`}
                    {node.type === "Leverantor" && `${node.organisationType || "–"} | ${node.countryOfOrigin || "–"} | Risk: ${node.supplierRiskLevel || "Ej bedömt"}`}
                    {node.type === "Person" && `Roll: ${node.roleTitle || "–"}, E-post: ${node.email || "–"} (${node.employmentType || "–"})`}
                    {node.type === "Integration" && `${node.integrationPattern || node.integrationType || "–"}, Prot: ${node.protocol || "–"}, \u03C4: ${node.tempo !== undefined ? `${node.tempo}m` : "–"}`}
                    {node.type === "Service" && `${node.serviceType || "–"} | \u03C4: ${node.tempo !== undefined ? `${node.tempo}m` : "–"} | SLO: ${node.targetAvailabilitySlo || "–"} | ${node.portfolioAction || "Ej bedömt"}`}
                    {node.type === "Process" && `${node.code || "–"} | Kategori: ${node.processCategory || "–"}${node.ownerPersonId ? ` | Ägare: ${nodes.find(n => n.id === node.ownerPersonId)?.name || node.ownerPersonId}` : ""}`}
                    {node.type === "Avvikelse" && `${node.code || "–"} | ${node.exceptionDomain || "–"} | ${node.severity || "–"} | ${node.status || "–"}${node.expiresAt ? ` | Utgår: ${node.expiresAt}` : ""}`}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <button
                      onClick={() => {
                        onSelectEditNode(null);
                        onSelectBlastRadiusNode(node.id);
                      }}
                      className={`text-[10px] px-2 py-0.5 rounded border font-bold flex items-center gap-1 mx-auto transition-all ${
                        selectedBlastRadiusNodeId === node.id
                          ? "bg-purple-600/20 text-purple-400 border-purple-500/40"
                          : "bg-slate-950/40 text-slate-400 border-slate-800 hover:border-purple-500/30 hover:text-purple-400"
                      }`}
                    >
                      <Activity className="w-3 h-3" /> Analysera
                    </button>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <button
                      type="button"
                      disabled={!canWriteApm}
                      onClick={() => {
                        onSelectBlastRadiusNode(null);
                        onSelectEditNode(node);
                      }}
                      className="text-purple-400 hover:text-purple-300 disabled:opacity-40 disabled:cursor-not-allowed font-bold hover:underline"
                    >
                      Redigera
                    </button>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <button
                      type="button"
                      disabled={!canWriteApm}
                      onClick={() => void onDeleteNode(node.id)}
                      className="text-slate-500 hover:text-rose-400 disabled:opacity-40 disabled:cursor-not-allowed p-1 rounded hover:bg-slate-800 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* ODS Import / Export Subpanel */}
        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800/80 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800/60 pb-2">
            <h4 className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
              <Database className="w-4 h-4" /> ODS Spreadsheet Integration
            </h4>
            <span className="text-[9px] bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-slate-500 font-mono">Format: OpenDocument (.ods)</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <span className="text-[10px] text-slate-400 font-bold block uppercase tracking-wider">1. Exportera katalogblad</span>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                {Object.keys(exportSelections).map(typeKey => (
                  <div key={typeKey} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      id={`export-chk-${typeKey}`}
                      checked={exportSelections[typeKey as EAObjectType]}
                      onChange={e => onChangeExportSelections(prev => ({ ...prev, [typeKey]: e.target.checked }))}
                      className="w-3 h-3 rounded text-purple-600 bg-slate-900 border-slate-800"
                    />
                    <label htmlFor={`export-chk-${typeKey}`} className="text-slate-300 truncate">{typeKey}</label>
                  </div>
                ))}
              </div>
              <button
                onClick={() => void onExportODS()}
                className="w-full py-1.5 bg-purple-600 hover:bg-purple-500 text-[10px] font-bold text-white rounded transition-colors flex items-center justify-center gap-1"
              >
                <Network className="w-3.5 h-3.5 text-white" /> Exportera ODS-fil
              </button>
            </div>

            <div className="space-y-3 border-t md:border-t-0 md:border-l border-slate-800/80 pt-3 md:pt-0 md:pl-4 flex flex-col justify-between">
              <div>
                <span className="text-[10px] text-slate-400 font-bold block uppercase tracking-wider">2. Importera kalkylblad</span>
                <p className="text-[10px] text-slate-500 leading-relaxed mt-1">
                  Ladda upp en exporterad .ods-fil (eller Excel). Blad namngivna efter objekttyper (ex: Applikationer) kommer läsas av reaktivt.
                </p>
              </div>
              <div className="relative">
                <input
                  type="file"
                  accept=".ods, .xlsx"
                  disabled={!canAdminInstance}
                  onChange={onImportODS}
                  id="ods-import-file"
                  className="hidden"
                />
                <label
                  htmlFor="ods-import-file"
                  className={`w-full py-2 bg-slate-900 text-[10px] font-bold text-purple-300 border border-purple-500/25 rounded transition-colors flex items-center justify-center gap-1 ${
                    canAdminInstance ? "hover:bg-slate-800 cursor-pointer" : "opacity-40 cursor-not-allowed"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-purple-400" /> Välj ODS/Excel fil
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Panel: Adaptive CRUD Editor Form or Blast Radius */}
      <AssetCatalogNodeEditor
        nodes={nodes}
        edges={edges}
        selectedCatalogType={selectedCatalogType}
        editingNode={editingNode}
        onChangeEditingNode={updater => onSelectEditNode(updater(editingNode))}
        onCancelEdit={() => onSelectEditNode(null)}
        onSaveNode={onSaveNode}
        selectedBlastRadiusNodeId={selectedBlastRadiusNodeId}
        blastRadiusData={blastRadiusData}
        loadingBlastRadius={loadingBlastRadius}
        onCloseBlastRadius={() => onSelectBlastRadiusNode(null)}
        onDiscussBlastRadius={onDiscussBlastRadius}
      />
    </div>
  );
}
