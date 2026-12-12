/**
 * Reports module (shared): sales summaries and exports from receipts.
 * Voided receipts never count. All times are the outlet's local time.
 */
import { toDecimalString, type CurrencyCode } from "@/modules/money";

export const PERIODS = ["today", "d7", "d30"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_DAYS: Record<Period, number> = { today: 1, d7: 7, d30: 30 };

export type ReportBill = {
  receiptNo: string;
  paidAt: string;
  tableLabel: string;
  split: boolean;
  methodId: string;
  methodName: string;
  subtotal: number;
  /** Voucher discount off the subtotal (0 if none). */
  discount?: number;
  voucherName?: string | null;
  /** Manual discount's reason (when it isn't a voucher). */
  discountReason?: string | null;
  serviceCharge: number;
  sst: number;
  rounding: number;
  total: number;
  orderNos: string[];
  items: { name: string; qty: number; unitPrice: number }[];
  voided: boolean;
};

function parts(at: Date, timeZone: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(at)
    .reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), time: `${p.hour}:${p.minute}` };
}

export const localDay = (iso: string, tz: string) => parts(new Date(iso), tz).day;
export const localHour = (iso: string, tz: string) => parts(new Date(iso), tz).hour;
export const localTime = (iso: string, tz: string) => parts(new Date(iso), tz).time;

/** The local calendar days in a period, oldest first, ending today. */
export function periodDays(period: Period, tz: string, now = new Date()): string[] {
  const today = parts(now, tz).day;
  const [y, m, d] = today.split("-").map(Number);
  return Array.from({ length: PERIOD_DAYS[period] }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1, d - (PERIOD_DAYS[period] - 1 - i)));
    return dt.toISOString().slice(0, 10);
  });
}

export type Summary = {
  sales: number;
  receipts: number;
  orders: number;
  averageBill: number;
  bestSellers: { name: string; qty: number; amount: number }[];
  methods: { id: string; name: string; amount: number; count: number }[];
  hours: { hour: number; sales: number; receipts: number }[];
  daily: { day: string; sales: number; receipts: number }[];
};

export function summarize(bills: readonly ReportBill[], tz: string, days: readonly string[], topN = 8): Summary {
  const inPeriod = new Set(days);
  const live = bills.filter((b) => !b.voided && inPeriod.has(localDay(b.paidAt, tz)));
  const sales = live.reduce((s, b) => s + b.total, 0);
  const orderKeys = new Set(live.flatMap((b) => b.orderNos.map((n) => `${localDay(b.paidAt, tz)}|${n}`)));

  const best = new Map<string, { name: string; qty: number; amount: number }>();
  const methods = new Map<string, { id: string; name: string; amount: number; count: number }>();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, sales: 0, receipts: 0 }));
  const daily = new Map(days.map((day) => [day, { day, sales: 0, receipts: 0 }]));
  for (const b of live) {
    for (const it of b.items) {
      const cur = best.get(it.name) ?? { name: it.name, qty: 0, amount: 0 };
      cur.qty += it.qty;
      cur.amount += it.qty * it.unitPrice;
      best.set(it.name, cur);
    }
    const m = methods.get(b.methodId) ?? { id: b.methodId, name: b.methodName, amount: 0, count: 0 };
    m.amount += b.total;
    m.count += 1;
    methods.set(b.methodId, m);
    const h = hours[localHour(b.paidAt, tz)];
    h.sales += b.total;
    h.receipts += 1;
    const d = daily.get(localDay(b.paidAt, tz))!;
    d.sales += b.total;
    d.receipts += 1;
  }
  return {
    sales,
    receipts: live.length,
    orders: orderKeys.size,
    averageBill: live.length ? Math.round(sales / live.length) : 0,
    bestSellers: [...best.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount || a.name.localeCompare(b.name)).slice(0, topN),
    methods: [...methods.values()].sort((a, b) => b.amount - a.amount),
    hours,
    daily: [...daily.values()],
  };
}

