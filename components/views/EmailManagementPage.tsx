
'use client';

import React, { useState, useSyncExternalStore } from 'react';
import {
  Inbox,
  Mail,
  PenSquare,
  Send,
  Upload,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
} from '@/components/ui/card';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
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
    <div
      className="space-y-6"
      style={
        {
          '--bx-accent': '#db2777',
          '--bx-accent-soft': '#fce7f3',
          '--bx-accent-border': '#fbcfe8',
          '--bx-accent-soft-text': '#be185d',
        } as React.CSSProperties
      }
    >
      {/* Page Header */}
      <Card className="border border-pink-200 bg-gradient-to-r from-pink-50 via-white to-rose-50 shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-pink-500" />
              <span className="text-[11px] font-semibold uppercase tracking-widest text-pink-600">
                Communication Center
              </span>
            </div>

            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Email Management
            </h1>

            <p className="mt-1 text-sm text-slate-600">
              Manage institutional inbox threads, compose targeted emails,
              run directory bulk broadcasts, or upload any file for external
              bulk mail.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('bulk')}
              className="gap-1.5 border-pink-200 bg-white text-xs text-pink-700 hover:bg-pink-50"
            >
              <Users className="h-3.5 w-3.5" />
              Bulk Email
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('external-bulk')}
              className="gap-1.5 border-pink-200 bg-white text-xs text-pink-700 hover:bg-pink-50"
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
              className="gap-1.5 bg-pink-600 text-xs text-white hover:bg-pink-700"
            >
              <PenSquare className="h-3.5 w-3.5" />
              Compose Email
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((item) => {
          const Icon = item.icon;
          const isNumericMetric = item.value.length <= 6;

          return (
            <Card
              key={item.label}
              className="border border-slate-200 shadow-none transition-colors hover:border-pink-300"
            >
              <CardContent className="flex items-start justify-between gap-3 p-5">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-500">
                    {item.label}
                  </p>

                  <p
                    className={
                      isNumericMetric
                        ? 'mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums'
                        : 'mt-2 font-mono text-[13px] font-semibold leading-snug text-slate-900 break-all'
                    }
                  >
                    {item.value}
                  </p>

                  <p className="mt-1 truncate text-xs text-slate-500">
                    {item.note}
                  </p>
                </div>

                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-pink-200 bg-pink-50 text-pink-700">
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Email Sections */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setTabOverride(v as EmailTab)}
        className="space-y-5"
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-pink-100 bg-white p-1 sm:w-fit">
          <TabsTrigger
            value="mailbox"
            className="gap-1.5 px-3.5 py-2 text-xs data-active:bg-pink-50 data-active:text-pink-700"
          >
            <Inbox className="h-3.5 w-3.5" />
            Mailbox
          </TabsTrigger>

          <TabsTrigger
            value="single"
            className="gap-1.5 px-3.5 py-2 text-xs data-active:bg-pink-50 data-active:text-pink-700"
          >
            <Mail className="h-3.5 w-3.5" />
            Targeted Recipients
          </TabsTrigger>

          <TabsTrigger
            value="bulk"
            className="gap-1.5 px-3.5 py-2 text-xs data-active:bg-pink-50 data-active:text-pink-700"
          >
            <Users className="h-3.5 w-3.5" />
            Bulk Email
          </TabsTrigger>

          <TabsTrigger
            value="external-bulk"
            className="gap-1.5 px-3.5 py-2 text-xs data-active:bg-pink-50 data-active:text-pink-700"
          >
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
