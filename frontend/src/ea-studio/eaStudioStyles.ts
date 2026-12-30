import type { EaNodeData } from "./eaStudioTypes";

export const getBgClass = (
  tint: string | undefined,
  defaultTheme: "yellow" | "blue" | "green" | "purple" | "neutral",
  activeOverlay?: string,
  data?: EaNodeData
) => {
  const retiredDash = data?.changeStatus === "Avvecklas" ? " border-dashed" : "";
  const dimmedCls = data?.lensDimmed ? " opacity-25 grayscale" : "";

  if (data?.lensStyle) {
    const bKey = String(data.lensStyle.bucketKey || "");
    if (["expired", "Eliminate", "Avvecklas", "k4", "missing_rel", "Ej bekräftad", "glacial"].includes(bKey)) {
      return `bg-rose-950/85 border-rose-400 text-rose-50 ring-2 ring-rose-500/35${retiredDash}${dimmedCls}`;
    }
    if (["imminent", "approaching", "Migrate", "Förändras", "gdpr_k3", "sketch_rel", "Behöver kontroll", "slow"].includes(bKey)) {
      return `bg-amber-950/85 border-amber-400 text-amber-50 ring-2 ring-amber-500/35${retiredDash}${dimmedCls}`;
    }
    if (["Invest", "healthy", "Införs", "verified", "Bekräftad", "medium"].includes(bKey)) {
      return `bg-emerald-950/85 border-emerald-400 text-emerald-50 ring-2 ring-emerald-500/35${retiredDash}${dimmedCls}`;
    }
    if (["Tolerate", "Tar över", "internal", "fast"].includes(bKey)) {
      return `bg-sky-950/85 border-sky-400 text-sky-50 ring-2 ring-sky-500/35${retiredDash}${dimmedCls}`;
    }
    if (["unknown_version", "unlinked", "Ej påverkad"].includes(bKey)) {
      return `bg-violet-950/85 border-violet-400 text-violet-50 ring-2 ring-violet-500/35${retiredDash}${dimmedCls}`;
    }
    return `bg-slate-800/90 border-slate-500 text-slate-200${retiredDash}${dimmedCls}`;
  }

  if (activeOverlay === "time") {
    const tempo = Number(data?.liveApm?.tempo ?? data?.tempo ?? 1);
    if (tempo <= 1) return "bg-emerald-950/70 border-emerald-400 text-emerald-100 ring-2 ring-emerald-500/30";
    if (tempo <= 12) return "bg-amber-950/70 border-amber-400 text-amber-100 ring-2 ring-amber-500/30";
    if (tempo <= 24) return "bg-sky-950/70 border-sky-400 text-sky-100 ring-2 ring-sky-500/30";
    return "bg-rose-950/70 border-rose-400 text-rose-100 ring-2 ring-rose-500/30";
  }
  if (activeOverlay === "security") {
    const crit = String(data?.liveApm?.criticality ?? data?.criticality ?? "High").toLowerCase();
    if (crit === "critical") return "bg-rose-950/70 border-rose-400 text-rose-100 ring-2 ring-rose-500/30";
    if (crit === "high") return "bg-amber-950/70 border-amber-400 text-amber-100 ring-2 ring-amber-500/30";
    if (crit === "medium") return "bg-sky-950/70 border-sky-400 text-sky-100 ring-2 ring-sky-500/30";
    return "bg-emerald-950/70 border-emerald-400 text-emerald-100";
  }
  if (activeOverlay === "lifecycle") {
    const tempo = Number(data?.liveApm?.tempo ?? data?.tempo ?? 1);
    if (tempo >= 24) return "bg-rose-950/70 border-rose-400 text-rose-100 ring-2 ring-rose-500/30";
    if (tempo >= 12) return "bg-amber-950/70 border-amber-400 text-amber-100";
    return "bg-emerald-950/70 border-emerald-400 text-emerald-100";
  }

  const t = tint || defaultTheme;
  if (t === "pink") return "bg-rose-100 border-rose-400 text-rose-950";
  if (t === "blue") return "bg-sky-100 border-sky-400 text-sky-950";
  if (t === "green") return "bg-emerald-100 border-emerald-400 text-emerald-950";
  if (t === "purple" || t === "violet") return "bg-violet-100 border-violet-400 text-violet-950";
  if (t === "yellow" || t === "amber") return "bg-amber-100 border-amber-400 text-amber-950";
  return `bg-slate-100 border-slate-350 text-slate-900${retiredDash}${dimmedCls}`;
};

export const getHandleColor = (tint: string | undefined, defaultTheme: "yellow" | "blue" | "green" | "purple" | "neutral") => {
  const t = tint || defaultTheme;
  if (t === "pink") return "!bg-rose-400";
  if (t === "blue") return "!bg-sky-400";
  if (t === "green") return "!bg-emerald-400";
  if (t === "purple" || t === "violet") return "!bg-violet-400";
  if (t === "yellow" || t === "amber") return "!bg-amber-400";
  return "!bg-slate-400";
};
