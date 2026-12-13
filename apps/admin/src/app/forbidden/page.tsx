import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@buildx/ui/components/button";

export const metadata: Metadata = { title: "403 Forbidden — BuildX Admin" };

export default function ForbiddenPage() {
  const portalUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "/";

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="font-mono text-sm text-slate-500">403</p>
      <h1 className="font-display text-2xl font-semibold text-slate-900">
        Staff access required
      </h1>
      <p className="text-sm text-slate-600">
        Your account does not hold the required administrative role or permission scope for this
        view.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href="/">
          <Button variant="outline">Return to Console</Button>
        </Link>
        {portalUrl !== "/" ? (
          <a href={portalUrl}>
            <Button variant="ghost">Go to Portal</Button>
          </a>
        ) : null}
      </div>
    </main>
  );
}
