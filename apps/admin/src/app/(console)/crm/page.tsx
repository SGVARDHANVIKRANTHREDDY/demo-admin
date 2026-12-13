import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Partnerships & CRM" };

export default async function CrmPage() {
  await requirePermission("crm:write");
  return (
    <PlaceholderPage
      title="Industry Partnerships & CRM"
      description="External recruiter, sponsor, and industry partner pipelines."
      team="admin"
      issue="BUILDX-CRM"
      breadcrumbs={[{ label: "Overview", href: "/" }, { label: "CRM" }]}
      capabilities={[
        "Track partner organizations, contacts, and MoU stages",
        "Provision invited external partner accounts",
        "Log partnership activities and sponsorship deals",
      ]}
    />
  );
}
