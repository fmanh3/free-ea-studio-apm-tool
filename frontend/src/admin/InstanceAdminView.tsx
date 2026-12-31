import { useCallback, useEffect, useState } from "react";
import type { AccessMode, AppPermission, IamAdminSummaryDto, IamRoleScope, IamUserDto } from "@shared";
import { getApiUrl, getAuthHeaders, notifyIfUnauthorized } from "../apm-lens/apiClient";
import { useAuthPermissions } from "../auth/authPermissionsHook";
import { AccessPolicyCard } from "./AccessPolicyCard";
import { RolesAndGroupsPanel } from "./RolesAndGroupsPanel";
import { UsersAndInvitesPanel } from "./UsersAndInvitesPanel";

/**
 * Miljö-Admin-arbetsyta för instanslokal IAM/RBAC, åtkomstpolicy och användarinbjudningar (#308).
 */
export default function InstanceAdminView() {
  const { isRoot, refreshAuthMe } = useAuthPermissions();
  const [summary, setSummary] = useState<IamAdminSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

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

  const runMutation = async (key: string, urlPath: string, method: string, body?: unknown) => {
    setBusyKey(key);
    setErrorMsg(null);
    try {
      const res = await fetch(getApiUrl(urlPath), {
        method,
        headers: getAuthHeaders(body !== undefined),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
      if (notifyIfUnauthorized(res)) return;
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || `Åtgärd misslyckades (HTTP ${res.status}).`);
        return;
      }
      await Promise.all([loadSummary(), refreshAuthMe()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Nätverksfel vid IAM-uppdatering.");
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
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold">
              Modul 7: Plattform &amp; Instanslokal IAM (ADR 0028)
            </span>
            <h1 className="text-xl font-extrabold text-white mt-0.5">Miljö-Admin: Åtkomst, Användare &amp; Roller</h1>
          </div>
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer self-start"
          >
            Uppdatera
          </button>
        </header>

        {errorMsg && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-500/60 text-rose-200 text-xs font-bold">
            {errorMsg}
          </div>
        )}

        {summary && (
          <>
            <AccessPolicyCard
              key={`${summary.policy.accessMode}:${summary.policy.defaultGroupId}:${summary.policy.updatedAt}`}
              policy={summary.policy}
              groups={summary.groups}
              busy={busyKey === "policy"}
              onSavePolicy={(accessMode: AccessMode, defaultGroupId: string) =>
                runMutation("policy", "/api/admin/iam/policy", "PUT", { accessMode, defaultGroupId })
              }
            />

            <UsersAndInvitesPanel
              users={summary.users}
              roles={summary.roles}
              groups={summary.groups}
              callerIsRoot={isRoot}
              busyKey={busyKey}
              onInviteUser={input =>
                runMutation("invite", "/api/admin/iam/users", "POST", { ...input, status: "invited" })
              }
              onUpdateUser={(email: string, patch: { status?: IamUserDto["status"]; isRoot?: boolean; groupIds?: string[]; directRoleIds?: string[] }) =>
                runMutation(email, `/api/admin/iam/users/${encodeURIComponent(email)}`, "PATCH", patch)
              }
              onDeleteUser={(email: string) =>
                runMutation(email, `/api/admin/iam/users/${encodeURIComponent(email)}`, "DELETE")
              }
            />

            <RolesAndGroupsPanel
              roles={summary.roles}
              groups={summary.groups}
              busyKey={busyKey}
              onDuplicateRole={id => runMutation(`dup-role-${id}`, `/api/admin/iam/roles/${encodeURIComponent(id)}/duplicate`, "POST", {})}
              onCreateRole={(input: { name: string; description: string; appScope: IamRoleScope; permissions: AppPermission[] }) =>
                runMutation("create-role", "/api/admin/iam/roles", "POST", input)
              }
              onDeleteRole={id => runMutation(`del-role-${id}`, `/api/admin/iam/roles/${encodeURIComponent(id)}`, "DELETE")}
              onDuplicateGroup={id => runMutation(`dup-group-${id}`, `/api/admin/iam/groups/${encodeURIComponent(id)}/duplicate`, "POST", {})}
              onCreateGroup={(input: { name: string; description: string; roleIds: string[] }) =>
                runMutation("create-group", "/api/admin/iam/groups", "POST", input)
              }
              onDeleteGroup={id => runMutation(`del-group-${id}`, `/api/admin/iam/groups/${encodeURIComponent(id)}`, "DELETE")}
            />
          </>
        )}
      </div>
    </div>
  );
}
