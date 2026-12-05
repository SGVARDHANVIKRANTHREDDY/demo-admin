import React from 'react';
import {
  Building2,
  FileCheck2,
  FolderKanban,
  GraduationCap,
  Hourglass,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useBuildX } from '../context/BuildXContext';
import { computeDashboardMetrics, formatDisplayDate } from '../utils/analytics';
import {
  ApprovalBarChart,
  PipelineDonutChart,
  RegistrationsAreaChart,
} from '../components/charts/DashboardCharts';
import { AvatarMonogram, StatusTag } from '../components/common/UiPrimitives';

export function DashboardPage() {
  const { state, navigate, setPendingCreateModal } = useBuildX();
  const metrics = computeDashboardMetrics(state);

  const todayDisplay = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const kpiCards = [
    {
      label: 'Total Students',
      value: metrics.totalStudentsDisplay.toLocaleString('en-US'),
      delta: '+14.8%',
      deltaText: 'vs last semester',
      deltaTone: 'text-emerald-800 bg-emerald-50 border border-emerald-200',
      icon: GraduationCap,
      iconTone: 'bg-blue-50 text-blue-700 border border-blue-200/80',
    },
    {
      label: 'Departments',
      value: String(metrics.totalDepartments),
      delta: null,
      deltaText: `${metrics.activeDepartments} active`,
      deltaTone: '',
      icon: Building2,
      iconTone: 'bg-teal-50 text-teal-700 border border-teal-200/80',
    },
    {
      label: 'Total HODs',
      value: String(metrics.assignedHods),
      delta: null,
      deltaText:
        metrics.vacantHods === 0
          ? 'All departments assigned'
          : `${metrics.vacantHods} ${metrics.vacantHods === 1 ? 'vacancy' : 'vacancies'}`,
      deltaTone: '',
      icon: Users,
      iconTone: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    },
    {
      label: 'Principals',
      value: String(metrics.totalPrincipals),
      delta: null,
      deltaText: `across ${metrics.totalPrincipals} institutions`,
      deltaTone: '',
      icon: UserCheck,
      iconTone: 'bg-violet-50 text-violet-700 border border-violet-200/80',
    },
    {
      label: 'Total Projects',
      value: String(metrics.totalProjectsDisplay),
      delta: '+11.6%',
      deltaText: 'this month',
      deltaTone: 'text-emerald-800 bg-emerald-50 border border-emerald-200',
      icon: FolderKanban,
      iconTone: 'bg-indigo-50 text-indigo-700 border border-indigo-200/80',
    },
    {
      label: 'Pending Approvals',
      value: String(metrics.pendingApprovals),
      delta: '+3',
      deltaText: 'since yesterday',
      deltaTone: 'text-amber-800 bg-amber-50 border border-amber-200',
      icon: Hourglass,
      iconTone: 'bg-amber-50 text-amber-700 border border-amber-200/80',
    },
  ];

  const recentStudents = state.students.slice(0, 6);
  const topDepartments = state.departments;
  const maxDeptProjects = Math.max(1, ...topDepartments.map((d) => d.projectCount));

  return (
    <div className="space-y-6">
      {/* Google-Engineered Clean Workspace Welcome Summary */}
      <Card
        aria-label="Welcome summary"
        className="bx-page-banner border shadow-none"
      >
        <CardContent className="flex flex-col gap-5 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <p className="text-xs font-semibold text-[var(--bx-accent-soft-text)]">
              {todayDisplay}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
              Good morning, Surya
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-900 tabular-nums">
                {metrics.pendingApprovals}
              </span>{' '}
              projects are awaiting review and{' '}
              <span className="font-semibold text-slate-900 tabular-nums">38</span> students
              registered today across {state.settings.general.platformName}.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 lg:max-w-md lg:justify-end">
            <Button
              type="button"
              onClick={() => navigate('/projects')}
              className="gap-1.5 text-xs"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              Review projects
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPendingCreateModal('student');
                navigate('/students');
              }}
              className="gap-1.5 bg-white text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add student
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 6 Key Statistics */}
      <section
        aria-label="Key statistics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label} className="shadow-none">
              <CardContent className="flex items-start justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">{card.label}</p>
                  <p className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {card.value}
                  </p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                    {card.delta && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${card.deltaTone}`}
                      >
                        {card.delta}
                      </span>
                    )}
                    <span>{card.deltaText}</span>
                  </div>
                </div>
                <span
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.iconTone}`}
                  aria-hidden="true"
                >
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Project approval statistics + Current pipeline */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="shadow-none lg:col-span-2">
          <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-900">
                Project approval statistics
              </CardTitle>
              <CardDescription className="text-xs">
                Monthly decisions over the last 6 months
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate('/reports')}
              className="text-xs"
            >
              Full report
            </Button>
          </CardHeader>
          <CardContent>
            <ApprovalBarChart data={state.monthlyMetrics} />
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Current pipeline
            </CardTitle>
            <CardDescription className="text-xs tabular-nums">
              {state.projects.length} projects in review cycle
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PipelineDonutChart pipeline={metrics.pipeline} />
          </CardContent>
        </Card>
      </div>

      {/* Student registrations + Recent activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="shadow-none lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Student registrations
            </CardTitle>
            <CardDescription className="text-xs">
              New accounts per month, academic year {state.settings.general.academicYear}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RegistrationsAreaChart data={state.monthlyMetrics} />
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Recent activity
            </CardTitle>
            <CardDescription className="text-xs">
              Latest actions across the platform
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-slate-100">
              {state.activities.slice(0, 5).map((act) => (
                <li key={act.id} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">{act.actor}</span> {act.action}{' '}
                    <span className="font-medium text-slate-900">{act.target}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{act.timeLabel}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Recent student registrations + Department performance */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-center justify-between gap-4 pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-900">
                Recent student registrations
              </CardTitle>
              <CardDescription className="text-xs">
                Newest accounts awaiting onboarding
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => navigate('/students')}
              className="h-auto p-0 text-xs"
            >
              View all
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-slate-100">
              {recentStudents.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarMonogram name={s.name} size="sm" tone="slate" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">{s.name}</p>
                      <p className="truncate font-mono text-[11px] text-slate-500 tabular-nums">
                        {s.studentId} · {s.departmentCode} · Year {s.year}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="hidden text-[11px] text-slate-400 tabular-nums sm:inline">
                      {formatDisplayDate(s.joinedDate)}
                    </span>
                    <StatusTag status={s.status} />
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Department performance
            </CardTitle>
            <CardDescription className="text-xs">
              Projects submitted per department
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-4">
              {topDepartments.map((dept) => {
                const pct = Math.round((dept.projectCount / maxDeptProjects) * 100);
                return (
                  <li key={dept.id}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">{dept.code}</span>
                      <span className="text-slate-500 tabular-nums">
                        {dept.projectCount} projects · {dept.studentCount} students
                      </span>
                    </div>
                    <Progress
                      value={pct}
                      aria-label={`${dept.name} project share`}
                      className="*:data-[slot=progress-track]:h-2"
                    />
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

