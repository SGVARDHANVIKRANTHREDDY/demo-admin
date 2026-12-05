import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { INITIAL_BUILDX_STATE } from '../data/seedData';
import type {
  AccountStatus,
  AuditActionType,
  AuditActorRole,
  AuditLogEntry,
  AuditLogScope,
  BuildXState,
  Department,
  EmailCampaignLog,
  PlatformSettings,
  Principal,
  ProjectStatus,
  RoleId,
  Student,
} from '../types/buildx';
import {
  buildProjectDecisionEmail,
  buildRoleFormattedDispatches,
  getProjectAssociatedRecipients,
} from '../utils/analytics';

export type PagePaletteKey =
  | 'dashboard'
  | 'students'
  | 'departments'
  | 'principals'
  | 'projects'
  | 'reports'
  | 'logs'
  | 'email'
  | 'settings';

export function getPageKeyFromRoute(route: string): PagePaletteKey {
  if (route === '/students') return 'students';
  if (route === '/departments') return 'departments';
  if (route === '/principals') return 'principals';
  if (route === '/projects' || route.startsWith('/projects/')) return 'projects';
  if (route === '/reports') return 'reports';
  if (route === '/logs') return 'logs';
  if (route === '/email') return 'email';
  if (route === '/settings') return 'settings';
  return 'dashboard';
}

export interface ToastMessage {
  id: string;
  message: string;
  variant: 'success' | 'info' | 'warning' | 'error';
}

interface BuildXContextValue {
  state: BuildXState;
  route: string;
  activePageKey: PagePaletteKey;
  navigate: (path: string) => void;
  showToast: (message: string, variant?: ToastMessage['variant']) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  docsModalOpen: boolean;
  setDocsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  mobileNavOpen: boolean;
  setMobileNavOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pendingCreateModal: 'student' | null;
  setPendingCreateModal: React.Dispatch<React.SetStateAction<'student' | null>>;

  // Student operations
  addStudent: (input: Omit<Student, 'id' | 'joinedDate' | 'projectsCount'>) => void;
  updateStudent: (id: string, patch: Partial<Student>) => void;
  setStudentStatus: (id: string, status: AccountStatus) => void;
  bulkUpdateStudentStatus: (ids: string[], status: AccountStatus) => void;
  deleteStudents: (ids: string[]) => void;

  // Department operations
  addDepartment: (input: Omit<Department, 'id'>) => void;
  updateDepartment: (id: string, patch: Partial<Department>) => void;
  assignHod: (id: string, hodName: string, hodEmail: string) => void;
  toggleDepartmentStatus: (id: string) => void;

  // Principal operations
  addPrincipal: (input: Omit<Principal, 'id' | 'joinedDate'>) => void;
  updatePrincipal: (id: string, patch: Partial<Principal>) => void;
  togglePrincipalActive: (id: string) => void;
  deletePrincipal: (id: string) => void;

  // Project operations
  updateProjectStatus: (id: string, status: ProjectStatus, note?: string) => void;
  addProjectComment: (projectId: string, text: string) => void;

  // Settings
  updateSettings: <K extends keyof PlatformSettings>(
    section: K,
    data: PlatformSettings[K],
    label: string,
  ) => void;
  sendBulkEmail: (input: {
    subject: string;
    audienceSummary: string;
    recipients: { name: string; email: string }[];
    rolePreviews?: { role: string; recipientEmail: string; formattedEmail: string }[];
  }) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  setActiveRolePreview: (roleId: RoleId) => void;
  resetWorkspaceData: () => void;
  isSignedOut: boolean;
  signOut: () => void;
  resumeSession: () => void;
  changePassword: () => void;
}

const STORAGE_KEY = 'buildx_saas_state_v7';

const BuildXContext = createContext<BuildXContextValue | null>(null);

function normalizeRoute(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname;
}

