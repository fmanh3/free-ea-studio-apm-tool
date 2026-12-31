import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { isAccessMode, isAppPermission, type AccessMode, type AppPermission } from "@shared";
import { AUTH_EXPIRED_EVENT, getApiUrl, notifyIfUnauthorized } from "./apm-lens/apiClient";
import { OPEN_STUDIO_PAGE_EVENT, type StudioJumpPayload } from "./apm-lens/explorer/ObjectDiagramOccurrencesSection";
import { AuthPermissionsProvider } from "./auth/AuthPermissionsContext";
import {
  formatEnvironmentBadge,
  type AppRuntimeConfig,
  type UserProfile
} from "./auth/authHelpers";
import { LoginScreen } from "./auth/LoginScreen";
import { WorkspaceErrorBoundary } from "./WorkspaceErrorBoundary";

const ApmLensApp = lazy(() => import("./apm-lens/ApmLensApp"));
const EaStudioApp = lazy(() => import("./ea-studio/EaStudioApp"));
const InstanceAdminView = lazy(() => import("./admin/InstanceAdminView"));

type WorkspaceAppId = "apm" | "studio" | "admin";

function readStoredUserProfile(): UserProfile | null {
  try {
    const saved = localStorage.getItem("labb_user");
    if (!saved) return null;
    const parsed = JSON.parse(saved) as Partial<UserProfile>;
    if (parsed && typeof parsed.name === "string" && typeof parsed.email === "string") {
      return {
        name: parsed.name,
        email: parsed.email,
        picture: typeof parsed.picture === "string" ? parsed.picture : undefined,
        authMethod: typeof parsed.authMethod === "string" ? parsed.authMethod : undefined,
        isRoot: typeof parsed.isRoot === "boolean" ? parsed.isRoot : undefined,
        permissions: Array.isArray(parsed.permissions)
          ? parsed.permissions.filter((p): p is AppPermission => typeof p === "string" && isAppPermission(p))
          : undefined
      };
    }
    return null;
  } catch {
    localStorage.removeItem("labb_user");
    return null;
  }
}

function readInitialStudioJumpTarget(): { initialApp: WorkspaceAppId; jumpTarget: StudioJumpPayload | null } {
  if (typeof window === "undefined") {
    return { initialApp: "apm", jumpTarget: null };
  }
  const params = new URLSearchParams(window.location.search);
  const appParam = params.get("app");
  const boardId = params.get("boardId");
  const pageId = params.get("pageId") || undefined;
  const nodeId = params.get("nodeId") || undefined;
  const jumpTarget = boardId && pageId ? { boardId, pageId, canvasNodeId: nodeId } : null;
  const initialApp: WorkspaceAppId =
    appParam === "admin" ? "admin" : appParam === "studio" || jumpTarget ? "studio" : "apm";
  return {
    initialApp,
    jumpTarget
  };
}

