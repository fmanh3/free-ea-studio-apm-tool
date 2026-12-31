import { useState } from "react";
import type { AccessMode, IamAccessPolicyDto, IamRoleGroupDto } from "@shared";

export interface AccessPolicyCardProps {
  policy: IamAccessPolicyDto;
  groups: readonly IamRoleGroupDto[];
  busy: boolean;
  onSavePolicy: (accessMode: AccessMode, defaultGroupId: string) => Promise<void>;
}

/**
 * Kort för miljöns åtkomstpolicy: Endast inbjudna (invite_only) eller Domänöppen (domain_open).
 */
export function AccessPolicyCard({ policy, groups, busy, onSavePolicy }: AccessPolicyCardProps) {
  const [modeDraft, setModeDraft] = useState<AccessMode>(policy.accessMode);
  const [groupDraft, setGroupDraft] = useState<string>(policy.defaultGroupId);

  const isDirty = modeDraft !== policy.accessMode || groupDraft !== policy.defaultGroupId;
  const selectedGroup = groups.find(g => g.id === groupDraft);

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-md">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold">
            Åtkomstpolicy (PEP — ADR 0028)
          </span>
          <h3 className="text-base font-extrabold text-white">Inloggningsläge för instansen</h3>
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Aktivt läge:{" "}
          <span className="text-white font-bold">
            {policy.accessMode === "invite_only" ? "Endast inbjudna (invite_only)" : "Domänöppen (domain_open)"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          data-testid="policy-mode-invite_only"
          onClick={() => setModeDraft("invite_only")}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            modeDraft === "invite_only"
              ? "bg-purple-950/40 border-purple-500 text-white shadow"
              : "bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-sm">Endast inbjudna (invite_only)</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
              Rekommenderad standard
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
            Fail-closed läge. Endast Root-konton och uttryckligen inbjudna användare (oavsett e-postdomän) släpps in vid SSO-inloggning.
          </p>
        </button>

        <button
          type="button"
          data-testid="policy-mode-domain_open"
          onClick={() => setModeDraft("domain_open")}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            modeDraft === "domain_open"
              ? "bg-amber-950/30 border-amber-500 text-white shadow"
              : "bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-sm">Domänöppen (domain_open)</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
              Bred intern åtkomst
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
            Alla som autentiseras med godkänd organisationsdomän (<code>ALLOWED_DOMAINS</code>) tilldelas automatiskt nedanstående bas-rollgrupp utöver ev. individuella inbjudningar.
          </p>
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 bg-slate-950/80 p-4 rounded-xl border border-slate-800">
        <div className="space-y-1.5 flex-1">
          <label
            htmlFor="iam-default-group-select"
            className="block text-[11px] font-bold uppercase tracking-wider text-slate-400"
          >
            Bas-rollgrupp för domänöppet läge
          </label>
          <select
            id="iam-default-group-select"
            aria-label="Bas-rollgrupp för domänöppet läge"
            value={groupDraft}
            onChange={e => setGroupDraft(e.target.value)}
            className="w-full md:max-w-sm bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-bold text-white outline-none focus:border-purple-500"
          >
            {groups.map(grp => (
              <option key={grp.id} value={grp.id}>
                {grp.name} ({grp.isSystem ? "Systemstandard" : "Space-lokal"})
              </option>
            ))}
          </select>
          {modeDraft === "domain_open" && (
            <p className="text-[11px] text-amber-300 pt-1">
              Effekt: Oinbjudna domänanvändare får rollerna i <strong>{selectedGroup?.name || groupDraft}</strong>. Spärrade konton (<code>disabled</code>) nekas alltid med 403.
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void onSavePolicy(modeDraft, groupDraft)}
          className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-50 ${
            isDirty
              ? "bg-purple-600 hover:bg-purple-500 text-white shadow shadow-purple-600/20"
              : "bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
          }`}
        >
          Spara åtkomstpolicy
        </button>
      </div>
    </section>
  );
}
