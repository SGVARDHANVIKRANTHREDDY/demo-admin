'use client';

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getInitials } from '@/lib/analytics';

export function AvatarMonogram({
  name,
  tone = 'slate',
  size = 'md',
}: {
  name: string;
  tone?: 'slate' | 'accent' | 'indigo' | 'amber' | 'emerald';
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeClass =
    size === 'sm'
      ? 'h-8 w-8 text-[11px]'
      : size === 'lg'
        ? 'h-12 w-12 text-sm'
        : 'h-9 w-9 text-xs';

  const toneClass =
    tone === 'accent'
      ? 'bg-[var(--bx-accent-soft)] text-[var(--bx-accent-soft-text)] border border-[var(--bx-accent-border)]'
      : tone === 'indigo'
        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
        : tone === 'amber'
          ? 'bg-amber-50 text-amber-800 border border-amber-200'
          : tone === 'emerald'
            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
            : 'bg-slate-100 text-slate-700 border border-slate-200';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${sizeClass} ${toneClass}`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}

const STATUS_STYLE_MAP: Record<string, string> = {
  Active: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Sent: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  'Under Review': 'border-blue-200 bg-blue-50 text-blue-800',
  Submitted: 'border-blue-200 bg-blue-50 text-blue-800',
  'Comment Added': 'border-indigo-200 bg-indigo-50 text-indigo-800',
  'Project Updated': 'border-cyan-200 bg-cyan-50 text-cyan-800',
  'Account Updated': 'border-violet-200 bg-violet-50 text-violet-800',
  'Settings Updated': 'border-slate-200 bg-slate-100 text-slate-700',
  'Email Sent': 'border-rose-200 bg-rose-50 text-rose-800',
  'Access & Roles': 'border-purple-200 bg-purple-50 text-purple-800',
  Pending: 'border-amber-200 bg-amber-50 text-amber-800',
  'Revision Required': 'border-orange-200 bg-orange-50 text-orange-800',
  Inactive: 'border-slate-200 bg-slate-100 text-slate-700',
  Paused: 'border-slate-200 bg-slate-100 text-slate-700',
  Suspended: 'border-rose-200 bg-rose-50 text-rose-800',
  Rejected: 'border-rose-200 bg-rose-50 text-rose-800',
  // Ticket statuses & priorities
  New: 'border-sky-200 bg-sky-50 text-sky-800',
  Assigned: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  'In Progress': 'border-blue-200 bg-blue-50 text-blue-800',
  'Waiting for Student': 'border-amber-200 bg-amber-50 text-amber-800',
  Resolved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Closed: 'border-slate-300 bg-slate-100 text-slate-700',
  Reopened: 'border-purple-200 bg-purple-50 text-purple-800',
  Low: 'border-slate-200 bg-slate-50 text-slate-600',
  Normal: 'border-sky-200 bg-sky-50 text-sky-800',
  High: 'border-orange-200 bg-orange-50 text-orange-800',
  Urgent: 'border-rose-200 bg-rose-50 text-rose-800',
  'Ticket Created': 'border-sky-200 bg-sky-50 text-sky-800',
  'Ticket Assigned': 'border-indigo-200 bg-indigo-50 text-indigo-800',
  'Ticket Updated': 'border-cyan-200 bg-cyan-50 text-cyan-800',
  'Ticket Resolved': 'border-emerald-200 bg-emerald-50 text-emerald-800',
  'Ticket Closed': 'border-slate-300 bg-slate-100 text-slate-700',
  'Ticket Reopened': 'border-purple-200 bg-purple-50 text-purple-800',
};

export function StatusTag({ status }: { status: string }) {
  const tone = STATUS_STYLE_MAP[status] ?? 'border-slate-200 bg-slate-100 text-slate-700';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${tone}`}
    >
      {status}
    </span>
  );
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  itemLabel,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  itemLabel: string;
  onPageChange: (next: number) => void;
}) {
  if (totalItems === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-slate-500 tabular-nums">
        Showing <span className="font-medium text-slate-900">{start}</span>–
        <span className="font-medium text-slate-900">{end}</span> of{' '}
        <span className="font-medium text-slate-900">{totalItems}</span> {itemLabel}
      </p>
      <nav aria-label="Pagination" className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((num) => (
          <Button
            key={num}
            type="button"
            variant={num === page ? 'default' : 'outline'}
            size="sm"
            onClick={() => onPageChange(num)}
            aria-label={`Page ${num}`}
            aria-current={num === page ? 'page' : undefined}
            className="min-w-8 px-2 text-xs tabular-nums"
          >
            {num}
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </nav>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-600">{description}</p>
      {actionLabel && onAction && (
        <Button type="button" variant="outline" size="sm" onClick={onAction} className="mt-4">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
