/**
 * Daily report ("close counter" / Z report), shared: one local business day's
 * sales from its receipts, and its printout. Voided receipts don't count as
 * sales but are listed. Amounts in minor units.
 */
import { formatAmount, CURRENCIES, type CurrencyCode } from "@/modules/money";
import type { Line } from "@/modules/printing/layout";
import { localDay, localTime, type ReportBill } from "./reports";

export type DailyReport = {
  day: string;
  sales: number;
  receipts: number;
  orders: number;
  averageBill: number;
  subtotal: number;
  discount: number;
  serviceCharge: number;
  sst: number;
  rounding: number;
  voids: { count: number; amount: number };
  methods: { id: string; name: string; amount: number; count: number }[];
  bestSellers: { name: string; qty: number; amount: number }[];
  firstReceipt: string | null;
  lastReceipt: string | null;
  firstAt: string | null;
  lastAt: string | null;
};

/** Cash drawer figures of the shifts closed that day (optional on the report). */
/** One shift of the day: who worked it (local times "HH:mm") and how the drawer counted. */
export type DailyShift = { staff: string; from: string; to: string; expected: number; counted: number | null };

export type DailyCash = { openingCash: number; cashSales: number; cashIn: number; cashOut: number; expected: number; counted: number | null };

export function dailyReport(bills: readonly ReportBill[], tz: string, day: string, topN = 10): DailyReport {
  const ofDay = bills.filter((b) => localDay(b.paidAt, tz) === day).sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  const live = ofDay.filter((b) => !b.voided);
  const voided = ofDay.filter((b) => b.voided);
  const sum = (k: "total" | "subtotal" | "serviceCharge" | "sst" | "rounding") => live.reduce((s, b) => s + b[k], 0);
  const sales = sum("total");
  const methods = new Map<string, { id: string; name: string; amount: number; count: number }>();
  const best = new Map<string, { name: string; qty: number; amount: number }>();
  for (const b of live) {
    const m = methods.get(b.methodId) ?? { id: b.methodId, name: b.methodName, amount: 0, count: 0 };
    m.amount += b.total;
    m.count += 1;
    methods.set(b.methodId, m);
    for (const it of b.items) {
      const x = best.get(it.name) ?? { name: it.name, qty: 0, amount: 0 };
      x.qty += it.qty;
      x.amount += it.qty * it.unitPrice;
      best.set(it.name, x);
    }
  }
  return {
    day,
    sales,
    receipts: live.length,
    orders: new Set(live.flatMap((b) => b.orderNos)).size,
    averageBill: live.length ? Math.round(sales / live.length) : 0,
    subtotal: sum("subtotal"),
    discount: live.reduce((s, b) => s + (b.discount ?? 0), 0),
    serviceCharge: sum("serviceCharge"),
    sst: sum("sst"),
    rounding: sum("rounding"),
    voids: { count: voided.length, amount: voided.reduce((s, b) => s + b.total, 0) },
    methods: [...methods.values()].sort((a, b) => b.amount - a.amount),
    bestSellers: [...best.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount || a.name.localeCompare(b.name)).slice(0, topN),
    firstReceipt: live[0]?.receiptNo ?? null,
    lastReceipt: live.at(-1)?.receiptNo ?? null,
    firstAt: live[0] ? localTime(live[0].paidAt, tz) : null,
    lastAt: live.at(-1) ? localTime(live.at(-1)!.paidAt, tz) : null,
  };
}

export type DailyLabels = {
  title: string;
  date: string;
  printedAt: string;
  sales: string;
  receipts: string;
  orders: string;
  average: string;
  subtotal: string;
  discount: string;
  service: string;
  sst: string;
  rounding: string;
  byMethod: string;
  bestSellers: string;
  voids: string;
  receiptRange: string;
  cash: string;
  openingCash: string;
  cashSales: string;
  cashIn: string;
  cashOut: string;
  expected: string;
  counted: string;
  over: string;
  short: string;
  exact: string;
  noSales: string;
  shifts: string;
  method: (id: string, name: string) => string;
};