function resolveAllowedApp(
  requested: WorkspaceAppId,
  access: { canReadApm: boolean; canReadStudio: boolean; canAdminInstance: boolean }
): WorkspaceAppId | null {
  if (requested === "apm" && access.canReadApm) return "apm";
  if (requested === "studio" && access.canReadStudio) return "studio";
  if (requested === "admin" && access.canAdminInstance) return "admin";
  if (access.canReadApm) return "apm";
  if (access.canReadStudio) return "studio";
  if (access.canAdminInstance) return "admin";
  return null;
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("labb_token"));
  const [user, setUser] = useState<UserProfile | null>(readStoredUserProfile);
  const [permissions, setPermissions] = useState<AppPermission[]>(() => readStoredUserProfile()?.permissions ?? []);
  const [isRoot, setIsRoot] = useState<boolean>(() => Boolean(readStoredUserProfile()?.isRoot));
  const [accessMode, setAccessMode] = useState<AccessMode>("invite_only");
  const [authHydrated, setAuthHydrated] = useState<boolean>(false);
  const [{ initialApp, jumpTarget: initialJumpTarget }] = useState(readInitialStudioJumpTarget);
  const [currentApp, setCurrentApp] = useState<WorkspaceAppId>(initialApp);
  const [studioJumpTarget, setStudioJumpTarget] = useState<StudioJumpPayload | null>(initialJumpTarget);
  const [mcpTokenStatus, setMcpTokenStatus] = useState<string | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState<AppRuntimeConfig | null>(null);
  const [brokerError, setBrokerError] = useState<string | null>(null);

  const canReadApm = isRoot || permissions.includes("apm.read");
  const canReadStudio = isRoot || permissions.includes("studio.read");
  const canAdminInstance = isRoot || permissions.includes("instance.admin");
  const canUseMcp = isRoot || permissions.includes("apm.mcp");

  useEffect(() => {
    const onOpenStudioPage = (evt: Event) => {
      const custom = evt as CustomEvent<StudioJumpPayload>;
      if (!custom.detail?.boardId || !canReadStudio) return;
      setStudioJumpTarget(custom.detail);
      setCurrentApp("studio");
    };
    window.addEventListener(OPEN_STUDIO_PAGE_EVENT, onOpenStudioPage);
    return () => window.removeEventListener(OPEN_STUDIO_PAGE_EVENT, onOpenStudioPage);
  }, [canReadStudio]);

  const clearStudioJumpTarget = useCallback(() => {
    setStudioJumpTarget(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(getApiUrl("/api/config"))
      .then((res) => res.json())
      .then((config: AppRuntimeConfig) => {
        if (!cancelled) {
          setRuntimeConfig(config);
        }
      })
      .catch((err) => console.error("Kunde inte läsa in API-konfiguration:", err));
    return () => {
      cancelled = true;
    };
  }, []);

  const clearSessionState = useCallback((errorMessage?: string) => {
    localStorage.removeItem("labb_token");
    localStorage.removeItem("labb_user");
    setToken(null);
    setUser(null);
    setPermissions([]);
    setIsRoot(false);
    setAuthHydrated(false);
    setMcpTokenStatus(null);
    if (errorMessage) {
      setBrokerError(errorMessage);
    }
  }, []);

  const handleLoginSuccess = useCallback(
    (newToken: string, newUser: UserProfile, nextAccessMode?: AccessMode) => {
      const normalizedPerms = Array.isArray(newUser.permissions)
        ? newUser.permissions.filter((p): p is AppPermission => typeof p === "string" && isAppPermission(p))
        : [];
      const nextUser: UserProfile = {
        ...newUser,
        isRoot: Boolean(newUser.isRoot),
        permissions: normalizedPerms
      };
      localStorage.setItem("labb_token", newToken);
      localStorage.setItem("labb_user", JSON.stringify(nextUser));
      setToken(newToken);
      setUser(nextUser);
      setPermissions(normalizedPerms);
      setIsRoot(Boolean(nextUser.isRoot));
      if (nextAccessMode && isAccessMode(nextAccessMode)) {
        setAccessMode(nextAccessMode);
      }
      setAuthHydrated(normalizedPerms.length > 0 || Boolean(nextUser.isRoot));
      setBrokerError(null);
    },
    []
  );

  const refreshAuthMe = useCallback(async () => {
    const activeToken = localStorage.getItem("labb_token");
    if (!activeToken) return;
    try {
      const res = await fetch(getApiUrl("/api/auth/me"), {
        headers: { Authorization: `Bearer ${activeToken}` }
      });
      if (notifyIfUnauthorized(res)) return;
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        accessMode?: string;
        user?: UserProfile;
        error?: string;
      };
      if (res.status === 403) {
        clearSessionState(data.error || "Åtkomst nekad i denna miljö.");
        return;
      }
      if (!res.ok || !data.user) {
        return;
      }
      const hydratedPerms = Array.isArray(data.user.permissions)
        ? data.user.permissions.filter((p): p is AppPermission => typeof p === "string" && isAppPermission(p))
        : [];
      const nextUser: UserProfile = {
        ...data.user,
        isRoot: Boolean(data.user.isRoot),
        permissions: hydratedPerms
      };
      localStorage.setItem("labb_user", JSON.stringify(nextUser));
      setUser(nextUser);
      setPermissions(hydratedPerms);
      setIsRoot(Boolean(nextUser.isRoot));
      if (data.accessMode && isAccessMode(data.accessMode)) {
        setAccessMode(data.accessMode);
      }
      setAuthHydrated(true);
    } catch (err) {
      console.warn("Kunde inte verifiera aktuella behörigheter mot /api/auth/me:", err);
    }
  }, [clearSessionState]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetch(getApiUrl("/api/auth/me"), {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async res => {
        if (cancelled) return;
        if (notifyIfUnauthorized(res)) return;
        const data = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          accessMode?: string;
          user?: UserProfile;
          error?: string;
        };
        if (cancelled) return;
        if (res.status === 403) {
          clearSessionState(data.error || "Åtkomst nekad i denna miljö.");
          return;
        }
        if (!res.ok || !data.user) {
          return;
        }
        const hydratedPerms = Array.isArray(data.user.permissions)
          ? data.user.permissions.filter((p): p is AppPermission => typeof p === "string" && isAppPermission(p))
          : [];
        const nextUser: UserProfile = {
          ...data.user,
          isRoot: Boolean(data.user.isRoot),
          permissions: hydratedPerms
        };
        localStorage.setItem("labb_user", JSON.stringify(nextUser));
        setUser(nextUser);
        setPermissions(hydratedPerms);
        setIsRoot(Boolean(nextUser.isRoot));
        if (data.accessMode && isAccessMode(data.accessMode)) {
          setAccessMode(data.accessMode);
        }
        setAuthHydrated(true);
      })
      .catch(err => {
        console.warn("Kunde inte verifiera aktuella behörigheter mot /api/auth/me:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [token, clearSessionState]);

  useEffect(() => {
    if (token || typeof window === "undefined") return;
    const rawHash = window.location.hash || "";
    if (!rawHash.includes("broker_ticket=")) return;

    const params = new URLSearchParams(rawHash.startsWith("#") ? rawHash.slice(1) : rawHash);
    const ticket = params.get("broker_ticket")?.trim();
    if (!ticket) return;

    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);

    let cancelled = false;
    fetch(getApiUrl("/api/auth/broker-exchange"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket })
    })
      .then(async (res) => {
        const data = (await res.json()) as {
          success?: boolean;
          token?: string;
          user?: UserProfile;
          accessMode?: AccessMode;
          error?: string;
        };
        if (cancelled) return;
        if (res.ok && data.success && data.token && data.user) {
          handleLoginSuccess(data.token, data.user, data.accessMode);
        } else {
          setBrokerError(data.error || "SSO-biljettväxling misslyckades.");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBrokerError("Nätverksfel vid växling av SSO-biljett.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, handleLoginSuccess]);

  const handleLogout = useCallback(() => {
    const currentToken = localStorage.getItem("labb_token");
    if (currentToken) {
      void fetch(getApiUrl("/api/auth/logout"), {
        method: "POST",
        headers: { Authorization: `Bearer ${currentToken}` }
      }).catch((err) => {
        console.warn("Logout session revocation failed:", err);
      });
    }
    clearSessionState();
  }, [clearSessionState]);

  const handleIssueMcpToken = useCallback(async () => {
    if (!token) return;
    setMcpTokenStatus("Skapar MCP-token...");
    try {
      const res = await fetch(getApiUrl("/api/auth/mcp-token"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ ttlMinutes: 60 })
      });
      if (notifyIfUnauthorized(res)) return;
      const data = (await res.json()) as { success?: boolean; token?: string; error?: string };
      if (!res.ok || !data.token) {
        setMcpTokenStatus(data.error || "Kunde inte skapa MCP-token");
        return;
      }
      try {
        await navigator.clipboard?.writeText?.(data.token);
      } catch {
        // Ignore clipboard errors in headless or restricted contexts
      }
      setMcpTokenStatus("MCP-token kopierad (60m)");
    } catch {
      setMcpTokenStatus("Nätverksfel vid MCP-token");
    }
  }, [token]);

  useEffect(() => {
    const onAuthExpired = () => {
      handleLogout();
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
  }, [handleLogout]);

  const envBadge = formatEnvironmentBadge(runtimeConfig);

  if (!token) {
    return (
      <LoginScreen
        onLoginSuccess={handleLoginSuccess}
        runtimeConfig={runtimeConfig}
        initialError={brokerError}
      />
    );
  }

  const effectiveApp = authHydrated
    ? resolveAllowedApp(currentApp, { canReadApm, canReadStudio, canAdminInstance })
    : null;

  return (
    <AuthPermissionsProvider
      permissions={permissions}
      isRoot={isRoot}
      accessMode={accessMode}
      hydrated={authHydrated}
      refreshAuthMe={refreshAuthMe}
    >
      <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 font-sans overflow-hidden">
        <div className="bg-slate-900 border-b border-slate-800/80 px-4 py-2 flex justify-between items-center text-xs z-50">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 text-slate-400 select-none">
              <span className="font-bold text-slate-300">free-apm-workspace:</span>
              <span
                data-testid="instance-env-badge"
                title={envBadge.title}
                className={`text-[10px] px-2 py-0.5 rounded font-mono border font-bold ${envBadge.badgeClass}`}
              >
                {envBadge.label}
              </span>
            </div>

            <span className="text-slate-700 select-none">|</span>

            {user && (
              <div className="flex items-center gap-1.5 select-none text-[10px] font-bold text-slate-300">
                {user.picture && (
                  <img
                    src={user.picture}
                    alt={user.name}
                    className="w-5 h-5 rounded-full border border-purple-500/80 shadow shadow-purple-950/20"
                  />
                )}
                <span>{user.name}</span>
                {isRoot && (
                  <span className="px-1.5 py-0.5 rounded bg-purple-600/25 border border-purple-500/40 text-purple-300 text-[9px] font-extrabold uppercase">
                    Root
                  </span>
                )}
              </div>
            )}

            {canUseMcp && (
              <>
                <span className="text-slate-700 select-none">|</span>
                <button
                  type="button"
                  onClick={() => void handleIssueMcpToken()}
                  className="text-[10px] text-slate-400 hover:text-purple-300 font-bold uppercase transition-colors"
                  title="Skapa och kopiera en kortlivad (60 min) återkallningsbar MCP-token (ADR 0022)"
                >
                  MCP-token (1h)
                </button>
              </>
            )}

            {mcpTokenStatus && (
              <span className="text-[10px] text-emerald-400 font-mono font-bold">{mcpTokenStatus}</span>
            )}

            <span className="text-slate-700 select-none">|</span>

            <button
              type="button"
              onClick={handleLogout}
              className="text-[10px] text-slate-500 hover:text-rose-400 font-bold uppercase transition-colors"
              title="Logga ut från denna session"
            >
              Logga ut
            </button>

            <span className="text-slate-700 select-none">|</span>

            <span className="text-[10px] text-purple-400 font-mono font-bold" title={envBadge.title}>
              v2.0 &bull; {envBadge.shortSha || "Hardened"}
            </span>
          </div>

          <div className="flex gap-2">
            {canReadApm && (
              <button
                type="button"
                onClick={() => setCurrentApp("apm")}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                  effectiveApp === "apm"
                    ? "bg-purple-600 text-white shadow shadow-purple-600/20"
                    : "bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800"
                }`}
              >
                APM Lens (Portfolio & Sömmar)
              </button>
            )}
            {canReadStudio && (
              <button
                type="button"
                onClick={() => setCurrentApp("studio")}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                  effectiveApp === "studio"
                    ? "bg-purple-600 text-white shadow shadow-purple-600/20"
                    : "bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800"
                }`}
              >
                EA Studio (Process & Arkitektur)
              </button>
            )}
            {canAdminInstance && (
              <button
                type="button"
                data-testid="nav-instance-admin-btn"
                onClick={() => setCurrentApp("admin")}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
                  effectiveApp === "admin"
                    ? "bg-emerald-600 text-white shadow shadow-emerald-600/20"
                    : "bg-slate-950 text-emerald-300 hover:text-white border border-emerald-700/50"
                }`}
              >
                Miljö-Admin
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-hidden">
          {!authHydrated ? (
            <div className="h-full w-full flex items-center justify-center bg-slate-950 text-slate-400 text-xs font-mono">
              Verifierar behörigheter...
            </div>
          ) : effectiveApp === null ? (
            <div className="h-full w-full flex items-center justify-center bg-slate-950 text-amber-300 text-xs font-bold p-6 text-center">
              Kontot har inga aktiva arbetsytor tilldelade. Kontakta miljöns Root-administratör.
            </div>
          ) : (
            <WorkspaceErrorBoundary key={effectiveApp}>
              <Suspense
                fallback={
                  <div className="h-full w-full flex items-center justify-center bg-slate-950 text-slate-400 text-xs font-mono">
                    Laddar arbetsyta...
                  </div>
                }
              >
                {effectiveApp === "apm" ? (
                  <ApmLensApp />
                ) : effectiveApp === "studio" ? (
                  <EaStudioApp initialTarget={studioJumpTarget} onClearInitialTarget={clearStudioJumpTarget} />
                ) : (
                  <InstanceAdminView />
                )}
              </Suspense>
            </WorkspaceErrorBoundary>
          )}
        </div>
      </div>
    </AuthPermissionsProvider>
  );
}
