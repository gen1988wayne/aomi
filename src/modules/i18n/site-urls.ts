/**
 * Language addresses for the public website, so search engines can index
 * each language: English at /, /privacy, /terms; Malay and Chinese under
 * /ms and /zh (e.g. /ms/privacy). The proxy rewrites a prefixed path to the
 * normal page and tells the i18n config which language to use.
 */
import { DEFAULT_LOCALE, LOCALES, type Locale } from "./config";

/** Pages that have a language address. */
export const LOCALIZED_PAGES = ["/", "/privacy", "/terms"] as const;
export type LocalizedPage = (typeof LOCALIZED_PAGES)[number];

/** Request header the proxy sets on a rewritten /ms or /zh request. */
export const LOCALE_HEADER = "x-aomi-locale";

/** Hreflang codes: these pages are written for Malaysia. */
export const HREFLANG: Record<Locale, string> = { en: "en", ms: "ms", zh: "zh-Hans" };

/** Open Graph locale per language (Malaysia). */
export const OG_LOCALE: Record<Locale, string> = { en: "en_MY", ms: "ms_MY", zh: "zh_MY" };

export function isLocalizedPage(path: string): path is LocalizedPage {
  return (LOCALIZED_PAGES as readonly string[]).includes(path);
}

/** "/privacy" + "ms" → "/ms/privacy"; "/" + "zh" → "/zh"; English stays unprefixed. */
export function localizedPath(page: LocalizedPage, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return page;
  return page === "/" ? `/${locale}` : `/${locale}${page}`;
}

/** "/ms/terms" → { locale: "ms", page: "/terms" }; anything else → null. */
export function parseLocalizedPath(path: string): { locale: Locale; page: LocalizedPage } | null {
  const m = /^\/(ms|zh)(\/[a-z]*)?\/?$/.exec(path);
  if (!m) return null;
  const page = m[2] && m[2] !== "/" ? m[2] : "/";
  return isLocalizedPage(page) ? { locale: m[1] as Locale, page } : null;
}

/** The page a path shows, with or without a language prefix ("/zh" → "/"). */
export function basePage(path: string): LocalizedPage | null {
  if (isLocalizedPage(path)) return path;
  return parseLocalizedPath(path)?.page ?? null;
}

/** Canonical + hreflang alternates for Next metadata. */
export function languageAlternates(page: LocalizedPage, locale: Locale) {
  const languages: Record<string, string> = {};
  for (const l of LOCALES) languages[HREFLANG[l]] = localizedPath(page, l);
  languages["x-default"] = localizedPath(page, DEFAULT_LOCALE);
  return { canonical: localizedPath(page, locale), languages };
}
