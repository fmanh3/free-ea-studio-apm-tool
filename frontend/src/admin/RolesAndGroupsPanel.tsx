import { useState, type FormEvent } from "react";
import { APP_PERMISSIONS, type AppPermission, type IamRoleDto, type IamRoleGroupDto, type IamRoleScope } from "@shared";

export interface RolesAndGroupsPanelProps {
  roles: readonly IamRoleDto[];
  groups: readonly IamRoleGroupDto[];
  busyKey: string | null;
  onDuplicateRole: (id: string) => Promise<void>;
  onCreateRole: (input: { name: string; description: string; appScope: IamRoleScope; permissions: AppPermission[] }) => Promise<void>;
  onUpdateRole: (
    id: string,
    patch: { name: string; description: string; appScope: IamRoleScope; permissions: AppPermission[] }
  ) => Promise<void>;
  onDeleteRole: (id: string) => Promise<void>;
  onDuplicateGroup: (id: string) => Promise<void>;
  onCreateGroup: (input: { name: string; description: string; roleIds: string[] }) => Promise<void>;
  onUpdateGroup: (id: string, patch: { name: string; description: string; roleIds: string[] }) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
}

/**
 * Visar Systemstandard-roller/grupper (skrivskyddade, duplicerbara) separat från redigerbara Space-lokala roller/grupper (#379).
 */
export function RolesAndGroupsPanel({
  roles,
  groups,
  busyKey,
  onDuplicateRole,
  onCreateRole,
  onUpdateRole,
  onDeleteRole,
  onDuplicateGroup,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup
}: RolesAndGroupsPanelProps) {
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleScope, setNewRoleScope] = useState<IamRoleScope>("apm");
  const [newRolePerms, setNewRolePerms] = useState<AppPermission[]>(["apm.read"]);

  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editRoleName, setEditRoleName] = useState("");
  const [editRoleDesc, setEditRoleDesc] = useState("");
  const [editRoleScope, setEditRoleScope] = useState<IamRoleScope>("apm");
  const [editRolePerms, setEditRolePerms] = useState<AppPermission[]>([]);

  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupRoleIds, setNewGroupRoleIds] = useState<string[]>([]);

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState("");
  const [editGroupDesc, setEditGroupDesc] = useState("");
  const [editGroupRoleIds, setEditGroupRoleIds] = useState<string[]>([]);

  const systemRoles = roles.filter(r => r.isSystem);
  const customRoles = roles.filter(r => !r.isSystem);
  const systemGroups = groups.filter(g => g.isSystem);
  const customGroups = groups.filter(g => !g.isSystem);

  const toggleItem = <T extends string>(list: readonly T[], val: T): T[] =>
    list.includes(val) ? list.filter(x => x !== val) : [...list, val];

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
          {customRoles.map(role => {
            const isEditing = editingRoleId === role.id;
            return (
              <div key={role.id} className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-white">{role.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                        Space-lokal — skyddas vid utrullning
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-1">{role.permissions.join(", ")}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid={`edit-role-${role.id}`}
                      onClick={() => {
                        if (isEditing) {
                          setEditingRoleId(null);
                        } else {
                          setEditingRoleId(role.id);
                          setEditRoleName(role.name);
                          setEditRoleDesc(role.description);
                          setEditRoleScope(role.appScope);
                          setEditRolePerms([...role.permissions]);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      {isEditing ? "Avbryt" : "Redigera"}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `del-role-${role.id}`}
                      onClick={() => void onDeleteRole(role.id)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer"
                    >
                      Ta bort
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-700 space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        data-testid={`edit-role-name-${role.id}`}
                        value={editRoleName}
                        onChange={e => setEditRoleName(e.target.value)}
                        className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-white"
                      />
                      <select
                        data-testid={`edit-role-scope-${role.id}`}
                        value={editRoleScope}
                        onChange={e => setEditRoleScope(e.target.value as IamRoleScope)}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                      >
                        <option value="apm">APM</option>
                        <option value="studio">Studio</option>
                        <option value="shared">Delad</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      data-testid={`edit-role-desc-${role.id}`}
                      placeholder="Beskrivning..."
                      value={editRoleDesc}
                      onChange={e => setEditRoleDesc(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200"
                    />
                    <div className="flex flex-wrap gap-2">
                      {APP_PERMISSIONS.map(perm => (
                        <label key={perm} className="flex items-center gap-1 text-[11px] font-mono text-slate-300">
                          <input
                            type="checkbox"
                            data-testid={`edit-role-perm-${role.id}-${perm}`}
                            checked={editRolePerms.includes(perm)}
                            onChange={() => setEditRolePerms(prev => toggleItem(prev, perm))}
                          />
                          <span>{perm}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        data-testid={`save-role-${role.id}`}
                        disabled={busyKey === `upd-role-${role.id}` || !editRoleName.trim() || editRolePerms.length === 0}
                        onClick={async () => {
                          await onUpdateRole(role.id, {
                            name: editRoleName.trim(),
                            description: editRoleDesc.trim(),
                            appScope: editRoleScope,
                            permissions: editRolePerms
                          });
                          setEditingRoleId(null);
                        }}
                        className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                      >
                        Spara roll
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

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
                  <input type="checkbox" checked={newRolePerms.includes(perm)} onChange={() => setNewRolePerms(prev => toggleItem(prev, perm))} />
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
          {customGroups.map(grp => {
            const isEditing = editingGroupId === grp.id;
            return (
              <div key={grp.id} className="p-3 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-white">{grp.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                        Space-lokal — skyddas vid utrullning
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-1">{grp.roleIds.join(", ")}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid={`edit-group-${grp.id}`}
                      onClick={() => {
                        if (isEditing) {
                          setEditingGroupId(null);
                        } else {
                          setEditingGroupId(grp.id);
                          setEditGroupName(grp.name);
                          setEditGroupDesc(grp.description);
                          setEditGroupRoleIds([...grp.roleIds]);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      {isEditing ? "Avbryt" : "Redigera"}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `del-group-${grp.id}`}
                      onClick={() => void onDeleteGroup(grp.id)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer"
                    >
                      Ta bort
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-700 space-y-2">
                    <input
                      type="text"
                      data-testid={`edit-group-name-${grp.id}`}
                      value={editGroupName}
                      onChange={e => setEditGroupName(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-white"
                    />
                    <input
                      type="text"
                      data-testid={`edit-group-desc-${grp.id}`}
                      placeholder="Beskrivning..."
                      value={editGroupDesc}
                      onChange={e => setEditGroupDesc(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200"
                    />
                    <div className="flex flex-wrap gap-2">
                      {roles.map(role => (
                        <label key={role.id} className="flex items-center gap-1 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            data-testid={`edit-group-role-${grp.id}-${role.id}`}
                            checked={editGroupRoleIds.includes(role.id)}
                            onChange={() => setEditGroupRoleIds(prev => toggleItem(prev, role.id))}
                          />
                          <span>{role.name}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        data-testid={`save-group-${grp.id}`}
                        disabled={busyKey === `upd-group-${grp.id}` || !editGroupName.trim()}
                        onClick={async () => {
                          await onUpdateGroup(grp.id, {
                            name: editGroupName.trim(),
                            description: editGroupDesc.trim(),
                            roleIds: editGroupRoleIds
                          });
                          setEditingGroupId(null);
                        }}
                        className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                      >
                        Spara rollgrupp
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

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
                  <input type="checkbox" checked={newGroupRoleIds.includes(role.id)} onChange={() => setNewGroupRoleIds(prev => toggleItem(prev, role.id))} />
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
