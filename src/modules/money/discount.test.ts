import { describe, expect, it } from "vitest";
import { calcTotals, discountFor, pointsFor, type TaxSettings } from "./index";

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
