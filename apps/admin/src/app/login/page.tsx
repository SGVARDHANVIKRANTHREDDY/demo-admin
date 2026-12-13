import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccess } from "@buildx/auth/server";
import { Button } from "@buildx/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@buildx/ui/components/card";

export const metadata: Metadata = { title: "Staff Sign-In — BuildX Admin" };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const access = await getAccess();
  const sp = await searchParams;
  const nextPath =
    typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//")
      ? sp.next
      : "/";

  if (access) {
    redirect(nextPath);
  }

  const portalUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f7fc] px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">BuildX Admin Console</CardTitle>
          <CardDescription>
            Sign in with your Supabase-backed institutional account to access BuildX administration.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Link href="/" className="block">
            <Button className="w-full">Open Admin Sign-In</Button>
          </Link>
          {portalUrl ? (
            <a
              href={`${portalUrl.replace(/\/$/, "")}/login`}
              className="block"
            >
              <Button variant="outline" className="w-full">
                Sign in via Student Portal SSO
              </Button>
            </a>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}
