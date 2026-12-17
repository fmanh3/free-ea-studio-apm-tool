import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiUrl } from "./apiClient";
import {
  CRITICALITY_LEVELS,
  SECURITY_CLASSIFICATIONS,
  calculateClientPolymorphicSeams,
  generateDecoupledLandscape,
  isCanonicalEdgeType
} from "./apmCoreTypes";
import {
  FALLBACK_SCENARIOS,
  type ApmLensTabId,
  type BlastRadiusReport,
  type CopilotMessage,
  type CriticalityLevel,
  type EAEdge,
  type EAEdgeType,
  type EANode,
  type EAObjectType,
  type ScenarioRecord,
  type SecurityClassification
} from "./apmQuestionsCatalog";

const { nodes: SEEDED_NODES, edges: SEEDED_EDGES } = generateDecoupledLandscape();

export function useApmLensData() {
  const initialUrlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const [activeTab, setActiveTab] = useState<ApmLensTabId>(
    initialUrlParams?.has("matrixPreset") ? "matrices" : "seams"
  );
  const [selectedQuestion, setSelectedQuestion] = useState<string>("SÖM-01");
  const [chatHistory, setChatHistory] = useState<CopilotMessage[]>([
    {
      sender: "ai",
      text: "Hej! Välkommen till det uppgraderade free-apm-lens. Datamodellen är nu helt dekopplad och rymmer 11 objekttyper, typade kanter och en fullskalig CRUD Asset-katalog! Jag ritar och kalkylerar även skjuvning och spridningsrisk direkt i grafen."
    }
  ]);
  const [copilotQuery, setCopilotQuery] = useState("");

  const [scenariosList, setScenariosList] = useState<ScenarioRecord[]>(FALLBACK_SCENARIOS);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>("sc-1");
  const [activeScenario, setActiveScenario] = useState<ScenarioRecord>(FALLBACK_SCENARIOS[0]);

  const [nodes, setNodes] = useState<EANode[]>(SEEDED_NODES);
  const [edges, setEdges] = useState<EAEdge[]>(SEEDED_EDGES);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSeamId, setSelectedSeamId] = useState("edge-integ-0");
  const [shearFilter, setShearFilter] = useState<"all" | "critical" | "stable">("all");
  const [seamCategoryFilter, setSeamCategoryFilter] = useState<string>("ALL");

  const [catalogViewMode, setCatalogViewMode] = useState<"nodes" | "edges">("nodes");
  const [selectedCatalogType, setSelectedCatalogType] = useState<EAObjectType>("Applikation");
  const [editingNode, setEditingNode] = useState<Partial<EANode> | null>(null);
  const [newEdgeSourceId, setNewEdgeSourceId] = useState("");
  const [newEdgeTargetId, setNewEdgeTargetId] = useState("");
  const [newEdgeType, setNewEdgeType] = useState<EAEdgeType>("INTEGRATES");
  const [newEdgeCoupling, setNewEdgeCoupling] = useState(0.5);
  const [newEdgeContract, setNewEdgeContract] = useState("");

  const [selectedBlastRadiusNodeId, setSelectedBlastRadiusNodeId] = useState<string | null>(null);
  const [blastRadiusData, setBlastRadiusData] = useState<BlastRadiusReport | null>(null);
  const [loadingBlastRadius, setLoadingBlastRadius] = useState<boolean>(false);

  const [selectedWardleyNodeId, setSelectedWardleyNodeId] = useState<string | null>(null);
  const [wardleyTypeFilter, setWardleyTypeFilter] = useState<string>("ALL");
  const [wardleySearch, setWardleySearch] = useState<string>("");
  const [wardleyShowOnlyRisks, setWardleyShowOnlyRisks] = useState<boolean>(false);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});

  const [exportSelections, setExportSelections] = useState<Record<EAObjectType, boolean>>({
    Produktomrade: true,
    Formaga: true,
    Applikation: true,
    Service: true,
    Komponent: true,
    Integration: true,
    Produkt: true,
    Information: true,
    Team: true,
    Leverantor: true,
    Person: true
  });

  useEffect(() => {
    const loadScenarios = async () => {
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl("/api/scenarios"), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const list = (await res.json()) as ScenarioRecord[];
          setScenariosList(list);
          if (list.length > 0) setActiveScenario(list[0]);
        }
      } catch (err) {
        console.error("Failed to load scenarios from backend, using local fallback", err);
      }
    };
    void loadScenarios();
  }, []);

  useEffect(() => {
    const found = scenariosList.find(s => s.id === selectedScenarioId);
    if (found) {
      setActiveScenario(found);
    }
  }, [selectedScenarioId, scenariosList]);

  const loadGraphData = useCallback(async () => {
    try {
      const token = localStorage.getItem("labb_token") || "";
      const headers = { Authorization: `Bearer ${token}` };
      const [resNodes, resEdges] = await Promise.all([
        fetch(getApiUrl("/api/graph/nodes"), { headers }),
        fetch(getApiUrl("/api/graph/edges"), { headers })
      ]);
      if (resNodes.ok && resEdges.ok) {
        const fetchedNodes = (await resNodes.json()) as EANode[];
        const fetchedEdges = (await resEdges.json()) as EAEdge[];
        if (fetchedNodes.length > 0) setNodes(fetchedNodes);
        if (fetchedEdges.length > 0) setEdges(fetchedEdges);
      }
    } catch (err) {
      console.error("Failed to load graph data from backend, using local seeder fallback", err);
    }
  }, []);

  useEffect(() => {
    void loadGraphData();
    const qParam = new URLSearchParams(window.location.search).get("question");
    if (qParam) {
      setActiveTab("data_quality");
    }
  }, [loadGraphData]);

  useEffect(() => {
    if (!selectedBlastRadiusNodeId) {
      setBlastRadiusData(null);
      return;
    }
    const fetchBlastRadius = async () => {
      setLoadingBlastRadius(true);
      try {
        const token = localStorage.getItem("labb_token") || "";
        const res = await fetch(getApiUrl(`/api/graph/blast-radius/${selectedBlastRadiusNodeId}`), {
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
    };
    void fetchBlastRadius();
  }, [selectedBlastRadiusNodeId]);

  const handleCommitDecision = async (altId: string) => {
    if (!activeScenario) return;
    const decision = activeScenario.decisions[0];
    const alternative = decision.alternatives.find(a => a.id === altId);
    if (!alternative) return;

    setActiveScenario(prev => ({
      ...prev,
      status: "Beslutat",
      decisions: [
        {
          ...prev.decisions[0],
          status: "Beslutat",
          alternatives: prev.decisions[0].alternatives.map(alt => ({
            ...alt,
            isApproved: alt.id === altId
          }))
        }
      ]
    }));

    setChatHistory(prev => [
      ...prev,
      { sender: "user", text: `Fatta beslut: Jag väljer ${alternative.name}.` },
      {
        sender: "ai",
        text: `Beslut fattat! Alternativet "${alternative.name}" har sparats som valt vägval i databasen och tidslinje/skjuvning uppdateras därefter.`
      }
    ]);

    try {
      const token = localStorage.getItem("labb_token") || "";
      const currentUserName = localStorage.getItem("labb_user_name") || "Chefsarkitekt";
      await fetch(getApiUrl(`/api/scenarios/${activeScenario.id}/decide`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          decisionId: decision.id,
          alternativeId: altId,
          deciderName: currentUserName
        })
      });
    } catch (err) {
      console.error("Failed to persist decision to backend", err);
    }
  };

  const calculatedSeams = useMemo(() => calculateClientPolymorphicSeams(nodes, edges), [edges, nodes]);

  const filteredSeams = useMemo(() => {
    return calculatedSeams.filter(s => {
      if (seamCategoryFilter !== "ALL" && s.seamCategory !== seamCategoryFilter) return false;
      const matchesSearch =
        s.srcName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.tgtName.toLowerCase().includes(searchTerm.toLowerCase());
      if (!matchesSearch) return false;
      if (shearFilter === "critical") return s.shear > 0.35;
      if (shearFilter === "stable") return s.shear <= 0.35;
      return true;
    });
  }, [calculatedSeams, searchTerm, shearFilter, seamCategoryFilter]);

  const activeCalculatedSeam = useMemo(
    () => calculatedSeams.find(s => s.id === selectedSeamId) || calculatedSeams[0],
    [selectedSeamId, calculatedSeams]
  );

  const filteredCatalogNodes = useMemo(
    () => nodes.filter(n => n.type === selectedCatalogType && n.name.toLowerCase().includes(searchTerm.toLowerCase())),
    [nodes, selectedCatalogType, searchTerm]
  );

  const handleApplySeamMove = async (
    edgeId: string,
    actionType: "Isolera" | "Synkronisera" | "Klyva" | "Sammanfoga"
  ) => {
    const edge = edges.find(e => e.id === edgeId);
    if (!edge) return;
    const src = nodes.find(n => n.id === edge.sourceId);
    const tgt = nodes.find(n => n.id === edge.targetId);
    if (!src || !tgt) return;

    const token = localStorage.getItem("labb_token") || "";
    try {
      const res = await fetch(getApiUrl(`/api/seams/${edgeId}/action`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action: actionType })
      });
      if (res.ok) {
        const data = (await res.json()) as {
          nodes?: EANode[];
          edges?: EAEdge[];
          seams?: Array<{ id: string }>;
        };
        if (Array.isArray(data.nodes)) setNodes(data.nodes);
        if (Array.isArray(data.edges)) setEdges(data.edges);
        if (Array.isArray(data.seams) && data.seams.length > 0 && actionType !== "Isolera" && actionType !== "Synkronisera") {
          setSelectedSeamId(data.seams[0].id);
        }
      }
    } catch (err) {
      console.error("Kunde inte persistera söms-åtgärd mot skarp graf:", err);
    }

    setChatHistory(prev => [
      ...prev,
      { sender: "user", text: `Utför drag: ${actionType.toUpperCase()} på sömmen ${src.name} (${src.type}) -> ${tgt.name} (${tgt.type}).` },
      {
        sender: "ai",
        text: `Arkitekturdraget ${actionType.toUpperCase()} är genomfört direkt i den skarpa grafen mellan ${src.name} (${src.type}) och ${tgt.name} (${tgt.type})!`
      }
    ]);
  };

  const handleSaveNode = async (e: React.FormEvent) => {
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
          id: targetNodeId,
          state: editingNode.state || "AsIs",
          action: editingNode.action || "Tolerate"
        };

    if (editingNode.id) {
      setNodes(prev => prev.map(n => (n.id === editingNode.id ? savedNode : n)));
      setChatHistory(prev => [...prev, { sender: "ai", text: `Tillgång uppdaterad i katalogen: ${savedNode.name} (${savedNode.type}).` }]);
    } else {
      setNodes(prev => [...prev, savedNode]);
      setChatHistory(prev => [...prev, { sender: "ai", text: `Ny tillgång skapad i katalogen: ${savedNode.name} (${savedNode.type}).` }]);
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

    const existingOwnershipEdge = edges.find(ed => ed.sourceId === targetNodeId && ed.type === "OWNED_BY");
    if (savedNode.ownerTeamId) {
      if (existingOwnershipEdge) {
        if (existingOwnershipEdge.targetId !== savedNode.ownerTeamId) {
          const updatedOwnershipEdge: EAEdge = { ...existingOwnershipEdge, targetId: savedNode.ownerTeamId };
          setEdges(prev => prev.map(ed => (ed.id === existingOwnershipEdge.id ? updatedOwnershipEdge : ed)));
          fetch(getApiUrl("/api/graph/edges"), {
            method: "POST",
            headers,
            body: JSON.stringify(updatedOwnershipEdge)
          }).catch(err => console.error("Failed to update ownership edge:", err));
        }
      } else {
        const newOwnershipEdge: EAEdge = {
          id: `edge-owned-${targetNodeId}-${Date.now()}`,
          sourceId: targetNodeId,
          targetId: savedNode.ownerTeamId,
          type: "OWNED_BY"
        };
        setEdges(prev => [...prev, newOwnershipEdge]);
        fetch(getApiUrl("/api/graph/edges"), {
          method: "POST",
          headers,
          body: JSON.stringify(newOwnershipEdge)
        }).catch(err => console.error("Failed to create ownership edge:", err));
      }
    } else if (existingOwnershipEdge) {
      setEdges(prev => prev.filter(ed => ed.id !== existingOwnershipEdge.id));
      fetch(getApiUrl(`/api/graph/edges/${existingOwnershipEdge.id}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      }).catch(err => console.error("Failed to delete ownership edge:", err));
    }

    setEditingNode(null);
  };

  const handleDeleteNode = async (nodeId: string) => {
    const node = nodes.find(n => n.id === nodeId);
    if (!node) return;
    if (!confirm(`Är du säker på att du vill radera ${node.name}? Detta kommer även radera alla kopplade integrationskanter och relationer i hela grafen (cascade-delete).`)) {
      return;
    }
    setNodes(prev => prev.filter(n => n.id !== nodeId));
    setEdges(prev => prev.filter(e => e.sourceId !== nodeId && e.targetId !== nodeId));
    setChatHistory(prev => [...prev, { sender: "ai", text: `Tillgång raderad (Cascade-delete slutförd): ${node.name}.` }]);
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
      ...(newEdgeType === "INTEGRATES" && { coupling: newEdgeCoupling, kontrakt: newEdgeContract })
    };
    setEdges(prev => [...prev, newEdge]);

    const srcNode = nodes.find(n => n.id === newEdgeSourceId);
    const tgtNode = nodes.find(n => n.id === newEdgeTargetId);
    setChatHistory(prev => [
      ...prev,
      { sender: "ai", text: `Skapade en ny koppling i grafen: [${srcNode?.name}] -${newEdgeType}-> [${tgtNode?.name}].` }
    ]);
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
    setChatHistory(prev => [...prev, { sender: "ai", text: `Koppling borttagen: [${srcName}] -${edge.type}-> [${tgtName}].` }]);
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
    const sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }> = [];
    const pluralMap: Record<EAObjectType, string> = {
      Produktomrade: "Produktområden",
      Formaga: "Förmågor",
      Applikation: "Applikationer",
      Service: "Services",
      Komponent: "Komponenter",
      Integration: "Integrationer",
      Produkt: "Produkter",
      Information: "Information",
      Team: "Teams",
      Leverantor: "Leverantörer",
      Person: "Personer"
    };

    Object.entries(exportSelections).forEach(([type, isSelected]) => {
      if (!isSelected) return;
      const filtered = nodes.filter(n => n.type === type);
      const flatRows = filtered.map(node => ({
        ID: node.id,
        Namn: node.name,
        Beskrivning: node.description,
        ...(node.tempo !== undefined && { "Tempo (Månader)": node.tempo }),
        ...(node.criticality !== undefined && { Kritikalitet: node.criticality }),
        ...(node.techDebt !== undefined && { "Teknisk Skuld": node.techDebt }),
        ...(node.security !== undefined && { Säkerhetsklass: node.security }),
        ...(node.gdpr !== undefined && { "GDPR-känsligt": node.gdpr ? "Ja" : "Nej" }),
        ...(node.slaAvailability !== undefined && { "SLA Tillgänglighet": node.slaAvailability }),
        ...(node.contractUrl !== undefined && { "Avtals-Referens": node.contractUrl })
      }));
      sheets.push({ name: pluralMap[type as EAObjectType], rows: flatRows });
    });

    if (sheets.length === 0) {
      alert("Vänligen välj minst en objekttyp att exportera.");
      return;
    }

    const { downloadOdsWorkbook } = await import("./spreadsheetCodec");
    await downloadOdsWorkbook("ea_landscape_export.ods", sheets);
    setChatHistory(prev => [...prev, { sender: "ai", text: `Export slutförd! Genererade en ODS-katalog med ${sheets.length} flikar.` }]);
  };

  const handleImportODS = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async evt => {
      try {
        const { parseSpreadsheetArchive } = await import("./spreadsheetCodec");
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const parsedSheets = await parseSpreadsheetArchive(data);
        const importedNodes: EANode[] = [];
        let totalImported = 0;

        const sheetToTypeMap: Record<string, EAObjectType> = {
          Produktområden: "Produktomrade",
          Domäner: "Produktomrade",
          Förmågor: "Formaga",
          Applikationer: "Applikation",
          Services: "Service",
          Komponenter: "Komponent",
          Integrationer: "Integration",
          Produkter: "Produkt",
          Information: "Information",
          Teams: "Team",
          Leverantörer: "Leverantor",
          Personer: "Person"
        };

        const parseBoolean = (val: unknown) => {
          if (typeof val === "boolean") return val;
          if (typeof val === "string") {
            const lower = val.toLowerCase().trim();
            return lower === "ja" || lower === "yes" || lower === "true" || lower === "1";
          }
          return val === 1;
        };

        parsedSheets.forEach(({ name: sheetName, rows: rawRows }) => {
          const type = sheetToTypeMap[sheetName] || sheetToTypeMap[sheetName.trim()];
          if (!type) return;
          rawRows.forEach((row: Record<string, string>, rIdx: number) => {
            const name = row.Namn || row.name || row.Name || "";
            if (!name) return;

            let tempoValue =
              row["Tempo (Månader)"] !== undefined && row["Tempo (Månader)"] !== "" ? Number(row["Tempo (Månader)"]) : undefined;
            if ((type === "Applikation" || type === "Service" || type === "Komponent") && (tempoValue === undefined || isNaN(tempoValue))) {
              tempoValue = type === "Komponent" ? 24 : 12;
            }

            const rawCrit = row.Kritikalitet ? String(row.Kritikalitet).trim() : undefined;
            let criticalityValue: CriticalityLevel | undefined =
              rawCrit && (CRITICALITY_LEVELS as readonly string[]).includes(rawCrit)
                ? (rawCrit as CriticalityLevel)
                : undefined;
            if ((type === "Applikation" || type === "Formaga") && !criticalityValue) criticalityValue = "Medium";

            const rawTechDebt = row["Teknisk Skuld"] ? String(row["Teknisk Skuld"]).trim() : undefined;
            let techDebtValue: CriticalityLevel | undefined =
              rawTechDebt && (CRITICALITY_LEVELS as readonly string[]).includes(rawTechDebt)
                ? (rawTechDebt as CriticalityLevel)
                : undefined;
            if (type === "Applikation" && !techDebtValue) techDebtValue = "Low";

            const rawSecurity = row.Säkerhetsklass ? String(row.Säkerhetsklass).trim() : undefined;
            const securityValue: SecurityClassification | undefined =
              rawSecurity && (SECURITY_CLASSIFICATIONS as readonly string[]).includes(rawSecurity)
                ? (rawSecurity as SecurityClassification)
                : undefined;

            importedNodes.push({
              id: row.ID || row.id || `node-imported-${Date.now()}-${rIdx}`,
              type,
              name,
              description: row.Beskrivning || row.description || row.Description || "",
              tempo: tempoValue,
              criticality: criticalityValue,
              techDebt: techDebtValue,
              security: securityValue,
              gdpr: row["GDPR-känsligt"] ? parseBoolean(row["GDPR-känsligt"]) : undefined,
              slaAvailability: row["SLA Tillgänglighet"] ? String(row["SLA Tillgänglighet"]) : undefined,
              contractUrl: row["Avtals-Referens"] ? String(row["Avtals-Referens"]) : undefined,
              state: "AsIs",
              action: "Tolerate"
            });
            totalImported++;
          });
        });

        const importedEdges: EAEdge[] = [];
        let totalEdgesImported = 0;
        parsedSheets.forEach(({ name: sheetName, rows: rawRows }) => {
          if (["Relationer", "Kopplingar", "Relations", "Edges"].includes(sheetName.trim())) {
            rawRows.forEach((row: Record<string, string>, rIdx: number) => {
              const sourceId = row["Källa (Source ID)"] || row.sourceId || row.SourceId || row.Source || "";
              const targetId = row["Mål (Target ID)"] || row.targetId || row.TargetId || row.Target || "";
              const rawEdgeType = String(row["Typ (Type)"] || row.type || row.Type || "INTEGRATES").trim();
              const edgeType: EAEdgeType = isCanonicalEdgeType(rawEdgeType) ? rawEdgeType : "INTEGRATES";
              if (!sourceId || !targetId) return;
              importedEdges.push({
                id: row.ID || row.id || `edge-imported-${Date.now()}-${rIdx}`,
                sourceId,
                targetId,
                type: edgeType,
                coupling: row["Koppling (Coupling)"] !== undefined && row["Koppling (Coupling)"] !== "" ? Number(row["Koppling (Coupling)"]) : 0.5,
                kontrakt: row["Kontrakt (Contract)"] || row.contract || row.Contract || "",
                drag: row.Drag || row.drag || undefined
              });
              totalEdgesImported++;
            });
          }
        });

        if (totalImported === 0 && totalEdgesImported === 0) {
          alert("Ingen giltig EA-data (noder eller relationer) hittades i kalkylbladet. Säkra att dina flikar är korrekt namngivna.");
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
          setChatHistory(prev => [
            ...prev,
            {
              sender: "ai",
              text: `Import lyckades! Läste in ${totalImported} noder och ${totalEdgesImported} kopplingar från dokumentet och synkroniserade dem additivt i grafdatabasen.`
            }
          ]);
        } else {
          const errData = (await res.json()) as { error?: string };
          alert(`Importen avvisades av servern: ${errData.error}`);
        }
      } catch (err: unknown) {
        alert(`Kunde inte läsa in ODS/Excel-filen. Fel: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handlePresetQuery = async (prompt: string, queryStr: string) => {
    setChatHistory(prev => [...prev, { sender: "user", text: prompt }]);
    try {
      const token = localStorage.getItem("labb_token") || "";
      const res = await fetch(getApiUrl("/api/copilot/chat"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ message: prompt, query: queryStr })
      });
      if (res.ok) {
        const data = (await res.json()) as { response: string };
        setChatHistory(prev => [...prev, { sender: "ai", text: data.response, query: queryStr }]);
      } else {
        setChatHistory(prev => [
          ...prev,
          { sender: "ai", text: "Kunde tyvärr inte ansluta till Gemini-motorn på backenden för tillfället. Kör i lokalt hybrid-läge.", query: queryStr }
        ]);
      }
    } catch (err) {
      console.error("Copilot chat request failed", err);
      setChatHistory(prev => [
        ...prev,
        { sender: "ai", text: "Ett nätverksfel uppstod vid kommunikation med din AI-Copilot.", query: queryStr }
      ]);
    }
  };

  const filteredWardleyNodes = useMemo(() => {
    return nodes
      .filter(n => ["Formaga", "Applikation", "Service", "Information", "Komponent"].includes(n.type))
      .filter(node => {
        if (wardleyTypeFilter !== "ALL" && node.type !== wardleyTypeFilter) return false;
        if (wardleySearch && !node.name.toLowerCase().includes(wardleySearch.toLowerCase())) return false;
        if (wardleyShowOnlyRisks) {
          const connectedEdges = edges.filter(e => e.sourceId === node.id || e.targetId === node.id);
          const hasRisk = connectedEdges.some(edge => {
            const src = nodes.find(n => n.id === edge.sourceId);
            const tgt = nodes.find(n => n.id === edge.targetId);
            if (!src || !tgt) return false;
            const delta = Math.abs(Math.log10(src.tempo || 12) - Math.log10(tgt.tempo || 12));
            return (edge.coupling || 0.25) * delta > 0.35;
          });
          if (!hasRisk) return false;
        }
        return true;
      });
  }, [nodes, edges, wardleyTypeFilter, wardleySearch, wardleyShowOnlyRisks]);

  const getWardleyNodePosition = useCallback(
    (node: EANode) => {
      if (dragOverrides[node.id]) return dragOverrides[node.id];
      const tempo = node.tempo || 12;
      const xStage = tempo <= 3 ? "Genesis" : tempo <= 12 ? "Product" : "Commodity";
      const sameBucket = filteredWardleyNodes.filter(n => {
        const t = n.tempo || 12;
        const xs = t <= 3 ? "Genesis" : t <= 12 ? "Product" : "Commodity";
        return xs === xStage && n.type === node.type;
      });
      const indexInBucket = sameBucket.findIndex(n => n.id === node.id);
      const baseX = xStage === "Product" ? 55 : xStage === "Commodity" ? 85 : 20;
      const baseY =
        node.type === "Applikation"
          ? 40
          : node.type === "Service" || node.type === "Information"
            ? 62
            : node.type === "Komponent"
              ? 82
              : 18;
      return {
        x: baseX + ((indexInBucket % 3) * 11 - 11),
        y: baseY + (Math.floor(indexInBucket / 3) * 7 - 5)
      };
    },
    [dragOverrides, filteredWardleyNodes]
  );

  const handleWardleyPointerDown = useCallback((nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDraggingNodeId(nodeId);
    setSelectedWardleyNodeId(nodeId);
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handleWardleyPointerMove = useCallback(
    (nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => {
      if (draggingNodeId !== nodeId) return;
      const canvas = document.getElementById("wardley-canvas-container");
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const xPercent = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
      const yPercent = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
      setDragOverrides(prev => ({
        ...prev,
        [nodeId]: { x: Number(xPercent.toFixed(1)), y: Number(yPercent.toFixed(1)) }
      }));
    },
    [draggingNodeId]
  );

  const handleWardleyPointerUp = useCallback(
    (nodeId: string, e: React.PointerEvent<HTMLButtonElement>) => {
      if (draggingNodeId !== nodeId) return;
      setDraggingNodeId(null);
      e.currentTarget.releasePointerCapture(e.pointerId);
      const override = dragOverrides[nodeId];
      if (!override) return;

      const newTempo = override.x < 35 ? 1 : override.x >= 70 ? 60 : 12;
      const originalNode = nodes.find(n => n.id === nodeId);
      const originalType = originalNode?.type || "Applikation";
      const newType: EAObjectType =
        override.y < 30
          ? "Formaga"
          : override.y < 50
            ? "Applikation"
            : override.y < 75
              ? originalType === "Information"
                ? "Information"
                : "Service"
              : "Komponent";

      setNodes(prev => prev.map(n => (n.id === nodeId ? { ...n, tempo: newTempo, type: newType } : n)));
      if (originalNode) {
        const token = localStorage.getItem("labb_token") || "";
        fetch(getApiUrl("/api/graph/nodes"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...originalNode, tempo: newTempo, type: newType })
        }).catch(err => console.error("Kunde inte spara nodens uppdaterade tempo till backend:", err));
      }
      setDragOverrides(prev => {
        const copy = { ...prev };
        delete copy[nodeId];
        return copy;
      });
      setChatHistory(prev => [
        ...prev,
        {
          sender: "ai",
          text: `Blixtsnabb arkitektur-migrering! Du drog "${originalNode?.name}" till ett nytt mognadsstadium (X: ${override.x}%, Y: ${override.y}%). Jag har uppdaterat dess tempo till ${newTempo} månader och dess objekttyp till ${newType}. Alla spänningslinjer har räknats om reaktivt!`
        }
      ]);
    },
    [draggingNodeId, dragOverrides, nodes]
  );

  const statsSummary = useMemo(
    () => ({
      totalNodes: nodes.length,
      totalEdges: edges.length,
      criticalSeamsCount: calculatedSeams.filter(s => s.shear > 0.35).length
    }),
    [nodes, edges, calculatedSeams]
  );

  return {
    activeTab,
    setActiveTab,
    selectedQuestion,
    setSelectedQuestion,
    chatHistory,
    setChatHistory,
    copilotQuery,
    setCopilotQuery,
    scenariosList,
    selectedScenarioId,
    setSelectedScenarioId,
    activeScenario,
    nodes,
    edges,
    loadGraphData,
    searchTerm,
    setSearchTerm,
    selectedSeamId,
    setSelectedSeamId,
    shearFilter,
    setShearFilter,
    seamCategoryFilter,
    setSeamCategoryFilter,
    catalogViewMode,
    setCatalogViewMode,
    selectedCatalogType,
    setSelectedCatalogType,
    editingNode,
    setEditingNode,
    newEdgeSourceId,
    setNewEdgeSourceId,
    newEdgeTargetId,
    setNewEdgeTargetId,
    newEdgeType,
    setNewEdgeType,
    newEdgeCoupling,
    setNewEdgeCoupling,
    newEdgeContract,
    setNewEdgeContract,
    selectedBlastRadiusNodeId,
    setSelectedBlastRadiusNodeId,
    blastRadiusData,
    loadingBlastRadius,
    selectedWardleyNodeId,
    wardleyTypeFilter,
    setWardleyTypeFilter,
    wardleySearch,
    setWardleySearch,
    wardleyShowOnlyRisks,
    setWardleyShowOnlyRisks,
    draggingNodeId,
    exportSelections,
    setExportSelections,
    filteredSeams,
    activeCalculatedSeam,
    filteredCatalogNodes,
    filteredWardleyNodes,
    statsSummary,
    handleCommitDecision,
    handleApplySeamMove,
    handleSaveNode,
    handleDeleteNode,
    handleCreateEdge,
    handleDeleteEdge,
    handleExportODS,
    handleImportODS,
    handlePresetQuery,
    getWardleyNodePosition,
    handleWardleyPointerDown,
    handleWardleyPointerMove,
    handleWardleyPointerUp
  };
}
