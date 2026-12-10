'use client';

import React from 'react';
import {
  Building2,
  FileCheck2,
  GraduationCap,
  LayoutDashboard,
} from 'lucide-react';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { useBuildX } from '@/context/BuildXContext';

export function GlobalCommandPalette() {
  const { state, commandPaletteOpen, setCommandPaletteOpen, navigate } = useBuildX();

  const modules = [
    { id: 'm-dash', label: 'Dashboard', meta: 'Overview & KPIs', path: '/' },
    { id: 'm-stu', label: 'Students & Accounts', meta: 'Roster & onboarding', path: '/students' },
    { id: 'm-dep', label: 'Departments & HODs', meta: 'Academic structure', path: '/departments' },
    { id: 'm-pri', label: 'Principal Accounts', meta: 'Institutional heads', path: '/principals' },
    { id: 'm-pro', label: 'Project Approvals', meta: 'Submission review queue', path: '/projects' },
    { id: 'm-rep', label: 'Reports & Analytics', meta: 'Exports & metrics', path: '/reports' },
    { id: 'm-log', label: 'Audit Logs', meta: 'Approvals, student & admin activity', path: '/logs' },
    { id: 'm-eml', label: 'Email Management', meta: 'Mailbox, bulk & external file mail', path: '/email' },
    { id: 'm-tkt', label: 'Ticket Management', meta: 'All tickets, unassigned, project reviews & support', path: '/tickets' },
    { id: 'm-org', label: 'Organizations', meta: 'GDG, MLSC, AWS, GFG, GitHub clubs & leadership hierarchy', path: '/organizations' },
    { id: 'm-evt', label: 'Event Management', meta: 'College, branch & association events', path: '/events' },
    { id: 'm-evt-new', label: 'Create Event', meta: 'Launch or save event draft', path: '/events/new' },
    { id: 'm-evt-reg', label: 'Event Registrations', meta: 'Registrations & attendance directory', path: '/events/registrations' },
    { id: 'm-evt-tsk', label: 'Event Team & Tasks', meta: 'Admin task assignments & milestones', path: '/events/tasks' },
    { id: 'm-evt-crt', label: 'Certificate Management', meta: 'Templates, bulk PDFs, ZIP & verification', path: '/events/certificates' },
    { id: 'm-set', label: 'Platform Settings', meta: 'General, notifications & security', path: '/settings' },
  ];

  const handleSelect = (path: string) => {
    setCommandPaletteOpen(false);
    navigate(path);
  };

  return (
    <CommandDialog
      open={commandPaletteOpen}
      onOpenChange={setCommandPaletteOpen}
      title="Command Search"
      description="Jump to any module, student, project, or department"
      className="sm:max-w-xl"
    >
      <Command>
        <CommandInput placeholder="Jump to module, student, project, or department..." />
        <CommandList className="max-h-80">
          <CommandEmpty>No matching modules, students, or projects found.</CommandEmpty>
          <CommandGroup heading="Workspace Modules">
            {modules.map((m) => (
              <CommandItem
                key={m.id}
                value={`${m.label} ${m.meta}`}
                onSelect={() => handleSelect(m.path)}
              >
                <LayoutDashboard className="h-4 w-4 text-slate-500" />
                <span className="font-medium">{m.label}</span>
                <span className="ml-auto text-xs text-slate-400">{m.meta}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Projects">
            {state.projects.map((p) => (
              <CommandItem
                key={p.id}
                value={`${p.title} ${p.code} ${p.studentName} ${p.status}`}
                onSelect={() => handleSelect(`/projects/${p.id}`)}
              >
                <FileCheck2 className="h-4 w-4 text-slate-500" />
                <span className="truncate font-medium">{p.title}</span>
                <span className="ml-auto shrink-0 text-xs text-slate-400">
                  {p.code} · {p.status}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Departments">
            {state.departments.map((d) => (
              <CommandItem
                key={d.id}
                value={`${d.code} ${d.name} ${d.hodName ?? ''}`}
                onSelect={() => handleSelect('/departments')}
              >
                <Building2 className="h-4 w-4 text-slate-500" />
                <span className="font-medium">
                  {d.code} — {d.name}
                </span>
                <span className="ml-auto shrink-0 text-xs text-slate-400">
                  {d.hodName ?? 'No HOD'}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Students">
            {state.students.slice(0, 15).map((s) => (
              <CommandItem
                key={s.id}
                value={`${s.name} ${s.studentId} ${s.departmentCode}`}
                onSelect={() => handleSelect('/students')}
              >
                <GraduationCap className="h-4 w-4 text-slate-500" />
                <span className="font-medium">{s.name}</span>
                <span className="ml-auto shrink-0 font-mono text-xs text-slate-400">
                  {s.studentId} · {s.departmentCode}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
