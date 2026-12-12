import { describe, expect, it } from "vitest";
import {
  applyRate,
  calcTotals,
  cashChange,
  divRoundHalfUp,
  formatMoney,
  formatMoneyShort,
  pointsFor,
  formatReceiptNo,
  lineUnitPrice,
  parseReceiptNo,
  quickCashAmounts,
  removeQty,
  returnLines,
  roundToCashUnit,
  splitLines,
  subtotalOf,
  toDecimalString,
  toMinor,
  totalQty,
  type BillLine,
  type TaxSettings,
} from "./index";

const MY: TaxSettings = { serviceChargeBp: 1000, sstBp: 600, cashRounding: true };
const NONE: TaxSettings = { serviceChargeBp: 0, sstBp: 0, cashRounding: true };

describe("parsing and formatting", () => {
  it("parses user input into sen without float error", () => {
    expect(toMinor("12.9")).toBe(1290);
    expect(toMinor("RM 1,234.50")).toBe(123450);
    expect(toMinor(9.9)).toBe(990);
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(toMinor(".5")).toBe(50);
    expect(toMinor("-0.02")).toBe(-2);
  });
  it("rejects bad input and more than 2 decimals", () => {
    expect(() => toMinor("abc")).toThrow();
    expect(() => toMinor("")).toThrow();
    expect(() => toMinor("1.234")).toThrow();
  });
  it("formats", () => {
    expect(toDecimalString(1290)).toBe("12.90");
    expect(toDecimalString(5)).toBe("0.05");
    expect(toDecimalString(-2)).toBe("-0.02");
    expect(formatMoney(1290, "MYR")).toBe("RM 12.90");
    expect(formatMoney(-2, "MYR")).toBe("-RM 0.02");
    expect(formatMoney(390, "USD")).toBe("USD 3.90");
    expect(formatMoney(756887, "MYR")).toBe("RM 7,568.87");
    expect(formatMoney(123456789, "MYR")).toBe("RM 1,234,567.89");
    expect(formatMoney(-100000, "MYR")).toBe("-RM 1,000.00");
  });
});

describe("rates", () => {
  it("rounds half up", () => {
    expect(divRoundHalfUp(5, 10)).toBe(1);
    expect(divRoundHalfUp(4, 10)).toBe(0);
    expect(divRoundHalfUp(-5, 10)).toBe(-1);
  });
  it("applies basis-point rates", () => {
    expect(applyRate(1000, 600)).toBe(60); // 6% of RM10
    expect(applyRate(1025, 1000)).toBe(103); // 102.5 sen → 103
    expect(applyRate(1024, 1000)).toBe(102);
    expect(applyRate(999, 0)).toBe(0);
  });
  it("rejects bad rates", () => {
    expect(() => applyRate(100, -1)).toThrow();
    expect(() => applyRate(100, 10001)).toThrow();
    expect(() => applyRate(100, 6.5)).toThrow();
    expect(() => applyRate(10.5, 600)).toThrow();
  });
});

describe("cash rounding to 5 sen (BNM)", () => {
  it.each([
    [1000, 1000],
    [1001, 1000],
    [1002, 1000],
    [1003, 1005],
    [1004, 1005],
    [1005, 1005],
    [1006, 1005],
    [1007, 1005],
    [1008, 1010],
    [1009, 1010],
  ])("%i sen → %i sen", (a, b) => {
    expect(roundToCashUnit(a, 5)).toBe(b);
  });
  it("does nothing for unit 1 (USD)", () => {
    expect(roundToCashUnit(1003, 1)).toBe(1003);
  });
});

