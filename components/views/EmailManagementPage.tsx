'use client';

import React, { useState, useSyncExternalStore } from 'react';
import {
  Inbox,
  LayoutTemplate,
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
import {
  EmailTemplatesPanel,
  type TemplateDispatchTarget,
} from '@/components/settings/EmailTemplatesPanel';
import { ExternalBulkEmailPanel } from '@/components/settings/ExternalBulkEmailPanel';
import { MailboxClientPanel } from '@/components/settings/MailboxClientPanel';
import { SingleEmailPanel } from '@/components/settings/SingleEmailPanel';
import { useBuildX } from '@/context/BuildXContext';
import {
  countMailboxFolders,
  getAllDirectoryRecipients,
} from '@/lib/analytics';
import type { EmailTemplate } from '@/types/buildx';

type EmailTab = 'mailbox' | 'templates' | 'single' | 'bulk' | 'external-bulk';

interface EmailDraftState {
  subject: string;
  body: string;
  templateTitle: string | null;
}

const EMPTY_DRAFT: EmailDraftState = {
  subject: '',
  body: '',
  templateTitle: null,
};

function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

function getHashSnapshot(): EmailTab | null {
  const hash = window.location.hash;

  if (hash === '#external-bulk-mail') return 'external-bulk';
  if (hash === '#bulk-email') return 'bulk';
  if (hash === '#single-email') return 'single';
  if (hash === '#templates' || hash === '#email-templates') return 'templates';
  if (hash === '#mailbox') return 'mailbox';

  return null;
}

function getServerHashSnapshot(): EmailTab | null {
  return null;
}

export function EmailManagementPage() {
  const { state, showToast } = useBuildX();

  const hashTab = useSyncExternalStore(
    subscribeHash,
    getHashSnapshot,
    getServerHashSnapshot,
  );

  const [tabOverride, setTabOverride] = useState<EmailTab | null>(null);
  const [composeTriggerSeq, setComposeTriggerSeq] = useState(0);

  const [singleDraft, setSingleDraft] = useState<EmailDraftState>(EMPTY_DRAFT);
  const [bulkDraft, setBulkDraft] = useState<EmailDraftState>(EMPTY_DRAFT);
  const [externalDraft, setExternalDraft] = useState<EmailDraftState>(EMPTY_DRAFT);

  const activeTab: EmailTab = tabOverride ?? hashTab ?? 'mailbox';

  const emailSettings = state.settings.email;
  const directoryCount = getAllDirectoryRecipients(state).length;
  const mailboxCounts = countMailboxFolders(state.mailbox ?? []);
  const templateCount = state.emailTemplates?.length ?? 0;

  const handleUseTemplate = (
    template: EmailTemplate,
    target: TemplateDispatchTarget,
  ) => {
    const nextDraft: EmailDraftState = {
      subject: template.subject,
      body: template.body,
      templateTitle: template.title,
    };

    if (target === 'single') {
      setSingleDraft(nextDraft);
      setTabOverride('single');
      showToast(`Loaded "${template.title}" into Targeted Recipients.`);
    } else if (target === 'bulk') {
      setBulkDraft(nextDraft);
      setTabOverride('bulk');
      showToast(`Loaded "${template.title}" into Bulk Mail.`);
    } else {
      setExternalDraft(nextDraft);
      setTabOverride('external-bulk');
      showToast(`Loaded "${template.title}" into External Bulk Mail.`);
    }
  };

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
      note: `${templateCount} reusable templates available`,
      icon: Send,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Email Management
            </h1>

            <p className="mt-1 text-sm text-slate-600">
              Manage institutional inbox threads, build reusable templates, compose
              targeted emails, run directory bulk broadcasts, or upload any file for
              external bulk mail.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('templates')}
              className="bx-accent-outline-btn gap-1.5 whitespace-nowrap text-xs"
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              Templates
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('bulk')}
              className="bx-accent-outline-btn gap-1.5 whitespace-nowrap text-xs"
            >
              <Users className="h-3.5 w-3.5" />
              Bulk Email
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setTabOverride('external-bulk')}
              className="bx-accent-outline-btn gap-1.5 whitespace-nowrap text-xs"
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
              className="bx-accent-btn gap-1.5 whitespace-nowrap text-xs"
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
              className="border border-slate-200 bg-white shadow-none transition-colors hover:border-[var(--bx-accent-border)]"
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

                <span className="bx-accent-icon inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border">
                  <Icon className="h-4 w-4" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Email Sections: Mailbox -> Templates -> Targeted Recipients -> Bulk Email -> External Bulk Mail */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setTabOverride(v as EmailTab)}
        className="space-y-5"
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-[var(--bx-accent-border)] bg-white p-1 sm:w-fit">
          <TabsTrigger
            value="mailbox"
            className="gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs data-active:bg-[var(--bx-accent-soft)] data-active:text-[var(--bx-accent-soft-text)]"
          >
            <Inbox className="h-3.5 w-3.5" />
            Mailbox
          </TabsTrigger>

          <TabsTrigger
            value="templates"
            className="gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs data-active:bg-[var(--bx-accent-soft)] data-active:text-[var(--bx-accent-soft-text)]"
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
            <span>Templates</span>
            <span className="font-mono text-[11px] tabular-nums opacity-75">
              ({templateCount})
            </span>
          </TabsTrigger>

          <TabsTrigger
            value="single"
            className="gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs data-active:bg-[var(--bx-accent-soft)] data-active:text-[var(--bx-accent-soft-text)]"
          >
            <Mail className="h-3.5 w-3.5" />
            Targeted Recipients
          </TabsTrigger>

          <TabsTrigger
            value="bulk"
            className="gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs data-active:bg-[var(--bx-accent-soft)] data-active:text-[var(--bx-accent-soft-text)]"
          >
            <Users className="h-3.5 w-3.5" />
            Bulk Email
          </TabsTrigger>

          <TabsTrigger
            value="external-bulk"
            className="gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs data-active:bg-[var(--bx-accent-soft)] data-active:text-[var(--bx-accent-soft-text)]"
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

        <TabsContent value="templates" className="mt-0">
          <EmailTemplatesPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            onUseTemplate={handleUseTemplate}
          />
        </TabsContent>

        <TabsContent value="single" className="mt-0">
          <SingleEmailPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            smtpHost={emailSettings.smtpHost}
            subject={singleDraft.subject}
            body={singleDraft.body}
            onSubjectChange={(value) =>
              setSingleDraft((prev) => ({ ...prev, subject: value }))
            }
            onBodyChange={(value) =>
              setSingleDraft((prev) => ({ ...prev, body: value }))
            }
            appliedTemplateTitle={singleDraft.templateTitle}
            onDismissTemplate={() =>
              setSingleDraft((prev) => ({ ...prev, templateTitle: null }))
            }
          />
        </TabsContent>

        <TabsContent value="bulk" className="mt-0">
          <BulkEmailPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            smtpHost={emailSettings.smtpHost}
            subject={bulkDraft.subject}
            body={bulkDraft.body}
            onSubjectChange={(value) =>
              setBulkDraft((prev) => ({ ...prev, subject: value }))
            }
            onBodyChange={(value) =>
              setBulkDraft((prev) => ({ ...prev, body: value }))
            }
            appliedTemplateTitle={bulkDraft.templateTitle}
            onDismissTemplate={() =>
              setBulkDraft((prev) => ({ ...prev, templateTitle: null }))
            }
          />
        </TabsContent>

        <TabsContent value="external-bulk" className="mt-0">
          <ExternalBulkEmailPanel
            senderName={emailSettings.senderName}
            senderEmail={emailSettings.senderEmail}
            smtpHost={emailSettings.smtpHost}
            subject={externalDraft.subject}
            body={externalDraft.body}
            onSubjectChange={(value) =>
              setExternalDraft((prev) => ({ ...prev, subject: value }))
            }
            onBodyChange={(value) =>
              setExternalDraft((prev) => ({ ...prev, body: value }))
            }
            appliedTemplateTitle={externalDraft.templateTitle}
            onDismissTemplate={() =>
              setExternalDraft((prev) => ({ ...prev, templateTitle: null }))
            }
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
