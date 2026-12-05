import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from 'cn';
import type { ProjectSubmission } from '../../types/buildx';
import { filterProjectsByQuery } from '../../utils/analytics';

export function ProjectSearchPicker({
  id,
  ariaLabel,
  projects,
  value,
  onChange,
  allLabel = 'All projects',
  className,
}: {
  id: string;
  ariaLabel: string;
  projects: ProjectSubmission[];
  value: string;
  onChange: (projectId: string) => void;
  allLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedProject = useMemo(
    () => (value === 'all' ? null : projects.find((p) => p.id === value) ?? null),
    [projects, value],
  );

  const filteredProjects = useMemo(
    () => filterProjectsByQuery(projects, query),
    [projects, query],
  );

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 0);
      return () => window.clearTimeout(t);
    }
    setQuery('');
  }, [open]);

  const displayLabel = selectedProject
    ? `${selectedProject.code} — ${selectedProject.title}`
    : allLabel;

  const handleSelect = (nextId: string) => {
    onChange(nextId);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-input bg-white px-2.5 text-left text-xs text-slate-900 transition-colors outline-none hover:border-slate-300 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="truncate">{displayLabel}</span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
            }
          }}
          className="absolute top-full left-0 z-50 mt-1.5 w-full min-w-[260px] rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              ref={searchInputRef}
              type="search"
              aria-label="Search projects"
              placeholder="Search by code, title, dept, or creator..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div
            role="listbox"
            aria-label="Project options"
            className="max-h-60 space-y-0.5 overflow-y-auto"
          >
            <button
              type="button"
              role="option"
              aria-selected={value === 'all'}
              onClick={() => handleSelect('all')}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                value === 'all'
                  ? 'bg-[var(--bx-accent-soft)] font-medium text-[var(--bx-accent-soft-text)]'
                  : 'text-slate-700 hover:bg-slate-100',
              )}
            >
              <span className="truncate">{allLabel}</span>
              {value === 'all' && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>

            {filteredProjects.length === 0 ? (
              <p className="px-2.5 py-4 text-center text-xs text-slate-500">
                No matching projects found.
              </p>
            ) : (
              filteredProjects.map((project) => {
                const isSelected = value === project.id;
                return (
                  <button
                    key={project.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(project.id)}
                    className={cn(
                      'flex w-full items-start justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                      isSelected
                        ? 'bg-[var(--bx-accent-soft)] text-[var(--bx-accent-soft-text)]'
                        : 'text-slate-800 hover:bg-slate-100',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {project.code} — {project.title}
                      </span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {project.departmentCode} · {project.studentName} · {project.status}
                      </span>
                    </span>
                    {isSelected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

