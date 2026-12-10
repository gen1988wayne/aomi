/** Languages supported on owner screens, customer pages and receipts. */
export const LOCALES = ["en", "ms", "zh", "th", "id", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "aomi_locale";

/** Short labels for the language switcher, written in each language itself. */
export const LOCALE_LABELS: Record<Locale, string> = { en: "EN", ms: "BM", zh: "中文", th: "ไทย", id: "ID", vi: "VI" };

/** Full language names (in the language itself), for settings and pickers. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  ms: "Bahasa Melayu",
  zh: "中文",
  th: "ภาษาไทย",
  id: "Bahasa Indonesia",
  vi: "Tiếng Việt",
};

/** Languages a café can type its own menu names in (English is the main name). */
export const NAME_LOCALES = ["ms", "zh", "th", "id", "vi"] as const;
export type NameLocale = (typeof NAME_LOCALES)[number];

/** BCP 47 tag for dates and numbers. */
export const INTL_TAG: Record<Locale, string> = { en: "en-MY", ms: "ms-MY", zh: "zh-CN", th: "th-TH", id: "id-ID", vi: "vi-VN" };

/** Country (ISO code) → its own language, for visitors who haven't chosen one. */
export const COUNTRY_LOCALE: Partial<Record<string, Locale>> = { TH: "th", ID: "id", VN: "vi", CN: "zh", TW: "zh", HK: "zh", MO: "zh", BN: "ms" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/**
 * Pick a translated field: `pick({ name: "Latte", name_zh: "拿铁" }, "name", "zh")`.
 * Falls back to the base (English) field when a translation is missing.
 */
export function pickLocalized<T extends Record<string, unknown>>(obj: T, field: string, locale: Locale): string {
  const order = locale === "id" ? [`${field}_id`, `${field}_ms`] : locale === "en" ? [] : [`${field}_${locale}`];
  for (const k of order) {
    const v = obj[k];
    if (typeof v === "string" && v) return v;
  }
  return String(obj[field] ?? "");
}

/** Accept-Language → languages in the visitor's order of preference (base tags, highest first). */
function browserLanguages(acceptLanguage: string | null | undefined): string[] {
  if (!acceptLanguage) return [];
  return acceptLanguage
    .split(",")
    .map((p, i) => {
      const [tag, q] = p.trim().split(";q=");
      return { base: tag.toLowerCase().split("-")[0], q: q ? Number(q) || 0 : 1, i };
    })
    .filter((x) => x.base && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map((x) => x.base);
}

/** Best match from an Accept-Language header. */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  for (const base of browserLanguages(acceptLanguage)) if (isLocale(base)) return base;
  return DEFAULT_LOCALE;
}

/**
 * First visit (no language chosen yet): pick from the browser and the visitor's country.
 * A browser set to a language we have (other than English) wins, so a Chinese tourist in
 * Bangkok gets Chinese. Phones are often left on English, so then the country decides:
 * Thailand → Thai, Indonesia → Indonesian, Vietnam → Vietnamese. Otherwise English.
 * `allowed` limits the choice (e.g. the languages a café offers).
 */
export function detectLocale(acceptLanguage: string | null | undefined, country: string | null | undefined, allowed: readonly Locale[] = LOCALES): Locale | null {
  const ok = (l: string | undefined): l is Locale => isLocale(l) && allowed.includes(l);
  const browser = browserLanguages(acceptLanguage);
  const top = browser.find((b) => isLocale(b));
  if (top && top !== "en" && ok(top)) return top;
  const fromCountry = country ? COUNTRY_LOCALE[country.toUpperCase()] : undefined;
  if (ok(fromCountry)) return fromCountry;
  for (const b of browser) if (ok(b)) return b;
  return null;
}