import type { PermissionScope, RoleId, UserAccount } from "@/types/buildx";
import { SYSTEM_ROLES } from "@/lib/config/platform";
import { getRolePermissions } from "@/lib/permissions";
import { STAFF_ROLES } from "@buildx/validators";

export type Access = {
  userId: string;
  role: RoleId;
  departmentCode: string | null;
  departmentScopes: string[];
  organizationId: string | null;
  domainId: string | null;
  permissions: Set<PermissionScope>;
  user: UserAccount;
};

export type AccessResult =
  | { kind: "ok"; access: Access }
  | { kind: "unauthenticated" }
  | { kind: "inactive_profile"; email?: string }
  | { kind: "no_profile"; email?: string };

export function isStaffRole(role: string): boolean {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

export function buildAccessFromUser(user: UserAccount): Access {
  const perms =
    user.role === "super_admin"
      ? new Set<PermissionScope>(SYSTEM_ROLES[0]?.permissions ?? [])
      : new Set<PermissionScope>(getRolePermissions(SYSTEM_ROLES, user.role));

  return {
    userId: user.id,
    role: user.role,
    departmentCode: user.departmentCode ?? null,
    departmentScopes: user.departmentScopes ?? [],
    organizationId: user.organizationId ?? null,
    domainId: user.domainId ?? null,
    permissions: perms,
    user,
  };
}

export function can(
  access: Access | null | undefined,
  permission: PermissionScope,
  ctx?: { departmentCode?: string | null; organizationId?: string | null },
): boolean {
  if (!access) return false;
  if (access.role === "super_admin") return true;
  if (!access.permissions.has(permission)) return false;

  if (access.role === "hod" && ctx?.departmentCode) {
    const allowed = new Set(
      [access.departmentCode, ...access.departmentScopes].filter(Boolean),
    );
    return allowed.has(ctx.departmentCode);
  }

  if (
    (access.role === "organization_lead" || access.role === "domain_lead") &&
    ctx?.organizationId
  ) {
    return access.organizationId === ctx.organizationId;
  }

  return true;
}
