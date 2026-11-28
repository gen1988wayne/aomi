/** Counting the cash drawer by notes and coins (minor units). */
import type { CurrencyCode } from "./money";

export const DENOMINATIONS: Record<CurrencyCode, readonly number[]> = {
  // RM 100, 50, 20, 10, 5, 1 notes; 50, 20, 10, 5 sen coins
  MYR: [10000, 5000, 2000, 1000, 500, 100, 50, 20, 10, 5],
  USD: [10000, 5000, 2000, 1000, 500, 100, 25, 10, 5, 1],
};

/** Total of a count like { 5000: 3, 1000: 2 } (value → pieces). Ignores unknown values and bad counts. */
export function countTotal(counts: Readonly<Record<number, number>>, currency: CurrencyCode): number {
  return DENOMINATIONS[currency].reduce((sum, v) => {
    const n = counts[v] ?? 0;
    return Number.isInteger(n) && n > 0 && n < 100000 ? sum + v * n : sum;
  }, 0);
}

/** Counted minus expected: positive = over, negative = short. */
export function cashDifference(counted: number, expected: number): { kind: "exact" | "over" | "short"; amount: number } {
  const d = counted - expected;
  return { kind: d === 0 ? "exact" : d > 0 ? "over" : "short", amount: Math.abs(d) };
}
