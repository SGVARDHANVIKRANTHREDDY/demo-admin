import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Badges & Recognition" };

export default async function BadgesPage() {
  await requirePermission("badges:write");
  return (
    <PlaceholderPage
      title="Badges & Achievements"
      description="Define student achievement badges, competition awards, and verified milestones."
      team="admin"
      issue="BUILDX-BADGES"
      breadcrumbs={[{ label: "Events", href: "/events" }, { label: "Badges" }]}
      capabilities={[
        "Create and categorize merit badges",
        "Award badges to verified student profiles",
        "Sync public recognition with portal portfolios",
      ]}
    />
  );
}
