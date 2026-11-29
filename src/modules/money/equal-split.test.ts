import { describe, expect, it } from "vitest";
import { calcTotals, divideEvenly, splitEqually, type TaxSettings } from "./index";

const TAX: TaxSettings = { serviceChargeBp: 1000, sstBp: 600, cashRounding: true };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("divideEvenly", () => {
  it("gives the extra sen to the first shares", () => {
    expect(divideEvenly(100, 3)).toEqual([34, 33, 33]);
    expect(divideEvenly(9000, 3)).toEqual([3000, 3000, 3000]);
    expect(divideEvenly(1, 4)).toEqual([1, 0, 0, 0]);
    expect(divideEvenly(0, 2)).toEqual([0, 0]);
    expect(divideEvenly(100, 3, 2)).toEqual([33, 33, 34]);
    expect(divideEvenly(101, 3, 2)).toEqual([34, 33, 34]);
  });
  it("rejects bad input", () => {
    expect(() => divideEvenly(100, 0)).toThrow();
    expect(() => divideEvenly(100, 21)).toThrow();
    expect(() => divideEvenly(-1, 2)).toThrow();
    expect(() => divideEvenly(10.5, 2)).toThrow();
  });
});

describe("splitEqually", () => {
  it("adds up exactly to the bill when nobody pays cash", () => {
    // RM 100.00 → service 10.00 → SST 6% of 110.00 = 6.60 → 116.60
    const whole = calcTotals(10000, TAX, "MYR", false);
    const shares = splitEqually(10000, TAX, "MYR", [false, false, false]);
    expect(shares.map((s) => s.total)).toEqual([3887, 3887, 3886]);
    expect(sum(shares.map((s) => s.subtotal))).toBe(whole.subtotal);
    expect(sum(shares.map((s) => s.serviceCharge))).toBe(whole.serviceCharge);
    expect(sum(shares.map((s) => s.sst))).toBe(whole.sst);
    expect(sum(shares.map((s) => s.total))).toBe(whole.total);
    expect(shares.every((s) => s.rounding === 0)).toBe(true);
  });

  it("rounds only the shares paid in cash", () => {
    const shares = splitEqually(10000, TAX, "MYR", [true, false, true]);
    expect(shares[0]).toMatchObject({ total: 3885, rounding: -2 }); // 38.87 → 38.85
    expect(shares[1]).toMatchObject({ total: 3887, rounding: 0 });
    expect(shares[2]).toMatchObject({ total: 3885, rounding: -1 }); // 38.86 → 38.85
  });

  it("no rounding when the outlet has it off, or in USD to the cent", () => {
    expect(splitEqually(10000, { ...TAX, cashRounding: false }, "MYR", [true, true]).map((s) => s.rounding)).toEqual([0, 0]);
    expect(splitEqually(10000, TAX, "USD", [true, true]).map((s) => s.rounding)).toEqual([0, 0]);
  });

  it("one person is the same as paying the whole bill", () => {
    expect(splitEqually(4570, TAX, "MYR", [true])[0]).toEqual(calcTotals(4570, TAX, "MYR", true));
  });

  it("shares never differ by more than 1 sen before rounding", () => {
    for (const sub of [1, 99, 1234, 98765]) {
      for (let n = 2; n <= 7; n++) {
        const totals = splitEqually(sub, TAX, "MYR", Array(n).fill(false)).map((s) => s.total);
        expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(1);
        expect(sum(totals)).toBe(calcTotals(sub, TAX, "MYR", false).total);
      }
    }
  });
});
