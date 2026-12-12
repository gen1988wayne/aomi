/**
 * Tax invoice exports (shared, browser-safe):
 *  - requestRows: every customer request of a month, with the buyer details and
 *    the receipt, to issue the invoices (MyInvois portal, SQL / Bukku, the Thai
 *    or Vietnamese invoice software).
 *  - consolidatedRows (Malaysia): every other receipt of the month as one line
 *    of the consolidated e-Invoice (buyer "General Public", classification 004).
 *    Receipts of RM10,000 or more can't be consolidated and are listed apart.
 * Header names stay in English: they are read by tax and accounting systems.
 */
import { toDecimalString, type CurrencyCode } from "@/modules/money";
import { localDay, type ReportBill } from "@/modules/reports/reports";
import { MY_GENERAL_TIN, MY_STATES, myBuyerTin, type Buyer, type InvoiceCountry } from "./einvoice";

/** Receipts at or above this (sen) need their own e-Invoice in Malaysia. */
export const MY_CONSOLIDATE_MAX = 1_000_000;

export type InvoiceRequestRow = {
  id: string;
  createdAt: string;
  status: "new" | "issued";
  issuedRef: string;
  buyer: Buyer;
  bill: ReportBill;
};

/** Amount before tax and rounding (after any voucher, with service charge). */
export const amountExclTax = (b: Pick<ReportBill, "total" | "sst" | "rounding">) => b.total - b.sst - b.rounding;

const itemsText = (b: ReportBill) => b.items.map((i) => `${i.qty} x ${i.name}`).join("; ");

export function requestRows(country: InvoiceCountry, rows: readonly InvoiceRequestRow[], tz: string, currency: CurrencyCode): (string | number)[][] {
  const money = (v: number) => toDecimalString(v, currency);
  const head = ["Requested", "Receipt no", "Receipt date", "Buyer type", "Buyer name"];
  const tail = ["Items", "Amount excl. tax", "Tax", "Rounding", "Total", "Status", "Reference"];
  const common = (r: InvoiceRequestRow) => [localDay(r.createdAt, tz), r.bill.receiptNo, localDay(r.bill.paidAt, tz), r.buyer.type, r.buyer.name];
  const totals = (r: InvoiceRequestRow) => [itemsText(r.bill), money(amountExclTax(r.bill)), money(r.bill.sst), money(r.bill.rounding), money(r.bill.total), r.status, r.issuedRef];
  switch (country) {
    case "MY":
      return [
        [...head, "TIN", "ID type", "ID no", "SST no", "Email", "Phone", "Address", "Postcode", "City", "State code", "State", "Country", ...tail],
        ...rows.map((r) => [
          ...common(r),
          myBuyerTin(r.buyer),
          r.buyer.idType,
          r.buyer.idNo,
          r.buyer.sstNo || "NA",
          r.buyer.email,
          r.buyer.phone,
          r.buyer.address.replace(/\n/g, ", "),
          r.buyer.postcode,
          r.buyer.city,
          r.buyer.state,
          MY_STATES[r.buyer.state] ?? "",
          "MYS",
          ...totals(r),
        ]),
      ];
    case "TH":
      return [
        [...head, "Tax ID", "Branch", "Address", "Postcode", "Email", "Phone", ...tail],
        ...rows.map((r) => [
          ...common(r),
          r.buyer.tin,
          r.buyer.type === "company" ? (r.buyer.branch === "00000" ? "00000 (Head office)" : r.buyer.branch) : "",
          r.buyer.address.replace(/\n/g, ", "),
          r.buyer.postcode,
          r.buyer.email,
          r.buyer.phone,
          ...totals(r),
        ]),
      ];
    case "VN":
      return [
        [...head, "Tax code (MST)", "ID no (CCCD)", "Address", "Email", "Phone", ...tail],
        ...rows.map((r) => [...common(r), r.buyer.tin, r.buyer.idNo, r.buyer.address.replace(/\n/g, ", "), r.buyer.email, r.buyer.phone, ...totals(r)]),
      ];
  }
}

export type Consolidated = {
  rows: (string | number)[][];
  /** Receipts in the consolidated e-Invoice and their sums. */
  count: number;
  exclTax: number;
  tax: number;
  total: number;
  /** Receipts of RM10,000 or more without a request: each needs its own e-Invoice. */
  tooLarge: ReportBill[];
};

/** Malaysia: the month's consolidated e-Invoice, one line per receipt (voided and requested receipts left out). */
export function consolidatedRows(bills: readonly ReportBill[], requestedReceiptNos: ReadonlySet<string>, tz: string, currency: CurrencyCode): Consolidated {
  const money = (v: number) => toDecimalString(v, currency);
  const tooLarge: ReportBill[] = [];
  const included: ReportBill[] = [];
  for (const b of bills) {
    if (b.voided || requestedReceiptNos.has(b.receiptNo)) continue;
    if (b.total >= MY_CONSOLIDATE_MAX) tooLarge.push(b);
    else included.push(b);
  }
  included.sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  const rows: (string | number)[][] = [
    ["Classification", "Description", "Receipt date", "Receipt no", "Quantity", "Amount excl. tax", "Tax", "Rounding", "Total incl. tax", "Buyer TIN", "Buyer name", "Buyer ID", "Buyer address", "Buyer phone"],
    ...included.map((b) => [
      "004",
      `Receipt ${b.receiptNo}`,
      localDay(b.paidAt, tz),
      b.receiptNo,
      1,
      money(amountExclTax(b)),
      money(b.sst),
      money(b.rounding),
      money(b.total),
      MY_GENERAL_TIN,
      "General Public",
      "NA",
      "NA",
      "NA",
    ]),
  ];
  const sum = (f: (b: ReportBill) => number) => included.reduce((s, b) => s + f(b), 0);
  return { rows, count: included.length, exclTax: sum(amountExclTax), tax: sum((b) => b.sst), total: sum((b) => b.total), tooLarge };
}
