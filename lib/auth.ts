import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE_NAME = 'buildx_session';

interface SessionPayload {
  sub: string;
  signedOut: boolean;
  iat: number;
}

const globalForAuth = globalThis as unknown as {
  __buildxSessionSecret?: string;
};

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (!globalForAuth.__buildxSessionSecret) {
    globalForAuth.__buildxSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__buildxSessionSecret;
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  if (!password || !salt || !storedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(storedHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  try {
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof decoded.signedOut !== 'boolean' || typeof decoded.sub !== 'string') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function readSessionFromRequest(req: NextRequest): { signedOut: boolean } {
  const cookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(cookie);
  if (!payload) {
    return { signedOut: false };
  }
  return { signedOut: payload.signedOut };
}

export function attachSessionCookie(
  res: NextResponse,
  signedOut: boolean,
  req?: NextRequest,
): void {
  const token = signSessionToken({
    sub: 'surya',
    signedOut,
    iat: Date.now(),
  });
  const isHttps = req
    ? req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:'
    : process.env.NODE_ENV === 'production';

  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    ...(isHttps ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
    `Max-Age=${60 * 60 * 24 * 7}`,
  ];
  res.headers.append('Set-Cookie', cookieParts.join('; '));
}

export function verifyRequestOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const forwardedHost = req.headers.get('x-forwarded-host');
  const host = forwardedHost || req.headers.get('host');
  if (!host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}
