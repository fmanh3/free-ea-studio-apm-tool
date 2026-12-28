import {
  ARCHITECTURE_STATES,
  CRITICALITY_LEVELS,
  DELIVERY_MODELS,
  DEPLOY_MODELS,
  LIFECYCLE_STATES,
  OPERATIONAL_STATES,
  SERVICE_KINDS,
  SERVICE_TIERS,
  SLO_CLASSES,
  TECHNICAL_CONTROLS,
  TIME_ACTIONS,
  WORK_STATES
} from "../apmCoreTypes";
import type {
  ArchitectureState,
  CriticalityLevel,
  DeliveryModel,
  DeployModel,
  LifecycleState,
  OperationalState,
  ServiceKind,
  ServiceTier,
  SloClass,
  TechnicalControl,
  TimeAction,
  WorkState
} from "../apmCoreTypes";
import type { EANode, EAObjectType, ServiceType } from "../apmQuestionsCatalog";

interface AssetCatalogTrefoilFieldsProps {
  effectiveType: EAObjectType;
  editingNode: Partial<EANode>;
  nodes: EANode[];
  onChangeEditingNode: (updater: (prev: Partial<EANode> | null) => Partial<EANode> | null) => void;
}

export function CatalogLifecycleOverrideBanner({
  editingNode,
  onChangeEditingNode
}: {
  editingNode: Partial<EANode>;
  onChangeEditingNode: (updater: (prev: Partial<EANode> | null) => Partial<EANode> | null) => void;
}) {
  if (!editingNode.actionManualOverride && !editingNode.stateManualOverride) {
    return null;
  }
  return (
    <div className="bg-amber-950/30 border border-amber-500/40 rounded p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[10px] font-bold text-amber-300">
          ⚡ Manuell TIME/State-överstyrning aktiv
        </span>
        <button
          type="button"
          onClick={() =>
            onChangeEditingNode(prev => ({
              ...prev,
              actionManualOverride: false,
              stateManualOverride: false,
              lifecycleOverrideReason: undefined
            }))
          }
          className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
        >
          Återställ till automatisk beräkning
        </button>
      </div>
      <div>
        <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
          Motivering för manuell överstyrning
        </label>
        <input
          type="text"
          aria-label="Motivering för livscykelöverstyrning"
          placeholder="Valfri kommentar till arkitekturell avvikelse..."
          value={editingNode.lifecycleOverrideReason || ""}
          onChange={e =>
            onChangeEditingNode(prev => ({
              ...prev,
              lifecycleOverrideReason: e.target.value || undefined
            }))
          }
          className="w-full bg-slate-950 border border-slate-800 rounded p-1.5 text-white text-[11px]"
        />
      </div>
    </div>
  );
}

