const BASE = "https://aomi.invalid";

/**
 * Only allow same-site relative paths as post-login redirects. Blocks
 * "//evil.com", "/\evil.com" and tricks browsers undo, like a hidden tab or
 * newline ("/<tab>/evil.com" is read as "//evil.com").
 */
export function safeNextPath(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  // Control characters and spaces never belong in our paths; browsers drop some of them silently.
  if (!value.startsWith("/") || /[\u0000- \u007f\\]/.test(value)) return fallback;
  if (value.startsWith("//")) return fallback;
  // Read it the way a browser would: it must stay on this site.
  try {
    const u = new URL(value, BASE);
    if (u.origin !== BASE) return fallback;
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return fallback;
  }
}