describe("calcTotals: subtotal → service → SST on (subtotal + service) → rounding", () => {
  it("matches a worked example", () => {
    // RM 23.40 subtotal, 10% service = 2.34, SST 6% of 25.74 = 1.5444 → 1.54
    // total 27.28 → cash 27.30 (+0.02)
    const card = calcTotals(2340, MY, "MYR", false);
    expect(card).toEqual({ subtotal: 2340, serviceCharge: 234, sst: 154, rounding: 0, total: 2728 });
    const cash = calcTotals(2340, MY, "MYR", true);
    expect(cash).toEqual({ subtotal: 2340, serviceCharge: 234, sst: 154, rounding: 2, total: 2730 });
  });
  it("SST is charged on the service charge too", () => {
    const t = calcTotals(10000, MY, "MYR", false);
    expect(t.serviceCharge).toBe(1000);
    expect(t.sst).toBe(660); // 6% of 110.00, not of 100.00
    expect(t.total).toBe(11660);
  });
  it("rounds down when nearer", () => {
    const t = calcTotals(1232, NONE, "MYR", true);
    expect(t.rounding).toBe(-2);
    expect(t.total).toBe(1230);
  });
  it("only rounds cash, and only when switched on", () => {
    expect(calcTotals(1233, NONE, "MYR", false).total).toBe(1233);
    expect(calcTotals(1233, { ...NONE, cashRounding: false }, "MYR", true).total).toBe(1233);
    expect(calcTotals(1233, NONE, "USD", true).total).toBe(1233);
  });
  it("total always equals the sum of its parts", () => {
    for (let sub = 0; sub < 3000; sub += 7) {
      for (const cash of [true, false]) {
        const t = calcTotals(sub, MY, "MYR", cash);
        expect(t.total).toBe(t.subtotal + t.serviceCharge + t.sst + t.rounding);
        expect(Math.abs(t.rounding)).toBeLessThanOrEqual(2);
        if (cash) expect(t.total % 5).toBe(0);
      }
    }
  });
});

describe("lines", () => {
  it("adds option prices to the item price", () => {
    expect(lineUnitPrice(990, [200, 100])).toBe(1290);
    expect(lineUnitPrice(350)).toBe(350);
  });
  it("sums lines", () => {
    expect(subtotalOf([{ unitPrice: 990, qty: 2 }, { unitPrice: 650, qty: 1 }])).toBe(2630);
    expect(() => subtotalOf([{ unitPrice: 990, qty: 1.5 }])).toThrow();
    expect(() => subtotalOf([{ unitPrice: 990, qty: -1 }])).toThrow();
  });
});

describe("cash received", () => {
  it("gives change or amount short", () => {
    expect(cashChange(2730, 5000)).toEqual({ ok: true, change: 2270 });
    expect(cashChange(2730, 2730)).toEqual({ ok: true, change: 0 });
    expect(cashChange(2730, 2000)).toEqual({ ok: false, short: 730 });
  });
  it("suggests quick cash buttons", () => {
    expect(quickCashAmounts(1135)).toEqual([1200, 2000, 5000, 10000]);
    expect(quickCashAmounts(2000)).toEqual([2000, 5000, 10000]);
    expect(quickCashAmounts(6230)).toEqual([6300, 7000, 10000]);
    expect(quickCashAmounts(12345)).toEqual([12400, 13000, 15000]);
  });
});

