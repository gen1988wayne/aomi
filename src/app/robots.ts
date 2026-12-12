import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** Search engines and AI assistants that read the public website (SEO / AEO / GEO). */
const WELCOME_CRAWLERS = [
  "Googlebot", "Google-Extended", "Bingbot", "DuckDuckBot", "Applebot", "Applebot-Extended",
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent",
];

/** Public pages can be indexed; owner screens, tablets and per-table/outlet links cannot. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      // Search and AI answer engines are welcome on the public website. They are
      // named so it's explicit, and share one rule group (a crawler follows only
      // the group naming it, so separate groups would drop the disallow list).
      userAgent: ["*", ...WELCOME_CRAWLERS],
      allow: "/",
      disallow: ["/app", "/portal", "/cafe", "/crew", "/admin", "/onboarding", "/auth", "/demo", "/suspended", "/t/", "/k/", "/kiosk/", "/s/", "/p/", "/member/", "/e/", "/api/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
