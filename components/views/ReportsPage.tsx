
'use client';

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useBuildX } from '@/context/BuildXContext';
import { computeDashboardMetrics } from '@/lib/analytics';
import {
  ApprovalBarChart,
  RegistrationsAreaChart,
} from '@/components/charts/DashboardCharts';

const emptySubscribe = () => () => {};
const getClientDateSnapshot = () => new Date().toLocaleDateString();
const getServerDateSnapshot = () => '';

export function ReportsPage() {
  const { state, showToast } = useBuildX();
  const [dateRange, setDateRange] = useState<'30d' | '6m' | '1y'>('6m');
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);

  const generatedDate = useSyncExternalStore(
    emptySubscribe,
    getClientDateSnapshot,
    getServerDateSnapshot,
  );

  const metrics = computeDashboardMetrics(state);

  const rangeMetrics = useMemo(() => {
    if (dateRange === '30d') return state.monthlyMetrics.slice(-2);
    return state.monthlyMetrics;
  }, [state.monthlyMetrics, dateRange]);

  const deptSummaryRows = useMemo(() => {
    return state.departments.map((d) => {
      const inCycle = state.projects.filter((p) => p.departmentCode === d.code);
      const approved = inCycle.filter((p) => p.status === 'Approved').length;
      const pct = inCycle.length > 0
        ? Math.round((approved / inCycle.length) * 100)
        : null;

      return {
        ...d,
        inCycleCount: inCycle.length,
        approvedCount: approved,
        approvedLabel: pct === null ? '—' : `${approved} (${pct}%)`,
      };
    });
  }, [state.departments, state.projects]);

  const triggerServerExport = (
    type: 'registrations' | 'approvals' | 'departments',
    toastMsg: string,
  ) => {
    const a = document.createElement('a');
    a.href = `/api/reports/export?type=${type}&range=${dateRange}`;
    a.download = `buildx-${type}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(toastMsg);
  };

  return (
    <div className="space-y-6 [--report-accent:#0891b2] [--report-accent-dark:#0e7490]">
      {/* REPORT HEADER */}

      <Card className="overflow-hidden border-cyan-200 bg-gradient-to-r from-cyan-50 via-white to-white shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan-200 bg-cyan-100 px-2.5 py-1 text-[11px] font-semibold text-cyan-800">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />
              INSIGHTS & PERFORMANCE
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Reports &amp; Analytics
            </h1>

            <p className="mt-1 text-sm text-slate-600">
              Institutional insights, department outcomes, and downloadable reports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              value={dateRange}
              onValueChange={(v) => v && setDateRange(v as '30d' | '6m' | '1y')}
            >
              <SelectTrigger
                aria-label="Report date range"
                className="h-9 w-40 border-cyan-200 bg-white text-xs"
              >
                <SelectValue>
                  {dateRange === '30d'
                    ? 'Last 30 days'
                    : dateRange === '6m'
                      ? 'Last 6 months'
                      : 'Academic year'}
                </SelectValue>
              </SelectTrigger>

              <SelectContent>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="6m">Last 6 months</SelectItem>
                <SelectItem value="1y">Academic year</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              onClick={() => setPdfPreviewOpen(true)}
              className="gap-1.5 border-cyan-200 bg-white text-xs text-cyan-800 hover:bg-cyan-50"
            >
              <FileText className="h-3.5 w-3.5" />
              PDF
            </Button>

            <Button
              type="button"
              onClick={() =>
                triggerServerExport(
                  'departments',
                  'Downloaded department performance report.',
                )
              }
              className="gap-1.5 bg-cyan-700 text-xs text-white hover:bg-cyan-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Excel
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* SUMMARY CARDS */}

      <section
        aria-label="Summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card className="border-slate-200 shadow-none transition-all hover:border-cyan-200 hover:shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Enrolled students</p>
              <span className="rounded-lg bg-cyan-50 p-2 text-cyan-700">
                <FileText className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.totalStudentsDisplay.toLocaleString('en-US')}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">+14.8%</span> vs last period
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none transition-all hover:border-cyan-200 hover:shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Projects submitted</p>
              <span className="rounded-lg bg-cyan-50 p-2 text-cyan-700">
                <FileSpreadsheet className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.totalProjectsDisplay}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">+11.6%</span> vs last period
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none transition-all hover:border-cyan-200 hover:shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Approval rate</p>
              <span className="rounded-lg bg-cyan-50 p-2 text-cyan-700">
                <Download className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.approvalRatePercent}%
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">+5.0%</span> of decided projects
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none transition-all hover:border-cyan-200 hover:shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Avg. review time</p>
              <span className="rounded-lg bg-cyan-50 p-2 text-cyan-700">
                <FileText className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
              2.8 days
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">-0.8d</span> faster than last period
            </p>
          </CardContent>
        </Card>
      </section>

      {/* CHARTS */}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden border-slate-200 shadow-none">
          <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-cyan-100 bg-cyan-50/30 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-900">
                Student registration report
              </CardTitle>
              <CardDescription className="text-xs">
                New student accounts per month
              </CardDescription>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Download registration data"
              onClick={() =>
                triggerServerExport(
                  'registrations',
                  'Downloaded student registration report.',
                )
              }
              className="gap-1.5 border-cyan-200 text-xs text-cyan-800 hover:bg-cyan-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
          </CardHeader>

          <CardContent className="pt-5">
            <RegistrationsAreaChart data={rangeMetrics} />
          </CardContent>
        </Card>

        <Card className="overflow-hidden border-slate-200 shadow-none">
          <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-cyan-100 bg-cyan-50/30 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-900">
                Project approval report
              </CardTitle>
              <CardDescription className="text-xs">
                Approved, pending, and rejected per month
              </CardDescription>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Download approval data"
              onClick={() =>
                triggerServerExport(
                  'approvals',
                  'Downloaded project approval report.',
                )
              }
              className="gap-1.5 border-cyan-200 text-xs text-cyan-800 hover:bg-cyan-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
          </CardHeader>

          <CardContent className="pt-5">
            <ApprovalBarChart data={rangeMetrics} />
          </CardContent>
        </Card>
      </div>

      {/* DEPARTMENT REPORT */}

      <Card className="overflow-hidden border-cyan-100 shadow-none">
        <CardContent className="flex flex-col gap-3 bg-gradient-to-r from-cyan-50/70 to-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Department-wise report
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Students and projects by active department
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() =>
              triggerServerExport(
                'departments',
                'Downloaded department performance report.',
              )
            }
            className="gap-1.5 self-start border-cyan-200 text-xs text-cyan-800 hover:bg-cyan-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </Button>
        </CardContent>
      </Card>

      {/* DEPARTMENT SUMMARY TABLE */}

      <Card className="overflow-hidden border-cyan-100 py-0 shadow-none">
        <div className="border-b border-cyan-100 bg-cyan-50/40 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Department summary
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Project outcomes from the current review cycle
          </p>
        </div>

        <Table className="text-xs">
          <TableHeader>
            <TableRow className="bg-cyan-50/60 text-xs font-semibold text-slate-600 hover:bg-cyan-50/60">
              <TableHead className="px-4">Department</TableHead>
              <TableHead className="px-4">HOD</TableHead>
              <TableHead className="px-4 text-right">Students</TableHead>
              <TableHead className="px-4 text-right">Projects</TableHead>
              <TableHead className="px-4 text-right">In cycle</TableHead>
              <TableHead className="px-4 text-right">Approved</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {deptSummaryRows.map((row) => (
              <TableRow
                key={row.id}
                className="transition-colors hover:bg-cyan-50/40"
              >
                <TableCell className="px-4 py-3 font-semibold text-slate-900">
                  {row.name}
                </TableCell>
                <TableCell className="px-4 py-3 text-slate-600">
                  {row.hodName ?? 'Unassigned'}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                  {row.studentCount}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                  {row.projectCount}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                  {row.inCycleCount}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono font-semibold text-cyan-800 tabular-nums">
                  {row.approvedLabel}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* PDF PREVIEW */}

      <Dialog open={pdfPreviewOpen} onOpenChange={setPdfPreviewOpen}>
        <DialogContent className="border-cyan-100 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {state.settings.general.platformName} Executive Analytics Summary
            </DialogTitle>
            <DialogDescription>
              Academic Year {state.settings.general.academicYear}
              {generatedDate ? ` · Generated ${generatedDate}` : ''}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 p-3">
                <p className="text-slate-500">Enrolled</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.totalStudentsDisplay.toLocaleString('en-US')}
                </p>
              </div>

              <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 p-3">
                <p className="text-slate-500">Projects</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.totalProjectsDisplay}
                </p>
              </div>

              <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 p-3">
                <p className="text-slate-500">Approval rate</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.approvalRatePercent}%
                </p>
              </div>

              <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 p-3">
                <p className="text-slate-500">Pending</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.pendingApprovals}
                </p>
              </div>
            </div>

            <p className="text-slate-600">
              This institutional report summarizes enrollment, departmental project output, and
              current-cycle approval outcomes across {state.departments.length} departments.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPdfPreviewOpen(false)}
            >
              Close
            </Button>

            <Button
              type="button"
              onClick={() => {
                window.print();
                setPdfPreviewOpen(false);
              }}
              className="bg-cyan-700 text-white hover:bg-cyan-800"
            >
              Print / Save PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
