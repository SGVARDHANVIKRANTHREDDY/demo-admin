import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "Resend webhook endpoint is disabled until canonical email_events tables and RESEND_WEBHOOK_SECRET verification are active.",
    },
    { status: 410 },
  );
}
