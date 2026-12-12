import { describe, expect, it } from "vitest";
import { calcTotals, discountFor, isValidManualDiscount, manualDiscountFor, pointsFor, type TaxSettings } from "./index";

const TAX: TaxSettings = { serviceChargeBp: 1000, sstBp: 600, cashRounding: true };

describe("vouchers", () => {
  it("percent off rounds half up; amount off is capped at the subtotal", () => {
    expect(discountFor(10000, { kind: "percent", value: 1000, minSpend: 0 })).toBe(1000);
    expect(discountFor(1234, { kind: "percent", value: 1500, minSpend: 0 })).toBe(185); // 185.1
    expect(discountFor(450, { kind: "amount", value: 990, minSpend: 0 })).toBe(450);
  });
  it("respects the minimum spend", () => {
    expect(discountFor(3999, { kind: "amount", value: 500, minSpend: 4000 })).toBeNull();
    expect(discountFor(4000, { kind: "amount", value: 500, minSpend: 4000 })).toBe(500);
  });
  it("discount comes off before service charge and SST (same as the database)", () => {
    // RM100, 10% off → 90 + 9.00 service + 5.94 SST = 104.94 → cash 104.95
    expect(calcTotals(10000, TAX, "MYR", true, 1000)).toEqual({ subtotal: 10000, discount: 1000, serviceCharge: 900, sst: 594, rounding: 1, total: 10495 });
    expect(calcTotals(10000, TAX, "MYR", false, 0)).toEqual({ subtotal: 10000, serviceCharge: 1000, sst: 660, rounding: 0, total: 11660 });
  });
  it("rejects a discount bigger than the subtotal", () => {
    expect(() => calcTotals(500, TAX, "MYR", false, 600)).toThrow();
  });
  it("points: whole points per RM paid", () => {
    expect(pointsFor(10495, 1)).toBe(104);
    expect(pointsFor(5830, 10)).toBe(583);
    expect(pointsFor(99, 1)).toBe(0);
  });
});

describe("manual discount at the till", () => {
  it("percent rounds half up, amount is capped at the subtotal, no minimum spend", () => {
    expect(manualDiscountFor(5000, { kind: "percent", value: 1000 })).toBe(500);
    expect(manualDiscountFor(1234, { kind: "percent", value: 1500 })).toBe(185);
    expect(manualDiscountFor(5000, { kind: "amount", value: 333 })).toBe(333);
    expect(manualDiscountFor(5000, { kind: "amount", value: 99999 })).toBe(5000);
    expect(manualDiscountFor(5000, { kind: "percent", value: 10000 })).toBe(5000);
  });
  it("comes off before service charge and SST, then cash rounding (same as the database)", () => {
    // RM50, 10% off by card: 45 + 4.50 + 2.97 = 52.47
    expect(calcTotals(5000, TAX, "MYR", false, manualDiscountFor(5000, { kind: "percent", value: 1000 })).total).toBe(5247);
    // RM50, RM3.33 off in cash: 46.67 + 4.67 + 3.08 = 54.42 → 54.40
    const cash = calcTotals(5000, TAX, "MYR", true, manualDiscountFor(5000, { kind: "amount", value: 333 }));
    expect([cash.serviceCharge, cash.sst, cash.rounding, cash.total]).toEqual([467, 308, -2, 5440]);
  });
  it("rejects zero, negative, fractional, over-100% and unknown kinds", () => {
    expect(isValidManualDiscount({ kind: "percent", value: 0 })).toBe(false);
    expect(isValidManualDiscount({ kind: "amount", value: -100 })).toBe(false);
    expect(isValidManualDiscount({ kind: "amount", value: 1.5 })).toBe(false);
    expect(isValidManualDiscount({ kind: "percent", value: 10001 })).toBe(false);
    expect(isValidManualDiscount({ kind: "bogus" as "amount", value: 100 })).toBe(false);
    expect(() => manualDiscountFor(5000, { kind: "percent", value: 0 })).toThrow(RangeError);
  });
});
