/**
 * Owner phone view ("Today"): live sales per outlet compared with the same
 * time on the same weekday last week. Pure helpers (browser-safe), shared by
 * AOMI products: anything with paid bills can use them.
 */
import { localDay, localTime, summarize, type ReportBill } from "@/modules/reports/reports";

export type OutletToday = {
  sales: number;
  receipts: number;
  averageBill: number;
  /** Same weekday last week, up to the same time of day. */
  lastWeekSales: number;
  /** % change vs last week; null when last week had no sales. */
  changePct: number | null;
  top: { name: string; qty: number }[];
  methods: { id: string; name: string; amount: number }[];
};

/** Local calendar day (YYYY-MM-DD) n days before `day`. */
export function daysBefore(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** Today so far vs the same weekday last week up to the same time, from paid bills (voids excluded). */
export function outletToday(bills: readonly ReportBill[], tz: string, now = new Date()): OutletToday {
  const today = localDay(now.toISOString(), tz);
  const nowTime = localTime(now.toISOString(), tz);
  const s = summarize(bills, tz, [today], 3);
  const weekAgo = daysBefore(today, 7);
  const lastWeekSales = bills
    .filter((b) => !b.voided && localDay(b.paidAt, tz) === weekAgo && localTime(b.paidAt, tz) <= nowTime)
    .reduce((sum, b) => sum + b.total, 0);
  return {
    sales: s.sales,
    receipts: s.receipts,
    averageBill: s.averageBill,
    lastWeekSales,
    changePct: changePct(s.sales, lastWeekSales),
    top: s.bestSellers.map((b) => ({ name: b.name, qty: b.qty })),
    methods: s.methods.map((m) => ({ id: m.id, name: m.name, amount: m.amount })),
  };
}

/** Unpaid amount on open bills (lines not yet paid, orders not cancelled). */
export function openBills(lines: readonly { tableLabel: string; unitPrice: number; qty: number }[]): { tables: number; amount: number } {
  return { tables: new Set(lines.map((l) => l.tableLabel)).size, amount: lines.reduce((s, l) => s + l.unitPrice * l.qty, 0) };
}
