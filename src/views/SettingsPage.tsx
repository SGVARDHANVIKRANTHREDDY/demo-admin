import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useBuildX } from '../context/BuildXContext';
import { AccountSessionCard } from '../components/settings/AccountSessionCard';

export function SettingsPage() {
  const { state, updateSettings } = useBuildX();
  const [general, setGeneral] = useState(state.settings.general);
  const [notifications, setNotifications] = useState(state.settings.notifications);
  const [security, setSecurity] = useState(state.settings.security);

  useEffect(() => {
    setGeneral(state.settings.general);
    setNotifications(state.settings.notifications);
    setSecurity(state.settings.security);
  }, [state.settings]);

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="px-6 py-5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Platform Settings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure institution identity, notification routing, security policies, and account
            credentials.
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <nav aria-label="Settings sections" className="lg:col-span-1">
          <Card className="sticky top-28 py-2 shadow-none">
            <ul className="space-y-1 px-2 text-xs font-medium">
              {[
                { href: '#general', label: 'General' },
                { href: '#notifications', label: 'Notifications' },
                { href: '#security', label: 'Security' },
                { href: '#account', label: 'Account & Password' },
              ].map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    className="block rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        </nav>

        <div className="space-y-6 lg:col-span-3">
          {/* General */}
          <Card id="general" className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base font-semibold text-slate-900">General</CardTitle>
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
                  onChange={(e) => setGeneral((g) => ({ ...g, platformName: e.target.value }))}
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
                  onChange={(e) => setGeneral((g) => ({ ...g, supportEmail: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="set-year" className="text-xs">
                  Academic year
                </Label>
                <Select
                  value={general.academicYear}
                  onValueChange={(v) => v && setGeneral((g) => ({ ...g, academicYear: v }))}
                >
                  <SelectTrigger id="set-year" className="w-full">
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
                  onValueChange={(v) => v && setGeneral((g) => ({ ...g, timezone: v }))}
                >
                  <SelectTrigger id="set-tz" className="w-full">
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
                    setGeneral((g) => ({ ...g, institutionAddress: e.target.value }))
                  }
                />
              </div>
            </CardContent>
            <CardFooter className="justify-end">
              <Button
                type="button"
                onClick={() => updateSettings('general', general, 'General Settings')}
                className="text-xs"
              >
                Save changes
              </Button>
            </CardFooter>
          </Card>

          {/* Notifications */}
          <Card id="notifications" className="shadow-none">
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
                    <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{item.desc}</p>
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
            <CardFooter className="justify-end">
              <Button
                type="button"
                onClick={() =>
                  updateSettings('notifications', notifications, 'Notification Preferences')
                }
                className="text-xs"
              >
                Save preferences
              </Button>
            </CardFooter>
          </Card>

          {/* Security */}
          <Card id="security" className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base font-semibold text-slate-900">Security</CardTitle>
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
                      v && setSecurity((s) => ({ ...s, minPasswordLength: Number(v) }))
                    }
                  >
                    <SelectTrigger id="sec-len" className="w-full">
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
                      v && setSecurity((s) => ({ ...s, sessionTimeoutMinutes: Number(v) }))
                    }
                  >
                    <SelectTrigger id="sec-to" className="w-full">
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
                      <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{item.desc}</p>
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
            <CardFooter className="justify-end">
              <Button
                type="button"
                onClick={() => updateSettings('security', security, 'Security Settings')}
                className="text-xs"
              >
                Save security settings
              </Button>
            </CardFooter>
          </Card>

          {/* Account & Password / Sign Out */}
          <AccountSessionCard
            minPasswordLength={security.minPasswordLength}
            requireSpecialChars={security.requireSpecialChars}
          />
        </div>
      </div>
    </div>
  );
}