describe("split bill and void", () => {
  const bill: BillLine[] = [
    { key: "o1:0", unitPrice: 990, qty: 2 }, // 2 × latte
    { key: "o1:1", unitPrice: 650, qty: 1 }, // kaya toast
    { key: "o2:0", unitPrice: 1290, qty: 3 }, // 3 × nasi lemak
  ];

  it("takes picked quantities and leaves the rest on the table", () => {
    const { taken, remaining } = splitLines(bill, { "o1:0": 1, "o2:0": 2 });
    expect(taken).toEqual([
      { key: "o1:0", unitPrice: 990, qty: 1 },
      { key: "o2:0", unitPrice: 1290, qty: 2 },
    ]);
    expect(remaining).toEqual([
      { key: "o1:0", unitPrice: 990, qty: 1 },
      { key: "o1:1", unitPrice: 650, qty: 1 },
      { key: "o2:0", unitPrice: 1290, qty: 1 },
    ]);
    expect(subtotalOf(taken) + subtotalOf(remaining)).toBe(subtotalOf(bill));
  });

  it("split customer pays their own total with tax", () => {
    const { taken } = splitLines(bill, { "o2:0": 1 });
    const t = calcTotals(subtotalOf(taken), MY, "MYR", true);
    // 12.90 + 1.29 service = 14.19, SST 0.8514 → 0.85, 15.04 → cash 15.05
    expect(t).toEqual({ subtotal: 1290, serviceCharge: 129, sst: 85, rounding: 1, total: 1505 });
  });

  it("taking everything leaves nothing", () => {
    const { remaining } = splitLines(bill, { "o1:0": 2, "o1:1": 1, "o2:0": 3 });
    expect(remaining).toEqual([]);
  });

  it("rejects bad picks", () => {
    expect(() => splitLines(bill, {})).toThrow(/at least one/);
    expect(() => splitLines(bill, { "o1:1": 2 })).toThrow();
    expect(() => splitLines(bill, { "o1:1": -1 })).toThrow();
    expect(() => splitLines(bill, { "o1:1": 0.5 })).toThrow();
    expect(() => splitLines(bill, { nope: 1 })).toThrow(/Unknown/);
  });

  it("voiding a split returns its items to the bill", () => {
    const { taken, remaining } = splitLines(bill, { "o1:0": 1, "o1:1": 1, "o2:0": 2 });
    const restored = returnLines(remaining, taken);
    expect(restored.sort((a, b) => a.key.localeCompare(b.key))).toEqual(bill);
    expect(totalQty(restored)).toBe(totalQty(bill));
  });

  it("void after two splits restores in any order", () => {
    const a = splitLines(bill, { "o2:0": 1 });
    const b = splitLines(a.remaining, { "o2:0": 1, "o1:0": 2 });
    const afterVoidA = returnLines(b.remaining, a.taken);
    const afterVoidB = returnLines(afterVoidA, b.taken);
    expect(subtotalOf(afterVoidB)).toBe(subtotalOf(bill));
    expect(totalQty(afterVoidB)).toBe(totalQty(bill));
  });

  it("refuses to return a line at a different price", () => {
    expect(() => returnLines(bill, [{ key: "o1:0", unitPrice: 1, qty: 1 }])).toThrow(/Price/);
  });

  it("removes single items", () => {
    expect(removeQty(bill, "o2:0", 1).find((l) => l.key === "o2:0")?.qty).toBe(2);
    expect(removeQty(bill, "o1:1", 1).some((l) => l.key === "o1:1")).toBe(false);
    expect(() => removeQty(bill, "o1:1", 2)).toThrow();
  });
});

describe("receipt numbers", () => {
  it("formats YYMMDD-NNN in Malaysian time", () => {
    expect(formatReceiptNo(new Date("2026-11-26T03:00:00Z"), 1)).toBe("261126-001");
    // 17:00 UTC on 26 Nov is 01:00 on 27 Nov in Kuala Lumpur
    expect(formatReceiptNo(new Date("2026-11-26T17:00:00Z"), 42)).toBe("261127-042");
    expect(formatReceiptNo(new Date("2026-11-26T03:00:00Z"), 1234)).toBe("261126-1234");
  });
  it("rejects sequence < 1", () => {
    expect(() => formatReceiptNo(new Date(), 0)).toThrow();
  });
  it("parses", () => {
    expect(parseReceiptNo("261126-001")).toEqual({ yymmdd: "261126", sequence: 1 });
    expect(parseReceiptNo("26112-001")).toBeNull();
  });
});

