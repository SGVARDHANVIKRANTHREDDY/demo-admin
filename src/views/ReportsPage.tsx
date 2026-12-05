import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { useBuildX } from '../context/BuildXContext';
import { computeDashboardMetrics, formatCsv } from '../utils/analytics';
import {
  ApprovalBarChart,
  RegistrationsAreaChart,
} from '../components/charts/DashboardCharts';

export function ReportsPage() {
  const { state, showToast } = useBuildX();
  const [dateRange, setDateRange] = useState<'30d' | '6m' | '1y'>('6m');
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);

  const metrics = computeDashboardMetrics(state);

  const rangeMetrics = useMemo(() => {
    if (dateRange === '30d') return state.monthlyMetrics.slice(-2);
    return state.monthlyMetrics;
  }, [state.monthlyMetrics, dateRange]);

  const deptSummaryRows = useMemo(() => {
    return state.departments.map((d) => {
      const inCycle = state.projects.filter((p) => p.departmentCode === d.code);
      const approved = inCycle.filter((p) => p.status === 'Approved').length;
      const pct = inCycle.length > 0 ? Math.round((approved / inCycle.length) * 100) : null;
      return {
        ...d,
        inCycleCount: inCycle.length,
        approvedCount: approved,
        approvedLabel: pct === null ? '—' : `${approved} (${pct}%)`,
      };
    });
  }, [state.departments, state.projects]);

  const triggerDownload = (filename: string, csvContent: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadRegistrations = () => {
    const csv = formatCsv(
      ['Month', 'New Student Accounts'],
      rangeMetrics.map((m) => [m.month, m.registrations]),
    );
    triggerDownload('buildx-student-registrations.csv', csv);
    showToast('Downloaded student registration report.');
  };

  const downloadApprovals = () => {
    const csv = formatCsv(
      ['Month', 'Approved', 'Pending', 'Rejected'],
      rangeMetrics.map((m) => [m.month, m.approved, m.pending, m.rejected]),
    );
    triggerDownload('buildx-project-approvals.csv', csv);
    showToast('Downloaded project approval report.');
  };

  const downloadDepartmentReport = () => {
    const csv = formatCsv(
      ['Code', 'Department', 'HOD', 'Students', 'Projects', 'In Cycle', 'Approved'],
      deptSummaryRows.map((r) => [
        r.code,
        r.name,
        r.hodName ?? 'Unassigned',
        r.studentCount,
        r.projectCount,
        r.inCycleCount,
        r.approvedLabel,
      ]),
    );
    triggerDownload('buildx-department-summary.csv', csv);
    showToast('Downloaded department summary CSV.');
  };

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Reports &amp; Analytics
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Insights on enrollment, project throughput, and departmental performance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Select
              value={dateRange}
              onValueChange={(v) => v && setDateRange(v as '30d' | '6m' | '1y')}
            >
              <SelectTrigger aria-label="Date range" className="h-9 w-36 bg-white text-xs">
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
              className="gap-1.5 bg-white text-xs"
            >
              <FileText className="h-3.5 w-3.5" />
              PDF
            </Button>

            <Button type="button" onClick={downloadDepartmentReport} className="gap-1.5 text-xs">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Excel
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Summary KPIs */}
      <section
        aria-label="Summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Enrolled students</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.totalStudentsDisplay.toLocaleString('en-US')}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">+14.8%</span> vs last period
            </p>
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Projects submitted</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.totalProjectsDisplay}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">+11.6%</span> vs last period
            </p>
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Approval rate</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {metrics.approvalRatePercent}%
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">+5.0%</span> of decided projects
            </p>
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Avg. review time</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
              2.8 days
            </p>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">-0.8d</span> faster than last period
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Two interactive report cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-slate-900">
                Student registration report
              </CardTitle>
              <CardDescription className="text-xs">New student accounts per month</CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Download registration data"
              onClick={downloadRegistrations}
              className="gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
          </CardHeader>
          <CardContent>
            <RegistrationsAreaChart data={rangeMetrics} />
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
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
              onClick={downloadApprovals}
              className="gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
          </CardHeader>
          <CardContent>
            <ApprovalBarChart data={rangeMetrics} />
          </CardContent>
        </Card>
      </div>

      {/* Department-wise report banner */}
      <Card className="shadow-none">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Department-wise report</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Students and projects by active department
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={downloadDepartmentReport}
            className="gap-1.5 self-start text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </Button>
        </CardContent>
      </Card>

      {/* Department Summary Table */}
      <Card className="overflow-hidden py-0 shadow-none">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Department summary</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Project outcomes from the current review cycle
          </p>
        </div>

        <Table className="text-xs">
          <TableHeader>
            <TableRow className="bg-slate-50/80 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:bg-slate-50/80">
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
              <TableRow key={row.id}>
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
                <TableCell className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                  {row.approvedLabel}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* PDF Report Summary Dialog */}
      <Dialog open={pdfPreviewOpen} onOpenChange={setPdfPreviewOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {state.settings.general.platformName} Executive Analytics Summary
            </DialogTitle>
            <DialogDescription>
              Academic Year {state.settings.general.academicYear} · Generated{' '}
              {new Date().toLocaleDateString()}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-slate-500">Enrolled</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.totalStudentsDisplay.toLocaleString('en-US')}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-slate-500">Projects</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.totalProjectsDisplay}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-slate-500">Approval rate</p>
                <p className="mt-1 font-display text-lg font-bold text-slate-900 tabular-nums">
                  {metrics.approvalRatePercent}%
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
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
            <Button type="button" variant="outline" onClick={() => setPdfPreviewOpen(false)}>
              Close
            </Button>
            <Button type="button" onClick={() => window.print()}>
              Print / Save PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

