import { useState } from "react";
import type { IamRoleDto, IamRoleGroupDto, IamUserDto } from "@shared";
import {
  type AdminUserStatusFilter,
  computeDomainCounts,
  filterIamUsers,
  getBulkLockStatus
} from "./adminUserFilters";
import { InviteUserDrawerForm } from "./InviteUserDrawerForm";
import { type BulkUsersMutationPayload, UsersBulkActionBar } from "./UsersBulkActionBar";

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
  onBulkUsers: (payload: BulkUsersMutationPayload) => Promise<void>;
}

/**
 * Skalbar användaradministration med infällbart inbjudningsformulär, sök, domän-/rollfilter,
 * paginering (#379) samt multi-select och massåtgärder (#381).
 */
export function UsersAndInvitesPanel({
  users,
  roles,
  groups,
  callerIsRoot,
  busyKey,
  onInviteUser,
  onUpdateUser,
  onDeleteUser,
  onBulkUsers
}: UsersAndInvitesPanelProps) {
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [domainFilter, setDomainFilter] = useState("all");
  const [groupOrRootFilter, setGroupOrRootFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<AdminUserStatusFilter>("all");
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const [copiedInfo, setCopiedInfo] = useState<string | null>(null);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editGroupIds, setEditGroupIds] = useState<string[]>([]);
  const [editDirectRoleIds, setEditDirectRoleIds] = useState<string[]>([]);

  const toggleInList = (list: readonly string[], item: string): string[] =>
    list.includes(item) ? list.filter(x => x !== item) : [...list, item];

  const resetPagingAndSelection = () => {
    setCurrentPage(1);
    setSelectAllMatching(false);
    setSelectedEmails([]);
  };

  const clearFilters = () => {
    setSearchQuery("");
    setDomainFilter("all");
    setGroupOrRootFilter("all");
    setRoleFilter("all");
    setStatusFilter("all");
    resetPagingAndSelection();
  };

  const domainCounts = computeDomainCounts(users);
  const activeRootCount = users.filter(u => u.isRoot && u.status !== "disabled").length;
  const filteredUsers = filterIamUsers(users, groups, {
    searchQuery,
    domainFilter,
    groupOrRootFilter,
    roleFilter,
    statusFilter
  });

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageUsers = filteredUsers.slice(startIdx, startIdx + pageSize);

  const selectableFilteredUsers = filteredUsers.filter(
    u => !getBulkLockStatus(u, callerIsRoot, activeRootCount).locked
  );
  const selectablePageUsers = pageUsers.filter(
    u => !getBulkLockStatus(u, callerIsRoot, activeRootCount).locked
  );
  const selectedEmailSet = new Set(selectedEmails);
  const effectiveSelectedUsers = selectAllMatching
    ? selectableFilteredUsers
    : selectableFilteredUsers.filter(u => selectedEmailSet.has(u.email));
  const effectiveSelectedSet = new Set(effectiveSelectedUsers.map(u => u.email));
  const allPageSelected =
    selectablePageUsers.length > 0 && selectablePageUsers.every(u => effectiveSelectedSet.has(u.email));

  const buildInviteUrl = (email: string) => {
    const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "";
    return `${origin}/?invited=${encodeURIComponent(email)}`;
  };

  const copyLinks = async (emails: readonly string[]) => {
    if (emails.length === 0) return;
    const text = emails.map(buildInviteUrl).join("\n");
    try {
      await navigator.clipboard?.writeText?.(text);
    } catch (err) {
      console.debug("Kunde inte kopiera till urklipp:", err);
    }
    setCopiedInfo(
      emails.length === 1
        ? `Inbjudningslänk kopierad för ${emails[0]}`
        : `${emails.length} inbjudningslänkar kopierade till urklipp`
    );
  };

  const handleTogglePageSelection = () => {
    if (allPageSelected) {
      const pageSet = new Set(selectablePageUsers.map(u => u.email));
      setSelectAllMatching(false);
      setSelectedEmails(prev => prev.filter(e => !pageSet.has(e)));
    } else {
      setSelectAllMatching(false);
      setSelectedEmails(prev => Array.from(new Set([...prev, ...selectablePageUsers.map(u => u.email)])));
    }
  };

  const roleNameMap = new Map(roles.map(r => [r.id, r.name]));
  const groupNameMap = new Map(groups.map(g => [g.id, g.name]));
  const hasActiveFilter =
    Boolean(searchQuery.trim()) ||
    domainFilter !== "all" ||
    groupOrRootFilter !== "all" ||
    roleFilter !== "all" ||
    statusFilter !== "all";

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-md">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
            Användare &amp; Inbjudningar ({users.length} st)
          </span>
          <h3 className="text-base font-extrabold text-white">
            Root-konton, aktiva medlemmar &amp; individuella inbjudningar
          </h3>
        </div>
        <button
          type="button"
          data-testid="toggle-invite-form-btn"
          aria-expanded={showInviteForm}
          onClick={() => setShowInviteForm(prev => !prev)}
          className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer self-start sm:self-auto"
        >
          {showInviteForm ? "− Dölj inbjudningsformulär" : "+ Bjud in användare"}
        </button>
      </div>

      {showInviteForm && (
        <InviteUserDrawerForm
          roles={roles}
          groups={groups}
          callerIsRoot={callerIsRoot}
          busy={busyKey === "invite"}
          onInviteUser={onInviteUser}
          onClose={() => setShowInviteForm(false)}
        />
      )}

      <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input
            type="search"
            data-testid="users-search-input"
            aria-label="Sök e-post eller visningsnamn"
            placeholder="Sök e-post eller namn..."
            value={searchQuery}
            onChange={e => {
              setSearchQuery(e.target.value);
              resetPagingAndSelection();
            }}
            className="lg:col-span-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-purple-500"
          />

          <select
            data-testid="users-domain-filter"
            aria-label="Filtrera på e-postdomän"
            value={domainFilter}
            onChange={e => {
              setDomainFilter(e.target.value);
              resetPagingAndSelection();
            }}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-purple-500"
          >
            <option value="all">Alla domäner ({users.length})</option>
            {domainCounts.map(entry => (
              <option key={entry.domain} value={entry.domain}>
                {entry.domain} ({entry.count})
              </option>
            ))}
          </select>

          <select
            data-testid="users-group-filter"
            aria-label="Filtrera på rollgrupp eller Root"
            value={groupOrRootFilter}
            onChange={e => {
              setGroupOrRootFilter(e.target.value);
              resetPagingAndSelection();
            }}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-purple-500"
          >
            <option value="all">Alla grupper &amp; Root</option>
            <option value="root_only">Endast Root</option>
            {groups.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            data-testid="users-role-filter"
            aria-label="Filtrera på roll"
            value={roleFilter}
            onChange={e => {
              setRoleFilter(e.target.value);
              resetPagingAndSelection();
            }}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-purple-500"
          >
            <option value="all">Alla roller</option>
            {roles.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <select
            data-testid="users-status-filter"
            aria-label="Filtrera på status"
            value={statusFilter}
            onChange={e => {
              setStatusFilter(e.target.value as AdminUserStatusFilter);
              resetPagingAndSelection();
            }}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-purple-500"
          >
            <option value="all">Alla statusar</option>
            <option value="active">Aktiva</option>
            <option value="invited">Inbjudna</option>
            <option value="disabled">Spärrade</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-1.5 text-slate-200 font-bold cursor-pointer">
              <input
                type="checkbox"
                data-testid="select-page-users-checkbox"
                checked={allPageSelected}
                disabled={selectablePageUsers.length === 0}
                onChange={handleTogglePageSelection}
              />
              <span>Markera alla på sidan</span>
            </label>
            <span data-testid="users-pagination-summary" className="font-mono">
              {filteredUsers.length === 0
                ? "Visar 0 av 0 matchande"
                : `Visar ${startIdx + 1}–${startIdx + pageUsers.length} av ${filteredUsers.length} matchande`}
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                data-testid="users-clear-filters-btn"
                onClick={clearFilters}
                className="text-sky-400 hover:text-sky-300 font-bold underline cursor-pointer"
              >
                Rensa filter
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              data-testid="users-page-size-select"
              aria-label="Rader per sida"
              value={String(pageSize)}
              onChange={e => {
                setPageSize(Number(e.target.value) || 25);
                setCurrentPage(1);
              }}
              className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="25">25 / sida</option>
              <option value="50">50 / sida</option>
              <option value="100">100 / sida</option>
            </select>
            <button
              type="button"
              data-testid="users-prev-page-btn"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="px-2 py-1 rounded bg-slate-900 border border-slate-700 disabled:opacity-40 text-slate-200 font-bold cursor-pointer"
            >
              Föregående
            </button>
            <span className="font-mono text-slate-300">
              {safePage}/{totalPages}
            </span>
            <button
              type="button"
              data-testid="users-next-page-btn"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              className="px-2 py-1 rounded bg-slate-900 border border-slate-700 disabled:opacity-40 text-slate-200 font-bold cursor-pointer"
            >
              Nästa
            </button>
          </div>
        </div>
      </div>

      {allPageSelected && !selectAllMatching && selectableFilteredUsers.length > selectablePageUsers.length && (
        <div
          data-testid="select-all-matching-banner"
          className="bg-sky-950/60 border border-sky-500/40 rounded-xl px-4 py-2 text-xs text-sky-200 flex flex-wrap items-center justify-between gap-2"
        >
          <span>Alla {selectablePageUsers.length} valbara användare på denna sida är markerade.</span>
          <button
            type="button"
            data-testid="select-all-matching-btn"
            onClick={() => setSelectAllMatching(true)}
            className="font-extrabold text-sky-300 hover:text-white underline cursor-pointer"
          >
            Markera samtliga {selectableFilteredUsers.length} matchande användare
          </button>
        </div>
      )}

      <UsersBulkActionBar
        selectedUsers={effectiveSelectedUsers}
        roles={roles}
        groups={groups}
        busy={busyKey === "bulk"}
        onClearSelection={() => {
          setSelectAllMatching(false);
          setSelectedEmails([]);
        }}
        onCopyInviteLinks={copyLinks}
        onBulkMutate={async payload => {
          await onBulkUsers(payload);
          if (payload.action === "delete") {
            setSelectAllMatching(false);
            setSelectedEmails([]);
          }
        }}
      />

      {copiedInfo && (
        <div role="status" className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 text-xs font-bold">
          {copiedInfo}
        </div>
      )}

      <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden bg-slate-950/50">
        {pageUsers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Inga användarkonton matchar aktuella filter.
          </div>
        ) : (
          pageUsers.map(u => {
            const lock = getBulkLockStatus(u, callerIsRoot, activeRootCount);
            const isBusy = busyKey === u.email;
            const isEditing = editingEmail === u.email;
            const isChecked = !lock.locked && effectiveSelectedSet.has(u.email);

            return (
              <div key={u.email} className="p-4 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      data-testid={`select-user-${u.email}`}
                      aria-label={`Markera ${u.email}`}
                      disabled={lock.locked}
                      title={lock.reason ?? `Markera ${u.email}`}
                      checked={isChecked}
                      onChange={() => {
                        setSelectAllMatching(false);
                        setSelectedEmails(prev => toggleInList(prev, u.email));
                      }}
                      className="mt-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    />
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
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid={`copy-invite-link-${u.email}`}
                      onClick={() => void copyLinks([u.email])}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-xs font-bold cursor-pointer"
                    >
                      Kopiera inbjudningslänk
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || lock.locked}
                      title={lock.reason ?? undefined}
                      onClick={() => {
                        if (isEditing) {
                          setEditingEmail(null);
                        } else {
                          setEditingEmail(u.email);
                          setEditGroupIds([...u.groupIds]);
                          setEditDirectRoleIds([...u.directRoleIds]);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      {isEditing ? "Avbryt" : "Redigera roller"}
                    </button>
                    <button
                      type="button"
                      data-testid={`toggle-user-status-${u.email}`}
                      disabled={isBusy || lock.locked}
                      title={lock.reason ?? undefined}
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
                      disabled={isBusy || lock.locked}
                      title={lock.reason ?? undefined}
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
          })
        )}
      </div>
    </section>
  );
}
