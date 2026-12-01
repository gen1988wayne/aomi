import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/modules/i18n/request.ts");

/**
 * Security headers on every page.
 * - No other site may show AOMI inside a frame (stops "clickjacking": a fake
 *   page laying invisible cashier buttons under its own).
 * - Referrer: other sites only see "aomi…", never the full URL, so the secret
 *   table / kitchen / queue tokens in our URLs don't leak through links.
 * - Browser features: camera (QR scanner), USB (receipt printer) and screen
 *   wake lock (kitchen) for AOMI itself only; nothing else.
 */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), usb=(self), screen-wake-lock=(self), microphone=(), geolocation=(), payment=(), browsing-topics=()",
  },
];

// Cache Components is off: POS screens are live, per-user data on every request.
const nextConfig: NextConfig = {
  // Pickup payment screenshots are uploaded through a server action (shrunk in the browser first).
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  // The service worker must always be re-checked so updates reach tablets.
  // The AOMI team console moved from /admin to /crew.
  async redirects() {
    return [
      { source: "/admin", destination: "/crew", permanent: false },
      { source: "/admin/:path*", destination: "/crew/:path*", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
