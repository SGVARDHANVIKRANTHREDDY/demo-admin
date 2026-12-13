import { Construction } from "lucide-react";
import * as React from "react";
import { Badge } from "../components/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/card";
import { type Crumb, PageHeader } from "./page-header";
import { EmptyState } from "./states";

export function PlaceholderPage({
  title,
  description,
  team,
  issue,
  breadcrumbs,
  capabilities = [],
  actions,
}: {
  title: string;
  description: string;
  team: "web" | "portal" | "admin" | "platform";
  issue?: string;
  breadcrumbs?: Crumb[];
  capabilities?: string[];
  actions?: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        breadcrumbs={breadcrumbs}
        actions={actions}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <EmptyState
          className="lg:col-span-2"
          icon={Construction}
          title={`Pending monorepo schema integration (${team})`}
          description={
            <>
              This canonical BUILDX route and RBAC guard are aligned. Full interactive backing
              activates once the corresponding PostgreSQL tables are merged into your Supabase
              project
              {issue ? (
                <>
                  {" "}
                  (tracked as <span className="font-mono">{issue}</span>)
                </>
              ) : null}
              .
            </>
          }
        />
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Scope <Badge variant="secondary">{team}</Badge>
            </CardTitle>
            <CardDescription>Capabilities defined in canonical BUILDX platform spec</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-600">
              {capabilities.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
