import { useMemo, useState } from "react";
import type { EAObjectType } from "../apmCoreTypes";
import type {
  TechnicalPortfolioCapabilityRefDto,
  TechnicalPortfolioItemDto
} from "../sharedDtoTypes";

const CAPABILITY_PREVIEW_LIMIT = 5;

interface TechnicalPortfolioRowProps {
  item: TechnicalPortfolioItemDto;
  isSelectedDetail: boolean;
  onOpenDetail: (type: "Applikation" | "Service" | "Komponent", id: string) => void;
  onSubmitReview: (objectId: string, note: string | null) => Promise<boolean>;
}

function typeBadgeClass(type: EAObjectType): string {
  switch (type) {
    case "Applikation":
      return "bg-cyan-950/90 text-cyan-200 border-cyan-500/40";
    case "Service":
      return "bg-indigo-950/90 text-indigo-200 border-indigo-500/40";
    default:
      return "bg-emerald-950/90 text-emerald-200 border-emerald-500/40";
  }
}

function timeBadgeClass(action?: string): string {
  switch (action) {
    case "Invest":
      return "bg-purple-950/90 text-purple-200 border-purple-500/40";
    case "Migrate":
      return "bg-amber-950/90 text-amber-200 border-amber-500/40";
    case "Eliminate":
      return "bg-rose-950/90 text-rose-200 border-rose-500/40";
    case "Tolerate":
      return "bg-sky-950/90 text-sky-200 border-sky-500/40";
    default:
      return "bg-slate-900 text-slate-400 border-slate-700";
  }
}

