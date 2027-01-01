import { useState, type ComponentType } from "react";
import {
  AlertTriangle,
  ChevronRight,
  ClipboardList,
  Columns,
  GitBranch,
  Layers,
  MapIcon,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp
} from "./ApmIcons";
import type { ApmLensTabId } from "./apmQuestionsCatalog";

type ZoneId = "business" | "transformation" | "portfolio" | "governance";

interface NavItemConfig {
  id: ApmLensTabId;
  label: string;
  defaultQuestion?: string;
  icon: ComponentType<{ className?: string }>;
  iconAccent?: string;
}

interface NavZoneConfig {
  id: ZoneId;
  label: string;
  headerColor: string;
  dotColor: string;
  iconColor: string;
  activeClass: string;
  badgeClass: string;
  items: NavItemConfig[];
}

const NAV_ZONES: NavZoneConfig[] = [
  {
    id: "business",
    label: "Verksamhet & Förmågor",
    headerColor: "text-fuchsia-300",
    dotColor: "bg-fuchsia-400",
    iconColor: "text-fuchsia-400",
    activeClass: "bg-fuchsia-600/20 text-fuchsia-200 border border-fuchsia-500/40 shadow-sm",
    badgeClass: "bg-fuchsia-500/25 text-fuchsia-200 border border-fuchsia-400/40",
    items: [
      { id: "capabilities", label: "Förmågekarta (A4)", defaultQuestion: "A4-01", icon: Layers },
      { id: "product_domains", label: "Produktområden (A8)", icon: Layers },
      { id: "wardley", label: "Wardley-diagram", defaultQuestion: "SÖM-01", icon: MapIcon }
    ]
  },
  {
    id: "transformation",
    label: "Förändring & Initiativ",
    headerColor: "text-indigo-300",
    dotColor: "bg-indigo-400",
    iconColor: "text-indigo-400",
    activeClass: "bg-indigo-600/20 text-indigo-200 border border-indigo-500/40 shadow-sm",
    badgeClass: "bg-indigo-500/25 text-indigo-200 border border-indigo-400/40",
    items: [
      { id: "initiatives_zon4", label: "Initiativ & Krav (Zon 4)", icon: GitBranch },
      { id: "scenarios", label: "Transitioner & Scenarier", defaultQuestion: "S1-01", icon: Columns },
      { id: "replacement", label: "Ersättning & TCO", icon: Columns }
    ]
  },
  {
    id: "portfolio",
    label: "Portfölj, Katalog & Risk",
    headerColor: "text-cyan-300",
    dotColor: "bg-cyan-400",
    iconColor: "text-cyan-400",
    activeClass: "bg-cyan-600/20 text-cyan-200 border border-cyan-500/40 shadow-sm",
    badgeClass: "bg-amber-500/25 text-amber-200 border border-amber-400/40",
    items: [
      { id: "explorer", label: "Objekt-Explorer", icon: Search },
      { id: "catalog", label: "Registrera & Redigera", defaultQuestion: "CAT-01", icon: ClipboardList },
      { id: "seams", label: "Sömmar & Skjuvning", defaultQuestion: "SÖM-01", icon: GitBranch, iconAccent: "text-amber-400" },
      { id: "lifecycle", label: "Livscykel & Portfölj", defaultQuestion: "A1-13", icon: TrendingUp },
      { id: "obsolescence", label: "Livscykelhorisont (EOL)", icon: AlertTriangle, iconAccent: "text-amber-400" },
      { id: "matrices", label: "Matrismotor & S/L/Ä", icon: Columns },
      { id: "classification", label: "Dataklassning & GDPR", icon: ShieldCheck }
    ]
  },
  {
    id: "governance",
    label: "Förvaltning & Kvalitet",
    headerColor: "text-emerald-300",
    dotColor: "bg-emerald-400",
    iconColor: "text-emerald-400",
    activeClass: "bg-emerald-600/20 text-emerald-200 border border-emerald-500/40 shadow-sm",
    badgeClass: "bg-emerald-500/25 text-emerald-200 border border-emerald-400/40",
    items: [
      { id: "stewardship", label: "Min förvaltning & Sigill", icon: ShieldCheck },
      { id: "data_quality", label: "Kända Brister & Frågor", icon: ClipboardList },
      { id: "review_queue", label: "Granskningskö", icon: Sparkles }
    ]
  }
];

const DEFAULT_OPEN_ZONES: Record<ZoneId, boolean> = {
  business: true,
  transformation: true,
  portfolio: true,
  governance: true
};

function readInitialRailCollapsed(): boolean {
  try {
    return typeof window !== "undefined" && localStorage.getItem("apm_lens_rail_collapsed") === "true";
  } catch (err) {
    console.debug("Kunde inte läsa rail-läge:", err);
    return false;
  }
}

