import type { ReactNode } from "react";
import type { NodeProps } from "reactflow";
import { getBgClass, getHandleColor } from "../eaStudioStyles";
import type { EaNodeData } from "../eaStudioTypes";
import { ApmStatusBadge, MultiSideHandles, StandardNodeResizer } from "./eaStudioNodePrimitives";
import { useNodeLabelUpdater } from "./useNodeLabelUpdater";

interface StrategyOrBusinessCardProps {
  id: string;
  selected?: boolean;
  data: EaNodeData;
  theme: "purple" | "yellow";
  title: string;
  placeholder: string;
  radiusClass?: string;
  apmKind?: string;
  icon: ReactNode;
}

const StrategyOrBusinessCard = ({
  id,
  selected,
  data,
  theme,
  title,
  placeholder,
  radiusClass = "rounded-lg",
  apmKind,
  icon
}: StrategyOrBusinessCardProps) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, theme, data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, theme);
  const titleColor = theme === "purple" ? "text-violet-600" : "text-amber-600";
  const placeholderColor = theme === "purple" ? "placeholder-violet-600/60" : "placeholder-amber-600/60";

  return (
    <div className={`${bg} border-2 ${radiusClass} p-3 shadow-md w-full h-full min-w-[140px] min-h-[55px] relative font-sans flex flex-col justify-between`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={55} />
      <MultiSideHandles handleColor={handleColor} />
      <div>
        <div className={`flex justify-between items-start mb-1.5 select-none${apmKind ? " gap-1" : ""}`}>
          <span className={`text-[8px] font-bold ${titleColor} uppercase tracking-widest font-mono font-black`}>{title}</span>
          {apmKind ? (
            <div className="flex items-center gap-1">
              <ApmStatusBadge data={data} kind={apmKind} />
              {icon}
            </div>
          ) : (
            icon
          )}
        </div>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className={`text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 -mx-1 w-full text-slate-900 ${placeholderColor}`}
          placeholder={placeholder}
        />
      </div>
      {data.description && <div className="text-[9px] text-slate-500 mt-1 line-clamp-2 leading-relaxed select-none">{data.description}</div>}
    </div>
  );
};

// --- PURPLE NODER (Strategisk nivå / Strategy Layer) ---

// 11. Förmåga (Capability Node - Purple with Capability Grid Symbol)
export const CapabilityNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Förmåga"
    placeholder="Namnge förmåga..."
    apmKind="capability"
    icon={
      <svg className="w-4 h-4 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </svg>
    }
  />
);

// 12. Resurs (Resource Node - Purple with Diamond/Cube Icon)
export const ResourceNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Resurs (Resource)"
    placeholder="Namnge resurs..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l-7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    }
  />
);

// 13. Handlingslinje (Course of Action - Purple with Target Symbol)
export const ActionNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Handlingslinje (Action)"
    placeholder="Namnge handlingslinje..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    }
  />
);

// 14. Värdeström (Value Stream Node - Purple Chevron stream shape)
export const ValueStreamNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Värdeström (Value Stream)"
    placeholder="Namnge värdeström..."
    radiusClass="rounded-r-2xl rounded-l-md"
    icon={
      <svg className="w-4 h-4 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <polyline points="5 9 11 9 17 9" />
        <polyline points="9 5 14 12 9 19" />
        <polyline points="15 5 20 12 15 19" />
      </svg>
    }
  />
);

// 17. Drivkraft (Driver Node - Purple Compass)
export const DriverNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Drivkraft (Driver)"
    placeholder="Namnge drivkraft..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="12" cy="12" r="10" />
        <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
      </svg>
    }
  />
);

// 18. Mål (Goal Node - Purple Target)
export const GoalNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Mål (Goal)"
    placeholder="Namnge mål..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    }
  />
);

// 21. Intressent (Stakeholder - Purple Users Icon)
export const StakeholderNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Intressent"
    placeholder="Namnge intressent..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    }
  />
);

// 22. Utfall (Outcome - Purple Flag)
export const OutcomeNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Utfall (Outcome)"
    placeholder="Namnge utfall..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <line x1="4" y1="22" x2="4" y2="15" />
      </svg>
    }
  />
);

