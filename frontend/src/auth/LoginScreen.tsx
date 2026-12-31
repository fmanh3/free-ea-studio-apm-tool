import { useState, useEffect, useCallback } from "react";
import type { AccessMode } from "@shared";
import { getApiUrl } from "../apm-lens/apiClient";
import { formatEnvironmentBadge, type AppRuntimeConfig, type UserProfile } from "./authHelpers";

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

export function LoginScreen({
  onLoginSuccess,
  runtimeConfig,
  initialError
}: {
  onLoginSuccess: (token: string, user: UserProfile, accessMode?: AccessMode) => void;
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

        const data = (await res.json()) as {
          success?: boolean;
          token?: string;
          user?: UserProfile;
          accessMode?: AccessMode;
          error?: string;
        };
        if (res.ok && data.success && data.token && data.user) {
          onLoginSuccess(data.token, data.user, data.accessMode);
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

      const data = (await res.json()) as {
        success?: boolean;
        token?: string;
        user?: UserProfile;
        accessMode?: AccessMode;
        error?: string;
      };
      if (res.ok && data.success && data.token && data.user) {
        onLoginSuccess(data.token, data.user, data.accessMode);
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
