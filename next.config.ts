import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { STATIC_SECURITY_HEADERS } from "./src/modules/security/headers";

const withNextIntl = createNextIntlPlugin("./src/modules/i18n/request.ts");

// Cache Components is off: POS screens are live, per-user data on every request.
const nextConfig: NextConfig = {
  // Pickup payment screenshots are uploaded through a server action (shrunk in the browser first).
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  poweredByHeader: false,
  // The AOMI team console moved from /admin to /crew.
  async redirects() {
    return [
      { source: "/admin", destination: "/crew", permanent: false },
      { source: "/admin/:path*", destination: "/crew/:path*", permanent: false },
    ];
  },
  async headers() {
    return [
      // Security headers on every route; the CSP is per request (src/proxy.ts).
      { source: "/:path*", headers: STATIC_SECURITY_HEADERS },
      // The service worker must always be re-checked so updates reach tablets.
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