// 23. Värde (Value - Purple Diamond/Gem)
export const ValueNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Värde (Value)"
    placeholder="Namnge värde..."
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <polygon points="6 3 18 3 22 9 12 22 2 9" />
      </svg>
    }
  />
);

// 24. Värdesteg (Value Stage - Purple Chevron)
export const ValueStageNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="purple"
    title="Värdesteg"
    placeholder="Namnge värdesteg..."
    radiusClass="rounded-r-xl rounded-l-md"
    icon={
      <svg className="w-3.5 h-3.5 text-violet-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <polyline points="13 17 18 12 13 7" />
        <polyline points="6 17 11 12 6 7" />
      </svg>
    }
  />
);

// --- GULA NODER (Verksamhetsnivå / Business Layer) ---

// 1. Verksamhetsprocess (Process Node - Yellow with rounded corners & chevron symbol)
export const ProcessNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Process"
    placeholder="Namnge process..."
    radiusClass="rounded-xl"
    apmKind="process"
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <polyline points="13 17 18 12 13 7" />
        <polyline points="6 17 11 12 6 7" />
      </svg>
    }
  />
);

// 2. Aktör / Roll (Actor Node - Yellow with Actor stick figure)
export const ActorNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Aktör / Roll"
    placeholder="Namnge aktör..."
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="12" cy="7" r="4" />
        <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
      </svg>
    }
  />
);

// 3. Verksamhetstjänst (Service Node - Yellow rounded pill)
export const ServiceNode = ({ id, selected, data }: NodeProps<EaNodeData>) => {
  const updateLabel = useNodeLabelUpdater(id);
  const bg = getBgClass(data.tint, "yellow", data.activeOverlay, data);
  const handleColor = getHandleColor(data.tint, "yellow");
  return (
    <div className={`${bg} border-2 rounded-full p-2 px-3 shadow-md w-full h-full min-w-[140px] min-h-[50px] relative font-sans text-center flex flex-col justify-center`}>
      <StandardNodeResizer isVisible={selected} minWidth={140} minHeight={50} />
      <MultiSideHandles handleColor={handleColor} />
      <div className="flex items-center gap-1.5 justify-center">
        <svg className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 select-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10" />
          <path d="M8 12h8" />
        </svg>
        <input
          type="text"
          value={data.label || ""}
          onChange={(e) => updateLabel(e.target.value)}
          className="text-xs font-black bg-transparent border-none outline-none focus:bg-white/40 rounded px-1 w-full text-slate-900 text-center placeholder-amber-600/60 font-bold"
          placeholder="Namnge tjänst..."
        />
      </div>
    </div>
  );
};

// 4. Verksamhetsgränssnitt / Kanal (Interface Node - Yellow with channel icon)
export const InterfaceNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Gränssnitt (BA)"
    placeholder="Namnge gränssnitt..."
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <line x1="8" y1="21" x2="16" y2="21" />
        <line x1="12" y1="17" x2="12" y2="21" />
      </svg>
    }
  />
);

// 5. Verksamhetsevent (Event Node - Yellow arrow style)
export const EventNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Event"
    placeholder="Namnge event..."
    radiusClass="rounded-r-2xl rounded-l-md"
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    }
  />
);

// 19. Verksamhetsobjekt (Business Object Node - Yellow with Document symbol)
export const BusinessObjectNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Verksamhetsobjekt"
    placeholder="Namnge verksamhetsobjekt..."
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
      </svg>
    }
  />
);

// 25. Roll (Role - Yellow Single User Silhouette)
export const RoleNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Roll"
    placeholder="Namnge roll..."
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    }
  />
);

// 26. Beslutspunkt (Decision - Yellow Diamond/Split)
export const DecisionNode = ({ id, selected, data }: NodeProps<EaNodeData>) => (
  <StrategyOrBusinessCard
    id={id}
    selected={selected}
    data={data}
    theme="yellow"
    title="Beslutspunkt"
    placeholder="Fråga / Villkor..."
    radiusClass="rounded-xl"
    icon={
      <svg className="w-3.5 h-3.5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <path d="M16 3h5v5" />
        <path d="M8 3H3v5" />
        <path d="M12 21v-8" />
        <path d="m21 3-9 9-9-9" />
      </svg>
    }
  />
);
