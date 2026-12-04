import { useState, useMemo } from "react";
import type { Node, Edge } from "reactflow";

type Perspective = "crud_business" | "crud_application" | "coverage" | "strategy";

const letters: Record<string, string> = { creates: "S", reads: "L", updates: "Ä", accesses: "•" };
const relationLabels: Record<string, string> = {
  creates: "Skapar",
  reads: "Läser",
  updates: "Ändrar",
  accesses: "Använder information",
  realizes: "Realiserar",
  supports: "Stödjer",
  precedes: "Kommer före"
};

export function TraceabilityMatrixModal({
  isOpen,
  onClose,
  nodes,
  edges,
  onNavigateToNode
}: {
  isOpen: boolean;
  onClose: () => void;
  nodes: Node[];
  edges: Edge[];
  onNavigateToNode: (id: string) => void;
}) {
  const [perspective, setPerspective] = useState<Perspective>("crud_business");

  // Calculate matrix rows, columns and cell relationships
  const matrix = useMemo(() => {
    const cells = new Map<string, Set<string>>();

    let rowNodes: Node[] = [];
    let colNodes: Node[] = [];

    if (perspective === "crud_business") {
      rowNodes = nodes.filter(n => ["process", "processNode", "businessService", "serviceNode"].includes(n.type || ""));
      colNodes = nodes.filter(n => ["information", "infoNode", "businessObjectNode"].includes(n.type || ""));
      for (const e of edges) {
        const rel = e.data?.relationType || (e.animated ? "dataFlow" : "association");
        if (["creates", "reads", "updates", "accesses"].includes(rel)) {
          const key = `${e.source}|${e.target}`;
          cells.set(key, (cells.get(key) ?? new Set()).add(rel));
        }
      }
    } else if (perspective === "crud_application") {
      rowNodes = nodes.filter(n => ["application", "appNode", "applicationService", "appServiceNode", "component", "componentNode"].includes(n.type || ""));
      colNodes = nodes.filter(n => ["information", "infoNode", "businessObjectNode"].includes(n.type || ""));
      for (const e of edges) {
        const rel = e.data?.relationType || (e.animated ? "dataFlow" : "association");
        if (["creates", "reads", "updates", "accesses"].includes(rel)) {
          const key = `${e.source}|${e.target}`;
          cells.set(key, (cells.get(key) ?? new Set()).add(rel));
        }
      }
    } else if (perspective === "coverage") {
      // Capability Coverage: Rows = Capabilities, Columns = Applications & Components
      rowNodes = nodes.filter(n => ["capability", "capabilityNode"].includes(n.type || ""));
      colNodes = nodes.filter(n => ["application", "appNode", "component", "componentNode", "applicationService"].includes(n.type || ""));
      for (const e of edges) {
        const rel = e.data?.relationType || "realizes";
        if (["realizes", "supports", "serves", "association"].includes(rel)) {
          // Both directions: target can be capability or source can be capability
          const key1 = `${e.target}|${e.source}`;
          const key2 = `${e.source}|${e.target}`;
          cells.set(key1, (cells.get(key1) ?? new Set()).add(rel));
          cells.set(key2, (cells.get(key2) ?? new Set()).add(rel));
        }
      }
    } else {
      // Strategy: Rows = Goals & Outcomes, Columns = Capabilities
      rowNodes = nodes.filter(n => ["goal", "goalNode", "outcome", "outcomeNode", "value", "valueNode"].includes(n.type || ""));
      colNodes = nodes.filter(n => ["capability", "capabilityNode", "valueStream", "valueStreamNode"].includes(n.type || ""));
      for (const e of edges) {
        const key = `${e.source}|${e.target}`;
        const keyRev = `${e.target}|${e.source}`;
        const rel = e.data?.relationType || "supports";
        cells.set(key, (cells.get(key) ?? new Set()).add(rel));
        cells.set(keyRev, (cells.get(keyRev) ?? new Set()).add(rel));
      }
    }

    const sortNodes = (arr: Node[]) =>
      [...arr].sort((a, b) => (a.data?.label || "").localeCompare(b.data?.label || "", "sv"));

    return {
      rows: sortNodes(rowNodes),
      columns: sortNodes(colNodes),
      cell: (rowId: string, colId: string) => {
        const found = cells.get(`${rowId}|${colId}`);
        if (!found || found.size === 0) return null;
        if (perspective === "coverage" || perspective === "strategy") {
          return { text: "✓", title: Array.from(found).map(k => relationLabels[k] || k).join(", "), isCheck: true };
        }
        const text = ["creates", "reads", "updates"]
          .filter(k => found.has(k))
          .map(k => letters[k])
          .join(" ");
        return {
          text: text || "•",
          title: Array.from(found).map(k => relationLabels[k] || k).join(", "),
          creates: found.has("creates"),
          isCheck: false
        };
      }
    };
  }, [nodes, edges, perspective]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-5xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-purple-400 font-mono">
              Arkitekturanalys
            </span>
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              📊 Spårbarhets- & CRUD-matris
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors text-sm font-bold"
          >
            ✕ Stäng
          </button>
        </div>

        {/* Perspective Selector Tabs */}
        <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800 flex items-center gap-2 select-none overflow-x-auto">
          {[
            { id: "crud_business", label: "Verksamhet CRUD", desc: "Processer × Information" },
            { id: "crud_application", label: "Applikation CRUD", desc: "System × Information" },
            { id: "coverage", label: "Förmågetäckning", desc: "Förmågor × System" },
            { id: "strategy", label: "Målspårbarhet", desc: "Mål & Utfall × Förmågor" }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setPerspective(tab.id as Perspective)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shrink-0 flex flex-col text-left ${
                perspective === tab.id
                  ? "bg-purple-950/60 border-purple-500 text-purple-200 shadow-sm"
                  : "bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
              }`}
            >
              <span>{tab.label}</span>
              <span className="text-[9px] text-slate-500 font-normal">{tab.desc}</span>
            </button>
          ))}
        </div>

        {/* Description & Legend Bar */}
        <div className="px-4 py-2 bg-slate-900/40 border-b border-slate-800/80 text-[10px] text-slate-400 flex items-center justify-between">
          <span>
            {perspective.startsWith("crud") ? (
              <>
                Teckenförklaring: <strong className="text-emerald-400">S</strong> = Skapar,{" "}
                <strong className="text-sky-400">L</strong> = Läser,{" "}
                <strong className="text-amber-400">Ä</strong> = Ändrar,{" "}
                <strong className="text-slate-300">•</strong> = Använder. Klicka på element för att centrera på canvasen.
              </>
            ) : (
              <>
                Teckenförklaring: <strong className="text-emerald-400">✓</strong> = Etablerat arkitekturstöd / realisering. Tomma rader indikerar potentiella vita fläckar.
              </>
            )}
          </span>
          <span className="text-[9px] font-mono text-slate-500">
            Rader: {matrix.rows.length} • Kolumner: {matrix.columns.length}
          </span>
        </div>

        {/* Matrix Table */}
        <div className="flex-1 overflow-auto p-4">
          {matrix.rows.length === 0 || matrix.columns.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs">
              Inga matchande noder eller relationer ritade för detta perspektiv på den aktiva tavlan.
            </div>
          ) : (
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th className="p-2.5 text-left border border-slate-800 bg-slate-950 font-bold text-slate-400 sticky top-0 left-0 z-20 min-w-[160px]">
                    Element
                  </th>
                  {matrix.columns.map(col => (
                    <th
                      key={col.id}
                      className="p-2 border border-slate-800 bg-slate-950 font-bold text-slate-300 text-center sticky top-0 z-10 min-w-[110px]"
                    >
                      <button
                        onClick={() => {
                          onNavigateToNode(col.id);
                          onClose();
                        }}
                        className="hover:text-purple-300 hover:underline transition-colors block w-full truncate text-[11px]"
                        title={col.data?.label}
                      >
                        {col.data?.label || "Namnlös"}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map(row => {
                  const hasAnyConnection = matrix.columns.some(col => matrix.cell(row.id, col.id) !== null);
                  return (
                    <tr key={row.id} className="hover:bg-slate-800/40 transition-colors">
                      <th className={`p-2 text-left border border-slate-800 bg-slate-950/80 font-bold sticky left-0 z-10 ${!hasAnyConnection ? "border-l-4 border-l-rose-500" : ""}`}>
                        <button
                          onClick={() => {
                            onNavigateToNode(row.id);
                            onClose();
                          }}
                          className="hover:text-purple-300 hover:underline transition-colors text-left flex items-center justify-between w-full"
                          title={row.data?.label}
                        >
                          <span className="truncate text-slate-200">{row.data?.label || "Namnlös"}</span>
                          {!hasAnyConnection && (
                            <span className="text-[8px] bg-rose-950 text-rose-300 px-1 py-0.2 rounded border border-rose-800 font-mono ml-1" title="Saknar kopplingar i detta perspektiv">
                              Vit fläck
                            </span>
                          )}
                        </button>
                      </th>
                      {matrix.columns.map(col => {
                        const cell = matrix.cell(row.id, col.id);
                        return (
                          <td
                            key={col.id}
                            className={`p-2 border border-slate-800 text-center font-bold font-mono text-xs ${
                              cell?.creates
                                ? "bg-emerald-950/30 text-emerald-400"
                                : cell?.isCheck
                                ? "bg-purple-950/30 text-purple-300"
                                : cell
                                ? "text-slate-200"
                                : "text-slate-700 font-normal"
                            }`}
                            title={cell?.title || "Ingen koppling ritad"}
                          >
                            {cell?.text || "-"}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <span className="text-[10px] text-slate-500">
            Matrisen genereras i realtid baserat på dina ritade relationer på ritytan.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-bold transition-colors"
          >
            Stäng
          </button>
        </div>
      </div>
    </div>
  );
}
