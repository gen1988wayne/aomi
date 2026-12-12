/**
 * Language addresses for the public website, so search engines can index
 * each language: English at /, /privacy, /terms; other languages under a
 * prefix (/ms, /zh/privacy …). The proxy rewrites a prefixed path to the
 * normal page and tells the i18n config which language to use.
 */
import { DEFAULT_LOCALE, LOCALES, type Locale } from "./config";

/** Pages that have a language address. */
export const LOCALIZED_PAGES = ["/", "/privacy", "/terms"] as const;
export type LocalizedPage = (typeof LOCALIZED_PAGES)[number];

/**
 * Languages each page is really written in. The landing page is translated
 * into every language; the policies only into English, Malay and Chinese
 * (other languages would show English, so they get no address of their own).
 */
export const PAGE_LOCALES: Record<LocalizedPage, readonly Locale[]> = {
  "/": LOCALES,
  "/privacy": ["en", "ms", "zh"],
  "/terms": ["en", "ms", "zh"],
};

/** Request header the proxy sets on a rewritten language address. */
export const LOCALE_HEADER = "x-aomi-locale";

/** Hreflang codes. */
export const HREFLANG: Record<Locale, string> = { en: "en", ms: "ms", zh: "zh-Hans", th: "th", id: "id", vi: "vi" };

/** Open Graph locale per language. */
export const OG_LOCALE: Record<Locale, string> = { en: "en_MY", ms: "ms_MY", zh: "zh_MY", th: "th_TH", id: "id_ID", vi: "vi_VN" };

export function isLocalizedPage(path: string): path is LocalizedPage {
  return (LOCALIZED_PAGES as readonly string[]).includes(path);
}

/** Does this page have its own address in this language? */
export function hasAddress(page: LocalizedPage, locale: Locale): boolean {
  return PAGE_LOCALES[page].includes(locale);
}

/**
 * "/privacy" + "ms" → "/ms/privacy"; "/" + "zh" → "/zh"; English stays
 * unprefixed. A language the page isn't written in gives the English address.
 */
export function localizedPath(page: LocalizedPage, locale: Locale): string {
  if (locale === DEFAULT_LOCALE || !hasAddress(page, locale)) return page;
  return page === "/" ? `/${locale}` : `/${locale}${page}`;
}

const PREFIXED = new RegExp(`^/(${LOCALES.filter((l) => l !== DEFAULT_LOCALE).join("|")})(/[a-z]*)?/?$`);

/** "/ms/terms" → { locale: "ms", page: "/terms" }; anything else (incl. "/th/privacy") → null. */
export function parseLocalizedPath(path: string): { locale: Locale; page: LocalizedPage } | null {
  const m = PREFIXED.exec(path);
  if (!m) return null;
  const page = m[2] && m[2] !== "/" ? m[2] : "/";
  const locale = m[1] as Locale;
  return isLocalizedPage(page) && hasAddress(page, locale) ? { locale, page } : null;
}

/** The page a path shows, with or without a language prefix ("/zh" → "/"). */
export function basePage(path: string): LocalizedPage | null {
  if (isLocalizedPage(path)) return path;
  return parseLocalizedPath(path)?.page ?? null;
}

/** Canonical + hreflang alternates for Next metadata (only languages the page is written in). */
export function languageAlternates(page: LocalizedPage, locale: Locale) {
  const languages: Record<string, string> = {};
  for (const l of PAGE_LOCALES[page]) languages[HREFLANG[l]] = localizedPath(page, l);
  languages["x-default"] = localizedPath(page, DEFAULT_LOCALE);
  return { canonical: localizedPath(page, locale), languages };
}
