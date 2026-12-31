import { useState, type FormEvent } from "react";
import { APP_PERMISSIONS, type AppPermission, type IamRoleDto, type IamRoleGroupDto, type IamRoleScope } from "@shared";

export interface RolesAndGroupsPanelProps {
  roles: readonly IamRoleDto[];
  groups: readonly IamRoleGroupDto[];
  busyKey: string | null;
  onDuplicateRole: (id: string) => Promise<void>;
  onCreateRole: (input: { name: string; description: string; appScope: IamRoleScope; permissions: AppPermission[] }) => Promise<void>;
  onDeleteRole: (id: string) => Promise<void>;
  onDuplicateGroup: (id: string) => Promise<void>;
  onCreateGroup: (input: { name: string; description: string; roleIds: string[] }) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
}

/**
 * Visar Systemstandard-roller/grupper (skrivskyddade, duplicerbara) separat från Space-lokala roller/grupper.
 */
export function RolesAndGroupsPanel({
  roles,
  groups,
  busyKey,
  onDuplicateRole,
  onCreateRole,
  onDeleteRole,
  onDuplicateGroup,
  onCreateGroup,
  onDeleteGroup
}: RolesAndGroupsPanelProps) {
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleScope, setNewRoleScope] = useState<IamRoleScope>("apm");
  const [newRolePerms, setNewRolePerms] = useState<AppPermission[]>(["apm.read"]);

  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupRoleIds, setNewGroupRoleIds] = useState<string[]>([]);

  const systemRoles = roles.filter(r => r.isSystem);
  const customRoles = roles.filter(r => !r.isSystem);
  const systemGroups = groups.filter(g => g.isSystem);
  const customGroups = groups.filter(g => !g.isSystem);

  const togglePerm = (perm: AppPermission) =>
    setNewRolePerms(prev => (prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]));

  const toggleGroupRole = (roleId: string) =>
    setNewGroupRoleIds(prev => (prev.includes(roleId) ? prev.filter(id => id !== roleId) : [...prev, roleId]));

  const handleCreateRoleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim() || newRolePerms.length === 0) return;
    await onCreateRole({
      name: newRoleName.trim(),
      description: "Space-lokal roll",
      appScope: newRoleScope,
      permissions: newRolePerms
    });
    setNewRoleName("");
  };

  const handleCreateGroupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || newGroupRoleIds.length === 0) return;
    await onCreateGroup({
      name: newGroupName.trim(),
      description: "Space-lokal rollgrupp",
      roleIds: newGroupRoleIds
    });
    setNewGroupName("");
    setNewGroupRoleIds([]);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-md">
        <div className="border-b border-slate-800 pb-3">
          <span className="text-[10px] font-mono uppercase tracking-widest text-sky-400 font-bold">Roller</span>
          <h3 className="text-base font-extrabold text-white">Systemroller &amp; egna Space-lokala roller</h3>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Systemstandard — uppdateras vid release
          </div>
          {systemRoles.map(role => (
            <div key={role.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-white">{role.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[9px] font-bold">
                    Systemstandard
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">{role.permissions.join(", ")}</div>
              </div>
              <button
                type="button"
                data-testid={`duplicate-role-${role.id}`}
                disabled={busyKey === `dup-role-${role.id}`}
                onClick={() => void onDuplicateRole(role.id)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-purple-950/60 border border-purple-500/40 text-purple-300 text-xs font-bold shrink-0 cursor-pointer"
              >
                Duplicera som egen
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-800">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            Space-lokal — skyddas vid utrullning ({customRoles.length})
          </div>
          {customRoles.map(role => (
            <div key={role.id} className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-white">{role.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                    Space-lokal — skyddas vid utrullning
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">{role.permissions.join(", ")}</div>
              </div>
              <button
                type="button"
                disabled={busyKey === `del-role-${role.id}`}
                onClick={() => void onDeleteRole(role.id)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold shrink-0 cursor-pointer"
              >
                Ta bort
              </button>
            </div>
          ))}

          <form onSubmit={e => void handleCreateRoleSubmit(e)} className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="text-xs font-bold text-slate-200">+ Ny egen roll</div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Rollnamn..."
                value={newRoleName}
                onChange={e => setNewRoleName(e.target.value)}
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={newRoleScope}
                onChange={e => setNewRoleScope(e.target.value as IamRoleScope)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-white"
              >
                <option value="apm">APM</option>
                <option value="studio">Studio</option>
                <option value="shared">Delad</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              {APP_PERMISSIONS.map(perm => (
                <label key={perm} className="flex items-center gap-1 text-[11px] font-mono text-slate-300">
                  <input type="checkbox" checked={newRolePerms.includes(perm)} onChange={() => togglePerm(perm)} />
                  <span>{perm}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer">
              Skapa roll
            </button>
          </form>
        </div>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-md">
        <div className="border-b border-slate-800 pb-3">
          <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold">Rollgrupper</span>
          <h3 className="text-base font-extrabold text-white">Systemgrupper &amp; egna Space-lokala grupper</h3>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Systemstandard — uppdateras vid release
          </div>
          {systemGroups.map(grp => (
            <div key={grp.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-white">{grp.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[9px] font-bold">
                    Systemstandard
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">{grp.roleIds.join(", ")}</div>
              </div>
              <button
                type="button"
                data-testid={`duplicate-group-${grp.id}`}
                disabled={busyKey === `dup-group-${grp.id}`}
                onClick={() => void onDuplicateGroup(grp.id)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-purple-950/60 border border-purple-500/40 text-purple-300 text-xs font-bold shrink-0 cursor-pointer"
              >
                Duplicera som egen
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-800">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            Space-lokal — skyddas vid utrullning ({customGroups.length})
          </div>
          {customGroups.map(grp => (
            <div key={grp.id} className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-white">{grp.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                    Space-lokal — skyddas vid utrullning
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-400 mt-1">{grp.roleIds.join(", ")}</div>
              </div>
              <button
                type="button"
                disabled={busyKey === `del-group-${grp.id}`}
                onClick={() => void onDeleteGroup(grp.id)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold shrink-0 cursor-pointer"
              >
                Ta bort
              </button>
            </div>
          ))}

          <form onSubmit={e => void handleCreateGroupSubmit(e)} className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="text-xs font-bold text-slate-200">+ Ny egen rollgrupp</div>
            <input
              type="text"
              placeholder="Gruppnamn..."
              value={newGroupName}
              onChange={e => setNewGroupName(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
            />
            <div className="flex flex-wrap gap-2">
              {roles.map(role => (
                <label key={role.id} className="flex items-center gap-1 text-[11px] text-slate-300">
                  <input type="checkbox" checked={newGroupRoleIds.includes(role.id)} onChange={() => toggleGroupRole(role.id)} />
                  <span>{role.name}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer">
              Skapa rollgrupp
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
