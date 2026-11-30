import { describe, expect, it } from "vitest";
import { bukkuRows, periodDays, salesRows, sqlAccountingRows, summarize, toCsv, type ReportBill, type SalesHeaders } from "./reports";

const TZ = "Asia/Kuala_Lumpur";
const bill = (over: Partial<ReportBill>): ReportBill => ({
  receiptNo: "261128-001", paidAt: "2026-11-28T04:30:00Z", tableLabel: "1", split: false, methodId: "cash", methodName: "Cash",
  subtotal: 2340, serviceCharge: 234, sst: 154, rounding: 2, total: 2730, orderNos: ["Q001"],
  items: [{ name: "Latte", qty: 2, unitPrice: 990 }, { name: "Toast", qty: 1, unitPrice: 360 }], voided: false, ...over,
});

describe("periods", () => {
  it("are local days ending today", () => {
    const now = new Date("2026-11-27T17:30:00Z"); // 01:30 on 28 Nov in KL
    expect(periodDays("today", TZ, now)).toEqual(["2026-11-28"]);
    expect(periodDays("d7", TZ, now)).toEqual(["2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"]);
    expect(periodDays("d30", TZ, now)).toHaveLength(30);
    expect(periodDays("d30", TZ, now)[0]).toBe("2026-10-30");
  });
});

describe("summarize", () => {
  const days = ["2026-11-27", "2026-11-28"];
  const bills = [
    bill({}),
    bill({ receiptNo: "261128-002", paidAt: "2026-11-28T05:10:00Z", methodId: "card", methodName: "Card", total: 1504, rounding: 0, orderNos: ["Q001", "Q002"], items: [{ name: "Nasi", qty: 1, unitPrice: 1290 }], split: true }),
    bill({ receiptNo: "261128-003", voided: true, total: 99999 }),
    bill({ receiptNo: "261127-001", paidAt: "2026-11-26T17:00:00Z", total: 1000, orderNos: ["Q001"], items: [{ name: "Latte", qty: 1, unitPrice: 990 }] }), // 27 Nov 01:00 local
    bill({ receiptNo: "261120-001", paidAt: "2026-11-20T05:00:00Z", total: 5000 }), // outside period
  ];
  const s = summarize(bills, TZ, days);
  it("totals exclude voided and out-of-period receipts", () => {
    expect(s.sales).toBe(2730 + 1504 + 1000);
    expect(s.receipts).toBe(3);
    expect(s.averageBill).toBe(Math.round(5234 / 3));
  });
  it("counts an order once even when split over two receipts; same number on another day is another order", () => {
    expect(s.orders).toBe(3); // 28 Nov Q001, Q002; 27 Nov Q001
  });
  it("ranks best sellers by quantity", () => {
    expect(s.bestSellers).toEqual([
      { name: "Latte", qty: 3, amount: 2970 },
      { name: "Nasi", qty: 1, amount: 1290 },
      { name: "Toast", qty: 1, amount: 360 },
    ]);
  });
  it("splits by payment method, largest first", () => {
    expect(s.methods.map((m) => [m.id, m.amount, m.count])).toEqual([["cash", 3730, 2], ["card", 1504, 1]]);
  });
  it("busy hours in local time", () => {
    expect(s.hours[12]).toEqual({ hour: 12, sales: 2730, receipts: 1 }); // 04:30Z = 12:30 KL
    expect(s.hours[13].receipts).toBe(1);
    expect(s.hours[1].receipts).toBe(1);
    expect(s.hours.reduce((a, h) => a + h.receipts, 0)).toBe(3);
  });
  it("daily series covers every day, including empty ones", () => {
    expect(s.daily).toEqual([
      { day: "2026-11-27", sales: 1000, receipts: 1 },
      { day: "2026-11-28", sales: 4234, receipts: 2 },
    ]);
  });
  it("empty period", () => {
    expect(summarize([], TZ, days)).toMatchObject({ sales: 0, receipts: 0, orders: 0, averageBill: 0, bestSellers: [], methods: [] });
  });
});

describe("exports", () => {
  const H = Object.fromEntries(["date", "time", "receipt", "table", "orders", "items", "subtotal", "discount", "service", "sst", "rounding", "total", "method", "status", "voided", "split"].map((k) => [k, k])) as SalesHeaders;
  it("sales rows: one per receipt, voided kept and marked", () => {
    const rows = salesRows([bill({}), bill({ receiptNo: "261128-002", voided: true })], TZ, H, (l) => `Table ${l}`);
    expect(rows[0][0]).toBe("date");
    expect(rows[1]).toEqual(["2026-11-28", "12:30", "261128-001", "Table 1", "Q001", "2x Latte; 1x Toast", "23.40", "0.00", "2.34", "1.54", "0.02", "27.30", "Cash", ""]);
    expect(rows[2][13]).toBe("voided");
  });
  it("accounting rows add up to the receipt total and skip voided", () => {
    for (const rows of [sqlAccountingRows([bill({}), bill({ voided: true })], TZ), bukkuRows([bill({})], TZ)]) {
      const amounts = rows.slice(1).map((r) => Math.round(Number(r[6]) * 100));
      expect(amounts.reduce((a, b) => a + b, 0)).toBe(2730);
      expect(rows.slice(1).map((r) => r[3])).toEqual(["Latte", "Toast", "Service charge", "SST", "Rounding"]);
    }
  });
  it("CSV quotes and neutralises formulas", () => {
    const csv = toCsv([["a,b", 'say "hi"', "=HYPERLINK(1)", "-0.02", "+60123"]]);
    expect(csv).toBe('﻿"a,b","say ""hi""",\'=HYPERLINK(1),-0.02,\'+60123\r\n');
  });
});

describe("vouchers in exports", () => {
  it("accounting lines add up to the receipt total with the voucher as a minus line", () => {
    const b = { receiptNo: "261130-001", paidAt: "2026-11-30T04:00:00Z", tableLabel: "1", split: false, methodId: "cash", methodName: "Cash", subtotal: 10000, discount: 1000, voucherName: "10% off", serviceCharge: 900, sst: 594, rounding: 1, total: 10495, orderNos: ["Q001"], items: [{ name: "Platter", qty: 2, unitPrice: 5000 }], voided: false };
    const rows = bukkuRows([b], "Asia/Kuala_Lumpur").slice(1);
    expect(rows.map((r) => r[3])).toEqual(["Platter", "Voucher: 10% off", "Service charge", "SST", "Rounding"]);
    expect(rows.reduce((s, r) => s + Math.round(Number(r[6]) * 100), 0)).toBe(10495);
  });
});
