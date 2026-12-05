'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Inbox, Mail, PenSquare, Radio, Server, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input-primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BulkEmailPanel } from '@/components/settings/BulkEmailPanel';
import { MailboxClientPanel } from '@/components/settings/MailboxClientPanel';
import { SingleEmailPanel } from '@/components/settings/SingleEmailPanel';
import { useBuildX } from '@/context/BuildXContext';
import {
  countMailboxFolders,
  getAllDirectoryRecipients,
  validateSmtpSettingsInput,
} from '@/lib/analytics';
import type { PlatformSettings } from '@/types/buildx';

type EmailTab = 'mailbox' | 'single' | 'bulk' | 'smtp';

function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

function getHashSnapshot(): EmailTab | null {
  const hash = window.location.hash;
  if (hash === '#smtp') return 'smtp';
  if (hash === '#bulk-email') return 'bulk';
  if (hash === '#single-email') return 'single';
  if (hash === '#mailbox') return 'mailbox';
  return null;
}

function getServerHashSnapshot(): EmailTab | null {
  return null;
}

function SmtpConfigCard({
  initialEmailSettings,
  onSave,
  onTest,
}: {
  initialEmailSettings: PlatformSettings['email'];
  onSave: (data: PlatformSettings['email']) => Promise<boolean>;
  onTest: (data: PlatformSettings['email']) => Promise<boolean>;
}) {
  const { showToast } = useBuildX();
  const [emailSettings, setEmailSettings] = useState(initialEmailSettings);
  const [smtpErrors, setSmtpErrors] = useState<Record<string, string>>({});
  const [savingSmtp, setSavingSmtp] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateSmtpSettingsInput({
      smtpHost: emailSettings.smtpHost,
      port: emailSettings.port,
      senderName: emailSettings.senderName,
      senderEmail: emailSettings.senderEmail,
    });
    if (!validation.valid) {
      setSmtpErrors(validation.errors);
      showToast('Review the SMTP configuration fields before saving.', 'warning');
      return;
    }
    setSmtpErrors({});
    setSavingSmtp(true);
    await onSave(emailSettings);
    setSavingSmtp(false);
  };

  const handleSendTestEmail = async () => {
    const validation = validateSmtpSettingsInput({
      smtpHost: emailSettings.smtpHost,
      port: emailSettings.port,
      senderName: emailSettings.senderName,
      senderEmail: emailSettings.senderEmail,
    });
    if (!validation.valid) {
      setSmtpErrors(validation.errors);
      showToast('Enter a valid SMTP host, port, and sender details first.', 'warning');
      return;
    }
    setSmtpErrors({});
    setTestingSmtp(true);
    await onTest(emailSettings);
    setTestingSmtp(false);
  };

  return (
    <Card id="smtp" className="shadow-none">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Server className="h-4 w-4 text-[var(--bx-accent)]" />
              Email (SMTP)
            </CardTitle>
            <CardDescription className="text-xs">
              Outbound mail server used for single emails, bulk broadcasts, and project approval
              notifications.
            </CardDescription>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            Authenticated relay
          </span>
        </div>
      </CardHeader>

      <form onSubmit={handleSaveSmtp} noValidate>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="set-smtp" className="text-xs">
              SMTP host
            </Label>
            <Input
              id="set-smtp"
              type="text"
              value={emailSettings.smtpHost}
              onChange={(e) => setEmailSettings((m) => ({ ...m, smtpHost: e.target.value }))}
              className="font-mono"
              aria-invalid={Boolean(smtpErrors.smtpHost)}
            />
            {smtpErrors.smtpHost && (
              <p className="text-xs text-rose-600">{smtpErrors.smtpHost}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="set-port" className="text-xs">
              Port
            </Label>
            <Input
              id="set-port"
              type="number"
              value={emailSettings.port}
              onChange={(e) =>
                setEmailSettings((m) => ({ ...m, port: Number(e.target.value) }))
              }
              className="font-mono tabular-nums"
              aria-invalid={Boolean(smtpErrors.port)}
            />
            {smtpErrors.port && <p className="text-xs text-rose-600">{smtpErrors.port}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="set-sname" className="text-xs">
              Sender name
            </Label>
            <Input
              id="set-sname"
              type="text"
              value={emailSettings.senderName}
              onChange={(e) =>
                setEmailSettings((m) => ({ ...m, senderName: e.target.value }))
              }
              aria-invalid={Boolean(smtpErrors.senderName)}
            />
            {smtpErrors.senderName && (
              <p className="text-xs text-rose-600">{smtpErrors.senderName}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="set-semail" className="text-xs">
              Sender email
            </Label>
            <Input
              id="set-semail"
              type="email"
              value={emailSettings.senderEmail}
              onChange={(e) =>
                setEmailSettings((m) => ({ ...m, senderEmail: e.target.value }))
              }
              aria-invalid={Boolean(smtpErrors.senderEmail)}
            />
            {smtpErrors.senderEmail && (
              <p className="text-xs text-rose-600">{smtpErrors.senderEmail}</p>
            )}
          </div>
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-2 pt-2">
          <p className="text-xs text-slate-500">
            Changes apply immediately across Single Email, Bulk Email, and automated review alerts.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={testingSmtp}
              onClick={handleSendTestEmail}
              className="bg-white text-xs"
            >
              {testingSmtp ? 'Testing…' : 'Send test email'}
            </Button>
            <Button type="submit" disabled={savingSmtp} className="text-xs">
              {savingSmtp ? 'Saving…' : 'Save email settings'}
            </Button>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}

export function EmailManagementPage() {
  const { state, updateSettings, testSmtpSettings } = useBuildX();
  const hashTab = useSyncExternalStore(
    subscribeHash,
    getHashSnapshot,
    getServerHashSnapshot,
  );
  const [tabOverride, setTabOverride] = useState<EmailTab | null>(null);
  const [composeTriggerSeq, setComposeTriggerSeq] = useState(0);
  const activeTab: EmailTab = tabOverride ?? hashTab ?? 'mailbox';

  const emailSettings = state.settings.email;
  const directoryCount = getAllDirectoryRecipients(state).length;
  const mailboxCounts = countMailboxFolders(state.mailbox ?? []);

  const summaryCards = [
    {
      label: 'Inbox unread',
      value: String(mailboxCounts.inboxUnread),
      note: `${mailboxCounts.inboxTotal} total inbox · ${mailboxCounts.draftsTotal} drafts`,
      icon: Inbox,
    },
    {
      label: 'Directory reach',
      value: String(directoryCount),
      note: 'Students, HODs & Principals',
      icon: Users,
    },
    {
      label: 'Sender identity',
      value: emailSettings.senderEmail,
      note: emailSettings.senderName,
      icon: Mail,
    },
    {
      label: 'SMTP relay',
      value: `${emailSettings.smtpHost}:${emailSettings.port}`,
      note: 'TLS outbound configured',
      icon: Server,
    },
  ];

  return (
    <div className="space-y-6">
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Email Management
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Manage institutional inbox threads, compose direct messages, dispatch role-formatted
              bulk broadcasts, and configure SMTP relay settings.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('bulk')}
              className="gap-1.5 bg-white text-xs"
            >
              <Radio className="h-3.5 w-3.5" />
              Bulk Broadcast
            </Button>
            <Button
              type="button"
              onClick={() => {
                setTabOverride('mailbox');
                setComposeTriggerSeq((n) => n + 1);
              }}
              className="gap-1.5 text-xs"
            >
              <PenSquare className="h-3.5 w-3.5" />
              Compose Email
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((item) => {
          const Icon = item.icon;
          const isNumericMetric = item.value.length <= 6;
          return (
            <Card key={item.label} className="shadow-none">
              <CardContent className="flex items-start justify-between gap-3 p-5">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-500">{item.label}</p>
                  <p
                    className={
                      isNumericMetric
                        ? 'mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums'
                        : 'mt-2 font-mono text-[13px] font-semibold leading-snug text-slate-900 break-all'
                    }
                  >
                    {item.value}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">{item.note}</p>
                </div>
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--bx-accent-border)] bg-[var(--bx-accent-soft)] text-[var(--bx-accent-soft-text)]">
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setTabOverride(v as EmailTab)}
        className="space-y-5"
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:w-fit">
          <TabsTrigger value="mailbox" className="gap-1.5 px-3.5 py-2 text-xs">
            <Inbox className="h-3.5 w-3.5" />
            Mailbox
          </TabsTrigger>
          <TabsTrigger value="single" className="gap-1.5 px-3.5 py-2 text-xs">
            <Mail className="h-3.5 w-3.5" />
            Targeted Recipients
          </TabsTrigger>
          <TabsTrigger value="bulk" className="gap-1.5 px-3.5 py-2 text-xs">
            <Users className="h-3.5 w-3.5" />
            Bulk Email
          </TabsTrigger>
          <TabsTrigger value="smtp" className="gap-1.5 px-3.5 py-2 text-xs">
            <Server className="h-3.5 w-3.5" />
            Email (SMTP)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mailbox" className="mt-0">
          <MailboxClientPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            composeTriggerSeq={composeTriggerSeq}
          />
        </TabsContent>

        <TabsContent value="single" className="mt-0">
          <SingleEmailPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            smtpHost={emailSettings.smtpHost}
          />
        </TabsContent>

        <TabsContent value="bulk" className="mt-0">
          <BulkEmailPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            smtpHost={emailSettings.smtpHost}
          />
        </TabsContent>

        <TabsContent value="smtp" className="mt-0">
          <SmtpConfigCard
            key={JSON.stringify(emailSettings)}
            initialEmailSettings={emailSettings}
            onSave={(data) => updateSettings('email', data, 'Email (SMTP) Settings')}
            onTest={testSmtpSettings}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
