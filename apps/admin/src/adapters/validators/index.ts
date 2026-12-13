import {
  PERMISSION_SCOPES,
  type PermissionScope,
  type ProjectStatus,
  type RoleId,
} from "@/types/buildx";

export const CANONICAL_ROLES = [
  "super_admin",
  "admin",
  "principal",
  "hod",
  "faculty_mentor",
  "reviewer",
  "club_lead",
  "organization_lead",
  "domain_lead",
  "student",
  "partner",
] as const;

export type CanonicalRole = (typeof CANONICAL_ROLES)[number];

export const ROLES: readonly RoleId[] = [
  "super_admin",
  "admin",
  "principal",
  "hod",
  "organization_lead",
  "domain_lead",
  "student",
] as const;

export const STAFF_ROLES: readonly CanonicalRole[] = [
  "super_admin",
  "admin",
  "principal",
  "hod",
  "faculty_mentor",
  "reviewer",
  "club_lead",
  "organization_lead",
  "domain_lead",
] as const;

export const DEPARTMENT_SCOPED_ROLES: readonly CanonicalRole[] = [
  "hod",
  "faculty_mentor",
] as const;

export const CANONICAL_PROJECT_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "revision_required",
  "approved",
  "published",
  "featured",
  "rejected",
  "archived",
] as const;

export type CanonicalProjectStatus = (typeof CANONICAL_PROJECT_STATUSES)[number];

export function toCanonicalProjectStatus(status: ProjectStatus): CanonicalProjectStatus {
  switch (status) {
    case "Pending":
      return "submitted";
    case "Under Review":
      return "under_review";
    case "Revision Required":
      return "revision_required";
    case "Approved":
      return "approved";
    case "Rejected":
      return "rejected";
  }
}

export function toLegacyProjectStatus(status: CanonicalProjectStatus): ProjectStatus {
  switch (status) {
    case "draft":
    case "submitted":
      return "Pending";
    case "under_review":
      return "Under Review";
    case "revision_required":
      return "Revision Required";
    case "approved":
    case "published":
    case "featured":
      return "Approved";
    case "rejected":
    case "archived":
      return "Rejected";
  }
}

export function toCanonicalRole(role: RoleId): CanonicalRole {
  if (role === "organization_lead") return "club_lead";
  return role;
}

export function toLegacyRole(role: CanonicalRole): RoleId {
  switch (role) {
    case "club_lead":
      return "organization_lead";
    case "faculty_mentor":
      return "hod";
    case "reviewer":
      return "admin";
    case "partner":
      return "student";
    default:
      return role;
  }
}

export const PERMISSIONS = PERMISSION_SCOPES;
export type Permission = PermissionScope;
