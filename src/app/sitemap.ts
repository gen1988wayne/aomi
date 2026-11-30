import type { MetadataRoute } from "next";
import { HELP_TOPICS } from "@/modules/help/topics";
import { SITE_URL } from "@/lib/site";

/** Public pages for search engines. Language is chosen per visitor, so each page has one URL. */
export default function sitemap(): MetadataRoute.Sitemap {
  const page = (path: string, priority: number): MetadataRoute.Sitemap[number] => ({ url: `${SITE_URL}${path}`, priority });
  return [
    page("/", 1),
    page("/signup", 0.8),
    page("/help", 0.6),
    ...HELP_TOPICS.map((t) => page(`/help/${t.id}`, 0.4)),
    page("/privacy", 0.3),
    page("/terms", 0.3),
    page("/login", 0.2),
  ];
}
