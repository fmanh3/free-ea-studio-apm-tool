import { useState } from "react";
import type { IamRoleDto, IamRoleGroupDto, IamUserDto } from "@shared";
import { computeDomainCounts } from "./adminUserFilters";

export type BulkUsersMutationPayload =
  | {
      emails: string[];
      action: "update_roles";
      rolePatchMode: "add" | "remove" | "replace";
      groupIds: string[];
      directRoleIds: string[];
    }
  | {
      emails: string[];
      action: "set_status";
      status: "disabled" | "active";
    }
  | {
      emails: string[];
      action: "delete";
    };

export interface UsersBulkActionBarProps {
  selectedUsers: readonly IamUserDto[];
  roles: readonly IamRoleDto[];
  groups: readonly IamRoleGroupDto[];
  busy: boolean;
  onClearSelection: () => void;
  onCopyInviteLinks: (emails: readonly string[]) => Promise<void>;
  onBulkMutate: (payload: BulkUsersMutationPayload) => Promise<void>;
}

/**
 * Massåtgärdslist för markerade användare i Miljö-Admin (#381).
 */
export function UsersBulkActionBar({
  selectedUsers,
  roles,
  groups,
  busy,
  onClearSelection,
  onCopyInviteLinks,
  onBulkMutate
}: UsersBulkActionBarProps) {
  const [showRolesPanel, setShowRolesPanel] = useState(false);
  const [rolePatchMode, setRolePatchMode] = useState<"add" | "remove" | "replace">("add");
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [directRoleIds, setDirectRoleIds] = useState<string[]>([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  if (selectedUsers.length === 0) return null;

  const emails = selectedUsers.map(u => u.email);
  const domainSummary = computeDomainCounts(selectedUsers);
  const toggleItem = (list: readonly string[], item: string): string[] =>
    list.includes(item) ? list.filter(x => x !== item) : [...list, item];

  return (
    <div
      data-testid="users-bulk-action-bar"
      className="bg-purple-950/35 border border-purple-500/40 rounded-xl p-3.5 space-y-3"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs font-extrabold text-purple-200">{emails.length} användare markerade</span>
          <button
            type="button"
            onClick={onClearSelection}
            className="text-[11px] font-bold text-slate-400 hover:text-white underline cursor-pointer"
          >
            Rensa urval
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="bulk-copy-links-btn"
            disabled={busy}
            onClick={() => void onCopyInviteLinks(emails)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-xs font-bold cursor-pointer"
          >
            Kopiera inbjudningslänkar ({emails.length})
          </button>
          <button
            type="button"
            data-testid="bulk-edit-roles-btn"
            disabled={busy}
            onClick={() => setShowRolesPanel(prev => !prev)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-purple-500/40 text-purple-200 text-xs font-bold cursor-pointer"
          >
            Redigera roller ({emails.length})
          </button>
          <button
            type="button"
            data-testid="bulk-disable-btn"
            disabled={busy}
            onClick={() => void onBulkMutate({ emails, action: "set_status", status: "disabled" })}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-amber-950/70 border border-amber-500/40 text-amber-300 text-xs font-bold cursor-pointer"
          >
            Spärra konton ({emails.length})
          </button>
          <button
            type="button"
            data-testid="bulk-activate-btn"
            disabled={busy}
            onClick={() => void onBulkMutate({ emails, action: "set_status", status: "active" })}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-xs font-bold cursor-pointer"
          >
            Återaktivera ({emails.length})
          </button>
          <button
            type="button"
            data-testid="bulk-delete-btn"
            disabled={busy}
            onClick={() => setConfirmDeleteOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer"
          >
            Ta bort ({emails.length})
          </button>
        </div>
      </div>

      {showRolesPanel && (
        <div data-testid="bulk-roles-panel" className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Hur ska valda roller appliceras?
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              <label className="flex items-center gap-1.5 text-emerald-300 font-bold cursor-pointer">
                <input
                  type="radio"
                  name="bulkRolePatchMode"
                  data-testid="bulk-role-mode-add"
                  checked={rolePatchMode === "add"}
                  onChange={() => setRolePatchMode("add")}
                />
                <span>Lägg till (bevarar övriga roller)</span>
              </label>
              <label className="flex items-center gap-1.5 text-amber-300 font-bold cursor-pointer">
                <input
                  type="radio"
                  name="bulkRolePatchMode"
                  data-testid="bulk-role-mode-remove"
                  checked={rolePatchMode === "remove"}
                  onChange={() => setRolePatchMode("remove")}
                />
                <span>Ta bort</span>
              </label>
              <label className="flex items-center gap-1.5 text-rose-300 font-bold cursor-pointer">
                <input
                  type="radio"
                  name="bulkRolePatchMode"
                  data-testid="bulk-role-mode-replace"
                  checked={rolePatchMode === "replace"}
                  onChange={() => setRolePatchMode("replace")}
                />
                <span>Ersätt alla roller</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase text-slate-400">Rollgrupper</div>
            <div className="flex flex-wrap gap-2">
              {groups.map(grp => (
                <label key={grp.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid={`bulk-group-${grp.id}`}
                    checked={groupIds.includes(grp.id)}
                    onChange={() => setGroupIds(prev => toggleItem(prev, grp.id))}
                  />
                  <span>{grp.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase text-slate-400">Tilläggsroller</div>
            <div className="flex flex-wrap gap-2">
              {roles.map(role => (
                <label key={role.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid={`bulk-role-${role.id}`}
                    checked={directRoleIds.includes(role.id)}
                    onChange={() => setDirectRoleIds(prev => toggleItem(prev, role.id))}
                  />
                  <span>{role.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRolesPanel(false)}
              className="px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
            >
              Avbryt
            </button>
            <button
              type="button"
              data-testid="bulk-apply-roles-btn"
              disabled={busy}
              onClick={async () => {
                await onBulkMutate({ emails, action: "update_roles", rolePatchMode, groupIds, directRoleIds });
                setShowRolesPanel(false);
              }}
              className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs font-extrabold cursor-pointer"
            >
              Tillämpa på {emails.length} användare
            </button>
          </div>
        </div>
      )}

      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="bulk-delete-confirm-dialog"
          className="bg-rose-950/60 border border-rose-500/60 rounded-xl p-4 space-y-3"
        >
          <div className="text-xs font-extrabold text-rose-200">
            Bekräfta massradering av {emails.length} användarkonton
          </div>
          <p className="text-xs text-rose-100/90">
            Följande e-postdomäner berörs och samtliga aktiva sessioner återkallas omedelbart:{" "}
            <strong className="font-mono">
              {domainSummary.map(d => `${d.domain} (${d.count})`).join(", ")}
            </strong>
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-testid="bulk-delete-cancel-btn"
              onClick={() => setConfirmDeleteOpen(false)}
              className="px-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
            >
              Avbryt
            </button>
            <button
              type="button"
              data-testid="bulk-delete-confirm-btn"
              disabled={busy}
              onClick={async () => {
                await onBulkMutate({ emails, action: "delete" });
                setConfirmDeleteOpen(false);
                onClearSelection();
              }}
              className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold cursor-pointer"
            >
              Ja, ta bort {emails.length} konton
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
