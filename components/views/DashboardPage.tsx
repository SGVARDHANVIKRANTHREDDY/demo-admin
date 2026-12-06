'use client';

import React, { useSyncExternalStore } from 'react';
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
import { Progress } from '@/components/ui/input-primitives';
import { useBuildX } from '@/context/BuildXContext';
import { computeDashboardMetrics, formatDisplayDate } from '@/lib/analytics';

import {
  ApprovalBarChart,
  PipelineDonutChart,
  RegistrationsAreaChart,
} from '@/components/charts/DashboardCharts';

import { AvatarMonogram, StatusTag } from '@/components/common/UiPrimitives';

const emptySubscribe = () => () => {};

const getTodaySnapshot = () =>
  new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

const getServerTodaySnapshot = () => '';

export function DashboardPage() {
  const { state, navigate, setPendingCreateModal } = useBuildX();

  const metrics = computeDashboardMetrics(state);

  const todayDisplay = useSyncExternalStore(
    emptySubscribe,
    getTodaySnapshot,
    getServerTodaySnapshot,
  );

  const kpiCards = [
    {
      label: 'Total Students',
      value: metrics.totalStudentsDisplay.toLocaleString('en-US'),
      delta: '+8.2%',
      deltaText: 'vs last semester',
      deltaTone: 'text-emerald-700 bg-emerald-50 border border-emerald-200',
      icon: GraduationCap,
    },
    {
      label: 'Total Departments',
      value: String(metrics.totalDepartments),
      delta: null,
      deltaText: `${metrics.activeDepartments} active`,
      deltaTone: '',
      icon: Building2,
    },
    {
      label: 'Total HODs',
      value: String(metrics.assignedHods),
      delta: null,
      deltaText:
        metrics.vacantHods === 0
          ? 'All departments assigned'
          : `${metrics.vacantHods} ${
              metrics.vacantHods === 1 ? 'vacancy' : 'vacancies'
            }`,
      deltaTone: '',
      icon: Users,
    },
    {
      label: 'Principals',
      value: String(metrics.totalPrincipals),
      delta: null,
      deltaText: `across ${metrics.institutionsCovered} institutions`,
      deltaTone: '',
      icon: UserCheck,
    },
    {
      label: 'Total Projects',
      value: String(metrics.totalProjectsDisplay),
      delta: '+11.6%',
      deltaText: 'this month',
      deltaTone: 'text-emerald-700 bg-emerald-50 border border-emerald-200',
      icon: FolderKanban,
    },
    {
      label: 'Pending Approvals',
      value: String(metrics.pendingApprovals),
      delta: metrics.pendingApprovals > 0 ? 'Active queue' : 'All clear',
      deltaText: 'awaiting review',
      deltaTone:
        metrics.pendingApprovals > 0
          ? 'text-amber-800 bg-amber-50 border border-amber-200'
          : 'text-emerald-700 bg-emerald-50 border border-emerald-200',
      icon: Hourglass,
    },
  ];

  const recentStudents = state.students.slice(0, 6);
  const topDepartments = state.departments;
  const maxDeptProjects = Math.max(
    1,
    ...topDepartments.map((d) => d.projectCount),
  );

  return (
    <div className="space-y-6">
      {/* Welcome Banner — Google Cobalt Blue Palette */}
      <Card className="bx-page-banner overflow-hidden border shadow-none">
        <CardContent className="flex flex-col gap-5 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <p className="min-h-4 text-xs font-medium text-[var(--bx-accent-soft-text)]">
              Institutional overview{todayDisplay ? ` · ${todayDisplay}` : ''}
            </p>

            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
              Good morning, Surya
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              <span className="font-semibold text-[var(--bx-accent-soft-text)] tabular-nums">
                {metrics.pendingApprovals}
              </span>{' '}
              projects are awaiting review and{' '}
              <span className="font-semibold text-slate-900 tabular-nums">
                {metrics.latestMonthlyRegistrations}
              </span>{' '}
              student accounts were registered in the current cycle across{' '}
              {state.settings.general.platformName}.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 lg:max-w-md lg:justify-end">
            <Button
              type="button"
              onClick={() => navigate('/projects')}
              className="bx-accent-btn gap-1.5 text-xs"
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
              className="bx-accent-outline-btn gap-1.5 text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add student
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Key Statistics */}
      <section
        aria-label="Key statistics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        {kpiCards.map((card) => {
          const Icon = card.icon;

          return (
            <Card
              key={card.label}
              className="border-slate-200 shadow-none transition-colors duration-150 hover:border-[var(--bx-accent-border)]"
            >
              <CardContent className="flex items-start justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {card.label}
                  </p>

                  <p className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {card.value}
                  </p>

                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                    {card.delta && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${card.deltaTone}`}
                      >
                        {card.delta}
                      </span>
                    )}

                    <span>{card.deltaText}</span>
                  </div>
                </div>

                <span
                  className="bx-accent-icon inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                  aria-hidden="true"
                >
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Project Analytics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="border-slate-200 shadow-none lg:col-span-2">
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
              className="bx-accent-outline-btn text-xs"
            >
              Full report
            </Button>
          </CardHeader>

          <CardContent>
            <ApprovalBarChart data={state.monthlyMetrics} />
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none">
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

      {/* Registrations and Activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="border-slate-200 shadow-none lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-900">
              Student registrations
            </CardTitle>

            <CardDescription className="text-xs">
              New accounts per month, academic year{' '}
              {state.settings.general.academicYear}
            </CardDescription>
          </CardHeader>

          <CardContent>
            <RegistrationsAreaChart data={state.monthlyMetrics} />
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none">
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
                <li
                  key={act.id}
                  className="py-2.5 first:pt-0 last:pb-0"
                >
                  <p className="text-xs leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">
                      {act.actor}
                    </span>{' '}
                    {act.action}{' '}
                    <span className="font-medium text-slate-900">
                      {act.target}
                    </span>
                  </p>

                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {act.timeLabel}
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Recent Students and Department Performance */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="border-slate-200 shadow-none">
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
              className="h-auto p-0 text-xs text-[var(--bx-accent-soft-text)]"
            >
              View all
            </Button>
          </CardHeader>

          <CardContent>
            <ul className="divide-y divide-slate-100">
              {recentStudents.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarMonogram
                      name={s.name}
                      size="sm"
                      tone="slate"
                    />

                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {s.name}
                      </p>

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

        <Card className="border-slate-200 shadow-none">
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
                const pct = Math.round(
                  (dept.projectCount / maxDeptProjects) * 100,
                );

                return (
                  <li key={dept.id}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        {dept.code}
                      </span>

                      <span className="text-slate-500 tabular-nums">
                        {dept.projectCount} projects · {dept.studentCount} students
                      </span>
                    </div>

                    <Progress value={pct} />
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