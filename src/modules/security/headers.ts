/**
 * Security headers for every AOMI page.
 *
 * - The Content-Security-Policy is built per request with a fresh nonce
 *   (src/proxy.ts), so only scripts Next.js itself renders can run: an
 *   injected <script> (e.g. through a menu item name) is blocked.
 * - The other headers are fixed and set in next.config.ts.
 */

export type CspOptions = {
  nonce: string;
  /** NEXT_PUBLIC_SUPABASE_URL: storage pictures, uploads and realtime. */
  supabaseUrl?: string;
  /** next dev needs eval (React debugging) and a websocket for hot reload. */
  dev?: boolean;
};

function supabaseOrigins(url: string | undefined): { https: string[]; wss: string[] } {
  if (!url) return { https: [], wss: [] };
  try {
    const u = new URL(url);
    return { https: [u.origin], wss: [`${u.protocol === "http:" ? "ws:" : "wss:"}//${u.host}`] };
  } catch {
    return { https: [], wss: [] };
  }
}

export function buildCsp({ nonce, supabaseUrl, dev = false }: CspOptions): string {
  const sb = supabaseOrigins(supabaseUrl);
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'strict-dynamic': scripts loaded by a trusted (nonced) script may load more.
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    // Inline style attributes are used across the UI; styles cannot run code.
    "style-src": ["'self'", "'unsafe-inline'"],
    // data:/blob: = generated QR codes and photo previews before upload.
    "img-src": ["'self'", "data:", "blob:", ...sb.https],
    "font-src": ["'self'", "data:"],
    // https: is needed for Epson printers on the shop network (https://192.168.x.x).
    "connect-src": ["'self'", "https:", ...sb.wss, ...(dev ? ["ws:"] : [])],
    "media-src": ["'self'", "data:", "blob:"],
    "frame-src": ["https://www.youtube-nocookie.com"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    // Nobody may show AOMI inside their own page (clickjacking).
    "frame-ancestors": ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

/** A random nonce for one response (base64, 128 bits). Works in the Edge and Node runtimes. */
export function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export const PERMISSIONS_POLICY = [
  "camera=(self)", // QR scanner (member cards, vouchers, kitchen pairing)
  "usb=(self)", // USB receipt printers (WebUSB)
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "serial=()",
  "bluetooth=()",
  "hid=()",
  "browsing-topics=()",
].join(", ");

/** Fixed headers for all routes (next.config.ts). */
export const STATIC_SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Older browsers that ignore CSP frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  // Table and kitchen links carry secret tokens: other sites only ever see our domain.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];