// ---------------------------------------------------------------- exports
const cell = (v: string | number) => {
  const s = String(v);
  // Quote when needed; neutralise spreadsheet formulas (=, +, -, @) in text.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: readonly (readonly (string | number)[])[]) => "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export type SalesHeaders = Record<
  "date" | "time" | "receipt" | "table" | "orders" | "items" | "subtotal" | "discount" | "service" | "sst" | "rounding" | "total" | "method" | "status",
  string
> & { voided: string; split: string };

/** One row per receipt (voided ones included and marked, so the export reconciles with the till). */
export function salesRows(bills: readonly ReportBill[], tz: string, h: SalesHeaders, tableName: (l: string) => string, currency: CurrencyCode = "MYR"): (string | number)[][] {
  return [
    [h.date, h.time, h.receipt, h.table, h.orders, h.items, h.subtotal, h.discount, h.service, h.sst, h.rounding, h.total, h.method, h.status],
    ...[...bills]
      .sort((a, b) => a.paidAt.localeCompare(b.paidAt))
      .map((b) => [
        localDay(b.paidAt, tz),
        localTime(b.paidAt, tz),
        b.receiptNo,
        tableName(b.tableLabel),
        b.orderNos.join(" "),
        b.items.map((i) => `${i.qty}x ${i.name}`).join("; "),
        toDecimalString(b.subtotal, currency),
        toDecimalString(-(b.discount ?? 0), currency),
        toDecimalString(b.serviceCharge, currency),
        toDecimalString(b.sst, currency),
        toDecimalString(b.rounding, currency),
        toDecimalString(b.total, currency),
        b.methodName,
        [b.voided ? h.voided : "", b.split ? h.split : ""].filter(Boolean).join(" "),
      ]),
  ];
}

/**
 * DRAFT accounting layouts. Column names must be matched to SQL Accounting's
 * and Bukku's official import templates before launch (see docs/accounting-exports.md).
 * One row per receipt line; service charge, SST and rounding as their own lines
 * so the document total matches the receipt.
 */
function accountingLines(b: ReportBill) {
  const lines = b.items.map((i) => ({ desc: i.name, qty: i.qty, unit: i.unitPrice, amount: i.qty * i.unitPrice }));
  if (b.discount) {
    const desc = b.voucherName || !b.discountReason ? `Voucher${b.voucherName ? `: ${b.voucherName}` : ""}` : `Discount: ${b.discountReason}`;
    lines.push({ desc, qty: 1, unit: -b.discount, amount: -b.discount });
  }
  if (b.serviceCharge) lines.push({ desc: "Service charge", qty: 1, unit: b.serviceCharge, amount: b.serviceCharge });
  if (b.sst) lines.push({ desc: "SST", qty: 1, unit: b.sst, amount: b.sst });
  if (b.rounding) lines.push({ desc: "Rounding", qty: 1, unit: b.rounding, amount: b.rounding });
  return lines;
}

export function sqlAccountingRows(bills: readonly ReportBill[], tz: string, currency: CurrencyCode = "MYR"): (string | number)[][] {
  return [
    ["DocDate", "DocNo", "Code", "Description", "Qty", "UnitPrice", "Amount", "PaymentMethod"],
    ...bills
      .filter((b) => !b.voided)
      .flatMap((b) =>
        accountingLines(b).map((l) => [localDay(b.paidAt, tz), b.receiptNo, "CASH", l.desc, l.qty, toDecimalString(l.unit, currency), toDecimalString(l.amount, currency), b.methodName]),
      ),
  ];
}

export function bukkuRows(bills: readonly ReportBill[], tz: string, currency: CurrencyCode = "MYR"): (string | number)[][] {
  return [
    ["Date", "Number", "Contact", "Description", "Quantity", "Unit Price", "Amount", "Payment Method"],
    ...bills
      .filter((b) => !b.voided)
      .flatMap((b) =>
        accountingLines(b).map((l) => [localDay(b.paidAt, tz), b.receiptNo, "Walk-in customer", l.desc, l.qty, toDecimalString(l.unit, currency), toDecimalString(l.amount, currency), b.methodName]),
      ),
  ];
}