function loadInitialState(): BuildXState {
  if (typeof window === 'undefined') return INITIAL_BUILDX_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_BUILDX_STATE;
    const parsed = JSON.parse(raw) as Partial<BuildXState>;
    if (!parsed || !Array.isArray(parsed.students) || !Array.isArray(parsed.projects)) {
      return INITIAL_BUILDX_STATE;
    }
    return {
      ...INITIAL_BUILDX_STATE,
      ...parsed,
      roles: INITIAL_BUILDX_STATE.roles,
      settings: {
        ...INITIAL_BUILDX_STATE.settings,
        ...(parsed.settings ?? {}),
      },
      emailLogs: Array.isArray(parsed.emailLogs)
        ? parsed.emailLogs
        : INITIAL_BUILDX_STATE.emailLogs,
      auditLogs: Array.isArray(parsed.auditLogs)
        ? parsed.auditLogs
        : INITIAL_BUILDX_STATE.auditLogs,
    };
  } catch {
    return INITIAL_BUILDX_STATE;
  }
}

function nowTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function resolveActorContext(
  prev: BuildXState,
  context?: { departmentCode?: string; projectSupervisor?: string; studentName?: string },
): { actor: string; actorRole: AuditActorRole; scope: AuditLogScope } {
  if (prev.activeRolePreview === 'principal') {
    const activePrincipal =
      prev.principals.find((p) => p.active)?.name ?? 'Dr. Raghavendra';
    return { actor: activePrincipal, actorRole: 'Principal', scope: 'principal_hod' };
  }
  if (prev.activeRolePreview === 'hod') {
    const deptHod = context?.departmentCode
      ? prev.departments.find((d) => d.code === context.departmentCode)?.hodName
      : undefined;
    return {
      actor: context?.projectSupervisor || deptHod || 'Dr. Harishankar',
      actorRole: 'HOD',
      scope: 'principal_hod',
    };
  }
  if (prev.activeRolePreview === 'student') {
    return {
      actor: context?.studentName || 'Charan',
      actorRole: 'Student',
      scope: 'student',
    };
  }
  if (prev.activeRolePreview === 'admin') {
    return { actor: 'Surya', actorRole: 'Admin', scope: 'admin' };
  }
  return { actor: 'Surya', actorRole: 'Super Admin', scope: 'admin' };
}

function pushAuditLog(
  prev: BuildXState,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>,
  timestamp: string = nowTimestamp(),
): AuditLogEntry[] {
  const nextNum = 1001 + prev.auditLogs.length;
  return [
    {
      ...entry,
      id: `AUD-${nextNum}`,
      timestamp,
    },
    ...prev.auditLogs,
  ];
}

