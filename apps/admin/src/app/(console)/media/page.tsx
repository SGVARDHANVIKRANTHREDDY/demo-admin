import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Media Library" };

export default async function MediaPage() {
  await requirePermission("media:write");
  return (
    <PlaceholderPage
      title="Media Library"
      description="Inspect private and media bucket uploads across posters, org banners, and attachments."
      team="platform"
      issue="BUILDX-MEDIA"
      breadcrumbs={[{ label: "Platform", href: "/settings" }, { label: "Media" }]}
      capabilities={[
        "Browse stored_files registry across buildx-media and buildx-private",
        "Audit signed URL access and cleanup orphaned uploads",
        "Bridge cleanly with Cloudflare R2 when deployed in monorepo",
      ]}
    />
  );
}
