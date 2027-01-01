import { useCallback, useEffect, useState } from "react";
import type { AccessMode, AppPermission, IamAdminSummaryDto, IamRoleScope, IamUserDto } from "@shared";
import { getApiUrl, getAuthHeaders, notifyIfUnauthorized } from "../apm-lens/apiClient";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { AccessPolicyCard } from "./AccessPolicyCard";
import { RolesAndGroupsPanel } from "./RolesAndGroupsPanel";
import { UsersAndInvitesPanel } from "./UsersAndInvitesPanel";

type AdminTab = "users" | "roles";

/**
 * Skalbar Miljö-Admin v2 med flikindelning, kompakt åtkomstpolicy och massåtgärder (#379, #381).
 */
export default function InstanceAdminView() {
  const { isRoot, refreshAuthMe } = useAuthPermissions();
  const [summary, setSummary] = useState<IamAdminSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [showPolicyCard, setShowPolicyCard] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl("/api/admin/iam/summary"), {
        headers: getAuthHeaders(false)
      });
      if (notifyIfUnauthorized(res)) return;
      const data = (await res.json()) as IamAdminSummaryDto & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || `Kunde inte hämta IAM-inställningar (HTTP ${res.status}).`);
        return;
      }
      setSummary(data);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid inläsning av Miljö-Admin.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl("/api/admin/iam/summary"), {
      headers: getAuthHeaders(false)
    })
      .then(async res => {
        if (cancelled || notifyIfUnauthorized(res)) return;
        const data = (await res.json()) as IamAdminSummaryDto & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setErrorMsg(data.error || `Kunde inte hämta IAM-inställningar (HTTP ${res.status}).`);
          return;
        }
        setSummary(data);
        setErrorMsg(null);
      })
      .catch(err => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid inläsning av Miljö-Admin.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runMutation = async (key: string, urlPath: string, method: string, body?: unknown): Promise<boolean> => {
    setBusyKey(key);
    setErrorMsg(null);
    try {
      const res = await fetch(getApiUrl(urlPath), {
        method,
        headers: getAuthHeaders(body !== undefined),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
      if (notifyIfUnauthorized(res)) return false;
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || `Åtgärd misslyckades (HTTP ${res.status}).`);
        return false;
      }
      await Promise.all([loadSummary(), refreshAuthMe()]);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid IAM-uppdatering.");
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !summary) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-slate-950 text-slate-400 text-xs font-mono">
        Läser in Miljö-Admin &amp; IAM-policy...
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-slate-950 text-slate-100 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold">
              Modul 7: Plattform &amp; Instanslokal IAM (ADR 0028)
            </span>
            <h1 className="text-xl font-extrabold text-white mt-0.5">Miljö-Admin: Åtkomst, Användare &amp; Roller</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
            {summary && (
              <div
                data-testid="admin-policy-badge"
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs"
              >
                <span className="text-slate-400">Inloggningsläge:</span>
                <span className="font-bold text-white">
                  {summary.policy.accessMode === "invite_only" ? "Endast inbjudna" : "Domänöppen"}
                </span>
                <span className="text-slate-600">&bull;</span>
                <button
                  type="button"
                  data-testid="toggle-access-policy-btn"
                  aria-expanded={showPolicyCard}
                  onClick={() => setShowPolicyCard(prev => !prev)}
                  className="text-purple-400 hover:text-purple-300 font-extrabold cursor-pointer"
                >
                  {showPolicyCard ? "Dölj" : "Ändra"}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadSummary()}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
            >
              Uppdatera
            </button>
          </div>
        </header>

        {errorMsg && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-200 text-xs font-bold">
            {errorMsg}
          </div>
        )}

        {summary && showPolicyCard && (
          <AccessPolicyCard
            key={`${summary.policy.accessMode}:${summary.policy.defaultGroupId}:${summary.policy.updatedAt}`}
            policy={summary.policy}
            groups={summary.groups}
            busy={busyKey === "policy"}
            onSavePolicy={async (accessMode: AccessMode, defaultGroupId: string) => {
              const ok = await runMutation("policy", "/api/admin/iam/policy", "PUT", { accessMode, defaultGroupId });
              if (ok) setShowPolicyCard(false);
            }}
          />
        )}

        {summary && (
          <>
            <div role="tablist" aria-label="Miljö-Admin sektioner" className="flex gap-2 border-b border-slate-800 pb-2">
              <button
                type="button"
                role="tab"
                data-testid="admin-tab-users"
                aria-selected={activeTab === "users"}
                onClick={() => setActiveTab("users")}
                className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                  activeTab === "users"
                    ? "bg-purple-600 text-white shadow shadow-purple-600/20"
                    : "bg-slate-900 text-slate-400 hover:text-white border border-slate-800"
                }`}
              >
                Användare &amp; Inbjudningar ({summary.users.length})
              </button>
              <button
                type="button"
                role="tab"
                data-testid="admin-tab-roles"
                aria-selected={activeTab === "roles"}
                onClick={() => setActiveTab("roles")}
                className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                  activeTab === "roles"
                    ? "bg-purple-600 text-white shadow shadow-purple-600/20"
                    : "bg-slate-900 text-slate-400 hover:text-white border border-slate-800"
                }`}
              >
                Roller &amp; Rollgrupper ({summary.roles.length}/{summary.groups.length})
              </button>
            </div>

            {activeTab === "users" ? (
              <UsersAndInvitesPanel
                users={summary.users}
                roles={summary.roles}
                groups={summary.groups}
                callerIsRoot={isRoot}
                busyKey={busyKey}
                onInviteUser={async input => {
                  await runMutation("invite", "/api/admin/iam/users", "POST", { ...input, status: "invited" });
                }}
                onUpdateUser={async (email: string, patch: { status?: IamUserDto["status"]; isRoot?: boolean; groupIds?: string[]; directRoleIds?: string[] }) => {
                  await runMutation(email, `/api/admin/iam/users/${encodeURIComponent(email)}`, "PATCH", patch);
                }}
                onDeleteUser={async (email: string) => {
                  await runMutation(email, `/api/admin/iam/users/${encodeURIComponent(email)}`, "DELETE");
                }}
                onBulkUsers={async payload => {
                  await runMutation("bulk", "/api/admin/iam/users/bulk", "POST", payload);
                }}
              />
            ) : (
              <RolesAndGroupsPanel
                roles={summary.roles}
                groups={summary.groups}
                busyKey={busyKey}
                onDuplicateRole={async id => {
                  await runMutation(`dup-role-${id}`, `/api/admin/iam/roles/${encodeURIComponent(id)}/duplicate`, "POST", {});
                }}
                onCreateRole={async (input: { name: string; description: string; appScope: IamRoleScope; permissions: AppPermission[] }) => {
                  await runMutation("create-role", "/api/admin/iam/roles", "POST", input);
                }}
                onUpdateRole={async (id, patch) => {
                  await runMutation(`upd-role-${id}`, `/api/admin/iam/roles/${encodeURIComponent(id)}`, "PUT", patch);
                }}
                onDeleteRole={async id => {
                  await runMutation(`del-role-${id}`, `/api/admin/iam/roles/${encodeURIComponent(id)}`, "DELETE");
                }}
                onDuplicateGroup={async id => {
                  await runMutation(`dup-group-${id}`, `/api/admin/iam/groups/${encodeURIComponent(id)}/duplicate`, "POST", {});
                }}
                onCreateGroup={async (input: { name: string; description: string; roleIds: string[] }) => {
                  await runMutation("create-group", "/api/admin/iam/groups", "POST", input);
                }}
                onUpdateGroup={async (id, patch) => {
                  await runMutation(`upd-group-${id}`, `/api/admin/iam/groups/${encodeURIComponent(id)}`, "PUT", patch);
                }}
                onDeleteGroup={async id => {
                  await runMutation(`del-group-${id}`, `/api/admin/iam/groups/${encodeURIComponent(id)}`, "DELETE");
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
