/**
 * Landing page savings calculator: what app commissions cost a café, which
 * AOMI (0% commission) lets it keep. Integer money only, via the money module.
 */
import { applyRate, CURRENCIES, percentToBp, type CurrencyCode, type Minor } from "@/modules/money";

export type Savings = { monthly: Minor; yearly: Minor };

/** Typed whole amount (e.g. "10,000" or "30.000.000") → minor units, or null if empty/invalid. */
export function parseWholeAmount(input: string, currency: CurrencyCode): Minor | null {
  const digits = input.replace(/[^0-9]/g, "");
  if (!digits || digits.length > 13) return null;
  const whole = Number(digits);
  const minor = whole * 10 ** CURRENCIES[currency].minorDigits;
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Commission percent as typed ("30", "27.5") → basis points, or null if invalid. */
export function parseRate(input: string): number | null {
  try {
    return percentToBp(input);
  } catch {
    return null;
  }
}

/** Commission paid on monthly app sales, per month and per year. */
export function commissionCost(monthlySales: Minor, rateBp: number): Savings {
  const monthly = applyRate(monthlySales, rateBp);
  return { monthly, yearly: monthly * 12 };
}

/** Starting example per currency (a small café's monthly app sales), in minor units. */
export const EXAMPLE_SALES: Record<CurrencyCode, Minor> = {
  MYR: 10_000_00,
  USD: 3_000_00,
  THB: 80_000_00,
  IDR: 30_000_000,
  VND: 60_000_000,
};

/** Example commission (basis points) shown before the owner types their own. */
export const EXAMPLE_RATE_BP = 3000;
