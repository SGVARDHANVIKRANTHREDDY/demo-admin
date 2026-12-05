
'use client';

import React, { useState } from 'react';
import {
  Settings2,
  Bell,
  ShieldCheck,
  UserRound,
  ChevronRight,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Switch } from '@/components/ui/controls';
import { Input, Label } from '@/components/ui/input-primitives';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AccountSessionCard } from '@/components/settings/AccountSessionCard';
import { useBuildX } from '@/context/BuildXContext';
import type { PlatformSettings } from '@/types/buildx';

const tealButtonClass =
  'bg-teal-600 text-white hover:bg-teal-700 focus-visible:ring-teal-500';

const settingsNavigation = [
  {
    href: '#general',
    label: 'General',
    description: 'Institution details',
    icon: Settings2,
  },
  {
    href: '#notifications',
    label: 'Notifications',
    description: 'Alerts and updates',
    icon: Bell,
  },
  {
    href: '#security',
    label: 'Security',
    description: 'Password and access',
    icon: ShieldCheck,
  },
  {
    href: '#account',
    label: 'Account & Password',
    description: 'Account credentials',
    icon: UserRound,
  },
];

function GeneralSettingsCard({
  initialGeneral,
  onSave,
}: {
  initialGeneral: PlatformSettings['general'];
  onSave: (data: PlatformSettings['general']) => Promise<boolean>;
}) {
  const [general, setGeneral] = useState(initialGeneral);
  const [saving, setSaving] = useState(false);

  return (
    <Card id="general" className="scroll-mt-24 border border-slate-200 shadow-none">
      <CardHeader>
        <CardTitle className="text-base font-semibold text-slate-900">
          General
        </CardTitle>
        <CardDescription className="text-xs">
          Basic information about your institution.
        </CardDescription>
      </CardHeader>

      <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="set-plat" className="text-xs">
            Platform name
          </Label>
          <Input
            id="set-plat"
            type="text"
            value={general.platformName}
            onChange={(e) =>
              setGeneral((g) => ({ ...g, platformName: e.target.value }))
            }
            className="focus-visible:ring-teal-500"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="set-sup" className="text-xs">
            Support email
          </Label>
          <Input
            id="set-sup"
            type="email"
            value={general.supportEmail}
            onChange={(e) =>
              setGeneral((g) => ({ ...g, supportEmail: e.target.value }))
            }
            className="focus-visible:ring-teal-500"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="set-year" className="text-xs">
            Academic year
          </Label>
          <Select
            value={general.academicYear}
            onValueChange={(v) =>
              v && setGeneral((g) => ({ ...g, academicYear: v }))
            }
          >
            <SelectTrigger id="set-year" className="w-full focus:ring-teal-500">
              <SelectValue>{general.academicYear}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="2025-26">2025-26</SelectItem>
              <SelectItem value="2026-27">2026-27</SelectItem>
              <SelectItem value="2027-28">2027-28</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="set-tz" className="text-xs">
            Timezone
          </Label>
          <Select
            value={general.timezone}
            onValueChange={(v) =>
              v && setGeneral((g) => ({ ...g, timezone: v }))
            }
          >
            <SelectTrigger id="set-tz" className="w-full focus:ring-teal-500">
              <SelectValue>{general.timezone}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Asia/Kolkata">Asia/Kolkata</SelectItem>
              <SelectItem value="UTC">UTC</SelectItem>
              <SelectItem value="America/New_York">America/New_York</SelectItem>
              <SelectItem value="Europe/London">Europe/London</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="set-addr" className="text-xs">
            Institution address
          </Label>
          <Input
            id="set-addr"
            type="text"
            value={general.institutionAddress}
            onChange={(e) =>
              setGeneral((g) => ({
                ...g,
                institutionAddress: e.target.value,
              }))
            }
            className="focus-visible:ring-teal-500"
          />
        </div>
      </CardContent>

      <CardFooter className="justify-end border-t border-slate-100 pt-4">
        <Button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(general);
            } finally {
              setSaving(false);
            }
          }}
          className={`text-xs ${tealButtonClass}`}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </CardFooter>
    </Card>
  );
}

