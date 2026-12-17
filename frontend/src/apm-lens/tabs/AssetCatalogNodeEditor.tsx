import { Activity, ClipboardList } from "../ApmIcons";
import { computeClientCapabilityRealisers } from "../apmCoreTypes";
import type {
  ArchitectureState,
  BlastRadiusReport,
  CriticalityLevel,
  EAEdge,
  EANode,
  EAObjectType,
  ServiceType,
  TimeAction
} from "../apmQuestionsCatalog";
import type { AvailabilityLevel, ConfidentialityLevel, IntegrityLevel } from "@shared";

interface AssetCatalogNodeEditorProps {
  nodes: EANode[];
  edges: EAEdge[];
  selectedCatalogType: EAObjectType;
  editingNode: Partial<EANode> | null;
  onChangeEditingNode: (updater: (prev: Partial<EANode> | null) => Partial<EANode> | null) => void;
  onCancelEdit: () => void;
  onSaveNode: (e: React.FormEvent) => Promise<void>;
  selectedBlastRadiusNodeId: string | null;
  blastRadiusData: BlastRadiusReport | null;
  loadingBlastRadius: boolean;
  onCloseBlastRadius: () => void;
  onDiscussBlastRadius: (name: string | undefined, count: number, score: number) => void;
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

            {["Produktomrade", "Applikation", "Service", "Komponent", "Produkt", "Integration"].includes(effectiveType) && (
              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Förvaltande Team (Organisatoriskt Ägarskap)</label>
                <select
                  value={editingNode.ownerTeamId || ""}
                  onChange={e => onChangeEditingNode(prev => ({ ...prev, ownerTeamId: e.target.value || undefined }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                >
                  <option value="">-- Inget team tilldelat --</option>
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

            {effectiveType === "Applikation" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Faktiskt Tempo (&tau; m&aring;n)</label>
                    <input
                      type="number"
                      required
                      value={editingNode.tempo || 1}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, tempo: Number(e.target.value) }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kritikalitet</label>
                    <select
                      value={editingNode.criticality || "Medium"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, criticality: e.target.value as CriticalityLevel }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Critical">Critical</option>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Programmeringsspråk</label>
                    <input
                      type="text"
                      placeholder="TypeScript, Java 21, COBOL..."
                      value={editingNode.primaryLanguage || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, primaryLanguage: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Ramverk</label>
                    <input
                      type="text"
                      placeholder="React, Spring Boot, FastAPI..."
                      value={editingNode.runtimeFramework || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, runtimeFramework: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">SLO Målupptid</label>
                    <input
                      type="text"
                      placeholder="99.95%"
                      value={editingNode.targetAvailabilitySlo || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, targetAvailabilitySlo: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Produktområde (Domän)</label>
                    <select
                      value={editingNode.domainId || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, domainId: e.target.value || undefined }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="">-- Välj produktområde --</option>
                      {nodes.filter(n => n.type === "Produktomrade").map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Teknisk Skuld</label>
                    <select
                      value={editingNode.techDebt || "Low"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, techDebt: e.target.value as CriticalityLevel }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Critical">Critical</option>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Arkitektur-status</label>
                    <select
                      value={editingNode.state || "AsIs"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, state: e.target.value as ArchitectureState }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="AsIs">AsIs (Befintligt Bestånd)</option>
                      <option value="Transition">Transition (Övergångsfas)</option>
                      <option value="Target">Target (Målarkitektur)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">TIME Åtgärd</label>
                    <select
                      value={editingNode.action || "Tolerate"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, action: e.target.value as TimeAction }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Tolerate">Tolerate (TIME)</option>
                      <option value="Invest">Invest (TIME)</option>
                      <option value="Migrate">Migrate (TIME)</option>
                      <option value="Eliminate">Eliminate (TIME)</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            {effectiveType === "Service" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kontraktstyp</label>
                    <select
                      value={editingNode.serviceType || "REST_API"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, serviceType: e.target.value as ServiceType }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="REST_API">REST API (OpenAPI)</option>
                      <option value="gRPC">gRPC (Protobuf)</option>
                      <option value="GraphQL">GraphQL</option>
                      <option value="EventTopic">Event Topic (AsyncAPI)</option>
                      <option value="SOAP">SOAP / WSDL</option>
                      <option value="BatchQueue">Batch Queue</option>
                      <option value="MCP_Tool">MCP Tool</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kontraktstempo (&tau; m&aring;n)</label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={editingNode.tempo || 12}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, tempo: Number(e.target.value) }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">SLO Målupptid</label>
                    <input
                      type="text"
                      placeholder="99.95%"
                      value={editingNode.targetAvailabilitySlo || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, targetAvailabilitySlo: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kontraktsreferens</label>
                    <input
                      type="text"
                      placeholder="openapi://..."
                      value={editingNode.contractRef || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, contractRef: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                    />
                  </div>
                </div>
              </>
            )}

            {effectiveType === "Information" && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Konfidentialitet (K)</label>
                    <select
                      value={editingNode.confidentiality || "K2"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, confidentiality: e.target.value as ConfidentialityLevel }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="K1">K1 - Öppen</option>
                      <option value="K2">K2 - Intern</option>
                      <option value="K3">K3 - Konfidentiell</option>
                      <option value="K4">K4 - Strikt konfidentiell</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Riktighet (R)</label>
                    <select
                      value={editingNode.integrity || "R2"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, integrity: e.target.value as IntegrityLevel }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="R1">R1 - Låg</option>
                      <option value="R2">R2 - Normal</option>
                      <option value="R3">R3 - Hög</option>
                      <option value="R4">R4 - Kritisk</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Tillgänglighet (T)</label>
                    <select
                      value={editingNode.availability || "T2"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, availability: e.target.value as AvailabilityLevel }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="T1">T1 - Låg</option>
                      <option value="T2">T2 - Normal</option>
                      <option value="T3">T3 - Hög</option>
                      <option value="T4">T4 - Kritisk</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="gdpr"
                      checked={editingNode.gdpr || false}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, gdpr: e.target.checked }))}
                      className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 bg-slate-950 border-slate-800"
                    />
                    <label htmlFor="gdpr" className="text-[10px] uppercase font-bold text-slate-300">Personuppgifter (GDPR)</label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="art9"
                      checked={editingNode.article9Sensitive || false}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, article9Sensitive: e.target.checked }))}
                      className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 bg-slate-950 border-slate-800"
                    />
                    <label htmlFor="art9" className="text-[10px] uppercase font-bold text-slate-300">Känsliga PII (Art. 9)</label>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="nis2"
                      checked={editingNode.nis2Scope || false}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, nis2Scope: e.target.checked }))}
                      className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 bg-slate-950 border-slate-800"
                    />
                    <label htmlFor="nis2" className="text-[10px] uppercase font-bold text-slate-300">NIS2 Samhällsviktig</label>
                  </div>
                  <div>
                    <input
                      type="text"
                      placeholder="Gallringskrav (ex: 7 år)"
                      value={editingNode.retentionRequirement || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, retentionRequirement: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-1.5 text-white text-[10px]"
                    />
                  </div>
                </div>
              </>
            )}

            {effectiveType === "Komponent" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Komponenttyp</label>
                    <select
                      value={editingNode.componentType || "Database_RDBMS"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, componentType: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Database_RDBMS">Databas (RDBMS/SQL)</option>
                      <option value="Database_NoSQL">Databas (NoSQL/Dokument)</option>
                      <option value="MessageBroker">Meddelandebroker (Kafka/Queue)</option>
                      <option value="SharedLibrary">Internt Bibliotek / SDK</option>
                      <option value="Framework">Ramverk / Runtime</option>
                      <option value="ApiGateway">API Gateway / Proxy</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Teknikradar Status</label>
                    <select
                      value={editingNode.techRadarStatus || "Adopt"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, techRadarStatus: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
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
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, version: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Hosting / Driftmiljö</label>
                    <input
                      type="text"
                      placeholder="AWS RDS, OnPrem..."
                      value={editingNode.hostingEnvironment || ""}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, hostingEnvironment: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                </div>
              </>
            )}

            {effectiveType === "Formaga" && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Nivå</label>
                    <select
                      value={editingNode.level || 1}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, level: Number(e.target.value) }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value={1}>L1 (Område)</option>
                      <option value={2}>L2 (Kärnförmåga)</option>
                      <option value={3}>L3 (Detalj)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Mognad Nu (1-5)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={editingNode.maturityNow || 3}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, maturityNow: Number(e.target.value) }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Målmognad (1-5)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={editingNode.maturityTarget || 5}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, maturityTarget: Number(e.target.value) }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Strategisk Typ</label>
                    <select
                      value={editingNode.strategicType || "Core_Operational"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, strategicType: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Differentiating">Differentiating (Konkurrensfördel)</option>
                      <option value="Core_Operational">Core Operational (Krävs för drift)</option>
                      <option value="Commodity">Commodity (Standardvara)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kritikalitet</label>
                    <select
                      value={editingNode.criticality || "Medium"}
                      onChange={e => onChangeEditingNode(prev => ({ ...prev, criticality: e.target.value as CriticalityLevel }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                    >
                      <option value="Critical">Critical</option>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Avbrottskonsekvens vid driftstopp (SEK/h)</label>
                  <input
                    type="number"
                    placeholder="ex: 250000"
                    value={editingNode.downtimeImpactPerHourSek || 0}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, downtimeImpactPerHourSek: Number(e.target.value) }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                  />
                </div>
                {editingNode.id && (() => {
                  const cov = computeClientCapabilityRealisers(editingNode.id, nodes, edges);
                  return (
                    <div className="bg-slate-950 p-2.5 rounded border border-slate-800 text-[10px] space-y-1">
                      <div className="font-bold text-purple-300">Förmågerealisering (inkl. uppåthärledning L3&rarr;L1):</div>
                      <div className="text-slate-300">Direkt: {cov.direct.length > 0 ? cov.direct.map(n => n.name).join(", ") : "Ingen"}</div>
                      {cov.inherited.length > 0 && (
                        <div className="text-emerald-400">Ärvd från underförmågor: {cov.inherited.map(x => `${x.node.name} (via ${x.viaCapName})`).join(", ")}</div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}

            {effectiveType === "Produktomrade" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Molntagg (Cloud Domain Tag)</label>
                  <input
                    type="text"
                    placeholder="domain:payments-billing"
                    value={editingNode.cloudDomainTag || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, cloudDomainTag: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kostnadsställe (Cost Center)</label>
                  <input
                    type="text"
                    placeholder="CC-1020"
                    value={editingNode.costCenter || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, costCenter: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
                  />
                </div>
              </div>
            )}

            {effectiveType === "Produkt" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">SLA-Nivå</label>
                  <input
                    type="text"
                    placeholder="ex: 99.9%"
                    value={editingNode.slaAvailability || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, slaAvailability: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Avtals-URL</label>
                  <input
                    type="text"
                    placeholder="https://..."
                    value={editingNode.contractUrl || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, contractUrl: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
              </div>
            )}

            {effectiveType === "Person" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Roll / Titel</label>
                  <input
                    type="text"
                    placeholder="ex: CISO, Informationsägare"
                    value={editingNode.roleTitle || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, roleTitle: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">E-post</label>
                  <input
                    type="email"
                    placeholder="namn@example.org"
                    value={editingNode.email || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, email: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
              </div>
            )}

            {effectiveType === "Integration" && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Typ</label>
                  <input
                    type="text"
                    placeholder="ex: REST API, Kafka Topic"
                    value={editingNode.integrationType || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, integrationType: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Protokoll</label>
                  <input
                    type="text"
                    placeholder="HTTPS, Avro, TCP"
                    value={editingNode.protocol || ""}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, protocol: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Tempo (&tau;)</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={editingNode.tempo || 1}
                    onChange={e => onChangeEditingNode(prev => ({ ...prev, tempo: Number(e.target.value) }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
                  />
                </div>
              </div>
            )}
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
        <div className="space-y-4 animate-fadeIn font-sans h-full flex flex-col justify-between">
          <div className="space-y-4">
            <div className="border-b border-slate-800 pb-3 flex justify-between items-start">
              <div>
                <span className="text-[9px] bg-purple-500/10 text-purple-400 font-extrabold uppercase tracking-widest px-2 py-0.5 rounded border border-purple-500/20 mb-1 inline-block">
                  Blast Radius Analys
                </span>
                <h4 className="text-sm font-extrabold text-white">
                  {blastRadiusData?.startNode?.name || "Laddar..."}
                </h4>
                <span className="text-[9px] text-slate-500 font-mono font-bold block mt-0.5">
                  TYP: {blastRadiusData?.startNode?.type || "Laddar..."}
                </span>
              </div>
              <button
                onClick={onCloseBlastRadius}
                className="text-slate-500 hover:text-slate-300 font-bold text-xs"
                title="Stäng analys"
              >
                &times; Stäng
              </button>
            </div>

            {loadingBlastRadius ? (
              <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center justify-center gap-2">
                <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin"></div>
                <span>Beräknar graf-traversering live...</span>
              </div>
            ) : blastRadiusData ? (
              <div className="space-y-4 text-xs">
                <div className="bg-slate-950 p-3 rounded-lg border border-slate-800/80 space-y-2">
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="uppercase tracking-wider font-bold text-slate-500">Konsekvens-Risk (Blast Index)</span>
                    <span className={`font-mono font-bold text-xs ${
                      blastRadiusData.riskScore >= 15
                        ? "text-rose-400 animate-pulse"
                        : blastRadiusData.riskScore >= 5
                          ? "text-amber-400"
                          : "text-emerald-400"
                    }`}>
                      {blastRadiusData.riskScore} / 100
                    </span>
                  </div>

                  <div className="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-800">
                    <div
                      style={{ width: `${Math.min(100, blastRadiusData.riskScore * 4)}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        blastRadiusData.riskScore >= 15
                          ? "bg-gradient-to-r from-rose-500 to-red-600"
                          : blastRadiusData.riskScore >= 5
                            ? "bg-gradient-to-r from-amber-500 to-orange-500"
                            : "bg-gradient-to-r from-emerald-500 to-teal-500"
                      }`}
                    ></div>
                  </div>

                  <p className="text-[10px] text-slate-400 italic leading-relaxed">
                    {blastRadiusData.riskScore >= 15
                      ? "Kritisk risk: Avveckling/ändring slår brett i hela systemlandskapet och påverkar flera verksamhetsprodukter."
                      : blastRadiusData.riskScore >= 5
                        ? "Måttlig risk: Ändringen har måttlig spridning och bör samordnas med berörda team."
                        : "Låg risk: Ändringens effekter är starkt lokaliserade med minimal systemspridning."}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center text-[10px] text-slate-500 border-b border-slate-800/40 pb-1">
                    <span className="font-bold uppercase tracking-wider">Kedjeeffekter i landskapet ({blastRadiusData.affectedNodes.length} drabbade)</span>
                    <span className="font-mono">Max 3 hopp</span>
                  </div>

                  {blastRadiusData.affectedNodes.length === 0 ? (
                    <p className="text-slate-500 italic py-4 text-center">Noden är helt isolerad och har inga konsekvenser.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                      {[...blastRadiusData.affectedNodes]
                        .sort((a, b) => a.distance - b.distance)
                        .map(item => (
                          <div key={item.id} className="flex justify-between items-center bg-slate-950/40 hover:bg-slate-950 p-2 rounded border border-slate-800/40 transition-colors">
                            <div className="flex flex-col">
                              <span className="font-bold text-slate-200">{item.name}</span>
                              <span className="text-[9px] text-slate-500">
                                {item.type} &bull; Rel: {item.impactRelation || "Kopplad"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold border ${
                                item.criticality === "Critical"
                                  ? "bg-rose-500/10 text-rose-400 border-rose-500/20"
                                  : item.criticality === "High"
                                    ? "bg-orange-500/10 text-orange-400 border-orange-500/20"
                                    : "bg-slate-800 text-slate-400 border-slate-700/50"
                              }`}>
                                {item.criticality || "Medium"}
                              </span>
                              <span className="bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[9px] font-bold px-1.5 py-0.5 rounded font-mono">
                                {item.distance} hopp
                              </span>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-center py-6 text-slate-500 italic">Kunde inte beräkna spridning.</div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <button
              onClick={() =>
                onDiscussBlastRadius(
                  blastRadiusData?.startNode?.name,
                  blastRadiusData?.affectedNodes?.length || 0,
                  blastRadiusData?.riskScore || 0
                )
              }
              className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2 rounded text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5 animate-pulse" />
              <span>Diskutera med AI-Copilot</span>
            </button>
          </div>
        </div>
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
