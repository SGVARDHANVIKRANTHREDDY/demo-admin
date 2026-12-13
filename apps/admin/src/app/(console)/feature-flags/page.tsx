import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "Feature Flags" };

export default async function FeatureFlagsPage() {
  await requirePermission("feature_flags:write");
  return (
    <PlaceholderPage
      title="Feature Flags"
      description="Control gradual rollouts and kill-switches across Web, Portal, and Admin."
      team="platform"
      issue="BUILDX-FLAGS"
      breadcrumbs={[{ label: "Settings", href: "/settings" }, { label: "Feature Flags" }]}
      capabilities={[
        "Toggle platform feature gates with audit trail",
        "Restrict preview rollouts by role or department",
        "Sync runtime flags with platform_settings",
      ]}
    />
  );
}
