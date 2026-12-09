'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  Eye,
  FileEdit,
  Handshake,
  ImagePlus,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input-primitives';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState, StatusTag } from '@/components/common/UiPrimitives';
import { EventBannerImage } from '@/components/events/EventBannerImage';
import { EventDetailDialog } from '@/components/events/EventDetailDialog';
import { EventFormDialog } from '@/components/events/EventFormDialog';
import { EventScheduleDialog } from '@/components/events/EventScheduleDialog';
import { useBuildX } from '@/context/BuildXContext';
import {
  computeEventMetrics,
  filterCampusEvents,
  formatEventScheduleRange,
  getCampusEventLifecycle,
} from '@/lib/analytics';
import type { CampusEvent, CampusEventStatus } from '@/types/buildx';

export function EventsPage() {
  const { state, updateEvent, deleteEvent, uploadEventBanner } = useBuildX();
  const events = useMemo(() => state.events ?? [], [state.events]);

  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CampusEventStatus>('all');
  const [clubFilter, setClubFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [formDefaultStatus, setFormDefaultStatus] =
    useState<CampusEventStatus>('Published');
  const [editingEvent, setEditingEvent] = useState<CampusEvent | null>(null);
  const [detailEventId, setDetailEventId] = useState<string | null>(null);
  const [scheduleEventId, setScheduleEventId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CampusEvent | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [uploadingCardId, setUploadingCardId] = useState<string | null>(null);
  const cardFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const metrics = useMemo(() => computeEventMetrics(events), [events]);

  const deptCounts = useMemo(() => {
    const map: Record<string, number> = { all: events.length };
    for (const d of state.departments) {
      map[d.code] = 0;
    }
    for (const evt of events) {
      map[evt.departmentCode] = (map[evt.departmentCode] ?? 0) + 1;
    }
    return map;
  }, [events, state.departments]);

  const allClubs = useMemo(() => {
    const set = new Set<string>();
    for (const evt of events) {
      if (evt.hostingClub.trim()) set.add(evt.hostingClub.trim());
      for (const c of evt.collaboratingClubs) {
        if (c.trim()) set.add(c.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [events]);

  const filtered = useMemo(
    () =>
      filterCampusEvents(events, {
        departmentCode: deptFilter,
        status: statusFilter,
        club: clubFilter,
        query,
      }),
    [events, deptFilter, statusFilter, clubFilter, query],
  );

  const detailEvent = useMemo(
    () => (detailEventId ? events.find((e) => e.id === detailEventId) ?? null : null),
    [events, detailEventId],
  );

  const scheduleEvent = useMemo(
    () => (scheduleEventId ? events.find((e) => e.id === scheduleEventId) ?? null : null),
    [events, scheduleEventId],
  );

  const handleOpenCreate = (defaultStatus: CampusEventStatus = 'Published') => {
    setEditingEvent(null);
    setFormDefaultStatus(defaultStatus);
    setFormOpen(true);
  };

  const handleOpenEdit = (evt: CampusEvent) => {
    setEditingEvent(evt);
    setFormDefaultStatus(evt.status);
    setFormOpen(true);
  };

  const handleQuickBannerUpload = async (
    eventId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCardId(eventId);
    await uploadEventBanner(file, eventId);
    setUploadingCardId(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const ok = await deleteEvent(deleteTarget.id);
    setDeleting(false);
    if (ok) {
      if (detailEventId === deleteTarget.id) setDetailEventId(null);
      if (scheduleEventId === deleteTarget.id) setScheduleEventId(null);
      setDeleteTarget(null);
    }
  };

  const resetFilters = () => {
    setDeptFilter('all');
    setStatusFilter('all');
    setClubFilter('all');
    setQuery('');
  };

  const kpiCards = [
    {
      title: 'Total Events',
      value: metrics.total,
      subtitle: `${metrics.departmentsCovered} departments represented`,
      icon: CalendarRange,
      iconClass: 'bx-accent-icon border',
    },
    {
      title: 'Published Events',
      value: metrics.published,
      subtitle: `${metrics.upcomingOrOngoing} upcoming or active`,
      icon: CalendarCheck2,
      iconClass: 'border border-emerald-200 bg-emerald-50 text-emerald-700',
    },
    {
      title: 'Draft Events',
      value: metrics.drafts,
      subtitle: 'Pending review & schedule',
      icon: FileEdit,
      iconClass: 'border border-amber-200 bg-amber-50 text-amber-700',
    },
    {
      title: 'Inter-Club Collaborations',
      value: metrics.collaborativeEvents,
      subtitle: `${metrics.participatingClubs} participating campus clubs`,
      icon: Handshake,
      iconClass: 'bx-accent-icon border',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Hero Banner */}
      <Card className="bx-page-banner overflow-hidden border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Event Management
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Coordinate club-hosted events, inter-club collaborations, department schedules,
              facilitators, and promotional banners.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenCreate('Draft')}
              className="bx-accent-outline-btn gap-1.5 text-xs whitespace-nowrap"
            >
              <FileEdit className="h-3.5 w-3.5" />
              New Draft
            </Button>
            <Button
              type="button"
              onClick={() => handleOpenCreate('Published')}
              className="bx-accent-btn gap-1.5 text-xs whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Create Event
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Metrics Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.title} className="border-slate-200 bg-white shadow-none">
              <CardContent className="flex items-start justify-between gap-3 px-5 py-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">{card.title}</p>
                  <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {card.value}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{card.subtitle}</p>
                </div>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.iconClass}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Department-Wise Filter & Search Toolbar */}
      <Card className="border-slate-200 bg-white shadow-none">
        <CardContent className="space-y-4 p-4 sm:p-5">
          {/* Department-wise Filter Strip */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Filter by Department
            </p>
            <div
              role="group"
              aria-label="Filter events by department"
              className="flex flex-wrap gap-1.5"
            >
              <button
                type="button"
                onClick={() => setDeptFilter('all')}
                aria-pressed={deptFilter === 'all'}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  deptFilter === 'all'
                    ? 'bx-accent-btn border-transparent'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                All Departments ({deptCounts.all ?? 0})
              </button>
              {state.departments.map((dept) => {
                const selected = deptFilter === dept.code;
                const count = deptCounts[dept.code] ?? 0;
                return (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => setDeptFilter(dept.code)}
                    aria-pressed={selected}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      selected
                        ? 'bx-accent-btn border-transparent'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {dept.code} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Status Tabs + Club Filter + Search */}
          <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
            <Tabs
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as 'all' | CampusEventStatus)}
            >
              <TabsList className="h-9 bg-slate-100/80 p-1">
                <TabsTrigger value="all" className="text-xs tabular-nums">
                  All ({metrics.total})
                </TabsTrigger>
                <TabsTrigger value="Published" className="text-xs tabular-nums">
                  Published ({metrics.published})
                </TabsTrigger>
                <TabsTrigger value="Draft" className="text-xs tabular-nums">
                  Drafts ({metrics.drafts})
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center lg:max-w-xl">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search events, clubs, venues, facilitators..."
                  aria-label="Search events"
                  className="pl-9"
                />
              </div>

              <Select
                value={clubFilter}
                onValueChange={(v) => {
                  if (v) setClubFilter(v);
                }}
              >
                <SelectTrigger className="h-9 w-full text-xs sm:w-56" aria-label="Filter by club">
                  <SelectValue>
                    {clubFilter === 'all' ? 'All Participating Clubs' : clubFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Participating Clubs</SelectItem>
                  {allClubs.map((club) => (
                    <SelectItem key={club} value={club}>
                      {club}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Event Cards Grid */}
      {filtered.length === 0 ? (
        <Card className="border-slate-200 bg-white shadow-none">
          <CardContent className="p-0">
            <EmptyState
              title="No matching campus events"
              description={
                events.length === 0
                  ? 'Create your first collaborative campus event or save a draft to get started.'
                  : 'Try switching department, club, or status filters to inspect other events.'
              }
              actionLabel={
                deptFilter !== 'all' || statusFilter !== 'all' || clubFilter !== 'all' || query
                  ? 'Reset Filters'
                  : 'Create Event'
              }
              onAction={
                deptFilter !== 'all' || statusFilter !== 'all' || clubFilter !== 'all' || query
                  ? resetFilters
                  : () => handleOpenCreate('Published')
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {filtered.map((evt, idx) => {
            const lifecycle = getCampusEventLifecycle(evt);
            const isUploading = uploadingCardId === evt.id;

            return (
              <Card
                key={evt.id}
                className="group flex flex-col overflow-hidden border-slate-200 bg-white shadow-none transition-colors hover:border-[var(--bx-accent-border)]"
              >
                {/* Event Banner */}
                <EventBannerImage
                  bannerImageUrl={evt.bannerImageUrl}
                  title={evt.title}
                  hostingClub={evt.hostingClub}
                  departmentCode={evt.departmentCode}
                  priority={idx < 2}
                />

                <CardContent className="flex flex-1 flex-col justify-between gap-4 p-5">
                  <div className="space-y-3.5">
                    {/* Top Meta Row & Menu */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusTag status={evt.status} />
                          {evt.status === 'Published' && (
                            <StatusTag status={lifecycle} />
                          )}
                          <span className="text-xs font-medium text-slate-500">
                            {evt.departmentCode} · {evt.category}
                          </span>
                        </div>
                        <h2 className="font-display text-lg font-bold leading-snug text-slate-900">
                          <button
                            type="button"
                            onClick={() => setDetailEventId(evt.id)}
                            className="text-left transition-colors hover:text-[var(--bx-accent)] cursor-pointer"
                          >
                            {evt.title}
                          </button>
                        </h2>
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Actions for ${evt.title}`}
                              className="shrink-0 text-slate-500"
                            />
                          }
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem onClick={() => setDetailEventId(evt.id)}>
                            <Eye className="mr-2 h-3.5 w-3.5 text-slate-400" />
                            View Event Details
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleOpenEdit(evt)}>
                            <Pencil className="mr-2 h-3.5 w-3.5 text-slate-400" />
                            Edit Event
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setScheduleEventId(evt.id)}>
                            <CalendarClock className="mr-2 h-3.5 w-3.5 text-slate-400" />
                            Adjust Start &amp; End Time
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => cardFileInputRefs.current[evt.id]?.click()}
                          >
                            <ImagePlus className="mr-2 h-3.5 w-3.5 text-slate-400" />
                            {evt.bannerImageUrl ? 'Replace Banner Image' : 'Upload Banner Image'}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              updateEvent(
                                evt.id,
                                { status: evt.status === 'Draft' ? 'Published' : 'Draft' },
                                evt.status === 'Draft'
                                  ? `Published "${evt.title}".`
                                  : `Moved "${evt.title}" to Drafts.`,
                              )
                            }
                          >
                            <CheckCircle2 className="mr-2 h-3.5 w-3.5 text-slate-400" />
                            {evt.status === 'Draft' ? 'Publish Draft' : 'Move to Draft'}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setDeleteTarget(evt)}
                          >
                            <Trash2 className="mr-2 h-3.5 w-3.5" />
                            Delete {evt.status === 'Draft' ? 'Draft' : 'Event'}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {evt.description && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {evt.description}
                      </p>
                    )}

                    {/* Club Host & Collaboration Details */}
                    <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs">
                      <div className="flex items-start gap-2">
                        <Handshake className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--bx-accent)]" />
                        <div className="min-w-0">
                          <p className="text-slate-900">
                            <span className="text-slate-500">Host club: </span>
                            <span className="font-semibold">{evt.hostingClub}</span>
                          </p>
                          {evt.collaboratingClubs.length > 0 && (
                            <p className="mt-0.5 text-slate-600">
                              <span className="text-slate-500">In collaboration with: </span>
                              {evt.collaboratingClubs.join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-slate-600">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-800 tabular-nums">
                          <CalendarClock className="h-3.5 w-3.5 text-[var(--bx-accent)]" />
                          {formatEventScheduleRange(evt.startAt, evt.endAt)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {evt.venue}
                        </span>
                      </div>
                    </div>

                    {/* Facilitators Summary */}
                    <div className="flex items-start gap-2 text-xs text-slate-600">
                      <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <p className="leading-relaxed">
                        <span className="font-medium text-slate-700">Facilitators: </span>
                        {evt.facilitators.length > 0
                          ? evt.facilitators
                              .slice(0, 2)
                              .map((f) => `${f.name} (${f.role}, ${f.departmentCode})`)
                              .join(' · ') +
                            (evt.facilitators.length > 2
                              ? ` · +${evt.facilitators.length - 2} more`
                              : '')
                          : 'Unassigned'}
                      </p>
                    </div>
                  </div>

                  {/* Card Actions Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <input
                      ref={(el) => {
                        cardFileInputRefs.current[evt.id] = el;
                      }}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => handleQuickBannerUpload(evt.id, e)}
                      className="hidden"
                      aria-label={`Upload banner image for ${evt.title}`}
                    />

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isUploading}
                        onClick={() => cardFileInputRefs.current[evt.id]?.click()}
                        className="bx-accent-outline-btn h-8 gap-1.5 text-xs whitespace-nowrap"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {isUploading
                          ? 'Uploading…'
                          : evt.bannerImageUrl
                            ? 'Change Banner'
                            : 'Upload Banner'}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setScheduleEventId(evt.id)}
                        className="h-8 gap-1.5 text-xs whitespace-nowrap"
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-slate-500" />
                        Adjust Time
                      </Button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {evt.status === 'Draft' && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            updateEvent(
                              evt.id,
                              { status: 'Published' },
                              `Published "${evt.title}".`,
                            )
                          }
                          className="bx-accent-btn h-8 gap-1 text-xs whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Publish
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setDetailEventId(evt.id)}
                        className="h-8 text-xs text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        Details
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleteTarget(evt)}
                        aria-label={`Delete ${evt.title}`}
                        className="h-8 w-8 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      <EventFormDialog
        open={formOpen}
        editingEvent={editingEvent}
        defaultStatus={formDefaultStatus}
        onOpenChange={setFormOpen}
      />

      {/* Quick Start/End Schedule Adjuster Modal */}
      <EventScheduleDialog
        event={scheduleEvent}
        onOpenChange={(open) => {
          if (!open) setScheduleEventId(null);
        }}
      />

      {/* Event Detail Modal */}
      <EventDetailDialog
        event={detailEvent}
        onClose={() => setDetailEventId(null)}
        onEdit={handleOpenEdit}
        onAdjustSchedule={(evt) => setScheduleEventId(evt.id)}
        onRequestDelete={(evt) => setDeleteTarget(evt)}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Delete {deleteTarget?.status === 'Draft' ? 'Event Draft' : 'Event'}?
            </DialogTitle>
            <DialogDescription>
              This will permanently remove{' '}
              <span className="font-semibold text-slate-900">
                {deleteTarget?.title}
              </span>{' '}
              and any uploaded event banner associated exclusively with it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting
                ? 'Deleting…'
                : deleteTarget?.status === 'Draft'
                  ? 'Delete Draft'
                  : 'Delete Event'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
