import type {
  OrganizationHierarchyTier,
  OrganizationMember,
  OrganizationStatus,
} from '@/types/buildx';

export const ORGANIZATION_HIERARCHY_TIERS: readonly OrganizationHierarchyTier[] = [
  'President',
  'Vice President',
  'Core Member',
  'Executive',
  'Member',
] as const;

export const ORGANIZATION_LEAD_TIERS: readonly OrganizationHierarchyTier[] = [
  'President',
  'Vice President',
  'Core Member',
  'Executive',
] as const;

export const ORGANIZATION_CATEGORIES: readonly string[] = [
  'Developer Community',
  'Cloud & AI Community',
  'Cloud & DevOps',
  'Competitive Coding',
  'Open Source',
  'Engineering Society',
  'Robotics & Hardware',
  'Design & Media',
  'Other',
] as const;

export const HIERARCHY_TIER_RANK: Record<OrganizationHierarchyTier, number> = {
  President: 0,
  'Vice President': 1,
  'Core Member': 2,
  Executive: 3,
  Member: 4,
};

export const HIERARCHY_GROUP_LABELS: Record<OrganizationHierarchyTier, string> = {
  President: 'President',
  'Vice President': 'Vice President',
  'Core Member': 'Core Members',
  Executive: 'Executives',
  Member: 'Joined Students & Members',
};

export function sortMembersByHierarchy(
  members: OrganizationMember[],
): OrganizationMember[] {
  return [...members].sort((a, b) => {
    const rankDiff =
      (HIERARCHY_TIER_RANK[a.hierarchyTier] ?? 99) -
      (HIERARCHY_TIER_RANK[b.hierarchyTier] ?? 99);
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name);
  });
}

export function partitionOrganizationPeople(members: OrganizationMember[]): {
  orderedAll: OrganizationMember[];
  leads: OrganizationMember[];
  students: OrganizationMember[];
  groupedLeads: Array<{
    tier: OrganizationHierarchyTier;
    label: string;
    members: OrganizationMember[];
  }>;
} {
  const orderedAll = sortMembersByHierarchy(members);
  const leads = orderedAll.filter((m) => m.hierarchyTier !== 'Member');
  const students = orderedAll.filter((m) => m.hierarchyTier === 'Member');
  const groupedLeads = ORGANIZATION_LEAD_TIERS.map((tier) => ({
    tier,
    label: HIERARCHY_GROUP_LABELS[tier],
    members: leads.filter((m) => m.hierarchyTier === tier),
  })).filter((g) => g.members.length > 0);

  return {
    orderedAll,
    leads,
    students,
    groupedLeads,
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function countPhoneDigits(value: string): number {
  return value.replace(/\D/g, '').length;
}

export interface OrganizationValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateOrganizationInput(input: {
  name: string;
  code: string;
  tagline?: string;
  description: string;
  category: string;
  departmentScope?: string;
  facultyAdvisor?: string;
  contactEmail: string;
  contactPhone: string;
  location?: string;
  foundedYear?: number;
  status?: OrganizationStatus;
}): OrganizationValidationResult {
  const errors: Record<string, string> = {};

  if (!input.name || input.name.trim().length < 2) {
    errors.name = 'Organization name must be at least 2 characters.';
  }
  const cleanCode = (input.code ?? '').trim().toUpperCase();
  if (!cleanCode || !/^[A-Z0-9-]{2,12}$/.test(cleanCode)) {
    errors.code = 'Short code must be 2–12 letters or digits (e.g. GDG, MLSC).';
  }
  if (!input.category || !input.category.trim()) {
    errors.category = 'Category is required.';
  }
  if (!input.description || input.description.trim().length < 10) {
    errors.description = 'Description must be at least 10 characters.';
  }
  if (!input.contactEmail || !EMAIL_REGEX.test(input.contactEmail.trim())) {
    errors.contactEmail = 'Enter a valid organization contact email.';
  }
  const phone = (input.contactPhone ?? '').trim();
  if (!phone) {
    errors.contactPhone = 'Contact phone number is required.';
  } else if (countPhoneDigits(phone) < 7) {
    errors.contactPhone = 'Enter a valid contact phone number (at least 7 digits).';
  }
  if (input.foundedYear !== undefined) {
    const maxYear = new Date().getFullYear() + 1;
    if (
      !Number.isFinite(input.foundedYear) ||
      input.foundedYear < 1950 ||
      input.foundedYear > maxYear
    ) {
      errors.foundedYear = `Founded year must be between 1950 and ${maxYear}.`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateOrganizationMemberInput(input: {
  name: string;
  email: string;
  phone: string;
  hierarchyTier: string;
  roleTitle: string;
  departmentCode: string;
  academicYear?: number;
}): OrganizationValidationResult {
  const errors: Record<string, string> = {};

  if (!input.name || input.name.trim().length < 2) {
    errors.name = 'Full name is required (at least 2 characters).';
  }
  if (!input.email || !EMAIL_REGEX.test(input.email.trim())) {
    errors.email = 'Valid institutional email is required.';
  }
  const phone = (input.phone ?? '').trim();
  if (!phone) {
    errors.phone = 'Phone number is mandatory.';
  } else if (countPhoneDigits(phone) < 7) {
    errors.phone = 'Enter a valid phone number (at least 7 digits).';
  }
  if (
    !ORGANIZATION_HIERARCHY_TIERS.includes(
      input.hierarchyTier as OrganizationHierarchyTier,
    )
  ) {
    errors.hierarchyTier = 'Select a valid hierarchy role.';
  }
  if (!input.roleTitle || input.roleTitle.trim().length < 2) {
    errors.roleTitle = 'Role title / designation is required.';
  }
  if (!input.departmentCode || input.departmentCode.trim().length < 2) {
    errors.departmentCode = 'Department is required.';
  }
  if (
    input.academicYear !== undefined &&
    ![1, 2, 3, 4].includes(Number(input.academicYear))
  ) {
    errors.academicYear = 'Academic year must be between 1 and 4.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
