import { useMemo, type ReactNode } from "react";
import type { AccessMode, AppPermission } from "@shared";
import { AuthPermissionsContext, type AuthPermissionsContextValue } from "./authPermissionsHook";

export interface AuthPermissionsProviderProps {
  permissions: readonly AppPermission[];
  isRoot: boolean;
  accessMode: AccessMode;
  hydrated: boolean;
  refreshAuthMe: () => Promise<void>;
  children: ReactNode;
}

/**
 * Tillhandahåller användarens effektiva IAM-behörigheter i realtid till alla vyer (Del A3, #308).
 */
export function AuthPermissionsProvider({
  permissions,
  isRoot,
  accessMode,
  hydrated,
  refreshAuthMe,
  children
}: AuthPermissionsProviderProps) {
  const value = useMemo<AuthPermissionsContextValue>(() => {
    const permSet = new Set<AppPermission>(permissions);
    const hasPermission = (perm: AppPermission): boolean => isRoot || permSet.has(perm);
    return {
      permissions,
      isRoot,
      accessMode,
      hydrated,
      hasPermission,
      canReadApm: hasPermission("apm.read"),
      canWriteApm: hasPermission("apm.write"),
      canGovernApm: hasPermission("apm.govern"),
      canUseMcp: hasPermission("apm.mcp"),
      canReadStudio: hasPermission("studio.read"),
      canWriteStudio: hasPermission("studio.write"),
      canAdminInstance: hasPermission("instance.admin"),
      refreshAuthMe
    };
  }, [accessMode, hydrated, isRoot, permissions, refreshAuthMe]);

  return <AuthPermissionsContext.Provider value={value}>{children}</AuthPermissionsContext.Provider>;
}
