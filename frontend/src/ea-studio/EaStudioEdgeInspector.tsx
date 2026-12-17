import type { Dispatch, SetStateAction } from "react";
import type { Edge } from "reactflow";
import { relationTypes } from "./architectureModel";

export interface EaStudioEdgeInspectorProps {
  selectedEdge: Edge | undefined;
  setSelectedEdgeId: Dispatch<SetStateAction<string | null>>;
  handleUpdateEdgeLabel: (text: string) => void;
  handleUpdateEdgeRelationType: (relationType: string) => void;
  handleUpdateEdgeIntegrationField: (field: string, value: string) => void;
  handleUpdateEdgeRouting: (routing: "orthogonal" | "smooth" | "straight") => void;
  handleClearEdgeWaypoints: () => void;
  handleUpdateEdgeStyle: (styleType: "solid" | "dashed" | "thick") => void;
  handleUpdateEdgeColor: (colorHex: string) => void;
  handleUpdateEdgeDirection: (direction: "forward" | "reverse" | "both" | "none") => void;
  handleDeleteSelectedEdge: () => void;
}

export function EaStudioEdgeInspector({
  selectedEdge,
  setSelectedEdgeId,
  handleUpdateEdgeLabel,
  handleUpdateEdgeRelationType,
  handleUpdateEdgeIntegrationField,
  handleUpdateEdgeRouting,
  handleClearEdgeWaypoints,
  handleUpdateEdgeStyle,
  handleUpdateEdgeColor,
  handleUpdateEdgeDirection,
  handleDeleteSelectedEdge
}: EaStudioEdgeInspectorProps) {
  return (
    <>
      <p className="text-[10px] text-slate-500">Du har markerat en pil. Redigera dess etikett, linje-stil, färg och riktning.</p>

      <div className="space-y-4 text-xs mt-3">
        {/* Edge Label Input */}
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Kopplings-etikett (Text på pil)</label>
          <input
            type="text"
            placeholder="ex: REST (JSON), asynkront..."
            value={(selectedEdge?.label as string) || ""}
            onChange={e => handleUpdateEdgeLabel(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 font-bold"
          />
        </div>

        {/* Relation Type Selector (Issue #5) */}
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Relationstyp (ArchiMate)</label>
          <select
            value={selectedEdge?.data?.relationType || "association"}
            onChange={e => handleUpdateEdgeRelationType(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white outline-none focus:border-purple-500 text-xs font-bold"
          >
            {relationTypes.map(r => (
              <option key={r.kind} value={r.kind}>{r.label} ({r.kind})</option>
            ))}
            <option value="dependsOn">Kritiskt beroende (Blast Radius)</option>
            <option value="dataFlow">Dataflöde / Integration</option>
            <option value="replaces">Ersätts av (Generationsväxling)</option>
          </select>
        </div>

        {/* Rationale when relationType === 'replaces' (#81) */}
        {selectedEdge?.data?.relationType === "replaces" && (
          <div className="p-3 bg-orange-950/30 rounded-xl border border-orange-500/40 space-y-1.5">
            <label className="text-[9px] uppercase font-extrabold text-orange-300 block">
              Motivering till ersättning (Ersätts av)
            </label>
            <input
              type="text"
              placeholder="Varför ersätts detta objekt? (följer med till Initiativ)..."
              value={selectedEdge?.data?.rationale || ""}
              onChange={e => handleUpdateEdgeIntegrationField("rationale", e.target.value)}
              className="w-full bg-slate-950 border border-orange-500/40 rounded p-1.5 text-white text-[11px] outline-none"
            />
          </div>
        )}

        {/* Routing Style (Issue #3) */}
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Ruttning (Routing)</label>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: "orthogonal", label: "90° Vinkel" },
              { id: "smooth", label: "Kurva" },
              { id: "straight", label: "Rak" }
            ] as const).map(r => (
              <button
                key={r.id}
                type="button"
                onClick={() => handleUpdateEdgeRouting(r.id)}
                className={`py-1.5 rounded border text-center text-[10px] font-bold transition-all ${
                  (selectedEdge?.data?.routing || "orthogonal") === r.id
                    ? "bg-purple-950/40 border-purple-500 text-purple-300"
                    : "bg-slate-950/40 border-slate-800 text-slate-400 hover:border-slate-700"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Integration Details (Only for data/integration flows) */}
        {["dataFlow", "DATA_FLOW", "accesses", "creates"].includes(selectedEdge?.data?.relationType || "") && (
          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase font-extrabold text-sky-400 tracking-wider">Integrationsdetaljer</span>
              <span className="text-[8px] bg-slate-800 px-1.5 py-0.5 rounded text-slate-400 font-mono">APM</span>
            </div>

            <div>
              <label className="text-[9px] uppercase font-bold text-slate-500 block mb-1">Kanonisk vy (Perspektiv)</label>
              <div className="grid grid-cols-2 gap-1.5">
                {["Publisher", "Subscriber"].map(persp => (
                  <button
                    key={persp}
                    type="button"
                    onClick={() => handleUpdateEdgeIntegrationField("recordPerspective", persp)}
                    className={`py-1 rounded border text-[9px] font-bold transition-all ${
                      (selectedEdge?.data?.recordPerspective || "Publisher") === persp
                        ? "bg-sky-950/40 border-sky-500 text-sky-300"
                        : "bg-slate-950 border-slate-800 text-slate-500"
                    }`}
                  >
                    {persp === "Publisher" ? "Utgivare (Kanonisk)" : "Prenumerant"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[9px] uppercase font-bold text-slate-500 block mb-1">Protokoll</label>
              <select
                value={selectedEdge?.data?.protocol || "HTTP/REST"}
                onChange={e => handleUpdateEdgeIntegrationField("protocol", e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded p-1.5 text-white outline-none focus:border-sky-500 text-[10px] font-mono"
              >
                <option value="HTTP/REST">HTTP / REST</option>
                <option value="Kafka">Apache Kafka</option>
                <option value="AMQP">AMQP / RabbitMQ</option>
                <option value="gRPC">gRPC</option>
                <option value="SFTP">SFTP / Batch</option>
                <option value="SQL">SQL Direct</option>
                <option value="OIDC">OIDC / OAuth2</option>
              </select>
            </div>

            <div>
              <label className="text-[9px] uppercase font-bold text-slate-500 block mb-1">Initiering</label>
              <div className="grid grid-cols-2 gap-1.5">
                {["Push", "Pull"].map(init => (
                  <button
                    key={init}
                    type="button"
                    onClick={() => handleUpdateEdgeIntegrationField("initiation", init)}
                    className={`py-1 rounded border text-[9px] font-bold transition-all ${
                      (selectedEdge?.data?.initiation || "Push") === init
                        ? "bg-sky-950/40 border-sky-500 text-sky-300"
                        : "bg-slate-950 border-slate-800 text-slate-500"
                    }`}
                  >
                    {init}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Waypoints management (Issue #3) */}
        {Boolean(selectedEdge?.data?.waypoints?.length) && (
          <div>
            <button
              type="button"
              onClick={handleClearEdgeWaypoints}
              className="w-full py-1.5 px-3 bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 rounded text-[10px] font-bold transition-colors"
            >
              Rensa manuella brytpunkter ({selectedEdge?.data?.waypoints?.length})
            </button>
          </div>
        )}

        {/* Edge Stroke Style Picker */}
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Linje-stil</label>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => handleUpdateEdgeStyle("solid")}
              className={`py-2 rounded border text-center text-[10px] font-bold transition-all ${
                !(selectedEdge?.style?.strokeDasharray) && (Number(selectedEdge?.style?.strokeWidth) || 2) < 4
                  ? "bg-slate-950 border-purple-500 text-purple-400"
                  : "bg-slate-950/40 border-slate-800 text-slate-500 hover:border-slate-700"
              }`}
            >
              Heldragen
            </button>
            <button
              type="button"
              onClick={() => handleUpdateEdgeStyle("dashed")}
              className={`py-2 rounded border text-center text-[10px] font-bold transition-all ${
                selectedEdge?.style?.strokeDasharray
                  ? "bg-slate-950 border-purple-500 text-purple-400"
                  : "bg-slate-950/40 border-slate-800 text-slate-500 hover:border-slate-700"
              }`}
            >
              Streckad
            </button>
            <button
              type="button"
              onClick={() => handleUpdateEdgeStyle("thick")}
              className={`py-2 rounded border text-center text-[10px] font-bold transition-all ${
                (Number(selectedEdge?.style?.strokeWidth) || 2) >= 4
                  ? "bg-slate-950 border-purple-500 text-purple-400"
                  : "bg-slate-950/40 border-slate-800 text-slate-500 hover:border-slate-700"
              }`}
            >
              Tjock
            </button>
          </div>
        </div>

        {/* Edge Color Picker */}
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Linjefärg</label>
          <div className="flex gap-2">
            {[
              { hex: "#64748b", bg: "bg-slate-500" },
              { hex: "#a855f7", bg: "bg-purple-500" },
              { hex: "#10b981", bg: "bg-emerald-500" },
              { hex: "#f43f5e", bg: "bg-rose-500" }
            ].map(col => (
              <button
                key={col.hex}
                type="button"
                onClick={() => handleUpdateEdgeColor(col.hex)}
                className={`w-5 h-5 rounded-full ${col.bg} border transition-all ${
                  (selectedEdge?.style?.stroke === col.hex)
                    ? "ring-2 ring-purple-500 border-white scale-110"
                    : "border-slate-800"
                }`}
              />
            ))}
          </div>
        </div>

        {/* Edge Direction */}
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5">Pilens riktning</span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => handleUpdateEdgeDirection("forward")}
              className={`py-2 rounded border text-center transition-all ${
                selectedEdge?.markerEnd && !selectedEdge?.markerStart
                  ? "bg-purple-950/40 border-purple-500 text-purple-300"
                  : "bg-slate-950/30 border-slate-800 text-slate-400"
              }`}
            >
              Envägs (&rarr;)
            </button>
            <button
              type="button"
              onClick={() => handleUpdateEdgeDirection("reverse")}
              className={`py-2 rounded border text-center transition-all ${
                selectedEdge?.markerStart && !selectedEdge?.markerEnd
                  ? "bg-purple-950/40 border-purple-500 text-purple-300"
                  : "bg-slate-950/30 border-slate-800 text-slate-400"
              }`}
            >
              Omvänd (&larr;)
            </button>
            <button
              type="button"
              onClick={() => handleUpdateEdgeDirection("both")}
              className={`py-2 rounded border text-center transition-all ${
                selectedEdge?.markerStart && selectedEdge?.markerEnd
                  ? "bg-purple-950/40 border-purple-500 text-purple-300"
                  : "bg-slate-950/30 border-slate-800 text-slate-400"
              }`}
            >
              Dubbel (&harr;)
            </button>
            <button
              type="button"
              onClick={() => handleUpdateEdgeDirection("none")}
              className={`py-2 rounded border text-center transition-all ${
                !selectedEdge?.markerStart && !selectedEdge?.markerEnd
                  ? "bg-purple-950/40 border-purple-500 text-purple-300"
                  : "bg-slate-950/30 border-slate-800 text-slate-400"
              }`}
            >
              Streck (&mdash;)
            </button>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={handleDeleteSelectedEdge}
            className="w-full bg-rose-600 hover:bg-rose-500 text-white font-extrabold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1.5 shadow shadow-rose-600/10"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
            Ta bort koppling (Pil)
          </button>
        </div>

        <button
          type="button"
          onClick={() => setSelectedEdgeId(null)}
          className="w-full bg-slate-800 hover:bg-slate-700 text-slate-400 font-bold py-1.5 rounded text-[10px] transition-colors border border-slate-800"
        >
          Avmarkera koppling
        </button>
      </div>
    </>
  );
}