/** The daily report as printout lines (receipt printer or print dialog). */
export function dailyReportLines(r: DailyReport, outletName: string, currency: CurrencyCode, L: DailyLabels, dateLabel: string, printedAt: string, cash: DailyCash | null, shifts: readonly DailyShift[] = []): Line[] {
  const m = (v: number) => formatAmount(v, currency);
  const sym = CURRENCIES[currency].symbol;
  const out: Line[] = [
    { kind: "logo" },
    { kind: "center", text: outletName, bold: true, big: true },
    { kind: "center", text: L.title, bold: true },
    { kind: "pair", left: L.date, right: dateLabel },
    { kind: "pair", left: L.printedAt, right: printedAt },
    { kind: "rule" },
    { kind: "pair", left: `${L.sales} (${sym})`, right: m(r.sales), bold: true, big: true },
    { kind: "pair", left: L.receipts, right: String(r.receipts) },
    { kind: "pair", left: L.orders, right: String(r.orders) },
    { kind: "pair", left: L.average, right: m(r.averageBill) },
  ];
  if (!r.receipts) out.push({ kind: "center", text: L.noSales });
  out.push(
    { kind: "rule" },
    { kind: "pair", left: L.subtotal, right: m(r.subtotal) },
    ...(r.discount ? [{ kind: "pair", left: L.discount, right: `-${m(r.discount)}` } as Line] : []),
    { kind: "pair", left: L.service, right: m(r.serviceCharge) },
    { kind: "pair", left: L.sst, right: m(r.sst) },
    { kind: "pair", left: L.rounding, right: m(r.rounding) },
    { kind: "pair", left: L.sales, right: m(r.sales), bold: true },
  );
  if (r.methods.length) {
    out.push({ kind: "rule" }, { kind: "center", text: L.byMethod, bold: true });
    for (const x of r.methods) out.push({ kind: "pair", left: `${L.method(x.id, x.name)} (${x.count})`, right: m(x.amount) });
  }
  if (cash) {
    out.push(
      { kind: "rule" },
      { kind: "center", text: L.cash, bold: true },
      { kind: "pair", left: L.openingCash, right: m(cash.openingCash) },
      { kind: "pair", left: `+ ${L.cashSales}`, right: m(cash.cashSales) },
      { kind: "pair", left: `+ ${L.cashIn}`, right: m(cash.cashIn) },
      { kind: "pair", left: `− ${L.cashOut}`, right: m(cash.cashOut) },
      { kind: "pair", left: L.expected, right: m(cash.expected), bold: true },
    );
    if (cash.counted !== null) {
      const d = cash.counted - cash.expected;
      out.push({ kind: "pair", left: L.counted, right: m(cash.counted), bold: true }, { kind: "pair", left: d === 0 ? L.exact : d > 0 ? L.over : L.short, right: m(Math.abs(d)), bold: true });
    }
  }
  if (shifts.length) {
    out.push({ kind: "rule" }, { kind: "center", text: L.shifts, bold: true });
    for (const s of shifts) {
      const d = s.counted === null ? null : s.counted - s.expected;
      out.push({
        kind: "pair",
        left: `${s.staff} ${s.from}–${s.to}`,
        right: d === null ? "–" : d === 0 ? L.exact : `${d > 0 ? L.over : L.short} ${m(Math.abs(d))}`,
      });
    }
  }
  if (r.bestSellers.length) {
    out.push({ kind: "rule" }, { kind: "center", text: L.bestSellers, bold: true });
    for (const b of r.bestSellers) out.push({ kind: "pair", left: `${b.qty}× ${b.name}`, right: m(b.amount) });
  }
  out.push({ kind: "rule" }, { kind: "pair", left: L.voids, right: r.voids.count ? `${r.voids.count} · ${m(r.voids.amount)}` : "0" });
  if (r.firstReceipt) out.push({ kind: "pair", left: L.receiptRange, right: r.firstReceipt === r.lastReceipt ? r.firstReceipt : `${r.firstReceipt} – ${r.lastReceipt}` });
  return out;
}

/** Add up the cash drawer of several shifts (e.g. morning + evening). */
export function combineCash(shifts: readonly DailyCash[]): DailyCash | null {
  if (!shifts.length) return null;
  const counted = shifts.every((s) => s.counted !== null) ? shifts.reduce((a, s) => a + (s.counted ?? 0), 0) : null;
  return {
    openingCash: shifts.reduce((a, s) => a + s.openingCash, 0),
    cashSales: shifts.reduce((a, s) => a + s.cashSales, 0),
    cashIn: shifts.reduce((a, s) => a + s.cashIn, 0),
    cashOut: shifts.reduce((a, s) => a + s.cashOut, 0),
    expected: shifts.reduce((a, s) => a + s.expected, 0),
    counted,
  };
}
