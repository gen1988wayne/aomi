import type { MetadataRoute } from "next";
import { HELP_TOPICS } from "@/modules/help/topics";
import { SITE_URL } from "@/lib/site";
import { HREFLANG, localizedPath, PAGE_LOCALES, type LocalizedPage } from "@/modules/i18n/site-urls";

/** Public pages for search engines. Home, privacy and terms have an address per language they're written in (/ms, /zh/privacy …). */
export default function sitemap(): MetadataRoute.Sitemap {
  const page = (path: string, priority: number): MetadataRoute.Sitemap[number] => ({ url: `${SITE_URL}${path}`, priority });
  // Pages with language addresses: one entry per language, each listing all of them.
  const translated = (p: LocalizedPage, priority: number): MetadataRoute.Sitemap => {
    const locales = PAGE_LOCALES[p];
    const languages = Object.fromEntries(locales.map((l) => [HREFLANG[l], `${SITE_URL}${localizedPath(p, l)}`]));
    return locales.map((l) => ({ url: `${SITE_URL}${localizedPath(p, l)}`, priority, alternates: { languages } }));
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
