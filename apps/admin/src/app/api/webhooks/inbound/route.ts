import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "Inbound Cloudflare email webhook is disabled in standalone mode until canonical inbox_threads tables and INBOUND_EMAIL_SECRET are active.",
    },
    { status: 410 },
  );
}
