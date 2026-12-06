import { NextRequest, NextResponse } from 'next/server';
import { listActiveAssignees, listAllUsersPublic, readSessionFromRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  const mode = req.nextUrl.searchParams.get('mode') ?? 'assignees';

  if (mode === 'signin') {
    if (process.env.BUILDX_HIDE_ACCOUNT_LIST === 'true') {
      return NextResponse.json({ accounts: [] });
    }
    const all = listAllUsersPublic().filter((u) => u.active);
    const featured = [
      ...all.filter((u) => u.role === 'super_admin'),
      ...all.filter((u) => u.role === 'admin'),
      ...all.filter((u) => u.role === 'principal').slice(0, 2),
      ...all.filter((u) => u.role === 'hod').slice(0, 4),
      ...all.filter((u) => u.role === 'student').slice(0, 6),
    ];
    return NextResponse.json({ accounts: featured });
  }

  if (session.signedOut || !session.user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  if (session.user.role === 'student') {
    return NextResponse.json({ error: 'Insufficient permissions.' }, { status: 403 });
  }

  const assignees = listActiveAssignees();
  return NextResponse.json({ assignees });
}

