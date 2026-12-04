import { useState, useMemo } from "react";

export type SecurityLevel = "Public" | "Internal" | "Confidential" | "Restricted";

const LEVEL_RANK: Record<SecurityLevel, number> = {
  Public: 1,
  Internal: 2,
  Confidential: 3,
  Restricted: 4
};

export interface InformationObjectItem {
  id: string;
  name: string;
  domain: string;
  level: SecurityLevel;
  hasPii: boolean;
  hasSsn: boolean; // Personnummer
  isArticle9: boolean; // Känsliga personuppgifter enligt GDPR artikel 9
  owner: string;
}

export interface SystemDataMapping {
  systemId: string;
  systemName: string;
  handledInfoIds: string[];
}

const DEFAULT_INFO_OBJECTS: InformationObjectItem[] = [
  {
    id: "info-1",
    name: "Kundprofil & Kontaktuppgifter",
    domain: "Kunddata",
    level: "Confidential",
    hasPii: true,
    hasSsn: true,
    isArticle9: false,
    owner: "Marknad & Kundcenter"
  },
  {
    id: "info-2",
    name: "Hälsodeklaration & Rehabiliteringsstöd",
    domain: "Omställning & Hälsa",
    level: "Restricted",
    hasPii: true,
    hasSsn: true,
    isArticle9: true,
    owner: "Rådgivning"
  },
  {
    id: "info-3",
    name: "Bankkonto & Utbetalningsspecifikation",
    domain: "Ekonomi",
    level: "Confidential",
    hasPii: true,
    hasSsn: true,
    isArticle9: false,
    owner: "Ekonomiavdelningen"
  },
  {
    id: "info-4",
    name: "Offentliga Rådgivningsartiklar & FAQ",
    domain: "Webbinnehåll",
    level: "Public",
    hasPii: false,
    hasSsn: false,
    isArticle9: false,
    owner: "Kommunikation"
  },
  {
    id: "info-5",
    name: "Internt Löne- och Medarbetararkiv",
    domain: "Personal & HR",
    level: "Restricted",
    hasPii: true,
    hasSsn: true,
    isArticle9: true,
    owner: "HR"
  }
];

const DEFAULT_SYSTEM_MAPPINGS: SystemDataMapping[] = [
  {
    systemId: "sys-1",
    systemName: "Kundportal (Mina Sidor)",
    handledInfoIds: ["info-1", "info-4"]
  },
  {
    systemId: "sys-2",
    systemName: "Betalningsmotor",
    handledInfoIds: ["info-3"]
  },
  {
    systemId: "sys-4",
    systemName: "CRM Core (Salesforce)",
    handledInfoIds: ["info-1", "info-2"] // Hanterar artikel 9 data! Härleds till Restricted!
  },
  {
    systemId: "sys-web",
    systemName: "Publik Webbsajt (trr.se)",
    handledInfoIds: ["info-4"]
  },
  {
    systemId: "sys-unknown",
    systemName: "Okänd Legacy-Server (Shadow IT)",
    handledInfoIds: [] // Okunskap!
  }
];

