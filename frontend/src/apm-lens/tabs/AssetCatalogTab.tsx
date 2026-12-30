import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import { useApmGraph } from "../useApmGraph";
import {
  DEFAULT_EXPORT_SELECTIONS,
  buildOdsExportSheets,
  mapParsedSheetsToGraphPayload
} from "../apmSpreadsheetSync";
import { isTeamOwnedEANode } from "../apmCoreTypes";
import type { EANodeDraft } from "../apmCoreTypes";
import type {
  BlastRadiusReport,
  EAEdge,
  EAEdgeType,
  EANode,
  EAObjectType
} from "../apmQuestionsCatalog";
import { AssetCatalogConnectionsPanel } from "./AssetCatalogConnectionsPanel";
import { AssetCatalogObjectsPanel } from "./AssetCatalogObjectsPanel";

export function AssetCatalogTab({ onOpenEnrichModal }: { onOpenEnrichModal: () => void }) {
  const {
    nodes,
    setNodes,
    edges,
    setEdges,
    loadGraphData,
    appendCopilotMessages,
    pendingRelationSourceId,
    consumePendingRelationSource
  } = useApmGraph();

  const [catalogViewMode, setCatalogViewMode] = useState<"nodes" | "edges">(() =>
    pendingRelationSourceId ? "edges" : "nodes"
  );
  const [selectedCatalogType, setSelectedCatalogType] = useState<EAObjectType>("Applikation");
  const [searchTerm, setSearchTerm] = useState("");
  const [editingNode, setEditingNode] = useState<EANodeDraft | null>(null);

  const [newEdgeSourceId, setNewEdgeSourceId] = useState(() => pendingRelationSourceId || "");
  const [newEdgeTargetId, setNewEdgeTargetId] = useState("");
  const [newEdgeType, setNewEdgeType] = useState<EAEdgeType>("INTEGRATES");
  const [newEdgeCoupling, setNewEdgeCoupling] = useState(0.5);
  const [newEdgeContract, setNewEdgeContract] = useState("");

  const [selectedBlastRadiusNodeId, setSelectedBlastRadiusNodeId] = useState<string | null>(null);
  const [blastRadiusData, setBlastRadiusData] = useState<BlastRadiusReport | null>(null);
  const [loadingBlastRadius, setLoadingBlastRadius] = useState(false);

  const [exportSelections, setExportSelections] =
    useState<Record<EAObjectType, boolean>>(DEFAULT_EXPORT_SELECTIONS);

  useEffect(() => {
    if (pendingRelationSourceId) {
      consumePendingRelationSource();
    }
  }, [pendingRelationSourceId, consumePendingRelationSource]);

  const handleSelectBlastRadiusNode = useCallback(async (nodeId: string | null) => {
    setSelectedBlastRadiusNodeId(nodeId);
    if (!nodeId) {
      setBlastRadiusData(null);
      return;
    }
    setLoadingBlastRadius(true);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl(`/api/graph/blast-radius/${nodeId}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = (await res.json()) as BlastRadiusReport;
        setBlastRadiusData(data);
      }
    } catch (err) {
      console.error("Failed to fetch blast radius data", err);
    } finally {
      setLoadingBlastRadius(false);
    }
  }, []);

  const filteredCatalogNodes = useMemo(
    () =>
      nodes.filter(
        n => n.type === selectedCatalogType && n.name.toLowerCase().includes(searchTerm.toLowerCase())
      ),
    [nodes, selectedCatalogType, searchTerm]
  );

  const handleSaveNode = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingNode || !editingNode.name) return;

    const token = localStorage.getItem("labb_token") || "";
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };

    const targetNodeId = editingNode.id || `node-custom-${Date.now()}`;
    const savedNode: EANode = editingNode.id
      ? (editingNode as EANode)
      : {
          ...(editingNode as EANode),
          id: targetNodeId
        };

    if (editingNode.id) {
      setNodes(prev => prev.map(n => (n.id === editingNode.id ? savedNode : n)));
      appendCopilotMessages({
        sender: "ai",
        text: `Tillgång uppdaterad i katalogen: ${savedNode.name} (${savedNode.type}).`
      });
    } else {
      setNodes(prev => [...prev, savedNode]);
      appendCopilotMessages({
        sender: "ai",
        text: `Ny tillgång skapad i katalogen: ${savedNode.name} (${savedNode.type}).`
      });
    }

    try {
      await fetch(getApiUrl("/api/graph/nodes"), {
        method: "POST",
        headers,
        body: JSON.stringify(savedNode)
      });
    } catch (err) {
      console.error("Failed to persist node to backend", err);
    }

    const syncSingleTargetEdge = (
      edgeType: EAEdgeType,
      nextTargetId: string | undefined,
      idPrefix: string
    ) => {
      const existingEdge = edges.find(ed => ed.sourceId === targetNodeId && ed.type === edgeType);
      if (nextTargetId) {
        if (existingEdge) {
          if (existingEdge.targetId !== nextTargetId) {
            const updatedEdge: EAEdge = { ...existingEdge, targetId: nextTargetId };
            setEdges(prev => prev.map(ed => (ed.id === existingEdge.id ? updatedEdge : ed)));
            fetch(getApiUrl("/api/graph/edges"), {
              method: "POST",
              headers,
              body: JSON.stringify(updatedEdge)
            }).catch(err => console.error(`Failed to update ${edgeType} edge:`, err));
          }
        } else {
          const createdEdge: EAEdge = {
            id: `${idPrefix}-${targetNodeId}-${Date.now()}`,
            sourceId: targetNodeId,
            targetId: nextTargetId,
            type: edgeType
          };
          setEdges(prev => [...prev, createdEdge]);
          fetch(getApiUrl("/api/graph/edges"), {
            method: "POST",
            headers,
            body: JSON.stringify(createdEdge)
          }).catch(err => console.error(`Failed to create ${edgeType} edge:`, err));
        }
      } else if (existingEdge) {
        setEdges(prev => prev.filter(ed => ed.id !== existingEdge.id));
        fetch(getApiUrl(`/api/graph/edges/${existingEdge.id}`), {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` }
        }).catch(err => console.error(`Failed to delete ${edgeType} edge:`, err));
      }
    };

    syncSingleTargetEdge("OWNED_BY", isTeamOwnedEANode(savedNode) ? savedNode.ownerTeamId : undefined, "edge-owned");

    if (savedNode.type === "Process") {
      syncSingleTargetEdge("BELONGS_TO_DOMAIN", savedNode.domainId, "edge-dom");
      syncSingleTargetEdge("CHILD_OF", savedNode.parentProcessId, "edge-proc-parent");
    }

    if (savedNode.type === "Information") {
      syncSingleTargetEdge("CHILD_OF", savedNode.parentInformationId ?? undefined, "edge-info-parent");
    }

    if (savedNode.type === "Avvikelse") {
      const desiredIds = new Set(savedNode.affectedObjectIds ?? []);
      const existingApplies = edges.filter(ed => ed.sourceId === targetNodeId && ed.type === "APPLIES_TO");
      for (const ed of existingApplies) {
        if (!desiredIds.has(ed.targetId)) {
          setEdges(prev => prev.filter(item => item.id !== ed.id));
          fetch(getApiUrl(`/api/graph/edges/${ed.id}`), {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` }
          }).catch(err => console.error("Failed to delete stale APPLIES_TO edge:", err));
        }
      }
      for (const tgtId of desiredIds) {
        if (!existingApplies.some(ed => ed.targetId === tgtId)) {
          const createdEdge: EAEdge = {
            id: `edge-applies-${targetNodeId}-${tgtId}-${Date.now()}`,
            sourceId: targetNodeId,
            targetId: tgtId,
            type: "APPLIES_TO"
          };
          setEdges(prev => [...prev, createdEdge]);
          fetch(getApiUrl("/api/graph/edges"), {
            method: "POST",
            headers,
            body: JSON.stringify(createdEdge)
          }).catch(err => console.error("Failed to create APPLIES_TO edge:", err));
        }
      }
    }

    if (savedNode.type === "Formaga") {
      syncSingleTargetEdge("CHILD_OF", savedNode.parentId, "edge-child");
      syncSingleTargetEdge("BELONGS_TO_DOMAIN", savedNode.domainId, "edge-dom");

      const parentLevel = savedNode.level ?? 1;
      const syncChildLevels = (parentId: string, lvl: number, visited: Set<string>) => {
        if (visited.has(parentId)) return;
        visited.add(parentId);
        const childLevel = lvl + 1;
        for (const candidate of nodes) {
          if (candidate.type !== "Formaga") continue;
          const isChild =
            candidate.parentId === parentId ||
            edges.some(ed => ed.type === "CHILD_OF" && ed.sourceId === candidate.id && ed.targetId === parentId);
          if (!isChild) continue;
          if (candidate.level !== childLevel) {
            const updatedChild: EANode = { ...candidate, level: childLevel };
            setNodes(prev => prev.map(n => (n.id === candidate.id ? updatedChild : n)));
            fetch(getApiUrl("/api/graph/nodes"), {
              method: "POST",
              headers,
              body: JSON.stringify(updatedChild)
            }).catch(err => console.error("Failed to update child capability level:", err));
          }
          syncChildLevels(candidate.id, childLevel, visited);
        }
      };
      syncChildLevels(savedNode.id, parentLevel, new Set());
    }

    setEditingNode(null);
  };

  const handleDeleteNode = async (nodeId: string) => {
    const node = nodes.find(n => n.id === nodeId);
    if (!node) return;
    if (
      !confirm(
        `Är du säker på att du vill radera ${node.name}? Detta kommer även radera alla kopplade integrationskanter och relationer i hela grafen (cascade-delete).`
      )
    ) {
      return;
    }
    setNodes(prev => prev.filter(n => n.id !== nodeId));
    setEdges(prev => prev.filter(e => e.sourceId !== nodeId && e.targetId !== nodeId));
    appendCopilotMessages({
      sender: "ai",
      text: `Tillgång raderad (Cascade-delete slutförd): ${node.name}.`
    });
    try {
      const token = localStorage.getItem("labb_token") || "";
      await fetch(getApiUrl(`/api/graph/nodes/${nodeId}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (err) {
      console.error("Failed to persist node deletion to backend", err);
    }
  };

  const handleCreateEdge = async () => {
    if (!newEdgeSourceId || !newEdgeTargetId) return;
    const newEdge: EAEdge = {
      id: `edge-custom-${Date.now()}`,
      sourceId: newEdgeSourceId,
      targetId: newEdgeTargetId,
      type: newEdgeType,
      ...(newEdgeType === "INTEGRATES" && {
        coupling: newEdgeCoupling,
        kontrakt: newEdgeContract
      })
    };
    setEdges(prev => [...prev, newEdge]);

    const srcNode = nodes.find(n => n.id === newEdgeSourceId);
    const tgtNode = nodes.find(n => n.id === newEdgeTargetId);
    appendCopilotMessages({
      sender: "ai",
      text: `Skapade en ny koppling i grafen: [${srcNode?.name}] -${newEdgeType}-> [${tgtNode?.name}].`
    });
    setNewEdgeSourceId("");
    setNewEdgeTargetId("");
    setNewEdgeContract("");

    try {
      const token = localStorage.getItem("labb_token") || "";
      await fetch(getApiUrl("/api/graph/edges"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(newEdge)
      });
    } catch (err) {
      console.error("Failed to persist edge creation to backend", err);
    }
  };

  const handleDeleteEdge = async (edge: EAEdge, srcName: string, tgtName: string) => {
    if (!confirm("Är du säker på att du vill ta bort den här kopplingen?")) return;
    setEdges(prev => prev.filter(e => e.id !== edge.id));
    appendCopilotMessages({
      sender: "ai",
      text: `Koppling borttagen: [${srcName}] -${edge.type}-> [${tgtName}].`
    });
    try {
      const token = localStorage.getItem("labb_token") || "";
      await fetch(getApiUrl(`/api/graph/edges/${edge.id}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (err) {
      console.error("Failed to persist edge deletion to backend", err);
    }
  };

  const handleExportODS = async () => {
    const sheets = buildOdsExportSheets(nodes, exportSelections);
    if (sheets.length === 0) {
      alert("Vänligen välj minst en objekttyp att exportera.");
      return;
    }

    const { downloadOdsWorkbook } = await import("../spreadsheetCodec");
    await downloadOdsWorkbook("ea_landscape_export.ods", sheets);
    appendCopilotMessages({
      sender: "ai",
      text: `Export slutförd! Genererade en ODS-katalog med ${sheets.length} flikar.`
    });
  };

  const handleImportODS = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async evt => {
      try {
        const { parseSpreadsheetArchive } = await import("../spreadsheetCodec");
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const parsedSheets = await parseSpreadsheetArchive(data);
        const { importedNodes, importedEdges } = mapParsedSheetsToGraphPayload(parsedSheets);

        if (importedNodes.length === 0 && importedEdges.length === 0) {
          alert(
            "Ingen giltig EA-data (noder eller relationer) hittades i kalkylbladet. Säkra att dina flikar är korrekt namngivna."
          );
          return;
        }

        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/graph/bulk-import"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ nodes: importedNodes, edges: importedEdges })
        });
        if (res.ok) {
          await loadGraphData();
          appendCopilotMessages({
            sender: "ai",
            text: `Import lyckades! Läste in ${importedNodes.length} noder och ${importedEdges.length} kopplingar från dokumentet och synkroniserade dem additivt i grafdatabasen.`
          });
        } else {
          const errData = (await res.json()) as { error?: string };
          alert(`Importen avvisades av servern: ${errData.error}`);
        }
      } catch (err: unknown) {
        alert(
          `Kunde inte läsa in ODS/Excel-filen. Fel: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    };
    reader.readAsArrayBuffer(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center flex-wrap gap-3">
        <div className="flex gap-2 bg-slate-900 p-1.5 rounded-xl border border-slate-800 max-w-md">
          <button
            onClick={() => setCatalogViewMode("nodes")}
            className={`flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all ${
              catalogViewMode === "nodes"
                ? "bg-purple-600 text-white shadow"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Hantera Noder (Assets)
          </button>
          <button
            onClick={() => setCatalogViewMode("edges")}
            className={`flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all ${
              catalogViewMode === "edges"
                ? "bg-purple-600 text-white shadow"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Hantera Kopplingar (Kanter)
          </button>
        </div>

        <button
          onClick={onOpenEnrichModal}
          className="bg-purple-600 hover:bg-purple-500 text-white font-extrabold px-3.5 py-2 rounded-xl text-xs transition-colors flex items-center gap-1.5 shadow-md shadow-purple-600/20"
          title="Dela ett enkelt berikningsformulär med systemägare"
        >
          📝 Dela Berikningsformulär
        </button>
      </div>

      {catalogViewMode === "edges" ? (
        <AssetCatalogConnectionsPanel
          nodes={nodes}
          edges={edges}
          newEdgeSourceId={newEdgeSourceId}
          onChangeNewEdgeSourceId={setNewEdgeSourceId}
          newEdgeTargetId={newEdgeTargetId}
          onChangeNewEdgeTargetId={setNewEdgeTargetId}
          newEdgeType={newEdgeType}
          onChangeNewEdgeType={setNewEdgeType}
          newEdgeCoupling={newEdgeCoupling}
          onChangeNewEdgeCoupling={setNewEdgeCoupling}
          newEdgeContract={newEdgeContract}
          onChangeNewEdgeContract={setNewEdgeContract}
          onCreateEdge={handleCreateEdge}
          onDeleteEdge={handleDeleteEdge}
        />
      ) : (
        <AssetCatalogObjectsPanel
          nodes={nodes}
          edges={edges}
          filteredCatalogNodes={filteredCatalogNodes}
          selectedCatalogType={selectedCatalogType}
          onChangeCatalogType={setSelectedCatalogType}
          searchTerm={searchTerm}
          onChangeSearchTerm={setSearchTerm}
          editingNode={editingNode}
          onSelectEditNode={setEditingNode}
          onSaveNode={handleSaveNode}
          onDeleteNode={handleDeleteNode}
          selectedBlastRadiusNodeId={selectedBlastRadiusNodeId}
          onSelectBlastRadiusNode={nodeId => void handleSelectBlastRadiusNode(nodeId)}
          blastRadiusData={blastRadiusData}
          loadingBlastRadius={loadingBlastRadius}
          onDiscussBlastRadius={(name, count, score) =>
            appendCopilotMessages(
              { sender: "user", text: `Analysera Blast Radius för ${name}.` },
              {
                sender: "ai",
                text: `Blast Radius-analys för "${name}" är beräknad! Denna komponent har ett Blast Index på ${score}/100. Vid en förändring drabbas totalt ${count} downstream-arkitekturkomponenter direkt eller indirekt (upp till 3 nivåers djup i grafen). Se rapporten i högerpanelen för fullständig genomgång av spridningsrisken.`
              }
            )
          }
          exportSelections={exportSelections}
          onChangeExportSelections={setExportSelections}
          onExportODS={handleExportODS}
          onImportODS={handleImportODS}
        />
      )}
    </div>
  );
}
