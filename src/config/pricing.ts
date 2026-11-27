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

export const TRIAL_DAYS = 14;

export const FREE_PLAN = {
  maxTables: 5,
  reportHistoryDays: 31,
} as const;

export const ADDONS: Record<AddonId, { monthly: Price }> = {
  unlimited_tables: { monthly: { MYR: 1500 } },
  takeaway: { monthly: { MYR: 1500 } },
  crm_vouchers: { monthly: { MYR: 2000 } },
  unlimited_history: { monthly: { MYR: 1000 } },
  staff_management: { monthly: { MYR: 1000 } },
  remove_branding: { monthly: { MYR: 1000 } },
  custom_domain: { monthly: { MYR: 1500 } },
};

export const ALL_IN_PRO = {
  monthly: { MYR: 5900, USD: 1490 } satisfies Price,
  yearly: { MYR: 59000 } satisfies Price,
  includes: Object.keys(ADDONS) as AddonId[],
} as const;

/** Founding offer idea: first 50 businesses, 30% off for life. */
export const FOUNDING_OFFER = { slots: 50, discountBp: 3000 } as const;
