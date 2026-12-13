import type { Metadata } from "next";
import { requirePermission } from "@buildx/auth/server";
import { PlaceholderPage } from "@buildx/ui/blocks/placeholder-page";

export const metadata: Metadata = { title: "API Keys & Webhooks" };

export default async function ApiKeysPage() {
  await requirePermission("api_keys:write");
  return (
    <PlaceholderPage
      title="API Keys & Webhooks"
      description="Manage hashed service API tokens, outbound webhook endpoints, and delivery logs."
      team="platform"
      issue="BUILDX-API-KEYS"
      breadcrumbs={[{ label: "Settings", href: "/settings" }, { label: "API Keys" }]}
      capabilities={[
        "Issue prefix-hashed API credentials with scoped access",
        "Configure signed outbound webhook subscriptions",
        "Inspect cron and webhook secret health diagnostics",
      ]}
    />
  );
}
