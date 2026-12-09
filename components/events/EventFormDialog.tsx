'use client';

import React, { useRef, useState } from 'react';
import {
  ImagePlus,
  Plus,
  Trash2,
  X,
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
import { Input, Label, Textarea } from '@/components/ui/input-primitives';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EventBannerImage } from '@/components/events/EventBannerImage';
import { useBuildX } from '@/context/BuildXContext';
import {
  EVENT_CATEGORIES,
  combineEventDateTime,
  splitEventDateTime,
  validateCampusEventInput,
} from '@/lib/analytics';
import type {
  CampusEvent,
  CampusEventStatus,
  EventFacilitator,
} from '@/types/buildx';

interface EventFormDialogProps {
  open: boolean;
  editingEvent: CampusEvent | null;
  defaultStatus?: CampusEventStatus;
  onOpenChange: (open: boolean) => void;
}

function getDefaultScheduleWindow(): {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
} {
  const base = new Date();
  base.setDate(base.getDate() + 3);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  const dateStr = `${y}-${m}-${d}`;
  return {
    startDate: dateStr,
    startTime: '10:00',
    endDate: dateStr,
    endTime: '16:00',
  };
}

function EventFormBody({
  editingEvent,
  defaultStatus,
  onOpenChange,
}: {
  editingEvent: CampusEvent | null;
  defaultStatus: CampusEventStatus;
  onOpenChange: (open: boolean) => void;
}) {
  const { state, createEvent, updateEvent, uploadEventBanner } = useBuildX();
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  const initialWindow = editingEvent
    ? {
        startDate: splitEventDateTime(editingEvent.startAt).date,
        startTime: splitEventDateTime(editingEvent.startAt).time,
        endDate: splitEventDateTime(editingEvent.endAt).date,
        endTime: splitEventDateTime(editingEvent.endAt).time,
      }
    : getDefaultScheduleWindow();

  const fallbackDept = state.departments[0]?.code ?? 'CSM';
  const initialDept = editingEvent?.departmentCode ?? fallbackDept;

  const [title, setTitle] = useState(editingEvent?.title ?? '');
  const [category, setCategory] = useState<string>(
    editingEvent?.category ?? EVENT_CATEGORIES[0],
  );
  const [departmentCode, setDepartmentCode] = useState(initialDept);
  const [hostingClub, setHostingClub] = useState(editingEvent?.hostingClub ?? '');
  const [collaboratingClubs, setCollaboratingClubs] = useState<string[]>(
    editingEvent?.collaboratingClubs ?? [],
  );
  const [partnerClubInput, setPartnerClubInput] = useState('');
  const [venue, setVenue] = useState(editingEvent?.venue ?? '');
  const [capacity, setCapacity] = useState(
    editingEvent ? String(editingEvent.capacity) : '150',
  );
  const [startDate, setStartDate] = useState(initialWindow.startDate);
  const [startTime, setStartTime] = useState(initialWindow.startTime);
  const [endDate, setEndDate] = useState(initialWindow.endDate);
  const [endTime, setEndTime] = useState(initialWindow.endTime);
  const [description, setDescription] = useState(editingEvent?.description ?? '');
  const [facilitators, setFacilitators] = useState<EventFacilitator[]>(() =>
    editingEvent && editingEvent.facilitators.length > 0
      ? editingEvent.facilitators
      : [
          {
            id: `fac-${Date.now()}`,
            name: '',
            role: 'Faculty Coordinator',
            departmentCode: initialDept,
            email: '',
          },
        ],
  );

  const [bannerImageId, setBannerImageId] = useState<string | undefined>(
    editingEvent?.bannerImageId,
  );
  const [bannerImageUrl, setBannerImageUrl] = useState<string | undefined>(
    editingEvent?.bannerImageUrl,
  );
  const [bannerFileName, setBannerFileName] = useState<string | undefined>(
    editingEvent?.bannerFileName,
  );
  const [bannerCleared, setBannerCleared] = useState(false);

  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleAddCollaboratingClub = () => {
    const clean = partnerClubInput.trim();
    if (!clean) return;
    if (
      !collaboratingClubs.some((c) => c.toLowerCase() === clean.toLowerCase()) &&
      clean.toLowerCase() !== hostingClub.trim().toLowerCase()
    ) {
      setCollaboratingClubs((prev) => [...prev, clean]);
    }
    setPartnerClubInput('');
  };

  const handleAddFacilitator = () => {
    setFacilitators((prev) => [
      ...prev,
      {
        id: `fac-${Date.now()}-${prev.length}`,
        name: '',
        role: 'Club Lead',
        departmentCode,
        email: '',
      },
    ]);
  };

  const handleUpdateFacilitator = (
    idx: number,
    patch: Partial<EventFacilitator>,
  ) => {
    setFacilitators((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
    if (errors.facilitators) {
      setErrors((prev) => ({ ...prev, facilitators: '' }));
    }
  };

  const handleRemoveFacilitator = (idx: number) => {
    setFacilitators((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBanner(true);
    const res = await uploadEventBanner(file);
    setUploadingBanner(false);
    if (res.ok && res.banner) {
      setBannerImageId(res.banner.id);
      setBannerImageUrl(res.banner.url);
      setBannerFileName(res.banner.fileName);
      setBannerCleared(false);
    }
  };

  const handleClearBanner = () => {
    setBannerImageId(undefined);
    setBannerImageUrl(undefined);
    setBannerFileName(undefined);
    setBannerCleared(true);
  };

  const submitWithStatus = async (targetStatus: CampusEventStatus) => {
    const startAt = combineEventDateTime(startDate, startTime);
    const endAt = combineEventDateTime(endDate, endTime);
    const parsedCapacity = Number.parseInt(capacity, 10);
    const cleanFacilitators = facilitators.filter((f) => f.name.trim().length > 0);
    const pendingPartnerClubs = partnerClubInput.trim()
      ? [...collaboratingClubs, partnerClubInput.trim()]
      : collaboratingClubs;

    const check = validateCampusEventInput({
      title,
      category,
      departmentCode,
      hostingClub,
      venue,
      capacity: Number.isFinite(parsedCapacity) ? parsedCapacity : 0,
      startAt,
      endAt,
      status: targetStatus,
      facilitators: cleanFacilitators,
    });

    if (!check.valid) {
      setErrors(check.errors);
      return;
    }

    setErrors({});
    setSaving(true);

    if (editingEvent) {
      const res = await updateEvent(
        editingEvent.id,
        {
          title,
          category,
          description,
          departmentCode,
          hostingClub,
          collaboratingClubs: pendingPartnerClubs,
          facilitators: cleanFacilitators,
          venue,
          capacity: parsedCapacity,
          startAt,
          endAt,
          status: targetStatus,
          ...(bannerCleared
            ? { clearBanner: true }
            : bannerImageId
              ? { bannerImageId, bannerImageUrl, bannerFileName }
              : {}),
        },
        targetStatus === 'Published' && editingEvent.status === 'Draft'
          ? `Published event "${title.trim()}".`
          : `Saved changes to "${title.trim()}".`,
      );
      setSaving(false);
      if (res.errors) {
        setErrors(res.errors);
        return;
      }
      if (res.ok) onOpenChange(false);
    } else {
      const res = await createEvent({
        title,
        category,
        description,
        departmentCode,
        hostingClub,
        collaboratingClubs: pendingPartnerClubs,
        facilitators: cleanFacilitators,
        venue,
        capacity: parsedCapacity,
        startAt,
        endAt,
        status: targetStatus,
        bannerImageId,
        bannerImageUrl,
        bannerFileName,
      });
      setSaving(false);
      if (res.errors) {
        setErrors(res.errors);
        return;
      }
      if (res.ok) onOpenChange(false);
    }
  };

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {editingEvent
            ? `Edit Event · ${editingEvent.title}`
            : defaultStatus === 'Draft'
              ? 'Create Event Draft'
              : 'Create Collaborative Event'}
        </DialogTitle>
        <DialogDescription>
          Configure department host, collaborating clubs, start and end schedule, facilitators,
          and an event banner image.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        {/* Banner Upload & Live Preview */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <EventBannerImage
            bannerImageUrl={bannerImageUrl}
            title={title.trim() || 'Event Banner Preview'}
            hostingClub={hostingClub.trim() || 'Hosting Club'}
            departmentCode={departmentCode}
            heightClass="h-40"
            sizes="640px"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-2.5">
            <p className="text-xs text-slate-600">
              {bannerFileName
                ? `Banner selected: ${bannerFileName}`
                : 'Optional: upload a 16:9 PNG, JPG, WEBP, or GIF banner image (max 5 MB)'}
            </p>
            <div className="flex items-center gap-2">
              <input
                ref={bannerInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleBannerUpload}
                className="hidden"
                aria-label="Choose event banner image"
              />
              {bannerImageUrl && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearBanner}
                  className="h-7 text-[11px]"
                >
                  Remove
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploadingBanner}
                onClick={() => bannerInputRef.current?.click()}
                className="bx-accent-outline-btn h-7 gap-1.5 text-[11px] whitespace-nowrap"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {uploadingBanner
                  ? 'Uploading…'
                  : bannerImageUrl
                    ? 'Replace Image'
                    : 'Upload Event Image'}
              </Button>
            </div>
          </div>
        </div>

        {/* Core Identity */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="evt-title">Event Title</Label>
            <Input
              id="evt-title"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errors.title) setErrors((p) => ({ ...p, title: '' }));
              }}
              placeholder="e.g., Inter-Club Autonomous Robotics & AI Summit"
            />
            {errors.title && <p className="text-xs text-rose-600">{errors.title}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="evt-dept">Host Department</Label>
            <Select
              value={departmentCode}
              onValueChange={(v) => {
                if (v) setDepartmentCode(v);
              }}
            >
              <SelectTrigger id="evt-dept" className="h-9 text-xs">
                <SelectValue>
                  {(() => {
                    const d = state.departments.find((item) => item.code === departmentCode);
                    return d ? `${d.code} — ${d.name}` : departmentCode;
                  })()}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {state.departments.map((d) => (
                  <SelectItem key={d.id} value={d.code}>
                    {d.code} — {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.departmentCode && (
              <p className="text-xs text-rose-600">{errors.departmentCode}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="evt-category">Category</Label>
            <Select
              value={category}
              onValueChange={(v) => {
                if (v) setCategory(v);
              }}
            >
              <SelectTrigger id="evt-category" className="h-9 text-xs">
                <SelectValue>{category}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {EVENT_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="evt-venue">Venue / Campus Location</Label>
            <Input
              id="evt-venue"
              value={venue}
              onChange={(e) => {
                setVenue(e.target.value);
                if (errors.venue) setErrors((p) => ({ ...p, venue: '' }));
              }}
              placeholder="e.g., Central Auditorium, Innovation Hub"
            />
            {errors.venue && <p className="text-xs text-rose-600">{errors.venue}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="evt-capacity">Expected Capacity</Label>
            <Input
              id="evt-capacity"
              type="number"
              min={1}
              max={50000}
              value={capacity}
              onChange={(e) => {
                setCapacity(e.target.value);
                if (errors.capacity) setErrors((p) => ({ ...p, capacity: '' }));
              }}
            />
            {errors.capacity && (
              <p className="text-xs text-rose-600">{errors.capacity}</p>
            )}
          </div>
        </div>

        {/* Schedule Start to End */}
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <p className="text-xs font-semibold text-slate-900">
            Event Start &amp; End Schedule
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="evt-start-date">Starts on (Date &amp; Time)</Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  id="evt-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
                <Input
                  id="evt-start-time"
                  type="time"
                  aria-label="Start time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              {errors.startAt && (
                <p className="text-xs text-rose-600">{errors.startAt}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="evt-end-date">Ends on (Date &amp; Time)</Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  id="evt-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
                <Input
                  id="evt-end-time"
                  type="time"
                  aria-label="End time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
              {errors.endAt && <p className="text-xs text-rose-600">{errors.endAt}</p>}
            </div>
          </div>
        </div>

        {/* Hosting & Collaborating Clubs */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="evt-host-club">Hosting Club</Label>
            <Input
              id="evt-host-club"
              value={hostingClub}
              onChange={(e) => {
                setHostingClub(e.target.value);
                if (errors.hostingClub) setErrors((p) => ({ ...p, hostingClub: '' }));
              }}
              placeholder="e.g., BuildX AI & Machine Learning Guild"
            />
            {errors.hostingClub && (
              <p className="text-xs text-rose-600">{errors.hostingClub}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="evt-partner-club">Collaborating Partner Clubs</Label>
            <div className="flex gap-2">
              <Input
                id="evt-partner-club"
                value={partnerClubInput}
                onChange={(e) => setPartnerClubInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCollaboratingClub();
                  }
                }}
                placeholder="Add a collaborating club name and press Add..."
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleAddCollaboratingClub}
                className="shrink-0 gap-1.5 text-xs whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Club
              </Button>
            </div>
            {collaboratingClubs.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {collaboratingClubs.map((club, idx) => (
                  <li
                    key={`${club}-${idx}`}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800"
                  >
                    <span className="truncate font-medium">{club}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCollaboratingClubs((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove ${club}`}
                      className="ml-2 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Facilitators Builder */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label>Event Facilitators &amp; Faculty Coordinators</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddFacilitator}
              className="h-7 gap-1 text-[11px] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Facilitator
            </Button>
          </div>
          <div className="space-y-2">
            {facilitators.map((fac, idx) => (
              <div
                key={fac.id}
                className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-[1.2fr_1fr_0.8fr_1.1fr_auto]"
              >
                <Input
                  value={fac.name}
                  onChange={(e) => handleUpdateFacilitator(idx, { name: e.target.value })}
                  placeholder="Facilitator name"
                  aria-label="Facilitator name"
                />
                <Input
                  value={fac.role}
                  onChange={(e) => handleUpdateFacilitator(idx, { role: e.target.value })}
                  placeholder="Role (e.g. Faculty Chair)"
                  aria-label="Facilitator role"
                />
                <Select
                  value={fac.departmentCode}
                  onValueChange={(v) => {
                    if (v) handleUpdateFacilitator(idx, { departmentCode: v });
                  }}
                >
                  <SelectTrigger className="h-9 text-xs" aria-label="Facilitator department">
                    <SelectValue>{fac.departmentCode}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {state.departments.map((d) => (
                      <SelectItem key={d.id} value={d.code}>
                        {d.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="email"
                  value={fac.email ?? ''}
                  onChange={(e) => handleUpdateFacilitator(idx, { email: e.target.value })}
                  placeholder="Email (optional)"
                  aria-label="Facilitator email"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleRemoveFacilitator(idx)}
                  aria-label="Remove facilitator"
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
          {errors.facilitators && (
            <p className="text-xs text-rose-600">{errors.facilitators}</p>
          )}
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <Label htmlFor="evt-desc">Event Summary &amp; Agenda</Label>
          <Textarea
            id="evt-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Outline goals, inter-club collaboration tracks, and participant takeaways..."
            className="min-h-[84px]"
          />
        </div>
      </div>

      <DialogFooter className="flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={saving}
        >
          Cancel
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={saving || uploadingBanner}
            onClick={() => submitWithStatus('Draft')}
            className="whitespace-nowrap"
          >
            {editingEvent?.status === 'Published'
              ? 'Save & Move to Draft'
              : 'Save as Draft'}
          </Button>
          <Button
            type="button"
            disabled={saving || uploadingBanner}
            onClick={() => submitWithStatus('Published')}
            className="bx-accent-btn whitespace-nowrap"
          >
            {saving
              ? 'Saving…'
              : editingEvent?.status === 'Published'
                ? 'Save Changes'
                : 'Publish Event'}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  );
}

export function EventFormDialog({
  open,
  editingEvent,
  defaultStatus = 'Published',
  onOpenChange,
}: EventFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <EventFormBody
          key={
            editingEvent
              ? `edit-${editingEvent.id}-${editingEvent.updatedAt}`
              : `create-${defaultStatus}`
          }
          editingEvent={editingEvent}
          defaultStatus={defaultStatus}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}
