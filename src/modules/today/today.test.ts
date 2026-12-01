import { describe, expect, it } from "vitest";
import type { ReportBill } from "@/modules/reports/reports";
import { changePct, daysBefore, openBills, outletToday } from "./today";

const bill = (paidAt: string, total: number, extra: Partial<ReportBill> = {}): ReportBill => ({
  receiptNo: paidAt,
  paidAt,
  tableLabel: "1",
  split: false,
  methodId: "cash",
  methodName: "",
  subtotal: total,
  serviceCharge: 0,
  sst: 0,
  rounding: 0,
  total,
  orderNos: ["Q001"],
  items: [{ name: "Latte", qty: 1, unitPrice: total }],
  voided: false,
  ...extra,
});

describe("owner today", () => {
  // 1 Dec 2026, 15:00 in Kuala Lumpur (07:00 UTC)
  const now = new Date("2026-12-01T07:00:00Z");
  const tz = "Asia/Kuala_Lumpur";
  it("compares today so far with last week up to the same time; voids left out", () => {
    const t = outletToday(
      [
        bill("2026-12-01T02:00:00Z", 1500), // today 10:00
        bill("2026-12-01T03:00:00Z", 2500), // today 11:00
        bill("2026-12-01T04:00:00Z", 9900, { voided: true }),
        bill("2026-11-24T02:00:00Z", 2000), // last Tue 10:00: counts
        bill("2026-11-24T10:00:00Z", 5000), // last Tue 18:00: later than now, left out
        bill("2026-11-30T02:00:00Z", 7000), // yesterday: not today
      ],
      tz,
      now,
    );
    expect(t.sales).toBe(4000);
    expect(t.receipts).toBe(2);
    expect(t.averageBill).toBe(2000);
    expect(t.lastWeekSales).toBe(2000);
    expect(t.changePct).toBe(100);
    expect(t.top[0]).toEqual({ name: "Latte", qty: 2 });
  });
  it("helpers", () => {
    expect(daysBefore("2026-12-01", 7)).toBe("2026-11-24");
    expect(changePct(500, 0)).toBeNull();
    expect(changePct(750, 1000)).toBe(-25);
    expect(openBills([{ tableLabel: "1", unitPrice: 990, qty: 2 }, { tableLabel: "1", unitPrice: 500, qty: 1 }, { tableLabel: "3", unitPrice: 1200, qty: 1 }])).toEqual({ tables: 2, amount: 3680 });
  });
});
