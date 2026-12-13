import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Showcase & Featured" };

export default async function ShowcasePage() {
  await requirePermission("showcase:write");
  return (
    <PlaceholderPage
      title="Showcase & Featured"
      description="Home hero carousel, staff picks, and curated project collections for buildxsvce.me."
      team="admin"
      issue="BUILDX-SHOWCASE"
      breadcrumbs={[{ label: "Overview", href: "/" }, { label: "Showcase" }]}
      capabilities={[
        "Reorder home hero slots and editorial picks",
        "Manage public project collections and themes",
        "Trigger public showcase cache revalidation",
      ]}
    />
  );
}
