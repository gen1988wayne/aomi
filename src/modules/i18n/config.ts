/** Languages supported on owner screens, customer pages and receipts. */
export const LOCALES = ["en", "ms", "zh"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "aomi_locale";

/** Short labels for the language switcher, written in each language itself. */
export const LOCALE_LABELS: Record<Locale, string> = { en: "EN", ms: "BM", zh: "中文" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/**
 * Pick a translated field: `pick({ name: "Latte", name_zh: "拿铁" }, "name", "zh")`.
 * Falls back to the base (English) field when a translation is missing.
 */
export function pickLocalized<T extends Record<string, unknown>>(obj: T, field: string, locale: Locale): string {
  const v = obj[`${field}_${locale}`] ?? obj[field];
  return typeof v === "string" && v ? v : String(obj[field] ?? "");
}

/** Best match from an Accept-Language header. */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const tags = acceptLanguage
    .split(",")
    .map((p) => {
      const [tag, q] = p.trim().split(";q=");
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { tag } of tags) {
    const base = tag.split("-")[0];
    if (isLocale(base)) return base;
    if (base === "id") return "ms"; // Indonesian readers read Malay comfortably
  }
  return DEFAULT_LOCALE;
}
