'use client';

import React, { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input-primitives';
import { useBuildX } from '@/context/BuildXContext';
import {
  combineEventDateTime,
  formatEventScheduleRange,
  parseEventTimestampMs,
  splitEventDateTime,
} from '@/lib/analytics';
import type { CampusEvent, CampusEventStatus } from '@/types/buildx';

interface EventScheduleDialogProps {
  event: CampusEvent | null;
  onOpenChange: (open: boolean) => void;
}

function EventScheduleFormBody({
  event,
  onOpenChange,
}: {
  event: CampusEvent;
  onOpenChange: (open: boolean) => void;
}) {
  const { updateEvent } = useBuildX();
  const initialStart = splitEventDateTime(event.startAt);
  const initialEnd = splitEventDateTime(event.endAt);

  const [startDate, setStartDate] = useState(initialStart.date);
  const [startTime, setStartTime] = useState(initialStart.time);
  const [endDate, setEndDate] = useState(initialEnd.date);
  const [endTime, setEndTime] = useState(initialEnd.time);
  const [status, setStatus] = useState<CampusEventStatus>(event.status);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const combinedStart = combineEventDateTime(startDate, startTime);
  const combinedEnd = combineEventDateTime(endDate, endTime);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const startMs = parseEventTimestampMs(combinedStart);
    const endMs = parseEventTimestampMs(combinedEnd);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      setError('Enter valid start and end dates and times.');
      return;
    }
    if (endMs <= startMs) {
      setError('End date & time must be after the start date & time.');
      return;
    }

    setError('');
    setSaving(true);
    const res = await updateEvent(
      event.id,
      {
        startAt: combinedStart,
        endAt: combinedEnd,
        status,
      },
      `Updated schedule for "${event.title}".`,
    );
    setSaving(false);
    if (res.ok) {
      onOpenChange(false);
    }
  };

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-[var(--bx-accent)]" />
          Adjust Event Schedule
        </DialogTitle>
        <DialogDescription>
          Update when <span className="font-medium text-slate-800">{event.title}</span> starts
          and ends, or switch between Draft and Published visibility.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sched-start-date">Start date</Label>
            <Input
              id="sched-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setError('');
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sched-start-time">Start time</Label>
            <Input
              id="sched-start-time"
              type="time"
              value={startTime}
              onChange={(e) => {
                setStartTime(e.target.value);
                setError('');
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sched-end-date">End date</Label>
            <Input
              id="sched-end-date"
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setError('');
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sched-end-time">End time</Label>
            <Input
              id="sched-end-time"
              type="time"
              value={endTime}
              onChange={(e) => {
                setEndTime(e.target.value);
                setError('');
              }}
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
          <span className="font-medium text-slate-800">Window preview: </span>
          <span className="font-mono tabular-nums">
            {combinedStart && combinedEnd
              ? formatEventScheduleRange(combinedStart, combinedEnd)
              : 'Select complete start and end times'}
          </span>
        </div>

        <div className="space-y-1.5">
          <Label>Event visibility</Label>
          <div className="flex gap-2">
            {(['Published', 'Draft'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setStatus(opt)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  status === opt
                    ? 'bx-accent-badge'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="bx-accent-btn whitespace-nowrap"
          >
            {saving ? 'Updating…' : 'Save Schedule'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function EventScheduleDialog({ event, onOpenChange }: EventScheduleDialogProps) {
  return (
    <Dialog open={Boolean(event)} onOpenChange={onOpenChange}>
      {event && (
        <EventScheduleFormBody
          key={`${event.id}-${event.updatedAt}`}
          event={event}
          onOpenChange={onOpenChange}
        />
      )}
    </Dialog>
  );
}