import { bpToPercent, percentToBp } from "./money";
describe("percent inputs", () => {
  it("parses to basis points", () => {
    expect(percentToBp("6")).toBe(600);
    expect(percentToBp("6.5")).toBe(650);
    expect(percentToBp(" 10% ")).toBe(1000);
    expect(percentToBp("8.25")).toBe(825);
    expect(percentToBp("0")).toBe(0);
  });
  it("rejects bad input", () => {
    for (const bad of ["", "abc", "-1", "6.555", "101", "1e2"]) expect(() => percentToBp(bad)).toThrow();
  });
  it("formats back", () => {
    expect(bpToPercent(600)).toBe("6");
    expect(bpToPercent(650)).toBe("6.5");
    expect(bpToPercent(825)).toBe("8.25");
    expect(bpToPercent(5)).toBe("0.05");
    expect(bpToPercent(0)).toBe("0");
  });
});

describe("baht, rupiah and dong", () => {
  it("parses rupiah and dong as whole units, dots and commas are thousands", () => {
    expect(toMinor("25000", "IDR")).toBe(25000);
    expect(toMinor("25.000", "IDR")).toBe(25000);
    expect(toMinor("Rp 1.250.000", "IDR")).toBe(1250000);
    expect(toMinor("45,000", "VND")).toBe(45000);
    expect(toMinor(45000, "VND")).toBe(45000);
    expect(() => toMinor("25.5", "IDR")).toThrow();
    expect(() => toMinor(12.5, "VND")).toThrow();
    expect(() => toMinor("abc", "VND")).toThrow();
    expect(toMinor("120.50", "THB")).toBe(12050);
  });
  it("formats each currency the local way", () => {
    expect(formatMoney(12050, "THB")).toBe("฿ 120.50");
    expect(formatMoney(1250000, "IDR")).toBe("Rp 1.250.000");
    expect(formatMoney(-500, "IDR")).toBe("-Rp 500");
    expect(formatMoney(45000, "VND")).toBe("45.000 ₫");
    expect(formatMoneyShort(10000, "THB")).toBe("฿ 100");
    expect(formatMoneyShort(5900, "MYR")).toBe("RM 59");
    expect(toDecimalString(45000, "VND")).toBe("45000");
    expect(toDecimalString(12050, "THB")).toBe("120.50");
  });
  it("rounds cash to each currency's smallest coin or note", () => {
    const s = { serviceChargeBp: 0, sstBp: 0, cashRounding: true };
    expect(calcTotals(12012, s, "THB", true).total).toBe(12000);
    expect(calcTotals(12013, s, "THB", true).total).toBe(12025);
    expect(calcTotals(37450, s, "IDR", true).total).toBe(37500);
    expect(calcTotals(37449, s, "IDR", true).total).toBe(37400);
    expect(calcTotals(45400, s, "VND", true).total).toBe(45000);
    expect(calcTotals(45500, s, "VND", true).total).toBe(46000);
    expect(calcTotals(45500, s, "VND", false).total).toBe(45500);
  });
  it("taxes rupiah to whole rupiah", () => {
    // PB1 10% on Rp 37.500 = Rp 3.750
    expect(calcTotals(37500, { serviceChargeBp: 0, sstBp: 1000, cashRounding: false }, "IDR", false)).toMatchObject({ sst: 3750, total: 41250 });
  });
  it("offers quick cash in local notes", () => {
    expect(quickCashAmounts(37500, "IDR")).toEqual([38000, 40000, 50000, 100000]);
    expect(quickCashAmounts(85000, "VND")).toEqual([90000, 100000, 500000]);
    expect(quickCashAmounts(12050, "THB")).toEqual([13000, 20000, 50000, 100000]);
    expect(quickCashAmounts(1135)).toEqual([1200, 2000, 5000, 10000]);
  });
  it("counts points per local unit", () => {
    expect(pointsFor(1290, 1)).toBe(12);
    expect(pointsFor(12050, 1, "THB")).toBe(120);
    expect(pointsFor(37500, 1, "IDR")).toBe(37); // 1 point per Rp1.000
    expect(pointsFor(45000, 2, "VND")).toBe(90);
  });
});
