import { createContext, useContext } from "react";
import type { AccessMode, AppPermission } from "@shared";

export interface AuthPermissionsContextValue {
  permissions: readonly AppPermission[];
  isRoot: boolean;
  accessMode: AccessMode;
  hydrated: boolean;
  hasPermission: (perm: AppPermission) => boolean;
  canReadApm: boolean;
  canWriteApm: boolean;
  canGovernApm: boolean;
  canUseMcp: boolean;
  canReadStudio: boolean;
  canWriteStudio: boolean;
  canAdminInstance: boolean;
  refreshAuthMe: () => Promise<void>;
}

const STANDALONE_DEFAULT_PERMISSIONS: readonly AppPermission[] = [
  "apm.read",
  "apm.write",
  "apm.govern",
  "apm.mcp",
  "studio.read",
  "studio.write"
];

const DEFAULT_AUTH_PERMISSIONS_VALUE: AuthPermissionsContextValue = {
  permissions: STANDALONE_DEFAULT_PERMISSIONS,
  isRoot: false,
  accessMode: "invite_only",
  hydrated: true,
  hasPermission: perm => STANDALONE_DEFAULT_PERMISSIONS.includes(perm),
  canReadApm: true,
  canWriteApm: true,
  canGovernApm: true,
  canUseMcp: true,
  canReadStudio: true,
  canWriteStudio: true,
  canAdminInstance: false,
  refreshAuthMe: async () => {}
};

export const AuthPermissionsContext = createContext<AuthPermissionsContextValue>(DEFAULT_AUTH_PERMISSIONS_VALUE);

export function useAuthPermissions(): AuthPermissionsContextValue {
  return useContext(AuthPermissionsContext);
}
