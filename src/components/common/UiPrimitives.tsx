import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { getInitials } from '../../utils/analytics';

export function AvatarMonogram({
  name,
  tone = 'accent',
  size = 'md',
}: {
  name: string;
  tone?: 'accent' | 'indigo' | 'slate' | 'emerald' | 'amber' | 'sky';
  size?: 'sm' | 'md' | 'lg';
}) {
  const tones = {
    accent:
      'bg-[var(--bx-accent-soft)] text-[var(--bx-accent-soft-text)] border-[var(--bx-accent-border)]',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    amber: 'bg-amber-50 text-amber-800 border-amber-200/80',
    sky: 'bg-sky-50 text-sky-700 border-sky-200/80',
  };
  const sizes = {
    sm: 'size-7 text-[11px]',
    md: 'size-9 text-xs',
    lg: 'size-11 text-sm',
  };

  return (
    <Avatar className={`rounded-lg border ${tones[tone]} ${sizes[size]} after:hidden`}>
      <AvatarFallback className="rounded-lg bg-transparent font-display font-semibold tracking-tight text-inherit">
        {getInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

const STATUS_STYLES: Record<string, string> = {
  Active: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  Approved: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  Published: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  Pending: 'text-amber-800 bg-amber-50 border-amber-200',
  'Under Review': 'text-blue-800 bg-blue-50 border-blue-200',
  Submitted: 'text-sky-800 bg-sky-50 border-sky-200',
  Scheduled: 'text-sky-800 bg-sky-50 border-sky-200',
  'Revision Required': 'text-orange-800 bg-orange-50 border-orange-200',
  'Comment Added': 'text-indigo-800 bg-indigo-50 border-indigo-200',
  'Project Updated': 'text-cyan-800 bg-cyan-50 border-cyan-200',
  'Account Updated': 'text-violet-800 bg-violet-50 border-violet-200',
  'Settings Updated': 'text-slate-700 bg-slate-100 border-slate-200',
  'Email Sent': 'text-cyan-800 bg-cyan-50 border-cyan-200',
  'Access & Roles': 'text-purple-800 bg-purple-50 border-purple-200',
  Draft: 'text-slate-700 bg-slate-100 border-slate-200',
  Inactive: 'text-slate-700 bg-slate-100 border-slate-200',
  Unlisted: 'text-slate-700 bg-slate-100 border-slate-200',
  Suspended: 'text-rose-800 bg-rose-50 border-rose-200',
  Rejected: 'text-rose-800 bg-rose-50 border-rose-200',
};

export function StatusTag({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? 'text-slate-700 bg-slate-100 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}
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
  onPageChange: (nextPage: number) => void;
}) {
  if (totalItems === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-slate-600 tabular-nums">
        Showing {start}–{end} of {totalItems} {itemLabel}
      </p>
      <nav aria-label="Pagination" className="flex items-center gap-1">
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

