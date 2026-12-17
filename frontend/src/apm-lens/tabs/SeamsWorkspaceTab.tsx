import { Sparkles } from "../ApmIcons";

export interface SeamSummaryRow {
  id: string;
  srcName: string;
  srcType: string;
  srcTempo: number;
  tgtName: string;
  tgtType: string;
  tgtTempo: number;
  seamCategory: string;
  delta: number;
  coupling: number;
  shear: number;
  drag?: string;
  kontrakt?: string;
}

interface SeamsWorkspaceTabProps {
  filteredSeams: SeamSummaryRow[];
  selectedSeamId: string;
  onSelectSeam: (id: string) => void;
  seamCategoryFilter: string;
  onChangeSeamCategoryFilter: (cat: string) => void;
  shearFilter: "all" | "critical" | "stable";
  onChangeShearFilter: (filter: "all" | "critical" | "stable") => void;
  activeCalculatedSeam: SeamSummaryRow | undefined;
  onApplySeamMove: (edgeId: string, actionType: "Isolera" | "Synkronisera" | "Klyva" | "Sammanfoga") => void;
}

export function SeamsWorkspaceTab({
  filteredSeams,
  selectedSeamId,
  onSelectSeam,
  seamCategoryFilter,
  onChangeSeamCategoryFilter,
  shearFilter,
  onChangeShearFilter,
  activeCalculatedSeam,
  onApplySeamMove
}: SeamsWorkspaceTabProps) {
  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Introduction to Seams Metamodel */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-gradient-to-br from-purple-950/20 to-slate-900 border border-purple-500/20 rounded-xl p-5 md:col-span-1 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="text-yellow-400 w-4 h-4 animate-pulse" />
              <span className="text-[10px] uppercase font-extrabold tracking-widest text-purple-400">Matematisk EA-Lins</span>
            </div>
            <h4 className="text-sm font-black text-white mb-2">Formeln för skjuvning</h4>
            <p className="text-[11px] text-slate-300 leading-relaxed mb-4">
              Skjuvning (<span className="text-purple-400 font-bold font-mono">S</span>) uppstår på integrations-sömmarna (INTEGRATES-kanterna) mellan Applikations-noder i olika tempo. Stark koppling slits isär av förändringstryck.
            </p>
            <div className="bg-slate-950/80 p-3 rounded-lg border border-slate-800 font-mono text-[11px] space-y-1.5 text-slate-300">
              <div className="flex justify-between">
                <span>Tempo (&tau;):</span>
                <span className="text-purple-400 font-bold">&Auml;ndringsintervall</span>
              </div>
              <div className="flex justify-between">
                <span>Klyfta (&Delta;):</span>
                <span className="text-purple-400 font-bold">|log&tau;_a - log&tau;_b|</span>
              </div>
              <div className="flex justify-between">
                <span>Koppling (K):</span>
                <span className="text-purple-400 font-bold">Sam&auml;ndringsandel</span>
              </div>
              <div className="border-t border-slate-800/80 pt-1 flex justify-between text-white font-bold">
                <span>Skjuvning S:</span>
                <span className="text-yellow-400">K &times; &Delta;</span>
              </div>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-800 text-[10px] text-slate-400 flex justify-between">
            <span>Skjuvbudget S_max:</span>
            <span className="text-yellow-400 font-bold font-mono">0.35</span>
          </div>
        </div>

        {/* Sömkarta Table */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 md:col-span-2 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-800 pb-2">
            <h4 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Polymorf Sömkarta ({filteredSeams.length} sömmar i grafen)</h4>
            <div className="flex flex-wrap gap-1.5 items-center">
              <select
                value={seamCategoryFilter}
                onChange={e => onChangeSeamCategoryFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[10px] font-bold text-slate-300 outline-none"
              >
                <option value="ALL">Alla skjuvningskategorier</option>
                <option value="Integrationsskjuvning">Integrationsskjuvning</option>
                <option value="Kontraktsskjuvning (Glidlager)">Kontraktsskjuvning (Glidlager)</option>
                <option value="Beroendeskjuvning (Plattform)">Beroendeskjuvning (Plattform)</option>
              </select>
              <button
                onClick={() => onChangeShearFilter("all")}
                className={`px-2 py-1 rounded text-[10px] font-bold ${shearFilter === "all" ? "bg-purple-600 text-white" : "bg-slate-950 text-slate-400 border border-slate-800"}`}
              >
                Alla
              </button>
              <button
                onClick={() => onChangeShearFilter("critical")}
                className={`px-2 py-1 rounded text-[10px] font-bold ${shearFilter === "critical" ? "bg-rose-600 text-white" : "bg-slate-950 text-slate-400 border border-slate-800"}`}
              >
                Risk-sömmar
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[240px] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500 font-bold uppercase tracking-wider bg-slate-950/20 sticky top-0 z-10">
                  <th className="py-2.5 px-2 bg-slate-900">Källa (&tau;)</th>
                  <th className="py-2.5 px-2 bg-slate-900">Mottagare (&tau;)</th>
                  <th className="py-2.5 px-2 bg-slate-900">Kategori</th>
                  <th className="py-2.5 px-2 text-center bg-slate-900">Klyfta (&Delta;)</th>
                  <th className="py-2.5 px-2 text-center bg-slate-900">Koppling (K)</th>
                  <th className="py-2.5 px-2 text-center bg-slate-900">Skjuvning (S)</th>
                  <th className="py-2.5 px-2 text-center bg-slate-900">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50 font-sans">
                {filteredSeams.map(seam => {
                  const isHigh = seam.shear > 0.35;
                  const isSelected = selectedSeamId === seam.id;
                  return (
                    <tr
                      key={seam.id}
                      onClick={() => onSelectSeam(seam.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-purple-950/25 border-l-2 border-purple-500 font-medium" : "hover:bg-slate-800/25"
                      }`}
                    >
                      <td className="py-3 px-2">
                        <div className="flex flex-col">
                          <span className="text-white font-semibold">{seam.srcName}</span>
                          <span className="text-[10px] text-slate-400 font-mono">{seam.srcType} &bull; &tau; = {seam.srcTempo} m&aring;n</span>
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex flex-col">
                          <span className="text-white font-semibold">{seam.tgtName}</span>
                          <span className="text-[10px] text-slate-400 font-mono">{seam.tgtType} &bull; &tau; = {seam.tgtTempo} m&aring;n</span>
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[9px] text-purple-300 font-mono">
                          {seam.seamCategory}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-center font-mono text-slate-300 font-bold">{seam.delta}</td>
                      <td className="py-3 px-2 text-center font-mono text-slate-300">{seam.coupling}</td>
                      <td className={`py-3 px-2 text-center font-mono font-bold ${isHigh ? "text-rose-400 animate-pulse" : "text-emerald-400"}`}>
                        {seam.shear}
                      </td>
                      <td className="py-3 px-2 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                          isHigh ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                        }`}>
                          {isHigh ? "Rivningsrisk" : "Stabil söm"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Four Architectural Moves Sandbox */}
      {activeCalculatedSeam && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-md space-y-4">
          <div className="flex justify-between items-start border-b border-slate-800 pb-3">
            <div>
              <span className="text-[10px] text-purple-400 font-bold uppercase tracking-wider block mb-0.5">Sömsandbox: Modellera strukturella drag</span>
              <h4 className="text-sm font-extrabold text-white">
                Aktiv söm: {activeCalculatedSeam.srcName} &rarr; {activeCalculatedSeam.tgtName}
              </h4>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-500 font-mono block">Beräknad skjuvbelastning</span>
              <span className={`text-sm font-black font-mono ${activeCalculatedSeam.shear > 0.35 ? "text-rose-400" : "text-emerald-400"}`}>
                S = {activeCalculatedSeam.shear} {activeCalculatedSeam.shear > 0.35 ? "(Budget överskriden!)" : "(Godkänd)"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800/80 flex flex-col justify-between space-y-3">
              <div>
                <span className="text-[10px] text-purple-400 font-extrabold uppercase tracking-widest block mb-1">Drag 1: Isolera</span>
                <h5 className="text-xs font-bold text-white mb-1">Sänk koppling (K)</h5>
                <p className="text-[11px] text-slate-400 leading-relaxed">Bygg ett versionerat API, händelsekö, eller Anti-Corruption Layer (ACL). Låter båda behålla sina temponen men frikopplar spridningen.</p>
              </div>
              <button
                onClick={() => onApplySeamMove(activeCalculatedSeam.id, "Isolera")}
                disabled={activeCalculatedSeam.drag === "Isolera"}
                className="w-full py-1.5 bg-purple-600 hover:bg-purple-500 disabled:bg-slate-800 disabled:text-slate-500 text-[11px] font-bold text-white rounded transition-colors"
              >
                {activeCalculatedSeam.drag === "Isolera" ? "Isolerad & Säkrad" : "Isolera söm"}
              </button>
            </div>

            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800/80 flex flex-col justify-between space-y-3">
              <div>
                <span className="text-[10px] text-amber-400 font-extrabold uppercase tracking-widest block mb-1">Drag 2: Synkronisera</span>
                <h5 className="text-xs font-bold text-white mb-1">Krymp klyfta (&Delta;)</h5>
                <p className="text-[11px] text-slate-400 leading-relaxed">Flytta den långsamma sidans tempo närmare den snabba genom att bädda in jurister, säkerhetsspecialister eller automatisera regeltester i produktteamet.</p>
              </div>
              <button
                onClick={() => onApplySeamMove(activeCalculatedSeam.id, "Synkronisera")}
                disabled={activeCalculatedSeam.drag === "Synkronisera"}
                className="w-full py-1.5 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500 text-[11px] font-bold text-white rounded transition-colors"
              >
                {activeCalculatedSeam.drag === "Synkronisera" ? "Synkroniserad" : "Synkronisera tempo"}
              </button>
            </div>

            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800/80 flex flex-col justify-between space-y-3">
              <div>
                <span className="text-[10px] text-blue-400 font-extrabold uppercase tracking-widest block mb-1">Drag 3: Klyva</span>
                <h5 className="text-xs font-bold text-white mb-1">Dela bimodal nod</h5>
                <p className="text-[11px] text-slate-400 leading-relaxed">Om en nod uppvisar dubbla takter (bimodal fördelning), klyvs den i en snabb front-nod och en långsam, robust kärn-nod som frikopplas internt.</p>
              </div>
              <button
                onClick={() => onApplySeamMove(activeCalculatedSeam.id, "Klyva")}
                disabled={!!(activeCalculatedSeam.drag && activeCalculatedSeam.drag.startsWith("Klyvd"))}
                className="w-full py-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-[11px] font-bold text-white rounded transition-colors"
              >
                {activeCalculatedSeam.drag && activeCalculatedSeam.drag.startsWith("Klyvd") ? "Nod Klyvd" : "Klyv system"}
              </button>
            </div>

            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800/80 flex flex-col justify-between space-y-3">
              <div>
                <span className="text-[10px] text-slate-500 font-extrabold uppercase tracking-widest block mb-1">Drag 4: Sammanfoga</span>
                <h5 className="text-xs font-bold text-white mb-1">Ta bort fossil söm</h5>
                <p className="text-[11px] text-slate-400 leading-relaxed">Om två noder rör sig i samma tempo (&Delta; &lt; 0.3) men är separerade av historiska skäl, sammanfogas de för att spara mötes- och samordningskostnader.</p>
              </div>
              <button
                onClick={() => onApplySeamMove(activeCalculatedSeam.id, "Sammanfoga")}
                className="w-full py-1.5 bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-300 rounded transition-colors"
              >
                Sammanfoga söm
              </button>
            </div>
          </div>

          <div className="bg-slate-950 p-3 rounded-lg border border-slate-800 flex justify-between items-center text-[11px] text-slate-400">
            <div>
              <span className="font-bold text-slate-300">Aktiva sömkontrakt:</span> {activeCalculatedSeam.kontrakt}
            </div>
            <div className="font-mono text-[10px]">Långsiktig sömhorisont: {activeCalculatedSeam.tgtTempo} m&aring;nader</div>
          </div>
        </div>
      )}
    </div>
  );
}
