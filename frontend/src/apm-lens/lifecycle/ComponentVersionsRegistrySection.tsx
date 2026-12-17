import { useState, useEffect, type FormEvent } from "react";
import { getApiUrl } from "../apiClient";
import {
  type ComponentVersionRecord,
  type KnownComponentOption,
  classifyVersionEolLabel,
  getRiskBadgeClasses
} from "./lifecycleTypes";

interface ComponentVersionsRegistrySectionProps {
  versions: ComponentVersionRecord[];
  knownComponents: KnownComponentOption[];
  onVersionCreated: () => Promise<void>;
  onError: (msg: string | null) => void;
}

export function ComponentVersionsRegistrySection({
  versions,
  knownComponents,
  onVersionCreated,
  onError
}: ComponentVersionsRegistrySectionProps) {
  const [selectedCompId, setSelectedCompId] = useState<string>("comp-0");
  const [customCompName, setCustomCompName] = useState<string>("PostgreSQL Aurora Kluster");
  const [eolProductSlug, setEolProductSlug] = useState<string>("postgresql");
  const [versionCycle, setVersionCycle] = useState<string>("");
  const [fullVersion, setFullVersion] = useState<string>("");
  const [releaseDate, setReleaseDate] = useState<string>("");
  const [eolDate, setEolDate] = useState<string>("");
  const [lts, setLts] = useState<boolean>(false);
  const [savingVersion, setSavingVersion] = useState<boolean>(false);
  const [versionSavedMsg, setVersionSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (knownComponents.length > 0 && !knownComponents.some(c => c.id === selectedCompId)) {
      const first = knownComponents[0];
      setSelectedCompId(first.id);
      setCustomCompName(first.name);
      setEolProductSlug(first.slug);
    }
  }, [knownComponents, selectedCompId]);

  const handleComponentSelectChange = (compId: string) => {
    setSelectedCompId(compId);
    const found = knownComponents.find(c => c.id === compId);
    if (found) {
      setCustomCompName(found.name);
      setEolProductSlug(found.slug);
    }
  };

  const handleCreateManualVersion = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCompId.trim() || !versionCycle.trim()) return;

    setSavingVersion(true);
    setVersionSavedMsg(null);
    onError(null);

    try {
      const token = localStorage.getItem("labb_token") || "";
      const payload = {
        componentId: selectedCompId.trim(),
        componentName: customCompName.trim() || selectedCompId.trim(),
        eolProductSlug: eolProductSlug.trim() || "manual",
        versionCycle: versionCycle.trim(),
        fullVersion: fullVersion.trim() || versionCycle.trim(),
        releaseDate: releaseDate || undefined,
        eolDate: eolDate || undefined,
        lts,
        source: "manual" as const
      };

      const res = await fetch(getApiUrl("/api/lifecycle/versions"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Kunde inte spara komponentversion (HTTP ${res.status})`);
      }

      setVersionCycle("");
      setFullVersion("");
      setReleaseDate("");
      setEolDate("");
      setLts(false);
      setVersionSavedMsg(`Sparade version ${payload.fullVersion} för ${payload.componentName}.`);
      await onVersionCreated();
    } catch (err: unknown) {
      console.error("Fel vid skapande av manuell version:", err);
      const message =
        err instanceof Error ? err.message : "Kunde inte spara manuell komponentversion.";
      onError(message);
    } finally {
      setSavingVersion(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
      {/* Tabell över registrerade Komponentversion-poster */}
      <div className="xl:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>📦</span>
            <span>Registrerade Komponentversioner ({versions.length})</span>
          </h3>
          <span className="text-[10px] text-slate-500 font-mono">
            endoflife.date + manuella poster
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/40 text-slate-400 text-[10px] uppercase tracking-wider">
                <th className="p-3 font-bold">Komponent</th>
                <th className="p-3 font-bold">Cykel / Version</th>
                <th className="p-3 font-bold">EOL-datum</th>
                <th className="p-3 font-bold">Riskstatus</th>
                <th className="p-3 font-bold">Källa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {versions.map(ver => {
                const risk = classifyVersionEolLabel(ver.eolDate);
                return (
                  <tr key={ver.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="p-3">
                      <div className="font-bold text-white">{ver.componentName}</div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {ver.eolProductSlug} ({ver.componentId})
                      </div>
                    </td>
                    <td className="p-3 font-mono text-slate-200">
                      <span>{ver.fullVersion}</span>
                      <span className="text-slate-500 text-[10px] ml-1">
                        (cykel {ver.versionCycle})
                      </span>
                      {ver.lts && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-500/50 text-[9px] font-bold">
                          LTS
                        </span>
                      )}
                    </td>
                    <td className="p-3 font-mono text-slate-300">
                      {ver.eolDate || <span className="text-slate-500">Ej angivet</span>}
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold font-mono ${getRiskBadgeClasses(
                          risk
                        )}`}
                      >
                        {risk}
                      </span>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                          ver.source === "endoflife.date"
                            ? "bg-sky-950/70 text-sky-300 border-sky-700/60"
                            : "bg-slate-950 text-slate-300 border-slate-700"
                        }`}
                      >
                        {ver.source}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Litet formulär för att lägga till manuell Komponentversion */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl h-fit">
        <div className="p-4 border-b border-slate-800 bg-slate-950/60">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <span>➕</span>
            <span>Lägg till manuell version</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Registrera interna ramverk eller kommersiella versioner som saknas i endoflife.date.
          </p>
        </div>

        <form onSubmit={handleCreateManualVersion} className="p-4 space-y-3 text-xs">
          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">Komponent</label>
            <select
              value={selectedCompId}
              onChange={e => handleComponentSelectChange(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500"
            >
              {knownComponents.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.id})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Versionscykel *
              </label>
              <input
                type="text"
                required
                placeholder="t.ex. 17 eller 3.9"
                value={versionCycle}
                onChange={e => setVersionCycle(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Full version
              </label>
              <input
                type="text"
                placeholder="t.ex. 17.2.0"
                value={fullVersion}
                onChange={e => setFullVersion(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Releasedatum
              </label>
              <input
                type="date"
                value={releaseDate}
                onChange={e => setReleaseDate(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">EOL-datum</label>
              <input
                type="date"
                value={eolDate}
                onChange={e => setEolDate(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">
              Produkt-slug (endoflife.date / intern)
            </label>
            <input
              type="text"
              placeholder="t.ex. postgresql eller custom"
              value={eolProductSlug}
              onChange={e => setEolProductSlug(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-purple-500 font-mono"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={lts}
              onChange={e => setLts(e.target.checked)}
              className="accent-purple-500 rounded"
            />
            <span>Long-Term Support (LTS)</span>
          </label>

          {versionSavedMsg && (
            <div className="p-2.5 rounded-lg bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-[11px]">
              ✓ {versionSavedMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={savingVersion || !versionCycle.trim()}
            className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-extrabold text-xs transition-colors cursor-pointer"
          >
            {savingVersion ? "Sparar version..." : "Registrera Komponentversion"}
          </button>
        </form>
      </div>
    </div>
  );
}
