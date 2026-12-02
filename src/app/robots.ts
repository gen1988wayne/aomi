import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** Public pages can be indexed; owner screens, tablets and per-table/outlet links cannot. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app", "/portal", "/cafe", "/crew", "/admin", "/onboarding", "/auth", "/demo", "/suspended", "/t/", "/k/", "/kiosk/", "/s/", "/p/", "/member/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
