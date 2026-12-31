import { useState, type FormEvent } from "react";
import type { IamRoleDto, IamRoleGroupDto, IamUserDto } from "@shared";

export interface UsersAndInvitesPanelProps {
  users: readonly IamUserDto[];
  roles: readonly IamRoleDto[];
  groups: readonly IamRoleGroupDto[];
  callerIsRoot: boolean;
  busyKey: string | null;
  onInviteUser: (input: {
    email: string;
    displayName: string | null;
    isRoot: boolean;
    groupIds: string[];
    directRoleIds: string[];
  }) => Promise<void>;
  onUpdateUser: (
    email: string,
    patch: { status?: IamUserDto["status"]; isRoot?: boolean; groupIds?: string[]; directRoleIds?: string[] }
  ) => Promise<void>;
  onDeleteUser: (email: string) => Promise<void>;
}

/**
 * Panel för Root-konton, aktiva användare, individuella inbjudningar (+ Tilläggsroller) och spärrning.
 */
export function UsersAndInvitesPanel({
  users,
  roles,
  groups,
  callerIsRoot,
  busyKey,
  onInviteUser,
  onUpdateUser,
  onDeleteUser
}: UsersAndInvitesPanelProps) {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteDisplayName, setInviteDisplayName] = useState("");
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [showDirectRoles, setShowDirectRoles] = useState(false);
  const [selectedDirectRoleIds, setSelectedDirectRoleIds] = useState<string[]>([]);
  const [inviteAsRoot, setInviteAsRoot] = useState(false);
  const [copiedInfo, setCopiedInfo] = useState<string | null>(null);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editGroupIds, setEditGroupIds] = useState<string[]>([]);
  const [editDirectRoleIds, setEditDirectRoleIds] = useState<string[]>([]);

  const toggleInList = (list: readonly string[], item: string): string[] =>
    list.includes(item) ? list.filter(x => x !== item) : [...list, item];

  const handleSubmitInvite = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    await onInviteUser({
      email: cleanEmail,
      displayName: inviteDisplayName.trim() || null,
      isRoot: callerIsRoot && inviteAsRoot,
      groupIds: selectedGroupIds,
      directRoleIds: selectedDirectRoleIds
    });
    setInviteEmail("");
    setInviteDisplayName("");
    setSelectedGroupIds([]);
    setSelectedDirectRoleIds([]);
    setInviteAsRoot(false);
  };

  const handleCopyInviteLink = async (email: string) => {
    const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "";
    const inviteUrl = `${origin}/?invited=${encodeURIComponent(email)}`;
    try {
      await navigator.clipboard?.writeText?.(inviteUrl);
    } catch (err) {
      console.debug("Kunde inte kopiera till urklipp:", err);
    }
    setCopiedInfo(`Inbjudningslänk kopierad för ${email}`);
  };

  const startEditingRoles = (user: IamUserDto) => {
    setEditingEmail(user.email);
    setEditGroupIds([...user.groupIds]);
    setEditDirectRoleIds([...user.directRoleIds]);
  };

  const roleNameMap = new Map(roles.map(r => [r.id, r.name]));
  const groupNameMap = new Map(groups.map(g => [g.id, g.name]));

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-md">
      <div className="border-b border-slate-800 pb-3">
        <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
          Användare &amp; Inbjudningar
        </span>
        <h3 className="text-base font-extrabold text-white">
          Root-konton, aktiva medlemmar &amp; individuella inbjudningar
        </h3>
      </div>

      <form onSubmit={e => void handleSubmitInvite(e)} className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="text-xs font-extrabold text-white">Bjud in ny användare (intern eller extern partner)</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label htmlFor="invite-email-input" className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
              E-postadress
            </label>
            <input
              id="invite-email-input"
              aria-label="Inbjuden e-postadress"
              type="email"
              required
              placeholder="namn@partner.example.org"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-purple-500"
            />
          </div>
          <div>
            <label htmlFor="invite-name-input" className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
              Visningsnamn (valfritt)
            </label>
            <input
              id="invite-name-input"
              aria-label="Visningsnamn"
              type="text"
              placeholder="Alex Partner"
              value={inviteDisplayName}
              onChange={e => setInviteDisplayName(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-purple-500"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[10px] uppercase font-bold text-slate-400">Rollgrupper (huvudval)</div>
          <div className="flex flex-wrap gap-2">
            {groups.map(grp => (
              <label
                key={grp.id}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-purple-500/50"
              >
                <input
                  type="checkbox"
                  data-testid={`invite-group-${grp.id}`}
                  checked={selectedGroupIds.includes(grp.id)}
                  onChange={() => setSelectedGroupIds(prev => toggleInList(prev, grp.id))}
                />
                <span>{grp.name}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            data-testid="toggle-direct-roles-btn"
            onClick={() => setShowDirectRoles(prev => !prev)}
            className="text-xs font-bold text-sky-400 hover:text-sky-300 cursor-pointer"
          >
            {showDirectRoles ? "− Dölj tilläggsroller" : "+ Tilläggsroller (valfritt)"}
          </button>

          {showDirectRoles && (
            <div className="flex flex-wrap gap-2 pt-1">
              {roles.map(role => (
                <label
                  key={role.id}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 cursor-pointer hover:border-sky-500/50"
                >
                  <input
                    type="checkbox"
                    data-testid={`invite-role-${role.id}`}
                    checked={selectedDirectRoleIds.includes(role.id)}
                    onChange={() => setSelectedDirectRoleIds(prev => toggleInList(prev, role.id))}
                  />
                  <span>{role.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {callerIsRoot && (
          <label className="flex items-center gap-2 text-xs text-amber-300 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={inviteAsRoot}
              onChange={e => setInviteAsRoot(e.target.checked)}
            />
            <span>Tilldela fullständigt Root-ägarskap (endast Root får utse Root)</span>
          </label>
        )}

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={busyKey === "invite"}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
          >
            Bjud in användare
          </button>
        </div>
      </form>

      {copiedInfo && (
        <div role="status" className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 text-xs font-bold">
          {copiedInfo}
        </div>
      )}

      <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden bg-slate-950/50">
        {users.map(u => {
          const isLocked = u.isEnvBootstrappedRoot || (!callerIsRoot && u.isRoot);
          const isBusy = busyKey === u.email;
          const isEditing = editingEmail === u.email;

          return (
            <div key={u.email} className="p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-white text-sm">{u.email}</span>
                    {u.displayName && <span className="text-xs text-slate-400">({u.displayName})</span>}
                    {u.isRoot && (
                      <span className="px-2 py-0.5 rounded-full bg-purple-600/20 text-purple-300 border border-purple-500/40 text-[10px] font-extrabold">
                        Root
                      </span>
                    )}
                    {u.isEnvBootstrappedRoot && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold">
                        🔒 ROOT_ADMIN_EMAILS
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        u.status === "active"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          : u.status === "invited"
                            ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                            : "bg-rose-500/15 text-rose-300 border-rose-500/30"
                      }`}
                    >
                      {u.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Rollgrupper:{" "}
                    {u.groupIds.length > 0 ? u.groupIds.map(id => groupNameMap.get(id) || id).join(", ") : "Inga"}
                    {u.directRoleIds.length > 0 &&
                      ` • Tilläggsroller: ${u.directRoleIds.map(id => roleNameMap.get(id) || id).join(", ")}`}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    Effektiva behörigheter: {u.effectivePermissions.join(", ") || "Inga"}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid={`copy-invite-link-${u.email}`}
                    onClick={() => void handleCopyInviteLink(u.email)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-xs font-bold cursor-pointer"
                  >
                    Kopiera inbjudningslänk
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || isLocked}
                    onClick={() => (isEditing ? setEditingEmail(null) : startEditingRoles(u))}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    {isEditing ? "Avbryt" : "Redigera roller"}
                  </button>
                  <button
                    type="button"
                    data-testid={`toggle-user-status-${u.email}`}
                    disabled={isBusy || isLocked}
                    onClick={() =>
                      void onUpdateUser(u.email, {
                        status: u.status === "disabled" ? (u.lastLoginAt ? "active" : "invited") : "disabled"
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-amber-950/70 disabled:opacity-40 border border-amber-500/40 text-amber-300 text-xs font-bold cursor-pointer"
                  >
                    {u.status === "disabled" ? "Återaktivera" : "Spärra konto"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || isLocked}
                    onClick={() => void onDeleteUser(u.email)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/70 disabled:opacity-40 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer"
                  >
                    Ta bort
                  </button>
                </div>
              </div>

              {isEditing && (
                <div className="bg-slate-900 border border-slate-700 rounded-xl p-3 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {groups.map(grp => (
                      <label key={grp.id} className="flex items-center gap-1.5 text-xs text-slate-200">
                        <input
                          type="checkbox"
                          checked={editGroupIds.includes(grp.id)}
                          onChange={() => setEditGroupIds(prev => toggleInList(prev, grp.id))}
                        />
                        <span>{grp.name}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {roles.map(role => (
                      <label key={role.id} className="flex items-center gap-1.5 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={editDirectRoleIds.includes(role.id)}
                          onChange={() => setEditDirectRoleIds(prev => toggleInList(prev, role.id))}
                        />
                        <span>{role.name}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        await onUpdateUser(u.email, { groupIds: editGroupIds, directRoleIds: editDirectRoleIds });
                        setEditingEmail(null);
                      }}
                      className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer"
                    >
                      Spara rolltilldelning
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