function NotificationsSettingsCard({
  initialNotifications,
  onSave,
}: {
  initialNotifications: PlatformSettings['notifications'];
  onSave: (data: PlatformSettings['notifications']) => Promise<boolean>;
}) {
  const [notifications, setNotifications] = useState(initialNotifications);
  const [saving, setSaving] = useState(false);

  return (
    <Card
      id="notifications"
      className="scroll-mt-24 border border-slate-200 shadow-none"
    >
      <CardHeader>
        <CardTitle className="text-base font-semibold text-slate-900">
          Notifications
        </CardTitle>
        <CardDescription className="text-xs">
          Choose which events trigger in-app and push notifications.
        </CardDescription>
      </CardHeader>

      <CardContent className="divide-y divide-slate-100">
        {[
          {
            key: 'newSubmissions' as const,
            title: 'New project submissions',
            desc: 'Notify reviewers when a student submits a project.',
          },
          {
            key: 'approvalDecisions' as const,
            title: 'Approval decisions',
            desc: 'Notify students when their project is approved or rejected.',
          },
          {
            key: 'newRegistrations' as const,
            title: 'New registrations',
            desc: 'Daily digest of new student accounts to admins.',
          },
        ].map((item) => (
          <div
            key={item.key}
            className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
          >
            <div>
              <p className="text-xs font-semibold text-slate-900">
                {item.title}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {item.desc}
              </p>
            </div>

            <Switch
              checked={notifications[item.key]}
              onCheckedChange={(next) =>
                setNotifications((n) => ({ ...n, [item.key]: next }))
              }
              aria-label={item.title}
            />
          </div>
        ))}
      </CardContent>

      <CardFooter className="justify-end border-t border-slate-100 pt-4">
        <Button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(notifications);
            } finally {
              setSaving(false);
            }
          }}
          className={`text-xs ${tealButtonClass}`}
        >
          {saving ? 'Saving…' : 'Save preferences'}
        </Button>
      </CardFooter>
    </Card>
  );
}

function SecuritySettingsCard({
  initialSecurity,
  onSave,
}: {
  initialSecurity: PlatformSettings['security'];
  onSave: (data: PlatformSettings['security']) => Promise<boolean>;
}) {
  const [security, setSecurity] = useState(initialSecurity);
  const [saving, setSaving] = useState(false);

  return (
    <Card
      id="security"
      className="scroll-mt-24 border border-slate-200 shadow-none"
    >
      <CardHeader>
        <CardTitle className="text-base font-semibold text-slate-900">
          Security
        </CardTitle>
        <CardDescription className="text-xs">
          Password policy and session controls for all accounts.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sec-len" className="text-xs">
              Minimum password length
            </Label>
            <Select
              value={String(security.minPasswordLength)}
              onValueChange={(v) =>
                v &&
                setSecurity((s) => ({
                  ...s,
                  minPasswordLength: Number(v),
                }))
              }
            >
              <SelectTrigger id="sec-len" className="w-full focus:ring-teal-500">
                <SelectValue>{`${security.minPasswordLength} characters`}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="8">8 characters</SelectItem>
                <SelectItem value="10">10 characters</SelectItem>
                <SelectItem value="12">12 characters</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sec-to" className="text-xs">
              Session timeout
            </Label>
            <Select
              value={String(security.sessionTimeoutMinutes)}
              onValueChange={(v) =>
                v &&
                setSecurity((s) => ({
                  ...s,
                  sessionTimeoutMinutes: Number(v),
                }))
              }
            >
              <SelectTrigger id="sec-to" className="w-full focus:ring-teal-500">
                <SelectValue>{`${security.sessionTimeoutMinutes} minutes`}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="15">15 minutes</SelectItem>
                <SelectItem value="30">30 minutes</SelectItem>
                <SelectItem value="60">60 minutes</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {[
            {
              key: 'requireTwoFactor' as const,
              title: 'Require two-factor authentication',
              desc: 'Enforce 2FA for Super Admin, Admin, and Principal roles.',
            },
            {
              key: 'requireSpecialChars' as const,
              title: 'Require special characters',
              desc: 'Passwords must include at least one symbol and one number.',
            },
            {
              key: 'lockAfterFailedAttempts' as const,
              title: 'Lock after failed attempts',
              desc: 'Temporarily lock accounts after 5 failed sign-in attempts.',
            },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
            >
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  {item.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {item.desc}
                </p>
              </div>

              <Switch
                checked={security[item.key]}
                onCheckedChange={(next) =>
                  setSecurity((s) => ({ ...s, [item.key]: next }))
                }
                aria-label={item.title}
              />
            </div>
          ))}
        </div>
      </CardContent>

      <CardFooter className="justify-end border-t border-slate-100 pt-4">
        <Button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(security);
            } finally {
              setSaving(false);
            }
          }}
          className={`text-xs ${tealButtonClass}`}
        >
          {saving ? 'Saving…' : 'Save security settings'}
        </Button>
      </CardFooter>
    </Card>
  );
}

