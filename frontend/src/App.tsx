import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { AUTH_EXPIRED_EVENT, getApiUrl, notifyIfUnauthorized } from "./apm-lens/apiClient";
import { OPEN_STUDIO_PAGE_EVENT, type StudioJumpPayload } from "./apm-lens/explorer/ObjectDiagramOccurrencesSection";
import { WorkspaceErrorBoundary } from "./WorkspaceErrorBoundary";

const ApmLensApp = lazy(() => import("./apm-lens/ApmLensApp"));
const EaStudioApp = lazy(() => import("./ea-studio/EaStudioApp"));

interface UserProfile {
  name: string;
  email: string;
  picture?: string;
}

type AppEnvironment = "local" | "development" | "staging" | "production";

interface AppRuntimeConfig {
  oidcClientId?: string | null;
  googleClientId?: string | null;
  passwordLoginEnabled?: boolean;
  authBrokerUrl?: string | null;
  appEnv?: AppEnvironment;
  instanceId?: string;
  releaseSha?: string | null;
}

function buildBrokerStartHref(
  authBrokerUrl: string | null | undefined,
  instanceId: string | undefined
): string | null {
  if (!authBrokerUrl || !instanceId) return null;
  try {
    const parsed = new URL(authBrokerUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const startUrl = new URL("/auth/broker/start", parsed.origin);
    startUrl.searchParams.set("instance", instanceId);
    if (typeof window !== "undefined" && window.location?.origin) {
      startUrl.searchParams.set("return_origin", window.location.origin);
    }
    return startUrl.toString();
  } catch {
    return null;
  }
}

function formatEnvironmentBadge(config: AppRuntimeConfig | null): {
  label: string;
  badgeClass: string;
  shortSha: string | null;
  title: string;
} {
  const appEnv: AppEnvironment = config?.appEnv ?? "local";
  const prefixByEnv: Record<AppEnvironment, string> = {
    production: "PROD",
    staging: "STAGE",
    development: "DEV",
    local: "LOCAL"
  };
  const fallbackInstanceByEnv: Record<AppEnvironment, string> = {
    production: "prod",
    staging: "staging",
    development: "dev",
    local: "local"
  };
  const classByEnv: Record<AppEnvironment, string> = {
    production: "text-emerald-300 border-emerald-700/60 bg-emerald-950/60",
    staging: "text-amber-300 border-amber-700/60 bg-amber-950/50",
    development: "text-amber-300 border-amber-700/60 bg-amber-950/50",
    local: "text-purple-300 border-slate-800 bg-slate-950"
  };

  const instanceId = config?.instanceId || fallbackInstanceByEnv[appEnv];
  const shortSha = config?.releaseSha ? config.releaseSha.slice(0, 7) : null;
  const label = `${prefixByEnv[appEnv]} · ${instanceId}`;
  const title = shortSha
    ? `Miljö: ${appEnv} | Instans: ${instanceId} | Release: ${config?.releaseSha}`
    : `Miljö: ${appEnv} | Instans: ${instanceId}`;

  return {
    label,
    badgeClass: classByEnv[appEnv],
    shortSha,
    title
  };
}

function readStoredUserProfile(): UserProfile | null {
  try {
    const saved = localStorage.getItem("labb_user");
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed.name === "string" && typeof parsed.email === "string") {
      return parsed as UserProfile;
    }
    return null;
  } catch {
    localStorage.removeItem("labb_user");
    return null;
  }
}

