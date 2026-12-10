'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Award,
  Building2,
  Calendar,
  CalendarDays,
  CalendarPlus,
  Crown,
  Edit3,
  GraduationCap,
  IdCard,
  ImagePlus,
  Mail,
  MapPin,
  Network,
  Phone,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  AvatarMonogram,
  EmptyState,
  StatusTag,
  SummaryStatCard,
} from '@/components/common/UiPrimitives';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Label, Textarea } from '@/components/ui/input-primitives';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useBuildX } from '@/context/BuildXContext';
import {
  ORGANIZATION_CATEGORIES,
  ORGANIZATION_HIERARCHY_TIERS,
  partitionOrganizationPeople,
  validateOrganizationInput,
  validateOrganizationMemberInput,
} from '@/lib/organizations-helpers';
import type {
  EventRecord,
  OrganizationDetailBundle,
  OrganizationHierarchyTier,
  OrganizationMember,
  OrganizationRecord,
  OrganizationStatus,
} from '@/types/buildx';

type OrgDetailTab = 'leads' | 'students' | 'events';

export function OrganizationDetailPage({
  organizationId,
}: {
  organizationId: string;
}) {
  const router = useRouter();
  const { state, showToast, refreshState } = useBuildX();
  const user = state.currentUser;
  const isSuperAdmin = user?.role === 'super_admin';
  const canManage = user?.role === 'super_admin' || user?.role === 'admin';

  const [loading, setLoading] = useState(true);
  const [organization, setOrganization] = useState<OrganizationRecord | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [activeTab, setActiveTab] = useState<OrgDetailTab>('leads');

  // Search / filters on Leads and Students tabs
  const [leadSearch, setLeadSearch] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentDeptFilter, setStudentDeptFilter] = useState('ALL');

  // Clicked Person Profile Dialog
  const [selectedPerson, setSelectedPerson] = useState<OrganizationMember | null>(
    null,
  );

  // Add Member Dialog
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [quickFillSearch, setQuickFillSearch] = useState('');
  const [memberErrors, setMemberErrors] = useState<Record<string, string>>({});
  const [memberForm, setMemberForm] = useState({
    name: '',
    email: '',
    phone: '',
    hierarchyTier: 'Core Member' as OrganizationHierarchyTier,
    roleTitle: '',
    studentId: '',
    departmentCode: state.departments[0]?.code ?? 'CSE',
    academicYear: '3',
    bio: '',
  });

  // Edit Organization Dialog
  const [editOrgOpen, setEditOrgOpen] = useState(false);
  const [savingOrg, setSavingOrg] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const editBannerInputRef = useRef<HTMLInputElement | null>(null);
  const [editOrgErrors, setEditOrgErrors] = useState<Record<string, string>>({});
  const [editOrgForm, setEditOrgForm] = useState({
    name: '',
    code: '',
    tagline: '',
    description: '',
    category: 'Developer Community',
    departmentScope: '',
    facultyAdvisor: '',
    contactEmail: '',
    contactPhone: '',
    location: '',
    foundedYear: '2024',
    status: 'Active' as OrganizationStatus,
    bannerUrl: '',
    bannerFileName: '',
  });

  const loadBundle = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/organizations/${encodeURIComponent(organizationId)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) {
        setOrganization(null);
        return;
      }
      const data = (await res.json()) as OrganizationDetailBundle;
      setOrganization(data.organization);
      setMembers(data.members ?? []);
      setEvents(data.events ?? []);
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/organizations/${encodeURIComponent(organizationId)}`,
          { cache: 'no-store' },
        );
        if (cancelled) return;
        if (!res.ok) {
          setOrganization(null);
          return;
        }
        const data = (await res.json()) as OrganizationDetailBundle;
        if (!cancelled) {
          setOrganization(data.organization);
          setMembers(data.members ?? []);
          setEvents(data.events ?? []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const { leads, students } = useMemo(
    () => partitionOrganizationPeople(members),
    [members],
  );

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.hierarchyTier.toLowerCase().includes(q) ||
        m.roleTitle.toLowerCase().includes(q) ||
        m.departmentCode.toLowerCase().includes(q),
    );
  }, [leads, leadSearch]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((m) => {
      if (studentDeptFilter !== 'ALL' && m.departmentCode !== studentDeptFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q) ||
        (m.studentId ?? '').toLowerCase().includes(q) ||
        m.departmentCode.toLowerCase().includes(q)
      );
    });
  }, [students, studentSearch, studentDeptFilter]);

  const filteredQuickFillStudents = useMemo(() => {
    const q = quickFillSearch.trim().toLowerCase();
    if (!q) return state.students;
    return state.students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.studentId.toLowerCase().includes(q) ||
        s.departmentCode.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q),
    );
  }, [state.students, quickFillSearch]);

  const openEditOrganizationModal = () => {
    if (!organization) return;
    setEditOrgForm({
      name: organization.name,
      code: organization.code,
      tagline: organization.tagline,
      description: organization.description,
      category: organization.category,
      departmentScope: organization.departmentScope,
      facultyAdvisor: organization.facultyAdvisor,
      contactEmail: organization.contactEmail,
      contactPhone: organization.contactPhone,
      location: organization.location,
      foundedYear: String(organization.foundedYear),
      status: organization.status,
      bannerUrl: organization.bannerUrl ?? '',
      bannerFileName: organization.bannerFileName ?? '',
    });
    setEditOrgErrors({});
    setEditOrgOpen(true);
  };

  const handleUploadEditBanner = async (file: File) => {
    setUploadingBanner(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/organizations/banner', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as {
        bannerUrl?: string;
        fileName?: string;
        error?: string;
      };
      if (!res.ok || !data.bannerUrl) {
        showToast(data.error ?? 'Failed to upload organization banner.', 'error');
        return;
      }
      setEditOrgForm((prev) => ({
        ...prev,
        bannerUrl: data.bannerUrl ?? '',
        bannerFileName: data.fileName ?? file.name,
      }));
      showToast('Banner image uploaded.', 'success');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSaveOrganizationEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organization) return;

    const check = validateOrganizationInput({
      name: editOrgForm.name,
      code: editOrgForm.code,
      tagline: editOrgForm.tagline,
      description: editOrgForm.description,
      category: editOrgForm.category,
      departmentScope: editOrgForm.departmentScope,
      facultyAdvisor: editOrgForm.facultyAdvisor,
      contactEmail: editOrgForm.contactEmail,
      contactPhone: editOrgForm.contactPhone,
      location: editOrgForm.location,
      foundedYear: Number(editOrgForm.foundedYear),
      status: editOrgForm.status,
    });
    if (!check.valid) {
      setEditOrgErrors(check.errors);
      showToast(
        Object.values(check.errors)[0] ?? 'Please review the highlighted fields.',
        'error',
      );
      return;
    }

    setSavingOrg(true);
    try {
      const res = await fetch(
        `/api/organizations/${encodeURIComponent(organization.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...editOrgForm,
            foundedYear: Number(editOrgForm.foundedYear),
          }),
        },
      );
      const data = (await res.json()) as {
        organization?: OrganizationRecord;
        error?: string;
      };
      if (!res.ok || !data.organization) {
        showToast(data.error ?? 'Failed to update organization.', 'error');
        return;
      }
      setOrganization(data.organization);
      setEditOrgOpen(false);
      showToast('Organization details updated.', 'success');
      await refreshState();
    } finally {
      setSavingOrg(false);
    }
  };

  const handleQuickFillStudent = (studentIdValue: string) => {
    const stu = state.students.find((s) => s.id === studentIdValue);
    if (!stu) return;
    setMemberForm((prev) => ({
      ...prev,
      name: stu.name,
      email: stu.email,
      phone: stu.phone,
      studentId: stu.studentId,
      departmentCode: stu.departmentCode,
      academicYear: String(stu.year),
      roleTitle:
        prev.roleTitle ||
        (prev.hierarchyTier === 'Member'
          ? 'Student Member'
          : `${organization?.code ?? 'Club'} ${prev.hierarchyTier}`),
    }));
    setMemberErrors({});
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organization) return;

    const resolvedRoleTitle =
      memberForm.roleTitle.trim() ||
      (memberForm.hierarchyTier === 'Member'
        ? 'Student Member'
        : `${organization.code} ${memberForm.hierarchyTier}`);

    const check = validateOrganizationMemberInput({
      name: memberForm.name,
      email: memberForm.email,
      phone: memberForm.phone,
      hierarchyTier: memberForm.hierarchyTier,
      roleTitle: resolvedRoleTitle,
      departmentCode: memberForm.departmentCode,
      academicYear: Number(memberForm.academicYear),
    });
    if (!check.valid) {
      setMemberErrors(check.errors);
      showToast(
        Object.values(check.errors)[0] ?? 'Please fill in all required person fields.',
        'error',
      );
      return;
    }

    setAddingMember(true);
    try {
      const res = await fetch(
        `/api/organizations/${encodeURIComponent(organization.id)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: memberForm.name.trim(),
            email: memberForm.email.trim(),
            phone: memberForm.phone.trim(),
            hierarchyTier: memberForm.hierarchyTier,
            roleTitle: resolvedRoleTitle,
            studentId: memberForm.studentId.trim() || undefined,
            departmentCode: memberForm.departmentCode,
            academicYear: Number(memberForm.academicYear),
            bio: memberForm.bio.trim() || undefined,
          }),
        },
      );
      const data = (await res.json()) as {
        member?: OrganizationMember;
        error?: string;
      };
      if (!res.ok || !data.member) {
        showToast(data.error ?? 'Failed to add member.', 'error');
        return;
      }

      setAddMemberOpen(false);
      setQuickFillSearch('');
      setMemberForm({
        name: '',
        email: '',
        phone: '',
        hierarchyTier: 'Core Member',
        roleTitle: '',
        studentId: '',
        departmentCode: state.departments[0]?.code ?? 'CSE',
        academicYear: '3',
        bio: '',
      });
      setMemberErrors({});
      showToast(`${data.member.name} added as ${data.member.hierarchyTier}.`, 'success');
      if (data.member.hierarchyTier === 'Member') {
        setActiveTab('students');
      } else {
        setActiveTab('leads');
      }
      await loadBundle();
    } finally {
      setAddingMember(false);
    }
  };

  const handleRemoveMember = async (member: OrganizationMember) => {
    if (!organization) return;
    const res = await fetch(
      `/api/organizations/${encodeURIComponent(organization.id)}?memberId=${encodeURIComponent(member.id)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      showToast(data.error ?? 'Failed to remove person.', 'error');
      return;
    }
    if (selectedPerson?.id === member.id) {
      setSelectedPerson(null);
    }
    showToast(`Removed ${member.name} from ${organization.name}.`, 'info');
    await loadBundle();
  };

  if (loading) {
    return (
      <Card className="border-slate-200/80 p-10 text-center text-xs text-slate-500">
        Loading organization profile and team…
      </Card>
    );
  }

  if (!organization) {
    return (
      <Card className="border-slate-200/80">
        <EmptyState
          title="Organization not found"
          description="The requested organization could not be located in BuildX records."
          actionLabel="Back to Organizations"
          onAction={() => router.push('/organizations')}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Back Link */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => router.push('/organizations')}
          className="gap-1.5 bg-white text-xs text-slate-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Organizations
        </Button>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openEditOrganizationModal}
              className="gap-1.5 bg-white text-xs"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Organization
            </Button>
            {isSuperAdmin && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  router.push(
                    `/events/new?org=${encodeURIComponent(organization.id)}`,
                  )
                }
                className="gap-1.5 bg-white text-xs"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                Host Event
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setMemberErrors({});
                setAddMemberOpen(true);
              }}
              className="gap-1.5 text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add Lead / Student
            </Button>
          </div>
        )}
      </div>

      {/* Organization Banner & Full Details Card */}
      <Card className="overflow-hidden border-slate-200/80 bg-white shadow-xs">
        <div className="relative h-48 w-full overflow-hidden border-b border-slate-200/80 bg-[#eef5ff] sm:h-56">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={organization.bannerUrl || '/assets/campus_building_wide.png'}
            alt={`${organization.name} banner`}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-900/70 via-slate-900/20 to-transparent" />
          <div className="absolute right-4 bottom-4 left-4 flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-md border border-blue-200 bg-white/95 px-2.5 py-0.5 font-mono text-xs font-bold text-[#1d4ed8]">
                  {organization.code}
                </span>
                <span className="inline-flex items-center rounded-md bg-slate-900/75 px-2.5 py-0.5 text-[11px] font-medium text-white">
                  {organization.category}
                </span>
                <StatusTag status={organization.status} />
              </div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                {organization.name}
              </h1>
              <p className="max-w-2xl text-xs text-slate-100 sm:text-[13px]">
                {organization.tagline}
              </p>
            </div>
          </div>
        </div>

        <CardContent className="space-y-4 p-5">
          <p className="text-xs leading-relaxed text-slate-700 sm:text-[13px]">
            {organization.description}
          </p>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-blue-100/90 bg-[#f8faff] p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Department Scope
              </p>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Building2 className="h-3.5 w-3.5 text-[#1a73e8]" />
                {organization.departmentScope}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Faculty Advisor
              </p>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1a73e8]" />
                {organization.facultyAdvisor}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Campus Location
              </p>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <MapPin className="h-3.5 w-3.5 text-[#1a73e8]" />
                {organization.location}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Contact Email
              </p>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <Mail className="h-3.5 w-3.5 text-[#1a73e8]" />
                <span className="truncate">{organization.contactEmail}</span>
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Contact Phone &amp; Est.
              </p>
              <p className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900">
                <Phone className="h-3.5 w-3.5 text-[#1a73e8]" />
                <span>
                  {organization.contactPhone} · Est. {organization.foundedYear}
                </span>
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryStatCard
          label="Leads & Organizers"
          value={leads.length}
          icon={Crown}
          tone="blue"
          active={activeTab === 'leads'}
          onClick={() => setActiveTab('leads')}
        />
        <SummaryStatCard
          label="Joined Students"
          value={students.length}
          icon={GraduationCap}
          tone="indigo"
          active={activeTab === 'students'}
          onClick={() => setActiveTab('students')}
        />
        <SummaryStatCard
          label="Total Organization People"
          value={members.length}
          icon={Users}
          tone="emerald"
        />
        <SummaryStatCard
          label="Hosted Events"
          value={events.length}
          icon={CalendarDays}
          tone="slate"
          active={activeTab === 'events'}
          onClick={() => setActiveTab('events')}
        />
      </div>

      {/* Three Options Tabs: Leads, Students, Events */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as OrgDetailTab)}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-10 rounded-xl border border-slate-200/80 bg-white p-1">
            <TabsTrigger
              value="leads"
              className="gap-1.5 rounded-lg px-3.5 text-xs data-[state=active]:bg-[#e6f0ff] data-[state=active]:font-semibold data-[state=active]:text-[#1d4ed8]"
            >
              <Crown className="h-3.5 w-3.5" />
              Leads ({leads.length})
            </TabsTrigger>
            <TabsTrigger
              value="students"
              className="gap-1.5 rounded-lg px-3.5 text-xs data-[state=active]:bg-[#e6f0ff] data-[state=active]:font-semibold data-[state=active]:text-[#1d4ed8]"
            >
              <GraduationCap className="h-3.5 w-3.5" />
              Students ({students.length})
            </TabsTrigger>
            <TabsTrigger
              value="events"
              className="gap-1.5 rounded-lg px-3.5 text-xs data-[state=active]:bg-[#e6f0ff] data-[state=active]:font-semibold data-[state=active]:text-[#1d4ed8]"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Events ({events.length})
            </TabsTrigger>
          </TabsList>

          <p className="text-[11px] text-slate-500">
            Click any person&apos;s name to view their complete profile details.
          </p>
        </div>

        {/* TAB 1: LEADS (Clean Box Profile Cards: President, Vice President, Core Members, Executives) */}
        <TabsContent value="leads" className="space-y-4">
          <Card className="border-slate-200/80 shadow-xs">
            <CardContent className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Leads
                    <span className="ml-2 text-xs font-semibold text-[#1d4ed8] tabular-nums">
                      {filteredLeads.length}
                    </span>
                  </h2>
                  <div className="relative min-w-[220px] sm:w-72">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={leadSearch}
                      onChange={(e) => setLeadSearch(e.target.value)}
                      placeholder="Search leads by name or role…"
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                  {leadSearch.trim() && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setLeadSearch('')}
                      className="h-8 px-2.5 text-xs text-[#1a73e8] hover:text-[#1d4ed8]"
                    >
                      Clear Results
                    </Button>
                  )}
                </div>

                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setMemberForm((f) => ({
                        ...f,
                        hierarchyTier: 'President',
                        roleTitle: '',
                      }));
                      setMemberErrors({});
                      setAddMemberOpen(true);
                    }}
                    className="gap-1.5 bg-white text-xs"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Add Lead
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {filteredLeads.length === 0 ? (
            <Card className="border-slate-200/80">
              <EmptyState
                title={
                  leads.length === 0
                    ? 'No leads assigned yet'
                    : 'No leads match your search'
                }
                description={
                  leads.length === 0
                    ? 'Add a President, Vice President, Core Members, or Executives to build this organization team.'
                    : 'Try clearing the search box to see all club leads.'
                }
                actionLabel={
                  canManage && leads.length === 0
                    ? 'Add Organization Lead'
                    : leadSearch.trim()
                      ? 'Clear Results'
                      : undefined
                }
                onAction={
                  canManage && leads.length === 0
                    ? () => {
                        setMemberForm((f) => ({
                          ...f,
                          hierarchyTier: 'President',
                        }));
                        setAddMemberOpen(true);
                      }
                    : leadSearch.trim()
                      ? () => setLeadSearch('')
                      : undefined
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filteredLeads.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => setSelectedPerson(person)}
                  className="group flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white p-3.5 text-left shadow-xs transition-all hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8] cursor-pointer"
                >
                  {/* Profile Portrait Box */}
                  <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-blue-100/80 bg-gradient-to-br from-[#eef5ff] via-[#e6f0ff] to-[#dbeafe]">
                    <AvatarMonogram
                      name={person.name}
                      tone={
                        person.hierarchyTier === 'President'
                          ? 'accent'
                          : person.hierarchyTier === 'Vice President'
                            ? 'indigo'
                            : 'slate'
                      }
                      size="lg"
                    />
                    <span className="absolute right-2.5 bottom-2.5 rounded-md border border-blue-200/80 bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-[#1d4ed8] shadow-xs">
                      {person.departmentCode}
                    </span>
                  </div>

                  {/* Person Name & Who They Are */}
                  <div className="mt-3 space-y-0.5 px-0.5">
                    <p className="truncate text-sm font-bold text-slate-900 transition-colors group-hover:text-[#1a73e8]">
                      {person.name}
                    </p>
                    <p className="truncate text-xs font-semibold text-[#1d4ed8]">
                      {person.hierarchyTier}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {person.roleTitle}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: STUDENTS (Normal joined students in the organization) */}
        <TabsContent value="students" className="space-y-4">
          <Card className="border-slate-200/80 shadow-xs">
            <CardContent className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-1 flex-wrap items-center gap-2.5">
                  <div className="relative min-w-[220px] flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Search joined student name, ID, email, phone…"
                      className="h-9 pl-8 text-xs"
                    />
                  </div>

                  <select
                    value={studentDeptFilter}
                    onChange={(e) => setStudentDeptFilter(e.target.value)}
                    aria-label="Filter joined students by department"
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                  >
                    <option value="ALL">All Departments</option>
                    {state.departments.map((d) => (
                      <option key={d.id} value={d.code}>
                        {d.code}
                      </option>
                    ))}
                  </select>
                </div>

                {canManage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setMemberForm((f) => ({
                        ...f,
                        hierarchyTier: 'Member',
                        roleTitle: 'Student Member',
                      }));
                      setMemberErrors({});
                      setAddMemberOpen(true);
                    }}
                    className="gap-1.5 bg-white text-xs"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Add Student Member
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200/80 shadow-xs">
            {filteredStudents.length === 0 ? (
              <EmptyState
                title="No joined students found"
                description="No student members match the active search filters in this organization."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#f8faff]">
                    <TableHead className="text-xs">Student Name</TableHead>
                    <TableHead className="text-xs">Student ID</TableHead>
                    <TableHead className="text-xs">Department</TableHead>
                    <TableHead className="text-xs">Email ID</TableHead>
                    <TableHead className="text-xs">Phone Number</TableHead>
                    <TableHead className="text-xs">Joined</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-right text-xs">Profile</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredStudents.map((stu) => (
                    <TableRow key={stu.id} className="hover:bg-blue-50/40">
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <AvatarMonogram name={stu.name} tone="slate" size="sm" />
                          <div>
                            <button
                              type="button"
                              onClick={() => setSelectedPerson(stu)}
                              className="text-left text-xs font-bold text-slate-900 hover:text-[#1a73e8] hover:underline cursor-pointer"
                            >
                              {stu.name}
                            </button>
                            <p className="text-[11px] text-slate-500">
                              {stu.roleTitle}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-700">
                        {stu.studentId || '—'}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {stu.departmentCode}
                        {stu.academicYear ? ` · Year ${stu.academicYear}` : ''}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {stu.email}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-700">
                        {stu.phone}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500 tabular-nums">
                        {stu.joinedDate}
                      </TableCell>
                      <TableCell>
                        <StatusTag status={stu.status} />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedPerson(stu)}
                            className="h-7 text-[11px]"
                          >
                            View Profile
                          </Button>
                          {canManage && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleRemoveMember(stu)}
                              aria-label={`Remove ${stu.name}`}
                              className="h-7 px-2 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>

        {/* TAB 3: EVENTS (Events hosted by this organization) */}
        <TabsContent value="events" className="space-y-4">
          {events.length === 0 ? (
            <Card className="border-slate-200/80">
              <EmptyState
                title={`No events hosted by ${organization.name} yet`}
                description="Association-level workshops, hackathons, and seminars linked to this club will appear here."
                actionLabel={isSuperAdmin ? 'Create Club Event' : undefined}
                onAction={
                  isSuperAdmin
                    ? () =>
                        router.push(
                          `/events/new?org=${encodeURIComponent(organization.id)}`,
                        )
                    : undefined
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {events.map((ev) => {
                const regCount = ev.registrationCount ?? 0;
                const pct = Math.min(
                  100,
                  Math.round((regCount / Math.max(1, ev.maxCapacity)) * 100),
                );
                return (
                  <Card
                    key={ev.id}
                    className="flex flex-col justify-between overflow-hidden border-slate-200/80 bg-white shadow-xs transition-shadow hover:shadow-md"
                  >
                    {ev.posterUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={ev.posterUrl}
                        alt={ev.name}
                        className="h-32 w-full border-b border-slate-100 object-cover"
                      />
                    ) : (
                      <div className="h-2 bg-[#1a73e8]" />
                    )}

                    <CardContent className="flex flex-1 flex-col justify-between space-y-4 p-4">
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-[#1a73e8]">
                            {ev.eventCode} · {ev.category}
                          </span>
                          <StatusTag status={ev.status} />
                        </div>
                        <button
                          type="button"
                          onClick={() => router.push(`/events/${ev.id}`)}
                          className="text-left text-sm font-bold text-slate-900 hover:text-[#1a73e8] hover:underline cursor-pointer line-clamp-2"
                        >
                          {ev.name}
                        </button>
                        <p className="text-xs text-slate-500 line-clamp-2">
                          {ev.description}
                        </p>
                        <div className="space-y-1 pt-1 text-[11px] text-slate-600">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-slate-400" />
                            <span>
                              {ev.eventDate} · {ev.startTime} – {ev.endTime}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            <span className="truncate">{ev.venue}</span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-3 border-t border-slate-100 pt-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-600">
                              Registrations
                            </span>
                            <span className="font-semibold text-slate-900 tabular-nums">
                              {regCount} / {ev.maxCapacity} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#1a73e8]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => router.push(`/events/${ev.id}`)}
                          className="h-8 w-full text-xs"
                        >
                          Open Event Details
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* PERSON PROFILE DIALOG BOX */}
      <Dialog
        open={Boolean(selectedPerson)}
        onOpenChange={(open) => {
          if (!open) setSelectedPerson(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          {selectedPerson && (
            <>
              <DialogHeader>
                <div className="flex items-start gap-3.5">
                  <AvatarMonogram
                    name={selectedPerson.name}
                    tone={
                      selectedPerson.hierarchyTier === 'President'
                        ? 'accent'
                        : selectedPerson.hierarchyTier === 'Vice President'
                          ? 'indigo'
                          : 'slate'
                    }
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <DialogTitle className="text-base font-bold text-slate-900">
                        {selectedPerson.name}
                      </DialogTitle>
                      <StatusTag status={selectedPerson.hierarchyTier} />
                    </div>
                    <DialogDescription className="text-xs font-medium text-[#1d4ed8]">
                      {selectedPerson.roleTitle} · {organization.name}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-blue-200/70 bg-[#f8faff] p-4 sm:grid-cols-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Email ID
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-medium text-slate-900 break-all">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-[#1a73e8]" />
                      {selectedPerson.email}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Phone Number
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-mono font-semibold text-slate-900">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-[#1a73e8]" />
                      {selectedPerson.phone}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Student / Roll ID
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-mono font-medium text-slate-900">
                      <IdCard className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      {selectedPerson.studentId || 'Club Officer'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Department &amp; Year
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-medium text-slate-900">
                      <GraduationCap className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      {selectedPerson.departmentCode}
                      {selectedPerson.academicYear
                        ? ` · Year ${selectedPerson.academicYear}`
                        : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Position
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-medium text-slate-900">
                      <Award className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      {selectedPerson.hierarchyTier}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Joined Date &amp; Status
                    </p>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className="font-medium text-slate-700 tabular-nums">
                        {selectedPerson.joinedDate}
                      </span>
                      <StatusTag status={selectedPerson.status} />
                    </div>
                  </div>
                </div>

                {selectedPerson.bio && (
                  <div className="space-y-1 rounded-xl border border-slate-200/80 bg-white p-3.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Profile Bio &amp; Responsibilities
                    </p>
                    <p className="text-xs leading-relaxed text-slate-700">
                      {selectedPerson.bio}
                    </p>
                  </div>
                )}
              </div>

              <DialogFooter className="gap-2">
                {canManage && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleRemoveMember(selectedPerson)}
                    className="gap-1.5 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove from Club
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => setSelectedPerson(null)}
                  className="text-xs"
                >
                  Close Profile
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ADD LEAD OR STUDENT DIALOG */}
      <Dialog
        open={addMemberOpen}
        onOpenChange={(open) => {
          setAddMemberOpen(open);
          if (!open) setQuickFillSearch('');
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <UserPlus className="h-4 w-4 text-[#1a73e8]" />
              Add Person to {organization.code}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Assign a President, Vice President, Core Member, Executive, or joined Student Member. Phone number and email ID are mandatory.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddMember} className="space-y-4 text-xs" noValidate>
            <div className="space-y-2 rounded-xl border border-blue-100 bg-[#f8faff] p-3">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="quick-fill-search" className="text-[11px] font-semibold text-[#1d4ed8]">
                  Quick-Fill from BuildX Student Directory (Optional)
                </Label>
                {quickFillSearch.trim() && (
                  <button
                    type="button"
                    onClick={() => setQuickFillSearch('')}
                    className="text-[11px] font-medium text-[#1a73e8] hover:underline cursor-pointer"
                  >
                    Clear search
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  id="quick-fill-search"
                  value={quickFillSearch}
                  onChange={(e) => setQuickFillSearch(e.target.value)}
                  placeholder="Search person by name or roll number (e.g. Karthikeya, BX2025)…"
                  className="h-9 bg-white pl-8 text-xs"
                />
              </div>

              {quickFillSearch.trim() ? (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-blue-100 bg-white p-1.5">
                  {filteredQuickFillStudents.length === 0 ? (
                    <p className="px-2.5 py-2 text-[11px] text-slate-500">
                      No enrolled student matches &ldquo;{quickFillSearch.trim()}&rdquo;.
                    </p>
                  ) : (
                    filteredQuickFillStudents.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          handleQuickFillStudent(s.id);
                          setQuickFillSearch('');
                          showToast(`Auto-filled details for ${s.name} (${s.studentId}).`, 'info');
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[#eef5ff] cursor-pointer"
                      >
                        <span className="min-w-0 truncate font-semibold text-slate-900">
                          {s.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[#1d4ed8]">
                          {s.studentId} · {s.departmentCode}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <select
                  id="quick-pick-student"
                  aria-label="Quick-Fill from BuildX Student Directory"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) handleQuickFillStudent(e.target.value);
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="">Or choose an enrolled student to auto-fill…</option>
                  {state.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.studentId} ({s.departmentCode} · {s.phone})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mem-tier">Position *</Label>
                <select
                  id="mem-tier"
                  value={memberForm.hierarchyTier}
                  onChange={(e) => {
                    const tier = e.target.value as OrganizationHierarchyTier;
                    setMemberForm((f) => ({
                      ...f,
                      hierarchyTier: tier,
                      roleTitle:
                        tier === 'Member' ? 'Student Member' : f.roleTitle,
                    }));
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {ORGANIZATION_HIERARCHY_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier === 'Member' ? 'Member (Joined Student)' : tier}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mem-role-title">Designation / Title *</Label>
                <Input
                  id="mem-role-title"
                  value={memberForm.roleTitle}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, roleTitle: e.target.value }))
                  }
                  placeholder="e.g. Cloud Architecture Core Lead"
                />
                {memberErrors.roleTitle && (
                  <p className="text-[11px] text-rose-600">{memberErrors.roleTitle}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mem-name">Full Name *</Label>
                <Input
                  id="mem-name"
                  value={memberForm.name}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, name: e.target.value }))
                  }
                  placeholder="Full name"
                />
                {memberErrors.name && (
                  <p className="text-[11px] text-rose-600">{memberErrors.name}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mem-student-id">Student / Roll ID</Label>
                <Input
                  id="mem-student-id"
                  value={memberForm.studentId}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, studentId: e.target.value }))
                  }
                  placeholder="BX2025CS104"
                  className="font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mem-email">Email ID *</Label>
                <Input
                  id="mem-email"
                  type="email"
                  value={memberForm.email}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, email: e.target.value }))
                  }
                  placeholder="name@student.buildx.edu"
                />
                {memberErrors.email && (
                  <p className="text-[11px] text-rose-600">{memberErrors.email}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mem-phone">Phone Number *</Label>
                <Input
                  id="mem-phone"
                  type="tel"
                  value={memberForm.phone}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, phone: e.target.value }))
                  }
                  placeholder="+91 98102 44120"
                />
                {memberErrors.phone && (
                  <p className="text-[11px] text-rose-600">{memberErrors.phone}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mem-dept">Department *</Label>
                <select
                  id="mem-dept"
                  value={memberForm.departmentCode}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, departmentCode: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {state.departments.map((d) => (
                    <option key={d.id} value={d.code}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mem-year">Academic Year</Label>
                <select
                  id="mem-year"
                  value={memberForm.academicYear}
                  onChange={(e) =>
                    setMemberForm((f) => ({ ...f, academicYear: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="1">Year 1</option>
                  <option value="2">Year 2</option>
                  <option value="3">Year 3</option>
                  <option value="4">Year 4</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mem-bio">Bio &amp; Responsibilities</Label>
              <Textarea
                id="mem-bio"
                rows={2}
                value={memberForm.bio}
                onChange={(e) =>
                  setMemberForm((f) => ({ ...f, bio: e.target.value }))
                }
                placeholder="Role responsibilities, domain focus, or projects mentored..."
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddMemberOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={addingMember} className="text-xs">
                {addingMember ? 'Adding…' : 'Save Member'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT ORGANIZATION DIALOG */}
      <Dialog open={editOrgOpen} onOpenChange={setEditOrgOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Edit3 className="h-4 w-4 text-[#1a73e8]" />
              Edit Organization Details
            </DialogTitle>
            <DialogDescription className="text-xs">
              Update {organization.name}&apos;s picture banner, scope, contact details, or status.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSaveOrganizationEdit}
            className="space-y-4 text-xs"
            noValidate
          >
            <div className="space-y-2 rounded-xl border border-blue-200/70 bg-[#f8faff] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label className="text-xs font-semibold text-slate-800">
                    Picture Banner
                  </Label>
                  <p className="text-[11px] text-slate-500">
                    Replace the organization banner with PNG, JPG, or WEBP artwork.
                  </p>
                </div>
                <input
                  ref={editBannerInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadEditBanner(f);
                    e.target.value = '';
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={uploadingBanner}
                  onClick={() => editBannerInputRef.current?.click()}
                  className="h-8 gap-1.5 bg-white text-xs"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-[#1a73e8]" />
                  {uploadingBanner
                    ? 'Uploading…'
                    : editOrgForm.bannerFileName || 'Change Banner'}
                </Button>
              </div>
              {editOrgForm.bannerUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={editOrgForm.bannerUrl}
                  alt="Edited banner preview"
                  className="mt-2 h-32 w-full rounded-lg border border-slate-200 object-cover"
                />
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="edit-org-name">Organization Name *</Label>
                <Input
                  id="edit-org-name"
                  value={editOrgForm.name}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({ ...f, name: e.target.value }))
                  }
                />
                {editOrgErrors.name && (
                  <p className="text-[11px] text-rose-600">{editOrgErrors.name}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-code">Short Code *</Label>
                <Input
                  id="edit-org-code"
                  value={editOrgForm.code}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({
                      ...f,
                      code: e.target.value.toUpperCase(),
                    }))
                  }
                  className="font-mono uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-cat">Category</Label>
                <select
                  id="edit-org-cat"
                  value={editOrgForm.category}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({ ...f, category: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {ORGANIZATION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-status">Status</Label>
                <select
                  id="edit-org-status"
                  value={editOrgForm.status}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({
                      ...f,
                      status: e.target.value as OrganizationStatus,
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="Active">Active</option>
                  <option value="Recruiting">Recruiting</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-year">Founded Year</Label>
                <Input
                  id="edit-org-year"
                  type="number"
                  value={editOrgForm.foundedYear}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({ ...f, foundedYear: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-org-tagline">Tagline</Label>
              <Input
                id="edit-org-tagline"
                value={editOrgForm.tagline}
                onChange={(e) =>
                  setEditOrgForm((f) => ({ ...f, tagline: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-org-desc">Description *</Label>
              <Textarea
                id="edit-org-desc"
                rows={3}
                value={editOrgForm.description}
                onChange={(e) =>
                  setEditOrgForm((f) => ({ ...f, description: e.target.value }))
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-scope">Department Scope</Label>
                <Input
                  id="edit-org-scope"
                  value={editOrgForm.departmentScope}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({
                      ...f,
                      departmentScope: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-advisor">Faculty Advisor</Label>
                <Input
                  id="edit-org-advisor"
                  value={editOrgForm.facultyAdvisor}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({
                      ...f,
                      facultyAdvisor: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-email">Contact Email *</Label>
                <Input
                  id="edit-org-email"
                  type="email"
                  value={editOrgForm.contactEmail}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({ ...f, contactEmail: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-phone">Contact Phone *</Label>
                <Input
                  id="edit-org-phone"
                  type="tel"
                  value={editOrgForm.contactPhone}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({ ...f, contactPhone: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-org-loc">Campus Location</Label>
                <Input
                  id="edit-org-loc"
                  value={editOrgForm.location}
                  onChange={(e) =>
                    setEditOrgForm((f) => ({ ...f, location: e.target.value }))
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditOrgOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingOrg} className="text-xs">
                {savingOrg ? 'Saving…' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
