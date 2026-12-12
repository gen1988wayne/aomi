/** Shift figures (from the database's shift_summary) and the printed end-of-day report. */
import { formatAmount, type CurrencyCode, CURRENCIES } from "@/modules/money";
import type { Line } from "@/modules/printing/layout";

export type ShiftSummary = {
  id: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  cashSales: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  methods: { methodId: string; methodName: string; total: number; count: number }[];
  receipts: number;
  voids: number;
  closeNote: string | null;
};

export type ShiftLabels = {
  title: string;
  opened: string;
  closed: string;
  openingCash: string;
  cashSales: string;
  cashIn: string;
  cashOut: string;
  expected: string;
  counted: string;
  over: string;
  short: string;
  exact: string;
  salesByMethod: string;
  receipts: string;
  voids: string;
  note: string;
  method: (id: string, name: string) => string;
};

export function shiftReportLines(s: ShiftSummary, outletName: string, currency: CurrencyCode, L: ShiftLabels, date: (iso: string) => string): Line[] {
  const m = (v: number) => formatAmount(v, currency);
  const sym = CURRENCIES[currency].symbol;
  const out: Line[] = [
    { kind: "center", text: outletName, bold: true, big: true },
    { kind: "center", text: L.title, bold: true },
    { kind: "pair", left: L.opened, right: date(s.openedAt) },
  ];
  if (s.closedAt) out.push({ kind: "pair", left: L.closed, right: date(s.closedAt) });
  out.push(
    { kind: "rule" },
    { kind: "pair", left: L.openingCash, right: m(s.openingCash) },
    { kind: "pair", left: `+ ${L.cashSales}`, right: m(s.cashSales) },
    { kind: "pair", left: `+ ${L.cashIn}`, right: m(s.cashIn) },
    { kind: "pair", left: `− ${L.cashOut}`, right: m(s.cashOut) },
    { kind: "pair", left: `${L.expected} (${sym})`, right: m(s.expectedCash), bold: true },
  );
  if (s.countedCash !== null && s.difference !== null) {
    out.push({ kind: "pair", left: `${L.counted} (${sym})`, right: m(s.countedCash), bold: true });
    const label = s.difference === 0 ? L.exact : s.difference > 0 ? L.over : L.short;
    out.push({ kind: "pair", left: label, right: m(Math.abs(s.difference)), bold: true, big: s.difference !== 0 });
  }
  out.push({ kind: "rule" }, { kind: "center", text: L.salesByMethod, bold: true });
  for (const x of s.methods) out.push({ kind: "pair", left: `${L.method(x.methodId, x.methodName)} (${x.count})`, right: m(x.total) });
  out.push({ kind: "rule" }, { kind: "pair", left: L.receipts, right: String(s.receipts) }, { kind: "pair", left: L.voids, right: String(s.voids) });
  if (s.closeNote) out.push({ kind: "note", text: `${L.note}: ${s.closeNote}` });
  return out;
}
