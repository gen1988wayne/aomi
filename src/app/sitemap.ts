import type { MetadataRoute } from "next";
import { HELP_TOPICS } from "@/modules/help/topics";
import { SITE_URL } from "@/lib/site";
import { LOCALES } from "@/modules/i18n/config";
import { HREFLANG, localizedPath, type LocalizedPage } from "@/modules/i18n/site-urls";

/** Public pages for search engines. Home, privacy and terms have an address per language (/ms, /zh). */
export default function sitemap(): MetadataRoute.Sitemap {
  const page = (path: string, priority: number): MetadataRoute.Sitemap[number] => ({ url: `${SITE_URL}${path}`, priority });
  // Pages with an address per language: one entry per language, each listing all three.
  const translated = (p: LocalizedPage, priority: number): MetadataRoute.Sitemap => {
    const languages = Object.fromEntries(LOCALES.map((l) => [HREFLANG[l], `${SITE_URL}${localizedPath(p, l)}`]));
    return LOCALES.map((l) => ({ url: `${SITE_URL}${localizedPath(p, l)}`, priority, alternates: { languages } }));
  };
  return [
    ...translated("/", 1),
    page("/signup", 0.8),
    page("/help", 0.6),
    ...HELP_TOPICS.map((t) => page(`/help/${t.id}`, 0.4)),
    ...translated("/privacy", 0.3),
    ...translated("/terms", 0.3),
    page("/login", 0.2),
  ];
}
