export const APP_PERMISSIONS = [
  "apm.read",
  "apm.write",
  "apm.govern",
  "apm.mcp",
  "studio.read",
  "studio.write",
  "instance.admin"
] as const;
export type AppPermission = (typeof APP_PERMISSIONS)[number];

export const FLEET_PERMISSIONS = [
  "fleet.read",
  "fleet.ephemeral.manage",
  "fleet.customer.manage",
  "fleet.rollout.execute",
  "fleet.iam.admin"
] as const;
export type FleetPermission = (typeof FLEET_PERMISSIONS)[number];

export const ACCESS_MODES = ["invite_only", "domain_open"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

export const IAM_USER_STATUSES = ["invited", "active", "disabled"] as const;
export type IamUserStatus = (typeof IAM_USER_STATUSES)[number];

export const IAM_ROLE_SCOPES = ["apm", "studio", "shared"] as const;
export type IamRoleScope = (typeof IAM_ROLE_SCOPES)[number];

export const SYSTEM_DEFAULT_READER_GROUP_ID = "sys-grp-readers" as const;

export interface SystemIamRoleDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly appScope: IamRoleScope;
  readonly permissions: readonly AppPermission[];
}

export interface SystemIamRoleGroupDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly roleIds: readonly string[];
}

export const SYSTEM_IAM_ROLES: readonly SystemIamRoleDefinition[] = [
  {
    id: "sys-role-apm-reader",
    name: "APM Läsare",
    description: "Läsrättighet i APM Lens (katalog, analyser, datakvalitet och Zon 4).",
    appScope: "apm",
    permissions: ["apm.read"]
  },
  {
    id: "sys-role-apm-architect",
    name: "APM Arkitekt",
    description: "Läsa, föreslå och redigera arkitektur, initiativ och krav samt använda MCP i APM Lens.",
    appScope: "apm",
    permissions: ["apm.read", "apm.write", "apm.mcp"]
  },
  {
    id: "sys-role-apm-governor",
    name: "APM Beslutsfattare",
    description: "Granska förslag, sätta kvalitetssigill och genomföra oberoende P25-prövning i APM Lens.",
    appScope: "apm",
    permissions: ["apm.read", "apm.govern"]
  },
  {
    id: "sys-role-studio-reader",
    name: "EA Studio Läsare",
    description: "Öppna arkitekturtavlor, flikar, linser och skrivskyddade Yjs-rum i EA Studio.",
    appScope: "studio",
    permissions: ["studio.read"]
  },
  {
    id: "sys-role-studio-modeler",
    name: "EA Studio Modellerare",
    description: "Rita, redigera och spara tavlor, flikar och sidversioner i EA Studio.",
    appScope: "studio",
    permissions: ["studio.read", "studio.write"]
  },
  {
    id: "sys-role-instance-admin",
    name: "Miljöadministratör",
    description: "Hantera åtkomstpolicy, användarinbjudningar, roller, rollgrupper samt seed/import.",
    appScope: "shared",
    permissions: ["instance.admin"]
  }
];

export const SYSTEM_IAM_ROLE_GROUPS: readonly SystemIamRoleGroupDefinition[] = [
  {
    id: SYSTEM_DEFAULT_READER_GROUP_ID,
    name: "Läsare",
    description: "Skrivskyddad läsrättighet i både APM Lens och EA Studio (standardgrupp för domänöppet läge).",
    roleIds: ["sys-role-apm-reader", "sys-role-studio-reader"]
  },
  {
    id: "sys-grp-architects",
    name: "Arkitekt & Modellerare",
    description: "Full läs- och skrivrättighet i APM Lens, MCP och EA Studio utan gransknings- eller miljöadminbehörighet.",
    roleIds: ["sys-role-apm-architect", "sys-role-studio-modeler"]
  },
  {
    id: "sys-grp-lead-architects",
    name: "Huvudarkitekt / Granskare",
    description: "Full arkitekt-, modellerings- och besluts-/granskningsrättighet i APM Lens och EA Studio.",
    roleIds: ["sys-role-apm-architect", "sys-role-apm-governor", "sys-role-studio-modeler"]
  },
  {
    id: "sys-grp-admins",
    name: "Administratör",
    description: "Samtliga systemroller i både APM Lens, EA Studio och Miljö-Admin.",
    roleIds: [
      "sys-role-apm-reader",
      "sys-role-apm-architect",
      "sys-role-apm-governor",
      "sys-role-studio-reader",
      "sys-role-studio-modeler",
      "sys-role-instance-admin"
    ]
  }
];

export interface IamRoleDto {
  id: string;
  name: string;
  description: string;
  appScope: IamRoleScope;
  permissions: AppPermission[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IamRoleGroupDto {
  id: string;
  name: string;
  description: string;
  roleIds: string[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IamUserDto {
  email: string;
  displayName: string | null;
  status: IamUserStatus;
  isRoot: boolean;
  isEnvBootstrappedRoot: boolean;
  groupIds: string[];
  directRoleIds: string[];
  effectivePermissions: AppPermission[];
  invitedBy: string | null;
  invitedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IamAccessPolicyDto {
  accessMode: AccessMode;
  defaultGroupId: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface UserSessionPermissionsDto {
  email: string;
  name: string;
  isRoot: boolean;
  accessMode: AccessMode;
  permissions: AppPermission[];
}

export interface IamAdminSummaryDto {
  policy: IamAccessPolicyDto;
  roles: IamRoleDto[];
  groups: IamRoleGroupDto[];
  users: IamUserDto[];
}

export function isAppPermission(value: string): value is AppPermission {
  return (APP_PERMISSIONS as readonly string[]).includes(value);
}

export function isFleetPermission(value: string): value is FleetPermission {
  return (FLEET_PERMISSIONS as readonly string[]).includes(value);
}

export function isAccessMode(value: string): value is AccessMode {
  return (ACCESS_MODES as readonly string[]).includes(value);
}

export function isIamUserStatus(value: string): value is IamUserStatus {
  return (IAM_USER_STATUSES as readonly string[]).includes(value);
}

export function isIamRoleScope(value: string): value is IamRoleScope {
  return (IAM_ROLE_SCOPES as readonly string[]).includes(value);
}

export function normalizeIamEmail(raw: string): string {
  const normalized = String(raw || "").trim().toLowerCase();
  if (!normalized || normalized.length > 320 || /[\s\r\n]/.test(normalized)) {
    throw new Error(`Ogiltig e-postadress för IAM: '${raw}'.`);
  }
  const atIdx = normalized.indexOf("@");
  if (atIdx <= 0 || atIdx !== normalized.lastIndexOf("@")) {
    throw new Error(`Ogiltig e-postadress för IAM: '${raw}'.`);
  }
  const domainPart = normalized.slice(atIdx + 1);
  if (!domainPart.includes(".") || domainPart.startsWith(".") || domainPart.endsWith(".")) {
    throw new Error(`Ogiltig e-postdomän i IAM-adress: '${raw}'.`);
  }
  return normalized;
}
