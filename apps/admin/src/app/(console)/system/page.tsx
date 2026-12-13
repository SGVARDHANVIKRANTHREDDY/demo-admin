import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Jobs & System Health" };

export default async function SystemPage() {
  await requirePermission("system:read");
  return (
    <PlaceholderPage
      title="Jobs & System Health"
      description="Background queue status, Supabase connection diagnostics, and cron dispatch telemetry."
      team="platform"
      issue="BUILDX-SYSTEM"
      breadcrumbs={[{ label: "Settings", href: "/settings" }, { label: "System" }]}
      capabilities={[
        "Monitor outbox and pgmq worker health",
        "Verify Supabase SSR/admin configuration without secret exposure",
        "Inspect email batch retries and cron execution logs",
      ]}
    />
  );
}
