import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import { resetServerDatabase } from '@/lib/server-store';

export async function POST(req: NextRequest) {
  const denied = guardMutation(req);
  if (denied) return denied;
  const state = await resetServerDatabase();
  return NextResponse.json({ state });
}
