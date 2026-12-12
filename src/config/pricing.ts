/**
 * Plans and add-ons (per outlet). Draft prices: change them here, never in UI
 * code. Amounts are minor units (sen / cents). Later this can move to the
 * database so prices change without a deploy.
 */
import type { CurrencyCode, Minor } from "@/modules/money";

export type AddonId =
  | "unlimited_tables"
  | "takeaway"
  | "crm_vouchers"
  | "unlimited_history"
  | "staff_management"
  | "remove_branding"
  | "custom_domain";

export type Price = Partial<Record<CurrencyCode, Minor>>;

/** Free trial for each single add-on. */
export const TRIAL_DAYS = 14;
/** Free trial for the All-in Pro Plan. */
export const PRO_TRIAL_DAYS = 30;

export const FREE_PLAN = {
  maxTables: 5,
  reportHistoryDays: 31,
  /** Pop-ups switched on at a time (All-in Pro: no limit). */
  popups: 1,
} as const;

/** monthly: null = not sold on its own, only inside the All-in Pro Plan. */
export const ADDONS: Record<AddonId, { monthly: Price | null }> = {
  unlimited_tables: { monthly: { MYR: 1500, USD: 390 } },
  takeaway: { monthly: { MYR: 1500, USD: 390 } },
  crm_vouchers: { monthly: null }, // All-in Pro only
  unlimited_history: { monthly: { MYR: 1000, USD: 290 } },
  staff_management: { monthly: { MYR: 1000, USD: 290 } },
  remove_branding: { monthly: { MYR: 1000, USD: 290 } },
  custom_domain: { monthly: { MYR: 1500, USD: 390 } },
};

export const ALL_IN_PRO = {
  monthly: { MYR: 5900, USD: 1490 } satisfies Price,
  yearly: { MYR: 59000, USD: 14900 } satisfies Price,
  includes: Object.keys(ADDONS) as AddonId[],
} as const;

/** Add-ons that can be bought one by one (the rest come only with All-in Pro). */
export const SINGLE_ADDONS = (Object.keys(ADDONS) as AddonId[]).filter((id) => ADDONS[id].monthly !== null);
/** Add-ons that come only with All-in Pro. */
export const PRO_ONLY_ADDONS = (Object.keys(ADDONS) as AddonId[]).filter((id) => ADDONS[id].monthly === null);

/** AOMI's own prices (plans and add-ons) exist in RM and USD only. */
export type BillingCurrency = "MYR" | "USD";
/** Currencies the public price list can be shown in (USD prices are drafts). */
export const PRICING_CURRENCIES: readonly BillingCurrency[] = ["MYR", "USD"];
/** Malaysian outlets pay AOMI in RM; outlets in baht, rupiah, dong or USD pay in USD. */
export const billingCurrencyFor = (c: CurrencyCode): BillingCurrency => (c === "MYR" ? "MYR" : "USD");

/** Founding offer idea: first 50 businesses, 30% off for life. */
export const FOUNDING_OFFER = { slots: 50, discountBp: 3000 } as const;
