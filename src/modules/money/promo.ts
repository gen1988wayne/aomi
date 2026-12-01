import { divRoundHalfUp } from "./money";

/**
 * Price after a % discount (basis points: 2000 = 20%). The discount is
 * rounded half up to the sen, then taken off: RM 9.90 at 20% → RM 7.92.
 */
export function percentOff(price: number, bp: number): number {
  if (!Number.isSafeInteger(price) || price <= 0 || bp <= 0) return Math.max(0, price);
  return Math.max(0, price - divRoundHalfUp(price * Math.min(bp, 10000), 10000));
}
