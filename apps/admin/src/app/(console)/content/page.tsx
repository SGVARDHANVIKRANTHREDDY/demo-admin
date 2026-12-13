import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Content & Editorial" };

export default async function ContentPage() {
  await requirePermission("content:write");
  return (
    <PlaceholderPage
      title="Content & Announcements"
      description="Editorial news posts, FAQs, campus announcements, and static CMS pages."
      team="admin"
      issue="BUILDX-CONTENT"
      breadcrumbs={[{ label: "Overview", href: "/" }, { label: "Content" }]}
      capabilities={[
        "Publish campus-wide and department-scoped announcements",
        "Schedule and archive public editorial stories",
        "Manage FAQ knowledge base entries",
      ]}
    />
  );
}
