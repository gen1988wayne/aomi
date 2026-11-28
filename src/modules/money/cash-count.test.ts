import { describe, expect, it } from "vitest";
import { cashDifference, countTotal } from "./cash-count";

describe("countTotal", () => {
  it("adds notes and coins in sen", () => {
    // 3 x RM50 + 2 x RM10 + 7 x RM1 + 3 x 20 sen + 1 x 5 sen = 177.65
    expect(countTotal({ 5000: 3, 1000: 2, 100: 7, 20: 3, 5: 1 }, "MYR")).toBe(17765);
  });
  it("ignores coins that don't exist in the currency and bad counts", () => {
    expect(countTotal({ 25: 4 }, "MYR")).toBe(0);
    expect(countTotal({ 25: 4 }, "USD")).toBe(100);
    expect(countTotal({ 5000: -1, 1000: 1.5, 500: 2 }, "MYR")).toBe(1000);
  });
});

describe("cashDifference", () => {
  it("over, short, exact", () => {
    expect(cashDifference(25500, 25730)).toEqual({ kind: "short", amount: 230 });
    expect(cashDifference(26000, 25730)).toEqual({ kind: "over", amount: 270 });
    expect(cashDifference(25730, 25730)).toEqual({ kind: "exact", amount: 0 });
  });
});