export function CatalogLifecycleClassificationFields({
  editingNode,
  onChangeEditingNode
}: {
  editingNode: Partial<EANode>;
  onChangeEditingNode: (updater: (prev: Partial<EANode> | null) => Partial<EANode> | null) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Arkitekturläge</label>
          <select
            aria-label="Arkitekturläge"
            value={editingNode.architectureState || ""}
            onChange={e => {
              const nextState = (e.target.value || undefined) as ArchitectureState | undefined;
              onChangeEditingNode(prev => ({
                ...prev,
                architectureState: nextState,
                stateManualOverride: Boolean(nextState)
              }));
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          >
            <option value="">– (Ej bedömt)</option>
            {ARCHITECTURE_STATES.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">TIME-åtgärd</label>
          <select
            aria-label="TIME-åtgärd"
            value={editingNode.portfolioAction || ""}
            onChange={e => {
              const nextAction = (e.target.value || undefined) as TimeAction | undefined;
              onChangeEditingNode(prev => ({
                ...prev,
                portfolioAction: nextAction,
                actionManualOverride: Boolean(nextAction)
              }));
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
          >
            <option value="">– (Ej bedömt)</option>
            {TIME_ACTIONS.map(a => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
      </div>

      <CatalogLifecycleOverrideBanner
        editingNode={editingNode}
        onChangeEditingNode={onChangeEditingNode}
      />
    </>
  );
}

export function AssetCatalogTrefoilFields({
  effectiveType,
  editingNode,
  nodes,
  onChangeEditingNode
}: AssetCatalogTrefoilFieldsProps) {
  return (
    <>
      <div className="space-y-2 border-t border-slate-800 pt-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Förändringstempo (&tau; mån)</label>
            <input
              type="number"
              min={1}
              max={120}
              placeholder="Ej bedömt"
              value={editingNode.tempo ?? ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  tempo: e.target.value === "" ? undefined : Number(e.target.value)
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
            />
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

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Teknisk skuld</label>
            <select
              value={editingNode.techDebt || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  techDebt: (e.target.value || undefined) as CriticalityLevel | undefined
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
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Driftstatus</label>
            <select
              value={editingNode.operationalState || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  operationalState: (e.target.value || undefined) as OperationalState | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {OPERATIONAL_STATES.map(os => (
                <option key={os} value={os}>{os}</option>
              ))}
            </select>
          </div>
        </div>

        <CatalogLifecycleClassificationFields
          editingNode={editingNode}
          onChangeEditingNode={onChangeEditingNode}
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Livscykelfas</label>
            <select
              value={editingNode.lifecycleState || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  lifecycleState: (e.target.value || undefined) as LifecycleState | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {LIFECYCLE_STATES.map(ls => (
                <option key={ls} value={ls}>{ls}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Förändringsstatus</label>
            <select
              value={editingNode.workState || ""}
              onChange={e =>
                onChangeEditingNode(prev => ({
                  ...prev,
                  workState: (e.target.value || undefined) as WorkState | undefined
                }))
              }
              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
            >
              <option value="">– (Ej bedömt)</option>
              {WORK_STATES.map(ws => (
                <option key={ws} value={ws}>{ws}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {effectiveType === "Applikation" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">SLO Målupptid</label>
              <input
                type="text"
                placeholder="99.95%"
                value={editingNode.targetAvailabilitySlo || ""}
                onChange={e => onChangeEditingNode(prev => ({ ...prev, targetAvailabilitySlo: e.target.value || undefined }))}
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
                <option value="">– (Ej bedömt)</option>
                {nodes.filter(n => n.type === "Produktomrade").map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Leveransmodell</label>
              <select
                value={editingNode.deliveryModel || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    deliveryModel: (e.target.value || undefined) as DeliveryModel | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
                {DELIVERY_MODELS.map(dm => (
                  <option key={dm} value={dm}>{dm}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Driftsättning</label>
              <select
                value={editingNode.deployModel || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    deployModel: (e.target.value || undefined) as DeployModel | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
                {DEPLOY_MODELS.map(dm => (
                  <option key={dm} value={dm}>{dm}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Teknisk kontroll</label>
              <select
                value={editingNode.technicalControl || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    technicalControl: (e.target.value || undefined) as TechnicalControl | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
                {TECHNICAL_CONTROLS.map(tc => (
                  <option key={tc} value={tc}>{tc}</option>
                ))}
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
                value={editingNode.serviceType || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    serviceType: (e.target.value || undefined) as ServiceType | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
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
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Tjänstetyp (serviceKind)</label>
              <select
                value={editingNode.serviceKind || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    serviceKind: (e.target.value || undefined) as ServiceKind | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
                {SERVICE_KINDS.map(sk => (
                  <option key={sk} value={sk}>{sk}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Tier</label>
              <select
                value={editingNode.serviceTier || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    serviceTier: (e.target.value || undefined) as ServiceTier | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
                {SERVICE_TIERS.map(st => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">SLO-klass</label>
              <select
                value={editingNode.sloClass || ""}
                onChange={e =>
                  onChangeEditingNode(prev => ({
                    ...prev,
                    sloClass: (e.target.value || undefined) as SloClass | undefined
                  }))
                }
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white"
              >
                <option value="">– (Ej bedömt)</option>
                {SLO_CLASSES.map(sc => (
                  <option key={sc} value={sc}>{sc}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Kontraktsreferens</label>
              <input
                type="text"
                placeholder="openapi://..."
                value={editingNode.contractRef || ""}
                onChange={e => onChangeEditingNode(prev => ({ ...prev, contractRef: e.target.value || undefined }))}
                className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-white font-mono"
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