export function DataClassificationView() {
  const [infoObjects] = useState<InformationObjectItem[]>(DEFAULT_INFO_OBJECTS);
  const [systemMappings] = useState<SystemDataMapping[]>(DEFAULT_SYSTEM_MAPPINGS);
  const [selectedDomain, setSelectedDomain] = useState<string>("ALL");

  // Dynamically derive security level for each system as MAX of handled information
  const derivedSystemClassifications = useMemo(() => {
    return systemMappings.map(sys => {
      const handled = infoObjects.filter(info => sys.handledInfoIds.includes(info.id));
      
      if (handled.length === 0) {
        return {
          ...sys,
          derivedLevel: null as SecurityLevel | null,
          hasPii: false,
          hasArticle9: false,
          handledCount: 0,
          handledNames: "",
          reason: "Okunskap: Inga informationsobjekt har knutits till detta system. Systemet klassas som 'Ej bedömt'."
        };
      }

      // Compute highest level
      let highestRank = 0;
      let highestLevel: SecurityLevel = "Public";
      let hasPii = false;
      let hasArticle9 = false;

      handled.forEach(h => {
        if (h.hasPii) hasPii = true;
        if (h.isArticle9) hasArticle9 = true;

        // Article 9 automatically forces Restricted rank 4!
        const effectiveRank = h.isArticle9 ? 4 : LEVEL_RANK[h.level];
        if (effectiveRank > highestRank) {
          highestRank = effectiveRank;
          highestLevel = h.isArticle9 ? "Restricted" : h.level;
        }
      });

      return {
        ...sys,
        derivedLevel: highestLevel,
        hasPii,
        hasArticle9,
        handledCount: handled.length,
        handledNames: handled.map(h => h.name).join(", "),
        reason: hasArticle9
          ? "Härledd till RESTRICTED på grund av känsliga personuppgifter (GDPR artikel 9)."
          : `Härledd till ${highestLevel} baserat på ${handled.length} kopplade informationsobjekt.`
      };
    });
  }, [systemMappings, infoObjects]);

  const filteredInfo = useMemo(() => {
    if (selectedDomain === "ALL") return infoObjects;
    return infoObjects.filter(i => i.domain === selectedDomain);
  }, [infoObjects, selectedDomain]);

  return (
    <div className="space-y-6 animate-fadeIn font-sans">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-sky-400 font-mono">
            Information Security & GDPR (Issue #21)
          </span>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            🛡️ Dataklassning & Härledd Säkerhetsnivå
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Informationsobjektet är master för klassningen. Systemets skyddsnivå härleds automatiskt utifrån den mest känsliga information det hanterar.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-400">Domän:</span>
          <select
            value={selectedDomain}
            onChange={e => setSelectedDomain(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-sky-500 font-medium"
          >
            <option value="ALL">Alla informationsdomäner</option>
            <option value="Kunddata">Kunddata</option>
            <option value="Omställning & Hälsa">Omställning & Hälsa</option>
            <option value="Ekonomi">Ekonomi</option>
            <option value="Webbinnehåll">Webbinnehåll</option>
            <option value="Personal & HR">Personal & HR</option>
          </select>
        </div>
      </div>

      {/* 4 Core Principles Banner */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800 text-xs text-slate-300">
        <div>
          <strong className="text-purple-400 block mb-0.5">1. Informationen är master</strong>
          Klassningen beslutas för informationen, aldrig för systemet.
        </div>
        <div>
          <strong className="text-sky-400 block mb-0.5">2. Härledd systemnivå</strong>
          Ett system får automatiskt MAX-nivån av den information det hanterar.
        </div>
        <div>
          <strong className="text-rose-400 block mb-0.5">3. Artikel 9 = Restricted</strong>
          Känsliga personuppgifter (hälsa, fack) ger alltid högsta skyddsklass.
        </div>
        <div>
          <strong className="text-amber-400 block mb-0.5">4. Saknad info = Okunskap</strong>
          Ett system utan kopplad information är &ldquo;Ej bedömt&rdquo;, inte Public.
        </div>
      </div>

      {/* Table 1: Derived System Classifications (Master view) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            🖥️ Systemens Härledda Säkerhetsnivåer ({derivedSystemClassifications.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">Dynamiskt beräknad säkerhetsnivå</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">Systemnamn</th>
                <th className="p-3 font-bold">Härledd Säkerhetsnivå</th>
                <th className="p-3 font-bold">GDPR-flaggor</th>
                <th className="p-3 font-bold">Kopplad Information</th>
                <th className="p-3 font-bold">Härledningsmotivering</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {derivedSystemClassifications.map(sys => {
                const badgeColor =
                  sys.derivedLevel === "Restricted"
                    ? "bg-rose-950/80 text-rose-300 border-rose-500/60"
                    : sys.derivedLevel === "Confidential"
                    ? "bg-amber-950/80 text-amber-300 border-amber-500/60"
                    : sys.derivedLevel === "Internal"
                    ? "bg-sky-950/80 text-sky-300 border-sky-500/60"
                    : sys.derivedLevel === "Public"
                    ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/60"
                    : "bg-slate-950 text-slate-400 border-slate-700";

                return (
                  <tr key={sys.systemId} className="hover:bg-slate-800/30 transition-colors">
                    <td className="p-3 font-bold text-white text-xs">{sys.systemName}</td>
                    <td className="p-3">
                      <span className={`px-2.5 py-1 rounded-full border text-[10px] font-extrabold uppercase tracking-wider font-mono shadow-xs ${badgeColor}`}>
                        {sys.derivedLevel || "⚠️ Ej bedömt"}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex gap-1.5 flex-wrap">
                        {sys.hasArticle9 && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 text-[8px] font-bold">
                            Artikel 9
                          </span>
                        )}
                        {sys.hasPii && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 text-[8px] font-bold">
                            Personuppgifter
                          </span>
                        )}
                        {!sys.hasPii && !sys.hasArticle9 && (
                          <span className="text-[10px] text-slate-500">-</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-slate-300 text-[11px]">
                      {sys.handledCount > 0 ? (
                        <span>{sys.handledNames} ({sys.handledCount} st)</span>
                      ) : (
                        <span className="text-amber-400 italic font-medium">Ingen information kopplad</span>
                      )}
                    </td>
                    <td className="p-3 text-[10.5px] text-slate-400 leading-relaxed">{sys.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 2: Information Objects Catalog (Master Source) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            📄 Informationsobjekt (Master för klassning) ({filteredInfo.length})
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">Beslutas av informationsägare</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">Informationsobjekt</th>
                <th className="p-3 font-bold">Domän</th>
                <th className="p-3 font-bold">Beslutad Skyddsklass</th>
                <th className="p-3 font-bold">Personuppgifter</th>
                <th className="p-3 font-bold">Personnummer</th>
                <th className="p-3 font-bold">Artikel 9 (Känslig)</th>
                <th className="p-3 font-bold">Ansvarig Ägare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredInfo.map(info => (
                <tr key={info.id} className="hover:bg-slate-800/30 transition-colors">
                  <td className="p-3 font-bold text-white text-xs">{info.name}</td>
                  <td className="p-3 text-slate-400">{info.domain}</td>
                  <td className="p-3 font-mono font-bold">
                    <span className={`px-2 py-0.5 rounded text-[10px] border ${
                      info.level === "Restricted" ? "bg-rose-950 text-rose-300 border-rose-800" :
                      info.level === "Confidential" ? "bg-amber-950 text-amber-300 border-amber-800" :
                      info.level === "Internal" ? "bg-sky-950 text-sky-300 border-sky-800" :
                      "bg-emerald-950 text-emerald-300 border-emerald-800"
                    }`}>
                      {info.level}
                    </span>
                  </td>
                  <td className="p-3 text-slate-300">{info.hasPii ? "Ja" : "Nej"}</td>
                  <td className="p-3 text-slate-300">{info.hasSsn ? "Ja" : "Nej"}</td>
                  <td className="p-3">
                    {info.isArticle9 ? (
                      <span className="text-rose-400 font-bold flex items-center gap-1">⚠️ Ja (Restricted)</span>
                    ) : (
                      <span className="text-slate-500">Nej</span>
                    )}
                  </td>
                  <td className="p-3 text-slate-300 font-medium">{info.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
