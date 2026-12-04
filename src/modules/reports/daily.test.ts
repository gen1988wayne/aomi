import { describe, expect, it } from "vitest";
import { combineCash, dailyReport, dailyReportLines, type DailyLabels } from "./daily";
import type { ReportBill } from "./reports";

const TZ = "Asia/Kuala_Lumpur";
const bill = (o: Partial<ReportBill> & { paidAt: string }): ReportBill => ({
  receiptNo: "261204-001", tableLabel: "1", split: false, methodId: "cash", methodName: "Cash",
  subtotal: 1000, discount: 0, serviceCharge: 100, sst: 66, rounding: -1, total: 1165, orderNos: ["Q001"],
  items: [{ name: "Latte", qty: 1, unitPrice: 1000 }], voided: false, ...o,
});
// 4 Dec 2026 in Malaysia = 3 Dec 16:00Z .. 4 Dec 16:00Z
const bills: ReportBill[] = [
  bill({ receiptNo: "261204-001", paidAt: "2026-12-04T01:30:00Z" }),
  bill({ receiptNo: "261204-002", paidAt: "2026-12-04T05:00:00Z", methodId: "tng", methodName: "TNG", subtotal: 2000, discount: 200, serviceCharge: 180, sst: 119, rounding: 0, total: 2099, orderNos: ["Q002", "C003"], items: [{ name: "Latte", qty: 2, unitPrice: 1000 }] }),
  bill({ receiptNo: "261204-003", paidAt: "2026-12-04T06:00:00Z", voided: true, total: 500 }),
  bill({ receiptNo: "261203-009", paidAt: "2026-12-03T15:30:00Z" }), // 3 Dec 23:30 local: yesterday
  bill({ receiptNo: "261205-001", paidAt: "2026-12-04T16:30:00Z" }), // 5 Dec 00:30 local: tomorrow
];

describe("dailyReport", () => {
  const r = dailyReport(bills, TZ, "2026-12-04");
  it("adds up one local day, voids excluded but counted", () => {
    expect(r.sales).toBe(1165 + 2099);
    expect(r.receipts).toBe(2);
    expect(r.orders).toBe(3);
    expect(r.averageBill).toBe(Math.round((1165 + 2099) / 2));
    expect(r.subtotal).toBe(3000);
    expect(r.discount).toBe(200);
    expect(r.serviceCharge).toBe(280);
    expect(r.sst).toBe(185);
    expect(r.rounding).toBe(-1);
    expect(r.voids).toEqual({ count: 1, amount: 500 });
  });
  it("taxes and totals reconcile: subtotal − discount + service + SST + rounding = sales", () => {
    expect(r.subtotal - r.discount + r.serviceCharge + r.sst + r.rounding).toBe(r.sales);
  });
  it("payment methods, best sellers and the receipt range", () => {
    expect(r.methods).toEqual([
      { id: "tng", name: "TNG", amount: 2099, count: 1 },
      { id: "cash", name: "Cash", amount: 1165, count: 1 },
    ]);
    expect(r.bestSellers[0]).toEqual({ name: "Latte", qty: 3, amount: 3000 });
    expect([r.firstReceipt, r.lastReceipt]).toEqual(["261204-001", "261204-002"]);
    expect([r.firstAt, r.lastAt]).toEqual(["09:30", "13:00"]);
  });
  it("an empty day is all zeros", () => {
    const e = dailyReport(bills, TZ, "2026-12-10");
    expect([e.sales, e.receipts, e.averageBill, e.firstReceipt]).toEqual([0, 0, 0, null]);
  });
});

describe("combineCash / printout", () => {
  it("adds up shifts; counted only when every shift was counted", () => {
    const a = { openingCash: 10000, cashSales: 5000, cashIn: 0, cashOut: 1000, expected: 14000, counted: 14000 };
    const b = { openingCash: 0, cashSales: 3000, cashIn: 500, cashOut: 0, expected: 3500, counted: 3400 };
    expect(combineCash([a, b])).toEqual({ openingCash: 10000, cashSales: 8000, cashIn: 500, cashOut: 1000, expected: 17500, counted: 17400 });
    expect(combineCash([a, { ...b, counted: null }])?.counted).toBeNull();
    expect(combineCash([])).toBeNull();
  });
  it("prints totals, methods, cash short and voids", () => {
    const L = new Proxy({}, { get: (_t, k) => (k === "method" ? (_id: string, n: string) => n : String(k)) }) as unknown as DailyLabels;
    const lines = dailyReportLines(dailyReport(bills, TZ, "2026-12-04"), "Heiya", "MYR", L, "4 Dec 2026", "22:05", { openingCash: 10000, cashSales: 1165, cashIn: 0, cashOut: 0, expected: 11165, counted: 11000 });
    const text = JSON.stringify(lines);
    expect(text).toContain('"left":"sales (RM)","right":"32.64"');
    expect(text).toContain('"left":"TNG (1)","right":"20.99"');
    expect(text).toContain('"left":"short","right":"1.65"');
    expect(text).toContain('"left":"voids","right":"1 · 5.00"');
    expect(text).toContain('"right":"261204-001 – 261204-002"');
  });
  it("lists each shift with who worked it and over/short", () => {
    const L = new Proxy({}, { get: (_t, k) => (k === "method" ? (_id: string, n: string) => n : String(k)) }) as unknown as DailyLabels;
    const shifts = [
      { staff: "Ali", from: "08:00", to: "15:00", expected: 20000, counted: 19800 },
      { staff: "Mei", from: "15:00", to: "22:00", expected: 30000, counted: 30000 },
      { staff: "Siti", from: "22:00", to: "23:00", expected: 500, counted: null },
    ];
    const text = JSON.stringify(dailyReportLines(dailyReport(bills, TZ, "2026-12-04"), "Heiya", "MYR", L, "4 Dec", "23:05", null, shifts));
    expect(text).toContain('"text":"shifts"');
    expect(text).toContain('"left":"Ali 08:00–15:00","right":"short 2.00"');
    expect(text).toContain('"left":"Mei 15:00–22:00","right":"exact"');
    expect(text).toContain('"left":"Siti 22:00–23:00","right":"–"');
  });
});
