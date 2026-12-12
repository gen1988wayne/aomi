import { describe, expect, it } from "vitest";
import { commissionCost, parseRate, parseWholeAmount } from "./savings";

describe("savings calculator", () => {
  it("parses whole amounts into minor units per currency", () => {
    expect(parseWholeAmount("10,000", "MYR")).toBe(1_000_000);
    expect(parseWholeAmount("RM 2500", "MYR")).toBe(250_000);
    expect(parseWholeAmount("30.000.000", "IDR")).toBe(30_000_000);
    expect(parseWholeAmount("", "MYR")).toBeNull();
    expect(parseWholeAmount("abc", "VND")).toBeNull();
    expect(parseWholeAmount("99999999999999", "MYR")).toBeNull();
  });
  it("parses commission percentages", () => {
    expect(parseRate("30")).toBe(3000);
    expect(parseRate("27.5")).toBe(2750);
    expect(parseRate("0")).toBe(0);
    expect(parseRate("101")).toBeNull();
    expect(parseRate("x")).toBeNull();
  });
  it("computes monthly and yearly commission with half-up rounding", () => {
    expect(commissionCost(1_000_000, 3000)).toEqual({ monthly: 300_000, yearly: 3_600_000 });
    expect(commissionCost(30_000_000, 2000)).toEqual({ monthly: 6_000_000, yearly: 72_000_000 });
    // RM 123.45 at 27.5% = 33.94875 → 33.95
    expect(commissionCost(12_345, 2750)).toEqual({ monthly: 3_395, yearly: 40_740 });
    expect(commissionCost(1_000_000, 0)).toEqual({ monthly: 0, yearly: 0 });
  });
});