function readInitialOpenZones(): Record<ZoneId, boolean> {
  try {
    if (typeof window === "undefined") return DEFAULT_OPEN_ZONES;
    const raw = localStorage.getItem("apm_lens_open_zones");
    if (!raw) return DEFAULT_OPEN_ZONES;
    const parsed = JSON.parse(raw) as Partial<Record<ZoneId, boolean>>;
    return {
      business: parsed.business ?? true,
      transformation: parsed.transformation ?? true,
      portfolio: parsed.portfolio ?? true,
      governance: parsed.governance ?? true
    };
  } catch (err) {
    console.debug("Kunde inte läsa zon-status:", err);
    return DEFAULT_OPEN_ZONES;
  }
}

interface ApmLensSidebarProps {
  activeTab: ApmLensTabId;
  onSelectTab: (tab: ApmLensTabId, defaultQuestion?: string) => void;
  badgeCounts?: Partial<Record<ApmLensTabId, number>>;
}

export function ApmLensSidebar({ activeTab, onSelectTab, badgeCounts }: ApmLensSidebarProps) {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(readInitialRailCollapsed);
  const [openZones, setOpenZones] = useState<Record<ZoneId, boolean>>(readInitialOpenZones);

  const toggleRail = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem("apm_lens_rail_collapsed", String(next));
      } catch (err) {
        console.debug("Kunde inte spara rail-läge:", err);
      }
      return next;
    });
  };

  const toggleZone = (zoneId: ZoneId) => {
    setOpenZones(prev => {
      const next = { ...prev, [zoneId]: !prev[zoneId] };
      try {
        localStorage.setItem("apm_lens_open_zones", JSON.stringify(next));
      } catch (err) {
        console.debug("Kunde inte spara zon-status:", err);
      }
      return next;
    });
  };

  return (
    <aside
      data-testid="apm-lens-sidebar"
      className={`${
        isCollapsed ? "w-14" : "w-[228px]"
      } shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col transition-[width] duration-150 overflow-hidden`}
    >
      <div className="px-2.5 py-2 border-b border-slate-800/80 flex items-center justify-between gap-1 shrink-0">
        {!isCollapsed && (
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">Arbetsyta</span>
        )}
        <button
          type="button"
          data-testid="toggle-apm-sidebar-rail"
          onClick={toggleRail}
          aria-expanded={!isCollapsed}
          aria-label={isCollapsed ? "Fäll ut vänstermeny" : "Fäll ihop till ikon-rail"}
          title={isCollapsed ? "Fäll ut vänstermeny" : "Fäll ihop till ikon-rail"}
          className="ml-auto p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ChevronRight className={`w-4 h-4 transition-transform ${isCollapsed ? "" : "rotate-180"}`} />
        </button>
      </div>

      <nav aria-label="APM Lens navigation" className="flex-1 overflow-y-auto p-2 space-y-2">
        {NAV_ZONES.map(zone => {
          const zoneOpen = isCollapsed ? true : openZones[zone.id];
          return (
            <div key={zone.id} className="space-y-1">
              {!isCollapsed && (
                <button
                  type="button"
                  data-testid={`zone-toggle-${zone.id}`}
                  aria-expanded={zoneOpen}
                  onClick={() => toggleZone(zone.id)}
                  className="w-full flex items-center justify-between px-2 py-1 rounded-md hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${zone.dotColor}`} />
                    <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${zone.headerColor}`}>
                      {zone.label}
                    </span>
                  </span>
                  <ChevronRight
                    className={`w-3 h-3 text-slate-500 shrink-0 transition-transform ${zoneOpen ? "rotate-90" : ""}`}
                  />
                </button>
              )}

              {zoneOpen && (
                <div className="space-y-0.5">
                  {zone.items.map(item => {
                    const IconComponent = item.icon;
                    const isActive = activeTab === item.id;
                    const count = badgeCounts?.[item.id] ?? 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectTab(item.id, item.defaultQuestion)}
                        title={isCollapsed ? `${zone.label}: ${item.label}` : item.label}
                        aria-label={item.label}
                        className={`relative w-full flex items-center ${
                          isCollapsed ? "justify-center px-1.5 py-2" : "gap-2.5 px-2.5 py-1.5"
                        } rounded-lg text-xs font-medium transition-all cursor-pointer ${
                          isActive
                            ? zone.activeClass
                            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-100 border border-transparent"
                        }`}
                      >
                        <IconComponent
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? zone.iconColor : item.iconAccent || "text-slate-400"
                          }`}
                        />
                        {!isCollapsed && (
                          <>
                            <span className="flex-1 text-left truncate">{item.label}</span>
                            {count > 0 && (
                              <span
                                data-testid={`nav-badge-${item.id}`}
                                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full leading-none ${zone.badgeClass}`}
                              >
                                {count}
                              </span>
                            )}
                          </>
                        )}
                        {isCollapsed && count > 0 && (
                          <span
                            data-testid={`nav-badge-${item.id}`}
                            className={`absolute -top-0.5 -right-0.5 text-[9px] font-mono font-bold px-1 rounded-full leading-tight ${zone.badgeClass}`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
