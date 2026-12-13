import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return NextResponse.json(
      {
        error:
          "Cron dispatch endpoint is inactive until CRON_SECRET and canonical outbox/pgmq tables are configured.",
      },
      { status: 410 },
    );
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expected);
  const authorized = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized cron trigger." }, { status: 401 });
  }

  return NextResponse.json(
    {
      ok: true,
      note: "Cron endpoint authenticated; standalone demo-admin dispatches email batches directly via /api/email/batches.",
    },
    { status: 200 },
  );
}
