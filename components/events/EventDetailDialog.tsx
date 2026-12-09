'use client';

import React, { useRef, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Handshake,
  ImagePlus,
  MapPin,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AvatarMonogram, StatusTag } from '@/components/common/UiPrimitives';
import { EventBannerImage } from '@/components/events/EventBannerImage';
import { useBuildX } from '@/context/BuildXContext';
import { formatEventScheduleRange, getCampusEventLifecycle } from '@/lib/analytics';
import type { CampusEvent } from '@/types/buildx';

interface EventDetailDialogProps {
  event: CampusEvent | null;
  onClose: () => void;
  onEdit: (event: CampusEvent) => void;
  onAdjustSchedule: (event: CampusEvent) => void;
  onRequestDelete: (event: CampusEvent) => void;
}

export function EventDetailDialog({
  event,
  onClose,
  onEdit,
  onAdjustSchedule,
  onRequestDelete,
}: EventDetailDialogProps) {
  const { state, updateEvent, uploadEventBanner } = useBuildX();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  if (!event) return null;

  const dept = state.departments.find((d) => d.code === event.departmentCode);
  const lifecycle = getCampusEventLifecycle(event);

  const handleBannerSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBanner(true);
    await uploadEventBanner(file, event.id);
    setUploadingBanner(false);
  };

  const handleTogglePublish = async () => {
    const nextStatus = event.status === 'Draft' ? 'Published' : 'Draft';
    await updateEvent(
      event.id,
      { status: nextStatus },
      nextStatus === 'Published'
        ? `Published "${event.title}".`
        : `Moved "${event.title}" to Drafts.`,
    );
  };

  return (
    <Dialog open={Boolean(event)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-3xl">
        <EventBannerImage
          bannerImageUrl={event.bannerImageUrl}
          title={event.title}
          hostingClub={event.hostingClub}
          departmentCode={event.departmentCode}
          heightClass="h-56 sm:h-64"
          sizes="(max-width: 768px) 100vw, 768px"
        />

        <div className="space-y-5 p-6">
          <DialogHeader className="space-y-2 text-left">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag status={event.status} />
                {event.status === 'Published' && lifecycle !== 'Draft' && (
                  <StatusTag status={lifecycle} />
                )}
                <span className="text-xs font-medium text-slate-500">
                  {event.departmentCode} · {event.category}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleBannerSelected}
                  className="hidden"
                  aria-label="Upload event banner image"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploadingBanner}
                  onClick={() => fileInputRef.current?.click()}
                  className="bx-accent-outline-btn h-8 gap-1.5 text-xs whitespace-nowrap"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {uploadingBanner
                    ? 'Uploading…'
                    : event.bannerImageUrl
                      ? 'Replace Banner'
                      : 'Upload Banner'}
                </Button>
              </div>
            </div>

            <DialogTitle className="font-display text-xl font-bold text-slate-900">
              {event.title}
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-slate-600">
              {event.description || 'Collaborative inter-club campus event.'}
            </DialogDescription>
          </DialogHeader>

          {/* Key Metadata Grid */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bx-accent)]" />
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">Schedule Window</p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatEventScheduleRange(event.startAt, event.endAt)}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAdjustSchedule(event);
                  }}
                  className="mt-1 text-[11px] font-semibold text-[var(--bx-accent-soft-text)] hover:underline cursor-pointer"
                >
                  Adjust start &amp; end time →
                </button>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bx-accent)]" />
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">Venue &amp; Capacity</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-900">{event.venue}</p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  Up to {event.capacity} participants
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bx-accent)]" />
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">Primary Department</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-900">
                  {dept ? `${dept.code} — ${dept.name}` : event.departmentCode}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Handshake className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bx-accent)]" />
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">Hosting &amp; Collaborating Clubs</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-900">
                  Host: {event.hostingClub}
                </p>
                {event.collaboratingClubs.length > 0 ? (
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    With: {event.collaboratingClubs.join(' · ')}
                  </p>
                ) : (
                  <p className="mt-0.5 text-[11px] text-slate-500">Single-club hosted event</p>
                )}
              </div>
            </div>
          </div>

          {/* Facilitators Directory */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Users className="h-4 w-4 text-[var(--bx-accent)]" />
                Event Facilitators &amp; Coordinators ({event.facilitators.length})
              </h3>
              {event.bannerFileName && (
                <span className="text-[11px] text-slate-500">
                  Banner: {event.bannerFileName}
                </span>
              )}
            </div>

            {event.facilitators.length > 0 ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {event.facilitators.map((fac) => (
                  <div
                    key={fac.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
                  >
                    <AvatarMonogram name={fac.name} tone="accent" size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {fac.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-600">
                        {fac.role} · {fac.departmentCode}
                      </p>
                      {fac.email && (
                        <p className="truncate font-mono text-[10px] text-slate-400">
                          {fac.email}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
                No facilitators assigned yet. Edit this event to add club leads or faculty coordinators.
              </p>
            )}
          </div>

          <DialogFooter className="flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClose();
                onRequestDelete(event);
              }}
              className="gap-1.5 border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete {event.status === 'Draft' ? 'Draft' : 'Event'}
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleTogglePublish}
                className="gap-1.5 text-xs whitespace-nowrap"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {event.status === 'Draft' ? 'Publish Event' : 'Move to Draft'}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(event);
                }}
                className="bx-accent-btn gap-1.5 text-xs whitespace-nowrap"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Event
              </Button>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
