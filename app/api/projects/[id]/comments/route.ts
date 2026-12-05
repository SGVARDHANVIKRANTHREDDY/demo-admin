import { NextRequest, NextResponse } from 'next/server';
import { guardMutation } from '@/lib/api-guard';
import { appendProjectComment } from '@/lib/server-store';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = guardMutation(req);
  if (denied) return denied;
  const { id } = await context.params;

  try {
    const body = (await req.json()) as { text?: string };
    const text = String(body.text ?? '').trim();
    if (!text) {
      return NextResponse.json({ error: 'Comment text is required.' }, { status: 400 });
    }
    const state = await appendProjectComment(id, text);
    if (!state) {
      return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
    }
    return NextResponse.json({ state });
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
}