export function BuildXProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<string>(() =>
    typeof window !== 'undefined' ? normalizeRoute(window.location.pathname) : '/',
  );

  const [state, setState] = useState<BuildXState>(() => loadInitialState());
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pendingCreateModal, setPendingCreateModal] = useState<'student' | null>(null);
  const [isSignedOut, setIsSignedOut] = useState(false);

  const activePageKey = useMemo(() => getPageKeyFromRoute(route), [route]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues in restricted environments
    }
  }, [state]);

  useEffect(() => {
    document.documentElement.setAttribute('data-page', activePageKey);
  }, [activePageKey]);

  useEffect(() => {
    const routeTitles: Record<string, string> = {
      '/': `${state.settings.general.platformName} Admin`,
      '/students': `Students & Accounts · ${state.settings.general.platformName} Admin`,
      '/departments': `Departments & HODs · ${state.settings.general.platformName} Admin`,
      '/principals': `Principal Accounts · ${state.settings.general.platformName} Admin`,
      '/projects': `Project Approvals · ${state.settings.general.platformName} Admin`,
      '/reports': `Reports & Analytics · ${state.settings.general.platformName} Admin`,
      '/logs': `Audit Logs · ${state.settings.general.platformName} Admin`,
      '/email': `Email Management · ${state.settings.general.platformName} Admin`,
      '/settings': `Platform Settings · ${state.settings.general.platformName} Admin`,
    };
    document.title = route.startsWith('/projects/')
      ? `Project Review · ${state.settings.general.platformName} Admin`
      : routeTitles[route] ?? `${state.settings.general.platformName} Admin`;
  }, [route, state.settings.general.platformName]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const navigate = useCallback((path: string) => {
    const nextRoute = normalizeRoute(path);
    setMobileNavOpen(false);
    if (typeof window !== 'undefined') {
      if (normalizeRoute(window.location.pathname) !== nextRoute) {
        window.history.pushState({}, '', nextRoute);
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
    setRoute(nextRoute);
  }, []);

  const showToast = useCallback(
    (message: string, variant: ToastMessage['variant'] = 'success') => {
      if (variant === 'success') toast.success(message);
      else if (variant === 'warning') toast.warning(message);
      else if (variant === 'error') toast.error(message);
      else toast.info(message);
    },
    [],
  );

  const pushActivity = (
    prev: BuildXState,
    actor: string,
    action: string,
    target: string,
  ): BuildXState['activities'] => [
    {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor,
      action,
      target,
      timeLabel: 'Just now',
    },
    ...prev.activities.slice(0, 14),
  ];

  const addStudent = useCallback(
    (input: Omit<Student, 'id' | 'joinedDate' | 'projectsCount'>) => {
      const today = new Date().toISOString().slice(0, 10);
      const newStudent: Student = {
        ...input,
        id: `stu-${Date.now()}`,
        joinedDate: today,
        projectsCount: 0,
      };
      setState((prev) => {
        const actorCtx = resolveActorContext(prev, { departmentCode: input.departmentCode });
        return {
          ...prev,
          students: [newStudent, ...prev.students],
          departments: prev.departments.map((d) =>
            d.code === input.departmentCode ? { ...d, studentCount: d.studentCount + 1 } : d,
          ),
          activities: pushActivity(prev, actorCtx.actor, 'added student', newStudent.name),
          auditLogs: pushAuditLog(prev, {
            ...actorCtx,
            action: 'Account Updated',
            summary: `Created student account for ${newStudent.name} (${newStudent.studentId})`,
            departmentCode: newStudent.departmentCode,
            affectedEntity: `${newStudent.name} (${newStudent.studentId})`,
          }),
        };
      });
      showToast(`Student ${input.name} added to ${input.departmentCode}.`);
    },
    [showToast],
  );

  const updateStudent = useCallback(
    (id: string, patch: Partial<Student>) => {
      setState((prev) => {
        const target = prev.students.find((s) => s.id === id);
        const actorCtx = resolveActorContext(prev, { departmentCode: target?.departmentCode });
        return {
          ...prev,
          students: prev.students.map((s) => (s.id === id ? { ...s, ...patch } : s)),
          activities: target
            ? pushActivity(prev, actorCtx.actor, 'updated profile for', target.name)
            : prev.activities,
          auditLogs: target
            ? pushAuditLog(prev, {
                ...actorCtx,
                action: 'Account Updated',
                summary: `Updated student profile for ${target.name} (${target.studentId})`,
                departmentCode: patch.departmentCode ?? target.departmentCode,
                affectedEntity: `${target.name} (${target.studentId})`,
              })
            : prev.auditLogs,
        };
      });
      showToast('Student account updated.');
    },
    [showToast],
  );

  const setStudentStatus = useCallback(
    (id: string, status: AccountStatus) => {
      setState((prev) => {
        const target = prev.students.find((s) => s.id === id);
        const actorCtx = resolveActorContext(prev, { departmentCode: target?.departmentCode });
        return {
          ...prev,
          students: prev.students.map((s) => (s.id === id ? { ...s, status } : s)),
          activities: target
            ? pushActivity(
                prev,
                actorCtx.actor,
                `marked ${status.toLowerCase()}`,
                target.name,
              )
            : prev.activities,
          auditLogs: target
            ? pushAuditLog(prev, {
                ...actorCtx,
                action: 'Account Updated',
                summary: `Changed student account ${target.name} (${target.studentId}) status to ${status}`,
                departmentCode: target.departmentCode,
                affectedEntity: `${target.name} (${target.studentId})`,
              })
            : prev.auditLogs,
        };
      });
      showToast(`Account status changed to ${status}.`);
    },
    [showToast],
  );

  const bulkUpdateStudentStatus = useCallback(
    (ids: string[], status: AccountStatus) => {
      const idSet = new Set(ids);
      setState((prev) => {
        const actorCtx = resolveActorContext(prev);
        return {
          ...prev,
          students: prev.students.map((s) => (idSet.has(s.id) ? { ...s, status } : s)),
          activities: pushActivity(
            prev,
            actorCtx.actor,
            `set ${ids.length} student(s) to ${status}`,
            'Bulk action',
          ),
          auditLogs: pushAuditLog(prev, {
            ...actorCtx,
            action: 'Account Updated',
            summary: `Updated ${ids.length} student account(s) status to ${status}`,
            affectedEntity: `${ids.length} Student Accounts`,
          }),
        };
      });
      showToast(`Updated ${ids.length} student account(s) to ${status}.`);
    },
    [showToast],
  );

  const deleteStudents = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      setState((prev) => {
        const removedByDept: Record<string, number> = {};
        for (const s of prev.students) {
          if (idSet.has(s.id)) {
            removedByDept[s.departmentCode] = (removedByDept[s.departmentCode] ?? 0) + 1;
          }
        }
        return {
          ...prev,
          students: prev.students.filter((s) => !idSet.has(s.id)),
          departments: prev.departments.map((d) =>
            removedByDept[d.code]
              ? { ...d, studentCount: Math.max(0, d.studentCount - removedByDept[d.code]) }
              : d,
          ),
          activities: pushActivity(
            prev,
            'Surya',
            'removed',
            `${ids.length} student record(s)`,
          ),
        };
      });
      showToast(`Removed ${ids.length} student account(s).`, 'info');
    },
    [showToast],
  );

  const addDepartment = useCallback(
    (input: Omit<Department, 'id'>) => {
      const dept: Department = {
        ...input,
        id: `dep-${Date.now()}`,
        code: input.code.toUpperCase(),
      };
      setState((prev) => ({
        ...prev,
        departments: [dept, ...prev.departments],
        activities: pushActivity(prev, 'Surya', 'created department', dept.name),
      }));
      showToast(`Department ${dept.name} created.`);
    },
    [showToast],
  );

  const updateDepartment = useCallback(
    (id: string, patch: Partial<Department>) => {
      setState((prev) => ({
        ...prev,
        departments: prev.departments.map((d) => (d.id === id ? { ...d, ...patch } : d)),
      }));
      showToast('Department details saved.');
    },
    [showToast],
  );

  const assignHod = useCallback(
    (id: string, hodName: string, hodEmail: string) => {
      setState((prev) => {
        const dept = prev.departments.find((d) => d.id === id);
        const actorCtx = resolveActorContext(prev, { departmentCode: dept?.code });
        return {
          ...prev,
          departments: prev.departments.map((d) =>
            d.id === id ? { ...d, hodName, hodEmail } : d,
          ),
          activities: dept
            ? pushActivity(prev, actorCtx.actor, `assigned ${hodName} as HOD to`, dept.name)
            : prev.activities,
          auditLogs: dept
            ? pushAuditLog(prev, {
                ...actorCtx,
                action: 'Account Updated',
                summary: `Assigned ${hodName} as Head of Department for ${dept.name} (${dept.code})`,
                departmentCode: dept.code,
                affectedEntity: `${dept.name} (${hodName})`,
              })
            : prev.auditLogs,
        };
      });
      showToast(`Assigned ${hodName} as Head of Department.`);
    },
    [showToast],
  );

  const toggleDepartmentStatus = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        departments: prev.departments.map((d) =>
          d.id === id
            ? { ...d, status: d.status === 'Active' ? 'Inactive' : 'Active' }
            : d,
        ),
      }));
      showToast('Department status updated.');
    },
    [showToast],
  );

  const addPrincipal = useCallback(
    (input: Omit<Principal, 'id' | 'joinedDate'>) => {
      const today = new Date().toISOString().slice(0, 10);
      const principal: Principal = {
        ...input,
        id: `pri-${Date.now()}`,
        joinedDate: today,
      };
      setState((prev) => {
        const actorCtx = resolveActorContext(prev);
        return {
          ...prev,
          principals: [principal, ...prev.principals],
          activities: pushActivity(
            prev,
            actorCtx.actor,
            'provisioned principal account for',
            principal.institution,
          ),
          auditLogs: pushAuditLog(prev, {
            ...actorCtx,
            action: 'Account Updated',
            summary: `Provisioned principal account for ${principal.name} (${principal.institution})`,
            affectedEntity: principal.institution,
          }),
        };
      });
      showToast(`Principal account created for ${principal.name}.`);
    },
    [showToast],
  );

  const updatePrincipal = useCallback(
    (id: string, patch: Partial<Principal>) => {
      setState((prev) => ({
        ...prev,
        principals: prev.principals.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      showToast('Principal account updated.');
    },
    [showToast],
  );

  const togglePrincipalActive = useCallback(
    (id: string) => {
      setState((prev) => {
        const target = prev.principals.find((p) => p.id === id);
        const nextActive = target ? !target.active : true;
        const actorCtx = resolveActorContext(prev);
        return {
          ...prev,
          principals: prev.principals.map((p) =>
            p.id === id ? { ...p, active: !p.active } : p,
          ),
          activities: target
            ? pushActivity(
                prev,
                actorCtx.actor,
                nextActive ? 'enabled principal access for' : 'paused principal access for',
                target.name,
              )
            : prev.activities,
          auditLogs: target
            ? pushAuditLog(prev, {
                ...actorCtx,
                action: 'Account Updated',
                summary: `${nextActive ? 'Enabled' : 'Paused'} principal access for ${target.name}`,
                affectedEntity: target.institution,
              })
            : prev.auditLogs,
        };
      });
      showToast('Principal access updated.');
    },
    [showToast],
  );

  const deletePrincipal = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        principals: prev.principals.filter((p) => p.id !== id),
      }));
      showToast('Principal account removed.', 'info');
    },
    [showToast],
  );

  const updateProjectStatus = useCallback(
    (id: string, status: ProjectStatus, note?: string) => {
      const stamp = nowTimestamp();
      const targetProject = state.projects.find((p) => p.id === id);
      if (!targetProject) return;

      const associatedRecipients = getProjectAssociatedRecipients(state, id);
      const emailPayload = buildProjectDecisionEmail({
        projectTitle: targetProject.title,
        projectCode: targetProject.code,
        status,
        note,
      });
      const planned = buildRoleFormattedDispatches(associatedRecipients, {
        subject: emailPayload.subject,
        body: emailPayload.body,
        senderName: state.settings.email.senderName,
        platformName: state.settings.general.platformName,
      });

      setState((prev) => {
        const proj = prev.projects.find((p) => p.id === id);
        if (!proj) return prev;
        const actorCtx = resolveActorContext(prev, {
          departmentCode: proj.departmentCode,
          projectSupervisor: proj.supervisor,
          studentName: proj.studentName,
        });
        const auditAction: AuditActionType =
          status === 'Approved'
            ? 'Approved'
            : status === 'Rejected'
              ? 'Rejected'
              : status === 'Revision Required'
                ? 'Revision Required'
                : status === 'Under Review'
                  ? 'Under Review'
                  : 'Project Updated';
        const decisionVerb =
          status === 'Approved'
            ? 'Approved'
            : status === 'Rejected'
              ? 'Rejected'
              : status === 'Revision Required'
                ? 'Requested revisions on'
                : status === 'Under Review'
                  ? 'Moved to Under Review:'
                  : `Updated status to ${status} for`;
        const emailEntry: EmailCampaignLog | null =
          planned.dispatches.length > 0
            ? {
                id: `mail-${Date.now()}`,
                subject: emailPayload.subject,
                audienceSummary: `Project ${proj.code} team & supervisor (${planned.dispatches.length})`,
                recipientCount: planned.dispatches.length,
                sentAt: stamp,
                senderEmail: prev.settings.email.senderEmail,
                status: 'Sent',
                sampleRecipients: planned.dispatches.slice(0, 3).map((d) => d.email),
                rolePreviews: planned.rolePreviews,
              }
            : null;

        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === id
              ? {
                  ...p,
                  status,
                  history: [
                    ...p.history,
                    {
                      id: `h-${Date.now()}`,
                      action: status,
                      actor: actorCtx.actor,
                      timestamp: stamp,
                      note,
                    },
                  ],
                }
              : p,
          ),
          emailLogs: emailEntry ? [emailEntry, ...prev.emailLogs] : prev.emailLogs,
          activities: pushActivity(
            prev,
            actorCtx.actor,
            `marked project ${status.toLowerCase()} & emailed ${planned.dispatches.length} recipient(s):`,
            proj.title,
          ),
          auditLogs: pushAuditLog(
            prev,
            {
              ...actorCtx,
              action: auditAction,
              summary: `${decisionVerb} ${proj.title} (${proj.status} → ${status})`,
              projectId: proj.id,
              projectCode: proj.code,
              projectTitle: proj.title,
              departmentCode: proj.departmentCode,
              previousStatus: proj.status,
              newStatus: status,
              reasonOrNote: note,
              recipientsNotified: planned.dispatches.length,
            },
            stamp,
          ),
        };
      });
      const variant =
        status === 'Approved' ? 'success' : status === 'Rejected' ? 'warning' : 'info';
      showToast(
        planned.dispatches.length > 0
          ? `Project marked as ${status}. Email sent to ${planned.dispatches.length} project recipients.`
          : `Project marked as ${status}.`,
        variant,
      );
    },
    [state, showToast],
  );

  const addProjectComment = useCallback(
    (projectId: string, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const stamp = nowTimestamp();
      setState((prev) => {
        const proj = prev.projects.find((p) => p.id === projectId);
        const actorCtx = resolveActorContext(prev, {
          departmentCode: proj?.departmentCode,
          projectSupervisor: proj?.supervisor,
          studentName: proj?.studentName,
        });
        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `c-${Date.now()}`,
                      author: actorCtx.actor,
                      role: actorCtx.actorRole,
                      text: trimmed,
                      timestamp: stamp,
                    },
                  ],
                }
              : p,
          ),
          auditLogs: proj
            ? pushAuditLog(
                prev,
                {
                  ...actorCtx,
                  action: 'Comment Added',
                  summary: `Added review comment on ${proj.title}`,
                  projectId: proj.id,
                  projectCode: proj.code,
                  projectTitle: proj.title,
                  departmentCode: proj.departmentCode,
                  reasonOrNote: trimmed,
                },
                stamp,
              )
            : prev.auditLogs,
        };
      });
      showToast('Review comment posted.');
    },
    [showToast],
  );



  const updateSettings = useCallback(
    <K extends keyof PlatformSettings>(
      section: K,
      data: PlatformSettings[K],
      label: string,
    ) => {
      setState((prev) => {
        const actorCtx = resolveActorContext(prev);
        return {
          ...prev,
          settings: {
            ...prev.settings,
            [section]: data,
          },
          activities: pushActivity(prev, actorCtx.actor, 'updated settings for', label),
          auditLogs: pushAuditLog(prev, {
            ...actorCtx,
            action: 'Settings Updated',
            summary: `Saved ${label} configuration`,
            affectedEntity: label,
          }),
        };
      });
      showToast(`${label} saved.`);
    },
    [showToast],
  );

  const sendBulkEmail = useCallback(
    (input: {
      subject: string;
      audienceSummary: string;
      recipients: { name: string; email: string }[];
      rolePreviews?: { role: string; recipientEmail: string; formattedEmail: string }[];
    }) => {
      const stamp = nowTimestamp();
      setState((prev) => {
        const actorCtx = resolveActorContext(prev);
        const entry: EmailCampaignLog = {
          id: `mail-${Date.now()}`,
          subject: input.subject.trim(),
          audienceSummary: input.audienceSummary,
          recipientCount: input.recipients.length,
          sentAt: stamp,
          senderEmail: prev.settings.email.senderEmail,
          status: 'Sent',
          sampleRecipients: input.recipients.slice(0, 3).map((r) => r.email),
          rolePreviews: input.rolePreviews,
        };
        return {
          ...prev,
          emailLogs: [entry, ...prev.emailLogs],
          activities: pushActivity(
            prev,
            actorCtx.actor,
            `sent bulk email to ${input.recipients.length} recipients:`,
            entry.subject,
          ),
          auditLogs: pushAuditLog(
            prev,
            {
              ...actorCtx,
              action: 'Email Sent',
              summary: `Sent formal email "${entry.subject}" (${input.audienceSummary})`,
              recipientsNotified: input.recipients.length,
              affectedEntity: entry.subject,
            },
            stamp,
          ),
        };
      });
      showToast(
        `Bulk email "${input.subject.trim()}" sent to ${input.recipients.length} recipients.`,
      );
    },
    [showToast],
  );

  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
    showToast('All notifications marked as read.', 'info');
  }, [showToast]);

  const setActiveRolePreview = useCallback(
    (roleId: RoleId) => {
      setState((prev) => ({ ...prev, activeRolePreview: roleId }));
      showToast(`Switched workspace view to ${roleId.replace('_', ' ')} permissions.`, 'info');
    },
    [showToast],
  );

  const resetWorkspaceData = useCallback(() => {
    setState(INITIAL_BUILDX_STATE);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    showToast('Workspace reset to default institutional dataset.', 'info');
  }, [showToast]);

  const signOut = useCallback(() => {
    setState((prev) => {
      const actorCtx = resolveActorContext(prev);
      return {
        ...prev,
        activities: pushActivity(prev, actorCtx.actor, 'signed out of', 'Admin Console'),
        auditLogs: pushAuditLog(prev, {
          ...actorCtx,
          action: 'Access & Roles',
          summary: `Signed out of ${prev.settings.general.platformName} console session`,
          affectedEntity: 'Console Session',
        }),
      };
    });
    setIsSignedOut(true);
    showToast('Signed out successfully.', 'info');
  }, [showToast]);

  const resumeSession = useCallback(() => {
    setIsSignedOut(false);
    showToast('Welcome back, Surya.');
  }, [showToast]);

  const changePassword = useCallback(() => {
    const stamp = nowTimestamp();
    setState((prev) => {
      const actorCtx = resolveActorContext(prev);
      return {
        ...prev,
        passwordLastUpdated: stamp,
        activities: pushActivity(prev, actorCtx.actor, 'updated password for', 'Admin account'),
        auditLogs: pushAuditLog(
          prev,
          {
            ...actorCtx,
            action: 'Access & Roles',
            summary: `Changed account password for ${actorCtx.actor}`,
            affectedEntity: 'Account Credentials',
          },
          stamp,
        ),
      };
    });
    showToast('Password changed successfully.');
  }, [showToast]);

  const value = useMemo<BuildXContextValue>(
    () => ({
      state,
      route,
      activePageKey,
      navigate,
      showToast,
      commandPaletteOpen,
      setCommandPaletteOpen,
      docsModalOpen,
      setDocsModalOpen,
      mobileNavOpen,
      setMobileNavOpen,
      pendingCreateModal,
      setPendingCreateModal,
      addStudent,
      updateStudent,
      setStudentStatus,
      bulkUpdateStudentStatus,
      deleteStudents,
      addDepartment,
      updateDepartment,
      assignHod,
      toggleDepartmentStatus,
      addPrincipal,
      updatePrincipal,
      togglePrincipalActive,
      deletePrincipal,
      updateProjectStatus,
      addProjectComment,
      updateSettings,
      sendBulkEmail,
      markNotificationRead,
      markAllNotificationsRead,
      setActiveRolePreview,
      resetWorkspaceData,
      isSignedOut,
      signOut,
      resumeSession,
      changePassword,
    }),
    [
      state,
      route,
      activePageKey,
      navigate,
      showToast,
      commandPaletteOpen,
      docsModalOpen,
      mobileNavOpen,
      pendingCreateModal,
      addStudent,
      updateStudent,
      setStudentStatus,
      bulkUpdateStudentStatus,
      deleteStudents,
      addDepartment,
      updateDepartment,
      assignHod,
      toggleDepartmentStatus,
      addPrincipal,
      updatePrincipal,
      togglePrincipalActive,
      deletePrincipal,
      updateProjectStatus,
      addProjectComment,
      updateSettings,
      sendBulkEmail,
      markNotificationRead,
      markAllNotificationsRead,
      setActiveRolePreview,
      resetWorkspaceData,
      isSignedOut,
      signOut,
      resumeSession,
      changePassword,
    ],
  );

  return <BuildXContext.Provider value={value}>{children}</BuildXContext.Provider>;
}

export function useBuildX(): BuildXContextValue {
  const ctx = useContext(BuildXContext);
  if (!ctx) throw new Error('useBuildX must be used within BuildXProvider');
  return ctx;
}
