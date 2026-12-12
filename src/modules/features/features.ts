import { isLocale, LOCALES, type Locale } from "@/modules/i18n/config";

/**
 * Optional features each outlet can switch on or off (Settings → Features),
 * so a simple shop isn't shown buttons it doesn't use. Everything is on
 * unless the owner switches it off; a feature added later starts on.
 * Shared across AOMI products: new products add their own ids here.
 */
export const FEATURES = ["members", "callWaiter", "requestBill", "feedback", "confirmQr", "splitByItem", "splitEqual", "moveTable", "shifts", "phoneScanner"] as const;
export type FeatureId = (typeof FEATURES)[number];

/**
 * Features that start OFF (and stay off unless switched on): they add a step
 * for staff. confirmQr: a phone's first QR order waits for staff to accept it.
 */
export const DEFAULT_OFF: readonly FeatureId[] = ["confirmQr"];
const isOn = (f: FeatureId, v: unknown) => (DEFAULT_OFF.includes(f) ? v === true : v !== false);
export type Features = Record<FeatureId, boolean>;

/** Where each feature shows up (groups the switches in Settings). */
export const FEATURE_GROUPS: Record<"customer" | "cashier", readonly FeatureId[]> = {
  customer: ["members", "callWaiter", "requestBill", "feedback", "confirmQr"],
  cashier: ["splitByItem", "splitEqual", "moveTable", "shifts", "phoneScanner"],
};

/** Read the stored value (outlets.features); missing or unreadable counts as on (as off for DEFAULT_OFF). */
export function readFeatures(raw: unknown): Features {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(FEATURES.map((f) => [f, isOn(f, obj[f])])) as Features;
}

/** What to store: known features only, as true/false. */
export function cleanFeatures(input: unknown): Features {
  const obj = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  return Object.fromEntries(FEATURES.map((f) => [f, isOn(f, obj[f])])) as Features;
}

// ---------------------------------------------------------------- languages

/** Languages offered on the customer QR page (stored with the features). */
export type CustomerLanguages = { locales: Locale[]; defaultLocale: Locale };

/** Stored value → languages to offer (all three if nothing valid is stored); default is always one of them. */
export function readCustomerLanguages(raw: unknown): CustomerLanguages {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const wanted = Array.isArray(obj.locales) ? obj.locales.filter(isLocale) : [];
  const locales = wanted.length ? LOCALES.filter((l) => wanted.includes(l)) : [...LOCALES];
  const defaultLocale = isLocale(obj.defaultLocale) && locales.includes(obj.defaultLocale) ? obj.defaultLocale : locales[0];
  return { locales, defaultLocale };
}

/** The language a customer sees: their own choice if offered, else their phone's / country's language if offered, else the outlet's default. */
export function customerLocale(langs: CustomerLanguages, chosen: unknown, guessed: Locale | null = null): Locale {
  if (isLocale(chosen) && langs.locales.includes(chosen)) return chosen;
  return guessed && langs.locales.includes(guessed) ? guessed : langs.defaultLocale;
}

/** Do the tables' permanent QR codes take orders? (Off = only freshly printed timed QR codes.) Stored with the features; on unless switched off. */
export function readPermanentQr(raw: unknown): boolean {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return obj.permanentQr !== false;
}
