/**
 * Payments module (shared, browser-safe): AOMI subscription rules. Stripe is
 * the subscription gateway (owners paying AOMI); prices and trials come from
 * AOMI Crew → Plans & prices. Pay-at-table uses a separate gateway later.
 */
import type { AddonId } from "@/config/pricing";
import type { CurrencyCode } from "@/modules/money";
import { ADDON_IDS, type PlanSettings } from "@/modules/plans/plans";

export type BillingProduct = AddonId | "all_in_pro";
export type BillingInterval = "month" | "year";
export const BILLING_PRODUCTS: readonly BillingProduct[] = ["all_in_pro", ...ADDON_IDS];
export const isBillingProduct = (v: unknown): v is BillingProduct => typeof v === "string" && (BILLING_PRODUCTS as readonly string[]).includes(v);

/** What Stripe should charge for a product: amount (minor units), trial days. Null = not sold that way. */
export function billingPrice(plans: PlanSettings, product: BillingProduct, interval: BillingInterval, currency: CurrencyCode): { amount: number; trialDays: number } | null {
  if (product === "all_in_pro") {
    const amount = interval === "year" ? plans.pro.yearly[currency] : plans.pro.monthly[currency];
    return amount > 0 ? { amount, trialDays: plans.trials.proDays } : null;
  }
  const a = plans.addons[product];
  if (!a?.sold || interval !== "month" || a.monthly[currency] <= 0) return null;
  return { amount: a.monthly[currency], trialDays: plans.trials.addonDays };
}

/** Days a failed renewal keeps the add-on on while Stripe retries the card. */
export const PAST_DUE_GRACE_DAYS = 7;

export type AddonStatus = "trialing" | "active" | "cancelled" | "expired";

/**
 * Stripe subscription → our add-on row. null = nothing to change yet (e.g. the
 * first payment is still being confirmed).
 */
export function addonFromStripe(status: string, periodEnd: number | null, cancelAtPeriodEnd: boolean): { status: AddonStatus; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null {
  const end = periodEnd ? new Date(periodEnd * 1000) : null;
  switch (status) {
    case "trialing":
      return { status: "trialing", currentPeriodEnd: end?.toISOString() ?? null, cancelAtPeriodEnd };
    case "active":
      return { status: "active", currentPeriodEnd: end?.toISOString() ?? null, cancelAtPeriodEnd };
    case "past_due":
      return { status: "active", currentPeriodEnd: end ? new Date(end.getTime() + PAST_DUE_GRACE_DAYS * 86_400_000).toISOString() : null, cancelAtPeriodEnd };
    case "canceled":
      return { status: "cancelled", currentPeriodEnd: end?.toISOString() ?? null, cancelAtPeriodEnd: false };
    case "unpaid":
    case "incomplete_expired":
      return { status: "expired", currentPeriodEnd: end?.toISOString() ?? null, cancelAtPeriodEnd: false };
    default:
      return null; // incomplete, paused
  }
}
