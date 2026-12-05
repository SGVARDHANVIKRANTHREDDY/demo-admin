'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Inbox, Mail, PenSquare, Send, Upload, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BulkEmailPanel } from '@/components/settings/BulkEmailPanel';
import { ExternalBulkEmailPanel } from '@/components/settings/ExternalBulkEmailPanel';
import { MailboxClientPanel } from '@/components/settings/MailboxClientPanel';
import { SingleEmailPanel } from '@/components/settings/SingleEmailPanel';
import { useBuildX } from '@/context/BuildXContext';
import {
  countMailboxFolders,
  getAllDirectoryRecipients,
} from '@/lib/analytics';

type EmailTab = 'mailbox' | 'single' | 'bulk' | 'external-bulk';

function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

function getHashSnapshot(): EmailTab | null {
  const hash = window.location.hash;
  if (hash === '#external-bulk-mail') return 'external-bulk';
  if (hash === '#bulk-email') return 'bulk';
  if (hash === '#single-email') return 'single';
  if (hash === '#mailbox') return 'mailbox';
  return null;
}

function getServerHashSnapshot(): EmailTab | null {
  return null;
}

export function EmailManagementPage() {
  const { state } = useBuildX();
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
      label: 'Dispatched campaigns',
      value: String(state.emailLogs.length),
      note: 'Internal & external broadcasts',
      icon: Send,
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
              Manage institutional inbox threads, compose targeted emails, run directory bulk
              broadcasts, or upload any file for external bulk mail.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('bulk')}
              className="gap-1.5 bg-white text-xs"
            >
              <Users className="h-3.5 w-3.5" />
              Bulk Email
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('external-bulk')}
              className="gap-1.5 bg-white text-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              External Bulk Mail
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
          <TabsTrigger value="external-bulk" className="gap-1.5 px-3.5 py-2 text-xs">
            <Upload className="h-3.5 w-3.5" />
            External Bulk Mail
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

        <TabsContent value="external-bulk" className="mt-0">
          <ExternalBulkEmailPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            smtpHost={emailSettings.smtpHost}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
