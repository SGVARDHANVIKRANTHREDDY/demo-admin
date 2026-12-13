import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Tags & Taxonomy" };

export default async function TaxonomyPage() {
  await requirePermission("taxonomy:write");
  return (
    <PlaceholderPage
      title="Tags & Taxonomy"
      description="Manage canonical project tags, technology stacks, and normalized skill taxonomies."
      team="admin"
      issue="BUILDX-TAXONOMY"
      breadcrumbs={[{ label: "Projects", href: "/projects" }, { label: "Taxonomy" }]}
      capabilities={[
        "Create and merge normalized tech stacks and skill tags",
        "Feature curated showcase tags",
        "Audit tag utilization across student submissions",
      ]}
    />
  );
}