export function SettingsPage() {
  const { state, updateSettings } = useBuildX();
  const [activeSection, setActiveSection] = useState('#general');

  return (
    <div
      className="space-y-6"
      style={
        {
          '--bx-accent': '#0d9488',
          '--bx-accent-soft': '#ccfbf1',
          '--bx-accent-border': '#99f6e4',
          '--bx-accent-soft-text': '#0f766e',
        } as React.CSSProperties
      }
    >
      {/* Page Header */}
      <Card className="border border-teal-200 bg-gradient-to-r from-teal-50 via-white to-cyan-50 shadow-none">
        <CardContent className="px-6 py-5">
          <div className="mb-2 flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-teal-500" />
            <span className="text-[11px] font-semibold uppercase tracking-widest text-teal-700">
              Administration
            </span>
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Platform Settings
          </h1>

          <p className="mt-1 text-sm text-slate-600">
            Configure institution identity, notification routing, security
            policies, and account credentials.
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Premium Settings Navigation */}
        <nav aria-label="Settings sections" className="lg:col-span-1">
          <Card className="sticky top-28 overflow-hidden border border-slate-200 bg-white p-0 shadow-sm">
            <div className="border-b border-slate-100 bg-gradient-to-r from-teal-50 to-white px-5 py-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-200 bg-white text-teal-700 shadow-sm">
                  <Settings2 className="h-5 w-5" />
                </div>

                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Settings
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Manage your platform
                  </p>
                </div>
              </div>
            </div>

            <div className="p-3">
              <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Preferences
              </p>

              <ul className="space-y-1.5">
                {settingsNavigation.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.href;

                  return (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        onClick={() => setActiveSection(item.href)}
                        aria-current={isActive ? 'location' : undefined}
                        className={`group relative flex items-center gap-3 rounded-xl border px-3 py-3 transition-all duration-200 ${
                          isActive
                            ? 'border-teal-200 bg-teal-50 shadow-sm'
                            : 'border-transparent hover:border-teal-100 hover:bg-teal-50/70'
                        }`}
                      >
                        {isActive && (
                          <span className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-teal-600" />
                        )}

                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                            isActive
                              ? 'bg-teal-600 text-white shadow-sm'
                              : 'bg-slate-100 text-slate-500 group-hover:bg-teal-100 group-hover:text-teal-700'
                          }`}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </span>

                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs font-semibold ${
                              isActive
                                ? 'text-teal-800'
                                : 'text-slate-800 group-hover:text-teal-800'
                            }`}
                          >
                            {item.label}
                          </span>

                          <span className="mt-1 block text-[10px] text-slate-400">
                            {item.description}
                          </span>
                        </span>

                        <ChevronRight
                          className={`h-4 w-4 shrink-0 transition-all ${
                            isActive
                              ? 'translate-x-0.5 text-teal-600'
                              : 'text-slate-300 group-hover:translate-x-0.5 group-hover:text-teal-600'
                          }`}
                        />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
              <p className="text-center text-[10px] font-medium text-slate-400">
                BuildX Administration
              </p>
            </div>
          </Card>
        </nav>

        {/* Settings Content */}
        <div className="space-y-6 lg:col-span-3">
          <GeneralSettingsCard
            key={JSON.stringify(state.settings.general)}
            initialGeneral={state.settings.general}
            onSave={(data) =>
              updateSettings('general', data, 'General Settings')
            }
          />

          <NotificationsSettingsCard
            key={JSON.stringify(state.settings.notifications)}
            initialNotifications={state.settings.notifications}
            onSave={(data) =>
              updateSettings(
                'notifications',
                data,
                'Notification Preferences',
              )
            }
          />

          <SecuritySettingsCard
            key={JSON.stringify(state.settings.security)}
            initialSecurity={state.settings.security}
            onSave={(data) =>
              updateSettings('security', data, 'Security Settings')
            }
          />

          <div id="account" className="scroll-mt-24">
            <AccountSessionCard
              minPasswordLength={state.settings.security.minPasswordLength}
              requireSpecialChars={state.settings.security.requireSpecialChars}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
