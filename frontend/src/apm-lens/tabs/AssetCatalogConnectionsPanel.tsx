import { GitBranch, PlusCircle, Trash2 } from "../ApmIcons";
import { SearchableCombobox } from "../SearchableCombobox";
import type { EAEdge, EAEdgeType, EANode } from "../apmQuestionsCatalog";

interface AssetCatalogConnectionsPanelProps {
  nodes: EANode[];
  edges: EAEdge[];
  newEdgeSourceId: string;
  onChangeNewEdgeSourceId: (val: string) => void;
  newEdgeTargetId: string;
  onChangeNewEdgeTargetId: (val: string) => void;
  newEdgeType: EAEdgeType;
  onChangeNewEdgeType: (val: EAEdgeType) => void;
  newEdgeCoupling: number;
  onChangeNewEdgeCoupling: (val: number) => void;
  newEdgeContract: string;
  onChangeNewEdgeContract: (val: string) => void;
  onCreateEdge: () => Promise<void>;
  onDeleteEdge: (edge: EAEdge, srcName: string, tgtName: string) => Promise<void>;
}

export function AssetCatalogConnectionsPanel({
  nodes,
  edges,
  newEdgeSourceId,
  onChangeNewEdgeSourceId,
  newEdgeTargetId,
  onChangeNewEdgeTargetId,
  newEdgeType,
  onChangeNewEdgeType,
  newEdgeCoupling,
  onChangeNewEdgeCoupling,
  newEdgeContract,
  onChangeNewEdgeContract,
  onCreateEdge,
  onDeleteEdge
}: AssetCatalogConnectionsPanelProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fadeIn">
      {/* Left: Master Connection Table */}
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-800 pb-3">
          <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
            <GitBranch className="w-4 h-4 text-purple-400" />
            Aktiva Kopplingar i grafen ({edges.length} relationer)
          </h4>
          <span className="text-[10px] text-slate-500 font-mono">Tredimensionell relationell integritet</span>
        </div>

        <div className="overflow-x-auto max-h-[350px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 font-bold uppercase tracking-wider bg-slate-950/20 sticky top-0 z-10">
                <th className="py-2.5 px-3 bg-slate-900">Källa (Nod)</th>
                <th className="py-2.5 px-3 bg-slate-900 text-center">Relationstyp</th>
                <th className="py-2.5 px-3 bg-slate-900">Mål (Nod)</th>
                <th className="py-2.5 px-3 bg-slate-900">Söm-detaljer</th>
                <th className="py-2.5 px-3 text-center bg-slate-900">Koppla bort</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {edges.map(edge => {
                const src = nodes.find(n => n.id === edge.sourceId);
                const tgt = nodes.find(n => n.id === edge.targetId);
                if (!src || !tgt) return null;
                return (
                  <tr key={edge.id} className="hover:bg-slate-800/20 transition-colors">
                    <td className="py-3 px-3">
                      <div className="flex flex-col">
                        <span className="font-extrabold text-white">{src.name}</span>
                        <span className="text-[9px] text-slate-500 font-mono">{src.type}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-black border ${
                        edge.type === "INTEGRATES" ? "bg-rose-500/10 text-rose-400 border-rose-500/20" :
                        edge.type === "REALISES" ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" :
                        "bg-slate-800 text-slate-400 border-slate-700"
                      }`}>
                        {edge.type}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-col">
                        <span className="font-extrabold text-white">{tgt.name}</span>
                        <span className="text-[9px] text-slate-500 font-mono">{tgt.type}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-400 font-mono text-[10px]">
                      {edge.type === "INTEGRATES" && `K = ${edge.coupling || 0.5}, contract: "${edge.kontrakt || "REST"}"`}
                      {edge.type === "COMPOSED_OF" && "Intern komponentuppbyggnad (Består av)"}
                      {edge.type === "DEPENDS_ON" && "Delat plattformsberoende (Använder)"}
                      {edge.type === "COMMERCIALIZED_AS" && "Kommersiell produktlicens"}
                      {edge.type === "REALISES" && "Realiserar kapabilitet"}
                      {edge.type === "BELONGS_TO_DOMAIN" && "Produktområdes-koppling"}
                      {edge.type === "MASTER_OF" && "Auktoritär Masterkälla"}
                      {edge.type === "OWNED_BY" && "Organisatoriskt ägande"}
                      {edge.type === "SUPPLIED_BY" && "Extern leverantör"}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={() => void onDeleteEdge(edge, src.name, tgt.name)}
                        className="text-slate-500 hover:text-rose-400 p-1 rounded hover:bg-slate-800 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right: Create Connection Form */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md flex flex-col justify-between">
        <form
          onSubmit={async e => {
            e.preventDefault();
            await onCreateEdge();
          }}
          className="space-y-4"
        >
          <div className="border-b border-slate-800 pb-2">
            <span className="text-[9px] text-purple-400 font-extrabold uppercase tracking-widest block">Koppla noder</span>
            <h4 className="text-sm font-bold text-white">Etablera Ny Relation</h4>
          </div>

          <div className="space-y-3 text-xs">
            <SearchableCombobox
              label="Käll-nod (Source)"
              value={newEdgeSourceId}
              onChange={onChangeNewEdgeSourceId}
              options={nodes}
              placeholder="Sök käll-nod..."
            />

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Relationstyp (Edge Type)</label>
              <select
                value={newEdgeType}
                onChange={e => onChangeNewEdgeType(e.target.value as EAEdgeType)}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500"
              >
                <option value="INTEGRATES">INTEGRATES (Direktintegration – skjuvning)</option>
                <option value="EXPOSES_SERVICE">EXPOSES_SERVICE (Applikation exponerar Service)</option>
                <option value="CONSUMES_SERVICE">CONSUMES_SERVICE (Applikation konsumerar Service / Glidlager)</option>
                <option value="DEPENDS_ON">DEPENDS_ON (Använder delad Komponent – skjuvning)</option>
                <option value="COMPOSED_OF">COMPOSED_OF (Består av logisk Komponent)</option>
                <option value="COMMERCIALIZED_AS">COMMERCIALIZED_AS (Kopplad till kommersiell Produkt)</option>
                <option value="REALISES">REALISES (Realiserar Förmåga direkt)</option>
                <option value="BELONGS_TO_DOMAIN">BELONGS_TO_DOMAIN (Tillhör Produktområde)</option>
                <option value="MASTER_OF">MASTER_OF (System of Record för Information)</option>
                <option value="OWNED_BY">OWNED_BY (Tilldelat Team)</option>
                <option value="SUPPLIED_BY">SUPPLIED_BY (Levereras av Leverantör)</option>
              </select>
            </div>

            <SearchableCombobox
              label="Mål-nod (Target)"
              value={newEdgeTargetId}
              onChange={onChangeNewEdgeTargetId}
              options={nodes}
              placeholder="Sök målnod..."
            />

            {newEdgeType === "INTEGRATES" && (
              <div className="bg-slate-950 p-3 rounded border border-slate-800 space-y-3 animate-fadeIn">
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-[10px] uppercase font-bold text-slate-500 block">Kopplingsfaktor (K)</label>
                    <span className="font-mono text-[10px] text-purple-400 font-bold">{newEdgeCoupling}</span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="1.0"
                    step="0.05"
                    value={newEdgeCoupling}
                    onChange={e => onChangeNewEdgeCoupling(Number(e.target.value))}
                    className="w-full accent-purple-600 bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Gränssnittskontrakt (Interface)</label>
                  <input
                    type="text"
                    placeholder="ex: REST API, gRPC, COBOL Direct"
                    value={newEdgeContract}
                    onChange={e => onChangeNewEdgeContract(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded p-1.5 text-white outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1.5"
          >
            <PlusCircle className="w-4 h-4" /> Etablera relation
          </button>
        </form>
      </div>
    </div>
  );
}