function LoginScreen({
  onLoginSuccess,
  runtimeConfig,
  initialError
}: {
  onLoginSuccess: (token: string, user: UserProfile) => void;
  runtimeConfig: AppRuntimeConfig | null;
  initialError?: string | null;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const googleClientId = runtimeConfig?.oidcClientId || runtimeConfig?.googleClientId || null;
  const brokerStartHref = buildBrokerStartHref(runtimeConfig?.authBrokerUrl, runtimeConfig?.instanceId);
  const passwordLoginEnabled = runtimeConfig?.passwordLoginEnabled !== false;
  const envBadge = formatEnvironmentBadge(runtimeConfig);

  const handleGoogleLogin = useCallback(
    async (idToken: string) => {
      setError("");
      setLoading(true);

      try {
        const res = await fetch(getApiUrl("/api/auth/oidc"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken, id_token: idToken })
        });

        const data = await res.json();
        if (res.ok && data.success) {
          onLoginSuccess(data.token, data.user);
        } else {
          setError(data.error || "OIDC-inloggning misslyckades.");
        }
      } catch {
        setError("Anslutningsfel vid OIDC-verifiering. Försök igen.");
      } finally {
        setLoading(false);
      }
    },
    [onLoginSuccess]
  );

  // Initialize Google button dynamically once runtimeConfig provides a direct OIDC client ID (and no central broker)
  useEffect(() => {
    if (!googleClientId || brokerStartHref) return;
    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    intervalId = setInterval(() => {
      if (cancelled) {
        if (intervalId) clearInterval(intervalId);
        return;
      }
      const google = (
        window as unknown as {
          google?: {
            accounts?: {
              id?: {
                initialize: (cfg: {
                  client_id: string;
                  callback: (res: { credential: string }) => void;
                }) => void;
                renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
              };
            };
          };
        }
      ).google;
      const buttonElement = document.getElementById("google-signin-button");

      if (google?.accounts?.id && buttonElement) {
        if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }

        google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (response: { credential: string }) => {
            void handleGoogleLogin(response.credential);
          }
        });

        google.accounts.id.renderButton(buttonElement, {
          theme: "filled_blue",
          size: "large",
          shape: "rectangular",
          text: "signin_with",
          width: 256
        });
      }
    }, 150);

    return () => {
      cancelled = true;
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [googleClientId, brokerStartHref, handleGoogleLogin]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch(getApiUrl("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        onLoginSuccess(data.token, data.user);
      } else {
        setError(data.error || "Felaktigt lösenord. Försök igen.");
      }
    } catch {
      setError("Kunde inte ansluta till servern. Säkra att backend är igång.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen w-screen bg-slate-950 flex items-center justify-center text-slate-100 font-sans p-4">
      <div className="bg-slate-900 border border-slate-800 p-8 rounded-2xl w-full max-w-sm shadow-2xl flex flex-col items-center">
        {/* Logo */}
        <div className="w-12 h-12 bg-purple-600 rounded-xl flex items-center justify-center shadow-lg shadow-purple-600/20 mb-4 select-none">
          <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="3" y="3" width="7" height="7" />
            <rect x="14" y="3" width="7" height="7" />
            <rect x="14" y="14" width="7" height="7" />
            <rect x="3" y="14" width="7" height="7" />
          </svg>
        </div>

        <h2 className="text-xl font-extrabold text-white tracking-tight">EA Workspace</h2>
        {runtimeConfig && (
          <span
            data-testid="login-instance-env-badge"
            title={envBadge.title}
            className={`mt-2 text-[10px] px-2.5 py-0.5 rounded font-mono border font-bold ${envBadge.badgeClass}`}
          >
            {envBadge.label}
          </span>
        )}
        <p className="text-xs text-slate-500 mt-2 mb-6 text-center leading-relaxed select-none">
          Vänligen logga in för att samarbeta och rita processer live.
        </p>

        {/* CENTRAL SSO BROKER BUTTON (Used by fleet ephemeral and customer instances, ADR 0024) */}
        {brokerStartHref && (
          <div className="w-full flex flex-col items-center mb-4">
            <a
              data-testid="broker-sso-login-link"
              href={brokerStartHref}
              className="w-full text-center bg-sky-600 hover:bg-sky-500 text-white font-extrabold py-2.5 px-4 rounded-lg text-xs tracking-wider uppercase transition-colors shadow-lg shadow-sky-600/20"
            >
              Logga in med SSO
            </a>
            {passwordLoginEnabled && (
              <div className="flex items-center w-full my-4 select-none">
                <div className="flex-1 border-t border-slate-800/80"></div>
                <span className="px-3 text-[10px] text-slate-600 font-bold uppercase tracking-widest">
                  eller logga in med lösenord
                </span>
                <div className="flex-1 border-t border-slate-800/80"></div>
              </div>
            )}
          </div>
        )}

        {/* DIRECT GOOGLE SSO LOGIN BUTTON (Visible on canonical instances without central broker) */}
        {!brokerStartHref && googleClientId && (
          <div className="w-full flex flex-col items-center mb-6">
            <div id="google-signin-button" className="min-h-[40px] flex items-center justify-center"></div>
            {passwordLoginEnabled && (
              <div className="flex items-center w-full my-4 select-none">
                <div className="flex-1 border-t border-slate-800/80"></div>
                <span className="px-3 text-[10px] text-slate-600 font-bold uppercase tracking-widest">
                  eller logga in med lösenord
                </span>
                <div className="flex-1 border-t border-slate-800/80"></div>
              </div>
            )}
          </div>
        )}

        {(error || initialError) && (
          <div className="text-xs text-rose-400 font-medium text-center leading-relaxed mb-3">
            {error || initialError}
          </div>
        )}

        {passwordLoginEnabled ? (
          <form onSubmit={handlePasswordSubmit} className="w-full space-y-4">
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1.5 tracking-wider select-none">
                Team-lösenord
              </label>
              <input
                type="password"
                required
                placeholder="Skriv lösenord..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-white outline-none focus:border-purple-500 text-center text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-purple-600 hover:bg-purple-500 disabled:bg-purple-800 text-white font-extrabold py-2.5 rounded-lg text-xs tracking-wider uppercase transition-colors"
            >
              {loading ? "Validerar..." : "Lås upp med lösenord"}
            </button>
          </form>
        ) : (
          !brokerStartHref &&
          !googleClientId && (
            <div className="text-xs text-amber-300 text-center leading-relaxed">
              Ingen inloggningsmetod är aktiverad för denna instans.
            </div>
          )
        )}
      </div>
    </div>
  );
}

function readInitialStudioJumpTarget(): { initialApp: "apm" | "studio"; jumpTarget: StudioJumpPayload | null } {
  if (typeof window === "undefined") {
    return { initialApp: "apm", jumpTarget: null };
  }
  const params = new URLSearchParams(window.location.search);
  const appParam = params.get("app");
  const boardId = params.get("boardId");
  const pageId = params.get("pageId") || undefined;
  const nodeId = params.get("nodeId") || undefined;
  const jumpTarget = boardId && pageId ? { boardId, pageId, canvasNodeId: nodeId } : null;
  return {
    initialApp: appParam === "studio" || jumpTarget ? "studio" : "apm",
    jumpTarget
  };
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("labb_token"));
  const [user, setUser] = useState<UserProfile | null>(readStoredUserProfile);
  const [{ initialApp, jumpTarget: initialJumpTarget }] = useState(readInitialStudioJumpTarget);
  const [currentApp, setCurrentApp] = useState<"apm" | "studio">(initialApp);
  const [studioJumpTarget, setStudioJumpTarget] = useState<StudioJumpPayload | null>(initialJumpTarget);
  const [mcpTokenStatus, setMcpTokenStatus] = useState<string | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState<AppRuntimeConfig | null>(null);
  const [brokerError, setBrokerError] = useState<string | null>(null);

  useEffect(() => {
    const onOpenStudioPage = (evt: Event) => {
      const custom = evt as CustomEvent<StudioJumpPayload>;
      if (!custom.detail?.boardId) return;
      setStudioJumpTarget(custom.detail);
      setCurrentApp("studio");
    };
    window.addEventListener(OPEN_STUDIO_PAGE_EVENT, onOpenStudioPage);
    return () => window.removeEventListener(OPEN_STUDIO_PAGE_EVENT, onOpenStudioPage);
  }, []);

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

  const handleLoginSuccess = useCallback((newToken: string, newUser: UserProfile) => {
    localStorage.setItem("labb_token", newToken);
    localStorage.setItem("labb_user", JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
    setBrokerError(null);
  }, []);

  useEffect(() => {
    if (token || typeof window === "undefined") return;
    const rawHash = window.location.hash || "";
    if (!rawHash.includes("broker_ticket=")) return;

    const params = new URLSearchParams(rawHash.startsWith("#") ? rawHash.slice(1) : rawHash);
    const ticket = params.get("broker_ticket")?.trim();
    if (!ticket) return;

    // Rensa engångsbiljetten från webbläsarens adressfält omedelbart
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
          error?: string;
        };
        if (cancelled) return;
        if (res.ok && data.success && data.token && data.user) {
          handleLoginSuccess(data.token, data.user);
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
      void fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${currentToken}` }
      }).catch((err) => {
        console.warn("Logout session revocation failed:", err);
      });
    }
    localStorage.removeItem("labb_token");
    localStorage.removeItem("labb_user");
    setToken(null);
    setUser(null);
    setMcpTokenStatus(null);
  }, []);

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

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 font-sans overflow-hidden">
      {/* Global Workspace Control Bar */}
      <div className="bg-slate-900 border-b border-slate-800/80 px-4 py-2 flex justify-between items-center text-xs z-50">
        <div className="flex items-center gap-3">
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
            </div>
          )}

          <span className="text-slate-700 select-none">|</span>

          <button
            type="button"
            onClick={() => void handleIssueMcpToken()}
            className="text-[10px] text-slate-400 hover:text-purple-300 font-bold uppercase transition-colors"
            title="Skapa och kopiera en kortlivad (60 min) återkallningsbar MCP-token (ADR 0022)"
          >
            MCP-token (1h)
          </button>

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
          <button
            type="button"
            onClick={() => setCurrentApp("apm")}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
              currentApp === "apm"
                ? "bg-purple-600 text-white shadow shadow-purple-600/20"
                : "bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800"
            }`}
          >
            APM Lens (Portfolio & Sömmar)
          </button>
          <button
            type="button"
            onClick={() => setCurrentApp("studio")}
            className={`px-3 py-1.5 rounded-lg font-bold transition-all ${
              currentApp === "studio"
                ? "bg-purple-600 text-white shadow shadow-purple-600/20"
                : "bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800"
            }`}
          >
            EA Studio (Process & Arkitektur)
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        <WorkspaceErrorBoundary key={currentApp}>
          <Suspense
            fallback={
              <div className="h-full w-full flex items-center justify-center bg-slate-950 text-slate-400 text-xs font-mono">
                Laddar arbetsyta...
              </div>
            }
          >
            {currentApp === "apm" ? (
              <ApmLensApp />
            ) : (
              <EaStudioApp initialTarget={studioJumpTarget} onClearInitialTarget={clearStudioJumpTarget} />
            )}
          </Suspense>
        </WorkspaceErrorBoundary>
      </div>
    </div>
  );
}
