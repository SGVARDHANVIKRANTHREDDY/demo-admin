export function buildCsp(opts: {
  nonce: string;
  supabaseUrl?: string;
  extraConnect?: string[];
  extraFrame?: string[];
  extraImg?: string[];
}) {
  const isDev = process.env.NODE_ENV !== "production";
  let supabaseOrigin = "";
  let wss = "";
  if (opts.supabaseUrl) {
    try {
      const supabase = new URL(opts.supabaseUrl);
      supabaseOrigin = supabase.origin;
      wss = `${supabase.protocol === "https:" ? "wss" : "ws"}://${supabase.host}`;
    } catch {
      supabaseOrigin = "";
    }
  }

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${opts.nonce}'`,
      "'strict-dynamic'",
      "'unsafe-inline'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "img-src": [
      "'self'",
      "blob:",
      "data:",
      ...(supabaseOrigin ? [supabaseOrigin] : []),
      ...(opts.extraImg ?? []),
    ],
    "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
    "connect-src": [
      "'self'",
      ...(supabaseOrigin ? [supabaseOrigin, wss] : []),
      ...(opts.extraConnect ?? []),
    ],
    "frame-src": ["'self'", ...(opts.extraFrame ?? [])],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "object-src": ["'none'"],
  };

  const policy = Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ");
  return isDev ? policy : `${policy}; upgrade-insecure-requests`;
}

export function createNonce() {
  return btoa(crypto.randomUUID());
}

export const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
] as const;
