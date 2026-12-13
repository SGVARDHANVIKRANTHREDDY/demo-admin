import type { NextRequest } from "next/server";
import { buildCsp, createNonce, SECURITY_HEADERS } from "@buildx/auth/csp";
import { updateSession } from "@buildx/auth/proxy";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/webhooks/") || pathname.startsWith("/api/cron/")) {
    return;
  }

  const response = await updateSession(request);
  const nonce = createNonce();
  const csp = buildCsp({
    nonce,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });

  response.headers.set("x-nonce", nonce);
  response.headers.set("Content-Security-Policy", csp);
  for (const h of SECURITY_HEADERS) {
    response.headers.set(h.key, h.value);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
