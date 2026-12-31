import type { AppPermission } from "@shared";

export interface UserProfile {
  name: string;
  email: string;
  picture?: string;
  authMethod?: string;
  isRoot?: boolean;
  permissions?: AppPermission[];
}

export type AppEnvironment = "local" | "development" | "staging" | "production";

export interface AppRuntimeConfig {
  oidcClientId?: string | null;
  googleClientId?: string | null;
  passwordLoginEnabled?: boolean;
  authBrokerUrl?: string | null;
  appEnv?: AppEnvironment;
  instanceId?: string;
  releaseSha?: string | null;
}

export function formatEnvironmentBadge(config: AppRuntimeConfig | null): {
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
