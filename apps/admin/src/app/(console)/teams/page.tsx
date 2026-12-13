import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Teams & Collaborations" };

export default async function TeamsPage() {
  await requirePermission("teams:read");
  return (
    <PlaceholderPage
      title="Teams"
      description="Institutional project team rosters, membership invites, and collaboration workspaces."
      team="admin"
      issue="BUILDX-TEAMS"
      breadcrumbs={[{ label: "Organizations", href: "/organizations" }, { label: "Teams" }]}
      capabilities={[
        "Inspect student project teams and invite histories",
        "Reassign team leads and dissolve stale teams",
        "Link teams directly to project approval records",
      ]}
    />
  );
}
