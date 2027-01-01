export const FLEET_PERMISSIONS = [
  "fleet.read",
  "fleet.ephemeral.manage",
  "fleet.customer.manage",
  "fleet.rollout.execute",
  "fleet.iam.admin"
] as const;

export type FleetPermission = (typeof FLEET_PERMISSIONS)[number];

export interface FleetPermissionCatalogItem {
  key: FleetPermission;
  label: string;
  description: string;
}

export const FLEET_PERMISSION_CATALOG: readonly FleetPermissionCatalogItem[] = [
  {
    key: "fleet.read",
    label: "Läsa Fleet-översikt",
    description: "Se instanslista, hälsa, releasekanaler och granskningsloggar."
  },
  {
    key: "fleet.ephemeral.manage",
    label: "Hantera tillfälliga miljöer",
    description: "Skapa, förlänga TTL, pausa/återuppta och ta bort ephem-*-miljöer."
  },
  {
    key: "fleet.customer.manage",
    label: "Hantera kundmiljöer",
    description: "Skapa, pausa/återuppta, offboarda och återaktivera cust-*-miljöer."
  },
  {
    key: "fleet.rollout.execute",
    label: "Köra utrullningar",
    description: "Starta vågutrullningar för releasekanaler (canary/stable)."
  },
  {
    key: "fleet.iam.admin",
    label: "Administrera Fleet IAM",
    description: "Hantera roller, rollgrupper och brukskonton i Fleet Controller."
  }
];

export type FleetIamUserStatus = "invited" | "active" | "disabled";

export interface FleetIamRoleRecord {
  id: string;
  name: string;
  description: string;
  permissions: FleetPermission[];
  isSystem: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FleetIamRoleGroupRecord {
  id: string;
  name: string;
  description: string;
  roleIds: string[];
  isSystem: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FleetIamUserRecord {
  id: string;
  email: string;
  displayName: string | null;
  status: FleetIamUserStatus;
  groupIds: string[];
  directRoleIds: string[];
  oidcSubject: string | null;
  lastLoginAt: string | null;
  invitedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FleetEffectiveAuthz {
  isRoot: boolean;
  status: FleetIamUserStatus | "root";
  permissions: FleetPermission[];
  roleLabels: string[];
}

export interface FleetIamSummaryPayload {
  permissions: readonly FleetPermissionCatalogItem[];
  roles: FleetIamRoleRecord[];
  roleGroups: FleetIamRoleGroupRecord[];
  users: FleetIamUserRecord[];
}

export class FleetIamError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "FleetIamError";
    this.statusCode = statusCode;
  }
}

export function isValidLinearEmail(normalized: string): boolean {
  if (normalized.length < 3 || normalized.length > 320) return false;
  for (let i = 0; i < normalized.length; i += 1) {
    if (normalized.charCodeAt(i) <= 32) return false;
  }
  const atIdx = normalized.indexOf("@");
  if (atIdx <= 0 || atIdx !== normalized.lastIndexOf("@")) return false;
  const domain = normalized.slice(atIdx + 1);
  const dotIdx = domain.indexOf(".");
  if (dotIdx <= 0 || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return false;
  }
  return true;
}
