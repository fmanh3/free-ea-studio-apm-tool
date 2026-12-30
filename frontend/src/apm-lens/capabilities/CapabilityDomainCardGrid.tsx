import { useState } from "react";
import { CapabilitySubtreeNode } from "./CapabilitySubtreeNode";
import type { CapabilityMapNodeDto } from "./capabilityViewTypes";

interface CapabilityDomainCardGridProps {
  roots: readonly CapabilityMapNodeDto[];
  selectedCapabilityId: string | null;
  onSelectCapability: (cap: CapabilityMapNodeDto) => void;
  onStartCreateSubCapability: (parent: CapabilityMapNodeDto) => void;
}

export function CapabilityDomainCardGrid({
  roots,
  selectedCapabilityId,
  onSelectCapability,
  onStartCreateSubCapability
}: CapabilityDomainCardGridProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const handleToggleCollapse = (id: string) => {
    setCollapsedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (roots.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
        Inga förmågor matchar aktuellt filter. Skapa en ny L1-förmåga eller rensa filtren.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {roots.map(root => (
        <CapabilitySubtreeNode
          key={root.id}
          node={root}
          selectedCapabilityId={selectedCapabilityId}
          collapsedIds={collapsedIds}
          onToggleCollapse={handleToggleCollapse}
          onSelectCapability={onSelectCapability}
          onStartCreateSubCapability={onStartCreateSubCapability}
          depth={0}
        />
      ))}
    </div>
  );
}