export function TechnicalPortfolioRow({
  item,
  isSelectedDetail,
  onOpenDetail,
  onSubmitReview
}: TechnicalPortfolioRowProps) {
  const [capsExpanded, setCapsExpanded] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(item.relationReview.note ?? "");
  const [reviewBusy, setReviewBusy] = useState(false);

  const combinedCapabilities = useMemo(() => {
    const seen = new Set<string>();
    const list: TechnicalPortfolioCapabilityRefDto[] = [];
    for (const c of [...item.directCapabilities, ...item.inheritedCapabilities]) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      list.push(c);
    }
    return list;
  }, [item.directCapabilities, item.inheritedCapabilities]);

  const visibleCaps =
    capsExpanded || combinedCapabilities.length <= CAPABILITY_PREVIEW_LIMIT
      ? combinedCapabilities
      : combinedCapabilities.slice(0, CAPABILITY_PREVIEW_LIMIT);
  const hiddenCapCount = combinedCapabilities.length - visibleCaps.length;

  const handleConfirmReview = async () => {
    setReviewBusy(true);
    try {
      const ok = await onSubmitReview(item.id, noteDraft.trim() || null);
      if (ok) {
        setReviewOpen(false);
      }
    } finally {
      setReviewBusy(false);
    }
  };

  const revStatus = item.relationReview.status;

  return (
    <tr
      className={`align-top transition-colors ${
        isSelectedDetail ? "bg-cyan-950/25" : "hover:bg-slate-800/35"
      }`}
    >
      <td className="py-3 px-3 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`text-[10px] font-bold px-2 py-0.5 rounded border ${typeBadgeClass(item.type)}`}
          >
            {item.type}
          </span>
          {item.externalKey && (
            <code className="text-[10px] text-slate-500">{item.externalKey}</code>
          )}
        </div>
        <button
          type="button"
          onClick={() => onOpenDetail(item.type, item.id)}
          className="font-bold text-cyan-300 hover:underline text-left block"
        >
          {item.name}
        </button>
        <div className="text-[11px] text-slate-400 line-clamp-2">
          {item.description || "Ingen beskrivning"}
        </div>
        <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2 gap-y-0.5">
          <span>Ägare: {item.ownerTeamName || "Saknas"}</span>
          {item.domainName && <span>· Domän: {item.domainName}</span>}
        </div>
      </td>

      <td className="py-3 px-3 space-y-1 text-[11px]">
        {item.type === "Applikation" && (
          <div className="flex flex-wrap gap-1 items-center">
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded border ${timeBadgeClass(item.portfolioAction)}`}
            >
              {item.portfolioAction || "TIME ej satt"}
            </span>
            {item.applicationRole && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
                {item.applicationRole}
              </span>
            )}
          </div>
        )}
        <div className="text-slate-300">
          {item.architectureState || "—"} · {item.lifecycleState || "—"} ·{" "}
          {item.operationalState || "—"}
        </div>
        {item.deliveryModel && (
          <div className="text-slate-400">
            Lev: <span className="text-slate-200">{item.deliveryModel}</span>
            {item.technicalControl ? ` · Kontroll: ${item.technicalControl}` : ""}
          </div>
        )}
        {item.commercialProductName && (
          <div className="text-slate-400">
            Produkt: <span className="text-slate-200">{item.commercialProductName}</span>
          </div>
        )}
        <div className="text-slate-500">
          Säkerhet: <span className="text-slate-300">{item.derivedSecurity || "Ej klassad"}</span>
        </div>
      </td>

      <td className="py-3 px-3 space-y-1.5">
        {combinedCapabilities.length === 0 ? (
          <span className="text-[11px] text-slate-500 italic">Inget förmågestöd kopplat</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {visibleCaps.map(cap => (
              <span
                key={cap.id}
                title={cap.direct ? "Direkt realisering" : `Ärvd via ${cap.viaCapabilityName || ""}`}
                className={`text-[10px] px-2 py-0.5 rounded border ${
                  cap.direct
                    ? "bg-slate-950 text-slate-200 border-slate-700"
                    : "bg-slate-950/60 text-sky-300 border-sky-500/30 border-dashed"
                }`}
              >
                {cap.name}
              </span>
            ))}
            {combinedCapabilities.length > CAPABILITY_PREVIEW_LIMIT && (
              <button
                type="button"
                onClick={() => setCapsExpanded(prev => !prev)}
                className="text-[10px] font-semibold px-2 py-0.5 rounded bg-cyan-950/50 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-900/40"
              >
                {capsExpanded ? "Visa färre" : `+${hiddenCapCount} fler`}
              </button>
            )}
          </div>
        )}
      </td>

      <td className="py-3 px-3 space-y-1 text-[11px]">
        <div>
          <span className="text-slate-500 font-semibold">Består av: </span>
          <span className="text-slate-200">
            {item.composedOfComponents.length > 0
              ? item.composedOfComponents
                  .map(c => (c.version ? `${c.name} (${c.version})` : c.name))
                  .join(", ")
              : "—"}
          </span>
        </div>
        <div>
          <span className="text-slate-500 font-semibold">Använder: </span>
          <span className="text-slate-200">
            {item.dependsOnComponents.length > 0
              ? item.dependsOnComponents
                  .map(c => (c.version ? `${c.name} (${c.version})` : c.name))
                  .join(", ")
              : "—"}
          </span>
        </div>
        {(item.exposedServices.length > 0 || item.consumedServices.length > 0) && (
          <div className="text-slate-400">
            {item.exposedServices.length > 0 && (
              <div>Exponerar: {item.exposedServices.map(s => s.name).join(", ")}</div>
            )}
            {item.consumedServices.length > 0 && (
              <div>Konsumerar: {item.consumedServices.map(s => s.name).join(", ")}</div>
            )}
          </div>
        )}
      </td>

      <td className="py-3 px-3 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {revStatus === "Current" ? (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-500/50">
              Granskad
            </span>
          ) : revStatus === "Changed" ? (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-950/90 text-rose-300 border border-rose-500/50">
              Ändrad
            </span>
          ) : (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-slate-400 border border-slate-700">
              Ej granskad
            </span>
          )}
          {item.relationReview.reviewedBy && (
            <span className="text-[10px] text-slate-500">av {item.relationReview.reviewedBy}</span>
          )}
        </div>

        {item.relationReview.note && (
          <div className="text-[11px] text-slate-300 bg-slate-950/70 border border-slate-800 rounded px-2 py-1">
            {item.relationReview.note}
          </div>
        )}

        {!reviewOpen ? (
          <button
            type="button"
            onClick={() => {
              setNoteDraft(item.relationReview.note ?? "");
              setReviewOpen(true);
            }}
            className="text-[11px] font-semibold px-2.5 py-1 rounded border border-cyan-500/40 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/40"
          >
            Markera relationer granskade
          </button>
        ) : (
          <div className="bg-slate-950 border border-slate-700 rounded-lg p-2 space-y-2">
            <input
              type="text"
              aria-label={`Granskningskommentar för ${item.name}`}
              value={noteDraft}
              onChange={e => setNoteDraft(e.target.value)}
              placeholder="Valfri kommentar (t.ex. SaaS utan komponenter)..."
              className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={reviewBusy}
                onClick={() => void handleConfirmReview()}
                className="text-[11px] font-bold px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 disabled:opacity-50"
              >
                {reviewBusy ? "Sparar..." : "Bekräfta granskning"}
              </button>
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="text-[11px] px-2 py-1 rounded border border-slate-700 text-slate-400 hover:text-slate-200"
              >
                Avbryt
              </button>
            </div>
          </div>
        )}
      </td>
    </tr>
  );
}
