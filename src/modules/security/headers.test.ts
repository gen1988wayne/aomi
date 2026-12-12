import { describe, expect, it } from "vitest";
import { buildCsp, makeNonce, STATIC_SECURITY_HEADERS } from "./headers";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(name + " "));

describe("buildCsp", () => {
  const csp = buildCsp({ nonce: "abc123", supabaseUrl: "https://xyz.supabase.co" });

  it("only runs scripts carrying this response's nonce", () => {
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(directive(csp, "script-src")).not.toContain("unsafe-inline");
  });

  it("blocks framing, plugins and foreign form posts", () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("base-uri 'self'");
  });

  it("allows Supabase pictures and realtime, and LAN printers over https", () => {
    expect(directive(csp, "img-src")).toContain("https://xyz.supabase.co");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' https: wss://xyz.supabase.co");
  });

  it("allows only the YouTube no-cookie player in frames", () => {
    expect(directive(csp, "frame-src")).toBe("frame-src https://www.youtube-nocookie.com");
  });

  it("upgrades http requests in production only", () => {
    expect(csp).toContain("upgrade-insecure-requests");
    const dev = buildCsp({ nonce: "n", supabaseUrl: "http://127.0.0.1:54321", dev: true });
    expect(dev).not.toContain("upgrade-insecure-requests");
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws://127.0.0.1:54321");
  });

  it("ignores a missing or broken Supabase URL", () => {
    expect(directive(buildCsp({ nonce: "n" }), "img-src")).toBe("img-src 'self' data: blob:");
    expect(directive(buildCsp({ nonce: "n", supabaseUrl: "not a url" }), "connect-src")).toBe("connect-src 'self' https:");
  });
});

describe("makeNonce", () => {
  it("is random base64 of 16 bytes", () => {
    const a = makeNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(makeNonce()).not.toBe(a);
  });
});

describe("static headers", () => {
  it("sets HSTS, nosniff, deny framing and a referrer policy", () => {
    const keys = Object.fromEntries(STATIC_SECURITY_HEADERS.map((h) => [h.key, h.value]));
    expect(keys["Strict-Transport-Security"]).toMatch(/max-age=\d{8}/);
    expect(keys["X-Content-Type-Options"]).toBe("nosniff");
    expect(keys["X-Frame-Options"]).toBe("DENY");
    expect(keys["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(keys["Permissions-Policy"]).toContain("camera=(self)");
  });
});
