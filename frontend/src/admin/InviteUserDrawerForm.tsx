import { useState, type FormEvent } from "react";
import type { IamRoleDto, IamRoleGroupDto } from "@shared";

export interface InviteUserDrawerFormProps {
  roles: readonly IamRoleDto[];
  groups: readonly IamRoleGroupDto[];
  callerIsRoot: boolean;
  busy: boolean;
  onInviteUser: (input: {
    email: string;
    displayName: string | null;
    isRoot: boolean;
    groupIds: string[];
    directRoleIds: string[];
  }) => Promise<void>;
  onClose?: () => void;
}

/**
 * Infällbart formulär för individuella användarinbjudningar (rollgrupper, + Tilläggsroller & ev. Root).
 */
export function InviteUserDrawerForm({
  roles,
  groups,
  callerIsRoot,
  busy,
  onInviteUser,
  onClose
}: InviteUserDrawerFormProps) {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteDisplayName, setInviteDisplayName] = useState("");
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [showDirectRoles, setShowDirectRoles] = useState(false);
  const [selectedDirectRoleIds, setSelectedDirectRoleIds] = useState<string[]>([]);
  const [inviteAsRoot, setInviteAsRoot] = useState(false);

  const toggleInList = (list: readonly string[], item: string): string[] =>
    list.includes(item) ? list.filter(x => x !== item) : [...list, item];

  const handleSubmit = async (e: FormEvent) => {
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
    onClose?.();
  };

  return (
    <form onSubmit={e => void handleSubmit(e)} className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-extrabold text-white">Bjud in ny användare (intern eller extern partner)</div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
          >
            Stäng
          </button>
        )}
      </div>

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

      <div className="flex items-center justify-end gap-2">
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
        >
          Bjud in användare
        </button>
      </div>
    </form>
  );
}
