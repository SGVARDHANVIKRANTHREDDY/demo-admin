'use client';

import React, { useState } from 'react';
import { ArrowLeft, Download, Eye, FileText, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label, Separator, Textarea } from '@/components/ui/input-primitives';
import { useBuildX } from '@/context/BuildXContext';
import { formatDisplayDate, getProjectVerificationRecords } from '@/lib/analytics';
import { AvatarMonogram, EmptyState, StatusTag } from '@/components/common/UiPrimitives';
import { ProjectDecisionEmailModal } from '@/components/modals/ProjectDecisionEmailModal';
import type { ProjectDocument, ProjectStatus } from '@/types/buildx';

export function ProjectDetailPage({ projectId }: { projectId: string }) {
  const { state, navigate, addProjectComment, showToast } = useBuildX();
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ProjectDocument | null>(null);
  const [decisionStatus, setDecisionStatus] = useState<ProjectStatus | null>(null);

  const project = state.projects.find((p) => p.id === projectId);
  const verificationRecord = project
    ? (getProjectVerificationRecords([project])[0] ?? null)
    : null;

  if (!project) {
    return (
      <Card className="shadow-none">
        <EmptyState
          title="Project submission not found"
          description="The requested submission could not be located."
          actionLabel="Back to approvals"
          onAction={() => navigate('/projects')}
        />
      </Card>
    );
  }

  const handleDownload = (doc: ProjectDocument) => {
    const a = document.createElement('a');
    a.href = `/api/projects/${encodeURIComponent(project.id)}/documents/${encodeURIComponent(doc.id)}`;
    a.download = doc.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Downloaded ${doc.name}`);
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setPostingComment(true);
    const ok = await addProjectComment(project.id, commentText);
    setPostingComment(false);
    if (ok) {
      setCommentText('');
    }
  };

  return (
    <div className="space-y-6">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => navigate('/projects')}
        className="gap-1.5 px-2 text-xs text-slate-600"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to approvals
      </Button>

      <Card className="bx-page-banner border shadow-none">
        <CardContent className="flex flex-col gap-4 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <StatusTag status={project.status} />
              <span className="font-mono text-slate-600">ID: {project.code}</span>
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900">
              {project.title}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDecisionStatus('Under Review')}
              className="bg-white text-xs"
            >
              Mark under review
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDecisionStatus('Revision Required')}
              className="bg-white text-xs"
            >
              Request revision
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => setDecisionStatus('Rejected')}
              className="text-xs"
            >
              Reject
            </Button>
            <Button
              type="button"
              onClick={() => setDecisionStatus('Approved')}
              className="text-xs"
            >
              Approve
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-900">Abstract</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-slate-600">{project.abstract}</p>
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Submitted documents
              </CardTitle>
              <span className="text-xs text-slate-500 tabular-nums">
                {project.documents.length} file(s) attached
              </span>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-slate-100">
                {project.documents.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                        <FileText className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-slate-900">{doc.name}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {doc.sizeLabel} · {doc.pages} pages
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview ${doc.name}`}
                        onClick={() => setPreviewDoc(doc)}
                        className="gap-1.5 text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Download ${doc.name}`}
                        onClick={() => handleDownload(doc)}
                        className="gap-1.5 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Review comments
              </CardTitle>
              <CardDescription className="text-xs">
                Comments are visible to the student and supervisor.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {project.comments.length > 0 && (
                <ul className="mb-4 space-y-3">
                  {project.comments.map((c) => (
                    <li
                      key={c.id}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          {c.author} · <span className="font-normal text-slate-500">{c.role}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {c.timestamp}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{c.text}</p>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={handlePostComment} className="space-y-3">
                <Label htmlFor="review-comment" className="text-xs">
                  Add a comment
                </Label>
                <Textarea
                  id="review-comment"
                  rows={3}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write feedback for the student…"
                />
                <Button
                  type="submit"
                  disabled={!commentText.trim() || postingComment}
                  className="text-xs"
                >
                  {postingComment ? 'Posting…' : 'Post comment'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Project information
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-3 pb-4">
                <AvatarMonogram name={project.studentName} size="md" tone="accent" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">{project.studentName}</p>
                  <p className="font-mono text-[11px] text-slate-500">{project.studentId}</p>
                </div>
              </div>
              <Separator className="mb-4" />
              <dl className="space-y-3 text-xs">
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Department</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {project.departmentCode} · {project.departmentName}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Category</dt>
                  <dd className="text-right font-medium text-slate-900">{project.category}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Supervisor</dt>
                  <dd className="text-right font-medium text-slate-900">{project.supervisor}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Submitted</dt>
                  <dd className="text-right font-medium text-slate-900 tabular-nums">
                    {formatDisplayDate(project.submittedDate)}
                  </dd>
                </div>
                {project.contributors && project.contributors.length > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Team</dt>
                    <dd className="text-right font-medium text-slate-900">
                      {project.contributors.map((c) => c.name).join(', ')}
                    </dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Verification record
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs">
              {verificationRecord ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <AvatarMonogram name={verificationRecord.verifierName} size="sm" tone="accent" />
                      <div>
                        <p className="font-semibold text-slate-900">
                          {verificationRecord.verifierName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {verificationRecord.verifierRole}
                        </p>
                      </div>
                    </div>
                    <StatusTag status={verificationRecord.decision} />
                  </div>
                  <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                    Verified on {verificationRecord.verifiedAt}
                  </p>
                  {verificationRecord.note && (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-slate-700">
                      {verificationRecord.note}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-slate-500">
                  Awaiting admin verification decision.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Approval history
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-4">
                {project.history.map((item) => (
                  <li
                    key={item.id}
                    className="border-b border-slate-100 pb-3 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{item.action}</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {item.timestamp}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">by {item.actor}</p>
                    {item.note && <p className="mt-1 text-xs text-slate-600">{item.note}</p>}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={Boolean(previewDoc)} onOpenChange={(open) => !open && setPreviewDoc(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{previewDoc?.name ?? 'Document preview'}</DialogTitle>
            <DialogDescription>
              {previewDoc ? `${previewDoc.sizeLabel} · ${previewDoc.pages} pages` : ''}
            </DialogDescription>
          </DialogHeader>
          {previewDoc && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm leading-relaxed text-slate-700">
                <p className="text-xs font-semibold text-slate-900">Document summary</p>
                <p className="mt-2">{previewDoc.summary}</p>
                <p className="mt-4 text-xs font-semibold text-slate-900">Submission context</p>
                <p className="mt-1 text-xs text-slate-600">
                  Submitted by {project.studentName} ({project.studentId}) under supervision of{' '}
                  {project.supervisor}.
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPreviewDoc(null)}>
                  Close
                </Button>
                <Button type="button" onClick={() => handleDownload(previewDoc)}>
                  Download copy
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ProjectDecisionEmailModal
        project={decisionStatus ? project : null}
        targetStatus={decisionStatus}
        onClose={() => setDecisionStatus(null)}
      />
    </div>
  );
}
