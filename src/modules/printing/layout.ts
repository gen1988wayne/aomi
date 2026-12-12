/**
 * Receipt layout as a list of lines: one source for the on-screen receipt and
 * the thermal printout (rendered to an image by render.ts).
 */
import { CURRENCIES, formatAmount, type CurrencyCode } from "@/modules/money";

export type ReceiptDocLike = {
  kind: "receipt" | "prebill";
  /** The bill's id (for the tax invoice QR). */
  id?: string;
  receiptNo?: string;
  tableName: string;
  at: string;
  orderNos: string[];
  lines: { name: string; options: { choice: string }[]; unitPrice: number; qty: number }[];
  subtotal: number;
  serviceCharge: number;
  serviceBp: number;
  sst: number;
  sstBp: number;
  rounding: number;
  total: number;
  methodName?: string;
  cashReceived?: number | null;
  split?: boolean;
  /** Equal split: this receipt is share `no` of `count`; `lines` are the whole table's items. */
  share?: { no: number; count: number } | null;
  /** Voucher discount (off the subtotal) and the voucher's name. */
  discount?: number;
  voucherName?: string | null;
  /** Points the member earned on this receipt. */
  pointsEarned?: number;
  voided?: boolean;
  /** Paid while offline: receiptNo is a temporary reference. */
  offline?: boolean;
};

export type ReceiptInfoLike = {
  businessName: string;
  logoPath: string | null;
  companyRegNo: string | null;
  sstRegNo: string | null;
  /** Tax name on the bill: SST, VAT, PB1… (default SST). */
  taxName?: string;
  address: string | null;
  phone: string | null;
  footer: string | null;
  showPoweredBy: boolean;
  /** Tax invoice requests on: the link start (".../e/") and the outlet's country. */
  invoiceUrl?: string | null;
  invoiceCountry?: "MY" | "TH" | "VN" | null;
};

export type ReceiptLabels = {
  receipt: string;
  receiptSplit: string;
  prebill: string;
  voided: string;
  offline: string;
  offlineNote: string;
  receiptNo: string;
  table: string;
  date: string;
  orders: string;
  subtotal: string;
  service: (pct: string) => string;
  sst: (pct: string, tax: string) => string;
  rounding: string;
  total: (symbol: string) => string;
  paidBy: string;
  cashReceived: string;
  change: string;
  thanks: string;
  poweredBy: string;
  sstNo: (no: string, tax: string) => string;
  tel: (phone: string) => string;
  billSubtotal: string;
  shareOf: (no: number, count: number) => string;
  voucher: (name: string) => string;
  pointsEarned: string;
  /** "Need an e-Invoice? Scan by …" for the outlet's country. */
  invoiceHint?: (country: "MY" | "TH" | "VN") => string;
};

export type Line =
  | { kind: "logo" }
  | { kind: "center"; text: string; bold?: boolean; big?: boolean; muted?: boolean }
  | { kind: "pair"; left: string; right: string; bold?: boolean; big?: boolean }
  | { kind: "note"; text: string }
  | { kind: "rule" }
  /** A QR code of `text` (e.g. a table's order link), centred, `size` = share of the paper width. */
  | { kind: "qr"; text: string; size?: number };

const pct = (bp: number) => `${bp / 100}%`;

export function receiptLines(doc: ReceiptDocLike, info: ReceiptInfoLike, currency: CurrencyCode, L: ReceiptLabels, formattedDate: string): Line[] {
  const m = (v: number) => formatAmount(v, currency);
  const out: Line[] = [];
  if (info.logoPath) out.push({ kind: "logo" });
  out.push({ kind: "center", text: info.businessName, bold: true, big: true });
  if (info.companyRegNo) out.push({ kind: "center", text: info.companyRegNo });
  if (info.sstRegNo) out.push({ kind: "center", text: L.sstNo(info.sstRegNo, info.taxName || "SST") });
  for (const a of (info.address ?? "").split("\n").filter((x) => x.trim())) out.push({ kind: "center", text: a.trim() });
  if (info.phone) out.push({ kind: "center", text: L.tel(info.phone) });
  out.push({ kind: "rule" });
  const title = doc.kind === "prebill" ? L.prebill : doc.split ? L.receiptSplit : L.receipt;
  out.push({ kind: "center", text: doc.voided ? `${title} · ${L.voided}` : doc.offline ? `${title} · ${L.offline}` : title, bold: true });
  if (doc.receiptNo) out.push({ kind: "pair", left: L.receiptNo, right: doc.receiptNo });
  out.push({ kind: "pair", left: L.table, right: doc.tableName });
  out.push({ kind: "pair", left: L.date, right: formattedDate });
  if (doc.orderNos.length) out.push({ kind: "pair", left: L.orders, right: doc.orderNos.join(", ") });
  out.push({ kind: "rule" });
  for (const l of doc.lines) {
    out.push({ kind: "pair", left: `${l.qty} x ${l.name}`, right: m(l.unitPrice * l.qty) });
    if (l.options.length) out.push({ kind: "note", text: l.options.map((o) => o.choice).join(", ") });
  }
  out.push({ kind: "rule" });
  if (doc.share) {
    out.push({ kind: "pair", left: L.billSubtotal, right: m(doc.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0)) });
    out.push({ kind: "center", text: L.shareOf(doc.share.no, doc.share.count), bold: true });
  }
  out.push({ kind: "pair", left: L.subtotal, right: m(doc.subtotal) });
  if (doc.discount) out.push({ kind: "pair", left: L.voucher(doc.voucherName ?? ""), right: m(-doc.discount) });
  if (doc.serviceCharge) out.push({ kind: "pair", left: L.service(pct(doc.serviceBp)), right: m(doc.serviceCharge) });
  if (doc.sst) out.push({ kind: "pair", left: L.sst(pct(doc.sstBp), info.taxName || "SST"), right: m(doc.sst) });
  if (doc.rounding) out.push({ kind: "pair", left: L.rounding, right: m(doc.rounding) });
  out.push({ kind: "pair", left: L.total(CURRENCIES[currency].symbol), right: m(doc.total), bold: true, big: true });
  if (doc.kind === "receipt" && doc.methodName) out.push({ kind: "pair", left: L.paidBy, right: doc.methodName });
  if (doc.kind === "receipt" && doc.cashReceived) {
    out.push({ kind: "pair", left: L.cashReceived, right: m(doc.cashReceived) });
    out.push({ kind: "pair", left: L.change, right: m(doc.cashReceived - doc.total) });
  }
  if (doc.kind === "receipt" && doc.pointsEarned) out.push({ kind: "pair", left: L.pointsEarned, right: `+${doc.pointsEarned}` });
  out.push({ kind: "rule" });
  if (doc.offline) out.push({ kind: "note", text: L.offlineNote });
  if (doc.kind === "receipt" && doc.id && !doc.voided && !doc.offline && info.invoiceUrl && info.invoiceCountry && L.invoiceHint) {
    out.push({ kind: "center", text: L.invoiceHint(info.invoiceCountry) });
    out.push({ kind: "qr", text: info.invoiceUrl + doc.id, size: 0.45 });
    out.push({ kind: "rule" });
  }
  out.push({ kind: "center", text: info.footer || L.thanks });
  if (info.showPoweredBy) out.push({ kind: "center", text: L.poweredBy, muted: true });
  return out;
}
