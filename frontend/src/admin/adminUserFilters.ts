import type { IamRoleGroupDto, IamUserDto } from "@shared";

export type AdminUserStatusFilter = "all" | "active" | "invited" | "disabled";

export interface AdminUserFilterCriteria {
  searchQuery: string;
  domainFilter: string;
  groupOrRootFilter: string;
  roleFilter: string;
  statusFilter: AdminUserStatusFilter;
}

export interface DomainCountEntry {
  domain: string;
  count: number;
}

export function extractEmailDomain(email: string): string {
  const atIdx = email.indexOf("@");
  return atIdx >= 0 ? email.slice(atIdx + 1).toLowerCase() : "";
}

export function computeDomainCounts(users: readonly IamUserDto[]): DomainCountEntry[] {
  const counts = new Map<string, number>();
  for (const user of users) {
    const domain = extractEmailDomain(user.email);
    if (!domain) continue;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
}

export function getBulkLockStatus(
  user: IamUserDto,
  callerIsRoot: boolean,
  activeRootCount: number
): { locked: boolean; reason: string | null } {
  if (user.isEnvBootstrappedRoot) {
    return {
      locked: true,
      reason: "Låst via miljövariabeln ROOT_ADMIN_EMAILS och kan inte ändras eller tas bort i UI."
    };
  }
  if (!callerIsRoot && user.isRoot) {
    return {
      locked: true,
      reason: "Endast ett Root-konto kan hantera ett annat Root-konto."
    };
  }
  if (user.isRoot && user.status !== "disabled" && activeRootCount <= 1) {
    return {
      locked: true,
      reason: "Miljöns sista aktiva Root-konto kan inte spärras eller raderas."
    };
  }
  return { locked: false, reason: null };
}

export function filterIamUsers(
  users: readonly IamUserDto[],
  groups: readonly IamRoleGroupDto[],
  filters: AdminUserFilterCriteria
): IamUserDto[] {
  const needle = filters.searchQuery.trim().toLowerCase();
  const groupRoleMap = new Map(groups.map(g => [g.id, new Set(g.roleIds)]));

  return users.filter(user => {
    if (needle) {
      const emailMatch = user.email.toLowerCase().includes(needle);
      const nameMatch = (user.displayName || "").toLowerCase().includes(needle);
      if (!emailMatch && !nameMatch) return false;
    }

    if (filters.domainFilter !== "all") {
      if (extractEmailDomain(user.email) !== filters.domainFilter) return false;
    }

    if (filters.groupOrRootFilter === "root_only") {
      if (!user.isRoot) return false;
    } else if (filters.groupOrRootFilter !== "all") {
      if (!user.groupIds.includes(filters.groupOrRootFilter)) return false;
    }

    if (filters.roleFilter !== "all") {
      const hasDirect = user.directRoleIds.includes(filters.roleFilter);
      const hasViaGroup = user.groupIds.some(gid => groupRoleMap.get(gid)?.has(filters.roleFilter));
      if (!hasDirect && !hasViaGroup) return false;
    }

    if (filters.statusFilter !== "all" && user.status !== filters.statusFilter) {
      return false;
    }

    return true;
  });
}
